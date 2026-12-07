// Worker-side live frame pump for the in-window Device Preview sidebar panel.
// Streams MJPEG frames from a remote Bridge preview session (with automatic PNG snapshot fallback),
// keeps only the freshest frame in memory, chunks large frames to stay well below IPC limits,
// and automatically disconnects when the sidebar panel is hidden/idle.
import { request as httpRequest, type ClientRequest } from 'node:http'
import type { AppleOsFamily, Platform } from '../types'

export type PreviewTarget = {
  previewUrl: string
  hasMjpeg: boolean
  deviceName: string
  host: string
  platform: Platform
  osFamily?: AppleOsFamily
  udid: string
  workspaceId: string
}

export type PreviewPanelState = {
  active: boolean
  deviceName?: string
  host?: string
  platform?: Platform
  osFamily?: AppleOsFamily
  mode?: 'mjpeg' | 'snapshot'
  previewUrl?: string
  error?: string
}

export type PreviewFrameResponse = {
  ok: boolean
  seq?: number
  mime?: 'image/jpeg' | 'image/png'
  mode?: 'mjpeg' | 'snapshot'
  chunk?: string
  totalLength?: number
  error?: string
}

const CHUNK_CHARS = 160_000
const IDLE_STOP_MS = 5_000
const SOI = Buffer.from([0xff, 0xd8])
const EOI = Buffer.from([0xff, 0xd9])

export class PreviewStreamPump {
  private target: PreviewTarget | null = null
  private streamReq: ClientRequest | null = null
  private mode: 'mjpeg' | 'snapshot' = 'mjpeg'
  private seq = 0
  private latestB64 = ''
  private latestMime: 'image/jpeg' | 'image/png' = 'image/jpeg'
  private lastError: string | undefined
  private waiters = new Set<() => void>()
  private idleTimer: ReturnType<typeof setTimeout> | undefined
  private lastSnapAt = 0

  setTarget(target: PreviewTarget | null): PreviewPanelState {
    this.stopStream()
    this.target = target
    this.seq = 0
    this.latestB64 = ''
    this.lastError = undefined
    this.mode = target?.hasMjpeg ? 'mjpeg' : 'snapshot'
    return this.state()
  }

  state(): PreviewPanelState {
    if (!this.target) return { active: false, ...(this.lastError ? { error: this.lastError } : {}) }
    return {
      active: true,
      deviceName: this.target.deviceName,
      host: this.target.host,
      platform: this.target.platform,
      ...(this.target.osFamily ? { osFamily: this.target.osFamily } : {}),
      mode: this.mode,
      previewUrl: this.target.previewUrl,
      ...(this.lastError ? { error: this.lastError } : {})
    }
  }

  private bumpIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      this.stopStream()
    }, IDLE_STOP_MS)
    ;(this.idleTimer as { unref?: () => void }).unref?.()
  }

  private notifyWaiters(): void {
    const list = [...this.waiters]
    this.waiters.clear()
    for (const wake of list) wake()
  }

  private startMjpegStream(): void {
    if (this.streamReq || !this.target || !this.target.hasMjpeg) return
    const streamUrl = `${this.target.previewUrl}/stream`
    const req = httpRequest(streamUrl, (res) => {
      if ((res.statusCode ?? 500) >= 400) {
        res.resume()
        this.streamReq = null
        this.mode = 'snapshot'
        this.notifyWaiters()
        return
      }
      this.mode = 'mjpeg'
      this.lastError = undefined
      let buf: Buffer = Buffer.alloc(0)
      res.on('data', (chunk: Buffer) => {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
        // Cap runaway buffer to 8 MiB in case markers are missed.
        if (buf.length > 8 * 1024 * 1024) buf = buf.subarray(-2 * 1024 * 1024)
        let latestJpeg: Buffer | null = null
        while (true) {
          const start = buf.indexOf(SOI)
          if (start < 0) {
            buf = Buffer.alloc(0)
            break
          }
          const end = buf.indexOf(EOI, start + 2)
          if (end < 0) {
            if (start > 0) buf = buf.subarray(start)
            break
          }
          latestJpeg = buf.subarray(start, end + 2)
          buf = buf.subarray(end + 2)
        }
        if (latestJpeg && latestJpeg.length > 100) {
          this.latestB64 = latestJpeg.toString('base64')
          this.latestMime = 'image/jpeg'
          this.seq++
          this.notifyWaiters()
        }
      })
      res.on('end', () => {
        if (this.streamReq === req) this.streamReq = null
        this.notifyWaiters()
      })
    })
    this.streamReq = req
    req.on('error', (err) => {
      if (this.streamReq === req) this.streamReq = null
      this.lastError = err.message
      this.mode = 'snapshot'
      this.notifyWaiters()
    })
    req.end()
  }

  private async fetchSnapshotFrame(): Promise<void> {
    if (!this.target) return
    const since = Date.now() - this.lastSnapAt
    if (since < 280) {
      await new Promise((r) => setTimeout(r, 280 - since))
    }
    this.lastSnapAt = Date.now()
    const res = await fetch(`${this.target.previewUrl}/frame.png?t=${Date.now()}`, {
      signal: AbortSignal.timeout(8_000)
    })
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(data.error || `Snapshot failed (HTTP ${res.status})`)
    }
    const bytes = Buffer.from(await res.arrayBuffer())
    this.latestB64 = bytes.toString('base64')
    this.latestMime = 'image/png'
    this.seq++
    this.lastError = undefined
  }

  async nextFrame(params: { afterSeq?: number; seq?: number; offset?: number } = {}): Promise<PreviewFrameResponse> {
    if (!this.target) return { ok: false, error: 'No active preview session' }
    this.bumpIdle()

    // Continuation chunk for an already-captured frame.
    if (params.seq && params.offset && params.offset > 0) {
      if (params.seq !== this.seq || !this.latestB64) {
        return { ok: false, error: 'Frame superseded' }
      }
      return {
        ok: true,
        seq: this.seq,
        mime: this.latestMime,
        mode: this.mode,
        chunk: this.latestB64.slice(params.offset, params.offset + CHUNK_CHARS),
        totalLength: this.latestB64.length
      }
    }

    const afterSeq = params.afterSeq ?? 0
    if (this.mode === 'mjpeg') {
      this.startMjpegStream()
      if (this.seq <= afterSeq) {
        await new Promise<void>((resolveWait) => {
          const timer = setTimeout(() => {
            this.waiters.delete(wake)
            resolveWait()
          }, 1_200)
          ;(timer as { unref?: () => void }).unref?.()
          const wake = () => {
            clearTimeout(timer)
            resolveWait()
          }
          this.waiters.add(wake)
        })
      }
    }

    if (this.mode === 'snapshot' || this.seq <= afterSeq) {
      if (this.mode === 'snapshot') {
        try {
          await this.fetchSnapshotFrame()
        } catch (e) {
          this.lastError = (e as Error).message
          return { ok: false, error: this.lastError }
        }
      }
    }

    if (!this.latestB64 || this.seq <= afterSeq) {
      return { ok: true, seq: 0 }
    }

    return {
      ok: true,
      seq: this.seq,
      mime: this.latestMime,
      mode: this.mode,
      chunk: this.latestB64.slice(0, CHUNK_CHARS),
      totalLength: this.latestB64.length
    }
  }

  async sendInput(payload: Record<string, unknown>): Promise<{ ok: boolean; code?: string; error?: string }> {
    if (!this.target) return { ok: false, error: 'No active preview session' }
    this.bumpIdle()
    try {
      const res = await fetch(`${this.target.previewUrl}/input`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000)
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; error?: string }
      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          ...(data.code ? { code: data.code } : {}),
          error: data.error || `Input failed (HTTP ${res.status})`
        }
      }
      if (payload.action === 'unblock') {
        this.stopStream()
        this.mode = this.target.hasMjpeg ? 'mjpeg' : 'snapshot'
      }
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }

  stopStream(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = undefined
    }
    if (this.streamReq) {
      const req = this.streamReq
      this.streamReq = null
      req.destroy()
    }
    this.notifyWaiters()
  }

  close(): void {
    this.stopStream()
    this.target = null
    this.latestB64 = ''
    this.seq = 0
  }
}
