import {
  DEFAULT_INCLUDE_WINDOWS_REMOTE,
  DEFAULT_MAX_RUNS_FETCH,
  DEFAULT_NOTIFICATIONS_ENABLED,
  DEFAULT_POLL_INTERVAL_SECONDS,
  DEFAULT_TIMEZONE,
  STATUS_BAR_ITEM_ID,
  VALID_MAX_RUNS,
  VALID_POLL_INTERVALS,
  type AutomationHealth,
  type BoardTodoItem,
  type BotActivityStatus,
  type BotAttentionReason,
  type BotItemStatus,
  type DailyTrendPoint,
  type GameModeState,
  type ModelBillingTier,
  type NormalizedPrecheck,
  type RadarAutoCostStat,
  type RadarAutomation,
  type RadarBackgroundJob,
  type RadarBotCostStat,
  type RadarBotItem,
  type RadarBotOption,
  type RadarBotSession,
  type RadarBotStatus,
  type RadarCostMetrics,
  type RadarGpuStatus,
  type RadarLiveTask,
  type RadarNodeStatus,
  type RadarRecentFinished,
  type RadarRun,
  type RadarSettings,
  type RadarSnapshot,
  type RadarStalledTask,
  type RadarWorkflowEdge,
  type RadarWorktree,
  type RadarWorktreeAgent,
  type RadarWorktreeTerminal,
  type RawAgentEntry,
  type RawAutomation,
  type RawAutomationRun,
  type RawAutomationSummaryItem,
  type RawBotSummary,
  type RawPrecheckResult,
  type RawTerminalEntry,
  type RawWorkerEntry,
  type RawWorkflowDispatchLink,
  type RawWorktreeEntry,
  type RemoteStatus,
  type RunCategory,
  type ScheduleHourSlot,
  type StatusBarPayload,
  type TimeWindow,
  type WindowMetrics,
  type WorkflowEdgeStatus
} from './protocol.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_OUTPUT_CHARS = 12_000
const MAX_SUMMARY_CHARS = 180
const MAX_PRECHECK_IO_CHARS = 1_200

const WEEKDAY_MAP: Record<string, string> = {
  MO: '周一',
  TU: '周二',
  WE: '周三',
  TH: '周四',
  FR: '周五',
  SA: '周六',
  SU: '周日',
  '0': '周日',
  '1': '周一',
  '2': '周二',
  '3': '周三',
  '4': '周四',
  '5': '周五',
  '6': '周六',
  '7': '周日'
}

export function toEpochMs(value: unknown, fallback: number | null = null): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value)
  }
  if (typeof value === 'string' && value.trim()) {
    const asNum = Number(value.trim())
    if (Number.isFinite(asNum) && asNum > 0) {
      return Math.trunc(asNum)
    }
    const parsed = Date.parse(value.trim())
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.trunc(parsed)
    }
  }
  return fallback
}

export function parseSettings(raw: unknown): RadarSettings {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}

  const rawPoll = typeof rec.pollIntervalSeconds === 'number' ? Math.trunc(rec.pollIntervalSeconds) : NaN
  const pollIntervalSeconds = (VALID_POLL_INTERVALS as readonly number[]).includes(rawPoll)
    ? rawPoll
    : DEFAULT_POLL_INTERVAL_SECONDS

  const notificationsEnabled = typeof rec.notificationsEnabled === 'boolean'
    ? rec.notificationsEnabled
    : DEFAULT_NOTIFICATIONS_ENABLED

  const includeWindowsRemote = typeof rec.includeWindowsRemote === 'boolean'
    ? rec.includeWindowsRemote
    : DEFAULT_INCLUDE_WINDOWS_REMOTE

  const rawMax = typeof rec.maxRunsFetch === 'number' ? Math.trunc(rec.maxRunsFetch) : NaN
  const maxRunsFetch = (VALID_MAX_RUNS as readonly number[]).includes(rawMax)
    ? rawMax
    : DEFAULT_MAX_RUNS_FETCH

  const gpuHubUrl = typeof rec.gpuHubUrl === 'string' ? rec.gpuHubUrl.trim() : ''

  return {
    pollIntervalSeconds,
    notificationsEnabled,
    includeWindowsRemote,
    maxRunsFetch,
    gpuHubUrl
  }
}

export function resolveTimeZone(tz?: string | null): string {
  const candidate = typeof tz === 'string' && tz.trim() ? tz.trim() : DEFAULT_TIMEZONE
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(0)
    return candidate
  } catch {
    return DEFAULT_TIMEZONE
  }
}

export function getDayKeyInTimeZone(timestampMs: number, timeZone: string = DEFAULT_TIMEZONE): string {
  const tz = resolveTimeZone(timeZone)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(timestampMs))

  let year = '1970'
  let month = '01'
  let day = '01'
  for (const part of parts) {
    if (part.type === 'year') year = part.value
    else if (part.type === 'month') month = part.value
    else if (part.type === 'day') day = part.value
  }
  return `${year}-${month}-${day}`
}

export function formatClockInTimeZone(timestampMs: number, timeZone: string = DEFAULT_TIMEZONE): string {
  const tz = resolveTimeZone(timeZone)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date(timestampMs))

  let hour = '00'
  let minute = '00'
  for (const part of parts) {
    if (part.type === 'hour') hour = part.value === '24' ? '00' : part.value
    else if (part.type === 'minute') minute = part.value
  }
  return `${hour}:${minute}`
}

export function formatMonthDayClock(timestampMs: number, timeZone: string = DEFAULT_TIMEZONE): string {
  const tz = resolveTimeZone(timeZone)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date(timestampMs))

  let month = '01'
  let day = '01'
  let hour = '00'
  let minute = '00'
  for (const part of parts) {
    if (part.type === 'month') month = part.value
    else if (part.type === 'day') day = part.value
    else if (part.type === 'hour') hour = part.value === '24' ? '00' : part.value
    else if (part.type === 'minute') minute = part.value
  }
  return `${month}/${day} ${hour}:${minute}`
}

function shiftDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split('-').map((n) => Number(n))
  const utc = Date.UTC(y, m - 1, d + deltaDays)
  const dt = new Date(utc)
  const yy = String(dt.getUTCFullYear()).padStart(4, '0')
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function getWindowDayKeys(
  nowMs: number,
  timeZone: string = DEFAULT_TIMEZONE
): { today: string; yesterday: string; last7d: Set<string> } {
  const today = getDayKeyInTimeZone(nowMs, timeZone)
  const yesterday = shiftDayKey(today, -1)
  const last7d = new Set<string>()
  for (let i = 0; i < 7; i++) {
    last7d.add(shiftDayKey(today, -i))
  }
  return { today, yesterday, last7d }
}

export function isTimestampInWindow(
  timestampMs: number,
  window: TimeWindow,
  nowMs: number,
  timeZone: string = DEFAULT_TIMEZONE
): boolean {
  const keys = getWindowDayKeys(nowMs, timeZone)
  const dayKey = getDayKeyInTimeZone(timestampMs, timeZone)
  if (window === 'today') {
    return dayKey === keys.today
  }
  if (window === 'yesterday') {
    return dayKey === keys.yesterday
  }
  return keys.last7d.has(dayKey)
}

const SILENT_NO_DELIVERY_PATTERNS = [
  /ended\s+with\s+no\s+message\s+to\s+deliver/i,
  /no\s+message\s+to\s+deliver/i,
  /nothing\s+to\s+deliver/i,
  /\bNO_REPLY\b/
]

export function isSilentNoDeliveryRun(rawStatus: unknown, rawError: unknown, rawOutput?: unknown): boolean {
  const status = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : ''
  const err = typeof rawError === 'string' ? rawError.trim() : ''
  const out = typeof rawOutput === 'string' ? rawOutput.trim() : ''
  if (status === 'dispatch_failed' || status === 'failed' || status === 'error') {
    if (err && SILENT_NO_DELIVERY_PATTERNS.some((re) => re.test(err))) {
      return true
    }
    if (!err && out && /^NO_REPLY$/i.test(out)) {
      return true
    }
  }
  return false
}

export function classifyRunStatus(rawStatus: unknown, rawError?: unknown, rawOutput?: unknown): RunCategory {
  if (isSilentNoDeliveryRun(rawStatus, rawError, rawOutput)) {
    return 'completed'
  }
  const status = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : ''
  if (status === 'completed' || status === 'completed_silent' || status === 'succeeded' || status === 'success' || status === 'done') {
    return 'completed'
  }
  if (status === 'skipped_precheck' || status === 'skipped') {
    return 'skipped'
  }
  if (
    status === 'running' ||
    status === 'queued' ||
    status === 'pending' ||
    status === 'dispatched' ||
    status === 'starting' ||
    status === 'in_progress'
  ) {
    return 'running'
  }
  if (
    status === 'failed' ||
    status === 'error' ||
    status === 'timed_out' ||
    status === 'timeout' ||
    status === 'canceled' ||
    status === 'cancelled' ||
    status === 'aborted'
  ) {
    return 'failed'
  }
  return 'failed'
}

function pad2(n: number): string {
  return String(Math.max(0, Math.trunc(n))).padStart(2, '0')
}

function parseNumericList(expr: string): number[] | null {
  if (!/^\d+(?:,\d+)*$/.test(expr)) {
    return null
  }
  return expr.split(',').map((s) => Number(s)).filter((n) => Number.isFinite(n))
}

function detectUniformStep(values: readonly number[]): number | null {
  if (values.length < 2) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const step = sorted[1] - sorted[0]
  if (step <= 0) {
    return null
  }
  for (let i = 2; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] !== step) {
      return null
    }
  }
  return step
}

function formatRruleString(rrule: string): string | null {
  const normalized = rrule.replace(/^RRULE:/i, '').trim()
  if (!normalized.toUpperCase().includes('FREQ=')) {
    return null
  }
  const fields: Record<string, string> = {}
  for (const part of normalized.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) {
      fields[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim().toUpperCase()
    }
  }

  const freq = fields.FREQ ?? ''
  const interval = Math.max(1, Number(fields.INTERVAL ?? '1') || 1)
  const hour = fields.BYHOUR !== undefined ? Number(fields.BYHOUR) : null
  const minute = fields.BYMINUTE !== undefined ? Number(fields.BYMINUTE) : 0
  const timeSuffix = hour !== null && Number.isFinite(hour)
    ? `${pad2(hour)}:${pad2(Number.isFinite(minute) ? minute : 0)}`
    : ''

  if (freq === 'MINUTELY') {
    return interval === 1 ? '每分钟' : `每 ${interval} 分钟`
  }
  if (freq === 'HOURLY') {
    const minHint = fields.BYMINUTE ? ` (:${pad2(Number(fields.BYMINUTE) || 0)})` : ''
    return interval === 1 ? `每小时${minHint}` : `每 ${interval} 小时${minHint}`
  }
  if (freq === 'DAILY') {
    const prefix = interval === 1 ? '每天' : `每 ${interval} 天`
    return timeSuffix ? `${prefix} ${timeSuffix}` : prefix
  }
  if (freq === 'WEEKLY') {
    const days = (fields.BYDAY ?? '')
      .split(',')
      .map((d) => WEEKDAY_MAP[d.trim()] ?? d.trim())
      .filter(Boolean)
    const dayStr = days.length > 0 ? days.join('、') : '每周'
    const prefix = interval === 1
      ? (days.length > 0 ? `每${dayStr}` : '每周')
      : `每 ${interval} 周 ${dayStr}`
    return timeSuffix ? `${prefix} ${timeSuffix}` : prefix
  }
  if (freq === 'MONTHLY') {
    const dom = fields.BYMONTHDAY ? `${fields.BYMONTHDAY} 日` : ''
    const prefix = interval === 1 ? `每月${dom ? ` ${dom}` : ''}` : `每 ${interval} 个月${dom ? ` ${dom}` : ''}`
    return timeSuffix ? `${prefix} ${timeSuffix}` : prefix
  }
  return rrule
}

function formatCronString(cron: string): string | null {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) {
    return null
  }
  const [minField, hourField, domField, monthField, dowField] = parts

  // Pure minute interval: */15 * * * *
  if (/^\*\/(\d+)$/.test(minField) && hourField === '*' && domField === '*' && monthField === '*' && dowField === '*') {
    const step = Number(minField.slice(2))
    return step === 1 ? '每分钟' : `每 ${step} 分钟`
  }

  // Pure hour interval: 0 */2 * * *
  if (/^\d+$/.test(minField) && /^\*\/(\d+)$/.test(hourField) && domField === '*' && monthField === '*' && dowField === '*') {
    const step = Number(hourField.slice(2))
    const m = Number(minField)
    return m === 0 ? `每 ${step} 小时` : `每 ${step} 小时 (:${pad2(m)})`
  }

  // Monthly specific day: 30 9 3 * *
  if (/^\d+$/.test(minField) && /^\d+$/.test(hourField) && /^\d+$/.test(domField) && monthField === '*' && dowField === '*') {
    return `每月 ${domField} 日 ${pad2(Number(hourField))}:${pad2(Number(minField))}`
  }

  // Day-of-week filter: 0 9 * * 1-5 or 0 21 * * 0
  if (/^\d+$/.test(minField) && /^\d+$/.test(hourField) && domField === '*' && monthField === '*' && dowField !== '*') {
    const timeStr = `${pad2(Number(hourField))}:${pad2(Number(minField))}`
    if (dowField === '1-5') {
      return `工作日 ${timeStr}`
    }
    if (dowField === '0,6' || dowField === '6,0') {
      return `周末 ${timeStr}`
    }
    const dowList = dowField.split(',').map((d) => WEEKDAY_MAP[d.trim()] ?? d.trim()).filter(Boolean)
    if (dowList.length > 0) {
      return `每${dowList.join('、')} ${timeStr}`
    }
  }

  // Daily patterns (dom=* month=* dow=*)
  if (domField === '*' && monthField === '*' && dowField === '*') {
    // Single fixed time: 0 9 * * *
    if (/^\d+$/.test(minField) && /^\d+$/.test(hourField)) {
      return `每天 ${pad2(Number(hourField))}:${pad2(Number(minField))}`
    }

    // Multiple hours at one minute: 0 10,21 * * * or 17 9,11,13,15,17,19,21,23 * * *
    const hoursList = parseNumericList(hourField)
    if (/^\d+$/.test(minField) && hoursList && hoursList.length >= 2) {
      const m = Number(minField)
      const sorted = [...hoursList].sort((a, b) => a - b)
      const step = detectUniformStep(sorted)
      if (sorted.length <= 3) {
        return `每天 ${sorted.map((h) => `${pad2(h)}:${pad2(m)}`).join('、')}`
      }
      if (step !== null) {
        const range = `${pad2(sorted[0])}–${pad2(sorted[sorted.length - 1])} 时`
        return m === 0 ? `${range}每 ${step} 小时` : `${range}每 ${step} 小时 (:${pad2(m)})`
      }
      return `每天 ${sorted.length} 个时段 (:${pad2(m)})`
    }

    // Multiple minutes in hour range: 5,35 9-23 * * * or 0,30 9-23 * * *
    const minsList = parseNumericList(minField)
    const hourRangeMatch = /^(\d+)-(\d+)$/.exec(hourField)
    if (minsList && minsList.length >= 2 && hourRangeMatch) {
      const hStart = Number(hourRangeMatch[1])
      const hEnd = Number(hourRangeMatch[2])
      const sortedMins = [...minsList].sort((a, b) => a - b)
      const step = detectUniformStep(sortedMins)
      if (step !== null && 60 % step === 0 && sortedMins.length === 60 / step) {
        return `${pad2(hStart)}:00–${pad2(hEnd)}:59 每 ${step} 分钟`
      }
      return `${pad2(hStart)}–${pad2(hEnd)} 时 (:${sortedMins.map(pad2).join('/:')})`
    }

    // Multiple minutes every hour: 0,30 * * * *
    if (minsList && minsList.length >= 2 && hourField === '*') {
      const sortedMins = [...minsList].sort((a, b) => a - b)
      const step = detectUniformStep(sortedMins)
      if (step !== null && 60 % step === 0 && sortedMins.length === 60 / step) {
        return `每 ${step} 分钟`
      }
    }
  }

  return cron
}

export function formatScheduleHuman(
  rrule: string | null | undefined,
  once: { by?: number | string | null } | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const tz = resolveTimeZone(timeZone)
  const onceMs = toEpochMs(once?.by, null)
  if (onceMs !== null && (!rrule || !rrule.trim())) {
    return `一次性 · ${formatMonthDayClock(onceMs, tz)}`
  }
  const raw = typeof rrule === 'string' ? rrule.trim() : ''
  if (!raw) {
    return onceMs !== null ? `一次性 · ${formatMonthDayClock(onceMs, tz)}` : '手动触发'
  }
  const fromRrule = formatRruleString(raw)
  if (fromRrule !== null) {
    return fromRrule
  }
  const fromCron = formatCronString(raw)
  if (fromCron !== null) {
    return fromCron
  }
  return raw
}

export type RelativeCountdown = {
  label: string
  state: 'disabled' | 'upcoming' | 'imminent' | 'overdue' | 'done' | 'unscheduled'
}

export function formatRelativeNextRun(
  automation: Pick<RadarAutomation, 'enabled' | 'nextRunAtMs' | 'isOnce' | 'onceAtMs' | 'lastRunCategory' | 'timezone'>,
  nowMs: number,
  fallbackTimeZone: string = DEFAULT_TIMEZONE
): RelativeCountdown {
  if (!automation.enabled) {
    return { label: '已停用', state: 'disabled' }
  }
  const tz = resolveTimeZone(automation.timezone || fallbackTimeZone)
  const targetMs = automation.nextRunAtMs ?? (automation.isOnce ? automation.onceAtMs : null)
  if (targetMs === null) {
    if (automation.isOnce && automation.lastRunCategory === 'completed') {
      return { label: '已完成', state: 'done' }
    }
    return { label: '待排期', state: 'unscheduled' }
  }

  const diffMs = targetMs - nowMs
  if (diffMs <= 0) {
    if (automation.isOnce && automation.lastRunCategory === 'completed') {
      return { label: '已完成', state: 'done' }
    }
    if (diffMs > -60_000) {
      return { label: '即将执行', state: 'imminent' }
    }
    return { label: `已过排期 · ${formatClockInTimeZone(targetMs, tz)}`, state: 'overdue' }
  }

  const clock = formatClockInTimeZone(targetMs, tz)
  if (diffMs < 60_000) {
    return { label: `不到 1 分钟后 · ${clock}`, state: 'imminent' }
  }

  const totalMinutes = Math.round(diffMs / 60_000)
  if (totalMinutes < 60) {
    return {
      label: `${totalMinutes} 分钟后 · ${clock}`,
      state: totalMinutes <= 10 ? 'imminent' : 'upcoming'
    }
  }

  const totalHours = Math.floor(totalMinutes / 60)
  const remMinutes = totalMinutes % 60
  if (totalHours < 24) {
    const durationPart = remMinutes > 0 ? `${totalHours} 小时 ${remMinutes} 分钟后` : `${totalHours} 小时后`
    return { label: `${durationPart} · ${clock}`, state: 'upcoming' }
  }

  const days = Math.floor(diffMs / DAY_MS)
  return {
    label: `${days} 天后 · ${formatMonthDayClock(targetMs, tz)}`,
    state: 'upcoming'
  }
}

export function formatDurationMs(durationMs: number | null | undefined): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return '—'
  }
  if (durationMs < 1_000) {
    return `${Math.round(durationMs)}ms`
  }
  const sec = durationMs / 1_000
  if (sec < 59.95) {
    return `${sec < 10 ? sec.toFixed(1) : Math.round(sec)}s`
  }
  const totalSec = Math.round(sec)
  const mins = Math.floor(totalSec / 60)
  const remSec = totalSec % 60
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`
}

function stripMarkdownForSummary(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/\[((?:[^[\]]|\[[^[\]]*\])+)\]\(([^)\s]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)#{1,6}\s+/g, '$1')
    .replace(/(^|\n)\s*[-*+]\s+/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^·\s*/, '')
    .trim()
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) {
    return text
  }
  return `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`
}

export function normalizePrecheck(raw: RawPrecheckResult | null | undefined): NormalizedPrecheck | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const command = typeof raw.command === 'string' ? raw.command.trim() : ''
  const stdout = typeof raw.stdout === 'string' ? truncateText(raw.stdout.trim(), MAX_PRECHECK_IO_CHARS) : ''
  const stderr = typeof raw.stderr === 'string' ? truncateText(raw.stderr.trim(), MAX_PRECHECK_IO_CHARS) : ''
  const error = typeof raw.error === 'string' && raw.error.trim() ? raw.error.trim() : null
  const exitCode = typeof raw.exitCode === 'number' && Number.isFinite(raw.exitCode) ? raw.exitCode : null
  const durationMs = typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs) ? raw.durationMs : null

  return {
    command,
    exitCode,
    timedOut: raw.timedOut === true,
    durationMs,
    stdout,
    stderr,
    error
  }
}

export function extractSummaryText(
  category: RunCategory,
  outputMarkdown: string | null,
  error: string | null,
  precheck: NormalizedPrecheck | null
): string {
  if (category === 'skipped') {
    const evidence = precheck?.stdout || precheck?.stderr || error || ''
    if (evidence) {
      return truncateText(evidence.replace(/\s+/g, ' ').trim(), MAX_SUMMARY_CHARS)
    }
    const codeText = precheck?.exitCode !== null && precheck?.exitCode !== undefined
      ? `exit ${precheck.exitCode}`
      : '条件未命中'
    return `Precheck 闲时跳过（${codeText}，0 Token）`
  }

  if (outputMarkdown && outputMarkdown.trim()) {
    return truncateText(stripMarkdownForSummary(outputMarkdown), MAX_SUMMARY_CHARS)
  }

  if (category === 'failed') {
    return truncateText((error || '执行失败，未返回详细输出').replace(/\s+/g, ' ').trim(), MAX_SUMMARY_CHARS)
  }

  if (category === 'running') {
    return '任务正在执行中…'
  }

  return '已完成（无文本输出快照）'
}

export function computeWindowMetrics(
  runs: readonly RadarRun[],
  window: TimeWindow,
  nowMs: number,
  timeZone: string = DEFAULT_TIMEZONE
): WindowMetrics {
  let completedCount = 0
  let failedCount = 0
  let runningCount = 0
  let skippedCount = 0

  for (const run of runs) {
    if (!isTimestampInWindow(run.timestampMs, window, nowMs, timeZone)) {
      continue
    }
    if (run.category === 'completed') completedCount++
    else if (run.category === 'failed') failedCount++
    else if (run.category === 'running') runningCount++
    else if (run.category === 'skipped') skippedCount++
  }

  return {
    completedCount,
    failedCount,
    runningCount,
    skippedCount,
    totalCount: completedCount + failedCount + runningCount + skippedCount
  }
}

export type SkippedPrecheckGroup = {
  count: number
  runs: RadarRun[]
  totalDurationMs: number
  label: string
}

export function aggregateSkippedPrechecks(
  runs: readonly RadarRun[],
  window: TimeWindow
): SkippedPrecheckGroup {
  const skipped = runs.filter((r) => r.category === 'skipped')
  let totalDurationMs = 0
  for (const r of skipped) {
    const ms = r.precheck?.durationMs ?? r.durationMs ?? 0
    if (Number.isFinite(ms) && ms > 0) {
      totalDurationMs += ms
    }
  }
  const windowLabel = window === 'today' ? '今日' : window === 'yesterday' ? '昨日' : '近 7 天'
  return {
    count: skipped.length,
    runs: skipped,
    totalDurationMs,
    label: `${windowLabel}闲时 0-Token 跳过 ${skipped.length} 次`
  }
}

export type RawBotItemRow = {
  uid?: unknown
  number?: unknown
  owner_bot_id?: unknown
  owner_bot_name?: unknown
  chat_id?: unknown
  title?: unknown
  description?: unknown
  done_means?: unknown
  close_note?: unknown
  status?: unknown
  created_at?: unknown
  updated_at?: unknown
  last_activity_at?: unknown
  closed_at?: unknown
}

export type SourceNodePayload = {
  hostLabel: string
  environment: string | null
  bots: readonly RawBotSummary[]
  agents?: readonly RawAgentEntry[]
  terminals?: readonly RawTerminalEntry[]
  worktrees?: readonly RawWorktreeEntry[]
  workers?: readonly RawWorkerEntry[]
  workflowLinks?: readonly RawWorkflowDispatchLink[]
  botItems?: readonly RawBotItemRow[]
  automations: readonly RawAutomation[]
  summaryItems: readonly RawAutomationSummaryItem[]
  runs: readonly RawAutomationRun[]
}

export type RemoteNodeMeta = {
  name: string
  online: boolean
}

export type BuildSnapshotInput = {
  nowMs: number
  timeZone?: string
  localHostName?: string
  settings: RadarSettings
  local: SourceNodePayload
  remote?: SourceNodePayload | null
  remotes?: readonly SourceNodePayload[]
  remoteNodesMeta?: readonly RemoteNodeMeta[]
  remoteStatus: RemoteStatus
  remoteHostName: string | null
  gpuStatus?: RadarGpuStatus | null
  archivedRuns?: readonly RadarRun[]
  expiries?: Readonly<Record<string, number>>
  recentFinished?: readonly RadarRecentFinished[]
  boardTodos?: readonly BoardTodoItem[]
  gameMode?: GameModeState | null
  pollError?: string | null
  partialWarnings?: string[]
}

export const DEFAULT_GAME_MODE: GameModeState = {
  active: false,
  activatedAtMs: null,
  pausedAutomations: [],
  lastUnloadOk: null,
  lastUnloadMessage: null
}

export const DEFAULT_COST_METRICS: RadarCostMetrics = {
  realRuns24h: 0,
  realRuns7d: 0,
  skippedSaves24h: 0,
  skippedSaves7d: 0,
  apiMeteredRuns24h: 0,
  apiMeteredRuns7d: 0,
  subscriptionRuns24h: 0,
  subscriptionRuns7d: 0,
  avgDurationMs7d: null,
  retainedWorkerCount: 0,
  topBots: [],
  topAutomations: []
}

export function classifyModelBillingTier(
  modelLabel: string | null | undefined,
  agent: string | null | undefined
): ModelBillingTier {
  const combined = `${modelLabel || ''} ${agent || ''}`.toLowerCase()
  if (/(gpt|codex|openai|claude|anthropic|astra)/i.test(combined)) {
    return 'api_metered'
  }
  return 'subscription'
}

const STALL_CRITICAL_ELAPSED_MS = 2 * 60 * 60 * 1000 // 2h
const STALL_WARN_ELAPSED_MS = 45 * 60 * 1000 // 45m
const STALL_WARN_SILENT_MS = 30 * 60 * 1000 // 30m

function detectStalledTasks(
  liveTasks: readonly RadarLiveTask[],
  backgroundJobs: readonly RadarBackgroundJob[],
  nowMs: number
): RadarStalledTask[] {
  const stalled: RadarStalledTask[] = []
  const seenKeys = new Set<string>()

  const pushIfStalled = (candidate: {
    dedupKey: string
    id: string
    kind: RadarStalledTask['kind']
    title: string
    subtitle: string | null
    startedAtMs: number | null
    updatedAtMs: number | null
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
  }) => {
    if (seenKeys.has(candidate.dedupKey)) return
    const anchorStart = candidate.startedAtMs ?? candidate.updatedAtMs
    if (!anchorStart || anchorStart <= 0) return
    const elapsedMs = Math.max(0, nowMs - anchorStart)
    const silentMs =
      candidate.updatedAtMs && candidate.updatedAtMs > 0
        ? Math.max(0, nowMs - candidate.updatedAtMs)
        : null

    let severity: 'critical' | 'warning' | null = null
    let reason = ''
    if (elapsedMs >= STALL_CRITICAL_ELAPSED_MS) {
      severity = 'critical'
      const hrs = (elapsedMs / 3_600_000).toFixed(1)
      reason = `已持续运行 ${hrs} 小时未结束，疑似卡死或僵尸状态`
    } else if (
      elapsedMs >= STALL_WARN_ELAPSED_MS &&
      silentMs !== null &&
      silentMs >= STALL_WARN_SILENT_MS
    ) {
      severity = 'warning'
      const min = Math.round(silentMs / 60_000)
      reason = `已静默 ${min} 分钟无新输出，建议检查日志或止损`
    }
    if (!severity) return

    seenKeys.add(candidate.dedupKey)
    stalled.push({
      id: candidate.id,
      kind: candidate.kind,
      severity,
      title: candidate.title,
      subtitle: candidate.subtitle,
      reason,
      elapsedMs,
      silentMs,
      botId: candidate.botId,
      botName: candidate.botName,
      hostLabel: candidate.hostLabel,
      environment: candidate.environment,
      automationId: candidate.automationId,
      runId: candidate.runId,
      dispatchId: candidate.dispatchId,
      terminalHandle: candidate.terminalHandle,
      worktreeId: candidate.worktreeId,
      chatSessionId: candidate.chatSessionId
    })
  }

  for (const t of liveTasks) {
    if (t.state === 'attention') continue
    const dedupKey = t.runId
      ? `auto:${t.hostLabel}:${t.runId}`
      : t.chatSessionId
        ? `chat:${t.hostLabel}:${t.chatSessionId}`
        : t.terminalHandle
          ? `term:${t.hostLabel}:${t.terminalHandle}`
          : `live:${t.id}`
    pushIfStalled({
      dedupKey,
      id: `stalled:${t.id}`,
      kind: t.kind,
      title: t.title,
      subtitle: t.subtitle,
      startedAtMs: t.startedAtMs,
      updatedAtMs: t.updatedAtMs,
      botId: t.botId,
      botName: t.botName,
      hostLabel: t.hostLabel,
      environment: t.environment,
      automationId: t.automationId,
      runId: t.runId,
      dispatchId: null,
      terminalHandle: t.terminalHandle,
      worktreeId: t.worktreeId,
      chatSessionId: t.chatSessionId
    })
  }

  for (const j of backgroundJobs) {
    if (j.status !== 'running') continue
    if (j.origin === 'terminal') continue // long-lived dev servers / watch terminals are normal
    const dedupKey = j.runId
      ? `auto:${j.hostLabel}:${j.runId}`
      : j.dispatchId
        ? `worker:${j.hostLabel}:${j.dispatchId}`
        : j.chatSessionId
          ? `chat:${j.hostLabel}:${j.chatSessionId}`
          : `bg:${j.id}`
    pushIfStalled({
      dedupKey,
      id: `stalled:${j.id}`,
      kind: j.origin === 'supervised_worker' ? 'worker' : j.origin === 'automation' ? 'automation' : 'worktree_agent',
      title: j.title,
      subtitle: j.subtitle,
      startedAtMs: j.startedAtMs,
      updatedAtMs: j.updatedAtMs,
      botId: j.ownerBotId,
      botName: j.ownerBotName,
      hostLabel: j.hostLabel,
      environment: j.environment,
      automationId: j.automationId,
      runId: j.runId,
      dispatchId: j.dispatchId,
      terminalHandle: j.terminalHandle,
      worktreeId: j.worktreeId,
      chatSessionId: j.chatSessionId
    })
  }

  return stalled
    .sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1
      return b.elapsedMs - a.elapsedMs
    })
    .slice(0, 16)
}

function computeCostMetrics(
  botStatuses: readonly RadarBotStatus[],
  automations: readonly RadarAutomation[],
  allRuns: readonly RadarRun[],
  backgroundJobs: readonly RadarBackgroundJob[],
  nowMs: number
): RadarCostMetrics {
  const cutoff24h = nowMs - DAY_MS
  const cutoff7d = nowMs - 7 * DAY_MS

  const botMetaById = new Map<string, RadarBotStatus>()
  const botMetaByName = new Map<string, RadarBotStatus>()
  for (const b of botStatuses) {
    botMetaById.set(b.id, b)
    botMetaByName.set(b.name.toLowerCase(), b)
  }

  const resolveBotTier = (botId: string | null, botName: string): ModelBillingTier => {
    const b = (botId ? botMetaById.get(botId) : null) || botMetaByName.get(botName.toLowerCase()) || null
    return classifyModelBillingTier(b?.modelLabel, b?.agent)
  }

  let realRuns24h = 0
  let realRuns7d = 0
  let skippedSaves24h = 0
  let skippedSaves7d = 0
  let apiMeteredRuns24h = 0
  let apiMeteredRuns7d = 0
  let subscriptionRuns24h = 0
  let subscriptionRuns7d = 0
  let durSum7d = 0
  let durCount7d = 0

  const botStatsMap = new Map<
    string,
    {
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
      durSum: number
      durCount: number
      activeSessionsCount: number
    }
  >()

  for (const b of botStatuses) {
    const tier = classifyModelBillingTier(b.modelLabel, b.agent)
    botStatsMap.set(b.id, {
      botId: b.id,
      botName: b.name,
      hostLabel: b.hostLabel,
      environment: b.environment,
      modelLabel: b.modelLabel || b.agent,
      billingTier: tier,
      realRuns24h: 0,
      realRuns7d: 0,
      skippedRuns7d: 0,
      failedRuns7d: 0,
      durSum: 0,
      durCount: 0,
      activeSessionsCount: b.chatCount ?? b.sessions.length
    })
  }

  const autoStatsMap = new Map<
    string,
    {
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
      durSum: number
      durCount: number
    }
  >()

  for (const a of automations) {
    const scoped = `${a.hostLabel}:${a.id}`
    autoStatsMap.set(scoped, {
      automationId: a.id,
      automationName: a.name,
      botName: a.botName,
      hostLabel: a.hostLabel,
      environment: a.environment,
      billingTier: resolveBotTier(a.botId, a.botName),
      hasPrecheck: a.hasPrecheck,
      realRuns7d: 0,
      skippedRuns7d: 0,
      failedRuns7d: 0,
      durSum: 0,
      durCount: 0
    })
  }

  for (const r of allRuns) {
    if (r.timestampMs < cutoff7d) continue
    const in24h = r.timestampMs >= cutoff24h
    const tier = resolveBotTier(r.botId, r.botName)

    const botKey = r.botId || botMetaByName.get(r.botName.toLowerCase())?.id || `name:${r.botName}`
    let bs = botStatsMap.get(botKey)
    if (!bs) {
      bs = {
        botId: botKey,
        botName: r.botName,
        hostLabel: r.hostLabel,
        environment: r.environment,
        modelLabel: null,
        billingTier: tier,
        realRuns24h: 0,
        realRuns7d: 0,
        skippedRuns7d: 0,
        failedRuns7d: 0,
        durSum: 0,
        durCount: 0,
        activeSessionsCount: 0
      }
      botStatsMap.set(botKey, bs)
    }

    const scopedAuto = `${r.hostLabel}:${r.automationId || r.id}`
    let as = autoStatsMap.get(scopedAuto)
    if (!as && r.automationId) {
      as = {
        automationId: r.automationId,
        automationName: r.automationName,
        botName: r.botName,
        hostLabel: r.hostLabel,
        environment: r.environment,
        billingTier: tier,
        hasPrecheck: r.precheck !== null,
        realRuns7d: 0,
        skippedRuns7d: 0,
        failedRuns7d: 0,
        durSum: 0,
        durCount: 0
      }
      autoStatsMap.set(scopedAuto, as)
    }

    if (r.category === 'skipped') {
      skippedSaves7d += 1
      if (in24h) skippedSaves24h += 1
      bs.skippedRuns7d += 1
      if (as) as.skippedRuns7d += 1
      continue
    }

    if (r.category === 'completed' || r.category === 'failed' || r.category === 'running') {
      realRuns7d += 1
      if (in24h) realRuns24h += 1
      if (tier === 'api_metered') {
        apiMeteredRuns7d += 1
        if (in24h) apiMeteredRuns24h += 1
      } else {
        subscriptionRuns7d += 1
        if (in24h) subscriptionRuns24h += 1
      }
      bs.realRuns7d += 1
      if (in24h) bs.realRuns24h += 1
      if (r.category === 'failed') bs.failedRuns7d += 1
      if (as) {
        as.realRuns7d += 1
        if (r.category === 'failed') as.failedRuns7d += 1
      }
      if (typeof r.durationMs === 'number' && Number.isFinite(r.durationMs) && r.durationMs > 0) {
        durSum7d += r.durationMs
        durCount7d += 1
        bs.durSum += r.durationMs
        bs.durCount += 1
        if (as) {
          as.durSum += r.durationMs
          as.durCount += 1
        }
      }
    }
  }

  const topBots: RadarBotCostStat[] = Array.from(botStatsMap.values())
    .map((b) => ({
      botId: b.botId,
      botName: b.botName,
      hostLabel: b.hostLabel,
      environment: b.environment,
      modelLabel: b.modelLabel,
      billingTier: b.billingTier,
      realRuns24h: b.realRuns24h,
      realRuns7d: b.realRuns7d,
      skippedRuns7d: b.skippedRuns7d,
      failedRuns7d: b.failedRuns7d,
      avgDurationMs: b.durCount > 0 ? Math.round(b.durSum / b.durCount) : null,
      activeSessionsCount: b.activeSessionsCount
    }))
    .sort((a, b) => {
      // Surface metered API bots with activity prominently, then highest 7d real wakeups
      if (b.realRuns7d !== a.realRuns7d) return b.realRuns7d - a.realRuns7d
      if (a.billingTier !== b.billingTier) return a.billingTier === 'api_metered' ? -1 : 1
      return b.activeSessionsCount - a.activeSessionsCount
    })
    .slice(0, 12)

  const topAutomations: RadarAutoCostStat[] = Array.from(autoStatsMap.values())
    .filter((a) => a.realRuns7d > 0 || a.skippedRuns7d > 0)
    .map((a) => ({
      automationId: a.automationId,
      automationName: a.automationName,
      botName: a.botName,
      hostLabel: a.hostLabel,
      environment: a.environment,
      billingTier: a.billingTier,
      hasPrecheck: a.hasPrecheck,
      realRuns7d: a.realRuns7d,
      skippedRuns7d: a.skippedRuns7d,
      failedRuns7d: a.failedRuns7d,
      avgDurationMs: a.durCount > 0 ? Math.round(a.durSum / a.durCount) : null
    }))
    .sort((a, b) => {
      if (b.realRuns7d !== a.realRuns7d) return b.realRuns7d - a.realRuns7d
      return (b.avgDurationMs ?? 0) - (a.avgDurationMs ?? 0)
    })
    .slice(0, 8)

  const retainedWorkerCount = backgroundJobs.filter(
    (j) => j.origin === 'supervised_worker' && j.status === 'retained'
  ).length

  return {
    realRuns24h,
    realRuns7d,
    skippedSaves24h,
    skippedSaves7d,
    apiMeteredRuns24h,
    apiMeteredRuns7d,
    subscriptionRuns24h,
    subscriptionRuns7d,
    avgDurationMs7d: durCount7d > 0 ? Math.round(durSum7d / durCount7d) : null,
    retainedWorkerCount,
    topBots,
    topAutomations
  }
}

function extractModelLabel(specialty: string | null, fallbackAgent: string): string {
  if (specialty) {
    const patterns = [
      /(Gemini\s*(?:\d+(?:\.\d+)?)?\s*(?:Neon|Carbon|Helium|Hydrogen|Pro|Flash)(?:\s*\(?(?:XHigh|High|Medium|Low)\)?)?)/i,
      /(GPT-[\d.]+\s*(?:Astra|Codex|Pro|Mini|Turbo)?(?:\s*\(?(?:XHigh|High|Medium|Low)\)?)?)/i,
      /(Claude\s*(?:Opus|Sonnet|Haiku)?\s*[\d.]*)/i,
      /(DeepSeek[\s-]*[A-Za-z0-9.]+)/i
    ]
    for (const re of patterns) {
      const m = specialty.match(re)
      if (m && m[1]) {
        return m[1].replace(/\s+/g, ' ').trim()
      }
    }
  }
  if (fallbackAgent === 'antigravity') return 'Antigravity'
  if (fallbackAgent === 'codex') return 'Codex'
  if (fallbackAgent === 'claude') return 'Claude'
  return fallbackAgent || 'Agent'
}

function getWeekdayInTimeZone(timestampMs: number, timeZone: string = DEFAULT_TIMEZONE): number {
  const tz = resolveTimeZone(timeZone)
  const short = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(new Date(timestampMs))
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return map[short] ?? 0
}

function getHourInTimeZone(timestampMs: number, timeZone: string = DEFAULT_TIMEZONE): number {
  const tz = resolveTimeZone(timeZone)
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).formatToParts(
    new Date(timestampMs)
  )
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  return h === 24 ? 0 : Math.max(0, Math.min(23, h))
}

function getDayOfMonthInTimeZone(timestampMs: number, timeZone: string = DEFAULT_TIMEZONE): number {
  const tz = resolveTimeZone(timeZone)
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit' }).formatToParts(new Date(timestampMs))
  return Number(parts.find((p) => p.type === 'day')?.value ?? '1')
}

function expandCronFieldHours(hourField: string): number[] {
  const out = new Set<number>()
  if (hourField === '*') {
    for (let h = 0; h < 24; h++) out.add(h)
    return Array.from(out)
  }
  for (const part of hourField.split(',')) {
    const trimmed = part.trim()
    const stepAll = /^\*\/(\d+)$/.exec(trimmed)
    if (stepAll) {
      const step = Math.max(1, Number(stepAll[1]))
      for (let h = 0; h < 24; h += step) out.add(h)
      continue
    }
    const rangeStep = /^(\d+)-(\d+)(?:\/(\d+))?$/.exec(trimmed)
    if (rangeStep) {
      const start = Math.max(0, Math.min(23, Number(rangeStep[1])))
      const end = Math.max(0, Math.min(23, Number(rangeStep[2])))
      const step = Math.max(1, Number(rangeStep[3] || '1'))
      for (let h = start; h <= end; h += step) out.add(h)
      continue
    }
    if (/^\d+$/.test(trimmed)) {
      const h = Number(trimmed)
      if (h >= 0 && h <= 23) out.add(h)
    }
  }
  return Array.from(out).sort((a, b) => a - b)
}

function cronMatchesToday(domField: string, dowField: string, todayDom: number, todayDow: number): boolean {
  if (domField !== '*') {
    const allowedDoms = domField.split(',').map((s) => Number(s.trim())).filter(Number.isFinite)
    if (allowedDoms.length > 0 && !allowedDoms.includes(todayDom)) return false
  }
  if (dowField !== '*') {
    const allowedDows = new Set<number>()
    for (const part of dowField.split(',')) {
      const t = part.trim()
      const range = /^(\d)-(\d)$/.exec(t)
      if (range) {
        const s = Number(range[1])
        const e = Number(range[2])
        for (let d = s; d <= e; d++) allowedDows.add(d % 7)
      } else if (/^\d$/.test(t)) {
        allowedDows.add(Number(t) % 7)
      }
    }
    if (allowedDows.size > 0 && !allowedDows.has(todayDow)) return false
  }
  return true
}

export function computeTodayScheduleSlots(
  automations: readonly RadarAutomation[],
  nowMs: number,
  timeZone: string = DEFAULT_TIMEZONE
): ScheduleHourSlot[] {
  const tz = resolveTimeZone(timeZone)
  const todayKey = getDayKeyInTimeZone(nowMs, tz)
  const todayDow = getWeekdayInTimeZone(nowMs, tz)
  const todayDom = getDayOfMonthInTimeZone(nowMs, tz)

  const slots: ScheduleHourSlot[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: 0,
    collision: false,
    automations: []
  }))

  const rruleDowMap: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 }

  for (const auto of automations) {
    if (!auto.enabled) continue
    const autoTz = resolveTimeZone(auto.timezone || tz)
    const hours = new Set<number>()

    if (auto.isOnce) {
      const targetMs = auto.onceAtMs ?? auto.nextRunAtMs
      if (targetMs && getDayKeyInTimeZone(targetMs, tz) === todayKey) {
        hours.add(getHourInTimeZone(targetMs, tz))
      }
    } else if (auto.scheduleRaw) {
      const raw = auto.scheduleRaw.trim()
      if (raw.toUpperCase().includes('FREQ=')) {
        const normalized = raw.replace(/^RRULE:/i, '')
        const fields: Record<string, string> = {}
        for (const p of normalized.split(';')) {
          const eq = p.indexOf('=')
          if (eq > 0) fields[p.slice(0, eq).trim().toUpperCase()] = p.slice(eq + 1).trim().toUpperCase()
        }
        const freq = fields.FREQ ?? ''
        const interval = Math.max(1, Number(fields.INTERVAL ?? '1') || 1)
        let runsToday = true
        if (freq === 'WEEKLY' && fields.BYDAY) {
          const dows = fields.BYDAY.split(',').map((d) => rruleDowMap[d.trim()]).filter((n) => n !== undefined)
          runsToday = dows.length === 0 || dows.includes(todayDow)
        } else if (freq === 'MONTHLY' && fields.BYMONTHDAY) {
          const doms = fields.BYMONTHDAY.split(',').map((d) => Number(d.trim())).filter(Number.isFinite)
          runsToday = doms.length === 0 || doms.includes(todayDom)
        }
        if (runsToday) {
          if (freq === 'HOURLY') {
            for (let h = 0; h < 24; h += interval) hours.add(h)
          } else if (freq === 'MINUTELY') {
            for (let h = 0; h < 24; h++) hours.add(h)
          } else if (fields.BYHOUR !== undefined) {
            for (const h of expandCronFieldHours(fields.BYHOUR)) hours.add(h)
          } else if (auto.nextRunAtMs && getDayKeyInTimeZone(auto.nextRunAtMs, autoTz) === todayKey) {
            hours.add(getHourInTimeZone(auto.nextRunAtMs, tz))
          }
        }
      } else {
        const parts = raw.split(/\s+/)
        if (parts.length === 5) {
          const [, hourField, domField, , dowField] = parts
          if (cronMatchesToday(domField, dowField, todayDom, todayDow)) {
            for (const h of expandCronFieldHours(hourField)) hours.add(h)
          }
        } else if (auto.nextRunAtMs && getDayKeyInTimeZone(auto.nextRunAtMs, tz) === todayKey) {
          hours.add(getHourInTimeZone(auto.nextRunAtMs, tz))
        }
      }
    } else if (auto.nextRunAtMs && getDayKeyInTimeZone(auto.nextRunAtMs, tz) === todayKey) {
      hours.add(getHourInTimeZone(auto.nextRunAtMs, tz))
    }

    for (const h of hours) {
      const slot = slots[h]
      if (!slot) continue
      slot.automations.push({
        id: auto.id,
        name: auto.name,
        botName: auto.botName,
        hostLabel: auto.hostLabel
      })
      slot.count = slot.automations.length
      slot.collision = slot.count >= 3
    }
  }

  return slots
}

export function computeDailyTrend7d(
  runs: readonly RadarRun[],
  nowMs: number,
  timeZone: string = DEFAULT_TIMEZONE
): DailyTrendPoint[] {
  const tz = resolveTimeZone(timeZone)
  const today = getDayKeyInTimeZone(nowMs, tz)
  const days: DailyTrendPoint[] = []
  const byDay = new Map<string, DailyTrendPoint>()

  for (let i = 6; i >= 0; i--) {
    const key = shiftDayKey(today, -i)
    const label = i === 0 ? '今天' : key.slice(5).replace('-', '/')
    const point: DailyTrendPoint = { dayKey: key, label, completed: 0, failed: 0, skipped: 0, total: 0 }
    days.push(point)
    byDay.set(key, point)
  }

  for (const run of runs) {
    const key = getDayKeyInTimeZone(run.timestampMs, tz)
    const point = byDay.get(key)
    if (!point) continue
    if (run.category === 'completed') point.completed++
    else if (run.category === 'failed') point.failed++
    else if (run.category === 'skipped') point.skipped++
    point.total = point.completed + point.failed + point.skipped
  }

  return days
}

function extractPrecheckCommand(raw: unknown): string | null {
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim()
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const cmd = (raw as { command?: unknown }).command
    if (typeof cmd === 'string' && cmd.trim()) {
      return cmd.trim()
    }
  }
  return null
}

export function mergeArchivedRuns(
  existingArchived: readonly RadarRun[],
  previousLiveRuns: readonly RadarRun[],
  currentLiveRuns: readonly RadarRun[],
  currentAutomationScopedIds: ReadonlySet<string>,
  maxArchived: number = 60
): RadarRun[] {
  const liveKeys = new Set<string>()
  for (const run of currentLiveRuns) {
    liveKeys.add(`${run.hostLabel}:${run.id}`)
  }

  const normalizeArchivedRun = (run: RadarRun): RadarRun => {
    const wasRunning = run.category === 'running'
    return {
      ...run,
      archived: true,
      category: wasRunning ? 'completed' : run.category,
      status: wasRunning ? 'archived' : run.status,
      summaryText: wasRunning ? (run.summaryText || '已结束并归档') : run.summaryText,
      outputMarkdown: run.outputMarkdown ? truncateText(run.outputMarkdown, 800) : null
    }
  }

  const archivedByKey = new Map<string, RadarRun>()
  for (const run of existingArchived) {
    const key = `${run.hostLabel}:${run.id}`
    if (!liveKeys.has(key)) {
      archivedByKey.set(key, normalizeArchivedRun(run))
    }
  }

  for (const prev of previousLiveRuns) {
    const key = `${prev.hostLabel}:${prev.id}`
    if (liveKeys.has(key) || archivedByKey.has(key)) {
      continue
    }
    // Preserve disappeared runs when their automation was deleted/finished (--once) or when they were real runs
    const scopedAuto = `${prev.hostLabel}:${prev.automationId}`
    const autoRemoved = !prev.automationId || !currentAutomationScopedIds.has(scopedAuto)
    if (autoRemoved || prev.category !== 'skipped') {
      archivedByKey.set(key, normalizeArchivedRun(prev))
    }
  }

  return Array.from(archivedByKey.values())
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, maxArchived)
}

function cleanAutomationName(rawName: string | null | undefined, fallbackTitle: string | null | undefined): string {
  if (typeof rawName === 'string' && rawName.trim()) {
    return rawName.trim()
  }
  if (typeof fallbackTitle === 'string' && fallbackTitle.trim()) {
    return fallbackTitle.trim().replace(/\s+run\s+\d+$/i, '').trim()
  }
  return '未命名定时任务'
}

export function buildRadarSnapshot(input: BuildSnapshotInput): RadarSnapshot {
  const timeZone = resolveTimeZone(input.timeZone)
  const remotePayloads: SourceNodePayload[] = []
  if (Array.isArray(input.remotes) && input.remotes.length > 0) {
    remotePayloads.push(...input.remotes)
  } else if (input.remote) {
    remotePayloads.push(input.remote)
  }
  const nodes: SourceNodePayload[] = [input.local, ...remotePayloads]

  const botNameById = new Map<string, string>()
  const botOptionMap = new Map<string, RadarBotOption>()
  const automationByScopedId = new Map<string, RadarAutomation>()
  const summaryByScopedId = new Map<string, RawAutomationSummaryItem['usageSummary']>()
  const allRuns: RadarRun[] = []
  const seenRunKeys = new Set<string>()
  const runCountByScopedAutoId = new Map<string, number>()

  for (const node of nodes) {
    for (const bot of node.bots) {
      const id = typeof bot.id === 'string' ? bot.id.trim() : ''
      const name = typeof bot.name === 'string' ? bot.name.trim() : ''
      if (id && name) {
        botNameById.set(id, name)
        botOptionMap.set(id, { id, name })
      }
    }

    for (const item of node.summaryItems) {
      const autoId = typeof item.automationId === 'string' ? item.automationId.trim() : ''
      if (autoId && item.usageSummary) {
        summaryByScopedId.set(`${node.hostLabel}:${autoId}`, item.usageSummary)
      }
    }
  }

  for (const node of nodes) {
    for (const rawAuto of node.automations) {
      const id = typeof rawAuto.id === 'string' ? rawAuto.id.trim() : ''
      if (!id) {
        continue
      }
      const scopedId = `${node.hostLabel}:${id}`
      const botId = typeof rawAuto.bot?.botId === 'string' && rawAuto.bot.botId.trim()
        ? rawAuto.bot.botId.trim()
        : null
      const botName = (botId && botNameById.get(botId)) || (node.environment ? `${node.hostLabel} 节点` : '未绑定 Bot')
      if (botId && !botOptionMap.has(botId)) {
        botOptionMap.set(botId, { id: botId, name: botName })
      }

      const tz = resolveTimeZone(rawAuto.timezone || timeZone)
      const onceAtMs = toEpochMs(rawAuto.once?.by, null)
      const nextRunAtMs = toEpochMs(rawAuto.nextRunAt, null)
      const summary = summaryByScopedId.get(scopedId)
      const lastRunStatus = typeof summary?.lastRunStatus === 'string' && summary.lastRunStatus.trim()
        ? summary.lastRunStatus.trim()
        : null
      const lastRunAtMs = toEpochMs(summary?.lastRunAt, toEpochMs(summary?.lastRunListedAt, null))

      const precheckCommand = extractPrecheckCommand(rawAuto.precheck)
      const promptText = typeof rawAuto.prompt === 'string' && rawAuto.prompt.trim()
        ? rawAuto.prompt.trim()
        : null
      const expiryRaw = input.expiries?.[scopedId] ?? input.expiries?.[id] ?? null
      const expiresAtMs = typeof expiryRaw === 'number' && Number.isFinite(expiryRaw) && expiryRaw > 0
        ? Math.trunc(expiryRaw)
        : null

      automationByScopedId.set(scopedId, {
        id,
        name: cleanAutomationName(rawAuto.name, null),
        enabled: rawAuto.enabled !== false,
        botId,
        botName,
        hostLabel: node.hostLabel,
        environment: node.environment,
        prompt: promptText,
        precheckCommand,
        scheduleRaw: typeof rawAuto.rrule === 'string' && rawAuto.rrule.trim() ? rawAuto.rrule.trim() : null,
        scheduleHuman: formatScheduleHuman(rawAuto.rrule, rawAuto.once, tz),
        timezone: tz,
        isOnce: onceAtMs !== null && (!rawAuto.rrule || !rawAuto.rrule.trim()),
        onceAtMs,
        nextRunAtMs,
        expiresAtMs,
        hasPrecheck: precheckCommand !== null || (rawAuto.precheck !== null && rawAuto.precheck !== undefined),
        lastRunStatus,
        lastRunCategory: lastRunStatus ? classifyRunStatus(lastRunStatus) : null,
        lastRunAtMs,
        runCountInHistory: 0,
        health: {
          level: 'ok',
          label: null,
          detail: null,
          runs7d: 0,
          realRuns7d: 0,
          skippedRuns7d: 0,
          failedRuns7d: 0,
          consecutiveFailures: 0
        }
      })
    }
  }

  for (const node of nodes) {
    for (const rawRun of node.runs) {
      const id = typeof rawRun.id === 'string' ? rawRun.id.trim() : ''
      if (!id) {
        continue
      }
      const dedupKey = `${node.hostLabel}:${id}`
      if (seenRunKeys.has(dedupKey)) {
        continue
      }
      seenRunKeys.add(dedupKey)

      const automationId = typeof rawRun.automationId === 'string' ? rawRun.automationId.trim() : ''
      const scopedAutoId = `${node.hostLabel}:${automationId}`
      const matchedAuto = automationByScopedId.get(scopedAutoId)

      const rawStatusText = typeof rawRun.status === 'string' && rawRun.status.trim()
        ? rawRun.status.trim()
        : 'unknown'
      const rawContent = typeof rawRun.outputSnapshot?.content === 'string'
        ? rawRun.outputSnapshot.content.trim()
        : ''
      const rawErrorText = typeof rawRun.error === 'string' && rawRun.error.trim() ? rawRun.error.trim() : null
      const silentCompletion = isSilentNoDeliveryRun(rawStatusText, rawErrorText, rawContent)
      const status = silentCompletion ? 'completed_silent' : rawStatusText
      const category = silentCompletion ? 'completed' : classifyRunStatus(rawStatusText, rawErrorText, rawContent)
      const precheck = normalizePrecheck(rawRun.precheckResult)

      const startedAtMs = toEpochMs(
        rawRun.startedAt,
        toEpochMs(rawRun.createdAt, toEpochMs(rawRun.scheduledFor, null))
      )
      const completedAtMs = toEpochMs(
        rawRun.completedAt,
        toEpochMs(rawRun.finishedAt, toEpochMs(rawRun.outputSnapshot?.capturedAt, null))
      )
      const timestampMs = startedAtMs ?? completedAtMs ?? input.nowMs

      let durationMs: number | null = null
      if (category === 'skipped' && precheck?.durationMs !== null && precheck?.durationMs !== undefined) {
        durationMs = precheck.durationMs
      } else if (startedAtMs !== null && completedAtMs !== null && completedAtMs >= startedAtMs) {
        durationMs = completedAtMs - startedAtMs
      } else if (precheck?.durationMs !== null && precheck?.durationMs !== undefined) {
        durationMs = precheck.durationMs
      }

      const outputMarkdown = rawContent ? truncateText(rawContent, MAX_OUTPUT_CHARS) : null
      const outputTruncated = rawRun.outputSnapshot?.truncated === true || rawContent.length > MAX_OUTPUT_CHARS
      const errorText = silentCompletion ? null : rawErrorText

      const botId = matchedAuto?.botId ?? null
      const fallbackWorkspaceName = typeof rawRun.workspaceDisplayName === 'string' && rawRun.workspaceDisplayName.trim()
        ? rawRun.workspaceDisplayName.trim()
        : null
      const botName = matchedAuto?.botName || fallbackWorkspaceName || (node.environment ? `${node.hostLabel} 节点` : '未绑定 Bot')
      if (botId && !botOptionMap.has(botId)) {
        botOptionMap.set(botId, { id: botId, name: botName })
      } else if (!botId && fallbackWorkspaceName) {
        const syntheticId = `name:${fallbackWorkspaceName}`
        if (!botOptionMap.has(syntheticId)) {
          botOptionMap.set(syntheticId, { id: syntheticId, name: fallbackWorkspaceName })
        }
      }

      const runNumber = typeof rawRun.runNumber === 'number' && Number.isFinite(rawRun.runNumber)
        ? rawRun.runNumber
        : null
      const chatSessionId = typeof rawRun.chatSessionId === 'string' && rawRun.chatSessionId.trim()
        ? rawRun.chatSessionId.trim()
        : null

      allRuns.push({
        id,
        automationId,
        automationName: matchedAuto?.name ?? cleanAutomationName(null, rawRun.title),
        runNumber,
        botId,
        botName,
        hostLabel: node.hostLabel,
        environment: node.environment,
        status,
        category,
        trigger: typeof rawRun.trigger === 'string' && rawRun.trigger.trim() ? rawRun.trigger.trim() : 'scheduled',
        timestampMs,
        startedAtMs,
        completedAtMs,
        durationMs,
        summaryText: silentCompletion && !outputMarkdown
          ? '静音完成（无异常，无需打扰）'
          : extractSummaryText(category, outputMarkdown, errorText, precheck),
        outputMarkdown,
        outputTruncated,
        error: errorText,
        precheck,
        chatSessionId,
        workspaceId: typeof rawRun.workspaceId === 'string' ? rawRun.workspaceId : null
      })

      if (automationId) {
        runCountByScopedAutoId.set(scopedAutoId, (runCountByScopedAutoId.get(scopedAutoId) ?? 0) + 1)
      }
    }
  }

  // Merge locally archived runs (from deleted automations or finished --once waits) without duplicating live runs.
  // Any archived run whose last snapshot happened to be 'running' is no longer live in Orca, so normalize it out of 'running'.
  let archivedRunCount = 0
  for (const archived of input.archivedRuns ?? []) {
    const dedupKey = `${archived.hostLabel}:${archived.id}`
    if (seenRunKeys.has(dedupKey)) {
      continue
    }
    seenRunKeys.add(dedupKey)
    const wasRunning = archived.category === 'running'
    allRuns.push({
      ...archived,
      archived: true,
      category: wasRunning ? 'completed' : archived.category,
      status: wasRunning ? 'archived' : archived.status,
      summaryText: wasRunning ? (archived.summaryText || '已结束并归档') : archived.summaryText
    })
    archivedRunCount++
    if (archived.botId && !botOptionMap.has(archived.botId)) {
      botOptionMap.set(archived.botId, { id: archived.botId, name: archived.botName })
    }
  }

  // Sort runs newest first.
  allRuns.sort((a, b) => b.timestampMs - a.timestampMs || (b.runNumber ?? 0) - (a.runNumber ?? 0))

  // Hydrate automation last-run from newest normalized run so silent NO_REPLY completions override raw dispatch_failed.
  const hydratedAutoIds = new Set<string>()
  for (const run of allRuns) {
    const scopedAutoId = `${run.hostLabel}:${run.automationId}`
    if (hydratedAutoIds.has(scopedAutoId)) continue
    const auto = automationByScopedId.get(scopedAutoId)
    if (!auto) continue
    hydratedAutoIds.add(scopedAutoId)
    if (auto.lastRunAtMs === null || run.timestampMs >= auto.lastRunAtMs) {
      auto.lastRunAtMs = run.timestampMs
      auto.lastRunStatus = run.status
      auto.lastRunCategory = run.category
    }
  }

  for (const [scopedId, auto] of automationByScopedId.entries()) {
    auto.runCountInHistory = runCountByScopedAutoId.get(scopedId) ?? 0
  }

  // Sort automations: enabled first, then soonest upcoming run, then name.
  const automations = Array.from(automationByScopedId.values()).sort((a, b) => {
    if (a.enabled !== b.enabled) {
      return a.enabled ? -1 : 1
    }
    const aNext = a.nextRunAtMs ?? (a.isOnce ? a.onceAtMs : null) ?? Number.MAX_SAFE_INTEGER
    const bNext = b.nextRunAtMs ?? (b.isOnce ? b.onceAtMs : null) ?? Number.MAX_SAFE_INTEGER
    if (aNext !== bNext) {
      return aNext - bNext
    }
    return a.name.localeCompare(b.name, 'zh-CN')
  })

  const bots = Array.from(botOptionMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))

  const WORKING_AGENT_STATES = new Set(['working', 'running', 'busy', 'starting', 'streaming', 'in_progress'])
  const ATTENTION_AGENT_STATES = new Set([
    'needs_input',
    'needs_you',
    'waiting_permission',
    'permission',
    'blocked',
    'waiting',
    'error',
    'failed'
  ])

  type BotSeed = {
    id: string
    name: string
    agent: string
    avatar: string | null
    avatarColor: string | null
    paused: boolean
    hostLabel: string
    environment: string | null
    chatCount: number | null
    specialty: string | null
  }

  const botSeedById = new Map<string, BotSeed>()
  for (const node of nodes) {
    for (const rawBot of node.bots) {
      const id = typeof rawBot.id === 'string' ? rawBot.id.trim() : ''
      const name = typeof rawBot.name === 'string' ? rawBot.name.trim() : ''
      if (!id || !name) continue

      const serverEnv =
        typeof rawBot.server?.on === 'string' && rawBot.server.on.trim()
          ? rawBot.server.on.trim()
          : typeof rawBot.server?.name === 'string' && rawBot.server.name.trim()
            ? rawBot.server.name.trim()
            : null
      const normalizedEnv = node.environment ?? (serverEnv && serverEnv.toLowerCase() !== 'local' ? serverEnv : null)
      const hostLabel = normalizedEnv ?? node.hostLabel
      const chatCount =
        typeof rawBot.chats?.count === 'number' && Number.isFinite(rawBot.chats.count)
          ? rawBot.chats.count
          : null
      const existing = botSeedById.get(id)
      // Prefer the bot's own host payload when both local bot list and remote bot list report it
      if (!existing || (node.environment !== null && normalizedEnv === node.environment)) {
        const cleanAvatar = typeof rawBot.avatar === 'string' && rawBot.avatar.trim() ? rawBot.avatar.trim() : null
        const cleanAvatarColor =
          typeof rawBot.avatarColor === 'string' && /^#[0-9a-f]{6}$/i.test(rawBot.avatarColor.trim())
            ? rawBot.avatarColor.trim()
            : null
        botSeedById.set(id, {
          id,
          name,
          agent: typeof rawBot.agent === 'string' && rawBot.agent.trim() ? rawBot.agent.trim() : (existing?.agent || 'unknown'),
          avatar: cleanAvatar ?? existing?.avatar ?? null,
          avatarColor: cleanAvatarColor ?? existing?.avatarColor ?? null,
          paused: rawBot.paused === true,
          hostLabel,
          environment: normalizedEnv,
          chatCount: chatCount ?? existing?.chatCount ?? null,
          specialty:
            typeof rawBot.specialty === 'string' && rawBot.specialty.trim()
              ? truncateText(stripMarkdownForSummary(rawBot.specialty), 100)
              : existing?.specialty ?? null
        })
      }
    }
  }

  // Group live agent sessions by host + workspace (Bot display name)
  const agentsByHostAndWorkspace = new Map<string, RawAgentEntry[]>()
  const botSeedByHostAndName = new Map<string, BotSeed>()
  for (const seed of botSeedById.values()) {
    const envKey = seed.environment ?? 'local'
    botSeedByHostAndName.set(`${envKey}:${seed.name.toLowerCase()}`, seed)
  }

  for (const node of nodes) {
    const envKey = node.environment ?? 'local'
    for (const ag of node.agents ?? []) {
      const ws = typeof ag.workspace === 'string' ? ag.workspace.trim().toLowerCase() : ''
      if (!ws) continue
      const key = `${envKey}:${ws}`
      const list = agentsByHostAndWorkspace.get(key)
      if (list) list.push(ag)
      else agentsByHostAndWorkspace.set(key, [ag])
    }
  }

  const SESSION_STATE_ORDER: Record<RadarBotSession['state'], number> = {
    working: 0,
    attention: 1,
    done: 2
  }

  const botStatuses: RadarBotStatus[] = []
  for (const seed of botSeedById.values()) {
    const envKey = seed.environment ?? 'local'
    const matchedAgents = agentsByHostAndWorkspace.get(`${envKey}:${seed.name.toLowerCase()}`) ?? []
    const matchedAutos = automations.filter((a) => a.botId === seed.id)
    const matchedRuns = allRuns.filter((r) => r.botId === seed.id)
    const todayRuns = matchedRuns.filter((r) => isTimestampInWindow(r.timestampMs, 'today', input.nowMs, timeZone))

    let workingAgentCount = 0
    let hasAttentionAgent = false
    let latestWorkingSession: { id: string; ts: number; preview: string | null } | null = null
    let latestAnySession: { id: string; ts: number; preview: string | null } | null = null
    let botWorktreeId: string | null = null
    const sessionById = new Map<string, RadarBotSession>()

    for (const ag of matchedAgents) {
      if (!botWorktreeId && typeof ag.worktreeId === 'string' && ag.worktreeId.trim()) {
        botWorktreeId = ag.worktreeId.trim()
      }
      const st = String(ag.state || ag.mainAgentState || '').trim().toLowerCase()
      const ts = toEpochMs(ag.updatedAt, 0) ?? 0
      const sid = typeof ag.orcaSessionId === 'string' && ag.orcaSessionId.trim() ? ag.orcaSessionId.trim() : null
      const msg =
        typeof ag.lastAssistantMessage === 'string' && ag.lastAssistantMessage.trim()
          ? truncateText(stripMarkdownForSummary(ag.lastAssistantMessage), 120)
          : typeof ag.title === 'string' && ag.title.trim() && ag.title.trim() !== seed.name
            ? truncateText(ag.title.trim(), 120)
            : null
      const sessionTitle =
        typeof ag.title === 'string' && ag.title.trim()
          ? truncateText(ag.title.trim(), 60)
          : seed.name
      const sessionState: RadarBotSession['state'] = WORKING_AGENT_STATES.has(st)
        ? 'working'
        : ATTENTION_AGENT_STATES.has(st)
          ? 'attention'
          : 'done'

      if (sid) {
        const existingSess = sessionById.get(sid)
        if (
          !existingSess ||
          SESSION_STATE_ORDER[sessionState] < SESSION_STATE_ORDER[existingSess.state] ||
          ts > (existingSess.updatedAtMs ?? 0)
        ) {
          sessionById.set(sid, {
            id: sid,
            title: sessionTitle,
            state: sessionState,
            updatedAtMs: ts > 0 ? ts : null,
            preview: msg
          })
        }
      }

      if (sessionState === 'working') {
        workingAgentCount++
        if (sid && (!latestWorkingSession || ts >= latestWorkingSession.ts)) {
          latestWorkingSession = { id: sid, ts, preview: msg }
        }
      } else if (sessionState === 'attention') {
        hasAttentionAgent = true
      }

      if (sid && (!latestAnySession || ts >= latestAnySession.ts)) {
        latestAnySession = { id: sid, ts, preview: msg }
      }
    }

    const sessions = Array.from(sessionById.values())
      .sort((a, b) => {
        if (SESSION_STATE_ORDER[a.state] !== SESSION_STATE_ORDER[b.state]) {
          return SESSION_STATE_ORDER[a.state] - SESSION_STATE_ORDER[b.state]
        }
        return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0)
      })
      .slice(0, 6)

    const runningAutoRuns = matchedRuns.filter((r) => !r.archived && r.category === 'running')
    const workingCount = Math.max(workingAgentCount, runningAutoRuns.length)
    const todayRealCount = todayRuns.filter((r) => r.category !== 'skipped').length
    const todayFailedCount = todayRuns.filter((r) => r.category === 'failed').length

    // Check if any enabled automation bound to this Bot is STILL failing on its LATEST real run (ignore already-recovered earlier failures)
    let hasUnrecoveredAutoFailure = false
    const checkedAutoIds = new Set<string>()
    for (const run of matchedRuns) {
      if (run.archived || run.category === 'skipped') continue
      const aKey = `${run.hostLabel}:${run.automationId || run.id}`
      if (checkedAutoIds.has(aKey)) continue
      checkedAutoIds.add(aKey)
      if (run.category === 'failed' && isTimestampInWindow(run.timestampMs, 'today', input.nowMs, timeZone)) {
        const autoObj = matchedAutos.find((a) => a.id === run.automationId && a.hostLabel === run.hostLabel)
        if (!autoObj || autoObj.enabled) {
          hasUnrecoveredAutoFailure = true
          break
        }
      }
    }

    let status: BotActivityStatus = 'idle'
    let attentionReason: BotAttentionReason = null
    if (seed.paused) {
      status = 'paused'
    } else if (workingCount > 0) {
      status = 'working'
    } else if (hasAttentionAgent) {
      status = 'attention'
      attentionReason = 'needs_you'
    } else if (hasUnrecoveredAutoFailure) {
      status = 'attention'
      attentionReason = 'auto_failed'
    }

    const latestRun = matchedRuns[0] ?? null
    const bestSession = latestWorkingSession ?? latestAnySession
    const latestActivityCandidates = [
      bestSession?.ts ?? 0,
      latestRun?.timestampMs ?? 0
    ].filter((n) => n > 0)
    const latestActivityAtMs = latestActivityCandidates.length > 0 ? Math.max(...latestActivityCandidates) : null

    const latestPreview =
      (latestWorkingSession?.preview) ||
      (runningAutoRuns[0] ? `正在执行定时：${runningAutoRuns[0].automationName}` : null) ||
      (bestSession?.preview) ||
      (latestRun ? `${latestRun.automationName}：${latestRun.summaryText}` : null) ||
      seed.specialty

    botStatuses.push({
      id: seed.id,
      name: seed.name,
      agent: seed.agent,
      avatar: seed.avatar,
      avatarColor: seed.avatarColor,
      modelLabel: extractModelLabel(seed.specialty, seed.agent),
      specialty: seed.specialty,
      paused: seed.paused,
      hostLabel: seed.hostLabel,
      environment: seed.environment,
      status,
      attentionReason,
      workingCount,
      chatCount: seed.chatCount,
      enabledAutomationCount: matchedAutos.filter((a) => a.enabled).length,
      totalAutomationCount: matchedAutos.length,
      todayRealCount,
      todayFailedCount,
      worktreeId: botWorktreeId,
      latestSessionId: bestSession?.id ?? latestRun?.chatSessionId ?? null,
      latestActivityAtMs,
      latestPreview,
      sessions
    })
  }

  // Normalize cross-machine Orca Worktrees enriched with live agents & terminals
  const worktrees: RadarWorktree[] = []
  const seenWorktreeKeys = new Set<string>()
  for (const node of nodes) {
    const envKey = node.environment ?? 'local'
    const nodeAgents = node.agents ?? []
    const nodeTerms = node.terminals ?? []

    for (const rawWt of node.worktrees ?? []) {
      if (rawWt.isArchived === true) continue
      const wtId = typeof rawWt.id === 'string' && rawWt.id.trim() ? rawWt.id.trim() : ''
      const wtPath =
        (typeof rawWt.path === 'string' && rawWt.path.trim()) ||
        (typeof rawWt.git?.path === 'string' && rawWt.git.path.trim()) ||
        ''
      const rawBranch =
        (typeof rawWt.branch === 'string' && rawWt.branch.trim()) ||
        (typeof rawWt.git?.branch === 'string' && rawWt.git.branch.trim()) ||
        null
      const branch = rawBranch ? rawBranch.replace(/^refs\/heads\//i, '').trim() || null : null
      const pathBase = wtPath ? wtPath.split(/[\\/]/).filter(Boolean).pop() || '' : ''
      const rawName = typeof rawWt.displayName === 'string' ? rawWt.displayName.trim() : ''
      const isGenericName =
        !rawName ||
        /^(main|master|head|develop|dev)$/i.test(rawName) ||
        (branch !== null && rawName.toLowerCase() === branch.toLowerCase())
      const displayName = (isGenericName && pathBase ? pathBase : rawName || pathBase) || '未命名工作区'
      if (!wtId && !wtPath) continue
      const dedupKey = `${envKey}:${wtId || wtPath}`
      if (seenWorktreeKeys.has(dedupKey)) continue
      seenWorktreeKeys.add(dedupKey)

      const matchedWtAgents: RadarWorktreeAgent[] = []
      const seenWtAgentIds = new Set<string>()
      for (const ag of nodeAgents) {
        const agWtId = typeof ag.worktreeId === 'string' ? ag.worktreeId.trim() : ''
        const agWs = typeof ag.workspace === 'string' ? ag.workspace.trim() : ''
        const matches =
          (wtId && agWtId && agWtId === wtId) ||
          (agWs && agWs.toLowerCase() === displayName.toLowerCase())
        if (!matches) continue
        const sid = typeof ag.orcaSessionId === 'string' && ag.orcaSessionId.trim()
          ? ag.orcaSessionId.trim()
          : `${displayName}:${matchedWtAgents.length}`
        if (seenWtAgentIds.has(sid)) continue
        seenWtAgentIds.add(sid)
        const st = String(ag.state || ag.mainAgentState || '').trim().toLowerCase()
        const state: RadarWorktreeAgent['state'] = WORKING_AGENT_STATES.has(st)
          ? 'working'
          : ATTENTION_AGENT_STATES.has(st)
            ? 'attention'
            : 'done'
        const rawPreview =
          typeof ag.lastAssistantMessage === 'string' && ag.lastAssistantMessage.trim()
            ? truncateText(stripMarkdownForSummary(ag.lastAssistantMessage), 140)
            : null
        matchedWtAgents.push({
          id: sid,
          title:
            typeof ag.title === 'string' && ag.title.trim()
              ? truncateText(ag.title.trim(), 64)
              : displayName,
          agent: typeof ag.agent === 'string' && ag.agent.trim() ? ag.agent.trim() : 'agent',
          state,
          updatedAtMs: toEpochMs(ag.updatedAt, null),
          preview: rawPreview
        })
      }
      matchedWtAgents.sort((a, b) => {
        if (SESSION_STATE_ORDER[a.state] !== SESSION_STATE_ORDER[b.state]) {
          return SESSION_STATE_ORDER[a.state] - SESSION_STATE_ORDER[b.state]
        }
        return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0)
      })

      const matchedWtTerms: RadarWorktreeTerminal[] = []
      const seenTermHandles = new Set<string>()
      for (const term of nodeTerms) {
        const tWtId = typeof term.worktreeId === 'string' ? term.worktreeId.trim() : ''
        const tWtName = typeof term.worktreeDisplayName === 'string' ? term.worktreeDisplayName.trim() : ''
        const matches =
          (wtId && tWtId && tWtId === wtId) ||
          (tWtName && tWtName.toLowerCase() === displayName.toLowerCase())
        if (!matches) continue
        const handle =
          (typeof term.handle === 'string' && term.handle.trim()) ||
          (typeof term.terminalHandle === 'string' && term.terminalHandle.trim()) ||
          (typeof term.id === 'string' && term.id.trim()) ||
          ''
        if (!handle || seenTermHandles.has(handle)) continue
        seenTermHandles.add(handle)
        const termState = String(term.status || '').trim().toLowerCase()
        const running = term.running === true || termState === 'running' || termState === 'active' || termState === 'busy'
        matchedWtTerms.push({
          handle,
          title: truncateText(
            (typeof term.title === 'string' && term.title.trim()) ||
            (typeof term.name === 'string' && term.name.trim()) ||
            '终端',
            60
          ),
          command: typeof term.command === 'string' && term.command.trim() ? truncateText(term.command.trim(), 100) : null,
          running
        })
      }

      const activeAgentCount = matchedWtAgents.filter((a) => a.state === 'working').length
      const attentionCount = matchedWtAgents.filter((a) => a.state === 'attention').length
      const activeTerminalCount = matchedWtTerms.filter((t) => t.running).length
      const prNum = rawWt.linkedPR?.number
      const linkedPrLabel =
        prNum !== null && prNum !== undefined && String(prNum).trim()
          ? `PR #${String(prNum).trim()}`
          : null

      worktrees.push({
        id: wtId || wtPath,
        displayName,
        path: wtPath,
        branch,
        workspaceStatus:
          typeof rawWt.workspaceStatus === 'string' && rawWt.workspaceStatus.trim()
            ? rawWt.workspaceStatus.trim()
            : 'idle',
        hostLabel: node.hostLabel,
        environment: node.environment,
        isMainWorktree: rawWt.isMainWorktree === true || rawWt.git?.isMainWorktree === true,
        isPinned: rawWt.isPinned === true,
        isUnread: rawWt.isUnread === true,
        linkedPrLabel,
        lastActivityAtMs: toEpochMs(rawWt.lastActivityAt, null),
        activeAgentCount,
        activeTerminalCount,
        attentionCount,
        agents: matchedWtAgents.slice(0, 6),
        terminals: matchedWtTerms.slice(0, 6)
      })
    }
  }

  worktrees.sort((a, b) => {
    if (a.attentionCount !== b.attentionCount) return b.attentionCount - a.attentionCount
    const aBusy = a.activeAgentCount + a.activeTerminalCount
    const bBusy = b.activeAgentCount + b.activeTerminalCount
    if (aBusy !== bBusy) return bBusy - aBusy
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
    const aTs = a.lastActivityAtMs ?? 0
    const bTs = b.lastActivityAtMs ?? 0
    if (aTs !== bTs) return bTs - aTs
    return a.displayName.localeCompare(b.displayName, 'zh-CN')
  })

  // Build unified live background tasks list across all nodes (agents, worktrees, running automations, active terminals)
  const liveTasks: RadarLiveTask[] = []
  const liveTaskByChatKey = new Map<string, RadarLiveTask>()
  const seenLiveTaskIds = new Set<string>()

  for (const node of nodes) {
    const envKey = node.environment ?? 'local'
    for (const ag of node.agents ?? []) {
      const st = String(ag.state || ag.mainAgentState || '').trim().toLowerCase()
      const isWorking = WORKING_AGENT_STATES.has(st)
      const isAttention = ATTENTION_AGENT_STATES.has(st)
      if (!isWorking && !isAttention) continue

      const taskState: RadarLiveTask['state'] = isAttention ? 'attention' : 'working'
      const ws = typeof ag.workspace === 'string' ? ag.workspace.trim() : ''
      const matchedBot = ws ? botSeedByHostAndName.get(`${envKey}:${ws.toLowerCase()}`) ?? null : null
      const sid = typeof ag.orcaSessionId === 'string' && ag.orcaSessionId.trim() ? ag.orcaSessionId.trim() : null
      const worktreeId = typeof ag.worktreeId === 'string' && ag.worktreeId.trim() ? ag.worktreeId.trim() : null
      const taskId = `${envKey}:agent:${sid || worktreeId || ws || liveTasks.length}`
      if (seenLiveTaskIds.has(taskId)) continue
      seenLiveTaskIds.add(taskId)

      const rawTitle = typeof ag.title === 'string' ? ag.title.trim() : ''
      const title = matchedBot
        ? (rawTitle && rawTitle !== matchedBot.name ? truncateText(rawTitle, 72) : matchedBot.name)
        : truncateText(ws || rawTitle || '后台工作区任务', 72)
      const rawMsg = typeof ag.lastAssistantMessage === 'string' && ag.lastAssistantMessage.trim()
        ? truncateText(stripMarkdownForSummary(ag.lastAssistantMessage), 120)
        : null
      const subtitle =
        rawMsg ||
        (rawTitle && rawTitle !== title ? truncateText(rawTitle, 120) : null) ||
        (taskState === 'attention' ? '等待确认或人工处理' : '后台执行中…')
      const updatedAtMs = toEpochMs(ag.updatedAt, null)

      const task: RadarLiveTask = {
        id: taskId,
        kind: matchedBot ? 'bot_chat' : 'worktree_agent',
        state: taskState,
        title,
        subtitle,
        agent: typeof ag.agent === 'string' && ag.agent.trim() ? ag.agent.trim() : (matchedBot?.agent ?? null),
        botId: matchedBot?.id ?? null,
        botName: matchedBot?.name ?? (ws || null),
        hostLabel: matchedBot?.hostLabel ?? node.hostLabel,
        environment: matchedBot?.environment ?? node.environment,
        chatSessionId: sid,
        worktreeId,
        terminalHandle: null,
        automationId: null,
        runId: null,
        startedAtMs: null,
        updatedAtMs
      }

      liveTasks.push(task)
      if (sid) {
        liveTaskByChatKey.set(`${envKey}:${sid}`, task)
      }
    }

    for (const term of node.terminals ?? []) {
      const termState = String(term.status || '').trim().toLowerCase()
      const isRunning = term.running === true || termState === 'running' || termState === 'active' || termState === 'busy'
      if (!isRunning) continue
      const handle =
        (typeof term.handle === 'string' && term.handle.trim()) ||
        (typeof term.terminalHandle === 'string' && term.terminalHandle.trim()) ||
        (typeof term.id === 'string' && term.id.trim()) ||
        null
      if (!handle) continue
      const taskId = `${envKey}:term:${handle}`
      if (seenLiveTaskIds.has(taskId)) continue
      seenLiveTaskIds.add(taskId)

      const title = truncateText(
        (typeof term.title === 'string' && term.title.trim()) ||
        (typeof term.name === 'string' && term.name.trim()) ||
        (typeof term.worktreeDisplayName === 'string' && term.worktreeDisplayName.trim()) ||
        '后台终端进程',
        72
      )
      const subtitle = truncateText(
        (typeof term.command === 'string' && term.command.trim()) ||
        (typeof term.worktreeDisplayName === 'string' && term.worktreeDisplayName.trim()) ||
        '终端运行中',
        120
      )

      liveTasks.push({
        id: taskId,
        kind: 'terminal',
        state: 'working',
        title,
        subtitle,
        agent: null,
        botId: null,
        botName: typeof term.worktreeDisplayName === 'string' && term.worktreeDisplayName.trim()
          ? term.worktreeDisplayName.trim()
          : null,
        hostLabel: node.hostLabel,
        environment: node.environment,
        chatSessionId: null,
        worktreeId: typeof term.worktreeId === 'string' && term.worktreeId.trim() ? term.worktreeId.trim() : null,
        terminalHandle: handle,
        automationId: null,
        runId: null,
        startedAtMs: null,
        updatedAtMs: input.nowMs
      })
    }
  }

  for (const run of allRuns) {
    if (run.archived || run.category !== 'running') continue
    const envKey = run.environment ?? 'local'
    if (run.chatSessionId) {
      const existingLive = liveTaskByChatKey.get(`${envKey}:${run.chatSessionId}`)
      if (existingLive) {
        existingLive.automationId = run.automationId
        existingLive.runId = run.id
        if (!existingLive.startedAtMs && run.startedAtMs) {
          existingLive.startedAtMs = run.startedAtMs
        }
        continue
      }
    }
    const taskId = `${envKey}:auto:${run.id}`
    if (seenLiveTaskIds.has(taskId)) continue
    seenLiveTaskIds.add(taskId)

    liveTasks.push({
      id: taskId,
      kind: 'automation',
      state: 'working',
      title: run.automationName,
      subtitle: run.summaryText || '定时任务正在执行中…',
      agent: null,
      botId: run.botId,
      botName: run.botName,
      hostLabel: run.hostLabel,
      environment: run.environment,
      chatSessionId: run.chatSessionId,
      worktreeId: run.workspaceId,
      terminalHandle: null,
      automationId: run.automationId,
      runId: run.id,
      startedAtMs: run.startedAtMs ?? run.timestampMs,
      updatedAtMs: run.timestampMs
    })
  }

  liveTasks.sort((a, b) => {
    if (a.state !== b.state) {
      return a.state === 'attention' ? -1 : 1
    }
    const aTs = a.updatedAtMs ?? a.startedAtMs ?? 0
    const bTs = b.updatedAtMs ?? b.startedAtMs ?? 0
    return bTs - aTs
  })

  const STATUS_ORDER: Record<BotActivityStatus, number> = {
    working: 0,
    attention: 1,
    idle: 2,
    paused: 3
  }
  botStatuses.sort((a, b) => {
    if (STATUS_ORDER[a.status] !== STATUS_ORDER[b.status]) {
      return STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    }
    const aIsRemote = a.environment !== null ? 1 : 0
    const bIsRemote = b.environment !== null ? 1 : 0
    if (aIsRemote !== bIsRemote) {
      return aIsRemote - bIsRemote
    }
    const aTs = a.latestActivityAtMs ?? 0
    const bTs = b.latestActivityAtMs ?? 0
    if (aTs !== bTs) {
      return bTs - aTs
    }
    return a.name.localeCompare(b.name, 'zh-CN')
  })

  // Compute 7-day usefulness & health diagnostics for every automation (#82657, #72327).
  const runsByScopedAuto = new Map<string, RadarRun[]>()
  for (const run of allRuns) {
    if (!run.automationId) continue
    const scopedKey = `${run.hostLabel}:${run.automationId}`
    const list = runsByScopedAuto.get(scopedKey)
    if (list) list.push(run)
    else runsByScopedAuto.set(scopedKey, [run])
  }

  for (const auto of automations) {
    const scopedKey = `${auto.hostLabel}:${auto.id}`
    const autoRuns = runsByScopedAuto.get(scopedKey) ?? []
    let runs7d = 0
    let realRuns7d = 0
    let skippedRuns7d = 0
    let failedRuns7d = 0

    for (const run of autoRuns) {
      if (!isTimestampInWindow(run.timestampMs, 'last7d', input.nowMs, timeZone)) continue
      runs7d++
      if (run.category === 'skipped') {
        skippedRuns7d++
      } else {
        realRuns7d++
        if (run.category === 'failed') failedRuns7d++
      }
    }

    let consecutiveFailures = 0
    for (const run of autoRuns) {
      if (run.category === 'skipped') continue
      if (run.category === 'failed') {
        consecutiveFailures++
      } else {
        break
      }
    }

    const boundBot = auto.botId ? botSeedById.get(auto.botId) ?? null : null
    const health: AutomationHealth = {
      level: 'ok',
      label: null,
      detail: null,
      runs7d,
      realRuns7d,
      skippedRuns7d,
      failedRuns7d,
      consecutiveFailures
    }

    if (auto.botId && !boundBot && botSeedById.size > 0) {
      health.level = 'bot_missing'
      health.label = '绑定 Bot 失效'
      health.detail = '未在当前双机 Bot 列表中找到归属 Bot，下次触发可能失败。'
    } else if (auto.enabled && boundBot?.paused) {
      health.level = 'bot_paused'
      health.label = '所属 Bot 已暂停'
      health.detail = `归属 Bot「${boundBot.name}」当前处于暂停状态。`
    } else if (consecutiveFailures >= 2) {
      health.level = 'failing'
      health.label = `连败 ${consecutiveFailures} 次`
      health.detail = `最近 ${consecutiveFailures} 次实际运行均失败，建议排查 Prompt、环境或暂时停用。`
    } else if (
      auto.enabled &&
      auto.expiresAtMs !== null &&
      auto.expiresAtMs > input.nowMs &&
      auto.expiresAtMs - input.nowMs <= 2 * DAY_MS
    ) {
      health.level = 'expiring_soon'
      health.label = '即将到期'
      health.detail = `将于 ${formatMonthDayClock(auto.expiresAtMs, auto.timezone)} 到期并自动停用。`
    }

    auto.health = health
  }

  // Build per-node fleet status summary (local + all discovered paired remotes, online & offline)
  const nodeStatuses: RadarNodeStatus[] = []
  const countNodeStats = (env: string | null, name: string, isLocal: boolean, online: boolean): RadarNodeStatus => {
    const nodeBots = botStatuses.filter((b) => (b.environment ?? null) === env)
    const nodeWorktrees = worktrees.filter((w) => (w.environment ?? null) === env)
    const nodeAutos = automations.filter((a) => (a.environment ?? null) === env)
    const nodeRuns = allRuns.filter((r) => !r.archived && (r.environment ?? null) === env)
    const nodeLive = liveTasks.filter((t) => (t.environment ?? null) === env)
    return {
      name,
      environment: env,
      isLocal,
      online,
      botCount: nodeBots.length,
      workingBotCount: nodeBots.filter((b) => b.status === 'working').length,
      worktreeCount: nodeWorktrees.length,
      automationCount: nodeAutos.length,
      runCount: nodeRuns.length,
      liveTaskCount: nodeLive.length
    }
  }

  nodeStatuses.push(countNodeStats(null, input.local.hostLabel || '本机', true, true))

  const seenRemoteNames = new Set<string>()
  const onlineRemoteEnvSet = new Set(remotePayloads.map((p) => p.environment || p.hostLabel))
  for (const meta of input.remoteNodesMeta ?? []) {
    const cleanName = meta.name.trim()
    if (!cleanName || seenRemoteNames.has(cleanName.toLowerCase())) continue
    seenRemoteNames.add(cleanName.toLowerCase())
    nodeStatuses.push(countNodeStats(cleanName, cleanName, false, meta.online))
  }
  for (const payload of remotePayloads) {
    const cleanName = (payload.environment || payload.hostLabel).trim()
    if (!cleanName || seenRemoteNames.has(cleanName.toLowerCase())) continue
    seenRemoteNames.add(cleanName.toLowerCase())
    nodeStatuses.push(countNodeStats(payload.environment, cleanName, false, onlineRemoteEnvSet.has(cleanName)))
  }
  if (
    seenRemoteNames.size === 0 &&
    input.remoteHostName &&
    input.remoteStatus === 'offline_fallback'
  ) {
    nodeStatuses.push(countNodeStats(input.remoteHostName, input.remoteHostName, false, false))
  }

  const remoteAutomationCount = remotePayloads.reduce((acc, p) => acc + p.automations.length, 0)
  const remoteRunCount = remotePayloads.reduce((acc, p) => acc + p.runs.length, 0)

  // Normalize Orca Bot Items (事项: #307, #294, etc. from bot-items.sqlite)
  const BOT_ITEM_STATUS_ORDER: Record<BotItemStatus, number> = {
    needs_you: 0,
    working: 1,
    waiting: 2,
    planned: 3,
    done: 4,
    canceled: 5
  }
  const VALID_ITEM_STATUSES = new Set<BotItemStatus>(['needs_you', 'working', 'waiting', 'planned', 'done', 'canceled'])
  const botItems: RadarBotItem[] = []
  const seenItemKeys = new Set<string>()
  for (const node of nodes) {
    const envKey = node.environment ?? 'local'
    for (const raw of node.botItems ?? []) {
      const uid = typeof raw?.uid === 'string' && raw.uid.trim() ? raw.uid.trim() : ''
      const num = typeof raw?.number === 'number' && Number.isFinite(raw.number) ? Math.trunc(raw.number) : 0
      const title = typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim() : ''
      if (!uid || !title) continue
      const itemKey = `${envKey}:${uid}`
      if (seenItemKeys.has(itemKey)) continue
      seenItemKeys.add(itemKey)

      const rawStatusRaw = typeof raw?.status === 'string' ? raw.status.trim().toLowerCase() : 'done'
      const rawStatus = rawStatusRaw === 'in_progress' ? 'working' : rawStatusRaw
      const status: BotItemStatus = VALID_ITEM_STATUSES.has(rawStatus as BotItemStatus)
        ? (rawStatus as BotItemStatus)
        : 'done'
      const botId = typeof raw?.owner_bot_id === 'string' && raw.owner_bot_id.trim() ? raw.owner_bot_id.trim() : ''
      const botSeed = botId ? botSeedById.get(botId) : undefined
      const fallbackOwnerName =
        typeof raw?.owner_bot_name === 'string' && raw.owner_bot_name.trim() ? raw.owner_bot_name.trim() : ''
      const botName = botSeed?.name || (botId ? botNameById.get(botId) : null) || fallbackOwnerName || '未指派 Bot'
      const chatId = typeof raw?.chat_id === 'string' && raw.chat_id.trim() ? raw.chat_id.trim() : null
      const doneMeans =
        typeof raw?.done_means === 'string' && raw.done_means.trim()
          ? truncateText(stripMarkdownForSummary(raw.done_means), 240)
          : typeof raw?.description === 'string' && raw.description.trim()
            ? truncateText(stripMarkdownForSummary(raw.description), 240)
            : null
      const closeNote =
        typeof raw?.close_note === 'string' && raw.close_note.trim()
          ? truncateText(stripMarkdownForSummary(raw.close_note), 240)
          : null
      const createdAtMs = toEpochMs(raw?.created_at, input.nowMs) ?? input.nowMs
      const updatedAtMs = toEpochMs(raw?.updated_at, createdAtMs) ?? createdAtMs
      const lastActivityAtMs = toEpochMs(raw?.last_activity_at, updatedAtMs) ?? updatedAtMs
      const closedAtMs = toEpochMs(raw?.closed_at, null)

      botItems.push({
        uid,
        number: num,
        botId,
        botName,
        hostLabel: node.hostLabel,
        environment: node.environment,
        chatId,
        title: truncateText(title, 140),
        doneMeans,
        closeNote,
        status,
        createdAtMs,
        updatedAtMs,
        lastActivityAtMs,
        closedAtMs
      })
    }
  }
  botItems.sort((a, b) => {
    const aClosed = a.status === 'done' || a.status === 'canceled' ? 1 : 0
    const bClosed = b.status === 'done' || b.status === 'canceled' ? 1 : 0
    if (aClosed !== bClosed) return aClosed - bClosed
    if (aClosed === 0 && BOT_ITEM_STATUS_ORDER[a.status] !== BOT_ITEM_STATUS_ORDER[b.status]) {
      return BOT_ITEM_STATUS_ORDER[a.status] - BOT_ITEM_STATUS_ORDER[b.status]
    }
    if (b.lastActivityAtMs !== a.lastActivityAtMs) return b.lastActivityAtMs - a.lastActivityAtMs
    return b.number - a.number
  })

  // Build Multi-Bot Collaboration Workflow Graph & Full Background Jobs Radar (including non-Bot tasks)
  const workflowEdges: RadarWorkflowEdge[] = []
  const seenEdgeIds = new Set<string>()
  const backgroundJobs: RadarBackgroundJob[] = []
  const seenBgJobIds = new Set<string>()

  const allBotNamesSorted = Array.from(botSeedById.values()).sort((a, b) => b.name.length - a.name.length)

  const matchSenderBotFromTitle = (rawTitle: string, receiverBotId: string | null): BotSeed | null => {
    const trimmed = rawTitle.trim()
    if (!trimmed) return null
    for (const candidate of allBotNamesSorted) {
      if (receiverBotId && candidate.id === receiverBotId) continue
      const prefixA = `${candidate.name}:`
      const prefixB = `${candidate.name}：`
      if (trimmed.startsWith(prefixA) || trimmed.startsWith(prefixB)) {
        return candidate
      }
    }
    return null
  }

  const cleanWorkspaceShortName = (rawWs: string | null | undefined): string => {
    if (!rawWs) return '后台工作区'
    const parts = rawWs.split('::')
    const tail = parts[parts.length - 1] || rawWs
    const segs = tail.replace(/\\/g, '/').split('/').filter(Boolean)
    return segs[segs.length - 1] || tail
  }

  const RECENT_FLOW_WINDOW_MS = 72 * 3_600_000

  for (const node of nodes) {
    const envKey = node.environment ?? 'local'
    const linkByDispatch = new Map<string, RawWorkflowDispatchLink>()
    for (const lk of node.workflowLinks ?? []) {
      if (lk?.dispatchId) linkByDispatch.set(lk.dispatchId, lk)
    }

    // 1. Bot -> Bot handoffs & Non-Bot independent worktree agents from node.agents
    for (const ag of node.agents ?? []) {
      const ws = typeof ag.workspace === 'string' ? ag.workspace.trim() : ''
      const rawTitle = typeof ag.title === 'string' ? ag.title.trim() : ''
      const st = String(ag.state || ag.mainAgentState || '').trim().toLowerCase()
      const isWorking = WORKING_AGENT_STATES.has(st)
      const isAttention = ATTENTION_AGENT_STATES.has(st)
      const isFailed = st === 'failed' || st === 'error'
      const updatedAtMs = toEpochMs(ag.updatedAt, null)
      const isRecent = updatedAtMs !== null ? input.nowMs - updatedAtMs <= RECENT_FLOW_WINDOW_MS : isWorking || isAttention
      const sid = typeof ag.orcaSessionId === 'string' && ag.orcaSessionId.trim() ? ag.orcaSessionId.trim() : null
      const worktreeId = typeof ag.worktreeId === 'string' && ag.worktreeId.trim() ? ag.worktreeId.trim() : null
      const matchedBot = ws ? botSeedByHostAndName.get(`${envKey}:${ws.toLowerCase()}`) ?? null : null
      const preview =
        typeof ag.lastAssistantMessage === 'string' && ag.lastAssistantMessage.trim()
          ? truncateText(stripMarkdownForSummary(ag.lastAssistantMessage), 110)
          : null

      if (matchedBot && rawTitle && (isWorking || isAttention || isRecent)) {
        const senderBot = matchSenderBotFromTitle(rawTitle, matchedBot.id)
        if (senderBot) {
          const cleanTaskTitle = rawTitle.slice(senderBot.name.length + 1).trim() || rawTitle
          const edgeStatus: WorkflowEdgeStatus = isWorking
            ? 'active'
            : isFailed
              ? 'failed'
              : isAttention
                ? 'waiting'
                : 'done'
          const edgeId = `${envKey}:handoff:${senderBot.id}:${matchedBot.id}:${sid || cleanTaskTitle.slice(0, 24)}`
          if (!seenEdgeIds.has(edgeId)) {
            seenEdgeIds.add(edgeId)
            workflowEdges.push({
              id: edgeId,
              kind: 'handoff',
              status: edgeStatus,
              fromType: 'bot',
              fromId: senderBot.id,
              fromLabel: senderBot.name,
              toType: 'bot',
              toId: matchedBot.id,
              toLabel: matchedBot.name,
              title: truncateText(cleanTaskTitle, 88),
              subtitle: preview,
              hostLabel: matchedBot.hostLabel,
              environment: matchedBot.environment,
              itemNumber: null,
              chatSessionId: sid,
              worktreeId,
              dispatchId: null,
              terminalHandle: null,
              updatedAtMs
            })
          }
          if (isWorking || isAttention) {
            const bgId = `${envKey}:bg-handoff:${sid || edgeId}`
            if (!seenBgJobIds.has(bgId)) {
              seenBgJobIds.add(bgId)
              backgroundJobs.push({
                id: bgId,
                origin: 'bot_subtask',
                isBotSpawned: true,
                status: isAttention ? 'attention' : 'running',
                title: truncateText(cleanTaskTitle, 84),
                subtitle: `${senderBot.name} → ${matchedBot.name}${preview ? ` · ${preview}` : ''}`,
                ownerBotId: matchedBot.id,
                ownerBotName: matchedBot.name,
                hostLabel: matchedBot.hostLabel,
                environment: matchedBot.environment,
                workspaceName: matchedBot.name,
                worktreeId,
                chatSessionId: sid,
                dispatchId: null,
                terminalHandle: null,
                automationId: null,
                runId: null,
                itemNumber: null,
                startedAtMs: null,
                updatedAtMs
              })
            }
          }
        }
      } else if (!matchedBot && (isWorking || isAttention || isRecent)) {
        // Non-Bot standalone worktree coding agent (independent background task!)
        const wsShort = cleanWorkspaceShortName(ws || worktreeId || '独立工作区')
        const jobStatus: RadarBackgroundJob['status'] = isWorking
          ? 'running'
          : isFailed
            ? 'failed'
            : isAttention
              ? 'attention'
              : 'completed'
        const bgId = `${envKey}:ind-agent:${sid || worktreeId || wsShort}`
        if (!seenBgJobIds.has(bgId)) {
          seenBgJobIds.add(bgId)
          backgroundJobs.push({
            id: bgId,
            origin: 'independent_agent',
            isBotSpawned: false,
            status: jobStatus,
            title: truncateText(rawTitle || wsShort, 84),
            subtitle: preview || `${ag.agent || 'Agent'} · 独立工作区会话`,
            ownerBotId: null,
            ownerBotName: null,
            hostLabel: node.hostLabel,
            environment: node.environment,
            workspaceName: wsShort,
            worktreeId,
            chatSessionId: sid,
            dispatchId: null,
            terminalHandle: null,
            automationId: null,
            runId: null,
            itemNumber: null,
            startedAtMs: null,
            updatedAtMs
          })
        }
        const edgeId = `${envKey}:ind-edge:${sid || worktreeId || wsShort}`
        if (!seenEdgeIds.has(edgeId)) {
          seenEdgeIds.add(edgeId)
          workflowEdges.push({
            id: edgeId,
            kind: 'independent',
            status: isWorking ? 'active' : isFailed ? 'failed' : isAttention ? 'waiting' : 'done',
            fromType: 'independent',
            fromId: 'independent:root',
            fromLabel: '独立后台（非 Bot）',
            toType: 'worktree',
            toId: `wt:${worktreeId || wsShort}`,
            toLabel: wsShort,
            title: truncateText(rawTitle || `${wsShort} 后台会话`, 84),
            subtitle: preview,
            hostLabel: node.hostLabel,
            environment: node.environment,
            itemNumber: null,
            chatSessionId: sid,
            worktreeId,
            dispatchId: null,
            terminalHandle: null,
            updatedAtMs
          })
        }
      }
    }

    // 2. Supervised background workers (orca orchestration worker-list joined with bot-work.sqlite / item_links)
    for (const w of node.workers ?? []) {
      const dispatchId = typeof w.dispatchId === 'string' && w.dispatchId.trim() ? w.dispatchId.trim() : ''
      if (!dispatchId) continue
      const rawState = String(w.workerState || w.state || w.dispatchStatus || '').trim().toLowerCase()
      const liveness = String(w.liveness || '').trim().toLowerCase()
      const termState = String(w.terminalState || '').trim().toLowerCase()
      const isRunning =
        liveness === 'running' ||
        liveness === 'alive' ||
        rawState === 'running' ||
        rawState === 'starting' ||
        rawState === 'in_progress' ||
        rawState === 'working' ||
        termState === 'active'
      const isRetained = !isRunning && (termState === 'retained' || termState === 'reclaimable')
      const isFailed = rawState === 'failed' || rawState === 'error' || rawState === 'timed_out'
      const link = linkByDispatch.get(dispatchId) ?? null
      const ownerBot = link?.botId ? botSeedById.get(link.botId) ?? null : null
      const ownerBotName = ownerBot?.name || link?.botName || null
      const wsShort = cleanWorkspaceShortName(w.workspace)
      const updatedAtMs = toEpochMs(w.updatedAt, link?.closedAtMs ?? link?.createdAtMs ?? null)
      const isRecent = updatedAtMs !== null ? input.nowMs - updatedAtMs <= RECENT_FLOW_WINDOW_MS : true
      if (!isRunning && !isRetained && !isRecent && backgroundJobs.length > 40) continue

      const jobStatus: RadarBackgroundJob['status'] = isRunning
        ? 'running'
        : isRetained
          ? 'retained'
          : isFailed
            ? 'failed'
            : 'completed'
      const title =
        link?.itemTitle
          ? truncateText(link.itemTitle, 84)
          : w.title
            ? truncateText(w.title, 84)
            : `${wsShort} · ${dispatchId}`
      const bgId = `${envKey}:worker:${dispatchId}`
      if (!seenBgJobIds.has(bgId)) {
        seenBgJobIds.add(bgId)
        backgroundJobs.push({
          id: bgId,
          origin: 'supervised_worker',
          isBotSpawned: Boolean(ownerBotName),
          status: jobStatus,
          title,
          subtitle: `${wsShort} · ${dispatchId}${isRetained ? ' · 终端保留中' : isRunning ? ' · 后台执行中' : ''}`,
          ownerBotId: ownerBot?.id ?? link?.botId ?? null,
          ownerBotName,
          hostLabel: node.hostLabel,
          environment: node.environment,
          workspaceName: wsShort,
          worktreeId: typeof w.workspace === 'string' && w.workspace.trim() ? w.workspace.trim() : null,
          chatSessionId: null,
          dispatchId,
          terminalHandle: typeof w.terminal === 'string' && w.terminal.trim() ? w.terminal.trim() : null,
          automationId: null,
          runId: typeof w.runId === 'string' && w.runId.trim() ? w.runId.trim() : null,
          itemNumber: link?.itemNumber ?? null,
          startedAtMs: link?.createdAtMs ?? null,
          updatedAtMs
        })
      }

      const edgeId = `${envKey}:worker-edge:${dispatchId}`
      if (!seenEdgeIds.has(edgeId)) {
        seenEdgeIds.add(edgeId)
        workflowEdges.push({
          id: edgeId,
          kind: ownerBotName ? 'worker' : 'independent',
          status: isRunning ? 'active' : isFailed ? 'failed' : isRetained ? 'waiting' : 'done',
          fromType: ownerBotName ? 'bot' : 'independent',
          fromId: ownerBot?.id ?? link?.botId ?? 'independent:root',
          fromLabel: ownerBotName || '独立后台（非 Bot）',
          toType: 'worker',
          toId: `worker:${wsShort}`,
          toLabel: `${wsShort}（支线 Worker）`,
          title,
          subtitle: `${dispatchId}${link?.itemNumber ? ` · #${link.itemNumber}` : ''}${isRetained ? ' · 保留终端' : ''}`,
          hostLabel: node.hostLabel,
          environment: node.environment,
          itemNumber: link?.itemNumber ?? null,
          chatSessionId: null,
          worktreeId: typeof w.workspace === 'string' && w.workspace.trim() ? w.workspace.trim() : null,
          dispatchId,
          terminalHandle: typeof w.terminal === 'string' && w.terminal.trim() ? w.terminal.trim() : null,
          updatedAtMs
        })
      }
    }

    // 3. Live Orca terminals (non-Bot background shell processes / dev servers)
    for (const term of node.terminals ?? []) {
      const handle = typeof term.handle === 'string' && term.handle.trim()
        ? term.handle.trim()
        : typeof term.terminalHandle === 'string' && term.terminalHandle.trim()
          ? term.terminalHandle.trim()
          : ''
      const termRunning =
        term.running === true ||
        String(term.status || '').toLowerCase() === 'running' ||
        String(term.status || '').toLowerCase() === 'active'
      if (!handle || !termRunning) continue
      const wsShort = cleanWorkspaceShortName(term.worktreeDisplayName || term.worktreeId || '终端')
      const bgId = `${envKey}:term:${handle}`
      if (!seenBgJobIds.has(bgId)) {
        seenBgJobIds.add(bgId)
        backgroundJobs.push({
          id: bgId,
          origin: 'terminal',
          isBotSpawned: false,
          status: 'running',
          title: truncateText(term.title || term.command || `${wsShort} 终端`, 84),
          subtitle: term.command ? truncateText(term.command, 90) : `${wsShort} · 后台运行终端`,
          ownerBotId: null,
          ownerBotName: null,
          hostLabel: node.hostLabel,
          environment: node.environment,
          workspaceName: wsShort,
          worktreeId: typeof term.worktreeId === 'string' && term.worktreeId.trim() ? term.worktreeId.trim() : null,
          chatSessionId: null,
          dispatchId: null,
          terminalHandle: handle,
          automationId: null,
          runId: null,
          itemNumber: null,
          startedAtMs: null,
          updatedAtMs: input.nowMs
        })
      }
      const edgeId = `${envKey}:term-edge:${handle}`
      if (!seenEdgeIds.has(edgeId)) {
        seenEdgeIds.add(edgeId)
        workflowEdges.push({
          id: edgeId,
          kind: 'independent',
          status: 'active',
          fromType: 'independent',
          fromId: 'independent:root',
          fromLabel: '独立后台（非 Bot）',
          toType: 'worktree',
          toId: `term:${wsShort}`,
          toLabel: `${wsShort}（终端）`,
          title: truncateText(term.title || term.command || '运行中终端', 84),
          subtitle: term.command ? truncateText(term.command, 90) : null,
          hostLabel: node.hostLabel,
          environment: node.environment,
          itemNumber: null,
          chatSessionId: null,
          worktreeId: typeof term.worktreeId === 'string' && term.worktreeId.trim() ? term.worktreeId.trim() : null,
          dispatchId: null,
          terminalHandle: handle,
          updatedAtMs: input.nowMs
        })
      }
    }
  }

  for (const r of allRuns) {
    if (r.archived || r.category !== 'running') continue
    const bgId = `auto-run:${r.hostLabel}:${r.id}`
    if (seenBgJobIds.has(bgId)) continue
    seenBgJobIds.add(bgId)
    backgroundJobs.push({
      id: bgId,
      origin: 'automation',
      isBotSpawned: Boolean(r.botId),
      status: 'running',
      title: r.automationName,
      subtitle: `${r.botName} · 定时自动执行中`,
      ownerBotId: r.botId,
      ownerBotName: r.botName,
      hostLabel: r.hostLabel,
      environment: r.environment,
      workspaceName: r.botName,
      worktreeId: r.workspaceId,
      chatSessionId: r.chatSessionId,
      dispatchId: null,
      terminalHandle: null,
      automationId: r.automationId,
      runId: r.id,
      itemNumber: null,
      startedAtMs: r.startedAtMs,
      updatedAtMs: r.timestampMs
    })
  }

  const EDGE_STATUS_RANK: Record<WorkflowEdgeStatus, number> = { active: 0, waiting: 1, failed: 2, done: 3 }
  workflowEdges.sort((a, b) => {
    if (EDGE_STATUS_RANK[a.status] !== EDGE_STATUS_RANK[b.status]) {
      return EDGE_STATUS_RANK[a.status] - EDGE_STATUS_RANK[b.status]
    }
    return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0)
  })

  const BG_STATUS_RANK: Record<RadarBackgroundJob['status'], number> = {
    running: 0,
    attention: 1,
    retained: 2,
    failed: 3,
    completed: 4
  }
  backgroundJobs.sort((a, b) => {
    if (BG_STATUS_RANK[a.status] !== BG_STATUS_RANK[b.status]) {
      return BG_STATUS_RANK[a.status] - BG_STATUS_RANK[b.status]
    }
    return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0)
  })

  const stalledTasks = detectStalledTasks(liveTasks, backgroundJobs, input.nowMs)
  const costMetrics = computeCostMetrics(botStatuses, automations, allRuns, backgroundJobs, input.nowMs)
  const gameMode: GameModeState = input.gameMode
    ? {
        active: Boolean(input.gameMode.active),
        activatedAtMs: input.gameMode.activatedAtMs ?? null,
        pausedAutomations: Array.isArray(input.gameMode.pausedAutomations)
          ? [...input.gameMode.pausedAutomations]
          : [],
        lastUnloadOk: input.gameMode.lastUnloadOk ?? null,
        lastUnloadMessage: input.gameMode.lastUnloadMessage ?? null
      }
    : { ...DEFAULT_GAME_MODE, pausedAutomations: [] }

  return {
    generatedAt: input.nowMs,
    timezone: timeZone,
    localHostName: input.localHostName || '本机',
    automations,
    runs: allRuns,
    archivedRunCount,
    bots,
    botStatuses,
    worktrees,
    nodes: nodeStatuses,
    liveTasks,
    recentFinished: [...(input.recentFinished ?? [])].slice(0, 12),
    boardTodos: [...(input.boardTodos ?? [])],
    botItems,
    workflowEdges: workflowEdges.slice(0, 60),
    backgroundJobs: backgroundJobs.slice(0, 60),
    stalledTasks,
    costMetrics,
    gameMode,
    dailyTrend7d: computeDailyTrend7d(allRuns, input.nowMs, timeZone),
    scheduleSlots24h: computeTodayScheduleSlots(automations, input.nowMs, timeZone),
    gpuStatus: input.gpuStatus ?? null,
    remoteStatus: input.remoteStatus,
    remoteHostName: input.remoteHostName,
    remoteAutomationCount,
    remoteRunCount,
    settings: input.settings,
    pollError: input.pollError ?? null,
    partialWarnings: input.partialWarnings ?? [],
    metricsToday: computeWindowMetrics(allRuns, 'today', input.nowMs, timeZone),
    metricsYesterday: computeWindowMetrics(allRuns, 'yesterday', input.nowMs, timeZone),
    metricsLast7d: computeWindowMetrics(allRuns, 'last7d', input.nowMs, timeZone)
  }
}

export function computeStatusBarState(snapshot: RadarSnapshot): StatusBarPayload {
  const { completedCount, failedCount, runningCount, skippedCount } = snapshot.metricsToday
  const workingBots = (snapshot.botStatuses ?? []).filter((b) => b.status === 'working').length
  const liveTasks = snapshot.liveTasks ?? []
  const attentionLiveCount = liveTasks.filter((t) => t.state === 'attention').length

  if (snapshot.pollError && snapshot.runs.length === 0) {
    return {
      id: STATUS_BAR_ITEM_ID,
      text: 'Radar: 离线',
      icon: 'activity',
      tone: 'warning',
      tooltip: `自动化执行看板 — 同步异常：${snapshot.pollError}`
    }
  }

  if (snapshot.gameMode?.active) {
    return {
      id: STATUS_BAR_ITEM_ID,
      text: 'Radar: 游戏礼让中',
      icon: 'activity',
      tone: 'warning',
      tooltip: `游戏模式已开启（已卸 Windows 显存，暂停 ${snapshot.gameMode.pausedAutomations.length} 项 Windows 定时任务）`
    }
  }

  const criticalStalledCount = (snapshot.stalledTasks ?? []).filter((s) => s.severity === 'critical').length
  if (failedCount > 0 || criticalStalledCount > 0) {
    const label =
      failedCount > 0 && criticalStalledCount > 0
        ? `Radar: ${failedCount} 异常 · ${criticalStalledCount} 卡死`
        : criticalStalledCount > 0
          ? `Radar: ${criticalStalledCount} 疑似卡死`
          : `Radar: ${failedCount} 异常`
    return {
      id: STATUS_BAR_ITEM_ID,
      text: label,
      icon: 'activity',
      tone: 'danger',
      tooltip: `自动化执行看板 — 今日实跑 ${completedCount} / 异常 ${failedCount} / 疑似卡死 ${criticalStalledCount} / 后台活跃 ${liveTasks.length}`
    }
  }

  if (attentionLiveCount > 0) {
    return {
      id: STATUS_BAR_ITEM_ID,
      text: `Radar: ${attentionLiveCount} 待处理`,
      icon: 'activity',
      tone: 'warning',
      tooltip: `自动化执行看板 — ${attentionLiveCount} 项后台任务等待处理 · 今日实跑 ${completedCount}`
    }
  }

  if (runningCount > 0 || workingBots > 0 || liveTasks.length > 0) {
    const busyCount = Math.max(runningCount, workingBots, liveTasks.length)
    return {
      id: STATUS_BAR_ITEM_ID,
      text: `Radar: ${busyCount} 干活中`,
      icon: 'activity',
      tone: 'accent',
      tooltip: `自动化执行看板 — ${liveTasks.length} 项后台任务运行中 · 今日实跑 ${completedCount} / 跳过 ${skippedCount}`
    }
  }

  return {
    id: STATUS_BAR_ITEM_ID,
    text: `Radar: ${completedCount} 实跑 · 0 err`,
    icon: 'activity',
    tone: 'neutral',
    tooltip: `自动化执行看板 — 今日实跑 ${completedCount} / 异常 0 / 跳过 ${skippedCount}`
  }
}

const WIRE_PAYLOAD_BUDGET_BYTES = 215 * 1024

function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length
}

export function compactSnapshotForWire(snapshot: RadarSnapshot): RadarSnapshot {
  const buildWire = (
    maxRuns: number,
    maxRunMd: number,
    maxAutoPrompt: number,
    maxClosedItems: number,
    maxItemNote: number
  ): RadarSnapshot => ({
    ...snapshot,
    automations: snapshot.automations.map((auto) => ({
      ...auto,
      prompt: auto.prompt && maxAutoPrompt > 0 ? truncateText(auto.prompt, maxAutoPrompt) : null
    })),
    worktrees: (snapshot.worktrees ?? []).slice(0, 36),
    liveTasks: (snapshot.liveTasks ?? []).slice(0, 28),
    recentFinished: (snapshot.recentFinished ?? []).slice(0, 12),
    boardTodos: (snapshot.boardTodos ?? []).slice(0, 50),
    workflowEdges: (snapshot.workflowEdges ?? []).slice(0, 40).map((e) => ({
      ...e,
      title: truncateText(e.title, 72),
      subtitle: e.subtitle ? truncateText(e.subtitle, 80) : null
    })),
    backgroundJobs: (snapshot.backgroundJobs ?? []).slice(0, 40).map((j) => ({
      ...j,
      title: truncateText(j.title, 72),
      subtitle: j.subtitle ? truncateText(j.subtitle, 80) : null
    })),
    stalledTasks: (snapshot.stalledTasks ?? []).slice(0, 12),
    costMetrics: snapshot.costMetrics ?? DEFAULT_COST_METRICS,
    gameMode: snapshot.gameMode ?? DEFAULT_GAME_MODE,
    botItems: (() => {
      const all = snapshot.botItems ?? []
      const open = all.filter((i) => i.status !== 'done' && i.status !== 'canceled').slice(0, 40)
      const closed = all.filter((i) => i.status === 'done' || i.status === 'canceled').slice(0, maxClosedItems)
      return [...open, ...closed].map((item) => ({
        ...item,
        doneMeans: item.doneMeans ? truncateText(item.doneMeans, maxItemNote) : null,
        closeNote: item.closeNote ? truncateText(item.closeNote, maxItemNote) : null
      }))
    })(),
    gpuStatus: snapshot.gpuStatus ?? null,
    runs: snapshot.runs.slice(0, maxRuns).map((run) => ({
      ...run,
      outputMarkdown: run.outputMarkdown && maxRunMd > 0 ? truncateText(run.outputMarkdown, maxRunMd) : null,
      precheck: run.precheck
        ? {
            ...run.precheck,
            stdout: truncateText(run.precheck.stdout, 220),
            stderr: truncateText(run.precheck.stderr, 220)
          }
        : null
    }))
  })

  // Stay strictly below Orca's 256 KiB orca.panels.post() payload limit across multi-host fleets
  const tiers: Array<[number, number, number, number, number]> = [
    [70, 800, 600, 50, 160],
    [50, 450, 240, 40, 120],
    [35, 220, 0, 30, 90],
    [20, 0, 0, 20, 60]
  ]
  for (const [maxRuns, maxRunMd, maxAutoPrompt, maxClosedItems, maxItemNote] of tiers) {
    const candidate = buildWire(maxRuns, maxRunMd, maxAutoPrompt, maxClosedItems, maxItemNote)
    if (utf8ByteLength(JSON.stringify(candidate)) <= WIRE_PAYLOAD_BUDGET_BYTES) {
      return candidate
    }
  }
  return buildWire(15, 0, 0, 15, 48)
}

const STORAGE_PAYLOAD_BUDGET_BYTES = 180 * 1024

export function truncateSnapshotForStorage(snapshot: RadarSnapshot): RadarSnapshot {
  const buildStored = (
    maxRuns: number,
    maxRunMd: number,
    maxEdges: number,
    maxItems: number,
    maxWorktrees: number
  ): RadarSnapshot => ({
    ...snapshot,
    automations: snapshot.automations.map((auto) => ({
      ...auto,
      prompt: null
    })),
    worktrees: (snapshot.worktrees ?? []).slice(0, maxWorktrees),
    liveTasks: (snapshot.liveTasks ?? []).slice(0, 20),
    recentFinished: (snapshot.recentFinished ?? []).slice(0, 10),
    workflowEdges: (snapshot.workflowEdges ?? []).slice(0, maxEdges).map((e) => ({
      ...e,
      title: truncateText(e.title, 72),
      subtitle: e.subtitle ? truncateText(e.subtitle, 80) : null
    })),
    backgroundJobs: (snapshot.backgroundJobs ?? []).slice(0, maxEdges).map((j) => ({
      ...j,
      title: truncateText(j.title, 72),
      subtitle: j.subtitle ? truncateText(j.subtitle, 80) : null
    })),
    stalledTasks: (snapshot.stalledTasks ?? []).slice(0, 12),
    costMetrics: snapshot.costMetrics ?? DEFAULT_COST_METRICS,
    gameMode: snapshot.gameMode ?? DEFAULT_GAME_MODE,
    botItems: (snapshot.botItems ?? []).slice(0, maxItems).map((item) => ({
      ...item,
      doneMeans: item.doneMeans ? truncateText(item.doneMeans, 100) : null,
      closeNote: item.closeNote ? truncateText(item.closeNote, 100) : null
    })),
    gpuStatus: snapshot.gpuStatus ?? null,
    runs: snapshot.runs.slice(0, maxRuns).map((run) => ({
      ...run,
      outputMarkdown: run.outputMarkdown && maxRunMd > 0 ? truncateText(run.outputMarkdown, maxRunMd) : null,
      precheck: run.precheck
        ? {
            ...run.precheck,
            stdout: truncateText(run.precheck.stdout, 200),
            stderr: truncateText(run.precheck.stderr, 200)
          }
        : null
    }))
  })

  const tiers: Array<[number, number, number, number, number]> = [
    [60, 400, 28, 40, 28],
    [40, 200, 20, 30, 20],
    [25, 0, 14, 20, 14],
    [12, 0, 8, 12, 10]
  ]
  for (const [maxRuns, maxRunMd, maxEdges, maxItems, maxWorktrees] of tiers) {
    const candidate = buildStored(maxRuns, maxRunMd, maxEdges, maxItems, maxWorktrees)
    if (utf8ByteLength(JSON.stringify(candidate)) <= STORAGE_PAYLOAD_BUDGET_BYTES) {
      return candidate
    }
  }
  return buildStored(8, 0, 6, 8, 6)
}
