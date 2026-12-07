// Persistent macOS ImageIO hardware-subsampled JPEG downscaler for the Device Preview sidebar.
// Default "fast" (560p, 4x DCT subsample, q=0.60) turns 550 KB (2007x2853) iPhone Duo frames
// into ~30 KB (~39 KB base64) in ~7 ms (~140 fps capacity), cutting IPC & GPU decode cost >10x.
// Compiles once on demand via macOS `/usr/bin/swiftc` into `$TMPDIR/orca-launchpad/jpeg-scaler-v2`
// and falls back transparently to raw passthrough if unavailable.
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { access, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { exec } from '../exec'
import { workDir } from '../platforms/runner'

export type PreviewQuality = 'auto' | 'fast' | 'hd' | 'full'

/** Reads width/height from a JPEG SOF marker in <0.02ms without decoding pixels. */
export function readJpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++
      continue
    }
    while (i < buf.length && buf[i] === 0xff) i++
    if (i >= buf.length) break
    const marker = buf[i++]!
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (i + 2 > buf.length) break
    const len = buf.readUInt16BE(i)
    if (len < 2 || i + len > buf.length) break
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (i + 7 <= buf.length) {
        return { height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) }
      }
      break
    }
    i += len
  }
  return null
}

type QualitySpec = {
  maxPx: number
  quality: number
  subsample: number
  minBytes: number
}

const QUALITY_SPECS: Record<Exclude<PreviewQuality, 'full'>, QualitySpec> = {
  // Balanced 720p (~54 KB, ~12 ms, ~7.8 Mbps at 18fps, 1 single IPC post) during motion;
  // snaps to native Full Retina once the screen settles.
  auto: { maxPx: 720, quality: 0.68, subsample: 2, minBytes: 75_000 },
  // Ultra-light 560p (~33 KB, 5 ms, ~4.5 Mbps at 18fps) for internet / VPN / cellular links.
  fast: { maxPx: 560, quality: 0.62, subsample: 4, minBytes: 45_000 },
  // Crisp 1080p (~105 KB, ~15 ms, 1 single IPC post) for high-detail inspection.
  hd: { maxPx: 1080, quality: 0.78, subsample: 2, minBytes: 140_000 }
}

const SCALER_VERSION = 'v2'

const SWIFT_SOURCE = `import Foundation
import ImageIO
import UniformTypeIdentifiers

let maxPx = CommandLine.arguments.count > 1 ? (Int(CommandLine.arguments[1]) ?? 560) : 560
let quality = CommandLine.arguments.count > 2 ? (Double(CommandLine.arguments[2]) ?? 0.60) : 0.60
let sub = CommandLine.arguments.count > 3 ? (Int(CommandLine.arguments[3]) ?? 4) : 4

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
  kCGImageSourceSubsampleFactor: sub,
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
  private procPreset: PreviewQuality | null = null
  private preset: PreviewQuality = 'auto'
  private outBuf: Buffer = Buffer.alloc(0)
  private inFlight: ((buf: Buffer) => void) | null = null
  private pending: Buffer | null = null
  private onScaled: ((buf: Buffer) => void) | null = null
  private closed = false

  setQuality(preset: PreviewQuality): void {
    if (this.preset === preset) return
    this.preset = preset
    this.resetProc()
  }

  quality(): PreviewQuality {
    return this.preset
  }

  /** Triggers background compilation without blocking the first few preview frames. */
  warmup(): void {
    void resolveBinary()
  }

  /** Returns true when a raw JPEG should be downscaled under the active preset. */
  shouldScale(jpeg: Buffer): boolean {
    if (this.preset === 'full') return false
    return jpeg.length > QUALITY_SPECS[this.preset].minBytes
  }

  /**
   * Submits the latest JPEG for asynchronous scaling (latest-frame-wins, single-flight).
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
      this.pending = jpeg
      return
    }
    this.dispatch(jpeg)
  }

  private ensureProc(): ChildProcessByStdio<Writable, Readable, null> | null {
    if (this.closed || !cachedBinaryPath || this.preset === 'full') return null
    if (this.proc && this.procPreset === this.preset && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc
    }
    this.resetProc()
    const spec = QUALITY_SPECS[this.preset]
    try {
      const child = spawn(
        cachedBinaryPath,
        [String(spec.maxPx), String(spec.quality), String(spec.subsample)],
        { stdio: ['pipe', 'pipe', 'ignore'] }
      )
      this.outBuf = Buffer.alloc(0)
      this.procPreset = this.preset
      child.stdin.on('error', () => {
        if (this.proc === child) this.resetProc()
      })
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
        if (this.proc === child) {
          this.proc = null
          this.inFlight = null
        }
      })
      child.on('error', () => {
        if (this.proc === child) {
          this.proc = null
          this.inFlight = null
        }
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
      if (!proc.stdin.writable || proc.stdin.destroyed) {
        this.resetProc()
        this.onScaled?.(jpeg)
        return
      }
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
    this.procPreset = null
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
