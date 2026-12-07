// HTTP JSON-RPC Bridge Server: when enabled on a remote Mac/Linux Orca host (such as 10.55.0.2),
// lets a local Orca Desktop's Mobile Launchpad discover projects/devices and run builds natively
// on the remote host without needing SSH.
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { homedir, hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { createSimulator } from '../platforms/ios'
import { extractBuildErrors, logTail } from '../platforms/ios-parse'
import {
  findProjects,
  listConfigurations,
  listDevices,
  listTargets,
  startRun,
  summarizeCrashFile
} from '../platforms'
import { followCommand, isAlive, stopProcessGroup, workDir } from '../platforms/runner'
import type { Device, Platform, RunPhase } from '../types'
import type { RemoteRunPollResult, RemoteRunStartRequest, RemoteRunStartResult } from './types'

export type BridgeServerConfig = {
  bind: string
  port: number
  token: string
  log?: (message: string) => void
}

export type BridgeServerHandle = {
  readonly bind: string
  readonly port: number
  readonly address: string
  close(): Promise<void>
}

const MAX_BODY_BYTES = 1024 * 1024 // 1 MiB
const DEFAULT_MAX_LOG_BYTES = 512 * 1024

function isLoopback(bind: string): boolean {
  return bind === '127.0.0.1' || bind === 'localhost' || bind === '::1'
}

function tokenMatches(expected: string, header: string | undefined): boolean {
  if (!expected || !header) return false
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  if (!match) return false
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(match[1]!, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  })
  res.end(payload)
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function fileFor(workspacePath: string, kind: 'status' | 'build' | 'out'): Promise<string> {
  const hash = createHash('sha1').update(workspacePath).digest('hex').slice(0, 12)
  return join(await workDir(), `${kind}-${hash}.${kind === 'status' ? 'txt' : 'log'}`)
}

async function isAllowedLogPath(filePath: string): Promise<boolean> {
  const target = await realpath(filePath).catch(() => resolve(filePath))
  const allowedRoots = [
    await realpath(await workDir()).catch(() => resolve(join(homedir(), 'tmp'))),
    resolve(join(homedir(), 'Library/Logs/DiagnosticReports'))
  ]
  return allowedRoots.some((root) => target === root || target.startsWith(`${root}/`))
}

async function dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case 'projects.find': {
      const root = String(params.root ?? '')
      if (!root) throw Object.assign(new Error('root is required'), { status: 400 })
      return { projects: await findProjects(root) }
    }
    case 'targets.list': {
      const platform = params.platform as Platform
      const project = String(params.project ?? '')
      if (!project) throw Object.assign(new Error('project is required'), { status: 400 })
      return listTargets(platform, project)
    }
    case 'configurations.list': {
      const platform = params.platform as Platform
      const project = String(params.project ?? '')
      const target = typeof params.target === 'string' ? params.target : undefined
      return { configurations: await listConfigurations(platform, project, target) }
    }
    case 'devices.list': {
      return listDevices()
    }
    case 'simulator.create': {
      const name = String(params.name ?? '')
      const base = params.base as Device
      if (!name || !base) throw Object.assign(new Error('name and base are required'), { status: 400 })
      return { udid: await createSimulator(name, base) }
    }
    case 'run.start': {
      const req = params as unknown as RemoteRunStartRequest
      const statusFile = await fileFor(req.workspacePath, 'status')
      const logFile = await fileFor(req.workspacePath, 'build')
      const outFile = await fileFor(req.workspacePath, 'out')
      await writeFile(statusFile, 'preparing\n', 'utf8')
      const pid = await startRun(
        {
          platform: req.platform,
          config: req.config,
          statusFile,
          logFile,
          openEmulator: req.openEmulator ?? true,
          worktreeId: req.workspaceId
        },
        outFile
      )
      const follow = await followCommand(outFile, pid)
      const result: RemoteRunStartResult = { pid, statusFile, logFile, outFile, followCommand: follow }
      return result
    }
    case 'run.poll': {
      const pid = typeof params.pid === 'number' ? params.pid : undefined
      const statusFile = String(params.statusFile ?? '')
      const logPath = typeof params.logPath === 'string' ? params.logPath : undefined
      const lastRaw = typeof params.lastRaw === 'string' ? params.lastRaw : ''
      const rawStatus = statusFile ? (await readFile(statusFile, 'utf8').catch(() => '')).trim() : ''
      const alive = pid ? isAlive(pid) : false
      const result: RemoteRunPollResult = { alive, rawStatus }
      if (rawStatus && rawStatus !== lastRaw) {
        const [word, ...rest] = rawStatus.split(':')
        const phase = word as RunPhase
        const detail = rest.join(':') || undefined
        if (phase === 'failed' && logPath) {
          const log = await readFile(logPath, 'utf8').catch(() => '')
          if (log) {
            result.errors = extractBuildErrors(log)
            result.logTail = logTail(log)
          }
        } else if (phase === 'crashed' && detail) {
          result.crashPath = detail
          const text = await readFile(detail, 'utf8').catch(() => '')
          if (text) {
            try {
              const { title, summary } = summarizeCrashFile(detail, text)
              result.crashTitle = title
              result.crashSummary = summary.slice(0, 12_000)
            } catch {
              // Keep crashPath even if report format is unrecognized.
            }
          }
        }
      }
      return result
    }
    case 'run.stop': {
      const pid = Number(params.pid)
      if (Number.isFinite(pid) && pid > 0) stopProcessGroup(pid)
      return { stopped: true }
    }
    case 'log.read': {
      const filePath = String(params.path ?? '')
      const maxBytes = Math.min(Number(params.maxBytes) || DEFAULT_MAX_LOG_BYTES, 2 * 1024 * 1024)
      if (!filePath || !(await isAllowedLogPath(filePath))) {
        throw Object.assign(new Error('Path is outside Mobile Launchpad logs'), { status: 403 })
      }
      const content = await readFile(filePath, 'utf8')
      return { content: content.length > maxBytes ? content.slice(-maxBytes) : content }
    }
    default:
      throw Object.assign(new Error(`Unknown bridge method: ${method}`), { status: 404 })
  }
}

/** Starts the authenticated HTTP JSON-RPC Bridge Server on this host. */
export async function startBridgeServer(config: BridgeServerConfig): Promise<BridgeServerHandle> {
  const bind = config.bind.trim() || '0.0.0.0'
  if (!config.token && !isLoopback(bind)) {
    throw new Error('Bridge Server requires a non-empty token when listening on a non-loopback address')
  }
  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (config.token && !tokenMatches(config.token, req.headers.authorization)) {
        sendJson(res, 401, { ok: false, error: 'Invalid or missing bridge token' })
        return
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, { ok: true, platform: process.platform, hostname: hostname() })
        return
      }
      if (req.method === 'POST' && url.pathname === '/rpc') {
        const text = await readBody(req)
        const parsed = JSON.parse(text || '{}') as { method?: string; params?: Record<string, unknown> }
        if (!parsed.method || typeof parsed.method !== 'string') {
          sendJson(res, 400, { ok: false, error: 'Missing method' })
          return
        }
        const result = await dispatch(parsed.method, parsed.params ?? {})
        sendJson(res, 200, { ok: true, result })
        return
      }
      sendJson(res, 404, { ok: false, error: 'Not found' })
    } catch (e) {
      const err = e as Error & { status?: number }
      const status = typeof err.status === 'number' ? err.status : 500
      sendJson(res, status, { ok: false, error: err.message || 'Internal bridge error' })
    }
  })

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(config.port, bind, () => {
      server.removeListener('error', rejectListen)
      resolveListen()
    })
  })

  const addr = server.address()
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.port
  const address = `http://${bind}:${actualPort}`
  config.log?.(`bridge server listening on ${address}`)

  return {
    bind,
    port: actualPort,
    address,
    close(): Promise<void> {
      return new Promise((resolveClose) => {
        server.closeAllConnections?.()
        server.close(() => resolveClose())
      })
    }
  }
}
