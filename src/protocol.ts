export const PANEL_ID = 'command-center'
export const STATUS_BAR_ITEM_ID = 'command-center-status'
export const COMMAND_OPEN = 'commandCenter.open'
export const COMMAND_REFRESH = 'commandCenter.refresh'
export const COMMAND_OPEN_BOARD = 'commandCenter.openBoard'

export const STORAGE_KEY_SNAPSHOT = 'radar.cachedSnapshot.v1'
export const STORAGE_KEY_NOTIFIED = 'radar.notifiedAlerts.v1'
export const STORAGE_KEY_ARCHIVED_RUNS = 'radar.archivedRuns.v1'
export const STORAGE_KEY_EXPIRIES = 'radar.automationExpiries.v1'
export const STORAGE_KEY_RECENT_FINISHED = 'radar.recentFinished.v1'
export const STORAGE_KEY_BOARD_TODOS = 'radar.boardTodos.v1'

export const VALID_POLL_INTERVALS = [15, 30, 60, 120, 300] as const
export const VALID_MAX_RUNS = [100, 200, 300, 500] as const

export const DEFAULT_POLL_INTERVAL_SECONDS = 30
export const DEFAULT_NOTIFICATIONS_ENABLED = true
export const DEFAULT_INCLUDE_WINDOWS_REMOTE = true
export const DEFAULT_MAX_RUNS_FETCH = 200
export const WINDOWS_REMOTE_TIMEOUT_MS = 2_000
export const GPU_PROBE_TIMEOUT_MS = 1_200
export const LOCAL_CLI_TIMEOUT_MS = 10_000
export const DEFAULT_TIMEZONE = 'Asia/Shanghai'

export type TimeWindow = 'today' | 'yesterday' | 'last7d'
export type RunCategory = 'completed' | 'failed' | 'running' | 'skipped'
export type RemoteStatus = 'merged' | 'offline_fallback' | 'disabled'

export type RadarSettings = {
  pollIntervalSeconds: number
  notificationsEnabled: boolean
  includeWindowsRemote: boolean
  maxRunsFetch: number
  gpuHubUrl: string
}

export type RawBotSummary = {
  id?: string
  name?: string
  agent?: string | null
  avatar?: string | null
  avatarColor?: string | null
  paused?: boolean
  specialty?: string | null
  chats?: {
    count?: number
    home?: boolean
  } | null
  server?: {
    on?: string
    name?: string
  } | null
}

export type RawAgentEntry = {
  orcaSessionId?: string | null
  kind?: string | null
  agent?: string | null
  state?: string | null
  mainAgentState?: string | null
  worktreeId?: string | null
  workspace?: string | null
  hostId?: string | null
  title?: string | null
  lastAssistantMessage?: string | null
  updatedAt?: number | string | null
}

export type RawTerminalEntry = {
  handle?: string | null
  terminalHandle?: string | null
  id?: string | null
  title?: string | null
  name?: string | null
  worktreeId?: string | null
  worktreeDisplayName?: string | null
  running?: boolean
  status?: string | null
  command?: string | null
}

export type RawWorktreeEntry = {
  id?: string | null
  repoId?: string | null
  hostId?: string | null
  path?: string | null
  branch?: string | null
  displayName?: string | null
  isMainWorktree?: boolean
  isArchived?: boolean
  isUnread?: boolean
  isPinned?: boolean
  lastActivityAt?: number | string | null
  workspaceStatus?: string | null
  linkedPR?: {
    number?: number | string | null
    title?: string | null
    url?: string | null
  } | null
  git?: {
    path?: string | null
    branch?: string | null
    isMainWorktree?: boolean
  } | null
}

export type RawEnvironment = {
  id?: string
  name?: string
  endpoints?: Array<{
    id?: string
    kind?: string
    endpoint?: string
  }>
}

export type RawAutomation = {
  id?: string
  name?: string
  prompt?: string | null
  precheck?: unknown
  agentId?: string | null
  bot?: {
    botId?: string | null
    runsIn?: string | null
    resultsTo?: string | null
  } | null
  once?: {
    by?: number | string | null
  } | null
  workspaceId?: string | null
  timezone?: string | null
  rrule?: string | null
  enabled?: boolean
  nextRunAt?: number | string | null
  createdAt?: number | string | null
  updatedAt?: number | string | null
}

export type RawAutomationSummaryItem = {
  automationId?: string
  usageSummary?: {
    lastRunStatus?: string | null
    lastRunAt?: number | string | null
    lastRunListedAt?: number | string | null
  } | null
}

export type RawPrecheckResult = {
  command?: string | null
  exitCode?: number | null
  timedOut?: boolean
  durationMs?: number | null
  stdout?: string | null
  stderr?: string | null
  error?: string | null
  startedAt?: number | string | null
  completedAt?: number | string | null
}

export type RawOutputSnapshot = {
  format?: string | null
  content?: string | null
  capturedAt?: number | string | null
  truncated?: boolean
}

export type RawAutomationRun = {
  id?: string
  automationId?: string
  runNumber?: number | null
  title?: string | null
  scheduledFor?: number | string | null
  status?: string | null
  trigger?: string | null
  workspaceId?: string | null
  workspaceDisplayName?: string | null
  sessionKind?: string | null
  chatSessionId?: string | null
  outputSnapshot?: RawOutputSnapshot | null
  precheckResult?: RawPrecheckResult | null
  error?: string | null
  startedAt?: number | string | null
  dispatchedAt?: number | string | null
  completedAt?: number | string | null
  finishedAt?: number | string | null
  createdAt?: number | string | null
  launchedAt?: number | string | null
}

export type NormalizedPrecheck = {
  command: string
  exitCode: number | null
  timedOut: boolean
  durationMs: number | null
  stdout: string
  stderr: string
  error: string | null
}

export type RadarRun = {
  id: string
  automationId: string
  automationName: string
  runNumber: number | null
  botId: string | null
  botName: string
  hostLabel: string
  environment: string | null
  status: string
  category: RunCategory
  trigger: string
  timestampMs: number
  startedAtMs: number | null
  completedAtMs: number | null
  durationMs: number | null
  summaryText: string
  outputMarkdown: string | null
  outputTruncated: boolean
  error: string | null
  precheck: NormalizedPrecheck | null
  chatSessionId: string | null
  workspaceId: string | null
  archived?: boolean
}

export type AutomationHealthLevel =
  | 'ok'
  | 'idle_burn'
  | 'failing'
  | 'bot_paused'
  | 'bot_missing'
  | 'expiring_soon'

export type AutomationHealth = {
  level: AutomationHealthLevel
  label: string | null
  detail: string | null
  runs7d: number
  realRuns7d: number
  skippedRuns7d: number
  failedRuns7d: number
  consecutiveFailures: number
}

export type RadarAutomation = {
  id: string
  name: string
  enabled: boolean
  botId: string | null
  botName: string
  hostLabel: string
  environment: string | null
  prompt: string | null
  precheckCommand: string | null
  scheduleRaw: string | null
  scheduleHuman: string
  timezone: string
  isOnce: boolean
  onceAtMs: number | null
  nextRunAtMs: number | null
  expiresAtMs: number | null
  hasPrecheck: boolean
  lastRunStatus: string | null
  lastRunCategory: RunCategory | null
  lastRunAtMs: number | null
  runCountInHistory: number
  health: AutomationHealth
}

export type WindowMetrics = {
  completedCount: number
  failedCount: number
  runningCount: number
  skippedCount: number
  totalCount: number
}

export type BotActivityStatus = 'working' | 'attention' | 'idle' | 'paused'
export type BotAttentionReason = 'needs_you' | 'auto_failed' | null

export type RadarBotSession = {
  id: string
  title: string
  state: 'working' | 'attention' | 'done'
  updatedAtMs: number | null
  preview: string | null
}

export type RadarBotStatus = {
  id: string
  name: string
  agent: string
  modelLabel: string | null
  specialty: string | null
  paused: boolean
  hostLabel: string
  environment: string | null
  status: BotActivityStatus
  attentionReason: BotAttentionReason
  workingCount: number
  chatCount: number | null
  enabledAutomationCount: number
  totalAutomationCount: number
  todayRealCount: number
  todayFailedCount: number
  avatar?: string | null
  avatarColor?: string | null
  worktreeId: string | null
  latestSessionId: string | null
  latestActivityAtMs: number | null
  latestPreview: string | null
  sessions: RadarBotSession[]
}

export type RadarWorktreeAgent = {
  id: string
  title: string
  agent: string
  state: 'working' | 'attention' | 'done'
  updatedAtMs: number | null
  preview: string | null
}

export type RadarWorktreeTerminal = {
  handle: string
  title: string
  command: string | null
  running: boolean
}

export type RadarWorktree = {
  id: string
  displayName: string
  path: string
  branch: string | null
  workspaceStatus: string
  hostLabel: string
  environment: string | null
  isMainWorktree: boolean
  isPinned: boolean
  isUnread: boolean
  linkedPrLabel: string | null
  lastActivityAtMs: number | null
  activeAgentCount: number
  activeTerminalCount: number
  attentionCount: number
  agents: RadarWorktreeAgent[]
  terminals: RadarWorktreeTerminal[]
}

export type LiveTaskKind = 'bot_chat' | 'worktree_agent' | 'automation' | 'terminal'

export type RadarLiveTask = {
  id: string
  kind: LiveTaskKind
  state: 'working' | 'attention'
  title: string
  subtitle: string
  agent: string | null
  botId: string | null
  botName: string | null
  hostLabel: string
  environment: string | null
  chatSessionId: string | null
  worktreeId: string | null
  terminalHandle: string | null
  automationId: string | null
  runId: string | null
  startedAtMs: number | null
  updatedAtMs: number | null
}

export type RadarGpuStatus = {
  online: boolean
  gpuName: string
  vramFreeMb: number
  vramUsedMb: number
  vramTotalMb: number
  gpuUtilPct: number | null
  gamingBusy: boolean
}

export type RadarRecentFinished = {
  id: string
  kind: 'automation' | 'bot_chat' | 'worktree_agent'
  outcome: 'completed' | 'failed'
  title: string
  subtitle: string
  botId: string | null
  botName: string | null
  hostLabel: string
  environment: string | null
  chatSessionId: string | null
  worktreeId: string | null
  automationId: string | null
  runId: string | null
  finishedAtMs: number
}

export type DailyTrendPoint = {
  dayKey: string
  label: string
  completed: number
  failed: number
  skipped: number
  total: number
}

export type ScheduleHourSlot = {
  hour: number
  count: number
  collision: boolean
  automations: Array<{
    id: string
    name: string
    botName: string
    hostLabel: string
  }>
}

export type BoardTodoStatus = 'todo' | 'dispatched' | 'done'

export type BotItemStatus = 'needs_you' | 'working' | 'waiting' | 'planned' | 'done' | 'canceled'

export type RadarBotItem = {
  uid: string
  number: number
  botId: string
  botName: string
  hostLabel: string
  environment: string | null
  chatId: string | null
  title: string
  doneMeans: string | null
  closeNote: string | null
  status: BotItemStatus
  createdAtMs: number
  updatedAtMs: number
  lastActivityAtMs: number
  closedAtMs: number | null
}

export type BoardTodoItem = {
  id: string
  title: string
  detail: string | null
  botId: string | null
  botName: string | null
  environment: string | null
  status: BoardTodoStatus
  createdAtMs: number
  dispatchedAtMs: number | null
  completedAtMs: number | null
}

export type RadarNodeStatus = {
  name: string
  environment: string | null
  isLocal: boolean
  online: boolean
  botCount: number
  workingBotCount: number
  worktreeCount: number
  automationCount: number
  runCount: number
  liveTaskCount: number
}

export type SessionSearchHit = {
  sessionId: string
  chatSessionId: string | null
  title: string
  agent: string
  cwd: string | null
  hostLabel: string
  environment: string | null
  botId: string | null
  botName: string | null
  updatedAtMs: number | null
  messageCount: number | null
}

export type RawWorkerEntry = {
  dispatchId?: string | null
  taskId?: string | null
  runId?: string | null
  state?: string | null
  workerState?: string | null
  dispatchStatus?: string | null
  liveness?: string | null
  terminal?: string | null
  terminalState?: string | null
  workspace?: string | null
  host?: string | null
  title?: string | null
  createdAt?: number | string | null
  updatedAt?: number | string | null
}

export type RawWorkflowDispatchLink = {
  dispatchId: string
  botId: string | null
  botName?: string | null
  itemNumber?: number | null
  itemTitle?: string | null
  host?: string | null
  createdAtMs?: number | null
  closedAtMs?: number | null
  closeReason?: string | null
}

export type WorkflowEdgeKind = 'handoff' | 'worker' | 'automation' | 'independent'
export type WorkflowEdgeStatus = 'active' | 'waiting' | 'done' | 'failed'

export type RadarWorkflowEdge = {
  id: string
  kind: WorkflowEdgeKind
  status: WorkflowEdgeStatus
  fromType: 'bot' | 'independent'
  fromId: string
  fromLabel: string
  toType: 'bot' | 'worker' | 'automation' | 'worktree'
  toId: string
  toLabel: string
  title: string
  subtitle: string | null
  hostLabel: string
  environment: string | null
  itemNumber: number | null
  chatSessionId: string | null
  worktreeId: string | null
  dispatchId: string | null
  terminalHandle: string | null
  updatedAtMs: number | null
}

export type BackgroundJobOrigin =
  | 'bot_subtask'
  | 'independent_agent'
  | 'supervised_worker'
  | 'terminal'
  | 'automation'

export type RadarBackgroundJob = {
  id: string
  origin: BackgroundJobOrigin
  isBotSpawned: boolean
  status: 'running' | 'attention' | 'retained' | 'completed' | 'failed'
  title: string
  subtitle: string | null
  ownerBotId: string | null
  ownerBotName: string | null
  hostLabel: string
  environment: string | null
  workspaceName: string | null
  worktreeId: string | null
  chatSessionId: string | null
  dispatchId: string | null
  terminalHandle: string | null
  automationId: string | null
  runId: string | null
  itemNumber: number | null
  startedAtMs: number | null
  updatedAtMs: number | null
}

export type ModelBillingTier = 'api_metered' | 'subscription'

export type RadarStalledTask = {
  id: string
  kind: 'automation' | 'worker' | 'bot_chat' | 'worktree_agent' | 'terminal'
  severity: 'critical' | 'warning'
  title: string
  subtitle: string | null
  reason: string
  elapsedMs: number
  silentMs: number | null
  botId: string | null
  botName: string | null
  hostLabel: string
  environment: string | null
  automationId: string | null
  runId: string | null
  dispatchId: string | null
  terminalHandle: string | null
  worktreeId: string | null
  chatSessionId: string | null
}

export type RadarBotCostStat = {
  botId: string
  botName: string
  hostLabel: string
  environment: string | null
  modelLabel: string | null
  billingTier: ModelBillingTier
  realRuns24h: number
  realRuns7d: number
  skippedRuns7d: number
  failedRuns7d: number
  avgDurationMs: number | null
  activeSessionsCount: number
}

export type RadarAutoCostStat = {
  automationId: string
  automationName: string
  botName: string
  hostLabel: string
  environment: string | null
  billingTier: ModelBillingTier
  hasPrecheck: boolean
  realRuns7d: number
  skippedRuns7d: number
  failedRuns7d: number
  avgDurationMs: number | null
}

export type RadarCostMetrics = {
  realRuns24h: number
  realRuns7d: number
  skippedSaves24h: number
  skippedSaves7d: number
  apiMeteredRuns24h: number
  apiMeteredRuns7d: number
  subscriptionRuns24h: number
  subscriptionRuns7d: number
  avgDurationMs7d: number | null
  retainedWorkerCount: number
  topBots: RadarBotCostStat[]
  topAutomations: RadarAutoCostStat[]
}

export type GameModeState = {
  active: boolean
  activatedAtMs: number | null
  pausedAutomations: Array<{
    automationId: string
    name: string
    environment: string | null
  }>
  lastUnloadOk: boolean | null
  lastUnloadMessage: string | null
}

export type RadarBotOption = {
  id: string
  name: string
}

export type RadarSnapshot = {
  generatedAt: number
  timezone: string
  localHostName: string
  automations: RadarAutomation[]
  runs: RadarRun[]
  archivedRunCount: number
  bots: RadarBotOption[]
  botStatuses: RadarBotStatus[]
  worktrees: RadarWorktree[]
  nodes: RadarNodeStatus[]
  liveTasks: RadarLiveTask[]
  recentFinished: RadarRecentFinished[]
  boardTodos: BoardTodoItem[]
  botItems: RadarBotItem[]
  workflowEdges: RadarWorkflowEdge[]
  backgroundJobs: RadarBackgroundJob[]
  stalledTasks: RadarStalledTask[]
  costMetrics: RadarCostMetrics
  gameMode: GameModeState
  dailyTrend7d: DailyTrendPoint[]
  scheduleSlots24h: ScheduleHourSlot[]
  gpuStatus: RadarGpuStatus | null
  remoteStatus: RemoteStatus
  remoteHostName: string | null
  remoteAutomationCount: number
  remoteRunCount: number
  settings: RadarSettings
  pollError: string | null
  partialWarnings: string[]
  metricsToday: WindowMetrics
  metricsYesterday: WindowMetrics
  metricsLast7d: WindowMetrics
}

export type OpenChatInput = {
  botId: string
  botName?: string | null
  chatSessionId?: string | null
  worktreeId?: string | null
  environment?: string | null
  fromPopout?: boolean
}

export type OpenChatResult = {
  ok: boolean
  message?: string
}

export type FocusTaskInput = {
  botId?: string | null
  botName?: string | null
  chatSessionId?: string | null
  worktreeId?: string | null
  terminalHandle?: string | null
  environment?: string | null
  fromPopout?: boolean
}

export type FocusTaskResult = {
  ok: boolean
  message?: string
}

export type ToggleAutomationInput = {
  automationId: string
  enabled: boolean
  environment?: string | null
}

export type ToggleAutomationResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type RunAutomationInput = {
  automationId: string
  environment?: string | null
}

export type RunAutomationResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type CancelRunInput = {
  automationId: string
  runId: string
  environment?: string | null
}

export type CancelRunResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type SetPollIntervalInput = {
  pollIntervalSeconds: number
}

export type SetPollIntervalResult = {
  ok: boolean
  pollIntervalSeconds?: number
  snapshot?: RadarSnapshot
  message?: string
}

export type SetNotificationsInput = {
  enabled: boolean
}

export type SetNotificationsResult = {
  ok: boolean
  notificationsEnabled?: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type UpdateSettingsInput = {
  pollIntervalSeconds?: number
  notificationsEnabled?: boolean
  includeWindowsRemote?: boolean
  maxRunsFetch?: number
  gpuHubUrl?: string
}

export type UpdateSettingsResult = {
  ok: boolean
  settings?: RadarSettings
  gpuStatus?: RadarGpuStatus | null
  snapshot?: RadarSnapshot
  message?: string
}

export type BulkAutomationsInput = {
  action: 'enable' | 'disable' | 'delete'
  items: Array<{
    automationId: string
    environment?: string | null
  }>
}

export type BulkAutomationsResult = {
  ok: boolean
  succeeded: number
  failed: number
  snapshot?: RadarSnapshot
  message?: string
}

export type EditAutomationInput = {
  automationId: string
  hostLabel?: string | null
  environment?: string | null
  schedule?: string | null
  precheckCommand?: string | null
  prompt?: string | null
  expiresAtMs?: number | null
  updateSchedule?: boolean
  updatePrecheck?: boolean
  updatePrompt?: boolean
  updateExpiry?: boolean
}

export type EditAutomationResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type BotCleanupPreviewInput = {
  botId: string
  botName?: string | null
  environment?: string | null
  olderThanDays: number
}

export type BotCleanupPreviewResult = {
  ok: boolean
  closableCount: number
  totalChats: number
  protectedCount: number
  sampleTitles: string[]
  message?: string
}

export type BotCleanupExecuteInput = {
  botId: string
  botName?: string | null
  environment?: string | null
  olderThanDays: number
}

export type BotCleanupExecuteResult = {
  ok: boolean
  closedCount: number
  snapshot?: RadarSnapshot
  message?: string
}

export type DismissRecentInput = {
  id?: string | null
  all?: boolean
}

export type DismissRecentResult = {
  ok: boolean
  snapshot?: RadarSnapshot
}

export type AddBoardTodoInput = {
  title: string
  detail?: string | null
  botId?: string | null
  botName?: string | null
  environment?: string | null
  dispatchNow?: boolean
}

export type AddBoardTodoResult = {
  ok: boolean
  todo?: BoardTodoItem
  snapshot?: RadarSnapshot
  message?: string
}

export type UpdateBoardTodoInput = {
  id: string
  action: 'dispatch' | 'done' | 'reopen' | 'delete'
}

export type UpdateBoardTodoResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type SearchSessionsInput = {
  query: string
  limit?: number
}

export type SearchSessionsResult = {
  ok: boolean
  query: string
  hits: SessionSearchHit[]
  message?: string
}

export type ReadJobLogInput = {
  dispatchId?: string | null
  terminalHandle?: string | null
  runId?: string | null
  title?: string | null
  environment?: string | null
  limit?: number
}

export type ReadJobLogResult = {
  ok: boolean
  title: string
  source: string
  status: string | null
  lines: string[]
  message?: string
}

export type ReleaseWorkerInput = {
  dispatchId?: string | null
  allRetained?: boolean
  environment?: string | null
}

export type ReleaseWorkerResult = {
  ok: boolean
  releasedCount: number
  failedCount: number
  snapshot?: RadarSnapshot
  message?: string
}

export type StopWorkerInput = {
  dispatchId: string
  environment?: string | null
}

export type StopWorkerResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type CloseTerminalInput = {
  terminalHandle: string
  environment?: string | null
}

export type CloseTerminalResult = {
  ok: boolean
  snapshot?: RadarSnapshot
  message?: string
}

export type ToggleGameModeInput = {
  enable: boolean
}

export type ToggleGameModeResult = {
  ok: boolean
  gameMode: GameModeState
  snapshot?: RadarSnapshot
  message?: string
}

export type OpenPopoutInput = {
  tab?: 'office' | 'board' | 'workflow' | 'ops' | 'items' | 'workspaces' | 'timeline' | 'automations' | 'bots'
}

export type OpenPopoutResult = {
  ok: boolean
  url?: string
  message?: string
}

export type StatusBarPayload = {
  id: string
  text: string
  icon: 'activity'
  tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
  tooltip: string
}

export class RadarRpcError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'RadarRpcError'
    this.code = code
  }
}
