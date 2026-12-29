import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Disposable, HostCallError, JsonValue, OrcaWorkerApi } from 'orca/worker'
import { createNodeCliRunner, runOrcaJson, type CliRunner } from './cli.ts'
import {
  buildRadarSnapshot,
  compactSnapshotForWire,
  computeStatusBarState,
  DEFAULT_COST_METRICS,
  DEFAULT_GAME_MODE,
  getDayKeyInTimeZone,
  mergeArchivedRuns,
  parseSettings,
  toEpochMs,
  truncateSnapshotForStorage,
  type RawBotItemRow,
  type RemoteNodeMeta,
  type SourceNodePayload
} from './radar-data.ts'
import {
  COMMAND_OPEN,
  COMMAND_OPEN_BOARD,
  COMMAND_REFRESH,
  DEFAULT_INCLUDE_WINDOWS_REMOTE,
  DEFAULT_MAX_RUNS_FETCH,
  DEFAULT_NOTIFICATIONS_ENABLED,
  DEFAULT_POLL_INTERVAL_SECONDS,
  DEFAULT_TIMEZONE,
  GPU_PROBE_TIMEOUT_MS,
  LOCAL_CLI_TIMEOUT_MS,
  PANEL_ID,
  RadarRpcError,
  STORAGE_KEY_ARCHIVED_RUNS,
  STORAGE_KEY_BOARD_TODOS,
  STORAGE_KEY_EXPIRIES,
  STORAGE_KEY_NOTIFIED,
  STORAGE_KEY_RECENT_FINISHED,
  STORAGE_KEY_SNAPSHOT,
  VALID_MAX_RUNS,
  VALID_POLL_INTERVALS,
  WINDOWS_REMOTE_TIMEOUT_MS,
  type AddBoardTodoInput,
  type AddBoardTodoResult,
  type BoardTodoItem,
  type BotCleanupExecuteInput,
  type BotCleanupExecuteResult,
  type BotCleanupPreviewInput,
  type BotCleanupPreviewResult,
  type BulkAutomationsInput,
  type BulkAutomationsResult,
  type CancelRunInput,
  type CancelRunResult,
  type CloseTerminalInput,
  type CloseTerminalResult,
  type DismissRecentInput,
  type DismissRecentResult,
  type EditAutomationInput,
  type EditAutomationResult,
  type FocusTaskInput,
  type FocusTaskResult,
  type GameModeState,
  type OpenChatInput,
  type OpenChatResult,
  type OpenPopoutInput,
  type OpenPopoutResult,
  type RadarGpuStatus,
  type RadarRecentFinished,
  type RadarRun,
  type RadarSettings,
  type RadarSnapshot,
  type RawAgentEntry,
  type RawAutomation,
  type RawAutomationRun,
  type RawAutomationSummaryItem,
  type RawBotSummary,
  type RawEnvironment,
  type RawTerminalEntry,
  type RawWorkerEntry,
  type RawWorkflowDispatchLink,
  type RawWorktreeEntry,
  type ReadJobLogInput,
  type ReadJobLogResult,
  type ReleaseWorkerInput,
  type ReleaseWorkerResult,
  type RemoteStatus,
  type RunAutomationInput,
  type RunAutomationResult,
  type SearchSessionsInput,
  type SearchSessionsResult,
  type SessionSearchHit,
  type SetNotificationsInput,
  type SetNotificationsResult,
  type SetPollIntervalInput,
  type SetPollIntervalResult,
  type StopWorkerInput,
  type StopWorkerResult,
  type ToggleAutomationInput,
  type ToggleAutomationResult,
  type ToggleGameModeInput,
  type ToggleGameModeResult,
  type UpdateBoardTodoInput,
  type UpdateBoardTodoResult,
  type UpdateSettingsInput,
  type UpdateSettingsResult
} from './protocol.ts'

const STORAGE_KEY_GAME_MODE = 'radar.gameMode.v1'

const DAY_MS = 24 * 60 * 60 * 1000
const RUNS_PAGE_SIZE = 100
const REMOTE_RUNS_LIMIT = 50
const MAX_RUN_PAGES = 5
const MAX_NOTIFIED_KEYS = 100
const MAX_RECENT_FINISHED = 12
const MAX_BOARD_TODOS = 60
const MAX_CLEANUP_BATCH = 100
const GPU_GAMING_FREE_VRAM_THRESHOLD_MB = 4_096

type RawSearchHit = {
  agent?: string | null
  sessionId?: string | null
  title?: string | null
  cwd?: string | null
  updatedAt?: number | string | null
  messageCount?: number | null
  structuredSession?: {
    sessionId?: string | null
    workspaceId?: string | null
  } | null
}

type SearchResultEnvelope = {
  hits?: RawSearchHit[]
}

type BotListResult = {
  bots?: RawBotSummary[]
}

type CliBotItemEntry = {
  uid?: unknown
  number?: unknown
  owner?: { botId?: unknown; name?: unknown } | null
  title?: unknown
  description?: unknown
  doneMeans?: unknown
  closeNote?: unknown
  wait?: { text?: unknown } | null
  status?: unknown
  chat?: { id?: unknown } | null
  createdAt?: unknown
  updatedAt?: unknown
  lastActivityAt?: unknown
  closedAt?: unknown
}

type BotItemsCliListResult = {
  botId?: unknown
  botName?: unknown
  items?: CliBotItemEntry[]
}

type RawBotChatEntry = {
  id?: string
  title?: string | null
  lastActivityAt?: number | string | null
  home?: boolean
  self?: boolean
  closed?: boolean
}

type BotChatsListResult = {
  bot?: string
  chats?: RawBotChatEntry[]
}

type AgentListResult = {
  agents?: RawAgentEntry[]
}

type TerminalListResult = {
  terminals?: RawTerminalEntry[]
}

type WorktreeListResult = {
  worktrees?: RawWorktreeEntry[]
}

type WorkerListResult = {
  workers?: RawWorkerEntry[]
}

type EnvListResult = {
  environments?: RawEnvironment[]
}

type AutomationsListResult = {
  automations?: RawAutomation[]
  items?: RawAutomationSummaryItem[]
}

type AutomationsRunsResult = {
  runs?: RawAutomationRun[]
  nextCursor?: string | null
}

type PluginListResult = {
  plugins?: Array<{
    pluginKey?: unknown
    panels?: Array<{ id?: unknown }>
  }>
}

export type GpuProber = (signal: AbortSignal, configuredUrl?: string) => Promise<RadarGpuStatus | null>
export type BotAvatarRecord = {
  id: string
  name: string
  avatar: string | null
  avatarColor: string | null
  uploadDataUrl?: string | null
}

export type BotItemsReader = () => Promise<RawBotItemRow[]>
export type BotAvatarsReader = () => Promise<BotAvatarRecord[]>
export type WorkflowLinksReader = () => Promise<RawWorkflowDispatchLink[]>

export type GpuUnloader = (
  signal: AbortSignal,
  configuredUrl?: string
) => Promise<{ ok: boolean; message: string }>

export type RadarWorkerDeps = {
  cliRunner?: CliRunner
  gpuProber?: GpuProber
  gpuUnloader?: GpuUnloader
  botItemsReader?: BotItemsReader
  botAvatarsReader?: BotAvatarsReader
  workflowLinksReader?: WorkflowLinksReader
  now?: () => number
  timeZone?: string
  isCheckMode?: boolean
  localCliTimeoutMs?: number
  remoteTimeoutMs?: number
}

const activeTeardowns = new Set<() => void>()
let testDepsOverride: RadarWorkerDeps | undefined

export function setRadarWorkerTestDeps(deps?: RadarWorkerDeps): void {
  testDepsOverride = deps
}

function detectPluginCheckRuntime(): boolean {
  if (process.env.ORCA_PLUGIN_CHECK === '1') {
    return true
  }
  return process.argv.includes('check') && process.argv.includes('plugin')
}

function isHostError(err: unknown): err is HostCallError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
  )
}

function shortErrorCode(err: unknown): string {
  if (err instanceof RadarRpcError) return err.code
  if (isHostError(err)) return err.code
  if (err instanceof Error) return err.name
  return 'unknown_error'
}

function toUserErrorMessage(err: unknown): string {
  if (err instanceof RadarRpcError) return err.message
  if (isHostError(err)) return err.message || err.code
  if (err instanceof Error) return err.message
  return '未知同步错误'
}

function detectFriendlyLocalHostName(): string {
  const raw = (os.hostname() || '').replace(/\.local$/i, '').trim()
  if (process.platform === 'darwin') {
    if (/mac[\s-]*mini/i.test(raw)) return 'Mac mini'
    return raw || 'Mac'
  }
  if (process.platform === 'win32') {
    return raw ? `Windows · ${raw}` : 'Windows'
  }
  return raw || '本机'
}

function makeEmptySnapshot(nowMs: number, timeZone: string, settings: RadarSettings): RadarSnapshot {
  return buildRadarSnapshot({
    nowMs,
    timeZone,
    localHostName: detectFriendlyLocalHostName(),
    settings,
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [],
      worktrees: [],
      automations: [],
      summaryItems: [],
      runs: []
    },
    remote: null,
    remoteStatus: settings.includeWindowsRemote ? 'offline_fallback' : 'disabled',
    remoteHostName: null,
    pollError: null,
    partialWarnings: []
  })
}

function parseCachedSnapshot(raw: JsonValue | null, settings: RadarSettings): RadarSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.automations) || !Array.isArray(obj.runs)) {
    return null
  }
  return {
    ...(obj as unknown as RadarSnapshot),
    localHostName:
      typeof obj.localHostName === 'string' && obj.localHostName.trim()
        ? obj.localHostName.trim()
        : detectFriendlyLocalHostName(),
    botStatuses: Array.isArray(obj.botStatuses)
      ? (obj.botStatuses as RadarSnapshot['botStatuses']).map((b) => ({
          ...b,
          attentionReason:
            b.attentionReason === 'needs_you' || b.attentionReason === 'auto_failed' ? b.attentionReason : null,
          modelLabel: typeof b.modelLabel === 'string' ? b.modelLabel : null,
          specialty: typeof b.specialty === 'string' ? b.specialty : null,
          worktreeId: typeof b.worktreeId === 'string' ? b.worktreeId : null,
          sessions: Array.isArray(b.sessions) ? b.sessions : []
        }))
      : [],
    worktrees: Array.isArray(obj.worktrees) ? (obj.worktrees as RadarSnapshot['worktrees']) : [],
    liveTasks: Array.isArray(obj.liveTasks) ? (obj.liveTasks as RadarSnapshot['liveTasks']) : [],
    nodes: Array.isArray(obj.nodes) ? (obj.nodes as RadarSnapshot['nodes']) : [],
    recentFinished: Array.isArray(obj.recentFinished) ? (obj.recentFinished as RadarRecentFinished[]) : [],
    boardTodos: Array.isArray(obj.boardTodos) ? (obj.boardTodos as BoardTodoItem[]) : [],
    botItems: Array.isArray(obj.botItems) ? (obj.botItems as RadarSnapshot['botItems']) : [],
    workflowEdges: Array.isArray(obj.workflowEdges) ? (obj.workflowEdges as RadarSnapshot['workflowEdges']) : [],
    backgroundJobs: Array.isArray(obj.backgroundJobs) ? (obj.backgroundJobs as RadarSnapshot['backgroundJobs']) : [],
    stalledTasks: Array.isArray(obj.stalledTasks) ? (obj.stalledTasks as RadarSnapshot['stalledTasks']) : [],
    costMetrics:
      obj.costMetrics && typeof obj.costMetrics === 'object'
        ? (obj.costMetrics as RadarSnapshot['costMetrics'])
        : DEFAULT_COST_METRICS,
    gameMode:
      obj.gameMode && typeof obj.gameMode === 'object'
        ? (obj.gameMode as GameModeState)
        : { ...DEFAULT_GAME_MODE, pausedAutomations: [] },
    dailyTrend7d: Array.isArray(obj.dailyTrend7d) ? (obj.dailyTrend7d as RadarSnapshot['dailyTrend7d']) : [],
    scheduleSlots24h: Array.isArray(obj.scheduleSlots24h)
      ? (obj.scheduleSlots24h as RadarSnapshot['scheduleSlots24h'])
      : [],
    archivedRunCount: typeof obj.archivedRunCount === 'number' ? obj.archivedRunCount : 0,
    gpuStatus: obj.gpuStatus && typeof obj.gpuStatus === 'object' ? (obj.gpuStatus as RadarGpuStatus) : null,
    settings
  }
}

function createDefaultGpuProber(): GpuProber {
  return async (parentSignal: AbortSignal, configuredUrl?: string): Promise<RadarGpuStatus | null> => {
    const rawSetting = typeof configuredUrl === 'string' ? configuredUrl.trim() : ''
    if (/^(off|none|false|disabled)$/i.test(rawSetting)) {
      return null
    }
    const normalizedSetting =
      rawSetting && /^https?:\/\//i.test(rawSetting)
        ? /\/health\/?$/i.test(rawSetting)
          ? rawSetting
          : `${rawSetting.replace(/\/+$/, '')}/health`
        : rawSetting
    const endpoint = normalizedSetting || 'http://127.0.0.1:18081/health'
    if (!/^https?:\/\//i.test(endpoint)) {
      return null
    }
    const { signal, cleanup } = linkAbortSignals(parentSignal, GPU_PROBE_TIMEOUT_MS)
    try {
      const res = await fetch(endpoint, { signal })
      if (!res.ok) return null
      const data = (await res.json()) as {
        ok?: boolean
        gpu?: {
          gpu?: string
          vram_total_mb?: number
          vram_used_mb?: number
          vram_free_mb?: number
          gpu_util_pct?: number
        }
      }
      if (!data?.ok || !data.gpu) return null
      const total = typeof data.gpu.vram_total_mb === 'number' ? Math.round(data.gpu.vram_total_mb) : 0
      const used = typeof data.gpu.vram_used_mb === 'number' ? Math.round(data.gpu.vram_used_mb) : 0
      const free = typeof data.gpu.vram_free_mb === 'number' ? Math.round(data.gpu.vram_free_mb) : Math.max(0, total - used)
      if (total <= 0) return null
      return {
        online: true,
        gpuName: typeof data.gpu.gpu === 'string' && data.gpu.gpu.trim() ? data.gpu.gpu.trim() : 'RTX GPU',
        vramFreeMb: free,
        vramUsedMb: used,
        vramTotalMb: total,
        gpuUtilPct: typeof data.gpu.gpu_util_pct === 'number' ? Math.round(data.gpu.gpu_util_pct) : null,
        gamingBusy: free < GPU_GAMING_FREE_VRAM_THRESHOLD_MB
      }
    } catch {
      return null
    } finally {
      cleanup()
    }
  }
}

function createDefaultGpuUnloader(): GpuUnloader {
  return async (parentSignal: AbortSignal, configuredUrl?: string): Promise<{ ok: boolean; message: string }> => {
    const rawSetting = typeof configuredUrl === 'string' ? configuredUrl.trim() : ''
    if (/^(off|none|false|disabled)$/i.test(rawSetting)) {
      return { ok: false, message: 'GPU Hub 探测已关闭' }
    }
    const base = rawSetting
      ? rawSetting.replace(/\/health\/?$/i, '').replace(/\/+$/, '')
      : 'http://127.0.0.1:18081'
    if (!/^https?:\/\//i.test(base)) {
      return { ok: false, message: '无效的 GPU Hub 地址' }
    }
    const endpoint = `${base}/v1/gpu/unload`
    const { signal, cleanup } = linkAbortSignals(parentSignal, Math.max(4_000, GPU_PROBE_TIMEOUT_MS))
    try {
      const res = await fetch(endpoint, { method: 'POST', signal })
      if (!res.ok) {
        return { ok: false, message: `GPU Hub 卸载返回 HTTP ${res.status}` }
      }
      return { ok: true, message: '已请求 Windows GPU Hub 卸载常驻模型显存' }
    } catch (err) {
      return {
        ok: false,
        message: `Windows GPU Hub 未响应（${err instanceof Error ? err.message : '网络超时'}）`
      }
    } finally {
      cleanup()
    }
  }
}

function linkAbortSignals(parent: AbortSignal, timeoutMs: number): {
  signal: AbortSignal
  cleanup: () => void
} {
  const controller = new AbortController()
  const onParentAbort = (): void => {
    controller.abort()
  }
  if (parent.aborted) {
    controller.abort()
  } else {
    parent.addEventListener('abort', onParentAbort, { once: true })
  }
  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer)
      parent.removeEventListener('abort', onParentAbort)
    }
  }
}

function resolveLocalBotItemsDbPath(): string {
  const override = process.env.ORCA_BOT_ITEMS_DB
  if (typeof override === 'string' && override.trim()) {
    return override.trim()
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Orca', 'bot-items.sqlite')
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'Orca', 'bot-items.sqlite')
  }
  return path.join(os.homedir(), '.config', 'Orca', 'bot-items.sqlite')
}

function resolveOrcaDataDir(): string {
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'orca')
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'orca')
  }
  return path.join(os.homedir(), '.config', 'orca')
}

function resolveLocalProfileStateDbPath(): string | null {
  const override = process.env.ORCA_PROFILE_STATE_DB
  if (typeof override === 'string' && override.trim() && existsSync(override.trim())) {
    return override.trim()
  }
  const base = resolveOrcaDataDir()
  const idxPath = path.join(base, 'orca-profile-index.json')
  let activeProfileId = 'local-default'
  try {
    if (existsSync(idxPath)) {
      const idx = JSON.parse(readFileSync(idxPath, 'utf8')) as { activeProfileId?: unknown }
      if (typeof idx?.activeProfileId === 'string' && idx.activeProfileId.trim()) {
        activeProfileId = idx.activeProfileId.trim()
      }
    }
  } catch {
    // Fallback to local-default
  }
  const primary = path.join(base, 'profiles', activeProfileId, 'profile-state.db')
  if (existsSync(primary)) return primary
  const fallback = path.join(base, 'profiles', 'local-default', 'profile-state.db')
  return existsSync(fallback) ? fallback : null
}

function makeCompactAvatarDataUrl(fullPath: string, cacheTag: string): string | null {
  try {
    const st = statSync(fullPath)
    if (st.size <= 0 || st.size > 4 * 1024 * 1024) return null

    // Small images (<= 24 KB) can be inlined directly without resizing
    if (st.size <= 24 * 1024) {
      const buf = readFileSync(fullPath)
      const mime = fullPath.endsWith('.webp')
        ? 'image/webp'
        : fullPath.endsWith('.jpg') || fullPath.endsWith('.jpeg')
          ? 'image/jpeg'
          : 'image/png'
      return `data:${mime};base64,${buf.toString('base64')}`
    }

    // Resize high-res 512px-2000px custom avatar.png to a crisp cached 96x96 JPEG (~4 KB)
    const thumbDir = path.join(os.tmpdir(), 'orca-radar-avatar-thumbs')
    mkdirSync(thumbDir, { recursive: true })
    const safeTag = cacheTag.replace(/[^a-zA-Z0-9._-]/g, '_')
    const thumbPath = path.join(thumbDir, `${safeTag}-${Math.trunc(st.mtimeMs)}.jpg`)
    if (!existsSync(thumbPath)) {
      if (process.platform === 'darwin') {
        execFileSync('/usr/bin/sips', ['-Z', '96', '-s', 'format', 'jpeg', '-s', 'formatOptions', '86', fullPath, '--out', thumbPath], {
          stdio: 'ignore',
          timeout: 4_000
        })
      } else {
        execFileSync(
          'ffmpeg',
          ['-y', '-loglevel', 'error', '-i', fullPath, '-vf', 'scale=96:96:force_original_aspect_ratio=increase,crop=96:96', '-frames:v', '1', '-q:v', '4', thumbPath],
          { stdio: 'ignore', timeout: 5_000 }
        )
      }
    }
    if (existsSync(thumbPath)) {
      const tbuf = readFileSync(thumbPath)
      if (tbuf.byteLength > 0 && tbuf.byteLength <= 48 * 1024) {
        return `data:image/jpeg;base64,${tbuf.toString('base64')}`
      }
    }
  } catch {
    // Fallback if resize tool unavailable
  }
  return null
}

function tryReadBotUploadAvatar(folderName: string | null | undefined, cacheTag: string): string | null {
  if (!folderName || typeof folderName !== 'string') return null
  const safeFolder = path.basename(folderName.trim())
  if (!safeFolder) return null
  const botsRoot = path.join(os.homedir(), '.orca', 'bots')
  for (const fname of ['avatar.png', 'avatar.webp', 'avatar.jpg']) {
    const full = path.join(botsRoot, safeFolder, fname)
    if (!existsSync(full)) continue
    const dataUrl = makeCompactAvatarDataUrl(full, `${safeFolder}-${cacheTag}`)
    if (dataUrl) return dataUrl
  }
  return null
}

function createDefaultBotAvatarsReader(): BotAvatarsReader {
  return async (): Promise<BotAvatarRecord[]> => {
    const byId = new Map<string, BotAvatarRecord>()

    const dbPath = resolveLocalProfileStateDbPath()
    if (dbPath) {
      try {
        const sqliteMod = (await import('node:sqlite')) as {
          DatabaseSync?: new (file: string, opts?: { readOnly?: boolean }) => {
            prepare(sql: string): { get(): { payload?: unknown } | undefined }
            close(): void
          }
        }
        if (sqliteMod?.DatabaseSync) {
          const db = new sqliteMod.DatabaseSync(dbPath, { readOnly: true })
          try {
            const row = db.prepare("SELECT payload FROM profile_state_documents WHERE domain='bots'").get()
            if (typeof row?.payload === 'string' && row.payload.trim()) {
              const parsed = JSON.parse(row.payload) as Array<{
                id?: unknown
                name?: unknown
                avatar?: unknown
                avatarColor?: unknown
                folder?: unknown
              }>
              if (Array.isArray(parsed)) {
                for (const b of parsed) {
                  const id = typeof b?.id === 'string' ? b.id.trim() : ''
                  const name = typeof b?.name === 'string' ? b.name.trim() : ''
                  if (!id && !name) continue
                  const avatar = typeof b?.avatar === 'string' && b.avatar.trim() ? b.avatar.trim() : null
                  const avatarColor =
                    typeof b?.avatarColor === 'string' && /^#[0-9a-f]{6}$/i.test(b.avatarColor.trim())
                      ? b.avatarColor.trim()
                      : null
                  const folder = typeof b?.folder === 'string' ? b.folder.trim() : null
                  const uploadDataUrl = avatar?.startsWith('upload:') ? tryReadBotUploadAvatar(folder, avatar) : null
                  byId.set(id || name, { id, name, avatar, avatarColor, uploadDataUrl })
                }
              }
            }
          } finally {
            db.close()
          }
        }
      } catch {
        // Fallback to ~/.orca/bots/*/bot.json below
      }
    }

    const botsDir = path.join(os.homedir(), '.orca', 'bots')
    if (existsSync(botsDir)) {
      try {
        for (const entry of readdirSync(botsDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue
          const metaPath = path.join(botsDir, entry.name, 'bot.json')
          if (!existsSync(metaPath)) continue
          try {
            const b = JSON.parse(readFileSync(metaPath, 'utf8')) as {
              id?: unknown
              name?: unknown
              avatar?: unknown
              avatarColor?: unknown
            }
            const id = typeof b?.id === 'string' ? b.id.trim() : ''
            const name = typeof b?.name === 'string' ? b.name.trim() : ''
            const key = id || name
            if (!key || byId.has(key)) continue
            const avatar = typeof b?.avatar === 'string' && b.avatar.trim() ? b.avatar.trim() : null
            const avatarColor =
              typeof b?.avatarColor === 'string' && /^#[0-9a-f]{6}$/i.test(b.avatarColor.trim())
                ? b.avatarColor.trim()
                : null
            const uploadDataUrl = avatar?.startsWith('upload:') ? tryReadBotUploadAvatar(entry.name, avatar) : null
            byId.set(key, { id, name, avatar, avatarColor, uploadDataUrl })
          } catch {
            // Skip invalid bot.json
          }
        }
      } catch {
        // Ignore unreadable ~/.orca/bots
      }
    }

    return Array.from(byId.values())
  }
}

let cachedInstalledMascots: Record<string, string> | null = null

function loadInstalledOrcaMascotAssets(): Record<string, string> {
  if (cachedInstalledMascots) return cachedInstalledMascots
  const out: Record<string, string> = {}
  const candidates: string[] = []
  const envRes = process.env.ORCA_APP_ASSETS_DIR
  if (typeof envRes === 'string' && envRes.trim()) candidates.push(envRes.trim())
  if (process.platform === 'darwin') {
    candidates.push('/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets')
    candidates.push(path.join(os.homedir(), 'Applications', 'Orca.app', 'Contents', 'Resources', 'app.asar.unpacked', 'out', 'renderer', 'assets'))
  } else if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    candidates.push(path.join(localApp, 'Programs', 'orca', 'resources', 'app.asar.unpacked', 'out', 'renderer', 'assets'))
    candidates.push(path.join(localApp, 'Programs', 'Orca', 'resources', 'app.asar.unpacked', 'out', 'renderer', 'assets'))
  } else {
    candidates.push('/opt/Orca/resources/app.asar.unpacked/out/renderer/assets')
  }

  for (const dir of candidates) {
    if (!existsSync(dir)) continue
    try {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith('.webp') || file.includes('-rim-') || file.includes('-cut-')) continue
        const m = /^([A-Z]\d)-.+\.webp$/.exec(file)
        if (!m) continue
        const mascotId = m[1]
        if (out[mascotId]) continue
        const buf = readFileSync(path.join(dir, file))
        if (buf.byteLength > 0 && buf.byteLength < 64 * 1024) {
          out[mascotId] = `data:image/webp;base64,${buf.toString('base64')}`
        }
      }
      if (Object.keys(out).length > 0) break
    } catch {
      // Try next candidate
    }
  }
  cachedInstalledMascots = out
  return out
}

const PEER_AVATAR_PORT = 18422

function extractLanHostFromEnvironment(envItem: { endpoints?: Array<{ endpoint?: string }> } | undefined): string | null {
  const endpoints = Array.isArray(envItem?.endpoints) ? envItem.endpoints : []
  for (const ep of endpoints) {
    if (typeof ep?.endpoint !== 'string') continue
    try {
      const u = new URL(ep.endpoint)
      if (u.hostname && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
        return u.hostname
      }
    } catch {
      // Skip non-URL endpoint
    }
  }
  return null
}

function createDefaultWorkflowLinksReader(): WorkflowLinksReader {
  return async (): Promise<RawWorkflowDispatchLink[]> => {
    const byDispatch = new Map<string, RawWorkflowDispatchLink>()
    const baseDir = resolveOrcaDataDir()
    const botWorkPath = path.join(baseDir, 'bot-work.sqlite')
    const botItemsPath = resolveLocalBotItemsDbPath()

    try {
      const sqliteMod = (await import('node:sqlite')) as {
        DatabaseSync?: new (file: string, opts?: { readOnly?: boolean }) => {
          prepare(sql: string): { all(): Array<Record<string, unknown>> }
          close(): void
        }
      }
      if (!sqliteMod?.DatabaseSync) return []

      if (existsSync(botWorkPath)) {
        const db = new sqliteMod.DatabaseSync(botWorkPath, { readOnly: true })
        try {
          const rows = db
            .prepare(
              'SELECT dispatch_id, bot_id, host, created_at, closed_at, close_reason FROM bot_work ORDER BY created_at DESC LIMIT 80'
            )
            .all()
          for (const r of rows) {
            const did = typeof r.dispatch_id === 'string' ? r.dispatch_id.trim() : ''
            if (!did) continue
            byDispatch.set(did, {
              dispatchId: did,
              botId: typeof r.bot_id === 'string' && r.bot_id.trim() ? r.bot_id.trim() : null,
              host: typeof r.host === 'string' ? r.host : null,
              createdAtMs: toEpochMs(r.created_at, null),
              closedAtMs: toEpochMs(r.closed_at, null),
              closeReason: typeof r.close_reason === 'string' ? r.close_reason : null
            })
          }
        } finally {
          db.close()
        }
      }

      if (existsSync(botItemsPath)) {
        const db = new sqliteMod.DatabaseSync(botItemsPath, { readOnly: true })
        try {
          const rows = db
            .prepare(
              "SELECT l.ref AS dispatch_id, i.owner_bot_id AS bot_id, i.number AS item_number, i.title AS item_title, i.last_activity_at AS updated_at FROM item_links l JOIN items i ON i.uid = l.item_uid WHERE l.kind = 'dispatch' ORDER BY l.added_event DESC LIMIT 80"
            )
            .all()
          for (const r of rows) {
            const did = typeof r.dispatch_id === 'string' ? r.dispatch_id.trim() : ''
            if (!did) continue
            const prev = byDispatch.get(did)
            byDispatch.set(did, {
              dispatchId: did,
              botId: prev?.botId ?? (typeof r.bot_id === 'string' && r.bot_id.trim() ? r.bot_id.trim() : null),
              itemNumber: typeof r.item_number === 'number' ? Math.trunc(r.item_number) : prev?.itemNumber ?? null,
              itemTitle: typeof r.item_title === 'string' && r.item_title.trim() ? r.item_title.trim() : prev?.itemTitle ?? null,
              host: prev?.host ?? null,
              createdAtMs: prev?.createdAtMs ?? toEpochMs(r.updated_at, null),
              closedAtMs: prev?.closedAtMs ?? null,
              closeReason: prev?.closeReason ?? null
            })
          }
        } finally {
          db.close()
        }
      }
    } catch {
      // Best-effort read of local workflow link DBs
    }

    return Array.from(byDispatch.values())
  }
}

function createDefaultBotItemsReader(): BotItemsReader {
  return async (): Promise<RawBotItemRow[]> => {
    const dbPath = resolveLocalBotItemsDbPath()
    if (!existsSync(dbPath)) {
      return []
    }
    try {
      const sqliteMod = (await import('node:sqlite')) as {
        DatabaseSync?: new (file: string, opts?: { readOnly?: boolean }) => {
          prepare(sql: string): { all(): RawBotItemRow[] }
          close(): void
        }
      }
      if (!sqliteMod?.DatabaseSync) {
        return []
      }
      const db = new sqliteMod.DatabaseSync(dbPath, { readOnly: true })
      try {
        const openRows = db
          .prepare(
            "SELECT uid, number, owner_bot_id, chat_id, title, description, done_means, close_note, status, created_at, updated_at, last_activity_at, closed_at FROM items WHERE status NOT IN ('done', 'canceled') ORDER BY last_activity_at DESC LIMIT 60"
          )
          .all()
        const closedRows = db
          .prepare(
            "SELECT uid, number, owner_bot_id, chat_id, title, description, done_means, close_note, status, created_at, updated_at, last_activity_at, closed_at FROM items WHERE status IN ('done', 'canceled') ORDER BY last_activity_at DESC LIMIT 80"
          )
          .all()
        return [...openRows, ...closedRows]
      } finally {
        db.close()
      }
    } catch {
      return []
    }
  }
}

export function createRadarWorker(orca: OrcaWorkerApi, deps: RadarWorkerDeps = {}): () => void {
  const cliRunner = deps.cliRunner ?? createNodeCliRunner()
  const gpuProber = deps.gpuProber ?? createDefaultGpuProber()
  const gpuUnloader = deps.gpuUnloader ?? createDefaultGpuUnloader()
  const botItemsReader = deps.botItemsReader ?? createDefaultBotItemsReader()
  const botAvatarsReader = deps.botAvatarsReader ?? createDefaultBotAvatarsReader()
  const workflowLinksReader = deps.workflowLinksReader ?? createDefaultWorkflowLinksReader()
  const isRealRuntime = !deps.cliRunner && !(deps.isCheckMode ?? detectPluginCheckRuntime())
  const now = deps.now ?? (() => Date.now())
  const timeZone = deps.timeZone ?? DEFAULT_TIMEZONE
  const isCheckMode = deps.isCheckMode ?? detectPluginCheckRuntime()
  const localCliTimeoutMs = deps.localCliTimeoutMs ?? LOCAL_CLI_TIMEOUT_MS
  const remoteTimeoutMs = deps.remoteTimeoutMs ?? WINDOWS_REMOTE_TIMEOUT_MS

  let disposed = false
  let initialized = false
  let hasCompletedFirstPoll = false
  let cachedPluginKey: string | null = null
  let discoveredPeerGpuUrl: string | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let inFlightPoll: Promise<RadarSnapshot> | null = null
  let notifiedAlertKeys: string[] = []
  let archivedRuns: RadarRun[] = []
  let expiryMap: Record<string, number> = {}
  let recentFinished: RadarRecentFinished[] = []
  let boardTodos: BoardTodoItem[] = []
  let gameModeState: GameModeState = { ...DEFAULT_GAME_MODE, pausedAutomations: [] }
  const seenFinishedRunIds = new Set<string>()
  const lifecycleController = new AbortController()
  const disposables: Disposable[] = []
  const rpcDispatchMap = new Map<string, (input: unknown, ctx: { signal: AbortSignal }) => Promise<JsonValue>>()
  let popoutServer: Server | null = null
  let popoutPort: number | null = null
  let peerAvatarServer: Server | null = null
  const popoutToken = randomBytes(16).toString('hex')
  const sseClients = new Set<ServerResponse>()
  let latestLocalAvatarRecords: BotAvatarRecord[] = []
  let latestLocalWorkflowLinks: RawWorkflowDispatchLink[] = []
  const remoteAvatarUploads = new Map<string, string>()
  const remotePeerAvatarCache = new Map<string, { fetchedAt: number; records: BotAvatarRecord[] }>()
  const remotePeerWorkflowLinksCache = new Map<string, { fetchedAt: number; links: RawWorkflowDispatchLink[] }>()

  const enrichBotsWithAvatars = (
    bots: readonly RawBotSummary[],
    records: readonly BotAvatarRecord[]
  ): RawBotSummary[] => {
    if (!records || records.length === 0) return [...bots]
    const byId = new Map<string, BotAvatarRecord>()
    const byName = new Map<string, BotAvatarRecord>()
    for (const r of records) {
      if (r.id) byId.set(r.id, r)
      if (r.name) byName.set(r.name.toLowerCase(), r)
      if (r.uploadDataUrl && r.avatar?.startsWith('upload:')) {
        remoteAvatarUploads.set(`${r.id || r.name}|${r.avatar}`, r.uploadDataUrl)
      }
    }
    return bots.map((b) => {
      const id = typeof b?.id === 'string' ? b.id.trim() : ''
      const name = typeof b?.name === 'string' ? b.name.trim().toLowerCase() : ''
      const rec = (id ? byId.get(id) : undefined) || (name ? byName.get(name) : undefined)
      if (!rec) return b
      return {
        ...b,
        avatar: b.avatar || rec.avatar || null,
        avatarColor: b.avatarColor || rec.avatarColor || null
      }
    })
  }

  const fetchRemotePeerAvatars = async (
    envName: string,
    peerHost: string | null,
    parentSignal: AbortSignal
  ): Promise<BotAvatarRecord[]> => {
    if (!peerHost || !isRealRuntime) return []
    const cacheKey = `${envName.toLowerCase()}@${peerHost}`
    const cached = remotePeerAvatarCache.get(cacheKey)
    if (cached && now() - cached.fetchedAt < 60_000) {
      return cached.records
    }
    const { signal, cleanup } = linkAbortSignals(parentSignal, 1_500)
    try {
      const res = await fetch(`http://${peerHost}:${PEER_AVATAR_PORT}/peer/bot-avatars`, {
        signal,
        headers: { accept: 'application/json' }
      })
      if (!res.ok) return cached?.records ?? []
      const data = (await res.json()) as { bots?: BotAvatarRecord[] }
      const records = Array.isArray(data?.bots) ? data.bots : []
      remotePeerAvatarCache.set(cacheKey, { fetchedAt: now(), records })
      return records
    } catch {
      return cached?.records ?? []
    } finally {
      cleanup()
    }
  }

  const fetchRemotePeerWorkflowLinks = async (
    envName: string,
    peerHost: string | null,
    parentSignal: AbortSignal
  ): Promise<RawWorkflowDispatchLink[]> => {
    if (!peerHost || !isRealRuntime) return []
    const cacheKey = `${envName.toLowerCase()}@${peerHost}`
    const cached = remotePeerWorkflowLinksCache.get(cacheKey)
    if (cached && now() - cached.fetchedAt < 45_000) {
      return cached.links
    }
    const { signal, cleanup } = linkAbortSignals(parentSignal, 1_500)
    try {
      const res = await fetch(`http://${peerHost}:${PEER_AVATAR_PORT}/peer/workflow-links`, {
        signal,
        headers: { accept: 'application/json' }
      })
      if (!res.ok) return cached?.links ?? []
      const data = (await res.json()) as { links?: RawWorkflowDispatchLink[] }
      const links = Array.isArray(data?.links) ? data.links : []
      remotePeerWorkflowLinksCache.set(cacheKey, { fetchedAt: now(), links })
      return links
    } catch {
      return cached?.links ?? []
    } finally {
      cleanup()
    }
  }

  const startPeerAvatarServer = (): void => {
    if (!isRealRuntime || peerAvatarServer) return
    try {
      const srv = createServer((req, res) => {
        const pathname = (req.url || '/').split('?')[0]
        if (pathname === '/peer/bot-avatars' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
          })
          res.end(JSON.stringify({ bots: latestLocalAvatarRecords }))
          return
        }
        if (pathname === '/peer/workflow-links' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
          })
          res.end(JSON.stringify({ links: latestLocalWorkflowLinks }))
          return
        }
        res.writeHead(404)
        res.end('Not Found')
      })
      srv.on('error', () => {
        peerAvatarServer = null
      })
      srv.listen(PEER_AVATAR_PORT, '0.0.0.0')
      peerAvatarServer = srv
    } catch {
      peerAvatarServer = null
    }
  }
  startPeerAvatarServer()

  const panelRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'panel')
  const ALLOWED_PANEL_FILES: Record<string, { file: string; mime: string }> = {
    '/': { file: 'index.html', mime: 'text/html; charset=utf-8' },
    '/index.html': { file: 'index.html', mime: 'text/html; charset=utf-8' },
    '/app.js': { file: 'app.js', mime: 'application/javascript; charset=utf-8' },
    '/icons.mjs': { file: 'icons.mjs', mime: 'application/javascript; charset=utf-8' },
    '/sprites.mjs': { file: 'sprites.mjs', mime: 'application/javascript; charset=utf-8' },
    '/office3d.mjs': { file: 'office3d.mjs', mime: 'application/javascript; charset=utf-8' },
    '/vendor/three.module.min.js': { file: 'vendor/three.module.min.js', mime: 'application/javascript; charset=utf-8' },
    '/vendor/three.core.min.js': { file: 'vendor/three.core.min.js', mime: 'application/javascript; charset=utf-8' },
    '/markdown.mjs': { file: 'markdown.mjs', mime: 'application/javascript; charset=utf-8' },
    '/styles.css': { file: 'styles.css', mime: 'text/css; charset=utf-8' }
  }

  const broadcastSnapshot = (snapshot: RadarSnapshot): void => {
    const wire = compactSnapshotForWire(snapshot)
    orca.panels.post('radar.updated', wire as unknown as JsonValue)
    if (sseClients.size > 0) {
      const payload = `event: radar.updated\ndata: ${JSON.stringify(wire)}\n\n`
      for (const res of Array.from(sseClients)) {
        try {
          res.write(payload)
        } catch {
          sseClients.delete(res)
        }
      }
    }
  }

  const registerPanelHandler = (
    name: string,
    fn: (input: unknown, ctx: { signal: AbortSignal }) => Promise<JsonValue>
  ): void => {
    rpcDispatchMap.set(name, fn)
    disposables.push(orca.panels.handle(name, fn))
  }

  const readJsonBody = (req: IncomingMessage): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      let total = 0
      req.on('data', (chunk: Buffer) => {
        total += chunk.length
        if (total > 512 * 1024) {
          reject(new Error('Request body too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        if (chunks.length === 0) {
          resolve({})
          return
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch {
          reject(new Error('Invalid JSON body'))
        }
      })
      req.on('error', reject)
    })

  const ensurePopoutServer = async (): Promise<number> => {
    if (popoutServer && popoutPort !== null) {
      return popoutPort
    }
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
      const pathname = reqUrl.pathname

      if (pathname === '/api/events') {
        if (reqUrl.searchParams.get('token') !== popoutToken) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('Forbidden')
          return
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive'
        })
        res.write(`event: radar.updated\ndata: ${JSON.stringify(compactSnapshotForWire(currentSnapshot))}\n\n`)
        sseClients.add(res)
        req.on('close', () => {
          sseClients.delete(res)
        })
        return
      }

      if (pathname === '/api/rpc' && req.method === 'POST') {
        const hdrToken = req.headers['x-radar-token']
        const queryToken = reqUrl.searchParams.get('token')
        if (hdrToken !== popoutToken && queryToken !== popoutToken) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: 'Forbidden' }))
          return
        }
        void (async () => {
          try {
            const body = (await readJsonBody(req)) as { name?: unknown; input?: unknown }
            const methodName = typeof body?.name === 'string' ? body.name : ''
            const handler = rpcDispatchMap.get(methodName)
            if (!handler) {
              res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ ok: false, error: `Unknown method: ${methodName}` }))
              return
            }
            const rpcInput =
              body?.input && typeof body.input === 'object' && !Array.isArray(body.input)
                ? { ...(body.input as Record<string, unknown>), fromPopout: true }
                : body?.input
            const output = await handler(rpcInput, { signal: lifecycleController.signal })
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: true, output }))
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: false, error: toUserErrorMessage(err) }))
          }
        })()
        return
      }

      const asset = ALLOWED_PANEL_FILES[pathname]
      if (asset && (req.method === 'GET' || req.method === 'HEAD')) {
        try {
          const fullPath = path.join(panelRootDir, asset.file)
          const content = readFileSync(fullPath)
          res.writeHead(200, {
            'Content-Type': asset.mime,
            'Cache-Control': 'no-store'
          })
          res.end(req.method === 'HEAD' ? undefined : content)
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('Not Found')
        }
        return
      }

      if (
        (pathname.startsWith('/vendor/') || pathname.startsWith('/assets3d/')) &&
        (req.method === 'GET' || req.method === 'HEAD')
      ) {
        const rel = pathname.slice(1)
        const resolved = path.resolve(panelRootDir, rel)
        const allowedBase = path.resolve(panelRootDir) + path.sep
        const ext = path.extname(resolved).toLowerCase()
        const mimeMap: Record<string, string> = {
          '.js': 'application/javascript; charset=utf-8',
          '.mjs': 'application/javascript; charset=utf-8',
          '.glb': 'model/gltf-binary',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.webp': 'image/webp'
        }
        const mime = mimeMap[ext]
        if (mime && resolved.startsWith(allowedBase) && existsSync(resolved)) {
          try {
            const content = readFileSync(resolved)
            res.writeHead(200, {
              'Content-Type': mime,
              'Cache-Control': 'public, max-age=3600'
            })
            res.end(req.method === 'HEAD' ? undefined : content)
          } catch {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
            res.end('Not Found')
          }
          return
        }
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not Found')
    })

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
    const addr = server.address()
    if (!addr || typeof addr === 'string') {
      server.close()
      throw new Error('无法分配本地看板端口')
    }
    popoutServer = server
    popoutPort = addr.port
    return popoutPort
  }

  const openPopoutBoard = async (input: OpenPopoutInput = {}): Promise<OpenPopoutResult> => {
    if (isCheckMode) {
      return { ok: true, url: 'http://127.0.0.1:0/?standalone=1&tab=board' }
    }
    try {
      const port = await ensurePopoutServer()
      const tab =
        input?.tab === 'office' ||
        input?.tab === 'workflow' ||
        input?.tab === 'ops' ||
        input?.tab === 'items' ||
        input?.tab === 'workspaces' ||
        input?.tab === 'timeline' ||
        input?.tab === 'automations' ||
        input?.tab === 'bots'
          ? input.tab
          : 'board'
      const url = `http://127.0.0.1:${port}/?standalone=1&tab=${tab}&token=${popoutToken}`

      if (process.platform === 'darwin') {
        const macCandidates = [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
          '/Applications/Arc.app/Contents/MacOS/Arc'
        ]
        const browserBin = macCandidates.find((p) => existsSync(p))
        if (browserBin) {
          const child = spawn(browserBin, [`--app=${url}`, '--window-size=1440,920'], {
            detached: true,
            stdio: 'ignore'
          })
          child.unref()
        } else {
          const child = spawn('open', [url], { detached: true, stdio: 'ignore' })
          child.unref()
        }
      } else if (process.platform === 'win32') {
        const pf = process.env.ProgramFiles || 'C:\\Program Files'
        const pfx86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
        const localApp = process.env.LOCALAPPDATA || ''
        const winCandidates = [
          path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(pfx86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          localApp ? path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
          path.join(pfx86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        ].filter(Boolean)
        const browserBin = winCandidates.find((p) => existsSync(p))
        if (browserBin) {
          const child = spawn(browserBin, [`--app=${url}`, '--window-size=1440,920'], {
            detached: true,
            stdio: 'ignore'
          })
          child.unref()
        } else {
          const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' })
          child.unref()
        }
      } else {
        const linuxCandidates = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
        const browserBin = linuxCandidates.find((p) => existsSync(p))
        if (browserBin) {
          const child = spawn(browserBin, [`--app=${url}`, '--window-size=1440,920'], {
            detached: true,
            stdio: 'ignore'
          })
          child.unref()
        } else {
          const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' })
          child.unref()
        }
      }

      return { ok: true, url, message: '已弹出大屏任务看板窗口' }
    } catch (err) {
      return { ok: false, message: toUserErrorMessage(err) }
    }
  }

  let currentSettings: RadarSettings = {
    pollIntervalSeconds: DEFAULT_POLL_INTERVAL_SECONDS,
    notificationsEnabled: DEFAULT_NOTIFICATIONS_ENABLED,
    includeWindowsRemote: DEFAULT_INCLUDE_WINDOWS_REMOTE,
    maxRunsFetch: DEFAULT_MAX_RUNS_FETCH,
    gpuHubUrl: ''
  }
  let currentSnapshot: RadarSnapshot = makeEmptySnapshot(now(), timeZone, currentSettings)

  const clearPollTimer = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  const scheduleNextPoll = (): void => {
    clearPollTimer()
    if (disposed || isCheckMode) {
      return
    }
    const delayMs = currentSettings.pollIntervalSeconds * 1000
    pollTimer = setTimeout(() => {
      pollTimer = null
      if (!disposed) {
        void pollOnce()
      }
    }, delayMs)
  }

  const safeUpdateStatusBar = async (snapshot: RadarSnapshot): Promise<void> => {
    if (disposed || !orca.host.has('statusBar.update')) {
      return
    }
    try {
      await orca.host.call('statusBar.update', computeStatusBarState(snapshot))
    } catch (err) {
      orca.log(`automation-radar: statusBar.update failed (${shortErrorCode(err)})`)
    }
  }

  const safeStorageGet = async (key: string): Promise<JsonValue | null> => {
    try {
      return await orca.storage.get(key)
    } catch (err) {
      orca.log(`automation-radar: storage.get(${key}) failed (${shortErrorCode(err)})`)
      return null
    }
  }

  const safeStorageSet = async (key: string, value: JsonValue): Promise<void> => {
    try {
      await orca.storage.set(key, value)
    } catch (err) {
      orca.log(`automation-radar: storage.set(${key}) failed (${shortErrorCode(err)})`)
    }
  }

  const loadSettings = async (): Promise<RadarSettings> => {
    try {
      const raw = await orca.settings.get()
      currentSettings = parseSettings(raw)
    } catch (err) {
      orca.log(`automation-radar: settings.get failed (${shortErrorCode(err)})`)
    }
    return currentSettings
  }

  const initializeState = async (): Promise<void> => {
    if (initialized) {
      return
    }
    initialized = true
    await loadSettings()
    const savedNotified = await safeStorageGet(STORAGE_KEY_NOTIFIED)
    if (Array.isArray(savedNotified)) {
      notifiedAlertKeys = savedNotified
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(-MAX_NOTIFIED_KEYS)
    }
    const savedArchived = await safeStorageGet(STORAGE_KEY_ARCHIVED_RUNS)
    if (Array.isArray(savedArchived)) {
      archivedRuns = savedArchived
        .filter((item): item is RadarRun => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
        .slice(0, 120)
    }
    const savedExpiries = await safeStorageGet(STORAGE_KEY_EXPIRIES)
    if (savedExpiries && typeof savedExpiries === 'object' && !Array.isArray(savedExpiries)) {
      const nextExp: Record<string, number> = {}
      for (const [k, v] of Object.entries(savedExpiries as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          nextExp[k] = Math.trunc(v)
        }
      }
      expiryMap = nextExp
    }
    const savedRecent = await safeStorageGet(STORAGE_KEY_RECENT_FINISHED)
    if (Array.isArray(savedRecent)) {
      const seenTitles = new Set<string>()
      recentFinished = savedRecent
        .filter((item): item is RadarRecentFinished => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return false
          const sub = typeof item.subtitle === 'string' ? item.subtitle.trim() : ''
          if (item.kind !== 'automation' && (!sub || sub === '后台执行中…')) return false
          const dedupKey = `${item.kind}:${item.title}:${sub}`
          if (seenTitles.has(dedupKey)) return false
          seenTitles.add(dedupKey)
          return true
        })
        .slice(0, 6)
    }
    const savedTodos = await safeStorageGet(STORAGE_KEY_BOARD_TODOS)
    if (Array.isArray(savedTodos)) {
      boardTodos = savedTodos
        .filter((item): item is BoardTodoItem => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
        .slice(0, MAX_BOARD_TODOS)
    }
    const savedGameMode = await safeStorageGet(STORAGE_KEY_GAME_MODE)
    if (savedGameMode && typeof savedGameMode === 'object' && !Array.isArray(savedGameMode)) {
      const gm = savedGameMode as Record<string, unknown>
      gameModeState = {
        active: gm.active === true,
        activatedAtMs: typeof gm.activatedAtMs === 'number' && Number.isFinite(gm.activatedAtMs) ? gm.activatedAtMs : null,
        pausedAutomations: Array.isArray(gm.pausedAutomations)
          ? (gm.pausedAutomations as GameModeState['pausedAutomations']).filter(
              (x) => x && typeof x.automationId === 'string' && x.automationId.trim().length > 0
            )
          : [],
        lastUnloadOk: typeof gm.lastUnloadOk === 'boolean' ? gm.lastUnloadOk : null,
        lastUnloadMessage: typeof gm.lastUnloadMessage === 'string' ? gm.lastUnloadMessage : null
      }
    }
    const cached = parseCachedSnapshot(await safeStorageGet(STORAGE_KEY_SNAPSHOT), currentSettings)
    if (cached) {
      currentSnapshot = {
        ...cached,
        recentFinished,
        boardTodos,
        gameMode: gameModeState
      }
      for (const run of cached.runs) {
        if (run.category === 'completed' || run.category === 'failed') {
          seenFinishedRunIds.add(`${run.hostLabel}:${run.id}`)
        }
      }
    } else {
      currentSnapshot = makeEmptySnapshot(now(), timeZone, currentSettings)
    }
    await safeUpdateStatusBar(currentSnapshot)
  }

  const updateRecentFinished = async (
    prevSnapshot: RadarSnapshot,
    nextSnapshot: RadarSnapshot,
    pollNow: number
  ): Promise<RadarRecentFinished[]> => {
    if (!hasCompletedFirstPoll) {
      for (const run of nextSnapshot.runs) {
        if (run.category === 'completed' || run.category === 'failed') {
          seenFinishedRunIds.add(`${run.hostLabel}:${run.id}`)
        }
      }
      return recentFinished
    }

    const newlyAdded: RadarRecentFinished[] = []
    const addedChatKeys = new Set<string>()
    const recentCutoff = pollNow - 2 * DAY_MS

    for (const run of nextSnapshot.runs) {
      if (run.archived || run.timestampMs < recentCutoff) continue
      if (run.category !== 'completed' && run.category !== 'failed') continue
      const key = `${run.hostLabel}:${run.id}`
      if (seenFinishedRunIds.has(key)) continue
      seenFinishedRunIds.add(key)

      newlyAdded.push({
        id: `fin:run:${key}`,
        kind: 'automation',
        outcome: run.category,
        title: run.automationName,
        subtitle: run.error || run.summaryText,
        botId: run.botId,
        botName: run.botName,
        hostLabel: run.hostLabel,
        environment: run.environment,
        chatSessionId: run.chatSessionId,
        worktreeId: run.workspaceId,
        automationId: run.automationId,
        runId: run.id,
        finishedAtMs: run.completedAtMs ?? run.timestampMs ?? pollNow
      })
      if (run.chatSessionId) {
        addedChatKeys.add(`${run.environment ?? 'local'}:${run.chatSessionId}`)
      }
    }

    const activeTaskIds = new Set(nextSnapshot.liveTasks.map((t) => t.id))
    for (const prevTask of prevSnapshot.liveTasks) {
      if (prevTask.kind !== 'bot_chat' && prevTask.kind !== 'worktree_agent') continue
      if (activeTaskIds.has(prevTask.id)) continue
      if (prevTask.chatSessionId && addedChatKeys.has(`${prevTask.environment ?? 'local'}:${prevTask.chatSessionId}`)) {
        continue
      }
      // Skip noisy generic status blips with no concrete summary
      const cleanSub = (prevTask.subtitle || '').trim()
      if (!cleanSub || cleanSub === '后台执行中…') continue
      newlyAdded.push({
        id: `fin:live:${prevTask.id}`,
        kind: prevTask.kind,
        outcome: 'completed',
        title: prevTask.title,
        subtitle: cleanSub,
        botId: prevTask.botId,
        botName: prevTask.botName,
        hostLabel: prevTask.hostLabel,
        environment: prevTask.environment,
        chatSessionId: prevTask.chatSessionId,
        worktreeId: prevTask.worktreeId,
        automationId: prevTask.automationId,
        runId: prevTask.runId,
        finishedAtMs: pollNow
      })
    }

    if (newlyAdded.length > 0) {
      const merged = [...newlyAdded, ...recentFinished]
      const dedup = new Map<string, RadarRecentFinished>()
      for (const item of merged) {
        if (!dedup.has(item.id)) dedup.set(item.id, item)
      }
      recentFinished = Array.from(dedup.values())
        .sort((a, b) => b.finishedAtMs - a.finishedAtMs)
        .slice(0, 6)
      await safeStorageSet(STORAGE_KEY_RECENT_FINISHED, recentFinished as unknown as JsonValue)
    }

    return recentFinished
  }

  const enforceExpiredAutomations = async (
    snapshot: RadarSnapshot,
    pollNow: number,
    signal: AbortSignal
  ): Promise<void> => {
    let expiryDirty = false
    for (const auto of snapshot.automations) {
      if (!auto.enabled || auto.expiresAtMs === null || auto.expiresAtMs > pollNow) continue
      const args = ['automations', 'edit', auto.id, '--disabled']
      if (auto.environment) args.push('--environment', auto.environment)
      args.push('--json')
      try {
        const res = await runOrcaJson<unknown>(cliRunner, args, { timeoutMs: localCliTimeoutMs, signal })
        if (res.ok) {
          auto.enabled = false
          auto.expiresAtMs = null
          delete expiryMap[`${auto.hostLabel}:${auto.id}`]
          delete expiryMap[auto.id]
          expiryDirty = true
          if (currentSettings.notificationsEnabled && orca.host.has('notifications.show')) {
            void orca.host.call('notifications.show', {
              title: '定时任务已到期自动停用',
              body: `${auto.botName} · ${auto.name}`
            }).catch(() => {})
          }
        }
      } catch (err) {
        orca.log(`automation-radar: auto-expiry disable failed (${shortErrorCode(err)})`)
      }
    }
    if (expiryDirty) {
      await safeStorageSet(STORAGE_KEY_EXPIRIES, expiryMap as unknown as JsonValue)
    }
  }

  const notifyNewAlerts = async (snapshot: RadarSnapshot, pollNow: number): Promise<void> => {
    const seen = new Set(notifiedAlertKeys)
    const freshAlerts: Array<{ key: string; title: string; body: string }> = []
    const recentCutoff = pollNow - DAY_MS

    for (const run of snapshot.runs) {
      if (run.category !== 'failed' || run.timestampMs < recentCutoff) continue
      const key = `run:${run.hostLabel}:${run.id}`
      if (!seen.has(key)) {
        freshAlerts.push({
          key,
          title: `自动化异常 · ${run.botName}`,
          body: `${run.automationName}：${run.error || run.summaryText}`
        })
      }
    }

    for (const task of snapshot.liveTasks) {
      if (task.state !== 'attention') continue
      const key = `live:${task.hostLabel}:${task.id}`
      if (!seen.has(key)) {
        freshAlerts.push({
          key,
          title: `后台任务待处理 · ${task.hostLabel}`,
          body: `${task.title}：${task.subtitle}`
        })
      }
    }

    if (freshAlerts.length === 0) {
      hasCompletedFirstPoll = true
      return
    }

    const isInitialHydration = !hasCompletedFirstPoll
    hasCompletedFirstPoll = true

    for (const item of freshAlerts) {
      seen.add(item.key)
    }
    notifiedAlertKeys = Array.from(seen).slice(-MAX_NOTIFIED_KEYS)
    await safeStorageSet(STORAGE_KEY_NOTIFIED, notifiedAlertKeys as unknown as JsonValue)

    if (isInitialHydration || !currentSettings.notificationsEnabled || !orca.host.has('notifications.show')) {
      return
    }

    try {
      if (freshAlerts.length <= 2) {
        for (const alert of freshAlerts) {
          await orca.host.call('notifications.show', {
            title: alert.title,
            body: alert.body
          })
        }
      } else {
        await orca.host.call('notifications.show', {
          title: `Automation Radar · ${freshAlerts.length} 项新异常/待处理`,
          body: freshAlerts.slice(0, 2).map((a) => a.body).join('；')
        })
      }
    } catch (err) {
      orca.log(`automation-radar: notifications.show failed (${shortErrorCode(err)})`)
    }
  }

  const fetchLocalRunsPaginated = async (
    maxRuns: number,
    nowMs: number,
    signal: AbortSignal
  ): Promise<RawAutomationRun[]> => {
    const collected: RawAutomationRun[] = []
    let cursor: string | null = null
    const maxPages = Math.min(MAX_RUN_PAGES, Math.max(1, Math.ceil(maxRuns / RUNS_PAGE_SIZE)))
    const cutoffMs = nowMs - 8 * DAY_MS

    for (let page = 0; page < maxPages && collected.length < maxRuns; page++) {
      const pageLimit = Math.min(RUNS_PAGE_SIZE, maxRuns - collected.length)
      const args = ['automations', 'runs', '--limit', String(pageLimit)]
      if (cursor) {
        args.push('--cursor', cursor)
      }
      args.push('--json')

      const env = await runOrcaJson<AutomationsRunsResult>(cliRunner, args, {
        timeoutMs: localCliTimeoutMs,
        signal
      })
      if (!env.ok) {
        if (page === 0) {
          throw new RadarRpcError(
            env.error.code || 'action_failed',
            env.error.message || '读取自动化运行记录失败。'
          )
        }
        break
      }

      const pageRuns = Array.isArray(env.result?.runs) ? env.result.runs : []
      if (pageRuns.length === 0) {
        break
      }
      collected.push(...pageRuns)

      const oldest = pageRuns[pageRuns.length - 1]
      const oldestTs = typeof oldest?.startedAt === 'number'
        ? oldest.startedAt
        : typeof oldest?.createdAt === 'number'
          ? oldest.createdAt
          : null
      if (oldestTs !== null && oldestTs < cutoffMs) {
        break
      }

      const nextCursor = env.result?.nextCursor
      if (typeof nextCursor === 'string' && nextCursor.trim()) {
        cursor = nextCursor.trim()
      } else {
        break
      }
    }

    return collected
  }

  const CLI_BOT_ITEMS_CACHE_TTL_MS = 45_000
  const cliBotItemsCache = new Map<string, { fetchedAt: number; rows: RawBotItemRow[] }>()

  const fetchBotItemsViaCli = async (
    envName: string | null,
    bots: readonly RawBotSummary[],
    parentSignal: AbortSignal
  ): Promise<RawBotItemRow[]> => {
    const cacheKey = envName ? `env:${envName.toLowerCase()}` : 'local'
    const cached = cliBotItemsCache.get(cacheKey)
    const nowMs = now()
    if (cached && nowMs - cached.fetchedAt < CLI_BOT_ITEMS_CACHE_TTL_MS) {
      return cached.rows
    }

    const targets = bots
      .map((b) => ({
        id: typeof b?.id === 'string' ? b.id.trim() : '',
        name: typeof b?.name === 'string' ? b.name.trim() : ''
      }))
      .filter((b) => b.name.length > 0)
      .slice(0, 16)

    if (targets.length === 0) {
      return cached?.rows ?? []
    }

    const batchTimeoutMs = Math.max(remoteTimeoutMs * 2, 8_000)
    const { signal, cleanup } = linkAbortSignals(parentSignal, batchTimeoutMs)
    const collected: RawBotItemRow[] = []
    let cursor = 0
    let succeededCount = 0

    const workerLoop = async (): Promise<void> => {
      while (cursor < targets.length && !signal.aborted) {
        const target = targets[cursor++]
        const args = ['bot', 'item', 'list', '--bot', target.name, '--all', '--limit', '15']
        if (envName) {
          args.push('--environment', envName)
        }
        args.push('--json')
        try {
          const env = await runOrcaJson<BotItemsCliListResult>(cliRunner, args, {
            timeoutMs: Math.max(remoteTimeoutMs, 5_000),
            signal
          })
          if (!env.ok || !Array.isArray(env.result?.items)) continue
          succeededCount++
          const fallbackBotId =
            typeof env.result.botId === 'string' && env.result.botId.trim()
              ? env.result.botId.trim()
              : target.id
          const fallbackBotName =
            typeof env.result.botName === 'string' && env.result.botName.trim()
              ? env.result.botName.trim()
              : target.name
          for (const item of env.result.items) {
            if (!item || typeof item !== 'object') continue
            const ownerBotId =
              typeof item.owner?.botId === 'string' && item.owner.botId.trim()
                ? item.owner.botId.trim()
                : fallbackBotId
            const ownerBotName =
              typeof item.owner?.name === 'string' && item.owner.name.trim()
                ? item.owner.name.trim()
                : fallbackBotName
            const chatId =
              typeof item.chat?.id === 'string' && item.chat.id.trim() ? item.chat.id.trim() : null
            const waitText =
              typeof item.wait?.text === 'string' && item.wait.text.trim() ? item.wait.text.trim() : null
            collected.push({
              uid: item.uid,
              number: item.number,
              owner_bot_id: ownerBotId,
              owner_bot_name: ownerBotName,
              chat_id: chatId,
              title: item.title,
              description: item.description ?? waitText,
              done_means: item.doneMeans,
              close_note: item.closeNote,
              status: item.status,
              created_at: item.createdAt,
              updated_at: item.updatedAt,
              last_activity_at: item.lastActivityAt,
              closed_at: item.closedAt
            })
          }
        } catch {
          // Best-effort per-bot fetch; continue remaining bots
        }
      }
    }

    try {
      const concurrency = Math.min(4, targets.length)
      await Promise.all(Array.from({ length: concurrency }, () => workerLoop()))
    } finally {
      cleanup()
    }

    if (succeededCount > 0) {
      cliBotItemsCache.set(cacheKey, { fetchedAt: now(), rows: collected })
      return collected
    }
    return cached?.rows ?? []
  }

  const probeWindowsRemote = async (
    envName: string,
    peerHost: string | null,
    parentSignal: AbortSignal
  ): Promise<SourceNodePayload | null> => {
    const { signal, cleanup } = linkAbortSignals(parentSignal, remoteTimeoutMs)
    try {
      const probePromise = Promise.all([
        runOrcaJson<AutomationsListResult>(
          cliRunner,
          ['automations', 'list', '--environment', envName, '--json'],
          { timeoutMs: remoteTimeoutMs, signal }
        ),
        runOrcaJson<AutomationsRunsResult>(
          cliRunner,
          ['automations', 'runs', '--environment', envName, '--limit', String(REMOTE_RUNS_LIMIT), '--json'],
          { timeoutMs: remoteTimeoutMs, signal }
        ),
        runOrcaJson<BotListResult>(
          cliRunner,
          ['bot', 'list', '--environment', envName, '--json'],
          { timeoutMs: remoteTimeoutMs, signal }
        ).catch(() => null),
        runOrcaJson<AgentListResult>(
          cliRunner,
          ['agent', 'list', '--environment', envName, '--json'],
          { timeoutMs: remoteTimeoutMs, signal }
        ).catch(() => null),
        runOrcaJson<TerminalListResult>(
          cliRunner,
          ['terminal', 'list', '--environment', envName, '--json'],
          { timeoutMs: remoteTimeoutMs, signal }
        ).catch(() => null),
        runOrcaJson<WorktreeListResult>(
          cliRunner,
          ['worktree', 'list', '--environment', envName, '--limit', '30', '--json'],
          { timeoutMs: remoteTimeoutMs, signal }
        ).catch(() => null)
      ])

      const timeoutGuard = new Promise<null>((resolve) => {
        const timer = setTimeout(() => resolve(null), remoteTimeoutMs)
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            resolve(null)
          },
          { once: true }
        )
      })

      const settled = await Promise.race([probePromise, timeoutGuard])
      if (!settled) {
        return null
      }
      const [autoEnv, runsEnv, botsEnv, agentsEnv, termsEnv, worktreesEnv] = settled
      if (!autoEnv.ok || !runsEnv.ok) {
        return null
      }

      const rawRemoteBots = botsEnv && botsEnv.ok && Array.isArray(botsEnv.result?.bots) ? botsEnv.result.bots : []
      const [remoteBotItems, remoteAvatarRecords, remoteWorkersEnv, remoteWorkflowLinks] = await Promise.all([
        rawRemoteBots.length > 0
          ? fetchBotItemsViaCli(envName, rawRemoteBots, parentSignal).catch(() => [] as RawBotItemRow[])
          : Promise.resolve([] as RawBotItemRow[]),
        rawRemoteBots.length > 0
          ? fetchRemotePeerAvatars(envName, peerHost, parentSignal).catch(() => [] as BotAvatarRecord[])
          : Promise.resolve([] as BotAvatarRecord[]),
        runOrcaJson<WorkerListResult>(
          cliRunner,
          ['orchestration', 'worker-list', '--environment', envName, '--limit', '30', '--json'],
          { timeoutMs: Math.max(remoteTimeoutMs, 4_000), signal: parentSignal }
        ).catch(() => null),
        fetchRemotePeerWorkflowLinks(envName, peerHost, parentSignal).catch(() => [] as RawWorkflowDispatchLink[])
      ])
      const remoteBots = enrichBotsWithAvatars(rawRemoteBots, remoteAvatarRecords)

      return {
        hostLabel: envName,
        environment: envName,
        bots: remoteBots,
        agents: agentsEnv && agentsEnv.ok && Array.isArray(agentsEnv.result?.agents) ? agentsEnv.result.agents : [],
        terminals: termsEnv && termsEnv.ok && Array.isArray(termsEnv.result?.terminals) ? termsEnv.result.terminals : [],
        worktrees:
          worktreesEnv && worktreesEnv.ok && Array.isArray(worktreesEnv.result?.worktrees)
            ? worktreesEnv.result.worktrees
            : [],
        workers:
          remoteWorkersEnv && remoteWorkersEnv.ok && Array.isArray(remoteWorkersEnv.result?.workers)
            ? remoteWorkersEnv.result.workers
            : [],
        workflowLinks: remoteWorkflowLinks,
        botItems: remoteBotItems,
        automations: Array.isArray(autoEnv.result?.automations) ? autoEnv.result.automations : [],
        summaryItems: Array.isArray(autoEnv.result?.items) ? autoEnv.result.items : [],
        runs: Array.isArray(runsEnv.result?.runs) ? runsEnv.result.runs : []
      }
    } catch {
      return null
    } finally {
      cleanup()
    }
  }

  const runPoll = async (): Promise<RadarSnapshot> => {
    await initializeState()
    if (disposed || lifecycleController.signal.aborted || isCheckMode) {
      return currentSnapshot
    }

    const pollNow = now()
    const signal = lifecycleController.signal
    const partialWarnings: string[] = []

    try {
      const [autoEnv, botsEnv, agentsEnv, termsEnv, worktreesEnv, envsEnv, localRuns, gpuStatus, localBotItems, localAvatarRecords, localWorkersEnv, localWorkflowLinks] = await Promise.all([
        runOrcaJson<AutomationsListResult>(
          cliRunner,
          ['automations', 'list', '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        ),
        runOrcaJson<BotListResult>(
          cliRunner,
          ['bot', 'list', '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        ).catch((err) => {
          orca.log(`automation-radar: bot list degraded (${shortErrorCode(err)})`)
          partialWarnings.push('Bot 列表获取降级，已使用工作区名称回退映射。')
          return null
        }),
        runOrcaJson<AgentListResult>(
          cliRunner,
          ['agent', 'list', '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        ).catch((err) => {
          orca.log(`automation-radar: agent list degraded (${shortErrorCode(err)})`)
          return null
        }),
        runOrcaJson<TerminalListResult>(
          cliRunner,
          ['terminal', 'list', '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        ).catch(() => null),
        runOrcaJson<WorktreeListResult>(
          cliRunner,
          ['worktree', 'list', '--limit', '40', '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        ).catch(() => null),
        currentSettings.includeWindowsRemote
          ? runOrcaJson<EnvListResult>(
              cliRunner,
              ['environment', 'list', '--json'],
              { timeoutMs: localCliTimeoutMs, signal }
            ).catch(() => null)
          : Promise.resolve(null),
        fetchLocalRunsPaginated(currentSettings.maxRunsFetch, pollNow, signal),
        gpuProber(signal, currentSettings.gpuHubUrl || discoveredPeerGpuUrl || '').catch(() => null),
        isCheckMode ? Promise.resolve([] as RawBotItemRow[]) : botItemsReader().catch(() => [] as RawBotItemRow[]),
        isCheckMode ? Promise.resolve([] as BotAvatarRecord[]) : botAvatarsReader().catch(() => [] as BotAvatarRecord[]),
        isCheckMode
          ? Promise.resolve(null)
          : runOrcaJson<WorkerListResult>(
              cliRunner,
              ['orchestration', 'worker-list', '--limit', '35', '--json'],
              { timeoutMs: localCliTimeoutMs, signal }
            ).catch(() => null),
        isCheckMode ? Promise.resolve([] as RawWorkflowDispatchLink[]) : workflowLinksReader().catch(() => [] as RawWorkflowDispatchLink[])
      ])

      latestLocalAvatarRecords = localAvatarRecords
      latestLocalWorkflowLinks = localWorkflowLinks

      if (!autoEnv.ok) {
        throw new RadarRpcError(
          autoEnv.error.code || 'action_failed',
          autoEnv.error.message || '读取自动化任务列表失败。'
        )
      }

      const rawLocalBots = botsEnv && botsEnv.ok && Array.isArray(botsEnv.result?.bots) ? botsEnv.result.bots : []
      const localBots = enrichBotsWithAvatars(rawLocalBots, localAvatarRecords)
      const resolvedLocalBotItems =
        localBotItems.length > 0
          ? localBotItems
          : !isCheckMode && localBots.length > 0
            ? await fetchBotItemsViaCli(null, localBots, signal).catch(() => [] as RawBotItemRow[])
            : []

      const localPayload: SourceNodePayload = {
        hostLabel: '本机',
        environment: null,
        bots: localBots,
        agents: agentsEnv && agentsEnv.ok && Array.isArray(agentsEnv.result?.agents) ? agentsEnv.result.agents : [],
        terminals: termsEnv && termsEnv.ok && Array.isArray(termsEnv.result?.terminals) ? termsEnv.result.terminals : [],
        worktrees:
          worktreesEnv && worktreesEnv.ok && Array.isArray(worktreesEnv.result?.worktrees)
            ? worktreesEnv.result.worktrees
            : [],
        workers:
          localWorkersEnv && localWorkersEnv.ok && Array.isArray(localWorkersEnv.result?.workers)
            ? localWorkersEnv.result.workers
            : [],
        workflowLinks: localWorkflowLinks,
        botItems: resolvedLocalBotItems,
        automations: Array.isArray(autoEnv.result?.automations) ? autoEnv.result.automations : [],
        summaryItems: Array.isArray(autoEnv.result?.items) ? autoEnv.result.items : [],
        runs: localRuns
      }

      const remotePayloads: SourceNodePayload[] = []
      const remoteNodesMeta: RemoteNodeMeta[] = []
      let remoteStatus: RemoteStatus = 'disabled'
      let remoteHostName: string | null = null

      let resolvedGpuStatus = gpuStatus
      if (currentSettings.includeWindowsRemote) {
        const environments = envsEnv && envsEnv.ok && Array.isArray(envsEnv.result?.environments)
          ? envsEnv.result.environments
          : []
        const seenEnvLower = new Set<string>()
        const remoteEnvTargets: Array<{ name: string; peerHost: string | null }> = []
        for (const item of environments) {
          const name = typeof item?.name === 'string' ? item.name.trim() : ''
          if (!name || name.toLowerCase() === 'local' || seenEnvLower.has(name.toLowerCase())) continue
          seenEnvLower.add(name.toLowerCase())
          remoteEnvTargets.push({ name, peerHost: extractLanHostFromEnvironment(item) })
        }

        // If gpuHubUrl is unset (not 'off') and loopback probe returned null, auto-discover GPU Hub on paired LAN hosts
        const rawGpuSetting = (currentSettings.gpuHubUrl || '').trim()
        if (!resolvedGpuStatus && !rawGpuSetting && remoteEnvTargets.some((t) => t.peerHost)) {
          for (const target of remoteEnvTargets) {
            if (!target.peerHost) continue
            const candidate = `http://${target.peerHost}:18081`
            const hit = await gpuProber(signal, candidate).catch(() => null)
            if (hit?.online) {
              discoveredPeerGpuUrl = candidate
              resolvedGpuStatus = hit
              break
            }
          }
        }

        if (remoteEnvTargets.length > 0) {
          // Probe ALL paired remote hosts in parallel with independent per-host timeout isolation
          const probed = await Promise.all(
            remoteEnvTargets.map(async (target) => {
              const payload = await probeWindowsRemote(target.name, target.peerHost, signal)
              return { envName: target.name, payload }
            })
          )
          for (const item of probed) {
            remoteNodesMeta.push({ name: item.envName, online: item.payload !== null })
            if (item.payload) {
              remotePayloads.push(item.payload)
            }
          }
          if (remotePayloads.length > 0) {
            remoteStatus = 'merged'
            remoteHostName =
              remotePayloads.length === 1
                ? remotePayloads[0].hostLabel
                : `${remotePayloads.length} 台远端`
          } else {
            remoteStatus = 'offline_fallback'
            remoteHostName = remoteEnvTargets.length === 1 ? remoteEnvTargets[0].name : `${remoteEnvTargets.length} 台远端`
          }
        } else {
          remoteStatus = 'disabled'
        }
      }

      const prevSnapshot = currentSnapshot
      const prevLiveRuns = prevSnapshot.runs.filter((r) => !r.archived)
      if (hasCompletedFirstPoll && prevLiveRuns.length > 0) {
        const currentLiveRunStubs: RadarRun[] = []
        const currentAutoScopedIds = new Set<string>()
        for (const node of [localPayload, ...remotePayloads]) {
          for (const a of node.automations) {
            if (typeof a.id === 'string' && a.id.trim()) {
              currentAutoScopedIds.add(`${node.hostLabel}:${a.id.trim()}`)
            }
          }
          for (const r of node.runs) {
            if (typeof r.id === 'string' && r.id.trim()) {
              currentLiveRunStubs.push({ hostLabel: node.hostLabel, id: r.id.trim() } as RadarRun)
            }
          }
        }
        const nextArchived = mergeArchivedRuns(archivedRuns, prevLiveRuns, currentLiveRunStubs, currentAutoScopedIds)
        const archivedChanged =
          nextArchived.length !== archivedRuns.length ||
          nextArchived[0]?.id !== archivedRuns[0]?.id ||
          nextArchived.some((r, idx) => r.category !== archivedRuns[idx]?.category)
        if (archivedChanged) {
          archivedRuns = nextArchived
          await safeStorageSet(STORAGE_KEY_ARCHIVED_RUNS, archivedRuns as unknown as JsonValue)
        }
      }

      const snapshot = buildRadarSnapshot({
        nowMs: pollNow,
        timeZone,
        localHostName: detectFriendlyLocalHostName(),
        settings: currentSettings,
        local: localPayload,
        remotes: remotePayloads,
        remoteNodesMeta,
        remoteStatus,
        remoteHostName,
        gpuStatus: resolvedGpuStatus,
        archivedRuns,
        expiries: expiryMap,
        recentFinished,
        boardTodos,
        gameMode: gameModeState,
        pollError: null,
        partialWarnings
      })

      await enforceExpiredAutomations(snapshot, pollNow, signal)
      snapshot.recentFinished = await updateRecentFinished(prevSnapshot, snapshot, pollNow)

      if (!disposed) {
        currentSnapshot = snapshot
        await safeStorageSet(
          STORAGE_KEY_SNAPSHOT,
          truncateSnapshotForStorage(snapshot) as unknown as JsonValue
        )
        await safeUpdateStatusBar(snapshot)
        await notifyNewAlerts(snapshot, pollNow)
        broadcastSnapshot(snapshot)
      }
      return currentSnapshot
    } catch (err) {
      if (disposed || lifecycleController.signal.aborted) {
        return currentSnapshot
      }
      const message = toUserErrorMessage(err)
      orca.log(`automation-radar: poll failed (${shortErrorCode(err)})`)
      currentSnapshot = {
        ...currentSnapshot,
        generatedAt: pollNow,
        settings: currentSettings,
        pollError: message
      }
      await safeUpdateStatusBar(currentSnapshot)
      broadcastSnapshot(currentSnapshot)
      return currentSnapshot
    } finally {
      scheduleNextPoll()
    }
  }

  const pollOnce = (): Promise<RadarSnapshot> => {
    if (inFlightPoll) {
      return inFlightPoll
    }
    const p = runPoll().finally(() => {
      if (inFlightPoll === p) {
        inFlightPoll = null
      }
    })
    inFlightPoll = p
    return p
  }

  type NativeWorkspaceRow = {
    id: string
    kind: 'worktree' | 'folder'
    name: string
    path: string
    branch: string | null
    hostId: string | null
  }

  const listNativeWorkspaces = async (signal?: AbortSignal): Promise<NativeWorkspaceRow[]> => {
    if (!orca.host.has('workspace.list')) {
      return []
    }
    try {
      const res = await orca.host.call('workspace.list', { includeStatus: false }, signal ? { signal } : undefined)
      return Array.isArray(res?.workspaces) ? res.workspaces : []
    } catch (err) {
      orca.log(`automation-radar: workspace.list failed (${shortErrorCode(err)})`)
      return []
    }
  }

  const focusOrcaDesktopWindow = (): void => {
    if (isCheckMode || options.cliRunner) {
      return
    }
    try {
      if (process.platform === 'darwin') {
        const child = spawn('open', ['-a', 'Orca'], { detached: true, stdio: 'ignore' })
        child.unref()
      } else if (process.platform === 'win32') {
        const psScript =
          "$p = Get-Process -Name 'Orca' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; " +
          "if ($p) { Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinFg { [DllImport(\"user32.dll\")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow); [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr hWnd); }'; [WinFg]::ShowWindowAsync($p.MainWindowHandle, 9) | Out-Null; [WinFg]::SetForegroundWindow($p.MainWindowHandle) | Out-Null }"
        const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        })
        child.unref()
      }
    } catch {
      // Best-effort desktop window focus
    }
  }

  const resolveNativeWorkspaceId = async (
    target: {
      workspaceId?: string | null
      botName?: string | null
      botId?: string | null
      environment?: string | null
    },
    signal?: AbortSignal
  ): Promise<{ workspaceId: string | null; listCount: number; folderCount: number }> => {
    const rawWsId = typeof target.workspaceId === 'string' ? target.workspaceId.trim() : ''
    const cleanWsId = rawWsId.replace(/^id:/i, '')
    const botName = typeof target.botName === 'string' ? target.botName.trim() : ''
    const envName = typeof target.environment === 'string' && target.environment.trim() ? target.environment.trim() : null

    const workspaces = await listNativeWorkspaces(signal)
    const folderCount = workspaces.filter((w) => w.kind === 'folder').length
    if (workspaces.length === 0) {
      return { workspaceId: cleanWsId || null, listCount: 0, folderCount: 0 }
    }

    const pickByHost = (matches: NativeWorkspaceRow[]): NativeWorkspaceRow => {
      if (matches.length === 1) return matches[0]
      if (!envName) {
        const localMatch = matches.find((w) => !w.hostId || w.hostId === 'local')
        if (localMatch) return localMatch
      } else {
        const envLower = envName.toLowerCase()
        const exactHost = matches.find(
          (w) => w.hostId && w.hostId !== 'local' && w.hostId.toLowerCase().includes(envLower)
        )
        if (exactHost) return exactHost
        const anyRemote = matches.find((w) => w.hostId && w.hostId !== 'local')
        if (anyRemote) return anyRemote
      }
      return matches[0]
    }

    // 1. Exact workspaceId match (works for both Git worktrees and folder:<uuid> Bot workspaces)
    if (cleanWsId) {
      const exact = workspaces.find((w) => w.id === cleanWsId || w.id === rawWsId)
      if (exact) return { workspaceId: exact.id, listCount: workspaces.length, folderCount }

      // 1b. Suffix/UUID match (handles remote paired prefixes like runtime:<id>::folder:<uuid>)
      const suffixMatches = workspaces.filter(
        (w) => w.id.endsWith(cleanWsId) || (cleanWsId.startsWith('folder:') && w.id.includes(cleanWsId.slice(7)))
      )
      if (suffixMatches.length > 0) {
        return { workspaceId: pickByHost(suffixMatches).id, listCount: workspaces.length, folderCount }
      }

      // 1c. Match by workspace display name, full path, or folder basename (handles Worker `workspace` names like "my-workspace")
      const wsLower = cleanWsId.toLowerCase()
      const byNameOrPath = workspaces.filter((w) => {
        const nameLower = (w.name || '').trim().toLowerCase()
        const pathLower = (w.path || '').trim().toLowerCase()
        const baseLower = pathLower ? path.basename(pathLower.replace(/[\\/]+$/, '')) : ''
        return nameLower === wsLower || pathLower === wsLower || baseLower === wsLower
      })
      if (byNameOrPath.length > 0) {
        return { workspaceId: pickByHost(byNameOrPath).id, listCount: workspaces.length, folderCount }
      }
    }

    // 2. Match by Bot display name (prefer matching local vs remote hostId)
    if (botName) {
      const lower = botName.toLowerCase()
      const nameMatches = workspaces.filter((w) => (w.name || '').trim().toLowerCase() === lower)
      if (nameMatches.length > 0) {
        return { workspaceId: pickByHost(nameMatches).id, listCount: workspaces.length, folderCount }
      }
    }

    // 3. Fallback: match by worktree path embedded in "<repo-id>::<path>"
    if (cleanWsId.includes('::')) {
      const targetPath = cleanWsId.split('::').slice(1).join('::').toLowerCase()
      const byPath = workspaces.find((w) => (w.path || '').toLowerCase() === targetPath)
      if (byPath) return { workspaceId: byPath.id, listCount: workspaces.length, folderCount }
    }

    return { workspaceId: cleanWsId || null, listCount: workspaces.length, folderCount }
  }

  const openNativeWorkspace = async (workspaceId: string, signal?: AbortSignal): Promise<boolean> => {
    if (!workspaceId || !orca.host.has('workspace.open')) {
      return false
    }
    try {
      const res = await orca.host.call('workspace.open', { workspaceId }, signal ? { signal } : undefined)
      return res?.opened === true
    } catch (err) {
      orca.log(`automation-radar: workspace.open(${workspaceId}) failed (${shortErrorCode(err)})`)
      return false
    }
  }

  const resolveBotHomeChatId = async (
    botTarget: string,
    envName: string | null,
    signal?: AbortSignal
  ): Promise<string> => {
    const listArgs = ['bot', 'chats', '--bot', botTarget]
    if (envName) listArgs.push('--environment', envName)
    listArgs.push('--json')
    try {
      const chatsRes = await runOrcaJson<BotChatsListResult>(cliRunner, listArgs, {
        timeoutMs: localCliTimeoutMs,
        signal
      })
      if (chatsRes.ok && Array.isArray(chatsRes.result?.chats)) {
        const openChats = chatsRes.result.chats.filter(
          (c) => c && c.closed !== true && typeof c.id === 'string' && c.id.trim()
        )
        const homeChat = openChats.find((c) => c.home === true) ?? openChats[0]
        if (homeChat?.id) {
          return homeChat.id.trim()
        }
      }
    } catch {
      // Ignore lookup errors
    }
    return ''
  }

  const resolveBotFolderWorktreeIdViaPs = async (
    botTarget: string,
    envName: string | null,
    signal?: AbortSignal
  ): Promise<string | null> => {
    const args = ['worktree', 'ps']
    if (envName) args.push('--environment', envName)
    args.push('--json')
    try {
      const psRes = await runOrcaJson<{ worktrees?: Array<{ worktreeId?: string; bot?: string; displayName?: string; botHome?: boolean }> }>(
        cliRunner,
        args,
        { timeoutMs: localCliTimeoutMs, signal }
      )
      if (psRes.ok && Array.isArray(psRes.result?.worktrees)) {
        const lower = botTarget.toLowerCase()
        const match = psRes.result.worktrees.find(
          (w) =>
            typeof w?.worktreeId === 'string' &&
            w.worktreeId.trim() &&
            ((typeof w.bot === 'string' && w.bot.trim().toLowerCase() === lower) ||
              (w.botHome === true && typeof w.displayName === 'string' && w.displayName.trim().toLowerCase() === lower))
        )
        if (match?.worktreeId) return match.worktreeId.trim()
      }
    } catch {
      // Ignore fallback lookup errors
    }
    return null
  }

  const openChatSession = async (
    input: OpenChatInput,
    signal?: AbortSignal
  ): Promise<OpenChatResult> => {
    const botId = typeof input?.botId === 'string' ? input.botId.trim() : ''
    let botName = typeof input?.botName === 'string' ? input.botName.trim() : ''
    let chatSessionId = typeof input?.chatSessionId === 'string' ? input.chatSessionId.trim() : ''
    let botWorktreeId = typeof input?.worktreeId === 'string' ? input.worktreeId.trim() : ''
    const envName = typeof input?.environment === 'string' && input.environment.trim()
      ? input.environment.trim()
      : null
    const fromPopout = input?.fromPopout === true

    const matchedBot = (currentSnapshot.botStatuses ?? []).find(
      (b) =>
        (b.environment ?? null) === envName &&
        ((botId && b.id === botId) || (botName && b.name.toLowerCase() === botName.toLowerCase()))
    )
    if (!botName && matchedBot?.name) botName = matchedBot.name
    if (!botWorktreeId && matchedBot?.worktreeId) botWorktreeId = matchedBot.worktreeId

    const botTarget = botName || botId
    if (!botTarget) {
      return { ok: false, message: '缺少目标 Bot 标识。' }
    }

    // Step 1: Switch Orca's desktop window straight to this Bot's workspace page (like clicking it in sidebar)
    let resolved = await resolveNativeWorkspaceId(
      { workspaceId: botWorktreeId || null, botName: botName || botTarget, botId, environment: envName },
      signal
    )
    if (!resolved.workspaceId) {
      const psWsId = await resolveBotFolderWorktreeIdViaPs(botTarget, envName, signal)
      if (psWsId) {
        resolved = await resolveNativeWorkspaceId(
          { workspaceId: psWsId, botName: botName || botTarget, botId, environment: envName },
          signal
        )
      }
    }
    let workspaceOpened = resolved.workspaceId
      ? await openNativeWorkspace(resolved.workspaceId, signal)
      : false

    // Step 2: Also focus the specific chat tab inside the Bot's tab bar (with automatic Home-chat fallback)
    if (!chatSessionId) {
      chatSessionId = await resolveBotHomeChatId(botTarget, envName, signal)
    }

    let chatOpened = false
    let chatErrorMsg = ''
    if (chatSessionId) {
      const runOpenChat = async (cid: string): Promise<{ ok: boolean; errorMessage?: string }> => {
        const args = ['bot', 'chats', 'open', cid, '--bot', botTarget]
        if (envName) args.push('--environment', envName)
        args.push('--focus', '--json')
        const env = await runOrcaJson<unknown>(cliRunner, args, {
          timeoutMs: localCliTimeoutMs,
          signal
        })
        return env.ok ? { ok: true } : { ok: false, errorMessage: env.error.message }
      }

      try {
        const firstTry = await runOpenChat(chatSessionId)
        if (firstTry.ok) {
          chatOpened = true
        } else {
          chatErrorMsg = firstTry.errorMessage || ''
          // Stale or non-tab session ID: retry with the Bot's Home chat
          const homeId = await resolveBotHomeChatId(botTarget, envName, signal)
          if (homeId && homeId !== chatSessionId) {
            const retry = await runOpenChat(homeId)
            if (retry.ok) {
              chatOpened = true
            } else if (retry.errorMessage) {
              chatErrorMsg = retry.errorMessage
            }
          }
        }
      } catch (err) {
        chatErrorMsg = toUserErrorMessage(err)
      }
    }

    // Re-trigger workspace.open after chat focus if first attempt hadn't landed
    if (resolved.workspaceId && !workspaceOpened) {
      workspaceOpened = await openNativeWorkspace(resolved.workspaceId, signal)
    }

    // Step 3: For a local Bot, if both workspace.open and bot chats open failed, try Orca's native new-window CLI.
    // (Paired remote environments cannot be opened with `--host` in Orca CLI; only local or SSH targets support `--host`.)
    let newWindowOpened = false
    if (!envName && !workspaceOpened && !chatOpened) {
      try {
        const openEnv = await runOrcaJson<unknown>(
          cliRunner,
          ['open', '--new-window', '--bot', botTarget, '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        )
        newWindowOpened = openEnv.ok
      } catch {
        // Ignore if unavailable
      }
    }

    orca.log(
      `automation-radar: openChat(${botTarget}, env=${envName ?? 'local'}, wsList=${resolved.listCount}/${resolved.folderCount}, matchedWs=${resolved.workspaceId ?? 'none'}, wsOpened=${workspaceOpened}, chatOpened=${chatOpened}, newWin=${newWindowOpened}, fromPopout=${fromPopout})`
    )

    if (workspaceOpened || newWindowOpened) {
      if (fromPopout) {
        focusOrcaDesktopWindow()
      }
      return { ok: true, message: `已跳转至「${botTarget}」` }
    }

    if (chatOpened) {
      if (envName) {
        return {
          ok: true,
          message: `已在 ${envName} 激活「${botTarget}」会话（Orca 暂不支持插件跨机自动切换当前窗口主机，请在左侧切到 ${envName} 查看）`
        }
      }
      if (fromPopout) {
        focusOrcaDesktopWindow()
      }
      return { ok: true, message: `已跳转至「${botTarget}」` }
    }

    return {
      ok: false,
      message: chatErrorMsg || '无法在 Orca 中跳转至该 Bot，请确认该 Bot 在左侧栏中存在。'
    }
  }

  const toggleAutomation = async (
    input: ToggleAutomationInput,
    signal?: AbortSignal
  ): Promise<ToggleAutomationResult> => {
    const automationId = typeof input?.automationId === 'string' ? input.automationId.trim() : ''
    const enabled = input?.enabled === true
    const envName = typeof input?.environment === 'string' && input.environment.trim()
      ? input.environment.trim()
      : null

    if (!automationId) {
      return { ok: false, message: '缺少定时任务 ID，无法切换启停状态。' }
    }

    const args = ['automations', 'edit', automationId, enabled ? '--enabled' : '--disabled']
    if (envName) {
      args.push('--environment', envName)
    }
    args.push('--json')

    try {
      const env = await runOrcaJson<unknown>(cliRunner, args, {
        timeoutMs: localCliTimeoutMs,
        signal
      })
      if (!env.ok) {
        return {
          ok: false,
          message: env.error.message || `无法${enabled ? '启用' : '停用'}该定时任务。`
        }
      }
      const snapshot = await pollOnce()
      return {
        ok: true,
        snapshot,
        message: enabled ? '已启用' : '已停用'
      }
    } catch (err) {
      return {
        ok: false,
        message: toUserErrorMessage(err)
      }
    }
  }

  const runAutomationNow = async (
    input: RunAutomationInput,
    signal?: AbortSignal
  ): Promise<RunAutomationResult> => {
    const automationId = typeof input?.automationId === 'string' ? input.automationId.trim() : ''
    const envName = typeof input?.environment === 'string' && input.environment.trim()
      ? input.environment.trim()
      : null

    if (!automationId) {
      return { ok: false, message: '缺少定时任务 ID，无法手动触发。' }
    }

    const args = ['automations', 'run', automationId]
    if (envName) {
      args.push('--environment', envName)
    }
    args.push('--json')

    try {
      const env = await runOrcaJson<unknown>(cliRunner, args, {
        timeoutMs: localCliTimeoutMs,
        signal
      })
      if (!env.ok) {
        return {
          ok: false,
          message: env.error.message || '手动触发执行失败。'
        }
      }
      const snapshot = await pollOnce()
      return {
        ok: true,
        snapshot,
        message: '已触发立即执行'
      }
    } catch (err) {
      return {
        ok: false,
        message: toUserErrorMessage(err)
      }
    }
  }

  const focusLiveTask = async (
    input: FocusTaskInput,
    signal?: AbortSignal
  ): Promise<FocusTaskResult> => {
    const botId = typeof input?.botId === 'string' ? input.botId.trim() : ''
    const botName = typeof (input as { botName?: unknown })?.botName === 'string'
      ? String((input as { botName?: unknown }).botName).trim()
      : ''
    const rawKind = typeof (input as { kind?: unknown })?.kind === 'string'
      ? String((input as { kind?: unknown }).kind).trim()
      : ''
    const chatSessionId = typeof input?.chatSessionId === 'string' ? input.chatSessionId.trim() : ''
    const terminalHandle = typeof input?.terminalHandle === 'string' ? input.terminalHandle.trim() : ''
    let worktreeId = typeof input?.worktreeId === 'string' ? input.worktreeId.trim() : ''
    const envName = typeof input?.environment === 'string' && input.environment.trim()
      ? input.environment.trim()
      : null
    const fromPopout = input?.fromPopout === true

    const isKnownBotName = Boolean(
      botName &&
        (currentSnapshot.botStatuses ?? []).some(
          (b) => b.name.trim().toLowerCase() === botName.toLowerCase()
        )
    )
    const isNonBotKind = rawKind === 'worktree_agent' || rawKind === 'terminal'
    const shouldRouteToBot =
      !isNonBotKind && (Boolean(botId) || isKnownBotName || (Boolean(botName) && !worktreeId && !terminalHandle))

    if (shouldRouteToBot) {
      const chatRes = await openChatSession(
        { botId, botName, chatSessionId, worktreeId: worktreeId || null, environment: envName, fromPopout },
        signal
      )
      if (chatRes.ok || !/no bot named/i.test(chatRes.message || '')) {
        return chatRes
      }
      // Safety net: if Orca says there is no such Bot, fall through to open the workspace/worktree instead
      if (!worktreeId && botName) {
        worktreeId = botName
      }
    } else if (!worktreeId && !terminalHandle && botName) {
      worktreeId = botName
    }

    let terminalErrorMsg: string | null = null
    let terminalWasStale = false

    if (terminalHandle) {
      if (orca.host.has('terminal.focus')) {
        try {
          const focusedRes = await orca.host.call(
            'terminal.focus',
            { terminalId: terminalHandle },
            signal ? { signal } : undefined
          )
          if (focusedRes?.focused === true) {
            if (fromPopout) focusOrcaDesktopWindow()
            return { ok: true, message: '已聚焦目标终端' }
          }
        } catch (err) {
          const code = shortErrorCode(err)
          if (/stale|not.?found|closed/i.test(code)) terminalWasStale = true
          orca.log(`automation-radar: terminal.focus failed (${code})`)
        }
      }
      const args = ['terminal', 'switch', '--terminal', terminalHandle]
      if (envName) args.push('--environment', envName)
      args.push('--json')
      try {
        const env = await runOrcaJson<unknown>(cliRunner, args, { timeoutMs: localCliTimeoutMs, signal })
        if (env.ok) {
          if (fromPopout) focusOrcaDesktopWindow()
          return { ok: true, message: '已切换至目标终端' }
        }
        const rawErr = `${env.error.code || ''} ${env.error.message || ''}`
        if (/terminal_handle_stale|not.?found|closed|stale/i.test(rawErr)) {
          terminalWasStale = true
          terminalErrorMsg = '该支线终端已关闭或失效，可点「日志」查看历史输出。'
        } else {
          terminalErrorMsg = env.error.message || '无法切换到该终端标签。'
        }
      } catch (err) {
        const msg = toUserErrorMessage(err)
        if (/terminal_handle_stale|not.?found|closed|stale/i.test(msg)) {
          terminalWasStale = true
          terminalErrorMsg = '该支线终端已关闭或失效，可点「日志」查看历史输出。'
        } else {
          terminalErrorMsg = msg
        }
      }
      // If no fallback workspace is attached, report the friendly error immediately
      if (!worktreeId) {
        return { ok: false, message: terminalErrorMsg || '该终端已关闭或失效，可点「日志」查看历史输出。' }
      }
    }

    if (worktreeId) {
      // First try native Orca desktop navigation (works for BOTH Git worktrees and folder workspaces!)
      const resolved = await resolveNativeWorkspaceId({ workspaceId: worktreeId, environment: envName }, signal)
      if (resolved.workspaceId && (await openNativeWorkspace(resolved.workspaceId, signal))) {
        if (fromPopout) focusOrcaDesktopWindow()
        return {
          ok: true,
          message: terminalWasStale ? '原终端已结束，已为你跳转至关联工作区' : '已跳转至目标工作区'
        }
      }
      if (worktreeId.startsWith('folder:')) {
        return {
          ok: false,
          message: terminalWasStale
            ? '原终端已关闭，且该文件夹工作区暂不支持 CLI 直达，请在 Orca 左侧栏直接点击打开。'
            : '文件夹工作区暂不支持 CLI 直达，请在 Orca 左侧栏直接点击打开。'
        }
      }
      const selector = /^(id|identity|path|branch|name|issue):/i.test(worktreeId)
        ? worktreeId
        : worktreeId.includes('::')
          ? `id:${worktreeId}`
          : worktreeId
      const args = ['worktree', 'activate', '--worktree', selector]
      if (envName) args.push('--environment', envName)
      args.push('--json')
      try {
        const env = await runOrcaJson<unknown>(cliRunner, args, { timeoutMs: localCliTimeoutMs, signal })
        if (!env.ok) {
          return {
            ok: false,
            message: terminalErrorMsg || env.error.message || '无法激活该工作区。'
          }
        }
        if (fromPopout) focusOrcaDesktopWindow()
        return {
          ok: true,
          message: terminalWasStale ? '原终端已结束，已为你激活关联工作区' : '已激活目标工作区'
        }
      } catch (err) {
        return { ok: false, message: terminalErrorMsg || toUserErrorMessage(err) }
      }
    }

    return { ok: false, message: '该后台任务未绑定可直接跳转的会话、终端或工作区。' }
  }

  const cancelAutomationRun = async (
    input: CancelRunInput,
    signal?: AbortSignal
  ): Promise<CancelRunResult> => {
    const automationId = typeof input?.automationId === 'string' ? input.automationId.trim() : ''
    const runId = typeof input?.runId === 'string' ? input.runId.trim() : ''
    const envName = typeof input?.environment === 'string' && input.environment.trim()
      ? input.environment.trim()
      : null

    if (!automationId || !runId) {
      return { ok: false, message: '缺少定时任务 ID 或运行记录 ID，无法结束该任务。' }
    }

    const args = ['automations', 'cancel-run', automationId, '--run', runId]
    if (envName) {
      args.push('--environment', envName)
    }
    args.push('--json')

    try {
      const env = await runOrcaJson<unknown>(cliRunner, args, {
        timeoutMs: localCliTimeoutMs,
        signal
      })
      if (!env.ok) {
        return {
          ok: false,
          message: env.error.message || '结束运行失败，可能任务已自行完成。'
        }
      }
      const snapshot = await pollOnce()
      return {
        ok: true,
        snapshot,
        message: '已请求结束运行'
      }
    } catch (err) {
      return {
        ok: false,
        message: toUserErrorMessage(err)
      }
    }
  }

  const setPollInterval = async (input: SetPollIntervalInput): Promise<SetPollIntervalResult> => {
    const candidate = typeof input?.pollIntervalSeconds === 'number' ? Math.trunc(input.pollIntervalSeconds) : NaN
    if (!(VALID_POLL_INTERVALS as readonly number[]).includes(candidate)) {
      return { ok: false, message: '不支持的轮询周期。' }
    }
    currentSettings = {
      ...currentSettings,
      pollIntervalSeconds: candidate
    }
    try {
      await orca.settings.set('pollIntervalSeconds', candidate)
    } catch (err) {
      orca.log(`automation-radar: settings.set(pollIntervalSeconds) failed (${shortErrorCode(err)})`)
    }
    currentSnapshot = {
      ...currentSnapshot,
      settings: currentSettings
    }
    scheduleNextPoll()
    broadcastSnapshot(currentSnapshot)
    return {
      ok: true,
      pollIntervalSeconds: candidate,
      snapshot: currentSnapshot
    }
  }

  const setNotificationsEnabled = async (input: SetNotificationsInput): Promise<SetNotificationsResult> => {
    const enabled = input?.enabled === true
    currentSettings = {
      ...currentSettings,
      notificationsEnabled: enabled
    }
    try {
      await orca.settings.set('notificationsEnabled', enabled)
    } catch (err) {
      orca.log(`automation-radar: settings.set(notificationsEnabled) failed (${shortErrorCode(err)})`)
    }
    currentSnapshot = {
      ...currentSnapshot,
      settings: currentSettings
    }
    broadcastSnapshot(currentSnapshot)
    return {
      ok: true,
      notificationsEnabled: enabled,
      snapshot: currentSnapshot
    }
  }

  const updateSettings = async (input: UpdateSettingsInput): Promise<UpdateSettingsResult> => {
    const prev = currentSettings
    const next: RadarSettings = { ...currentSettings }
    const changedKeys: Array<keyof RadarSettings> = []

    if (input?.pollIntervalSeconds !== undefined) {
      const candidate = Math.trunc(Number(input.pollIntervalSeconds))
      if (!(VALID_POLL_INTERVALS as readonly number[]).includes(candidate)) {
        return { ok: false, message: '不支持的轮询周期。' }
      }
      if (next.pollIntervalSeconds !== candidate) {
        next.pollIntervalSeconds = candidate
        changedKeys.push('pollIntervalSeconds')
      }
    }

    if (typeof input?.notificationsEnabled === 'boolean' && next.notificationsEnabled !== input.notificationsEnabled) {
      next.notificationsEnabled = input.notificationsEnabled
      changedKeys.push('notificationsEnabled')
    }

    if (typeof input?.includeWindowsRemote === 'boolean' && next.includeWindowsRemote !== input.includeWindowsRemote) {
      next.includeWindowsRemote = input.includeWindowsRemote
      changedKeys.push('includeWindowsRemote')
    }

    if (input?.maxRunsFetch !== undefined) {
      const candidate = Math.trunc(Number(input.maxRunsFetch))
      if (!(VALID_MAX_RUNS as readonly number[]).includes(candidate)) {
        return { ok: false, message: '不支持的历史记录拉取上限。' }
      }
      if (next.maxRunsFetch !== candidate) {
        next.maxRunsFetch = candidate
        changedKeys.push('maxRunsFetch')
      }
    }

    if (typeof input?.gpuHubUrl === 'string') {
      const trimmed = input.gpuHubUrl.trim()
      if (trimmed && !/^(off|none|false|disabled)$/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
        return { ok: false, message: 'GPU Hub 地址需以 http:// 或 https:// 开头，或留空 / 填 off 关闭。' }
      }
      if (next.gpuHubUrl !== trimmed) {
        next.gpuHubUrl = trimmed
        changedKeys.push('gpuHubUrl')
      }
      if (trimmed) {
        discoveredPeerGpuUrl = null
      }
    }

    currentSettings = next
    for (const key of changedKeys) {
      try {
        await orca.settings.set(key, next[key])
      } catch (err) {
        orca.log(`command-center: settings.set(${key}) failed (${shortErrorCode(err)})`)
      }
    }

    const needsRepoll =
      prev.includeWindowsRemote !== next.includeWindowsRemote ||
      prev.maxRunsFetch !== next.maxRunsFetch ||
      prev.gpuHubUrl !== next.gpuHubUrl ||
      typeof input?.gpuHubUrl === 'string'

    let finalSnapshot: RadarSnapshot
    if (needsRepoll && !isCheckMode) {
      finalSnapshot = await pollOnce()
    } else {
      currentSnapshot = {
        ...currentSnapshot,
        settings: currentSettings
      }
      scheduleNextPoll()
      broadcastSnapshot(currentSnapshot)
      finalSnapshot = currentSnapshot
    }

    let message = '设置已保存'
    if (typeof input?.gpuHubUrl === 'string') {
      if (/^(off|none|false|disabled)$/i.test(next.gpuHubUrl)) {
        message = '已关闭 GPU Hub 显存探测'
      } else if (finalSnapshot.gpuStatus?.online) {
        const g = finalSnapshot.gpuStatus
        message = `GPU Hub 已连接：${g.gpuName}（空闲 ${(g.vramFreeMb / 1024).toFixed(1)} / ${(g.vramTotalMb / 1024).toFixed(1)} GB）`
      } else {
        message = next.gpuHubUrl
          ? '已保存 GPU Hub 地址，当前暂未检测到在线响应'
          : '已切换为仅探测本机 GPU Hub'
      }
    }

    return {
      ok: true,
      settings: currentSettings,
      gpuStatus: finalSnapshot.gpuStatus ?? null,
      snapshot: compactSnapshotForWire(finalSnapshot),
      message
    }
  }

  const bulkAutomations = async (
    input: BulkAutomationsInput,
    signal?: AbortSignal
  ): Promise<BulkAutomationsResult> => {
    const action = input?.action
    const items = Array.isArray(input?.items) ? input.items : []
    if ((action !== 'enable' && action !== 'disable' && action !== 'delete') || items.length === 0) {
      return { ok: false, succeeded: 0, failed: 0, message: '请先勾选至少一条定时任务。' }
    }

    let succeeded = 0
    let failed = 0
    let expiryDirty = false

    for (const item of items) {
      const id = typeof item?.automationId === 'string' ? item.automationId.trim() : ''
      if (!id) continue
      const envName = typeof item?.environment === 'string' && item.environment.trim() ? item.environment.trim() : null
      const args =
        action === 'delete'
          ? ['automations', 'remove', id]
          : ['automations', 'edit', id, action === 'enable' ? '--enabled' : '--disabled']
      if (envName) args.push('--environment', envName)
      args.push('--json')

      try {
        const res = await runOrcaJson<unknown>(cliRunner, args, { timeoutMs: localCliTimeoutMs, signal })
        if (res.ok) {
          succeeded++
          if (action === 'delete') {
            for (const key of Object.keys(expiryMap)) {
              if (key === id || key.endsWith(`:${id}`)) {
                delete expiryMap[key]
                expiryDirty = true
              }
            }
          }
        } else {
          failed++
        }
      } catch {
        failed++
      }
    }

    if (expiryDirty) {
      await safeStorageSet(STORAGE_KEY_EXPIRIES, expiryMap as unknown as JsonValue)
    }

    const snapshot = await pollOnce()
    const verb = action === 'enable' ? '启用' : action === 'disable' ? '暂停' : '删除'
    const message = failed === 0
      ? `已批量${verb} ${succeeded} 项任务`
      : `批量${verb}完成：成功 ${succeeded} 项，失败 ${failed} 项`
    return { ok: failed === 0, succeeded, failed, snapshot, message }
  }

  const editAutomation = async (
    input: EditAutomationInput,
    signal?: AbortSignal
  ): Promise<EditAutomationResult> => {
    const automationId = typeof input?.automationId === 'string' ? input.automationId.trim() : ''
    if (!automationId) {
      return { ok: false, message: '缺少定时任务 ID。' }
    }
    const envName = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    const hostLabel = typeof input?.hostLabel === 'string' && input.hostLabel.trim()
      ? input.hostLabel.trim()
      : (envName ?? '本机')

    const cliArgs = ['automations', 'edit', automationId]
    let hasCliChanges = false

    if (input.updateSchedule && typeof input.schedule === 'string' && input.schedule.trim()) {
      cliArgs.push('--trigger', input.schedule.trim())
      hasCliChanges = true
    }
    if (input.updatePrecheck) {
      const cmd = typeof input.precheckCommand === 'string' ? input.precheckCommand.trim() : ''
      cliArgs.push('--precheck', cmd)
      hasCliChanges = true
    }
    if (input.updatePrompt && typeof input.prompt === 'string' && input.prompt.trim()) {
      cliArgs.push('--prompt', input.prompt.trim())
      hasCliChanges = true
    }

    if (hasCliChanges) {
      if (envName) cliArgs.push('--environment', envName)
      cliArgs.push('--json')
      try {
        const res = await runOrcaJson<unknown>(cliRunner, cliArgs, { timeoutMs: localCliTimeoutMs, signal })
        if (!res.ok) {
          return { ok: false, message: res.error.message || '保存定时任务配置失败。' }
        }
      } catch (err) {
        return { ok: false, message: toUserErrorMessage(err) }
      }
    }

    if (input.updateExpiry) {
      const scopedKey = `${hostLabel}:${automationId}`
      if (typeof input.expiresAtMs === 'number' && Number.isFinite(input.expiresAtMs) && input.expiresAtMs > 0) {
        expiryMap[scopedKey] = Math.trunc(input.expiresAtMs)
      } else {
        delete expiryMap[scopedKey]
        delete expiryMap[automationId]
      }
      await safeStorageSet(STORAGE_KEY_EXPIRIES, expiryMap as unknown as JsonValue)
    }

    const snapshot = await pollOnce()
    return { ok: true, snapshot, message: '已保存修改' }
  }

  const listClosableBotChats = async (
    botTarget: string,
    envName: string | null,
    olderThanDays: number,
    signal?: AbortSignal
  ): Promise<{
    ok: boolean
    closable: RawBotChatEntry[]
    totalChats: number
    protectedCount: number
    errorMessage?: string
  }> => {
    const args = ['bot', 'chats', '--bot', botTarget]
    if (envName) args.push('--environment', envName)
    args.push('--json')

    const res = await runOrcaJson<BotChatsListResult>(cliRunner, args, {
      timeoutMs: localCliTimeoutMs,
      signal
    })
    if (!res.ok) {
      return {
        ok: false,
        closable: [],
        totalChats: 0,
        protectedCount: 0,
        errorMessage: res.error.message || '读取 Bot 会话列表失败。'
      }
    }

    const chats = Array.isArray(res.result?.chats) ? res.result.chats : []
    const openChats = chats.filter((c) => c && c.closed !== true && typeof c.id === 'string' && c.id.trim())
    const activeSessionIds = new Set(
      currentSnapshot.liveTasks
        .filter((t) => (t.environment ?? null) === envName && t.chatSessionId)
        .map((t) => t.chatSessionId as string)
    )
    const days = typeof olderThanDays === 'number' && Number.isFinite(olderThanDays) ? Math.max(0, olderThanDays) : 3
    const cutoffMs = days > 0 ? now() - days * DAY_MS : Number.MAX_SAFE_INTEGER

    const closable: RawBotChatEntry[] = []
    let protectedCount = 0
    for (const chat of openChats) {
      const cid = (chat.id || '').trim()
      if (chat.home === true || chat.self === true || activeSessionIds.has(cid)) {
        protectedCount++
        continue
      }
      const lastTs = toEpochMs(chat.lastActivityAt, 0) ?? 0
      if (days === 0 || (lastTs > 0 && lastTs < cutoffMs)) {
        closable.push(chat)
      }
    }

    return {
      ok: true,
      closable,
      totalChats: openChats.length,
      protectedCount
    }
  }

  const previewBotCleanup = async (
    input: BotCleanupPreviewInput,
    signal?: AbortSignal
  ): Promise<BotCleanupPreviewResult> => {
    const botTarget =
      (typeof input?.botName === 'string' && input.botName.trim()) ||
      (typeof input?.botId === 'string' && input.botId.trim()) ||
      ''
    const envName = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    if (!botTarget) {
      return { ok: false, closableCount: 0, totalChats: 0, protectedCount: 0, sampleTitles: [], message: '缺少 Bot 标识。' }
    }

    try {
      const scan = await listClosableBotChats(botTarget, envName, input.olderThanDays ?? 3, signal)
      if (!scan.ok) {
        return {
          ok: false,
          closableCount: 0,
          totalChats: 0,
          protectedCount: 0,
          sampleTitles: [],
          message: scan.errorMessage
        }
      }
      return {
        ok: true,
        closableCount: scan.closable.length,
        totalChats: scan.totalChats,
        protectedCount: scan.protectedCount,
        sampleTitles: scan.closable
          .slice(0, 3)
          .map((c) => (typeof c.title === 'string' && c.title.trim() ? c.title.trim() : String(c.id)))
      }
    } catch (err) {
      return {
        ok: false,
        closableCount: 0,
        totalChats: 0,
        protectedCount: 0,
        sampleTitles: [],
        message: toUserErrorMessage(err)
      }
    }
  }

  const cleanupBotChats = async (
    input: BotCleanupExecuteInput,
    signal?: AbortSignal
  ): Promise<BotCleanupExecuteResult> => {
    const botTarget =
      (typeof input?.botName === 'string' && input.botName.trim()) ||
      (typeof input?.botId === 'string' && input.botId.trim()) ||
      ''
    const envName = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    if (!botTarget) {
      return { ok: false, closedCount: 0, message: '缺少 Bot 标识。' }
    }

    try {
      const scan = await listClosableBotChats(botTarget, envName, input.olderThanDays ?? 3, signal)
      if (!scan.ok) {
        return { ok: false, closedCount: 0, message: scan.errorMessage }
      }
      if (scan.closable.length === 0) {
        return { ok: true, closedCount: 0, snapshot: currentSnapshot, message: '没有符合条件的闲置旧会话需要清理。' }
      }

      const ids = scan.closable
        .map((c) => (c.id || '').trim())
        .filter(Boolean)
        .slice(0, MAX_CLEANUP_BATCH)

      const args = ['bot', 'chats', 'close', ...ids, '--bot', botTarget]
      if (envName) args.push('--environment', envName)
      args.push('--json')

      const res = await runOrcaJson<unknown>(cliRunner, args, { timeoutMs: localCliTimeoutMs, signal })
      if (!res.ok) {
        return { ok: false, closedCount: 0, message: res.error.message || '清理旧会话失败。' }
      }

      const snapshot = await pollOnce()
      return {
        ok: true,
        closedCount: ids.length,
        snapshot,
        message: `已安全收口 ${ids.length} 个旧会话（Home/活跃会话已自动保留）`
      }
    } catch (err) {
      return { ok: false, closedCount: 0, message: toUserErrorMessage(err) }
    }
  }

  const dismissRecentFinished = async (input: DismissRecentInput): Promise<DismissRecentResult> => {
    if (input?.all === true) {
      recentFinished = []
    } else if (typeof input?.id === 'string' && input.id.trim()) {
      const target = input.id.trim()
      recentFinished = recentFinished.filter((item) => item.id !== target)
    }
    await safeStorageSet(STORAGE_KEY_RECENT_FINISHED, recentFinished as unknown as JsonValue)
    currentSnapshot = {
      ...currentSnapshot,
      recentFinished: [...recentFinished]
    }
    broadcastSnapshot(currentSnapshot)
    return { ok: true, snapshot: currentSnapshot }
  }

  const dispatchTodoToBot = async (
    todo: BoardTodoItem,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; message?: string }> => {
    const botTarget = (todo.botName || todo.botId || '').trim()
    if (!botTarget) {
      return { ok: false, message: '该待办尚未指定接收 Bot，请先指定 Bot 再派单。' }
    }
    const args = [
      'orchestration',
      'send',
      '--to',
      `bot:${botTarget}`,
      '--subject',
      todo.title,
      '--body',
      todo.detail || todo.title,
      '--type',
      'handoff',
      '--chat',
      'new'
    ]
    if (todo.environment) {
      args.push('--on', todo.environment)
    }
    args.push('--json')
    try {
      const res = await runOrcaJson<unknown>(cliRunner, args, { timeoutMs: localCliTimeoutMs, signal })
      if (!res.ok) {
        return { ok: false, message: res.error.message || `派单给「${botTarget}」失败。` }
      }
      return { ok: true }
    } catch (err) {
      return { ok: false, message: toUserErrorMessage(err) }
    }
  }

  const addBoardTodo = async (
    input: AddBoardTodoInput,
    signal?: AbortSignal
  ): Promise<AddBoardTodoResult> => {
    const title = typeof input?.title === 'string' ? input.title.trim() : ''
    if (!title) {
      return { ok: false, message: '请输入待办或派单标题。' }
    }
    const detail = typeof input?.detail === 'string' && input.detail.trim() ? input.detail.trim() : null
    const botId = typeof input?.botId === 'string' && input.botId.trim() ? input.botId.trim() : null
    const botName = typeof input?.botName === 'string' && input.botName.trim() ? input.botName.trim() : null
    const environment = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    const createdAtMs = now()

    const item: BoardTodoItem = {
      id: `todo_${createdAtMs}_${Math.random().toString(36).slice(2, 7)}`,
      title,
      detail,
      botId,
      botName,
      environment,
      status: 'todo',
      createdAtMs,
      dispatchedAtMs: null,
      completedAtMs: null
    }

    if (input?.dispatchNow === true) {
      const sent = await dispatchTodoToBot(item, signal)
      if (!sent.ok) {
        return { ok: false, message: sent.message }
      }
      item.status = 'dispatched'
      item.dispatchedAtMs = now()
    }

    boardTodos = [item, ...boardTodos].slice(0, MAX_BOARD_TODOS)
    await safeStorageSet(STORAGE_KEY_BOARD_TODOS, boardTodos as unknown as JsonValue)

    if (item.status === 'dispatched') {
      const snapshot = await pollOnce()
      return { ok: true, todo: item, snapshot, message: `已派单给「${botName || botId}」` }
    }

    currentSnapshot = {
      ...currentSnapshot,
      boardTodos: [...boardTodos]
    }
    broadcastSnapshot(currentSnapshot)
    return { ok: true, todo: item, snapshot: currentSnapshot, message: '已加入待办列' }
  }

  const updateBoardTodo = async (
    input: UpdateBoardTodoInput,
    signal?: AbortSignal
  ): Promise<UpdateBoardTodoResult> => {
    const id = typeof input?.id === 'string' ? input.id.trim() : ''
    const action = input?.action
    const idx = boardTodos.findIndex((t) => t.id === id)
    if (idx < 0) {
      return { ok: false, message: '未找到该待办卡片。' }
    }

    const target = { ...boardTodos[idx] }
    if (action === 'delete') {
      boardTodos = boardTodos.filter((t) => t.id !== id)
    } else if (action === 'done') {
      target.status = 'done'
      target.completedAtMs = now()
      boardTodos = boardTodos.map((t) => (t.id === id ? target : t))
    } else if (action === 'reopen') {
      target.status = 'todo'
      target.completedAtMs = null
      boardTodos = boardTodos.map((t) => (t.id === id ? target : t))
    } else if (action === 'dispatch') {
      const sent = await dispatchTodoToBot(target, signal)
      if (!sent.ok) {
        return { ok: false, message: sent.message }
      }
      target.status = 'dispatched'
      target.dispatchedAtMs = now()
      boardTodos = boardTodos.map((t) => (t.id === id ? target : t))
    } else {
      return { ok: false, message: '不支持的看板卡片操作。' }
    }

    await safeStorageSet(STORAGE_KEY_BOARD_TODOS, boardTodos as unknown as JsonValue)
    if (action === 'dispatch') {
      const snapshot = await pollOnce()
      return { ok: true, snapshot, message: `已派单给「${target.botName || target.botId}」` }
    }

    currentSnapshot = {
      ...currentSnapshot,
      boardTodos: [...boardTodos]
    }
    broadcastSnapshot(currentSnapshot)
    return { ok: true, snapshot: currentSnapshot }
  }

  const searchSessions = async (
    input: SearchSessionsInput,
    signal?: AbortSignal
  ): Promise<SearchSessionsResult> => {
    const query = typeof input?.query === 'string' ? input.query.trim() : ''
    if (!query) {
      return { ok: true, query: '', hits: [] }
    }
    const limit = typeof input?.limit === 'number' && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(30, Math.trunc(input.limit)))
      : 15

    const onlineRemotes = (currentSnapshot.nodes ?? [])
      .filter((n) => !n.isLocal && n.online && n.environment)
      .map((n) => n.environment as string)

    const searchTargets: Array<{ hostLabel: string; environment: string | null; timeoutMs: number }> = [
      { hostLabel: '本机', environment: null, timeoutMs: localCliTimeoutMs },
      ...onlineRemotes.map((env) => ({
        hostLabel: env,
        environment: env,
        timeoutMs: Math.max(remoteTimeoutMs, 3_500)
      }))
    ]

    try {
      const settled = await Promise.all(
        searchTargets.map(async (target) => {
          const args = ['search', '--query', query, '--limit', String(limit), '--sort', 'newest']
          if (target.environment) args.push('--environment', target.environment)
          args.push('--json')
          try {
            const res = await runOrcaJson<SearchResultEnvelope>(cliRunner, args, {
              timeoutMs: target.timeoutMs,
              signal
            })
            if (!res.ok) return { target, ok: false, error: res.error.message, hits: [] as SessionSearchHit[] }
            const rawHits = Array.isArray(res.result?.hits) ? res.result.hits : []
            const hostBots = currentSnapshot.botStatuses.filter((b) => (b.environment ?? null) === target.environment)
            const mapped: SessionSearchHit[] = rawHits
              .filter((h) => h && typeof h.sessionId === 'string' && h.sessionId.trim())
              .map((h) => {
                const title = typeof h.title === 'string' && h.title.trim() ? h.title.trim() : '未命名会话'
                const cwd = typeof h.cwd === 'string' && h.cwd.trim() ? h.cwd.trim() : null
                const matchedBot = hostBots.find((b) => title.includes(b.name)) ?? null
                const chatSessionId =
                  typeof h.structuredSession?.sessionId === 'string' && h.structuredSession.sessionId.trim()
                    ? h.structuredSession.sessionId.trim()
                    : null
                return {
                  sessionId: String(h.sessionId).trim(),
                  chatSessionId,
                  title,
                  agent: typeof h.agent === 'string' && h.agent.trim() ? h.agent.trim() : 'agent',
                  cwd,
                  hostLabel: target.hostLabel,
                  environment: target.environment,
                  botId: matchedBot?.id ?? null,
                  botName: matchedBot?.name ?? null,
                  updatedAtMs: toEpochMs(h.updatedAt, null),
                  messageCount:
                    typeof h.messageCount === 'number' && Number.isFinite(h.messageCount) ? h.messageCount : null
                }
              })
            return { target, ok: true, error: null, hits: mapped }
          } catch (err) {
            return { target, ok: false, error: toUserErrorMessage(err), hits: [] as SessionSearchHit[] }
          }
        })
      )

      const localOutcome = settled[0]
      const combined = settled
        .flatMap((s) => s.hits)
        .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0))
        .slice(0, limit)

      if (combined.length === 0 && localOutcome && !localOutcome.ok) {
        return { ok: false, query, hits: [], message: localOutcome.error || '全文检索失败。' }
      }
      return { ok: true, query, hits: combined }
    } catch (err) {
      return { ok: false, query, hits: [], message: toUserErrorMessage(err) }
    }
  }

  const openRadarPanel = async (signal?: AbortSignal): Promise<void> => {
    if (isCheckMode) {
      return
    }
    try {
      if (!cachedPluginKey) {
        const listEnv = await runOrcaJson<PluginListResult>(
          cliRunner,
          ['plugin', 'list', '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        )
        if (listEnv.ok) {
          const match = (listEnv.result?.plugins ?? []).find((p) =>
            p.panels?.some((panel) => panel?.id === PANEL_ID)
          )
          if (typeof match?.pluginKey === 'string' && match.pluginKey.trim()) {
            cachedPluginKey = match.pluginKey.trim()
          }
        }
      }
      if (cachedPluginKey) {
        await runOrcaJson<unknown>(
          cliRunner,
          ['plugin', 'open', cachedPluginKey, '--panel', PANEL_ID, '--json'],
          { timeoutMs: localCliTimeoutMs, signal }
        )
      }
    } catch (err) {
      orca.log(`automation-radar: plugin open error (${shortErrorCode(err)})`)
    } finally {
      if (!disposed) {
        void pollOnce()
      }
    }
  }

  // Register panel RPC handlers (shared by both Orca sidebar frame and standalone fullscreen board).
  registerPanelHandler('radar.getState', async () => {
    await initializeState()
    const ageMs = now() - currentSnapshot.generatedAt
    const dayChanged = getDayKeyInTimeZone(now(), timeZone) !== getDayKeyInTimeZone(currentSnapshot.generatedAt, timeZone)
    if (!isCheckMode && (currentSnapshot.runs.length === 0 || ageMs > 15_000 || dayChanged)) {
      void pollOnce()
    }
    return compactSnapshotForWire(currentSnapshot) as unknown as JsonValue
  })

  registerPanelHandler('radar.refresh', async () => {
    cliBotItemsCache.clear()
    remotePeerAvatarCache.clear()
    remotePeerWorkflowLinksCache.clear()
    const snapshot = await pollOnce()
    return compactSnapshotForWire(snapshot) as unknown as JsonValue
  })

  registerPanelHandler('radar.getAvatars', async () => {
    // Ensure local avatars are read immediately even if getAvatars arrives before first poll completes
    if (latestLocalAvatarRecords.length === 0 && !isCheckMode) {
      latestLocalAvatarRecords = await botAvatarsReader().catch(() => [] as BotAvatarRecord[])
      for (const r of latestLocalAvatarRecords) {
        if (r.uploadDataUrl && r.avatar?.startsWith('upload:')) {
          remoteAvatarUploads.set(`${r.id || r.name}|${r.avatar}`, r.uploadDataUrl)
        }
      }
    }
    const allMascots = loadInstalledOrcaMascotAssets()
    // Keep IPC response comfortably compact: include all mascots referenced by active bots + 6 fallback mascots
    const neededMascots = new Set<string>(['D1', 'E1', 'I1', 'O1', 'M1', 'A1', 'H1', 'K2', 'N1', 'H2'])
    for (const b of currentSnapshot.botStatuses ?? []) {
      if (typeof b.avatar === 'string' && b.avatar.startsWith('mascot:')) {
        neededMascots.add(b.avatar.slice('mascot:'.length))
      }
    }
    for (const r of latestLocalAvatarRecords) {
      if (typeof r.avatar === 'string' && r.avatar.startsWith('mascot:')) {
        neededMascots.add(r.avatar.slice('mascot:'.length))
      }
    }
    const mascots: Record<string, string> = {}
    for (const id of neededMascots) {
      if (allMascots[id]) mascots[id] = allMascots[id]
    }
    const uploads: Record<string, string> = {}
    for (const [k, v] of remoteAvatarUploads.entries()) {
      uploads[k] = v
    }
    return { mascots, uploads } as unknown as JsonValue
  })

  registerPanelHandler('radar.openChat', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as OpenChatInput
    const res = await openChatSession(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.toggleAutomation', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as ToggleAutomationInput
    const res = await toggleAutomation(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.runAutomation', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as RunAutomationInput
    const res = await runAutomationNow(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.focusTask', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as FocusTaskInput
    const res = await focusLiveTask(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.cancelRun', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as CancelRunInput
    const res = await cancelAutomationRun(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.setPollInterval', async (input) => {
    const payload = (input && typeof input === 'object' ? input : {}) as SetPollIntervalInput
    const res = await setPollInterval(payload)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.setNotificationsEnabled', async (input) => {
    const payload = (input && typeof input === 'object' ? input : {}) as SetNotificationsInput
    const res = await setNotificationsEnabled(payload)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.updateSettings', async (input) => {
    const payload = (input && typeof input === 'object' ? input : {}) as UpdateSettingsInput
    const res = await updateSettings(payload)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.bulkAutomations', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as BulkAutomationsInput
    const res = await bulkAutomations(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.editAutomation', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as EditAutomationInput
    const res = await editAutomation(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.previewBotCleanup', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as BotCleanupPreviewInput
    const res = await previewBotCleanup(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.cleanupBotChats', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as BotCleanupExecuteInput
    const res = await cleanupBotChats(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.dismissRecent', async (input) => {
    const payload = (input && typeof input === 'object' ? input : {}) as DismissRecentInput
    const res = await dismissRecentFinished(payload)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.addBoardTodo', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as AddBoardTodoInput
    const res = await addBoardTodo(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.updateBoardTodo', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as UpdateBoardTodoInput
    const res = await updateBoardTodo(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.searchSessions', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as SearchSessionsInput
    const res = await searchSessions(payload, context.signal)
    return res as unknown as JsonValue
  })

  const mapWithConcurrency = async <T, R>(
    items: readonly T[],
    concurrency: number,
    fn: (item: T, index: number) => Promise<R>
  ): Promise<R[]> => {
    const out = new Array<R>(items.length)
    let cursor = 0
    const runners = Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, async () => {
      while (cursor < items.length) {
        const idx = cursor++
        out[idx] = await fn(items[idx], idx)
      }
    })
    await Promise.all(runners)
    return out
  }

  const readJobLog = async (
    input: ReadJobLogInput,
    signal: AbortSignal
  ): Promise<ReadJobLogResult> => {
    const dispatchId = typeof input?.dispatchId === 'string' ? input.dispatchId.trim() : ''
    const terminalHandle = typeof input?.terminalHandle === 'string' ? input.terminalHandle.trim() : ''
    const runId = typeof input?.runId === 'string' ? input.runId.trim() : ''
    const envName = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    const limit = Math.max(10, Math.min(120, Math.trunc(Number(input?.limit) || 45)))
    const fallbackTitle = typeof input?.title === 'string' && input.title.trim() ? input.title.trim() : ''

    if (runId && !dispatchId && !terminalHandle) {
      const matched = (currentSnapshot.runs ?? []).find((r) => r.id === runId)
      if (!matched) {
        return { ok: false, title: fallbackTitle || runId, source: 'run', status: null, lines: [], message: '未找到该自动化运行记录' }
      }
      const lines: string[] = []
      if (matched.error) lines.push(`[错误] ${matched.error}`)
      if (matched.precheck) {
        lines.push(`$ ${matched.precheck.command} (exit=${matched.precheck.exitCode ?? '—'})`)
        if (matched.precheck.stdout) lines.push(...matched.precheck.stdout.split(/\r?\n/))
        if (matched.precheck.stderr) lines.push(...matched.precheck.stderr.split(/\r?\n/))
      }
      if (matched.outputMarkdown) {
        lines.push(...matched.outputMarkdown.split(/\r?\n/))
      } else if (matched.summaryText) {
        lines.push(matched.summaryText)
      }
      return {
        ok: true,
        title: fallbackTitle || matched.automationName,
        source: 'automation_run',
        status: matched.status,
        lines: lines.slice(-limit)
      }
    }

    const extractLinesFromUnknown = (val: unknown): string[] => {
      if (!val) return []
      if (typeof val === 'string') return val.split(/\r?\n/)
      if (Array.isArray(val)) {
        const out: string[] = []
        for (const item of val) {
          if (typeof item === 'string') {
            out.push(item)
          } else if (item && typeof item === 'object') {
            const rec = item as Record<string, unknown>
            const role = typeof rec.role === 'string' ? `[${rec.role}] ` : ''
            const text =
              typeof rec.text === 'string'
                ? rec.text
                : typeof rec.content === 'string'
                  ? rec.content
                  : typeof rec.line === 'string'
                    ? rec.line
                    : typeof rec.message === 'string'
                      ? rec.message
                      : ''
            if (text) out.push(`${role}${text}`)
          }
        }
        return out
      }
      return []
    }

    if (dispatchId) {
      const args = ['orchestration', 'worker-read', '--dispatch', dispatchId, '--limit', String(limit)]
      if (envName) args.push('--environment', envName)
      args.push('--json')
      try {
        const res = await runOrcaJson<Record<string, unknown>>(cliRunner, args, {
          timeoutMs: envName ? remoteTimeoutMs : localCliTimeoutMs,
          signal
        })
        if (!res.ok || !res.result) {
          return {
            ok: false,
            title: fallbackTitle || dispatchId,
            source: 'worker',
            status: null,
            lines: [],
            message: res.error?.message || '读取支线 Worker 日志失败'
          }
        }
        const r = res.result as Record<string, unknown>
        const termObj = r.terminal && typeof r.terminal === 'object' ? (r.terminal as Record<string, unknown>) : null
        const lines = [
          ...extractLinesFromUnknown(r.lines),
          ...extractLinesFromUnknown(r.tail),
          ...extractLinesFromUnknown(r.entries),
          ...extractLinesFromUnknown(r.items),
          ...extractLinesFromUnknown(r.messages),
          ...extractLinesFromUnknown(r.output),
          ...extractLinesFromUnknown(termObj?.tail)
        ].filter((line) => line !== undefined)
        const src = typeof r.source === 'string' ? r.source : 'worker'
        const st =
          typeof r.status === 'string'
            ? r.status
            : typeof r.workerState === 'string'
              ? r.workerState
              : typeof termObj?.status === 'string'
                ? termObj.status
                : null
        return {
          ok: true,
          title: fallbackTitle || `Worker · ${dispatchId.slice(0, 14)}`,
          source: src,
          status: st,
          lines: lines.length > 0 ? lines.slice(-limit) : ['（当前无新的尾部输出记录）']
        }
      } catch (err) {
        return {
          ok: false,
          title: fallbackTitle || dispatchId,
          source: 'worker',
          status: null,
          lines: [],
          message: err instanceof Error ? err.message : '读取 Worker 日志超时'
        }
      }
    }

    if (terminalHandle) {
      const args = ['terminal', 'read', '--terminal', terminalHandle, '--limit', String(limit)]
      if (envName) args.push('--environment', envName)
      args.push('--json')
      try {
        const res = await runOrcaJson<{ terminal?: { status?: string; tail?: string[]; source?: string } }>(
          cliRunner,
          args,
          {
            timeoutMs: envName ? remoteTimeoutMs : localCliTimeoutMs,
            signal
          }
        )
        if (!res.ok || !res.result?.terminal) {
          return {
            ok: false,
            title: fallbackTitle || terminalHandle,
            source: 'terminal',
            status: null,
            lines: [],
            message: res.error?.message || '读取终端输出失败'
          }
        }
        const tail = Array.isArray(res.result.terminal.tail) ? res.result.terminal.tail : []
        return {
          ok: true,
          title: fallbackTitle || `终端 · ${terminalHandle.slice(0, 12)}`,
          source: res.result.terminal.source || 'terminal',
          status: res.result.terminal.status || null,
          lines: tail.length > 0 ? tail.slice(-limit) : ['（终端当前输出为空）']
        }
      } catch (err) {
        return {
          ok: false,
          title: fallbackTitle || terminalHandle,
          source: 'terminal',
          status: null,
          lines: [],
          message: err instanceof Error ? err.message : '读取终端日志超时'
        }
      }
    }

    return { ok: false, title: fallbackTitle || '后台日志', source: 'none', status: null, lines: [], message: '缺少可读取的 dispatchId 或终端句柄' }
  }

  const releaseWorker = async (
    input: ReleaseWorkerInput,
    signal: AbortSignal
  ): Promise<ReleaseWorkerResult> => {
    const targets: Array<{ dispatchId: string; environment: string | null }> = []
    if (input?.allRetained) {
      const seen = new Set<string>()
      for (const job of currentSnapshot.backgroundJobs ?? []) {
        if (job.origin !== 'supervised_worker' || job.status !== 'retained' || !job.dispatchId) continue
        const k = `${job.environment || 'local'}:${job.dispatchId}`
        if (seen.has(k)) continue
        seen.add(k)
        targets.push({ dispatchId: job.dispatchId, environment: job.environment })
      }
    } else if (typeof input?.dispatchId === 'string' && input.dispatchId.trim()) {
      targets.push({
        dispatchId: input.dispatchId.trim(),
        environment: typeof input.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
      })
    }

    if (targets.length === 0) {
      return { ok: true, releasedCount: 0, failedCount: 0, snapshot: compactSnapshotForWire(currentSnapshot), message: '当前没有需要释放的保留终端' }
    }

    let releasedCount = 0
    let failedCount = 0
    const results = await mapWithConcurrency(targets, 4, async (t) => {
      const args = ['orchestration', 'worker-release', '--dispatch', t.dispatchId]
      if (t.environment) args.push('--environment', t.environment)
      args.push('--json')
      try {
        const res = await runOrcaJson<Record<string, unknown>>(cliRunner, args, {
          timeoutMs: t.environment ? remoteTimeoutMs : localCliTimeoutMs,
          signal
        })
        return res.ok
      } catch {
        return false
      }
    })
    for (const ok of results) {
      if (ok) releasedCount += 1
      else failedCount += 1
    }

    const updated = await pollOnce()
    return {
      ok: failedCount === 0,
      releasedCount,
      failedCount,
      snapshot: compactSnapshotForWire(updated),
      message:
        failedCount === 0
          ? `已释放 ${releasedCount} 个保留终端`
          : `已释放 ${releasedCount} 个保留终端，${failedCount} 个未完成`
    }
  }

  const stopWorker = async (
    input: StopWorkerInput,
    signal: AbortSignal
  ): Promise<StopWorkerResult> => {
    const dispatchId = typeof input?.dispatchId === 'string' ? input.dispatchId.trim() : ''
    if (!dispatchId) {
      return { ok: false, message: '缺少 dispatchId' }
    }
    const envName = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    const args = ['orchestration', 'worker-stop', '--dispatch', dispatchId]
    if (envName) args.push('--environment', envName)
    args.push('--json')
    try {
      const res = await runOrcaJson<Record<string, unknown>>(cliRunner, args, {
        timeoutMs: envName ? remoteTimeoutMs : localCliTimeoutMs,
        signal
      })
      if (!res.ok) {
        return { ok: false, message: res.error?.message || '停止支线 Worker 失败' }
      }
      const updated = await pollOnce()
      return {
        ok: true,
        snapshot: compactSnapshotForWire(updated),
        message: `已强制终止支线 Worker（${dispatchId.slice(0, 12)}）`
      }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : '停止 Worker 异常' }
    }
  }

  const closeTerminal = async (
    input: CloseTerminalInput,
    signal: AbortSignal
  ): Promise<CloseTerminalResult> => {
    const handle = typeof input?.terminalHandle === 'string' ? input.terminalHandle.trim() : ''
    if (!handle) {
      return { ok: false, message: '缺少 terminalHandle' }
    }
    const envName = typeof input?.environment === 'string' && input.environment.trim() ? input.environment.trim() : null
    const args = ['terminal', 'close', '--terminal', handle]
    if (envName) args.push('--environment', envName)
    args.push('--json')
    try {
      const res = await runOrcaJson<Record<string, unknown>>(cliRunner, args, {
        timeoutMs: envName ? remoteTimeoutMs : localCliTimeoutMs,
        signal
      })
      if (!res.ok) {
        return { ok: false, message: res.error?.message || '关闭终端失败' }
      }
      const updated = await pollOnce()
      return {
        ok: true,
        snapshot: compactSnapshotForWire(updated),
        message: '已强制关闭后台终端'
      }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : '关闭终端异常' }
    }
  }

  const toggleGameMode = async (
    input: ToggleGameModeInput,
    signal: AbortSignal
  ): Promise<ToggleGameModeResult> => {
    const enable = input?.enable === true
    if (enable) {
      const unloadRes = await gpuUnloader(signal, currentSettings.gpuHubUrl || discoveredPeerGpuUrl || '').catch((err) => ({
        ok: false,
        message: err instanceof Error ? err.message : '卸显存失败'
      }))

      // Pause all currently enabled automations on Windows host(s)
      const isWinHost = (hostLabel: string, env: string | null): boolean =>
        /win/i.test(env || '') || /win/i.test(hostLabel || '') || (process.platform === 'win32' && !env)
      const winEnabledAutos = (currentSnapshot.automations ?? []).filter(
        (a) => a.enabled && isWinHost(a.hostLabel, a.environment)
      )
      const pausedList: GameModeState['pausedAutomations'] = []
      await mapWithConcurrency(winEnabledAutos, 4, async (auto) => {
        const args = ['automations', 'edit', auto.id, '--disabled']
        if (auto.environment) args.push('--environment', auto.environment)
        args.push('--json')
        try {
          const res = await runOrcaJson<Record<string, unknown>>(cliRunner, args, {
            timeoutMs: auto.environment ? remoteTimeoutMs : localCliTimeoutMs,
            signal
          })
          if (res.ok) {
            pausedList.push({
              automationId: auto.id,
              name: auto.name,
              environment: auto.environment
            })
          }
        } catch {
          // Best-effort pause per automation
        }
      })

      gameModeState = {
        active: true,
        activatedAtMs: now(),
        pausedAutomations: pausedList,
        lastUnloadOk: unloadRes.ok,
        lastUnloadMessage: unloadRes.message
      }
      await safeStorageSet(STORAGE_KEY_GAME_MODE, gameModeState as unknown as JsonValue)
      const updated = await pollOnce()
      const msgParts = [
        unloadRes.ok ? '已卸载 Windows 显存' : `显存卸载跳过（${unloadRes.message}）`,
        pausedList.length > 0 ? `已暂停 ${pausedList.length} 项 Windows 定时任务` : '无须暂停 Windows 定时任务'
      ]
      return {
        ok: true,
        gameMode: gameModeState,
        snapshot: compactSnapshotForWire(updated),
        message: `游戏礼让模式已开启：${msgParts.join('，')}`
      }
    }

    // Restore previously paused Windows automations
    const toRestore = [...gameModeState.pausedAutomations]
    let restoredCount = 0
    await mapWithConcurrency(toRestore, 4, async (item) => {
      const args = ['automations', 'edit', item.automationId, '--enabled']
      if (item.environment) args.push('--environment', item.environment)
      args.push('--json')
      try {
        const res = await runOrcaJson<Record<string, unknown>>(cliRunner, args, {
          timeoutMs: item.environment ? remoteTimeoutMs : localCliTimeoutMs,
          signal
        })
        if (res.ok) restoredCount += 1
      } catch {
        // Best-effort restore
      }
    })

    gameModeState = {
      active: false,
      activatedAtMs: null,
      pausedAutomations: [],
      lastUnloadOk: null,
      lastUnloadMessage: null
    }
    await safeStorageSet(STORAGE_KEY_GAME_MODE, gameModeState as unknown as JsonValue)
    const updated = await pollOnce()
    return {
      ok: true,
      gameMode: gameModeState,
      snapshot: compactSnapshotForWire(updated),
      message:
        toRestore.length > 0
          ? `已退出游戏模式并恢复 ${restoredCount}/${toRestore.length} 项 Windows 定时任务`
          : '已退出游戏礼让模式，Windows 算力恢复待命'
    }
  }

  registerPanelHandler('radar.readJobLog', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as ReadJobLogInput
    const res = await readJobLog(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.releaseWorker', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as ReleaseWorkerInput
    const res = await releaseWorker(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.stopWorker', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as StopWorkerInput
    const res = await stopWorker(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.closeTerminal', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as CloseTerminalInput
    const res = await closeTerminal(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.toggleGameMode', async (input, context) => {
    const payload = (input && typeof input === 'object' ? input : {}) as ToggleGameModeInput
    const res = await toggleGameMode(payload, context.signal)
    return res as unknown as JsonValue
  })

  registerPanelHandler('radar.openPopout', async (input) => {
    const payload = (input && typeof input === 'object' ? input : {}) as OpenPopoutInput
    const res = await openPopoutBoard(payload)
    return res as unknown as JsonValue
  })

  // Register palette & status bar commands.
  disposables.push(
    orca.commands.register(COMMAND_OPEN, async (_args, context) => {
      await openRadarPanel(context.signal)
      return { ok: true }
    })
  )

  disposables.push(
    orca.commands.register(COMMAND_REFRESH, async () => {
      const snapshot = await pollOnce()
      return {
        ok: true,
        runs: snapshot.runs.length,
        automations: snapshot.automations.length
      }
    })
  )

  disposables.push(
    orca.commands.register(COMMAND_OPEN_BOARD, async () => {
      return (await openPopoutBoard({ tab: 'board' })) as unknown as JsonValue
    })
  )

  // Hot-reload settings changes from Orca Settings.
  disposables.push(
    orca.settings.onDidChange(() => {
      if (disposed) {
        return
      }
      void (async () => {
        const prev = currentSettings
        const next = await loadSettings()
        currentSnapshot = {
          ...currentSnapshot,
          settings: next
        }
        if (
          prev.includeWindowsRemote !== next.includeWindowsRemote ||
          prev.maxRunsFetch !== next.maxRunsFetch ||
          prev.gpuHubUrl !== next.gpuHubUrl
        ) {
          void pollOnce()
        } else {
          broadcastSnapshot(currentSnapshot)
          scheduleNextPoll()
        }
      })()
    })
  )

  const teardown = (): void => {
    disposed = true
    lifecycleController.abort()
    clearPollTimer()
    for (const res of Array.from(sseClients)) {
      try {
        res.end()
      } catch {
        // Ignore
      }
    }
    sseClients.clear()
    if (popoutServer) {
      try {
        popoutServer.close()
      } catch {
        // Ignore
      }
      popoutServer = null
      popoutPort = null
    }
    if (peerAvatarServer) {
      try {
        peerAvatarServer.close()
      } catch {
        // Ignore
      }
      peerAvatarServer = null
    }
    while (disposables.length > 0) {
      const d = disposables.pop()
      try {
        d?.dispose()
      } catch {
        // Ignore disposal errors during shutdown.
      }
    }
    activeTeardowns.delete(teardown)
  }

  activeTeardowns.add(teardown)

  if (isCheckMode) {
    void initializeState()
  } else {
    void pollOnce()
  }

  return teardown
}

export default function activate(orca: OrcaWorkerApi): void {
  createRadarWorker(orca, testDepsOverride)
}

export function deactivate(): void {
  for (const teardown of Array.from(activeTeardowns)) {
    teardown()
  }
}
