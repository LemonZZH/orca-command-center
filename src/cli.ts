import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { RadarRpcError } from './protocol.ts'

export type CliExecOptions = {
  timeoutMs: number
  signal?: AbortSignal
}

export type CliExecResult = {
  stdout: string
  stderr: string
}

export interface CliRunner {
  exec(args: readonly string[], options: CliExecOptions): Promise<CliExecResult>
}

export type CliErrorPayload = {
  code?: string
  message?: string
  data?: Record<string, unknown>
}

export type CliEnvelope<T> =
  | { id?: string; ok: true; result: T }
  | { id?: string; ok: false; error: CliErrorPayload }

export type NodeCliRunnerOptions = {
  command?: string
}

function isExecutableFile(candidate: string): boolean {
  try {
    if (process.platform === 'win32') {
      fs.accessSync(candidate, fs.constants.F_OK)
      return true
    }
    fs.accessSync(candidate, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function resolveOrcaBinary(customCommand?: string): string {
  if (customCommand && customCommand.trim()) {
    return customCommand.trim()
  }
  const fromEnv = process.env.ORCA_CLI_COMMAND || process.env.ORCA_BIN
  if (typeof fromEnv === 'string' && fromEnv.trim() && isExecutableFile(fromEnv.trim())) {
    return fromEnv.trim()
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    const winCandidates = [
      path.join(path.dirname(process.execPath), 'resources', 'bin', 'orca.exe'),
      path.join(localAppData, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
    ]
    for (const candidate of winCandidates) {
      if (isExecutableFile(candidate)) {
        return candidate
      }
    }
    return 'orca.exe'
  }

  const candidates = [
    '/Applications/Orca.app/Contents/Resources/bin/orca',
    '/opt/homebrew/bin/orca',
    '/usr/local/bin/orca',
    path.join(os.homedir(), '.local', 'bin', 'orca')
  ]

  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) {
      return candidate
    }
  }

  return 'orca'
}

function tryParseErrorEnvelope(stdout: string): boolean {
  const trimmed = stdout.trim()
  if (!trimmed.startsWith('{')) {
    return false
  }
  try {
    const parsed = JSON.parse(trimmed) as { ok?: unknown; error?: unknown }
    return parsed.ok === false && typeof parsed.error === 'object' && parsed.error !== null
  } catch {
    return false
  }
}

export function createNodeCliRunner(runnerOptions: NodeCliRunnerOptions = {}): CliRunner {
  const binary = resolveOrcaBinary(runnerOptions.command)
  return {
    exec(args, options) {
      return new Promise((resolve, reject) => {
        execFile(
          binary,
          [...args],
          {
            timeout: options.timeoutMs,
            signal: options.signal,
            maxBuffer: 16 * 1024 * 1024,
            encoding: 'utf8',
            shell: false
          },
          (error, stdout, stderr) => {
            if (!error) {
              resolve({ stdout: stdout ?? '', stderr: stderr ?? '' })
              return
            }
            const errObj = error as Error & {
              code?: string | number
              killed?: boolean
              signal?: string
              stdout?: string
              stderr?: string
            }
            const outText = typeof errObj.stdout === 'string' ? errObj.stdout : stdout ?? ''
            const errText = typeof errObj.stderr === 'string' ? errObj.stderr : stderr ?? ''

            if (errObj.code === 'ENOENT') {
              reject(
                new RadarRpcError(
                  'unavailable',
                  '未检测到本机 orca CLI，请确认 Orca 命令行工具已就绪。'
                )
              )
              return
            }
            if (
              errObj.name === 'AbortError' ||
              errObj.code === 'ABORT_ERR' ||
              errObj.code === 'ETIMEDOUT' ||
              errObj.killed
            ) {
              reject(new RadarRpcError('timeout', '调用 orca CLI 超时或已取消。'))
              return
            }
            if (tryParseErrorEnvelope(outText)) {
              resolve({ stdout: outText, stderr: errText })
              return
            }
            reject(
              new RadarRpcError(
                'action_failed',
                errText.trim() || errObj.message || 'orca CLI 执行失败'
              )
            )
          }
        )
      })
    }
  }
}

export async function runOrcaJson<T>(
  runner: CliRunner,
  args: readonly string[],
  options: CliExecOptions
): Promise<CliEnvelope<T>> {
  const { stdout, stderr } = await runner.exec(args, options)
  const trimmed = stdout.trim()
  if (!trimmed) {
    throw new RadarRpcError('action_failed', stderr.trim() || 'orca CLI 未返回有效 JSON。')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new RadarRpcError('action_failed', 'orca CLI 返回了无法解析的 JSON 输出。')
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new RadarRpcError('action_failed', 'orca CLI 返回了意外的响应结构。')
  }
  const envelope = parsed as {
    id?: unknown
    ok?: unknown
    result?: T
    error?: { code?: unknown; message?: unknown; data?: unknown }
  }
  const id = typeof envelope.id === 'string' && envelope.id.trim() ? envelope.id.trim() : undefined
  if (envelope.ok === true) {
    return id
      ? { id, ok: true, result: envelope.result as T }
      : { ok: true, result: envelope.result as T }
  }
  const code = typeof envelope.error?.code === 'string' ? envelope.error.code : 'action_failed'
  const message =
    typeof envelope.error?.message === 'string'
      ? envelope.error.message
      : stderr.trim() || 'orca CLI 返回失败。'
  const data =
    typeof envelope.error?.data === 'object' &&
    envelope.error.data !== null &&
    !Array.isArray(envelope.error.data)
      ? (envelope.error.data as Record<string, unknown>)
      : undefined
  return {
    ...(id ? { id } : {}),
    ok: false,
    error: data ? { code, message, data } : { code, message }
  }
}
