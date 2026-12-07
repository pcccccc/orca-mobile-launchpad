// Persistent macOS ImageIO hardware-subsampled JPEG downscaler for the Device Preview sidebar.
// Turns 550 KB (2007x2853) iPhone Duo frames into ~85 KB crisp Retina (~960px) frames in ~35ms so
// every frame fits in ONE single `orca.panels.post` (<256 KiB), quadrupling sidebar FPS from ~4.5 to ~18 fps.
// Compiles once on demand via macOS `/usr/bin/swiftc` into `$TMPDIR/orca-launchpad/jpeg-scaler-v1`
// and falls back transparently to raw passthrough if unavailable.
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { access, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { exec } from '../exec'
import { workDir } from '../platforms/runner'

const SCALER_VERSION = 'v1'
const SCALER_MAX_PX = 960
const SCALER_QUALITY = 0.72
const SCALE_THRESHOLD_BYTES = 155_000

const SWIFT_SOURCE = `import Foundation
import ImageIO
import UniformTypeIdentifiers

let maxPx = CommandLine.arguments.count > 1 ? (Int(CommandLine.arguments[1]) ?? 960) : 960
let quality = CommandLine.arguments.count > 2 ? (Double(CommandLine.arguments[2]) ?? 0.72) : 0.72

func readExact(_ count: Int) -> Data? {
  var buf = Data()
  buf.reserveCapacity(count)
  while buf.count < count {
    let chunk = FileHandle.standardInput.readData(ofLength: count - buf.count)
    if chunk.isEmpty { return nil }
    buf.append(chunk)
  }
  return buf
}

let srcOpts: [CFString: Any] = [
  kCGImageSourceCreateThumbnailFromImageAlways: true,
  kCGImageSourceCreateThumbnailWithTransform: false,
  kCGImageSourceShouldCacheImmediately: false,
  kCGImageSourceSubsampleFactor: 2,
  kCGImageSourceThumbnailMaxPixelSize: maxPx
]
let dstOpts: [CFString: Any] = [
  kCGImageDestinationLossyCompressionQuality: quality
]

while true {
  guard let hdr = readExact(4) else { break }
  let len = Int(hdr[0]) << 24 | Int(hdr[1]) << 16 | Int(hdr[2]) << 8 | Int(hdr[3])
  if len <= 0 || len > 32 * 1024 * 1024 { break }
  guard let jpg = readExact(len) else { break }
  var outData = jpg
  autoreleasepool {
    if let src = CGImageSourceCreateWithData(jpg as CFData, nil),
       let thumb = CGImageSourceCreateThumbnailAtIndex(src, 0, srcOpts as CFDictionary) {
      let mut = NSMutableData()
      if let dst = CGImageDestinationCreateWithData(mut, UTType.jpeg.identifier as CFString, 1, nil) {
        CGImageDestinationAddImage(dst, thumb, dstOpts as CFDictionary)
        if CGImageDestinationFinalize(dst), mut.length > 0, mut.length < jpg.count {
          outData = mut as Data
        }
      }
    }
  }
  let n = UInt32(outData.count).bigEndian
  var outHdr = withUnsafeBytes(of: n) { Data($0) }
  outHdr.append(outData)
  FileHandle.standardOutput.write(outHdr)
}
`

let cachedBinaryPath: string | null | undefined
let compilePromise: Promise<string | null> | null = null

async function resolveBinary(): Promise<string | null> {
  if (process.platform !== 'darwin' || process.env.MOBILE_LAUNCHPAD_DISABLE_SCALER === '1') return null
  if (cachedBinaryPath !== undefined) return cachedBinaryPath
  if (compilePromise) return compilePromise

  compilePromise = (async () => {
    try {
      const dir = await workDir()
      const binPath = join(dir, `jpeg-scaler-${SCALER_VERSION}`)
      try {
        await access(binPath)
        cachedBinaryPath = binPath
        return binPath
      } catch {
        // Compile once into a temp file and atomically rename into place.
      }
      const id = `${process.pid}-${Date.now()}`
      const srcPath = join(dir, `jpeg-scaler-${id}.swift`)
      const tmpBin = join(dir, `jpeg-scaler-${id}.bin`)
      try {
        await writeFile(srcPath, SWIFT_SOURCE, 'utf8')
        await exec('/usr/bin/swiftc', ['-O', srcPath, '-o', tmpBin], { timeoutMs: 25_000 })
        await rename(tmpBin, binPath)
        cachedBinaryPath = binPath
        return binPath
      } finally {
        await rm(srcPath, { force: true }).catch(() => undefined)
        await rm(tmpBin, { force: true }).catch(() => undefined)
      }
    } catch {
      cachedBinaryPath = null
      return null
    } finally {
      compilePromise = null
    }
  })()

  return compilePromise
}

export class JpegScaler {
  private proc: ChildProcessByStdio<Writable, Readable, null> | null = null
  private outBuf: Buffer = Buffer.alloc(0)
  private inFlight: ((buf: Buffer) => void) | null = null
  private pending: Buffer | null = null
  private onScaled: ((buf: Buffer) => void) | null = null
  private closed = false

  /** Triggers background compilation without blocking the first few preview frames. */
  warmup(): void {
    void resolveBinary()
  }

  /** Returns true when a raw JPEG is large enough to benefit from scaling into 1 IPC post (<220 KB b64). */
  shouldScale(jpeg: Buffer): boolean {
    return jpeg.length > SCALE_THRESHOLD_BYTES
  }

  /**
   * Submits the latest oversized JPEG for asynchronous scaling (latest-frame-wins, single-flight).
   * If the native helper isn't compiled yet, emits the raw buffer immediately so there is zero startup delay.
   */
  submit(jpeg: Buffer, onResult: (scaled: Buffer) => void): void {
    if (this.closed) return
    if (!this.shouldScale(jpeg)) {
      onResult(jpeg)
      return
    }
    if (!cachedBinaryPath) {
      this.warmup()
      onResult(jpeg)
      return
    }
    this.onScaled = onResult
    if (this.inFlight) {
      // Overwrite queued frame so we never build up latency behind an in-flight scale.
      this.pending = jpeg
      return
    }
    this.dispatch(jpeg)
  }

  private ensureProc(): ChildProcessByStdio<Writable, Readable, null> | null {
    if (this.closed || !cachedBinaryPath) return null
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) return this.proc
    try {
      const child = spawn(cachedBinaryPath, [String(SCALER_MAX_PX), String(SCALER_QUALITY)], {
        stdio: ['pipe', 'pipe', 'ignore']
      })
      this.outBuf = Buffer.alloc(0)
      child.stdout.on('data', (chunk: Buffer) => {
        this.outBuf = this.outBuf.length ? Buffer.concat([this.outBuf, chunk]) : chunk
        while (this.outBuf.length >= 4) {
          const len = this.outBuf.readUInt32BE(0)
          if (len <= 0 || len > 32 * 1024 * 1024) {
            this.resetProc()
            return
          }
          if (this.outBuf.length < 4 + len) break
          const scaled = Buffer.from(this.outBuf.subarray(4, 4 + len))
          this.outBuf = this.outBuf.subarray(4 + len)
          const done = this.inFlight
          this.inFlight = null
          done?.(scaled)
        }
      })
      child.on('exit', () => {
        if (this.proc === child) this.proc = null
        this.inFlight = null
      })
      child.on('error', () => {
        if (this.proc === child) this.proc = null
        this.inFlight = null
      })
      this.proc = child
      return child
    } catch {
      return null
    }
  }

  private dispatch(jpeg: Buffer): void {
    const proc = this.ensureProc()
    if (!proc) {
      this.onScaled?.(jpeg)
      return
    }
    this.inFlight = (scaled) => {
      if (!this.closed) this.onScaled?.(scaled)
      const next = this.pending
      this.pending = null
      if (next && !this.closed) this.dispatch(next)
    }
    const hdr = Buffer.allocUnsafe(4)
    hdr.writeUInt32BE(jpeg.length, 0)
    try {
      proc.stdin.write(hdr)
      proc.stdin.write(jpeg)
    } catch {
      this.resetProc()
      this.onScaled?.(jpeg)
    }
  }

  private resetProc(): void {
    if (this.proc) {
      try {
        this.proc.kill()
      } catch {
        // Ignore.
      }
      this.proc = null
    }
    this.outBuf = Buffer.alloc(0)
    this.inFlight = null
    this.pending = null
  }

  stop(): void {
    this.resetProc()
  }

  close(): void {
    this.closed = true
    this.resetProc()
    this.onScaled = null
  }
}
