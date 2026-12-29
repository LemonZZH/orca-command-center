// @ts-check

import { ICONS } from './icons.mjs'
import { renderSafeMarkdown } from './markdown.mjs'

const URL_PARAMS = new URLSearchParams(window.location.search)
const IS_STANDALONE = URL_PARAMS.get('standalone') === '1'
const IS_DEMO = URL_PARAMS.get('demo') === '1'
const POPOUT_TOKEN = URL_PARAMS.get('token') || ''
const INITIAL_TAB_PARAM = URL_PARAMS.get('tab') || ''
const INITIAL_NIGHT_PARAM = URL_PARAMS.get('night') === '1'

const THEME_STORAGE_KEY = 'orca.commandCenter.theme.v1'
const POLL_CYCLE = [15, 30, 60, 120, 300]
const MAX_RUNS_OPTIONS = [100, 200, 300, 500]

/**
 * @typedef {'office' | 'board' | 'workflow' | 'ops' | 'items' | 'timeline' | 'bots' | 'automations'} TabId
 */

/**
 * Resolve initial tab from query param (supports workspaces alias -> timeline)
 * @returns {TabId}
 */
function resolveInitialTab() {
  if (INITIAL_TAB_PARAM === 'office') return 'office'
  if (INITIAL_TAB_PARAM === 'workflow') return 'workflow'
  if (INITIAL_TAB_PARAM === 'ops') return 'ops'
  if (INITIAL_TAB_PARAM === 'items') return 'items'
  if (INITIAL_TAB_PARAM === 'workspaces' || INITIAL_TAB_PARAM === 'timeline') return 'timeline'
  if (INITIAL_TAB_PARAM === 'bots') return 'bots'
  if (INITIAL_TAB_PARAM === 'automations') return 'automations'
  return 'board'
}

/**
 * @type {{
 *   snapshot: any,
 *   loading: boolean,
 *   refreshing: boolean,
 *   tab: TabId,
 *   hostFilter: string,
 *   boardOnlyAlerts: boolean,
 *   workspaceFilter: 'all' | 'active' | 'attention' | 'pinned',
 *   workspaceSubView: 'worktrees' | 'runs',
 *   selectedWorktreeId: string | null,
 *   runWindow: 'today' | 'yesterday' | 'last7d',
 *   hideSkippedRuns: boolean,
 *   autoHealthFilter: 'all' | 'issues' | 'enabled' | 'disabled',
 *   selectedAutoKeys: Set<string>,
 *   editingAutoKey: string | null,
 *   editDraft: null | { key: string, schedule: string, expiryDate: string, precheck: string, prompt: string },
 *   expandedBotIds: Set<string>,
 *   sidebarDoneExpanded: boolean,
 *   sidebarDispatchExpanded: boolean,
 *   dispatchTitle: string,
 *   dispatchBotKey: string,
 *   dispatchBusy: boolean,
 *   modal: null | 'search' | 'settings' | 'pair' | 'run' | 'cleanup',
 *   inspectedRunId: string | null,
 *   searchQuery: string,
 *   searchLoading: boolean,
 *   searchHits: any[],
 *   searchError: string | null,
 *   cleanupBot: any | null,
 *   cleanupDays: number,
 *   cleanupLoading: boolean,
 *   cleanupPreview: any | null,
 *   cleanupExecuting: boolean,
 *   pendingDeleteConfirm: boolean,
 *   busyKeys: Set<string>,
 *   toast: null | { message: string, isError: boolean },
 *   theme: 'auto' | 'light' | 'dark',
 *   viewportWidth: number
 * }}
 */
const state = {
  snapshot: null,
  loading: true,
  refreshing: false,
  tab: resolveInitialTab(),
  hostFilter: 'all',
  boardOnlyAlerts: false,
  workflowFilter: 'all',
  selectedWorkflowNodeId: null,
  expandedWfEdgeId: null,
  bgJobFilter: 'all',
  workspaceFilter: 'all',
  workspaceSubView: 'worktrees',
  selectedWorktreeId: null,
  runWindow: 'today',
  hideSkippedRuns: true,
  autoHealthFilter: 'all',
  selectedAutoKeys: new Set(),
  editingAutoKey: null,
  editDraft: null,
  expandedBotIds: new Set(),
  sidebarDoneExpanded: false,
  sidebarLiveExpanded: false,
  boardLiveExpanded: false,
  sidebarDispatchExpanded: false,
  dismissedStalledIds: new Set(),
  gameModeBusy: false,
  releaseBusy: false,
  settingsBusy: false,
  settingsGpuDraft: null,
  jobLogModal: null,
  dispatchTitle: '',
  dispatchBotKey: '',
  dispatchBusy: false,
  modal: null,
  inspectedRunId: null,
  inspectedItemUid: null,
  itemStatusFilter: 'all',
  itemBotFilter: 'all',
  itemsClosedCollapsed: false,
  itemsClosedExpanded: false,
  searchQuery: '',
  searchLoading: false,
  searchHits: [],
  searchError: null,
  cleanupBot: null,
  cleanupDays: 3,
  cleanupLoading: false,
  cleanupPreview: null,
  cleanupExecuting: false,
  pendingDeleteConfirm: false,
  openSelectId: null,
  openSelectIndex: 0,
  openSelectAnimate: false,
  avatarAssets: { mascots: {}, uploads: {} },
  busyKeys: new Set(),
  toast: null,
  theme: loadSavedTheme(),
  officeNightMode:
    INITIAL_NIGHT_PARAM ||
    loadSavedTheme() === 'dark' ||
    (loadSavedTheme() === 'auto' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches),
  officeCamPreset: 'overview',
  hovered3dAgent: null,
  viewportWidth: window.innerWidth
}

/** @type {ReturnType<typeof setTimeout> | null} */
let toastTimer = null
/** @type {EventSource | null} */
let sseSource = null
/** @type {any | null} */
let office3dCtrl = null
/** @type {HTMLElement | null} */
let office3dHostEl = null
/** @type {boolean} */
let office3dLoading = false
/** @type {string | null} */
let office3dError = null

function loadSavedTheme() {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY)
    if (v === 'light' || v === 'dark' || v === 'auto') return v
  } catch {
    // Ignore storage restriction
  }
  return 'auto'
}

function applyTheme(mode) {
  state.theme = mode
  const root = document.documentElement
  if (mode === 'light') {
    root.setAttribute('data-theme', 'light')
  } else if (mode === 'dark') {
    root.setAttribute('data-theme', 'dark')
  } else {
    root.removeAttribute('data-theme')
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // Ignore
  }
}

function isDesktopLayout() {
  if (IS_STANDALONE) return state.viewportWidth >= 860
  return state.viewportWidth >= 980
}

/**
 * Unified RPC bridge: works in Orca Panel iframe (globalThis.orca.plugin.request)
 * AND Standalone Big-Screen window (/api/rpc?token=...).
 * @param {string} method
 * @param {any} [input]
 */
async function callRpc(method, input = {}) {
  if (IS_DEMO) {
    return handleDemoRpc(method, input)
  }
  const orcaApi = typeof globalThis.orca !== 'undefined' ? /** @type {any} */ (globalThis.orca) : null
  if (orcaApi?.plugin && typeof orcaApi.plugin.request === 'function') {
    return orcaApi.plugin.request(method, input)
  }
  if (orcaApi && typeof orcaApi.call === 'function') {
    return orcaApi.call(method, input)
  }
  if (IS_STANDALONE && POPOUT_TOKEN) {
    const res = await fetch(`/api/rpc?token=${encodeURIComponent(POPOUT_TOKEN)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-radar-token': POPOUT_TOKEN
      },
      body: JSON.stringify({ name: method, input })
    })
    const data = await res.json()
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `RPC ${method} 失败`)
    }
    return data.output
  }
  throw new Error('未检测到 Orca 插件宿主环境，请从 Orca 侧栏或独立大屏窗口打开。')
}

/**
 * @param {string} message
 * @param {boolean} [isError]
 */
function showToast(message, isError = false) {
  state.toast = { message, isError }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    state.toast = null
    render()
  }, isError ? 4200 : 2600)
  render()
}

/**
 * @param {unknown} str
 * @returns {string}
 */
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Friendly display name for host (shows Mac mini / OS hostname instead of bare 本机)
 * @param {string | null | undefined} hostLabel
 * @param {string | null | undefined} environment
 * @param {boolean} [short]
 */
function formatHostName(hostLabel, environment, short = false) {
  const localName = state.snapshot?.localHostName || '本机'
  if (!environment && (!hostLabel || hostLabel === '本机')) {
    if (short) return localName.toLowerCase().includes('mac') ? 'Mac' : localName.slice(0, 6)
    return localName
  }
  const raw = (environment || hostLabel || '远端').trim()
  if (short) {
    const low = raw.toLowerCase()
    if (low.startsWith('win')) return 'Win'
    if (low.includes('mac')) return 'Mac'
    return raw.length > 8 ? raw.slice(0, 8) : raw
  }
  return raw
}

/**
 * @param {number | null | undefined} tsMs
 */
function formatRelTime(tsMs) {
  if (!tsMs || !Number.isFinite(tsMs)) return '—'
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000))
  if (diffSec < 45) return '刚刚'
  const min = Math.floor(diffSec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  return `${day} 天前`
}

/**
 * @param {number | null | undefined} startMs
 * @param {number | null | undefined} durationMs
 */
function formatDuration(durationMs, startMs = null) {
  let ms = durationMs
  if ((ms === null || ms === undefined) && startMs) {
    ms = Math.max(0, Date.now() - startMs)
  }
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—'
  const totalSec = Math.max(0, Math.round(ms / 1000))
  if (totalSec < 60) return `${totalSec}s`
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  if (m < 60) return `${m}m ${String(s).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  const remM = m % 60
  return `${h}h ${remM}m`
}

/**
 * @param {number | null | undefined} tsMs
 */
function formatClock(tsMs) {
  if (!tsMs || !Number.isFinite(tsMs)) return '—'
  const dt = new Date(tsMs)
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/**
 * @param {number | null | undefined} tsMs
 */
function formatFutureSchedule(tsMs) {
  if (!tsMs || !Number.isFinite(tsMs)) return '未排期'
  const now = new Date()
  const dt = new Date(tsMs)
  const clock = formatClock(tsMs)
  if (dt.toDateString() === now.toDateString()) {
    return `今日 ${clock}`
  }
  const tomorrow = new Date(now.getTime() + 86400000)
  if (dt.toDateString() === tomorrow.toDateString()) {
    return `明日 ${clock}`
  }
  return `${dt.getMonth() + 1}/${dt.getDate()} ${clock}`
}

const FALLBACK_MASCOT_IDS = ['D1', 'E1', 'I1', 'O1', 'F1', 'A1', 'M1', 'K2', 'H1', 'N1', 'H2', 'B1', 'G1', 'J1', 'L2', 'P3', 'Q1', 'R3', 'T1']
const FALLBACK_AVATAR_COLORS = ['#b3dbf4', '#c9b8e8', '#f4c4cf', '#f8cfa8', '#f6e3a1', '#c5dfb5', '#b5e3d8']

function hashAvatarSeed(text) {
  let h = 0
  const s = String(text || 'bot')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function cleanBotNameForLookup(raw) {
  return String(raw || '')
    .replace(/\s*·\s*自动化.*$/u, '')
    .replace(/\s*#\d+.*$/u, '')
    .trim()
}

/**
 * Resolve the official Orca Bot avatar image + tile color for any Bot reference.
 * @param {{ botId?: string | null, botName?: string | null, name?: string | null, avatar?: string | null, avatarColor?: string | null } | string | null | undefined} ref
 */
function resolveBotAvatarInfo(ref) {
  const obj = typeof ref === 'string' ? { botName: ref } : ref && typeof ref === 'object' ? ref : {}
  const bots = state.snapshot?.botStatuses || []
  const rawId = typeof obj.botId === 'string' && obj.botId.trim() ? obj.botId.trim() : ''
  const rawName = cleanBotNameForLookup(obj.botName || obj.name || '')
  const matched =
    (rawId ? bots.find((b) => b.id === rawId) : null) ||
    (rawName ? bots.find((b) => b.name === rawName || b.name.toLowerCase() === rawName.toLowerCase()) : null) ||
    null

  const botId = matched?.id || rawId
  const botName = matched?.name || rawName || 'Bot'
  const avatarKey = obj.avatar || matched?.avatar || null
  const seed = hashAvatarSeed(botId || botName)
  const bg = obj.avatarColor || matched?.avatarColor || FALLBACK_AVATAR_COLORS[seed % FALLBACK_AVATAR_COLORS.length]
  const mascots = state.avatarAssets?.mascots || {}
  const uploads = state.avatarAssets?.uploads || {}

  let src = null
  let isMascot = false
  let emoji = null
  if (typeof avatarKey === 'string' && avatarKey.startsWith('mascot:')) {
    const id = avatarKey.slice('mascot:'.length)
    src = mascots[id] || null
    if (src) isMascot = true
  } else if (typeof avatarKey === 'string' && avatarKey.startsWith('upload:')) {
    src = uploads[`${botId || botName}|${avatarKey}`] || uploads[`${botName}|${avatarKey}`] || null
  } else if (typeof avatarKey === 'string' && avatarKey.trim()) {
    emoji = avatarKey.trim()
  }

  if (!src && !emoji) {
    const fallbackMascotId = FALLBACK_MASCOT_IDS[seed % FALLBACK_MASCOT_IDS.length]
    src = mascots[fallbackMascotId] || null
    if (src) isMascot = true
  }

  const initial = botName.replace(/^Windows\s+/i, '').slice(0, 1).toUpperCase() || 'B'
  return { src, isMascot, bg, emoji, initial, botName }
}

let avatarSyncInFlight = false
function ensureMissingAvatarsLoaded(snap) {
  if (avatarSyncInFlight || IS_DEMO || !snap?.botStatuses) return
  const mascots = state.avatarAssets?.mascots || {}
  const uploads = state.avatarAssets?.uploads || {}
  let missing = Object.keys(mascots).length === 0
  if (!missing) {
    for (const b of snap.botStatuses) {
      if (typeof b.avatar === 'string' && b.avatar.startsWith('upload:')) {
        if (!uploads[`${b.id || b.name}|${b.avatar}`]) {
          missing = true
          break
        }
      } else if (typeof b.avatar === 'string' && b.avatar.startsWith('mascot:')) {
        if (!mascots[b.avatar.slice('mascot:'.length)]) {
          missing = true
          break
        }
      }
    }
  }
  if (!missing) return
  avatarSyncInFlight = true
  void callRpc('radar.getAvatars', {})
    .then((res) => {
      if (res && typeof res === 'object') {
        state.avatarAssets = {
          mascots: { ...(state.avatarAssets?.mascots || {}), ...(res.mascots || {}) },
          uploads: { ...(state.avatarAssets?.uploads || {}), ...(res.uploads || {}) }
        }
        render()
      }
    })
    .catch(() => {})
    .finally(() => {
      setTimeout(() => {
        avatarSyncInFlight = false
      }, 4_000)
    })
}

/**
 * Render a crisp rounded-square Orca Bot avatar tile.
 * @param {any} ref
 * @param {'xs' | 'sm' | 'md' | 'lg'} [size]
 */
function renderBotAvatar(ref, size = 'sm') {
  const info = resolveBotAvatarInfo(ref)
  const inner = info.src
    ? `<img class="cc-bot-avatar-img ${info.isMascot ? 'is-mascot' : ''}" src="${esc(info.src)}" alt="" decoding="sync" />`
    : info.emoji
      ? `<span class="cc-bot-avatar-mono">${esc(info.emoji)}</span>`
      : `<span class="cc-bot-avatar-mono">${esc(info.initial)}</span>`
  return `<span class="cc-bot-avatar is-${size}" style="--avatar-bg:${esc(info.bg)};" aria-hidden="true"><span class="cc-bot-avatar-clip">${inner}</span></span>`
}

/**
 * Render a 3D soft-clay icon tile for non-Bot independent background tasks (matching Orca Bot avatar aesthetic).
 * @param {string | null | undefined} origin
 * @param {boolean} [isActive]
 * @param {'sm' | 'md'} [size]
 */
function renderTaskIconTile(origin, isActive = false, size = 'sm') {
  const isWorker = origin === 'supervised_worker' || origin === 'worker'
  const isAuto = origin === 'automation'
  const src = isWorker
    ? './assets3d/icons/task-worker.webp'
    : isAuto
      ? './assets3d/icons/task-clock.webp'
      : './assets3d/icons/task-terminal.webp'
  const toneCls = isWorker ? 'is-worker' : isAuto ? 'is-clock' : 'is-terminal'
  return `<span class="cc-task-icon-tile is-${size} ${toneCls} ${isActive ? 'is-active' : ''}" aria-hidden="true"><img class="cc-task-icon-img" src="${src}" alt="" decoding="sync" /></span>`
}

/**
 * Custom accessible popover dropdown (replaces ugly native OS <select> popups on Windows/macOS).
 * @param {{
 *   id: string,
 *   kind: 'host' | 'dispatch-bot' | 'item-bot',
 *   value: string,
 *   options: Array<{ value: string, label: string, meta?: string, dot?: 'success' | 'warning' | 'muted' | '' }>,
 *   ariaLabel: string,
 *   placement?: 'top' | 'bottom',
 *   align?: 'left' | 'right',
 *   variant?: 'footer' | 'field',
 *   fullWidth?: boolean,
 *   hiddenName?: string,
 *   placeholder?: string
 * }} cfg
 */
function renderCustomSelect(cfg) {
  const {
    id,
    kind,
    value,
    options,
    ariaLabel,
    placement = 'bottom',
    align = 'left',
    variant = 'field',
    fullWidth = false,
    hiddenName,
    placeholder = '请选择'
  } = cfg
  const isOpen = state.openSelectId === id
  const selectedIdx = Math.max(0, options.findIndex((o) => o.value === value))
  const current = options.find((o) => o.value === value) || options[0] || { value: '', label: placeholder, dot: '' }
  const activeIdx = isOpen
    ? Math.max(0, Math.min(options.length - 1, state.openSelectIndex))
    : selectedIdx

  const rootCls = [
    'cc-dropdown',
    variant === 'footer' ? 'is-footer' : 'is-field',
    fullWidth ? 'is-full' : '',
    isOpen ? 'is-open' : ''
  ]
    .filter(Boolean)
    .join(' ')

  const menuCls = [
    'cc-dropdown-menu',
    placement === 'top' ? 'is-top' : 'is-bottom',
    align === 'right' ? 'is-align-right' : '',
    state.openSelectAnimate ? 'is-animated' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return `
    <div class="${rootCls}" data-select-root="${esc(id)}" data-select-kind="${esc(kind)}">
      ${hiddenName ? `<input type="hidden" name="${esc(hiddenName)}" value="${esc(value)}" />` : ''}
      <button
        type="button"
        class="cc-dropdown-trigger"
        data-action="toggle-select"
        data-select-id="${esc(id)}"
        data-select-kind="${esc(kind)}"
        data-selected-index="${selectedIdx}"
        aria-label="${esc(ariaLabel)}"
        aria-haspopup="listbox"
        aria-expanded="${isOpen ? 'true' : 'false'}"
        ${isOpen ? `aria-controls="cc-listbox-${esc(id)}"` : ''}
      >
        <span class="cc-dropdown-value">
          ${current.dot ? `<span class="cc-dot cc-dot-sm is-${esc(current.dot)}"></span>` : ''}
          <span class="cc-dropdown-text">${esc(current.label)}</span>
        </span>
        <span class="cc-dropdown-chev">${ICONS.chevronDown()}</span>
      </button>
      ${
        isOpen
          ? `
        <div
          id="cc-listbox-${esc(id)}"
          class="${menuCls}"
          role="listbox"
          aria-label="${esc(ariaLabel)}"
        >
          ${options
            .map((opt, idx) => {
              const isSelected = opt.value === value
              const isHighlighted = idx === activeIdx
              const optCls = [
                'cc-dropdown-option',
                isSelected ? 'is-selected' : '',
                isHighlighted && !isSelected ? 'is-highlighted' : ''
              ]
                .filter(Boolean)
                .join(' ')
              return `
                <button
                  type="button"
                  role="option"
                  class="${optCls}"
                  aria-selected="${isSelected ? 'true' : 'false'}"
                  data-action="select-option"
                  data-select-id="${esc(id)}"
                  data-select-kind="${esc(kind)}"
                  data-select-value="${esc(opt.value)}"
                  data-option-index="${idx}"
                >
                  <span class="cc-dropdown-option-main">
                    ${opt.dot ? `<span class="cc-dot cc-dot-sm is-${esc(opt.dot)}"></span>` : ''}
                    <span class="cc-dropdown-option-label">${esc(opt.label)}</span>
                  </span>
                  <span class="cc-dropdown-option-side">
                    ${opt.meta ? `<span class="cc-dropdown-meta">${esc(opt.meta)}</span>` : ''}
                    <span class="cc-dropdown-check">${isSelected ? ICONS.check() : ''}</span>
                  </span>
                </button>
              `
            })
            .join('')}
        </div>`
          : ''
      }
    </div>
  `
}

/**
 * Filter helper by currently selected host in left rail / sidebar footer.
 * @param {string | null | undefined} env
 */
function matchesHostFilter(env) {
  if (state.hostFilter === 'all') return true
  if (state.hostFilter === 'local') return !env
  return (env || '') === state.hostFilter
}

/**
 * Compute day key in local timezone for quick today/yesterday checks.
 * @param {number} tsMs
 */
function localDayKey(tsMs) {
  const dt = new Date(tsMs)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

/**
 * Aggregate derived data filtered by active host.
 */
function getViewData() {
  const snap = state.snapshot
  if (!snap) {
    return {
      nodes: [],
      onlineNodes: 0,
      bots: [],
      worktrees: [],
      liveTasks: [],
      automations: [],
      runs: [],
      todayRuns: [],
      recentFinished: [],
      todos: [],
      botItems: [],
      openBotItems: [],
      closedBotItems: [],
      workflowEdges: [],
      backgroundJobs: [],
      nonBotBgJobs: [],
      activeBgJobs: [],
      stalledTasks: [],
      retainedWorkerCount: 0,
      costMetrics: {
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
      },
      gameMode: { active: false, activatedAtMs: null, pausedAutomations: [], lastUnloadOk: null, lastUnloadMessage: null },
      activeFlowCount: 0,
      attentionItems: [],
      inProgressItems: [],
      scheduledItems: [],
      completedItems: [],
      activeWorkspaceCount: 0,
      alertAutoCount: 0,
      todaySuccessRate: null,
      totalClosableHint: 0
    }
  }

  const nodes = Array.isArray(snap.nodes) ? snap.nodes : []
  const onlineNodes = nodes.filter((n) => n.online).length

  const bots = (snap.botStatuses || []).filter((b) => matchesHostFilter(b.environment))
  const worktrees = (snap.worktrees || []).filter((w) => matchesHostFilter(w.environment))
  const liveTasks = (snap.liveTasks || []).filter((t) => matchesHostFilter(t.environment))
  const automations = (snap.automations || []).filter((a) => matchesHostFilter(a.environment))
  const runs = (snap.runs || []).filter((r) => matchesHostFilter(r.environment))
  const recentFinished = (snap.recentFinished || []).filter((r) => matchesHostFilter(r.environment))
  const todos = (snap.boardTodos || []).filter((t) => matchesHostFilter(t.environment))
  const botItems = (snap.botItems || []).filter((it) => matchesHostFilter(it.environment))
  const openBotItems = botItems.filter((it) => it.status !== 'done' && it.status !== 'canceled')
  const closedBotItems = botItems.filter((it) => it.status === 'done' || it.status === 'canceled')
  const workflowEdges = (snap.workflowEdges || []).filter((e) => matchesHostFilter(e.environment))
  const backgroundJobs = (snap.backgroundJobs || []).filter((j) => matchesHostFilter(j.environment))
  const nonBotBgJobs = backgroundJobs.filter((j) => !j.isBotSpawned)
  const activeBgJobs = backgroundJobs.filter((j) => j.status === 'running' || j.status === 'attention')
  const stalledTasks = (snap.stalledTasks || []).filter(
    (s) => matchesHostFilter(s.environment) && !state.dismissedStalledIds.has(s.id)
  )
  const retainedWorkerCount = backgroundJobs.filter(
    (j) => j.origin === 'supervised_worker' && j.status === 'retained'
  ).length
  const costMetrics = snap.costMetrics || {
    realRuns24h: 0,
    realRuns7d: 0,
    skippedSaves24h: 0,
    skippedSaves7d: 0,
    apiMeteredRuns24h: 0,
    apiMeteredRuns7d: 0,
    subscriptionRuns24h: 0,
    subscriptionRuns7d: 0,
    avgDurationMs7d: null,
    retainedWorkerCount,
    topBots: [],
    topAutomations: []
  }
  const gameMode = snap.gameMode || {
    active: false,
    activatedAtMs: null,
    pausedAutomations: [],
    lastUnloadOk: null,
    lastUnloadMessage: null
  }
  const activeFlowCount = workflowEdges.filter((e) => e.status === 'active' || e.status === 'waiting').length

  const todayKey = localDayKey(snap.generatedAt || Date.now())
  const todayRuns = runs.filter((r) => !r.archived && localDayKey(r.timestampMs) === todayKey)

  // Column 1: 待拍板 & 异常 (Stalled/zombie tasks + Needs You live tasks + today's failed runs + critical automation health)
  const attentionItems = []
  for (const st of stalledTasks) {
    attentionItems.push({
      key: `stalled:${st.id}`,
      tag: st.severity === 'critical' ? '疑似卡死' : '长时静默',
      tagTone: st.severity === 'critical' ? 'error' : 'warning',
      hostLabel: st.hostLabel,
      environment: st.environment,
      source: st.botName || '后台任务',
      title: st.title,
      subtitle: st.reason,
      primaryAction:
        st.automationId && st.runId
          ? { label: '强制停止', action: 'kill-stalled', payload: st }
          : st.dispatchId || st.terminalHandle
            ? { label: '强制停止', action: 'kill-stalled', payload: st }
            : { label: '去排查', action: 'focus-task', payload: st },
      secondaryAction:
        st.dispatchId || st.terminalHandle || st.runId
          ? {
              label: '尾部日志',
              action: 'read-job-log',
              payload: {
                dispatchId: st.dispatchId,
                terminalHandle: st.terminalHandle,
                runId: st.runId,
                title: st.title,
                environment: st.environment,
                worktreeId: st.worktreeId
              }
            }
          : { label: '忽略', action: 'dismiss-stalled', payload: { id: st.id } }
    })
  }
  for (const t of liveTasks) {
    if (t.state !== 'attention') continue
    attentionItems.push({
      key: `live:${t.id}`,
      tag: '待确认',
      tagTone: 'warning',
      hostLabel: t.hostLabel,
      environment: t.environment,
      source: t.botName || (t.kind === 'worktree_agent' ? '工作区会话' : '后台任务'),
      title: t.title,
      subtitle: t.subtitle,
      primaryAction: { label: '去拍板', action: 'focus-task', payload: t },
      secondaryAction: t.chatSessionId && t.botId
        ? { label: '查看会话', action: 'open-chat', payload: { botId: t.botId, botName: t.botName, chatSessionId: t.chatSessionId, environment: t.environment } }
        : null
    })
  }
  // Track the latest real (non-skipped) run per automation so already-recovered earlier failures don't stay stuck in alerts
  const latestRealRunByAuto = new Map()
  for (const r of runs) {
    if (r.archived || r.category === 'skipped') continue
    const scoped = `${r.hostLabel}:${r.automationId || r.id}`
    if (!latestRealRunByAuto.has(scoped)) {
      latestRealRunByAuto.set(scoped, r)
    }
  }

  const seenFailedAutoIds = new Set()
  for (const r of todayRuns) {
    if (r.category !== 'failed') continue
    const scoped = `${r.hostLabel}:${r.automationId || r.id}`
    if (seenFailedAutoIds.has(scoped)) continue
    const latestReal = latestRealRunByAuto.get(scoped)
    if (latestReal && latestReal.category === 'completed') {
      // Newer run of this same automation already succeeded — no longer an active alert
      continue
    }
    seenFailedAutoIds.add(scoped)
    attentionItems.push({
      key: `run:${r.hostLabel}:${r.id}`,
      tag: '定时异常',
      tagTone: 'error',
      hostLabel: r.hostLabel,
      environment: r.environment,
      source: `自动化 · ${r.botName}`,
      title: r.automationName,
      subtitle: r.error || r.summaryText,
      primaryAction: r.automationId
        ? { label: '立即重跑', action: 'run-auto', payload: { automationId: r.automationId, environment: r.environment } }
        : null,
      secondaryAction: { label: '诊断详情', action: 'inspect-run', payload: { runId: r.id } }
    })
  }
  for (const a of automations) {
    if (!a.health || a.health.level === 'ok' || a.health.level === 'expiring_soon' || a.health.level === 'idle_burn') continue
    const scoped = `${a.hostLabel}:${a.id}`
    if (seenFailedAutoIds.has(scoped)) continue
    attentionItems.push({
      key: `health:${scoped}`,
      tag: a.health.level === 'failing' ? '连败告警' : '健康异常',
      tagTone: a.health.level === 'idle_burn' ? 'warning' : 'error',
      hostLabel: a.hostLabel,
      environment: a.environment,
      source: `自动化 · ${a.botName}`,
      title: a.name,
      subtitle: a.health.detail || a.health.label || '需要检查自动化配置',
      primaryAction: { label: '立即重跑', action: 'run-auto', payload: { automationId: a.id, environment: a.environment } },
      secondaryAction: { label: '编辑配置', action: 'goto-edit-auto', payload: { autoKey: scoped } }
    })
  }

  for (const it of openBotItems) {
    if (it.status !== 'needs_you') continue
    attentionItems.push({
      key: `item-need:${it.uid}`,
      tag: `事项 #${it.number}`,
      tagTone: 'warning',
      hostLabel: it.hostLabel,
      environment: it.environment,
      source: it.botName,
      title: it.title,
      subtitle: it.doneMeans || '需要你拍板确认',
      primaryAction: it.chatId && it.botId
        ? { label: '去拍板', action: 'open-chat', payload: { botId: it.botId, botName: it.botName, chatSessionId: it.chatId, environment: it.environment } }
        : { label: '查看详情', action: 'inspect-item', payload: { uid: it.uid } },
      secondaryAction: { label: '事项详情', action: 'inspect-item', payload: { uid: it.uid } }
    })
  }

  // Column 2: 进行中 (Live working tasks + active non-Bot/Worker background jobs + working Bot items + dispatched manual todos)
  const inProgressItems = []
  const seenWorktreeKeys = new Set()
  const seenTerminalKeys = new Set()
  const seenChatKeys = new Set()
  const seenDispatchKeys = new Set()
  for (const t of liveTasks) {
    if (t.state === 'attention') continue
    if (t.worktreeId && t.kind === 'worktree_agent') {
      seenWorktreeKeys.add(`${t.environment || 'local'}:${t.worktreeId}`)
    }
    if (t.terminalHandle) seenTerminalKeys.add(`${t.environment || 'local'}:${t.terminalHandle}`)
    if (t.chatSessionId) seenChatKeys.add(`${t.environment || 'local'}:${t.chatSessionId}`)
    const isBotSpawned = Boolean(t.botId || t.kind === 'bot_chat' || t.kind === 'automation')
    const kindMeta =
      t.kind === 'worktree_agent'
        ? { label: isBotSpawned ? '工作区' : '非 Bot 工作区', tone: isBotSpawned ? 'neutral' : 'primary' }
        : t.kind === 'terminal'
          ? { label: '后台终端', tone: 'neutral' }
          : t.kind === 'automation'
            ? { label: '定时执行', tone: 'primary' }
            : { label: 'Bot 任务', tone: 'success' }
    inProgressItems.push({
      key: `prog:${t.id}`,
      kind: t.kind,
      isBotSpawned,
      bgOrigin: t.kind === 'terminal' ? 'terminal' : t.kind === 'worktree_agent' ? 'independent_agent' : t.kind,
      tag: kindMeta.label,
      tagTone: kindMeta.tone,
      hostLabel: t.hostLabel,
      environment: t.environment,
      title: t.title,
      subtitle: t.subtitle,
      source: t.botName || (t.agent ? t.agent : '后台执行'),
      elapsedText: formatDuration(null, t.startedAtMs || t.updatedAtMs),
      task: t
    })
  }
  for (const job of activeBgJobs) {
    if (job.status === 'attention') continue
    if (job.origin === 'automation' || job.origin === 'bot_subtask') continue
    if (job.chatSessionId && seenChatKeys.has(`${job.environment || 'local'}:${job.chatSessionId}`)) continue
    if (job.dispatchId) {
      const dk = `${job.environment || 'local'}:${job.dispatchId}`
      if (seenDispatchKeys.has(dk)) continue
      seenDispatchKeys.add(dk)
    }
    if (job.terminalHandle && seenTerminalKeys.has(`${job.environment || 'local'}:${job.terminalHandle}`)) continue
    if (job.origin === 'independent_agent' && job.worktreeId && seenWorktreeKeys.has(`${job.environment || 'local'}:${job.worktreeId}`)) continue
    const tagLabel =
      job.origin === 'supervised_worker'
        ? job.isBotSpawned
          ? 'Bot 支线'
          : '非 Bot 支线'
        : job.origin === 'terminal'
          ? '非 Bot 终端'
          : '非 Bot 独立'
    inProgressItems.push({
      key: `bg:${job.id}`,
      kind: job.origin === 'terminal' ? 'terminal' : 'worktree_agent',
      isBotSpawned: job.isBotSpawned,
      bgOrigin: job.origin,
      tag: tagLabel,
      tagTone: job.isBotSpawned ? 'success' : 'primary',
      hostLabel: job.hostLabel,
      environment: job.environment,
      title: job.title,
      subtitle: job.subtitle || job.workspaceName || '后台执行中',
      source: job.ownerBotName || (job.workspaceName ? `独立任务 · ${job.workspaceName}` : '独立后台任务'),
      elapsedText: formatDuration(null, job.startedAtMs || job.updatedAtMs) === '—' ? '运行中' : formatDuration(null, job.startedAtMs || job.updatedAtMs),
      task: {
        kind: job.origin === 'terminal' ? 'terminal' : 'worktree_agent',
        botId: job.ownerBotId,
        botName: job.ownerBotName,
        chatSessionId: job.chatSessionId,
        worktreeId: job.worktreeId || job.workspaceName || null,
        terminalHandle: job.terminalHandle,
        environment: job.environment
      }
    })
  }
  for (const it of openBotItems) {
    if (it.status !== 'working') continue
    // If this Bot already has a live bot_chat card showing generic "后台执行中…", enrich it instead of showing a duplicate row
    const existingBotLive = inProgressItems.find(
      (p) =>
        p.kind === 'bot_chat' &&
        p.task?.botId === it.botId &&
        (!p.subtitle || p.subtitle === '后台执行中…' || p.title === it.botName)
    )
    if (existingBotLive) {
      existingBotLive.subtitle = it.title
      if (existingBotLive.title === it.botName) existingBotLive.title = it.title
      continue
    }
    inProgressItems.push({
      key: `item-work:${it.uid}`,
      kind: 'bot_item',
      tag: `事项 #${it.number}`,
      tagTone: 'success',
      hostLabel: it.hostLabel,
      environment: it.environment,
      title: it.title,
      subtitle: it.doneMeans || 'Bot 正在推进该事项',
      source: it.botName,
      elapsedText: formatRelTime(it.lastActivityAtMs),
      botItem: it,
      task: it.botId ? { kind: 'bot_chat', botId: it.botId, botName: it.botName, chatSessionId: it.chatId, environment: it.environment } : null
    })
  }
  for (const td of todos) {
    if (td.status !== 'dispatched') continue
    inProgressItems.push({
      key: `todo-disp:${td.id}`,
      kind: 'todo',
      tag: '手动派单',
      tagTone: 'primary',
      hostLabel: td.environment || '本机',
      environment: td.environment,
      title: td.title,
      subtitle: td.detail || (td.botName ? `已派发给 ${td.botName}` : '已派单执行'),
      source: td.botName || '手动派单',
      elapsedText: formatDuration(null, td.dispatchedAtMs || td.createdAtMs),
      todo: td
    })
  }

  // Column 3: 待办与 24h 排期 (Pending todos + upcoming enabled automations)
  const scheduledItems = []
  for (const it of openBotItems) {
    if (it.status !== 'waiting' && it.status !== 'planned') continue
    scheduledItems.push({
      key: `item-wait:${it.uid}`,
      kind: 'bot_item',
      tag: it.status === 'waiting' ? `等待中 #${it.number}` : `计划中 #${it.number}`,
      hostLabel: it.hostLabel,
      environment: it.environment,
      title: it.title,
      subtitle: it.botName,
      timeLabel: formatRelTime(it.lastActivityAtMs),
      botItem: it
    })
  }
  for (const td of todos) {
    if (td.status !== 'todo') continue
    scheduledItems.push({
      key: `todo:${td.id}`,
      kind: 'todo',
      tag: '手动待办',
      hostLabel: td.environment || '本机',
      environment: td.environment,
      title: td.title,
      subtitle: td.botName ? `负责人：${td.botName}` : '未指派 Bot',
      timeLabel: formatRelTime(td.createdAtMs),
      todo: td
    })
  }
  const upcomingAutos = automations
    .filter((a) => a.enabled)
    .slice()
    .sort((a, b) => (a.nextRunAtMs ?? Number.MAX_SAFE_INTEGER) - (b.nextRunAtMs ?? Number.MAX_SAFE_INTEGER))
    .slice(0, 8)
  for (const a of upcomingAutos) {
    scheduledItems.push({
      key: `sched:${a.hostLabel}:${a.id}`,
      kind: 'automation',
      tag: '定时排期',
      hostLabel: a.hostLabel,
      environment: a.environment,
      title: a.name,
      subtitle: `${a.botName} · ${a.scheduleHuman}`,
      timeLabel: formatFutureSchedule(a.nextRunAtMs ?? a.onceAtMs),
      auto: a
    })
  }

  // Column 4: 今日已完成 (recentFinished + today completed runs + done todos, deduplicated)
  const completedItems = []
  const seenCompKeys = new Set()
  for (const f of recentFinished) {
    const k = `fin:${f.id}`
    if (seenCompKeys.has(k)) continue
    seenCompKeys.add(k)
    completedItems.push({
      key: k,
      kind: f.kind,
      hostLabel: f.hostLabel,
      environment: f.environment,
      actor: f.botName || '后台任务',
      title: f.title,
      subtitle: f.subtitle,
      timeLabel: formatRelTime(f.finishedAtMs),
      durationText: null,
      outcome: f.outcome,
      runId: f.runId,
      recentId: f.id,
      focusPayload: f
    })
  }
  for (const r of todayRuns) {
    if (r.category !== 'completed') continue
    const k = `run:${r.hostLabel}:${r.id}`
    if (seenCompKeys.has(k) || completedItems.some((c) => c.runId === r.id)) continue
    seenCompKeys.add(k)
    completedItems.push({
      key: k,
      kind: 'automation',
      hostLabel: r.hostLabel,
      environment: r.environment,
      actor: `${r.botName} · 自动化`,
      title: r.automationName,
      subtitle: r.summaryText,
      timeLabel: formatClock(r.completedAtMs || r.timestampMs),
      durationText: r.durationMs ? formatDuration(r.durationMs) : null,
      outcome: 'completed',
      runId: r.id,
      recentId: null,
      focusPayload: r
    })
  }
  for (const it of closedBotItems) {
    const ts = it.closedAtMs || it.lastActivityAtMs
    if (localDayKey(ts) !== todayKey) continue
    completedItems.push({
      key: `item-done:${it.uid}`,
      kind: 'bot_item',
      hostLabel: it.hostLabel,
      environment: it.environment,
      actor: `${it.botName} #${it.number}`,
      title: it.title,
      subtitle: it.closeNote || (it.status === 'canceled' ? '已取消' : '已完成'),
      timeLabel: formatRelTime(ts),
      durationText: null,
      outcome: it.status === 'canceled' ? 'canceled' : 'completed',
      runId: null,
      itemUid: it.uid,
      recentId: null,
      focusPayload: null
    })
  }
  for (const td of todos) {
    if (td.status !== 'done') continue
    completedItems.push({
      key: `done-todo:${td.id}`,
      kind: 'todo',
      hostLabel: td.environment || '本机',
      environment: td.environment,
      actor: td.botName || '手动任务',
      title: td.title,
      subtitle: '已标记完成',
      timeLabel: formatRelTime(td.completedAtMs || td.createdAtMs),
      durationText: null,
      outcome: 'completed',
      runId: null,
      recentId: null,
      todo: td
    })
  }

  const activeWorkspaceCount =
    worktrees.filter((w) => w.activeAgentCount > 0 || w.activeTerminalCount > 0 || w.attentionCount > 0).length ||
    worktrees.length

  const unrecoveredFailedCount = seenFailedAutoIds.size
  const alertAutoCount =
    unrecoveredFailedCount +
    automations.filter(
      (a) => a.health && a.health.level !== 'ok' && a.health.level !== 'expiring_soon' && a.health.level !== 'idle_burn'
    ).length

  const realTodayRuns = todayRuns.filter((r) => r.category === 'completed' || r.category === 'failed')
  const todaySuccessRate =
    realTodayRuns.length > 0
      ? Math.round((realTodayRuns.filter((r) => r.category === 'completed').length / realTodayRuns.length) * 100)
      : null

  const totalClosableHint = bots.reduce((sum, b) => sum + Math.max(0, (b.chatCount || 0) - 2), 0)

  return {
    nodes,
    onlineNodes,
    bots,
    worktrees,
    liveTasks,
    automations,
    runs,
    todayRuns,
    recentFinished,
    todos,
    botItems,
    openBotItems,
    closedBotItems,
    workflowEdges,
    backgroundJobs,
    nonBotBgJobs,
    activeBgJobs,
    stalledTasks,
    retainedWorkerCount,
    costMetrics,
    gameMode,
    activeFlowCount,
    attentionItems,
    inProgressItems,
    scheduledItems,
    completedItems,
    activeWorkspaceCount,
    alertAutoCount,
    todaySuccessRate,
    totalClosableHint
  }
}

/**
 * Resolve bot options for Quick Dispatch selector (filtered or all hosts)
 */
function getDispatchBotOptions() {
  const bots = state.snapshot?.botStatuses || []
  const filtered = bots.filter((b) => matchesHostFilter(b.environment))
  const list = filtered.length > 0 ? filtered : bots
  return list.map((b) => ({
    key: `${b.environment || 'local'}::${b.id}`,
    botId: b.id,
    botName: b.name,
    environment: b.environment || null,
    label: `${formatHostName(b.hostLabel, b.environment, false)} · ${b.name}`
  }))
}

/* ==========================================================================
   RENDERING — DESKTOP FULLSCREEN COMMAND CENTER (Stitch Screens 1, 2, 3)
   ========================================================================== */

function renderDesktopShell(data) {
  const snap = state.snapshot
  const totalHosts = data.nodes.length || 1
  const syncLabel = state.refreshing ? '同步中…' : formatRelTime(snap?.generatedAt)

  const navGroups = [
    {
      title: '实时指挥',
      items: [
        { id: 'board', label: '全域看板', icon: ICONS.kanban(), badge: data.attentionItems.length > 0 ? String(data.attentionItems.length) : null, badgeTone: data.stalledTasks.length > 0 ? 'is-error' : data.attentionItems.length > 0 ? 'is-warning' : '' },
        {
          id: 'workflow',
          label: '协同工作流',
          icon: ICONS.workflow(),
          badge:
            data.activeFlowCount > 0
              ? String(data.activeFlowCount)
              : data.workflowEdges.length > 0
                ? String(data.workflowEdges.length)
                : null,
          badgeTone: data.activeFlowCount > 0 ? 'is-primary' : ''
        },
        { id: 'office', label: '3D 办公室', icon: ICONS.cube(), badge: null, badgeTone: '' }
      ]
    },
    {
      title: '执行与运维',
      items: [
        {
          id: 'items',
          label: 'Bot 事项',
          icon: ICONS.inbox(),
          badge: data.openBotItems.length > 0 ? String(data.openBotItems.length) : data.botItems.length > 0 ? String(data.botItems.length) : null,
          badgeTone: data.openBotItems.some((i) => i.status === 'needs_you') ? 'is-warning' : ''
        },
        {
          id: 'timeline',
          label: '工作区与后台',
          icon: ICONS.terminal(),
          badge: data.activeBgJobs.length > 0 ? String(data.activeBgJobs.length) : data.activeWorkspaceCount > 0 ? String(data.activeWorkspaceCount) : null,
          badgeTone: data.nonBotBgJobs.some((j) => j.status === 'running') ? 'is-primary' : ''
        },
        {
          id: 'bots',
          label: 'Bot 舰队',
          icon: ICONS.bots(),
          badge: data.bots.length > 0 ? String(data.bots.length) : null,
          badgeTone: ''
        },
        {
          id: 'automations',
          label: '自动化调度',
          icon: ICONS.clock(),
          badge: data.alertAutoCount > 0 ? String(data.alertAutoCount) : null,
          badgeTone: data.alertAutoCount > 0 ? 'is-error' : ''
        },
        {
          id: 'ops',
          label: '算力与运维',
          icon: ICONS.gauge(),
          badge:
            data.stalledTasks.length > 0
              ? String(data.stalledTasks.length)
              : data.gameMode.active
                ? '礼让'
                : data.retainedWorkerCount > 0
                  ? String(data.retainedWorkerCount)
                  : null,
          badgeTone: data.stalledTasks.length > 0 ? 'is-error' : data.gameMode.active ? 'is-warning' : ''
        }
      ]
    }
  ]

  const pageMeta = {
    office: {
      title: '3D 实况办公室',
      sub: (() => {
        const officeAgents = buildOfficeAgents(data, 11)
        const wCount = officeAgents.filter((a) => a.status === 'working').length
        const aCount = officeAgents.filter((a) => a.status === 'attention').length
        return `跨 ${totalHosts} 台主机，${wCount} 位编码中，${aCount} 位待关注`
      })()
    },
    board: {
      title: '全域任务看板',
      sub: `跨 ${totalHosts} 台主机，${data.inProgressItems.length} 项进行中，${data.attentionItems.length} 项待拍板`
    },
    workflow: {
      title: 'Bot 协同与后台支线工作流',
      sub: `${data.workflowEdges.length} 条追踪链路，${data.activeFlowCount} 条实时流转，含 ${data.nonBotBgJobs.length} 项非 Bot 后台任务`
    },
    items: {
      title: 'Bot 事项清单',
      sub: `${data.openBotItems.length} 项推进中，${data.closedBotItems.length} 项已关闭`
    },
    timeline: {
      title: '工作区与全部后台任务',
      sub: `跨 ${totalHosts} 台主机，${data.worktrees.length} 个 Worktree，${data.backgroundJobs.length} 项后台任务（含 ${data.nonBotBgJobs.length} 项非 Bot）`
    },
    bots: {
      title: 'Bot 舰队与自动化中心',
      sub: `${data.onlineNodes}/${totalHosts} 台主机在线 · ${data.bots.length} 个活跃 Bot · ${data.automations.length} 项定时规则`
    },
    automations: {
      title: '自动化调度',
      sub: `子模块 · ${data.automations.filter((a) => a.enabled).length}/${data.automations.length} 项已启用 · 近 7 日记录 ${data.runs.length} 条`
    },
    ops: {
      title: '算力、额度与运维守护',
      sub: `近 7 日真实唤醒 ${data.costMetrics.realRuns7d} 次，按量 API ${data.costMetrics.apiMeteredRuns7d} 次，Precheck 省流 ${data.costMetrics.skippedSaves7d} 次`
    }
  }[state.tab]

  const gpu = snap?.gpuStatus
  const vramShort = gpu && gpu.vramTotalMb > 0 ? `${(gpu.vramUsedMb / 1024).toFixed(1)}/${Math.round(gpu.vramTotalMb / 1024)}G` : ''
  const gameModeBtn = `
    <button
      type="button"
      class="cc-game-btn ${data.gameMode.active ? 'is-active' : ''}"
      data-action="toggle-game-mode"
      data-enable="${data.gameMode.active ? 'false' : 'true'}"
      title="${data.gameMode.active ? '点击退出游戏模式并恢复 Windows 定时任务' : '一键卸载 Windows GPU 显存并暂停 Windows 定时任务'}"
      ${state.gameModeBusy ? 'disabled' : ''}
    >
      ${ICONS.gamepad()}
      <span>${state.gameModeBusy ? '切换中…' : data.gameMode.active ? '游戏礼让中' : '游戏模式'}</span>
      ${vramShort ? `<span class="cc-mono" style="opacity:0.82;">${esc(vramShort)}</span>` : ''}
    </button>`

  const topRightControl =
    state.tab === 'office'
      ? `
        <div class="cc-seg" role="group" aria-label="3D 视角预设">
          <button type="button" class="cc-seg-btn ${state.officeCamPreset === 'overview' ? 'is-active' : ''}" data-action="office-cam" data-preset="overview">全景</button>
          <button type="button" class="cc-seg-btn ${state.officeCamPreset === 'desks' ? 'is-active' : ''}" data-action="office-cam" data-preset="desks">工位区</button>
          <button type="button" class="cc-seg-btn ${state.officeCamPreset === 'lounge' ? 'is-active' : ''}" data-action="office-cam" data-preset="lounge">咖啡角</button>
        </div>
        <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="toggle-office-night">${state.officeNightMode ? '切回日光' : '深夜加班'}</button>`
      : state.tab === 'ops'
      ? `
        ${gameModeBtn}
        ${
          data.retainedWorkerCount > 0
            ? `<button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="release-all-retained" ${state.releaseBusy ? 'disabled' : ''}>${state.releaseBusy ? '释放中…' : `释放 ${data.retainedWorkerCount} 个保留终端`}</button>`
            : ''
        }`
      : state.tab === 'board'
      ? `
        ${gameModeBtn}
        <div class="cc-seg" role="group" aria-label="任务筛选">
          <button type="button" class="cc-seg-btn ${!state.boardOnlyAlerts ? 'is-active' : ''}" data-action="board-filter" data-value="all">全部类型</button>
          <button type="button" class="cc-seg-btn ${state.boardOnlyAlerts ? 'is-active' : ''}" data-action="board-filter" data-value="alerts">仅看异常与待拍板</button>
        </div>`
      : state.tab === 'workflow'
      ? `
        <div class="cc-seg" role="group" aria-label="工作流筛选">
          <button type="button" class="cc-seg-btn ${state.workflowFilter === 'all' ? 'is-active' : ''}" data-action="wf-filter" data-value="all">全部流向</button>
          <button type="button" class="cc-seg-btn ${state.workflowFilter === 'active' ? 'is-active' : ''}" data-action="wf-filter" data-value="active">仅进行中</button>
          <button type="button" class="cc-seg-btn ${state.workflowFilter === 'handoff' ? 'is-active' : ''}" data-action="wf-filter" data-value="handoff">Bot 互交</button>
          <button type="button" class="cc-seg-btn ${state.workflowFilter === 'worker' ? 'is-active' : ''}" data-action="wf-filter" data-value="worker">后台支线</button>
          <button type="button" class="cc-seg-btn ${state.workflowFilter === 'independent' ? 'is-active' : ''}" data-action="wf-filter" data-value="independent">非 Bot 任务</button>
        </div>`
      : state.tab === 'items'
        ? `
        <div class="cc-seg" role="group" aria-label="事项状态筛选">
          <button type="button" class="cc-seg-btn ${state.itemStatusFilter === 'all' ? 'is-active' : ''}" data-action="item-filter" data-value="all">全部 (${data.botItems.length})</button>
          <button type="button" class="cc-seg-btn ${state.itemStatusFilter === 'open' ? 'is-active' : ''}" data-action="item-filter" data-value="open">进行与等待 (${data.openBotItems.length})</button>
          <button type="button" class="cc-seg-btn ${state.itemStatusFilter === 'closed' ? 'is-active' : ''}" data-action="item-filter" data-value="closed">已关闭 (${data.closedBotItems.length})</button>
        </div>`
      : state.tab === 'bots' || state.tab === 'automations'
        ? `
        <div class="cc-seg" role="group" aria-label="舰队与自动化视图">
          <button type="button" class="cc-seg-btn ${state.tab === 'bots' ? 'is-active' : ''}" data-action="switch-tab" data-tab="bots">Bot 舰队 (${data.bots.length})</button>
          <button type="button" class="cc-seg-btn ${state.tab === 'automations' ? 'is-active' : ''}" data-action="switch-tab" data-tab="automations">自动化调度 (${data.automations.length})</button>
        </div>`
        : `
        <div class="cc-seg" role="group" aria-label="工作区子视图">
          <button type="button" class="cc-seg-btn ${state.workspaceSubView === 'worktrees' ? 'is-active' : ''}" data-action="ws-subview" data-value="worktrees">Worktree 与终端</button>
          <button type="button" class="cc-seg-btn ${state.workspaceSubView === 'jobs' ? 'is-active' : ''}" data-action="ws-subview" data-value="jobs">全部后台任务 (${data.backgroundJobs.length})</button>
          <button type="button" class="cc-seg-btn ${state.workspaceSubView === 'runs' ? 'is-active' : ''}" data-action="ws-subview" data-value="runs">执行时间线 (${data.runs.length})</button>
        </div>`

  return `
    <div class="cc-desktop">
      <aside class="cc-rail" aria-label="主侧边栏">
        <div class="cc-rail-top">
          <div class="cc-brand">
            <div class="cc-brand-left">
              <div class="cc-brand-mark">${ICONS.brand()}</div>
              <span class="cc-brand-title">Orca 控制台</span>
            </div>
            <span class="cc-dot ${data.onlineNodes > 0 ? 'is-success' : 'is-warning'}" title="${data.onlineNodes}/${totalHosts} 台主机在线"></span>
          </div>

          <nav class="cc-nav" role="tablist" aria-label="主导航">
            ${navGroups
              .map(
                (group) => `
                <div class="cc-nav-group">
                  <div class="cc-nav-group-title">${group.title}</div>
                  ${group.items
                    .map(
                      (item) => `
                      <button
                        type="button"
                        id="tab-${item.id}"
                        role="tab"
                        aria-selected="${state.tab === item.id ? 'true' : 'false'}"
                        aria-controls="panel-${item.id}"
                        class="cc-nav-item ${state.tab === item.id ? 'is-active' : ''}"
                        data-action="switch-tab"
                        data-tab="${item.id}"
                      >
                        <span class="cc-nav-item-label">
                          ${item.icon}
                          <span class="cc-truncate">${item.label}</span>
                        </span>
                        ${item.badge ? `<span class="cc-count-badge ${item.badgeTone}">${item.badge}</span>` : ''}
                      </button>`
                    )
                    .join('')}
                </div>`
              )
              .join('')}
          </nav>

          <div class="cc-hosts-sec" aria-label="已配对主机">
            <div class="cc-rail-sec-title">已配对主机</div>
            <button
              type="button"
              class="cc-host-btn ${state.hostFilter === 'all' ? 'is-active' : ''}"
              data-action="set-host"
              data-host="all"
            >
              <span class="cc-host-btn-row">
                ${ICONS.monitor()}
                <span>全部主机 (${totalHosts})</span>
              </span>
            </button>
            ${data.nodes
              .map((node) => {
                const key = node.isLocal ? 'local' : node.environment || node.name
                const display = node.isLocal
                  ? `${snap?.localHostName || '本机'} · 本机`
                  : node.name
                const sub = `${node.online ? '在线' : '离线'} · ${node.botCount} Bot`
                return `
                  <button
                    type="button"
                    class="cc-host-btn ${state.hostFilter === key ? 'is-active' : ''}"
                    data-action="set-host"
                    data-host="${esc(key)}"
                  >
                    <span class="cc-host-btn-row">
                      <span class="cc-dot cc-dot-sm ${node.online ? 'is-success' : 'is-muted'}"></span>
                      <span class="cc-truncate">${esc(display)}</span>
                    </span>
                    <span class="cc-host-btn-sub">${esc(sub)}</span>
                  </button>`
              })
              .join('')}
            <button type="button" class="cc-host-add" data-action="open-modal" data-modal="pair">
              ${ICONS.plus()}
              <span>配对新主机</span>
            </button>
          </div>
        </div>

        <div class="cc-rail-foot">
          <button type="button" class="cc-search-trigger" data-action="open-modal" data-modal="search">
            <span class="cc-nav-item-label">
              ${ICONS.search()}
              <span>全机检索</span>
            </span>
            <span class="cc-mono">⌘K</span>
          </button>
          <div class="cc-rail-utils">
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="cycle-theme" aria-label="切换明暗主题" title="切换明暗主题（当前：${state.theme === 'auto' ? '跟随系统' : state.theme === 'dark' ? '深色' : '浅色'}）">
              ${state.theme === 'dark' ? ICONS.moon() : ICONS.sun()}
            </button>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="open-modal" data-modal="settings" aria-label="控制台设置" title="控制台设置与 GPU 状态">
              ${ICONS.settings()}
            </button>
          </div>
        </div>
      </aside>

      <div class="cc-main-col">
        <header class="cc-topbar">
          <div class="cc-topbar-left">
            <h1 class="cc-page-title">${pageMeta.title}</h1>
            <span class="cc-page-sub">${esc(pageMeta.sub)}</span>
          </div>
          <div class="cc-topbar-right">
            ${topRightControl}
            ${
              !IS_STANDALONE
                ? `<button type="button" class="cc-btn cc-btn-primary cc-btn-sm" data-action="open-popout">${ICONS.popout()}<span>弹出大屏</span></button>`
                : ''
            }
            <span class="cc-sync-label">${esc(syncLabel)}</span>
            <button type="button" class="cc-btn cc-btn-icon" data-action="refresh" aria-label="手动刷新" title="立即刷新全部主机" ${state.refreshing ? 'disabled' : ''}>
              ${ICONS.refresh(state.refreshing)}
            </button>
          </div>
        </header>

        <main class="cc-body">
          ${renderStatusBanners(snap)}
          <section id="panel-office" role="tabpanel" aria-labelledby="tab-office" ${state.tab !== 'office' ? 'hidden' : ''}>
            ${state.tab === 'office' ? renderDesktopOfficeSlot(data) : ''}
          </section>
          <section id="panel-board" role="tabpanel" aria-labelledby="tab-board" ${state.tab !== 'board' ? 'hidden' : ''}>
            ${state.tab === 'board' ? renderDesktopBoard(data) : ''}
          </section>
          <section id="panel-workflow" role="tabpanel" aria-labelledby="tab-workflow" ${state.tab !== 'workflow' ? 'hidden' : ''}>
            ${state.tab === 'workflow' ? renderDesktopWorkflow(data) : ''}
          </section>
          <section id="panel-items" role="tabpanel" aria-labelledby="tab-items" ${state.tab !== 'items' ? 'hidden' : ''}>
            ${state.tab === 'items' ? renderDesktopItems(data) : ''}
          </section>
          <section id="panel-timeline" role="tabpanel" aria-labelledby="tab-timeline" ${state.tab !== 'timeline' ? 'hidden' : ''}>
            ${state.tab === 'timeline' ? renderDesktopWorkspaces(data) : ''}
          </section>
          <section id="panel-bots" role="tabpanel" aria-labelledby="tab-bots" ${state.tab !== 'bots' ? 'hidden' : ''}>
            ${state.tab === 'bots' ? renderDesktopBots(data) : ''}
          </section>
          <section id="panel-automations" role="tabpanel" aria-labelledby="tab-automations" ${state.tab !== 'automations' ? 'hidden' : ''}>
            ${state.tab === 'automations' ? renderDesktopAutomations(data) : ''}
          </section>
          <section id="panel-ops" role="tabpanel" aria-labelledby="tab-ops" ${state.tab !== 'ops' ? 'hidden' : ''}>
            ${state.tab === 'ops' ? renderDesktopOps(data) : ''}
          </section>
        </main>
      </div>
    </div>
  `
}

function renderStatusBanners(snap) {
  if (!snap) return ''
  const parts = []
  if (snap.pollError) {
    parts.push(`
      <div class="cc-banner is-error" role="alert">
        <span>同步异常：${esc(snap.pollError)}</span>
        <button type="button" class="cc-btn cc-btn-sm" data-action="refresh">重试同步</button>
      </div>`)
  }
  if (Array.isArray(snap.partialWarnings) && snap.partialWarnings.length > 0) {
    parts.push(`
      <div class="cc-banner" role="status">
        <span>${esc(snap.partialWarnings[0])}</span>
      </div>`)
  }
  return parts.join('')
}

function buildOfficeAgents(data, maxAgents = 9) {
  const desks = []
  const usedBotIds = new Set()

  // Priority 1: Bots sorted by live state (working -> attention -> idle -> paused)
  const sortedBots = data.bots.slice().sort((a, b) => {
    const order = { working: 0, attention: 1, idle: 2, paused: 3 }
    const d = (order[a.status] ?? 2) - (order[b.status] ?? 2)
    if (d !== 0) return d
    return (b.latestActivityAtMs ?? 0) - (a.latestActivityAtMs ?? 0)
  })

  for (const bot of sortedBots) {
    if (desks.length >= maxAgents) break
    usedBotIds.add(bot.id)
    const live = data.liveTasks.find((t) => t.botId === bot.id)
    const taskLabel =
      bot.status === 'working'
        ? (live?.subtitle && live.subtitle !== bot.name ? live.subtitle : live?.title || bot.latestPreview || '编码执行中')
        : bot.status === 'attention'
          ? bot.attentionReason === 'auto_failed'
            ? (bot.latestPreview || '最近一次定时运行失败')
            : (live?.title || '等待你拍板确认')
          : bot.status === 'paused'
            ? '已暂停休息中'
            : (bot.latestPreview || '待命喝咖啡中')
    const av = resolveBotAvatarInfo(bot)
    desks.push({
      id: bot.id,
      name: bot.name,
      status: bot.status,
      avatarSrc: av.src,
      avatarBg: av.bg,
      hostLabel: formatHostName(bot.hostLabel, bot.environment),
      hostShort: formatHostName(bot.hostLabel, bot.environment, true),
      environment: bot.environment,
      taskLabel,
      actionPayload: {
        botId: bot.id,
        botName: bot.name,
        chatSessionId: live?.chatSessionId || bot.latestSessionId,
        worktreeId: live?.worktreeId || bot.worktreeId || null,
        environment: bot.environment
      },
      actionType: 'open-chat'
    })
  }

  // Also include standalone worktree coding agents if room slots remain
  for (const t of data.liveTasks) {
    if (desks.length >= maxAgents) break
    if (t.botId && usedBotIds.has(t.botId)) continue
    if (t.kind !== 'worktree_agent') continue
    desks.push({
      id: t.id,
      name: t.botName || t.title,
      status: t.state === 'attention' ? 'attention' : 'working',
      hostLabel: formatHostName(t.hostLabel, t.environment),
      hostShort: formatHostName(t.hostLabel, t.environment, true),
      environment: t.environment,
      taskLabel: t.subtitle || t.title,
      actionPayload: t,
      actionType: 'focus-task'
    })
  }

  return desks
}

function renderDesktopOfficeSlot(data) {
  const agents = buildOfficeAgents(data, 11)
  const workingCount = agents.filter((a) => a.status === 'working').length
  const attentionCount = agents.filter((a) => a.status === 'attention').length
  const idleCount = agents.filter((a) => a.status === 'idle' || a.status === 'paused').length
  const activeHandoffs = (data.workflowEdges || []).filter(
    (e) => e.kind === 'handoff' && (e.status === 'active' || e.status === 'waiting')
  ).length
  return `
    <div class="cc-3d-shell" data-office3d-mount="true">
      <div class="cc-3d-hud-top">
        <div class="cc-3d-hud-group">
          <span class="cc-dot is-success"></span>
          <span class="cc-num" style="font-size:12px;font-weight:500;">${workingCount} 编码工位</span>
          <span class="cc-dot is-warning" style="margin-left:6px;"></span>
          <span class="cc-num" style="font-size:12px;font-weight:500;">${attentionCount} 待关注</span>
          <span class="cc-dot is-muted" style="margin-left:6px;"></span>
          <span class="cc-num" style="font-size:12px;font-weight:500;">${idleCount} 咖啡休息</span>
          ${
            activeHandoffs > 0
              ? `<span class="cc-tag is-primary" style="margin-left:6px;">${activeHandoffs} 条协同交付中</span>`
              : ''
          }
        </div>
        <div class="cc-3d-hud-group">
          <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="switch-tab" data-tab="workflow">${ICONS.workflow()}<span>工作流图</span></button>
          <button type="button" class="cc-btn cc-btn-sm cc-btn-primary" data-action="switch-tab" data-tab="board">快速派单</button>
        </div>
      </div>
      ${
        office3dError
          ? `<div class="cc-boot">${esc(office3dError)}</div>`
          : ''
      }
      <div class="cc-3d-hud-bottom">
        <div id="cc-3d-inspector-slot"></div>
        <div class="cc-3d-hint" aria-label="3D 视角操作提示">
          <span class="cc-3d-hint-item">左键拖拽旋转</span>
          <span class="cc-3d-hint-item">滚轮缩放视角</span>
          <span class="cc-3d-hint-item">点击小人直达 Orca 页面</span>
        </div>
      </div>
    </div>
  `
}

/**
 * Screen 1: Desktop Global Kanban Board (Live Pulse Strip + Quick Dispatch + Asymmetric Priority Columns)
 */
function renderDesktopBoard(data) {
  const botOptions = getDispatchBotOptions()
  if (!state.dispatchBotKey && botOptions.length > 0) {
    state.dispatchBotKey = botOptions[0].key
  }

  const col1 = data.attentionItems
  const col2 = state.boardOnlyAlerts ? [] : data.inProgressItems
  const col3 = state.boardOnlyAlerts ? [] : data.scheduledItems
  const col4 = state.boardOnlyAlerts ? [] : data.completedItems
  const gpu = state.snapshot?.gpuStatus
  const nonBotRunning = data.nonBotBgJobs.filter((j) => j.status === 'running').length
  const stalledRunIds = new Set(data.stalledTasks.map((s) => s.runId).filter(Boolean))
  const stalledDispatchIds = new Set(data.stalledTasks.map((s) => s.dispatchId).filter(Boolean))
  const stalledTerminalHandles = new Set(data.stalledTasks.map((s) => s.terminalHandle).filter(Boolean))
  const isItemStalled = (item) =>
    Boolean(
      (item.task?.runId && stalledRunIds.has(item.task.runId)) ||
        (item.task?.dispatchId && stalledDispatchIds.has(item.task.dispatchId)) ||
        (item.task?.terminalHandle && stalledTerminalHandles.has(item.task.terminalHandle))
    )

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <!-- Live Pulse Strip (4-Cell Scannable Command Telemetry) -->
      <div class="cc-pulse-strip" aria-label="实时运行脉搏">
        <button type="button" class="cc-pulse-card" data-action="open-bg-jobs">
          <span class="cc-pulse-label">进行中任务</span>
          <span class="cc-pulse-val ${data.inProgressItems.length > 0 ? 'is-primary' : ''}">
            ${data.inProgressItems.length > 0 ? ICONS.spinner() : ''}
            <span>${data.inProgressItems.length}</span>
          </span>
          <span class="cc-pulse-sub">${nonBotRunning > 0 ? `含 ${nonBotRunning} 项非 Bot 后台` : `${data.bots.filter((b) => b.status === 'working').length} 个 Bot 活跃`}</span>
        </button>

        <button type="button" class="cc-pulse-card ${data.stalledTasks.length > 0 ? 'is-danger' : data.attentionItems.length > 0 ? 'is-warn' : ''}" data-action="board-filter" data-value="${state.boardOnlyAlerts ? 'all' : 'alerts'}">
          <span class="cc-pulse-label">待拍板与告警</span>
          <span class="cc-pulse-val">${data.attentionItems.length}</span>
          <span class="cc-pulse-sub">${data.stalledTasks.length > 0 ? `含 ${data.stalledTasks.length} 项疑似卡死` : data.attentionItems.length > 0 ? '点击聚焦异常列' : '全机状态健康'}</span>
        </button>

        <button type="button" class="cc-pulse-card" data-action="switch-tab" data-tab="workflow">
          <span class="cc-pulse-label">活跃协同流向</span>
          <span class="cc-pulse-val">${data.activeFlowCount}</span>
          <span class="cc-pulse-sub">共 ${data.workflowEdges.length} 条互交与支线</span>
        </button>

        <button type="button" class="cc-pulse-card ${data.gameMode.active ? 'is-warn' : ''}" data-action="switch-tab" data-tab="ops">
          <span class="cc-pulse-label">${data.gameMode.active ? '游戏礼让中' : '算力与额度'}</span>
          <span class="cc-pulse-val">${gpu && gpu.vramTotalMb > 0 ? `${(gpu.vramUsedMb / 1024).toFixed(1)}G` : `${data.costMetrics.realRuns24h} 次`}</span>
          <span class="cc-pulse-sub">${gpu && gpu.vramTotalMb > 0 ? `RTX 显存 / ${Math.round(gpu.vramTotalMb / 1024)}G · 24h ${data.costMetrics.realRuns24h} 跑` : `7日 API ${data.costMetrics.apiMeteredRuns7d} · 省 ${data.costMetrics.skippedSaves7d}`}</span>
        </button>
      </div>

      <form class="cc-dispatch-bar" data-form="dispatch" aria-label="快速派单">
        <div class="cc-dispatch-input-wrap">
          ${ICONS.terminal()}
          <input
            type="text"
            name="todoTitle"
            aria-label="输入任务内容"
            class="cc-dispatch-input"
            placeholder="输入任务并派发给任意主机上的 Bot 或工作区…"
            value="${esc(state.dispatchTitle)}"
            autocomplete="off"
          />
        </div>
        <div class="cc-dispatch-controls">
          <input type="hidden" name="todoBotId" value="${esc(state.dispatchBotKey)}" />
          ${renderCustomSelect({
            id: 'dispatch-bot-desktop',
            kind: 'dispatch-bot',
            value: state.dispatchBotKey,
            ariaLabel: '选择目标主机与 Bot',
            placement: 'bottom',
            align: 'right',
            variant: 'field',
            options:
              botOptions.length > 0
                ? botOptions.map((opt) => ({
                    value: opt.key,
                    label: opt.botName || opt.label,
                    meta: opt.hostLabel || ''
                  }))
                : [{ value: '', label: '暂未发现可用 Bot' }]
          })}
          <button type="button" class="cc-btn cc-btn-subtle" data-action="add-todo-only" ${state.dispatchBusy ? 'disabled' : ''}>存待办</button>
          <button type="submit" class="cc-btn cc-btn-primary" ${state.dispatchBusy ? 'disabled' : ''}>${state.dispatchBusy ? '派单中…' : '派单执行'}</button>
        </div>
      </form>

      <div class="cc-kanban-grid" aria-label="全域任务队列">
        <!-- Column 1: 待拍板 & 异常 -->
        <div class="cc-col">
          <div class="cc-col-head">
            <div class="cc-col-title-wrap">
              <span class="cc-dot is-warning"></span>
              <h2 class="cc-col-title">待拍板 &amp; 异常</h2>
            </div>
            <span class="cc-col-count">${col1.length}</span>
          </div>
          <div class="cc-col-list">
            ${
              col1.length === 0
                ? '<div class="cc-empty-col">当前无待拍板审批或异常任务</div>'
                : col1
                    .map(
                      (item) => `
                  <article class="cc-card">
                    <div class="cc-card-meta">
                      <span class="cc-card-actor-row">
                        ${renderBotAvatar({ botName: item.source }, 'xs')}
                        <span class="cc-tag is-${item.tagTone}">${esc(item.tag)}</span>
                      </span>
                      <span class="cc-mono">${esc(formatHostName(item.hostLabel, item.environment))}</span>
                    </div>
                    <h3 class="cc-card-title">${esc(item.title)}</h3>
                    <p class="cc-card-sub cc-clamp-2">${esc(item.source)} · ${esc(item.subtitle)}</p>
                    <div class="cc-card-actions cc-card-actions-equal">
                      ${
                        item.secondaryAction
                          ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="${item.secondaryAction.action}" data-payload="${esc(JSON.stringify(item.secondaryAction.payload))}">${esc(item.secondaryAction.label)}</button>`
                          : ''
                      }
                      ${
                        item.primaryAction
                          ? `<button type="button" class="cc-btn cc-btn-xs ${item.tagTone === 'warning' ? 'cc-btn-primary' : ''}" data-action="${item.primaryAction.action}" data-payload="${esc(JSON.stringify(item.primaryAction.payload))}">${esc(item.primaryAction.label)}</button>`
                          : ''
                      }
                    </div>
                  </article>`
                    )
                    .join('')
            }
          </div>
        </div>

        <!-- Column 2: 进行中 -->
        <div class="cc-col">
          <div class="cc-col-head">
            <div class="cc-col-title-wrap">
              <span class="cc-dot is-success"></span>
              <h2 class="cc-col-title">进行中</h2>
            </div>
            <span class="cc-col-count">${col2.length}</span>
          </div>
          <div class="cc-col-list">
            ${
              col2.length === 0
                ? `<div class="cc-empty-col">${state.boardOnlyAlerts ? '已开启仅看异常筛选' : '当前没有后台运行中的任务'}</div>`
                : (state.boardLiveExpanded ? col2 : col2.slice(0, 8))
                    .map((item) => {
                      const canFocus = Boolean(item.task)
                      const canCancel = Boolean(item.task?.automationId && item.task?.runId)
                      const stalled = isItemStalled(item)
                      const subLine =
                        item.subtitle && item.source && item.source !== item.title
                          ? `${item.source} · ${item.subtitle}`
                          : item.subtitle || item.source || '后台执行中'
                      return `
                  <article class="cc-card">
                    <div class="cc-card-meta">
                      <span class="cc-card-actor-row">
                        ${
                          item.isBotSpawned !== false && (item.task?.botId || item.task?.botName) && item.kind !== 'terminal'
                            ? renderBotAvatar({ botId: item.task?.botId, botName: item.task?.botName || item.source }, 'xs')
                            : renderTaskIconTile(item.bgOrigin || item.kind, !stalled, 'sm')
                        }
                        ${
                          stalled
                            ? '<span class="cc-tag is-error">疑似卡死</span>'
                            : item.tagTone === 'success' || item.tagTone === 'primary'
                              ? `<span class="cc-tag is-${item.tagTone}">${esc(item.tag)}</span>`
                              : `<span class="cc-truncate">${esc(item.tag)} · ${esc(formatHostName(item.hostLabel, item.environment, true))}</span>`
                        }
                      </span>
                      <span class="cc-mono cc-live-inline" style="color:var(--${stalled ? 'error' : 'primary'});">${stalled ? ICONS.alert() : ICONS.spinner()}<span>${esc(item.elapsedText)}</span></span>
                    </div>
                    <h3 class="cc-card-title cc-clamp-2 ${item.kind === 'worktree_agent' || item.kind === 'terminal' ? 'cc-mono' : ''}" title="${esc(item.title)}">${esc(item.title)}</h3>
                    <p class="cc-card-sub cc-clamp-2">${esc(subLine)}</p>
                    <div class="cc-card-actions">
                      ${
                        canFocus
                          ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify(item.task))}">聚焦窗口</button>`
                          : ''
                      }
                      ${
                        canCancel
                          ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-danger" data-action="cancel-run" data-auto-id="${esc(item.task.automationId)}" data-run-id="${esc(item.task.runId)}" data-env="${esc(item.environment || '')}">停止</button>`
                          : ''
                      }
                      ${
                        item.todo
                          ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="todo-action" data-todo-id="${esc(item.todo.id)}" data-todo-act="done">标记完成</button>`
                          : ''
                      }
                    </div>
                  </article>`
                    })
                    .join('') +
                  (col2.length > 8
                    ? `<button type="button" class="cc-item-more-btn cc-num" data-action="toggle-board-live">${state.boardLiveExpanded ? '收起部分进行中任务' : `展开全部 ${col2.length} 项进行中任务`}</button>`
                    : '')
            }
          </div>
        </div>

        <!-- Column 3: 待办与 24h 排期 -->
        <div class="cc-col">
          <div class="cc-col-head">
            <div class="cc-col-title-wrap">
              <span class="cc-dot is-primary"></span>
              <h2 class="cc-col-title">待办与 24h 排期</h2>
            </div>
            <span class="cc-col-count">${col3.length}</span>
          </div>
          <div class="cc-col-list">
            ${
              col3.length === 0
                ? `<div class="cc-empty-col">${state.boardOnlyAlerts ? '已开启仅看异常筛选' : '暂无待办或即将触发的排期'}</div>`
                : col3
                    .map(
                      (item) => `
                  <article class="cc-card">
                    <div class="cc-card-meta">
                      <span class="cc-truncate">${esc(item.tag)} · ${esc(formatHostName(item.hostLabel, item.environment, true))}</span>
                      <span class="cc-mono">${esc(item.timeLabel)}</span>
                    </div>
                    <h3 class="cc-card-title cc-clamp-2" title="${esc(item.title)}">${esc(item.title)}</h3>
                    <p class="cc-card-sub cc-clamp-2">${esc(item.subtitle)}</p>
                    <div class="cc-card-actions">
                      ${
                        item.botItem
                          ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="inspect-item" data-payload="${esc(JSON.stringify({ uid: item.botItem.uid }))}">查看事项</button>`
                          : item.todo
                            ? `
                              <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="todo-action" data-todo-id="${esc(item.todo.id)}" data-todo-act="dispatch">立即开始</button>
                              <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="todo-action" data-todo-id="${esc(item.todo.id)}" data-todo-act="done">完成</button>
                              <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="todo-action" data-todo-id="${esc(item.todo.id)}" data-todo-act="delete" aria-label="删除待办">删除</button>`
                            : `
                              <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="run-auto" data-payload="${esc(JSON.stringify({ automationId: item.auto.id, environment: item.auto.environment }))}">立即运行</button>`
                      }
                    </div>
                  </article>`
                    )
                    .join('')
            }
          </div>
        </div>

        <!-- Column 4: 今日已完成 -->
        <div class="cc-col">
          <div class="cc-col-head">
            <div class="cc-col-title-wrap">
              <h2 class="cc-col-title">今日已完成</h2>
              <span class="cc-col-count">${col4.length}</span>
            </div>
            ${
              data.recentFinished.length > 0
                ? `<button type="button" class="cc-btn cc-btn-ghost cc-btn-sm" data-action="dismiss-all-recent">全部已读</button>`
                : ''
            }
          </div>
          ${
            col4.length === 0
              ? `<div class="cc-empty-col">${state.boardOnlyAlerts ? '已开启仅看异常筛选' : '今日尚无已完成记录'}</div>`
              : `<div class="cc-done-list">
                  ${col4
                    .slice(0, 10)
                    .map(
                      (item) => `
                    <button
                      type="button"
                      class="cc-done-row"
                      data-action="${item.itemUid ? 'inspect-item' : item.runId ? 'inspect-run' : item.focusPayload ? 'focus-task' : ''}"
                      data-payload="${esc(JSON.stringify(item.itemUid ? { uid: item.itemUid } : item.runId ? { runId: item.runId } : item.focusPayload || {}))}"
                    >
                      <div class="cc-card-meta">
                        <span class="cc-card-actor-row">
                          ${
                            item.kind === 'worktree_agent' || item.kind === 'terminal'
                              ? renderTaskIconTile(item.kind === 'terminal' ? 'terminal' : 'independent_agent', false, 'sm')
                              : renderBotAvatar({ botId: item.focusPayload?.botId, botName: item.actor }, 'xs')
                          }
                          <span class="cc-truncate">${esc(item.actor)} · ${esc(formatHostName(item.hostLabel, item.environment, true))}</span>
                        </span>
                        <span class="cc-mono">${esc(item.timeLabel)}</span>
                      </div>
                      <div class="cc-card-title" style="font-weight:500;">${esc(item.title)}</div>
                      <div class="cc-card-sub cc-mono">
                        ${
                          item.durationText
                            ? `耗时 ${esc(item.durationText)}`
                            : item.outcome === 'canceled'
                              ? '<span style="color:var(--on-surface-muted);">已取消</span>'
                              : `<span style="color:var(--${item.outcome === 'failed' ? 'error' : 'success'});">${item.outcome === 'failed' ? '异常结束' : '已完成'}</span>`
                        }
                      </div>
                    </button>`
                    )
                    .join('')}
                </div>`
          }
        </div>
      </div>
    </div>
  `
}

/**
 * Multi-Bot Collaboration & Background Branch Workflow Graph (3-Column DAG + Right Inspector)
 */
function renderDesktopWorkflow(data) {
  const allEdges = data.workflowEdges || []
  const filteredEdges = allEdges.filter((e) => {
    if (state.workflowFilter === 'active') return e.status === 'active' || e.status === 'waiting'
    if (state.workflowFilter === 'handoff') return e.kind === 'handoff'
    if (state.workflowFilter === 'worker') return e.kind === 'worker' || e.kind === 'automation'
    if (state.workflowFilter === 'independent') return e.kind === 'independent' || e.fromType === 'independent'
    return true
  })

  // Build deterministic Left -> Middle -> Right 3-column DAG topology
  const midBotIds = new Set(
    filteredEdges.filter((e) => e.toType === 'bot').map((e) => e.toId)
  )

  /** @type {Map<string, any>} */
  const col1Map = new Map()
  /** @type {Map<string, any>} */
  const col2Map = new Map()
  /** @type {Map<string, any>} */
  const col3Map = new Map()

  const ensureNode = (map, nodeId, info) => {
    let existing = map.get(nodeId)
    if (!existing) {
      existing = {
        nodeId,
        rawId: info.rawId,
        label: info.label,
        type: info.type,
        hostLabel: info.hostLabel,
        environment: info.environment,
        activeCount: 0,
        totalCount: 0,
        latestSub: info.sub || ''
      }
      map.set(nodeId, existing)
    }
    existing.totalCount += 1
    if (info.isActive) existing.activeCount += 1
    if (info.sub && !existing.latestSub) existing.latestSub = info.sub
    return existing
  }

  /** @type {Array<{ id: string, fromNodeId: string, toNodeId: string, kind: string, status: string, edge: any }>} */
  const visualEdges = []

  for (const e of filteredEdges) {
    const isActive = e.status === 'active' || e.status === 'waiting'
    let fromNodeId = ''
    let toNodeId = ''

    if (e.toType === 'bot') {
      // Bot -> Bot handoff always goes Col 1 -> Col 2
      fromNodeId = `src:${e.fromId}`
      toNodeId = `mid:${e.toId}`
      ensureNode(col1Map, fromNodeId, {
        rawId: e.fromId,
        label: e.fromLabel,
        type: e.fromType,
        hostLabel: e.hostLabel,
        environment: e.environment,
        isActive,
        sub: '发起交付'
      })
      ensureNode(col2Map, toNodeId, {
        rawId: e.toId,
        label: e.toLabel,
        type: 'bot',
        hostLabel: e.hostLabel,
        environment: e.environment,
        isActive,
        sub: e.title
      })
    } else {
      // Bot / Independent -> Worker / Worktree / Automation goes (Col 2 if Bot is receiver, else Col 1) -> Col 3
      const useMid = e.fromType === 'bot' && midBotIds.has(e.fromId)
      fromNodeId = useMid ? `mid:${e.fromId}` : `src:${e.fromId}`
      toNodeId = `dst:${e.toId}`
      ensureNode(useMid ? col2Map : col1Map, fromNodeId, {
        rawId: e.fromId,
        label: e.fromLabel,
        type: e.fromType,
        hostLabel: e.hostLabel,
        environment: e.environment,
        isActive,
        sub: e.fromType === 'independent' ? '非 Bot 独立入口' : '派发支线任务'
      })
      ensureNode(col3Map, toNodeId, {
        rawId: e.toId,
        label: e.toLabel,
        type: e.toType,
        hostLabel: e.hostLabel,
        environment: e.environment,
        isActive,
        sub: e.subtitle || e.title
      })
    }

    visualEdges.push({
      id: e.id,
      fromNodeId,
      toNodeId,
      kind: e.kind,
      status: e.status,
      edge: e
    })
  }

  const sortNodes = (list) =>
    list.sort((a, b) => {
      const aInd = a.type === 'independent' || a.type === 'worktree' ? 1 : 0
      const bInd = b.type === 'independent' || b.type === 'worktree' ? 1 : 0
      if (aInd !== bInd) return aInd - bInd
      if (b.activeCount !== a.activeCount) return b.activeCount - a.activeCount
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount
      return a.label.localeCompare(b.label, 'zh-Hans-CN')
    })

  const col1Nodes = sortNodes(Array.from(col1Map.values()))
  const col2Nodes = sortNodes(Array.from(col2Map.values()))
  const col3Nodes = sortNodes(Array.from(col3Map.values()))

  const allValidNodeIds = new Set([
    ...col1Nodes.map((n) => n.nodeId),
    ...col2Nodes.map((n) => n.nodeId),
    ...col3Nodes.map((n) => n.nodeId)
  ])
  const selectedId =
    state.selectedWorkflowNodeId && allValidNodeIds.has(state.selectedWorkflowNodeId)
      ? state.selectedWorkflowNodeId
      : null

  const connectedNodeIds = new Set()
  const highlightedEdgeIds = new Set()
  if (selectedId) {
    connectedNodeIds.add(selectedId)
    for (const ve of visualEdges) {
      if (ve.fromNodeId === selectedId || ve.toNodeId === selectedId) {
        connectedNodeIds.add(ve.fromNodeId)
        connectedNodeIds.add(ve.toNodeId)
        highlightedEdgeIds.add(ve.id)
      }
    }
  }

  const renderNodeButton = (node) => {
    const isSel = selectedId === node.nodeId
    const isConn = selectedId && !isSel && connectedNodeIds.has(node.nodeId)
    const isDim = selectedId && !connectedNodeIds.has(node.nodeId)
    const cls = [
      'cc-wf-node',
      node.activeCount > 0 ? 'is-active-node' : '',
      isSel ? 'is-selected' : '',
      isConn ? 'is-connected' : '',
      isDim ? 'is-dimmed' : ''
    ]
      .filter(Boolean)
      .join(' ')
    const visual =
      node.type === 'bot'
        ? renderBotAvatar({ botId: node.rawId, botName: node.label }, 'md')
        : renderTaskIconTile(
            node.type === 'worker' ? 'supervised_worker' : node.type === 'automation' ? 'automation' : 'independent_agent',
            node.activeCount > 0,
            'md'
          )
    return `
      <button
        type="button"
        class="${cls}"
        data-action="select-wf-node"
        data-wf-node-id="${esc(node.nodeId)}"
        aria-pressed="${isSel ? 'true' : 'false'}"
      >
        ${visual}
        <span class="cc-wf-node-body">
          <span class="cc-wf-node-title">${esc(node.label)}</span>
          <span class="cc-wf-node-sub">${esc(node.activeCount > 0 ? `${node.activeCount} 项进行中 · ${formatHostName(node.hostLabel, node.environment, true)}` : `${node.latestSub || formatHostName(node.hostLabel, node.environment, true)}`)}</span>
        </span>
        <span class="cc-wf-node-count cc-live-inline">${node.activeCount > 0 ? ICONS.spinner() : ''}<span>${node.totalCount}</span></span>
      </button>`
  }

  const inspectorEdges = (
    selectedId ? visualEdges.filter((ve) => highlightedEdgeIds.has(ve.id)) : visualEdges
  )
    .map((ve) => ve.edge)
    .slice(0, 24)

  const selectedNodeLabel =
    col1Map.get(selectedId)?.label ||
    col2Map.get(selectedId)?.label ||
    col3Map.get(selectedId)?.label ||
    null

  const svgDescriptors = visualEdges.map((ve) => ({
    id: ve.id,
    from: ve.fromNodeId,
    to: ve.toNodeId,
    kind: ve.kind,
    status: ve.status,
    highlighted: selectedId ? highlightedEdgeIds.has(ve.id) : false,
    dimmed: selectedId ? !highlightedEdgeIds.has(ve.id) : false
  }))

  const handoffTotal = allEdges.filter((e) => e.kind === 'handoff').length
  const workerTotal = allEdges.filter((e) => e.kind === 'worker' || e.kind === 'automation').length
  const indTotal = allEdges.filter((e) => e.kind === 'independent' || e.fromType === 'independent').length

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="cc-wf-toolbar">
        <div class="cc-wf-legend" aria-label="连线图例">
          <span class="cc-wf-legend-item"><span class="cc-wf-line-swatch is-active"></span><span>执行中流转</span></span>
          <span class="cc-wf-legend-item"><span class="cc-wf-line-swatch is-handoff"></span><span>Bot 互相交付 (${handoffTotal})</span></span>
          <span class="cc-wf-legend-item"><span class="cc-wf-line-swatch is-done"></span><span>后台支线 (${workerTotal}) / 非 Bot 独立 (${indTotal})</span></span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="open-bg-jobs">
            ${ICONS.layers()}
            <span>查看全部后台任务 (${data.backgroundJobs.length})</span>
          </button>
        </div>
      </div>

      ${
        filteredEdges.length === 0
          ? `<div class="cc-panel" style="padding:36px;text-align:center;color:var(--on-surface-muted);">
               当前筛选条件下暂无协同交付或后台支线记录。切换上方筛选或等待 Bot 派发协作任务后会自动呈现流向图。
             </div>`
          : `
        <div class="cc-wf-shell">
          <div class="cc-wf-main">
            <div class="cc-wf-canvas">
              <div class="cc-wf-stage" data-wf-stage="true" data-wf-edges="${esc(JSON.stringify(svgDescriptors))}">
                <svg class="cc-wf-svg" data-wf-svg="true" aria-hidden="true"></svg>
                <div class="cc-wf-columns">
                  <div class="cc-wf-col">
                    <div class="cc-wf-col-head">
                      <h2 class="cc-wf-col-title">发起方 · 主理人 / 独立入口</h2>
                      <span class="cc-col-count">${col1Nodes.length}</span>
                    </div>
                    ${
                      col1Nodes.length === 0
                        ? '<div class="cc-empty-col">无发起节点</div>'
                        : col1Nodes.map(renderNodeButton).join('')
                    }
                  </div>

                  <div class="cc-wf-col">
                    <div class="cc-wf-col-head">
                      <h2 class="cc-wf-col-title">协作承接 Bot</h2>
                      <span class="cc-col-count">${col2Nodes.length}</span>
                    </div>
                    ${
                      col2Nodes.length === 0
                        ? '<div class="cc-empty-col">当前筛选无 Bot 互交承接</div>'
                        : col2Nodes.map(renderNodeButton).join('')
                    }
                  </div>

                  <div class="cc-wf-col">
                    <div class="cc-wf-col-head">
                      <h2 class="cc-wf-col-title">后台支线 · Worker / 独立任务</h2>
                      <span class="cc-col-count">${col3Nodes.length}</span>
                    </div>
                    ${
                      col3Nodes.length === 0
                        ? '<div class="cc-empty-col">当前筛选无后台支线任务</div>'
                        : col3Nodes.map(renderNodeButton).join('')
                    }
                  </div>
                </div>
              </div>
            </div>
          </div>

          <aside class="cc-wf-inspector" aria-label="交付链路明细">
            <div class="cc-wf-inspector-head">
              <div style="min-width:0;">
                <h2 class="cc-panel-title">${selectedNodeLabel ? `${esc(selectedNodeLabel)} 关联链路` : '全量流向明细'}</h2>
                <div class="cc-panel-sub">点击左侧任意节点可高亮过滤上下游 (${inspectorEdges.length})</div>
              </div>
              ${
                selectedId
                  ? '<button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="clear-wf-node">全部</button>'
                  : ''
              }
            </div>
            <div class="cc-wf-inspector-body">
              ${inspectorEdges
                .map((e) => {
                  const statusTone =
                    e.status === 'active'
                      ? 'primary'
                      : e.status === 'waiting'
                        ? 'warning'
                        : e.status === 'failed'
                          ? 'error'
                          : 'success'
                  const statusText =
                    e.status === 'active'
                      ? '执行中'
                      : e.status === 'waiting'
                        ? '待拍板'
                        : e.status === 'failed'
                          ? '异常'
                          : '已完成'
                  const kindText =
                    e.kind === 'handoff'
                      ? 'Bot 互交'
                      : e.kind === 'independent'
                        ? '非 Bot 独立'
                        : e.kind === 'automation'
                          ? '定时触发'
                          : '支线 Worker'
                  const matchedItem =
                    e.itemNumber != null
                      ? (data.botItems || []).find((it) => it.number === e.itemNumber)
                      : null
                  const canOpenChat = Boolean(e.chatSessionId && (e.toType === 'bot' || e.fromType === 'bot'))
                  const targetBotId = e.toType === 'bot' ? e.toId : e.fromType === 'bot' ? e.fromId : null
                  const targetBotName = e.toType === 'bot' ? e.toLabel : e.fromType === 'bot' ? e.fromLabel : null
                  const canFocus = Boolean(e.worktreeId || e.terminalHandle)
                  return `
                    <article class="cc-wf-edge-card">
                      <div class="cc-wf-edge-route" title="${esc(`${e.fromLabel} → ${e.toLabel}`)}">
                        <span class="cc-truncate">${esc(e.fromLabel)}</span>
                        <span class="cc-wf-edge-arrow">${ICONS.arrowRight()}</span>
                        <span class="cc-truncate">${esc(e.toLabel)}</span>
                      </div>
                      <div class="cc-wf-edge-meta">
                        <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;">
                          <span class="cc-tag is-${statusTone}">${e.status === 'active' ? ICONS.spinner() : ''}<span>${statusText}</span></span>
                          <span class="cc-tag">${kindText}</span>
                          ${e.itemNumber != null ? `<span class="cc-item-num">#${e.itemNumber}</span>` : ''}
                        </span>
                        <span class="cc-mono" style="font-size:11px;color:var(--on-surface-muted);white-space:nowrap;flex-shrink:0;">${esc(formatHostName(e.hostLabel, e.environment, true))} · ${formatRelTime(e.updatedAtMs)}</span>
                      </div>
                      <div class="cc-card-title cc-clamp-2" style="font-size:12.5px;">${esc(e.title)}</div>
                      ${e.subtitle ? `<div class="cc-card-sub cc-clamp-2">${esc(e.subtitle)}</div>` : ''}
                      <div class="cc-card-actions">
                        ${
                          canOpenChat && targetBotId
                            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: targetBotId, botName: targetBotName, chatSessionId: e.chatSessionId, worktreeId: e.worktreeId, environment: e.environment }))}">打开会话</button>`
                            : ''
                        }
                        ${
                          canFocus
                            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify({ worktreeId: e.worktreeId, terminalHandle: e.terminalHandle, environment: e.environment }))}">聚焦工作区</button>`
                            : ''
                        }
                        ${
                          e.dispatchId || e.terminalHandle
                            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="read-job-log" data-payload="${esc(JSON.stringify({ dispatchId: e.dispatchId, terminalHandle: e.terminalHandle, title: e.title, environment: e.environment, worktreeId: e.worktreeId, isRetained: e.status === 'waiting' && Boolean(e.dispatchId) }))}">日志</button>`
                            : ''
                        }
                        ${
                          matchedItem
                            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="inspect-item" data-payload="${esc(JSON.stringify({ uid: matchedItem.uid }))}">事项 #${matchedItem.number}</button>`
                            : ''
                        }
                      </div>
                    </article>`
                })
                .join('')}
            </div>
          </aside>
        </div>`
      }
    </div>
  `
}

/**
 * Draw crisp cubic Bezier SVG connectors between rendered DAG nodes in the Workflow Graph.
 */
function drawWorkflowSvgEdges() {
  if (!isDesktopLayout() || state.tab !== 'workflow') return
  const stage = document.querySelector('[data-wf-stage="true"]')
  const svg = stage ? stage.querySelector('[data-wf-svg="true"]') : null
  if (!(stage instanceof HTMLElement) || !(svg instanceof SVGSVGElement)) return

  let edges = []
  try {
    edges = JSON.parse(stage.dataset.wfEdges || '[]')
  } catch {
    edges = []
  }
  if (!Array.isArray(edges) || edges.length === 0) {
    svg.innerHTML = ''
    return
  }

  const stageRect = stage.getBoundingClientRect()
  /** @type {Map<string, DOMRect>} */
  const rectMap = new Map()
  let col2Bottom = 0
  let col2HasNodes = false
  stage.querySelectorAll('[data-wf-node-id]').forEach((el) => {
    const id = el.getAttribute('data-wf-node-id')
    if (!id) return
    const rect = el.getBoundingClientRect()
    rectMap.set(id, rect)
    if (id.startsWith('mid:')) {
      col2HasNodes = true
      col2Bottom = Math.max(col2Bottom, rect.bottom - stageRect.top)
    }
  })

  const hasLongSpan = col2HasNodes && edges.some((e) => String(e.from).startsWith('src:') && String(e.to).startsWith('dst:'))
  const w = Math.max(1, Math.ceil(stage.scrollWidth || stageRect.width))
  const h = Math.max(1, Math.ceil((stage.scrollHeight || stageRect.height) + (hasLongSpan ? 26 : 4)))
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
  svg.setAttribute('width', String(w))
  svg.setAttribute('height', String(h))

  // Group parallel edges between the same (from, to) pair so overlapping paths fan out subtly
  /** @type {Map<string, number>} */
  const pairTotals = new Map()
  for (const e of edges) {
    const k = `${e.from}=>${e.to}`
    pairTotals.set(k, (pairTotals.get(k) || 0) + 1)
  }
  /** @type {Map<string, number>} */
  const pairSeen = new Map()

  const defs = `
    <defs>
      <marker id="wf-arrow-primary" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 1 2 L 9 5 L 1 8 z" fill="var(--primary)" />
      </marker>
      <marker id="wf-arrow-success" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 1 2 L 9 5 L 1 8 z" fill="var(--success)" />
      </marker>
      <marker id="wf-arrow-warning" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 1 2 L 9 5 L 1 8 z" fill="var(--warning)" />
      </marker>
      <marker id="wf-arrow-error" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 1 2 L 9 5 L 1 8 z" fill="var(--error)" />
      </marker>
      <marker id="wf-arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 1 2 L 9 5 L 1 8 z" fill="var(--outline)" />
      </marker>
    </defs>`

  let longSpanIdx = 0
  const paths = []
  for (const e of edges) {
    const r1 = rectMap.get(e.from)
    const r2 = rectMap.get(e.to)
    if (!r1 || !r2) continue

    const pairKey = `${e.from}=>${e.to}`
    const total = pairTotals.get(pairKey) || 1
    const idx = pairSeen.get(pairKey) || 0
    pairSeen.set(pairKey, idx + 1)
    const spread = total > 1 ? (idx - (total - 1) / 2) * 8 : 0

    const x1 = r1.right - stageRect.left + 2
    const y1 = r1.top - stageRect.top + r1.height / 2 + spread * 0.45
    const x2 = r2.left - stageRect.left - 3
    const y2 = r2.top - stageRect.top + r2.height / 2 + spread * 0.45
    const isLongSpan = col2HasNodes && String(e.from).startsWith('src:') && String(e.to).startsWith('dst:')

    let d = ''
    if (isLongSpan) {
      // Route Col 1 -> Col 3 along a clean rounded underpass channel below Col 2 so it never crosses middle cards
      const laneY = Math.max(col2Bottom + 18, Math.max(y1, y2) + 26) + longSpanIdx * 12
      longSpanIdx += 1
      const g1 = x1 + 24
      const g2 = x2 - 24
      const r = 10
      d = [
        `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
        `L ${(g1 - r).toFixed(1)} ${y1.toFixed(1)}`,
        `Q ${g1.toFixed(1)} ${y1.toFixed(1)} ${g1.toFixed(1)} ${(y1 + r).toFixed(1)}`,
        `L ${g1.toFixed(1)} ${(laneY - r).toFixed(1)}`,
        `Q ${g1.toFixed(1)} ${laneY.toFixed(1)} ${(g1 + r).toFixed(1)} ${laneY.toFixed(1)}`,
        `L ${(g2 - r).toFixed(1)} ${laneY.toFixed(1)}`,
        `Q ${g2.toFixed(1)} ${laneY.toFixed(1)} ${g2.toFixed(1)} ${(laneY - r).toFixed(1)}`,
        `L ${g2.toFixed(1)} ${(y2 + r).toFixed(1)}`,
        `Q ${g2.toFixed(1)} ${y2.toFixed(1)} ${(g2 + r).toFixed(1)} ${y2.toFixed(1)}`,
        `L ${x2.toFixed(1)} ${y2.toFixed(1)}`
      ].join(' ')
    } else {
      const dx = Math.max(36, (x2 - x1) * 0.45)
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
    }
    const cls = ['cc-wf-edge-path']
    let marker = 'wf-arrow-muted'
    if (e.status === 'active') {
      cls.push('is-active')
      marker = 'wf-arrow-primary'
    } else if (e.status === 'waiting') {
      cls.push('is-waiting')
      marker = 'wf-arrow-warning'
    } else if (e.status === 'failed') {
      cls.push('is-failed')
      marker = 'wf-arrow-error'
    } else if (e.kind === 'handoff') {
      cls.push('is-handoff')
      marker = 'wf-arrow-success'
    }
    if (e.highlighted) cls.push('is-highlighted')
    if (e.dimmed) cls.push('is-dimmed')

    paths.push(`<path class="${cls.join(' ')}" d="${d}" marker-end="url(#${marker})" />`)
  }

  const neededBottom = longSpanIdx > 0 ? Math.max(32, 24 + longSpanIdx * 14) : 4
  stage.style.paddingBottom = `${neededBottom}px`
  const finalH = Math.max(h, Math.ceil(col2Bottom + 28 + longSpanIdx * 14))
  svg.setAttribute('viewBox', `0 0 ${w} ${finalH}`)
  svg.setAttribute('height', String(finalH))
  svg.innerHTML = defs + paths.join('')
}

/**
 * Bot Items View (Desktop & Companion shared renderer — mirrors Orca's native Bot 事项 list:
 * Needs You / Working / Waiting + collapsible Closed list with #number, green check / gray slash icons)
 */
function renderBotItemRow(item, compact = false) {
  const isClosed = item.status === 'done' || item.status === 'canceled'
  const statusIcon =
    item.status === 'done'
      ? ICONS.checkCircle()
      : item.status === 'canceled'
        ? ICONS.slashCircle()
        : item.status === 'needs_you'
          ? '<span class="cc-dot is-warning"></span>'
          : item.status === 'working'
            ? '<span class="cc-dot is-success"></span>'
            : '<span class="cc-dot is-primary"></span>'
  const statusTag =
    item.status === 'needs_you'
      ? '<span class="cc-tag is-warning">需要你</span>'
      : item.status === 'working'
        ? '<span class="cc-tag is-success">进行中</span>'
        : item.status === 'waiting'
          ? '<span class="cc-tag">等待中</span>'
          : item.status === 'planned'
            ? '<span class="cc-tag">计划中</span>'
            : ''
  const timeText = formatRelTime(item.closedAtMs || item.lastActivityAtMs)
  return `
    <button
      type="button"
      class="cc-item-row ${isClosed ? 'is-closed' : ''}"
      data-action="inspect-item"
      data-payload="${esc(JSON.stringify({ uid: item.uid }))}"
    >
      <span class="cc-item-row-left">
        ${statusIcon}
        <span class="cc-item-num">#${item.number}</span>
        <span class="cc-item-title">${esc(item.title)}</span>
      </span>
      <span class="cc-item-row-right">
        ${!compact ? statusTag : ''}
        ${!compact && state.itemBotFilter === 'all' ? `<span class="cc-card-actor-row">${renderBotAvatar({ botId: item.botId, botName: item.botName }, 'xs')}<span class="cc-item-bot">${esc(item.botName)}</span></span>` : renderBotAvatar({ botId: item.botId, botName: item.botName }, 'xs')}
        <span class="cc-item-time">${esc(timeText)}</span>
      </span>
    </button>`
}

function getFilteredBotItems(data) {
  const all = data.botItems || []
  return all.filter((it) => {
    if (state.itemBotFilter !== 'all' && it.botId !== state.itemBotFilter && it.botName !== state.itemBotFilter) {
      return false
    }
    if (state.itemStatusFilter === 'open') return it.status !== 'done' && it.status !== 'canceled'
    if (state.itemStatusFilter === 'needs_you') return it.status === 'needs_you'
    if (state.itemStatusFilter === 'closed') return it.status === 'done' || it.status === 'canceled'
    return true
  })
}

function renderDesktopItems(data) {
  const botMap = new Map()
  for (const it of data.botItems || []) {
    const key = it.botId || it.botName
    if (!botMap.has(key)) botMap.set(key, { key, name: it.botName, count: 0 })
    botMap.get(key).count++
  }
  const botChoices = Array.from(botMap.values()).sort((a, b) => b.count - a.count)

  const filtered = getFilteredBotItems(data)
  const openList = filtered.filter((it) => it.status !== 'done' && it.status !== 'canceled')
  const closedList = filtered.filter((it) => it.status === 'done' || it.status === 'canceled')
  const visibleClosed = state.itemsClosedExpanded ? closedList : closedList.slice(0, 12)
  const remainingClosed = Math.max(0, closedList.length - visibleClosed.length)

  return `
    <div style="display:flex;flex-direction:column;gap:16px;">
      <div class="cc-filter-bar">
        <div class="cc-filter-groups">
          ${renderCustomSelect({
            id: 'item-bot-desktop',
            kind: 'item-bot',
            value: state.itemBotFilter,
            ariaLabel: '按 Bot 筛选事项',
            placement: 'bottom',
            align: 'left',
            variant: 'field',
            options: [
              { value: 'all', label: '全部 Bot', meta: String(data.botItems.length) },
              ...botChoices.map((b) => ({
                value: b.key,
                label: b.name,
                meta: String(b.count)
              }))
            ]
          })}
        </div>
        <button type="button" class="cc-btn cc-btn-primary cc-btn-sm" data-action="switch-tab" data-tab="board">
          ${ICONS.plus()}
          <span>派发新任务</span>
        </button>
      </div>

      ${
        state.itemStatusFilter !== 'closed'
          ? `
        <section class="cc-item-section" aria-label="推进中的事项">
          <div class="cc-col-head">
            <div class="cc-col-title-wrap">
              <span class="cc-dot ${openList.some((i) => i.status === 'needs_you') ? 'is-warning' : 'is-success'}"></span>
              <h2 class="cc-col-title">需要你与推进中</h2>
            </div>
            <span class="cc-col-count">${openList.length}</span>
          </div>
          ${
            openList.length === 0
              ? '<div class="cc-empty-col">暂无事项需要你或正在推进</div>'
              : `<div class="cc-item-list">${openList.map((it) => renderBotItemRow(it, false)).join('')}</div>`
          }
        </section>`
          : ''
      }

      ${
        state.itemStatusFilter !== 'open'
          ? `
        <section class="cc-item-section" aria-label="已关闭的事项">
          <button type="button" class="cc-item-group-toggle" data-action="toggle-items-closed-collapse">
            <span>已关闭 (${closedList.length})</span>
            ${ICONS.chevronRight(!state.itemsClosedCollapsed)}
          </button>
          ${
            state.itemsClosedCollapsed
              ? ''
              : closedList.length === 0
                ? '<div class="cc-empty-col">暂无已关闭事项记录</div>'
                : `<div class="cc-item-list">
                    ${visibleClosed.map((it) => renderBotItemRow(it, false)).join('')}
                    ${
                      remainingClosed > 0
                        ? `<button type="button" class="cc-item-more-btn" data-action="toggle-items-closed-expand">再显示 ${remainingClosed} 项</button>`
                        : state.itemsClosedExpanded && closedList.length > 12
                          ? `<button type="button" class="cc-item-more-btn" data-action="toggle-items-closed-expand">收起部分已关闭事项</button>`
                          : ''
                    }
                  </div>`
          }
        </section>`
          : ''
      }
    </div>
  `
}

function renderCompanionItems(data) {
  const botMap = new Map()
  for (const it of data.botItems || []) {
    const key = it.botId || it.botName
    if (!botMap.has(key)) botMap.set(key, { key, name: it.botName, count: 0 })
    botMap.get(key).count++
  }
  const botChoices = Array.from(botMap.values()).sort((a, b) => b.count - a.count)

  const filtered = getFilteredBotItems(data)
  const openList = filtered.filter((it) => it.status !== 'done' && it.status !== 'canceled')
  const closedList = filtered.filter((it) => it.status === 'done' || it.status === 'canceled')
  const visibleClosed = state.itemsClosedExpanded ? closedList : closedList.slice(0, 6)
  const remainingClosed = Math.max(0, closedList.length - visibleClosed.length)

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        ${renderCustomSelect({
          id: 'item-bot-comp',
          kind: 'item-bot',
          value: state.itemBotFilter,
          ariaLabel: '按 Bot 筛选事项',
          placement: 'bottom',
          align: 'left',
          variant: 'field',
          fullWidth: true,
          options: [
            { value: 'all', label: '全部 Bot 事项', meta: String(data.botItems.length) },
            ...botChoices.map((b) => ({
              value: b.key,
              label: b.name,
              meta: String(b.count)
            }))
          ]
        })}
      </div>

      <section class="cc-item-section" aria-label="需要你与推进中">
        <div class="cc-comp-sec-head">
          <h2 class="cc-comp-sec-title">需要你与推进中</h2>
          <span class="cc-col-count">${openList.length}</span>
        </div>
        ${
          openList.length === 0
            ? '<div class="cc-empty-col">暂无事项需要你</div>'
            : `<div class="cc-item-list">${openList.map((it) => renderBotItemRow(it, true)).join('')}</div>`
        }
      </section>

      <section class="cc-item-section" aria-label="已关闭事项">
        <button type="button" class="cc-item-group-toggle" data-action="toggle-items-closed-collapse">
          <span>已关闭 (${closedList.length})</span>
          ${ICONS.chevronRight(!state.itemsClosedCollapsed)}
        </button>
        ${
          state.itemsClosedCollapsed
            ? ''
            : closedList.length === 0
              ? '<div class="cc-empty-col">暂无已关闭事项</div>'
              : `<div class="cc-item-list">
                  ${visibleClosed.map((it) => renderBotItemRow(it, true)).join('')}
                  ${
                    remainingClosed > 0
                      ? `<button type="button" class="cc-item-more-btn" data-action="toggle-items-closed-expand">再显示 ${remainingClosed} 项</button>`
                      : state.itemsClosedExpanded && closedList.length > 6
                        ? `<button type="button" class="cc-item-more-btn" data-action="toggle-items-closed-expand">收起</button>`
                        : ''
                  }
                </div>`
        }
      </section>
    </div>
  `
}

/**
 * Ops & Cost Center View (#panel-ops):
 * - Stalled/Zombie Task Watchdog with one-click log inspection & kill
 * - Game Mode / Windows GPU Yield & One-Click Restore
 * - Cross-Host Quota & Metered API vs Subscription Cost Heatmap
 * - High-Burn Automations + Bulk Retained Terminal Cleanup
 */
function renderDesktopOps(data) {
  const cm = data.costMetrics
  const gm = data.gameMode
  const gpu = state.snapshot?.gpuStatus
  const maxBotRuns = Math.max(1, ...(cm.topBots || []).map((b) => b.realRuns7d || 0))
  const hasCriticalStall = data.stalledTasks.some((s) => s.severity === 'critical')

  return `
    <div style="display:flex;flex-direction:column;gap:16px;">
      ${
        data.stalledTasks.length > 0
          ? `
        <section class="cc-stalled-strip ${hasCriticalStall ? '' : 'is-warn-only'}" aria-label="疑似卡死与超时任务告警">
          <div class="cc-stalled-head">
            <span style="display:inline-flex;align-items:center;gap:6px;">
              ${ICONS.alert()}
              <span>检测到 ${data.stalledTasks.length} 项长时运行或疑似卡死任务（建议核查日志或一键止损）</span>
            </span>
          </div>
          ${data.stalledTasks
            .map((st) => {
              const canKill = Boolean((st.automationId && st.runId) || st.dispatchId || st.terminalHandle)
              const canLog = Boolean(st.dispatchId || st.terminalHandle || st.runId)
              return `
                <div class="cc-stalled-row">
                  <div class="cc-stalled-main">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span class="cc-tag is-${st.severity === 'critical' ? 'error' : 'warning'}">${st.severity === 'critical' ? '疑似卡死' : '长时静默'}</span>
                      <span class="cc-card-title" style="font-size:12.5px;">${esc(st.title)}</span>
                      <span class="cc-mono" style="font-size:11.5px;color:var(--on-surface-muted);">${esc(formatHostName(st.hostLabel, st.environment))}${st.botName ? ` · ${esc(st.botName)}` : ''}</span>
                    </div>
                    <div class="cc-card-sub">${esc(st.reason)}</div>
                  </div>
                  <div class="cc-row-actions">
                    ${
                      canLog
                        ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="read-job-log" data-payload="${esc(JSON.stringify({ dispatchId: st.dispatchId, terminalHandle: st.terminalHandle, runId: st.runId, title: st.title, environment: st.environment, worktreeId: st.worktreeId }))}">尾部日志</button>`
                        : ''
                    }
                    ${
                      canKill
                        ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-danger" data-action="kill-stalled" data-payload="${esc(JSON.stringify(st))}">强制停止</button>`
                        : `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify(st))}">去排查</button>`
                    }
                    <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="dismiss-stalled" data-payload="${esc(JSON.stringify({ id: st.id }))}">忽略</button>
                  </div>
                </div>`
            })
            .join('')}
        </section>`
          : ''
      }

      <!-- Game Mode & Remote GPU Yield Banner -->
      <div class="cc-panel">
        <div class="cc-panel-head">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            ${ICONS.gamepad()}
            <div>
              <h2 class="cc-panel-title">Windows 算力礼让与游戏模式</h2>
              <div class="cc-panel-sub">
                ${
                  gm.active
                    ? `已开启礼让（${formatRelTime(gm.activatedAtMs)}）：已暂停 ${gm.pausedAutomations.length} 项 Windows 定时任务${gm.lastUnloadMessage ? `，${gm.lastUnloadMessage}` : ''}`
                    : gpu && gpu.online
                      ? `${gpu.gpuName} 在线：显存占用 ${(gpu.vramUsedMb / 1024).toFixed(1)} / ${(gpu.vramTotalMb / 1024).toFixed(1)} GB（空闲 ${(gpu.vramFreeMb / 1024).toFixed(1)} GB）`
                      : '一键卸载 Windows GPU Hub 常驻模型显存并暂停 Windows 非紧急定时任务，打完游戏一键恢复'
                }
              </div>
            </div>
          </div>
          <button
            type="button"
            class="cc-btn cc-btn-sm ${gm.active ? 'cc-btn-primary' : 'cc-btn-subtle'}"
            data-action="toggle-game-mode"
            data-enable="${gm.active ? 'false' : 'true'}"
            ${state.gameModeBusy ? 'disabled' : ''}
          >${state.gameModeBusy ? '执行中…' : gm.active ? '退出游戏模式并恢复' : '开启游戏模式'}</button>
        </div>
      </div>

      <!-- Top 4 Flat Cost & Quota KPI Cards -->
      <div class="cc-kpi-grid">
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">近 7 日真实唤醒</div>
            <div class="cc-kpi-val">${cm.realRuns7d}<span class="cc-unit">次</span></div>
          </div>
          <span class="cc-panel-sub cc-mono">24h: ${cm.realRuns24h}</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">GPT / API 按量触发</div>
            <div class="cc-kpi-val" style="${cm.apiMeteredRuns7d > 0 ? 'color:var(--warning);' : ''}">${cm.apiMeteredRuns7d}<span class="cc-unit">次</span></div>
          </div>
          <span class="cc-panel-sub cc-mono">24h: ${cm.apiMeteredRuns24h}</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">Gemini 订阅触发</div>
            <div class="cc-kpi-val">${cm.subscriptionRuns7d}<span class="cc-unit">次</span></div>
          </div>
          <span class="cc-panel-sub cc-mono">24h: ${cm.subscriptionRuns24h}</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">0-Token Precheck 省流</div>
            <div class="cc-kpi-val is-success">${cm.skippedSaves7d}<span class="cc-unit">次</span></div>
          </div>
          <span class="cc-panel-sub cc-mono">均耗 ${formatDuration(cm.avgDurationMs7d)}</span>
        </div>
      </div>

      <!-- Dual-Column Heatmap: Left = Bot Quota Ranking, Right = High-Burn Automations + Retained Terminals -->
      <div class="cc-ops-grid">
        <div class="cc-panel">
          <div class="cc-panel-head">
            <h2 class="cc-panel-title">Bot 额度与耗时热力排行（近 7 日）</h2>
            <span class="cc-panel-sub">橙条为按量 API，蓝条为订阅额度</span>
          </div>
          ${
            (cm.topBots || []).length === 0
              ? '<div style="padding:24px;text-align:center;color:var(--on-surface-muted);font-size:12px;">暂无 7 日统计数据</div>'
              : `<div class="cc-heat-list">
                  ${cm.topBots
                    .map((b) => {
                      const pct = Math.max(4, Math.round(((b.realRuns7d || 0) / maxBotRuns) * 100))
                      const isMetered = b.billingTier === 'api_metered'
                      return `
                        <div class="cc-heat-row">
                          <div class="cc-heat-top">
                            <div class="cc-heat-left">
                              ${renderBotAvatar({ botId: b.botId, botName: b.botName }, 'sm')}
                              <span class="cc-card-title cc-truncate" style="font-size:12.5px;">${esc(b.botName)}</span>
                              <span class="cc-tag ${isMetered ? 'is-warning' : ''}">${isMetered ? '按量 API' : '订阅额度'}</span>
                              <span class="cc-mono" style="font-size:11px;color:var(--on-surface-muted);">${esc(b.modelLabel || '')}</span>
                            </div>
                            <span class="cc-mono" style="font-size:12px;color:var(--on-surface);flex-shrink:0;">
                              ${b.realRuns7d} 次${b.avgDurationMs ? ` · 均 ${formatDuration(b.avgDurationMs)}` : ''}${b.skippedRuns7d > 0 ? ` · 省 ${b.skippedRuns7d}` : ''}
                            </span>
                          </div>
                          <div class="cc-heat-bar-track">
                            <div class="cc-heat-bar-fill ${isMetered ? 'is-metered' : ''}" style="width:${pct}%;"></div>
                          </div>
                        </div>`
                    })
                    .join('')}
                </div>`
          }
        </div>

        <div style="display:flex;flex-direction:column;gap:14px;">
          <div class="cc-panel">
            <div class="cc-panel-head">
              <h2 class="cc-panel-title">高耗自动化 Top 排行</h2>
              <span class="cc-panel-sub">按 7 日实跑与单次耗时排序</span>
            </div>
            ${
              (cm.topAutomations || []).length === 0
                ? '<div style="padding:24px;text-align:center;color:var(--on-surface-muted);font-size:12px;">近 7 日暂无高频自动化消耗记录</div>'
                : `<div class="cc-heat-list">
                    ${cm.topAutomations
                      .map((a) => {
                        const isMetered = a.billingTier === 'api_metered'
                        return `
                          <div class="cc-auto-row" style="padding:10px 14px;">
                            <div class="cc-auto-info" style="flex:1;">
                              <div class="cc-auto-head">
                                <span class="cc-card-title" style="font-size:12.5px;">${esc(a.automationName)}</span>
                                ${isMetered ? '<span class="cc-tag is-warning">按量 API</span>' : ''}
                                ${!a.hasPrecheck && a.realRuns7d >= 5 ? '<span class="cc-tag">建议加 Precheck</span>' : ''}
                              </div>
                              <div class="cc-card-sub cc-mono">${esc(formatHostName(a.hostLabel, a.environment))} / ${esc(a.botName)} — 实跑 ${a.realRuns7d} 次${a.avgDurationMs ? `，均 ${formatDuration(a.avgDurationMs)}` : ''}${a.skippedRuns7d > 0 ? `，省 ${a.skippedRuns7d} 次` : ''}</div>
                            </div>
                          </div>`
                      })
                      .join('')}
                  </div>`
            }
          </div>

          <div class="cc-panel">
            <div class="cc-panel-head">
              <div>
                <h2 class="cc-panel-title">受管 Worker 保留终端回收</h2>
                <div class="cc-panel-sub">已结束但仍保持终端占用的支线 Worker：${data.retainedWorkerCount} 个</div>
              </div>
              <button
                type="button"
                class="cc-btn cc-btn-xs ${data.retainedWorkerCount > 0 ? 'cc-btn-primary' : 'cc-btn-subtle'}"
                data-action="release-all-retained"
                ${data.retainedWorkerCount === 0 || state.releaseBusy ? 'disabled' : ''}
              >${state.releaseBusy ? '释放中…' : '一键释放全部'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
}

/**
 * Full Background Jobs Panel (Bot-spawned workers + Non-Bot independent worktree agents & terminals)
 */
function renderDesktopBackgroundJobs(data) {
  const allJobs = data.backgroundJobs || []
  const indJobs = allJobs.filter((j) => !j.isBotSpawned)
  const botJobs = allJobs.filter((j) => j.isBotSpawned)
  const runJobs = allJobs.filter((j) => j.status === 'running' || j.status === 'attention')
  const retainedCount = allJobs.filter((j) => j.origin === 'supervised_worker' && j.status === 'retained').length

  const filtered = allJobs.filter((j) => {
    if (state.bgJobFilter === 'independent') return !j.isBotSpawned
    if (state.bgJobFilter === 'bot') return j.isBotSpawned
    if (state.bgJobFilter === 'running') return j.status === 'running' || j.status === 'attention'
    return true
  })

  const liveFiltered = filtered.filter((j) => j.status === 'running' || j.status === 'attention')
  const settledFiltered = filtered.filter((j) => j.status !== 'running' && j.status !== 'attention')

  const renderJobRow = (job) => {
    const originText =
      job.origin === 'independent_agent'
        ? '非 Bot 独立会话'
        : job.origin === 'bot_subtask'
          ? 'Bot 互交任务'
          : job.origin === 'terminal'
            ? '非 Bot 后台终端'
            : job.origin === 'automation'
              ? '定时自动化'
              : job.isBotSpawned
                ? 'Bot 派发支线'
                : '非 Bot 受管 Worker'
    const statusMap = {
      running: { text: '运行中', tone: 'primary' },
      attention: { text: '待拍板', tone: 'warning' },
      retained: { text: '保留终端', tone: 'neutral' },
      completed: { text: '已完成', tone: 'success' },
      failed: { text: '失败', tone: 'error' }
    }[job.status] || { text: job.status, tone: 'neutral' }
    const visual =
      job.isBotSpawned && job.ownerBotName
        ? renderBotAvatar({ botId: job.ownerBotId, botName: job.ownerBotName }, 'md')
        : renderTaskIconTile(job.origin, job.status === 'running', 'md')
    const metaParts = [
      formatHostName(job.hostLabel, job.environment),
      job.ownerBotName ? `归属：${job.ownerBotName}` : '来源：非 Bot 独立启动',
      job.workspaceName ? `工作区：${job.workspaceName}` : null,
      job.dispatchId ? job.dispatchId.slice(0, 14) : null,
      job.updatedAtMs ? formatRelTime(job.updatedAtMs) : null
    ].filter(Boolean)
    const canFocus = Boolean(job.worktreeId || job.terminalHandle)
    const canOpenChat = Boolean(job.ownerBotId && job.chatSessionId)
    return `
      <div class="cc-bg-row">
        <div class="cc-bg-row-left">
          ${visual}
          <div class="cc-bg-row-main">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="cc-card-title" style="font-size:13px;">${esc(job.title)}</span>
              <span class="cc-tag ${!job.isBotSpawned ? 'is-primary' : ''}">${originText}</span>
              <span class="cc-tag ${statusMap.tone !== 'neutral' ? `is-${statusMap.tone}` : ''}">${job.status === 'running' ? ICONS.spinner() : ''}<span>${statusMap.text}</span></span>
              ${job.itemNumber != null ? `<span class="cc-item-num">#${job.itemNumber}</span>` : ''}
            </div>
            <div class="cc-card-sub cc-mono cc-truncate">${esc(metaParts.join(' / '))}</div>
            ${job.subtitle ? `<div class="cc-card-sub cc-truncate">${esc(job.subtitle)}</div>` : ''}
          </div>
        </div>
        <div class="cc-bg-row-right">
          ${
            job.dispatchId || job.terminalHandle || job.runId
              ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="read-job-log" data-payload="${esc(JSON.stringify({ dispatchId: job.dispatchId, terminalHandle: job.terminalHandle, runId: job.runId, title: job.title, environment: job.environment, worktreeId: job.worktreeId, isRetained: job.status === 'retained' }))}">日志</button>`
              : ''
          }
          ${
            job.status === 'retained' && job.dispatchId
              ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="release-worker" data-dispatch-id="${esc(job.dispatchId)}" data-env="${esc(job.environment || '')}">释放</button>`
              : ''
          }
          ${
            job.status === 'running' && job.dispatchId
              ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-danger" data-action="stop-worker" data-dispatch-id="${esc(job.dispatchId)}" data-env="${esc(job.environment || '')}">终止</button>`
              : ''
          }
          ${
            canOpenChat
              ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: job.ownerBotId, botName: job.ownerBotName, chatSessionId: job.chatSessionId, worktreeId: job.worktreeId, environment: job.environment }))}">会话</button>`
              : ''
          }
          ${
            canFocus
              ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify({ worktreeId: job.worktreeId, terminalHandle: job.terminalHandle, environment: job.environment }))}">聚焦</button>`
              : ''
          }
        </div>
      </div>`
  }

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <!-- 3-Cell Background Summary Strip -->
      <div class="cc-bg-summary-grid">
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">非 Bot 独立任务</div>
            <div class="cc-kpi-val">${indJobs.length}</div>
          </div>
          <span class="cc-panel-sub">含工作区会话、终端与独立 Worker</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">Bot 派发支线</div>
            <div class="cc-kpi-val">${botJobs.length}</div>
          </div>
          <span class="cc-panel-sub">活跃运行 ${runJobs.length} 项</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">可释放保留终端</div>
            <div class="cc-kpi-val">${retainedCount}</div>
          </div>
          <button type="button" class="cc-btn cc-btn-xs ${retainedCount > 0 ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="release-all-retained" ${retainedCount === 0 || state.releaseBusy ? 'disabled' : ''}>${state.releaseBusy ? '释放中…' : '一键释放'}</button>
        </div>
      </div>

      <div class="cc-filter-bar">
        <div class="cc-filter-groups">
          <div class="cc-seg" role="group" aria-label="后台任务来源筛选">
            <button type="button" class="cc-seg-btn ${state.bgJobFilter === 'all' ? 'is-active' : ''}" data-action="bg-filter" data-value="all">全部后台 (${allJobs.length})</button>
            <button type="button" class="cc-seg-btn ${state.bgJobFilter === 'independent' ? 'is-active' : ''}" data-action="bg-filter" data-value="independent">非 Bot 独立 (${indJobs.length})</button>
            <button type="button" class="cc-seg-btn ${state.bgJobFilter === 'bot' ? 'is-active' : ''}" data-action="bg-filter" data-value="bot">Bot 支线 (${botJobs.length})</button>
            <button type="button" class="cc-seg-btn ${state.bgJobFilter === 'running' ? 'is-active' : ''}" data-action="bg-filter" data-value="running">仅运行中 (${runJobs.length})</button>
          </div>
        </div>
        <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="switch-tab" data-tab="workflow">
          ${ICONS.workflow()}
          <span>查看流向图</span>
        </button>
      </div>

      ${
        filtered.length === 0
          ? `<div class="cc-panel" style="padding:32px;text-align:center;color:var(--on-surface-muted);">
               当前筛选条件下暂无后台任务记录。
             </div>`
          : `
        ${
          liveFiltered.length > 0
            ? `
          <div class="cc-bg-group">
            <div class="cc-bg-group-head">
              <span class="cc-live-inline" style="color:var(--primary);">${ICONS.spinner()}<span style="font-weight:600;color:var(--on-surface);">活跃运行中</span></span>
              <span class="cc-col-count">${liveFiltered.length}</span>
            </div>
            <div class="cc-bg-list">${liveFiltered.map(renderJobRow).join('')}</div>
          </div>`
            : ''
        }
        ${
          settledFiltered.length > 0
            ? `
          <div class="cc-bg-group">
            <div class="cc-bg-group-head">
              <span style="font-weight:600;color:var(--on-surface-variant);">保留终端与近期记录</span>
              <span class="cc-col-count">${settledFiltered.length}</span>
            </div>
            <div class="cc-bg-list">${settledFiltered.map(renderJobRow).join('')}</div>
          </div>`
            : ''
        }`
      }
    </div>
  `
}

/**
 * Screen 2: Workspaces & Active Sessions (Master-Detail + Full Background Jobs + Execution Timeline)
 */
function renderDesktopWorkspaces(data) {
  if (state.workspaceSubView === 'jobs') {
    return renderDesktopBackgroundJobs(data)
  }
  if (state.workspaceSubView === 'runs') {
    return renderExecutionTimelinePanel(data)
  }

  const allWt = data.worktrees
  const filteredWt = allWt.filter((w) => {
    if (state.workspaceFilter === 'active') return w.activeAgentCount > 0 || w.activeTerminalCount > 0
    if (state.workspaceFilter === 'attention') return w.attentionCount > 0 || w.isUnread
    if (state.workspaceFilter === 'pinned') return w.isPinned
    return true
  })

  let selectedWt = filteredWt.find((w) => `${w.environment || 'local'}:${w.id}` === state.selectedWorktreeId)
  if (!selectedWt && filteredWt.length > 0) {
    selectedWt = filteredWt[0]
    state.selectedWorktreeId = `${selectedWt.environment || 'local'}:${selectedWt.id}`
  }

  const activeCount = allWt.filter((w) => w.activeAgentCount > 0 || w.activeTerminalCount > 0).length
  const attentionCount = allWt.filter((w) => w.attentionCount > 0 || w.isUnread).length
  const pinnedCount = allWt.filter((w) => w.isPinned).length

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="cc-filter-bar">
        <div class="cc-filter-groups">
          <div class="cc-seg" role="group" aria-label="主机筛选">
            <button type="button" class="cc-seg-btn ${state.hostFilter === 'all' ? 'is-active' : ''}" data-action="set-host" data-host="all">全部主机</button>
            ${data.nodes
              .map((n) => {
                const key = n.isLocal ? 'local' : n.environment || n.name
                const lbl = n.isLocal ? (state.snapshot?.localHostName || '本机') : n.name
                return `<button type="button" class="cc-seg-btn ${state.hostFilter === key ? 'is-active' : ''}" data-action="set-host" data-host="${esc(key)}">${esc(lbl)}</button>`
              })
              .join('')}
          </div>

          <div class="cc-seg" role="group" aria-label="工作区状态筛选">
            <button type="button" class="cc-seg-btn ${state.workspaceFilter === 'all' ? 'is-active' : ''}" data-action="ws-filter" data-value="all">全部 ${allWt.length}</button>
            <button type="button" class="cc-seg-btn ${state.workspaceFilter === 'active' ? 'is-active' : ''}" data-action="ws-filter" data-value="active">运行中 ${activeCount}</button>
            <button type="button" class="cc-seg-btn ${state.workspaceFilter === 'attention' ? 'is-active' : ''}" data-action="ws-filter" data-value="attention">待拍板 ${attentionCount}</button>
            <button type="button" class="cc-seg-btn ${state.workspaceFilter === 'pinned' ? 'is-active' : ''}" data-action="ws-filter" data-value="pinned">已置顶 ${pinnedCount}</button>
          </div>
        </div>

        <button type="button" class="cc-btn cc-btn-sm cc-btn-primary" data-action="switch-tab" data-tab="board">
          ${ICONS.plus()}
          <span>快速派单</span>
        </button>
      </div>

      ${
        filteredWt.length === 0
          ? `<div class="cc-panel" style="padding:32px;text-align:center;color:var(--on-surface-muted);">
               当前筛选条件下暂无 Worktree 工作区。可切换主机筛选或查看「执行时间线」。
             </div>`
          : `
        <div class="cc-master-detail">
          <div class="cc-list-box" role="list" aria-label="跨机工作区列表">
            ${filteredWt
              .map((wt) => {
                const key = `${wt.environment || 'local'}:${wt.id}`
                const isSelected = key === state.selectedWorktreeId
                const statusBadge =
                  wt.attentionCount > 0
                    ? { text: '待拍板', tone: 'warning' }
                    : wt.activeAgentCount > 0 || wt.activeTerminalCount > 0
                      ? { text: '运行中', tone: 'success' }
                      : { text: '空闲', tone: 'neutral' }
                const detailLine = [
                  formatHostName(wt.hostLabel, wt.environment),
                  wt.activeAgentCount > 0 ? `${wt.activeAgentCount} 活跃 Agent` : null,
                  wt.activeTerminalCount > 0 ? `${wt.activeTerminalCount} 运行终端` : null,
                  wt.linkedPrLabel,
                  wt.lastActivityAtMs ? `活跃于 ${formatRelTime(wt.lastActivityAtMs)}` : null
                ]
                  .filter(Boolean)
                  .join(' · ')
                return `
                  <div class="cc-wt-row ${isSelected ? 'is-selected' : ''}" role="listitem" data-action="select-worktree" data-wt-key="${esc(key)}">
                    <div class="cc-wt-main">
                      <div class="cc-wt-head">
                        <span class="cc-wt-name">${esc(wt.displayName)}</span>
                        ${wt.branch ? `<span class="cc-wt-branch">${esc(wt.branch)}</span>` : ''}
                        <span class="cc-tag ${statusBadge.tone !== 'neutral' ? `is-${statusBadge.tone}` : ''}">${statusBadge.text}</span>
                      </div>
                      <div class="cc-wt-meta">${esc(detailLine)}</div>
                    </div>
                    <button
                      type="button"
                      class="cc-btn cc-btn-xs cc-btn-subtle"
                      data-action="focus-task"
                      data-payload="${esc(JSON.stringify({ worktreeId: wt.id, environment: wt.environment }))}"
                    >打开工作区</button>
                  </div>`
              })
              .join('')}
          </div>

          ${selectedWt ? renderWorktreeDetailPane(selectedWt) : ''}
        </div>`
      }
    </div>
  `
}

function renderWorktreeDetailPane(wt) {
  const statusTag =
    wt.attentionCount > 0
      ? '<span class="cc-tag is-warning">待拍板</span>'
      : wt.activeAgentCount > 0 || wt.activeTerminalCount > 0
        ? '<span class="cc-tag is-success">运行中</span>'
        : '<span class="cc-tag">空闲</span>'

  const previewLines = []
  for (const ag of wt.agents) {
    const t = ag.updatedAtMs ? `[${formatClock(ag.updatedAtMs)}]` : '[agent]'
    previewLines.push(`${t} ${ag.agent} (${ag.state}): ${ag.preview || ag.title}`)
  }
  for (const tm of wt.terminals) {
    previewLines.push(`[term] ${tm.title}${tm.command ? ` $ ${tm.command}` : ''} (${tm.running ? 'running' : 'idle'})`)
  }

  return `
    <aside class="cc-detail-pane" aria-label="工作区详情">
      <div class="cc-detail-head">
        <div style="display:flex;flex-direction:column;gap:4px;min-width:0;">
          <h2 class="cc-panel-title" style="font-size:15px;">${esc(wt.displayName)}</h2>
          <div class="cc-card-sub cc-mono">
            主机：${esc(formatHostName(wt.hostLabel, wt.environment))}${wt.branch ? ` · 分支：${esc(wt.branch)}` : ''}${wt.linkedPrLabel ? ` · ${esc(wt.linkedPrLabel)}` : ''}
          </div>
          <div class="cc-card-sub cc-mono cc-truncate" title="${esc(wt.path)}">${esc(wt.path || '—')}</div>
        </div>
        ${statusTag}
      </div>

      <div class="cc-detail-sec">
        <h3 class="cc-detail-sec-title">活跃子会话 (${wt.agents.length})</h3>
        ${
          wt.agents.length === 0
            ? '<div class="cc-card-sub">当前暂无绑定到此工作区的活跃 Agent 会话。</div>'
            : wt.agents
                .map(
                  (ag) => `
              <div class="cc-sub-row">
                <span style="display:flex;align-items:center;gap:7px;min-width:0;">
                  <span class="cc-dot cc-dot-sm ${ag.state === 'attention' ? 'is-warning' : ag.state === 'working' ? 'is-success' : 'is-muted'}"></span>
                  <span class="cc-truncate">${esc(ag.title)}</span>
                  <span class="cc-mono" style="color:var(--on-surface-muted);">${esc(ag.agent)}</span>
                </span>
                <span class="cc-mono" style="color:var(--on-surface-muted);flex-shrink:0;">${formatRelTime(ag.updatedAtMs)}</span>
              </div>`
                )
                .join('')
        }
      </div>

      <div class="cc-detail-sec">
        <h3 class="cc-detail-sec-title">关联终端 (${wt.terminals.length})</h3>
        ${
          wt.terminals.length === 0
            ? '<div class="cc-card-sub">当前无运行中的关联终端进程。</div>'
            : wt.terminals
                .map(
                  (tm) => `
              <div class="cc-sub-row">
                <span style="display:flex;align-items:center;gap:7px;min-width:0;">
                  <span class="cc-dot cc-dot-sm ${tm.running ? 'is-success' : 'is-muted'}"></span>
                  <span class="cc-mono cc-truncate">${esc(tm.title)}</span>
                </span>
                <button
                  type="button"
                  class="cc-btn cc-btn-xs cc-btn-ghost"
                  data-action="focus-task"
                  data-payload="${esc(JSON.stringify({ terminalHandle: tm.handle, environment: wt.environment }))}"
                >切换终端</button>
              </div>`
                )
                .join('')
        }
      </div>

      <div class="cc-detail-sec">
        <h3 class="cc-detail-sec-title">实时上下文摘要</h3>
        <div class="cc-log-well">${esc(previewLines.length > 0 ? previewLines.join('\n') : '工作区当前处于静默空闲状态，点击下方「聚焦窗口」即可在 Orca 中激活。')}</div>
      </div>

      <div class="cc-card-actions cc-card-actions-equal">
        <button
          type="button"
          class="cc-btn cc-btn-primary"
          data-action="focus-task"
          data-payload="${esc(JSON.stringify({ worktreeId: wt.id, environment: wt.environment }))}"
        >聚焦窗口</button>
        ${
          wt.terminals[0]
            ? `<button type="button" class="cc-btn" data-action="focus-task" data-payload="${esc(JSON.stringify({ terminalHandle: wt.terminals[0].handle, environment: wt.environment }))}">打开终端</button>`
            : `<button type="button" class="cc-btn" data-action="copy-text" data-text="${esc(wt.path)}">复制路径</button>`
        }
        <button type="button" class="cc-btn" data-action="prefill-dispatch" data-text="检查 ${esc(wt.displayName)} 工作区当前进度并汇报：">发起派单</button>
      </div>
    </aside>
  `
}

function renderExecutionTimelinePanel(data) {
  const nowMs = state.snapshot?.generatedAt || Date.now()
  const todayKey = localDayKey(nowMs)
  const yestKey = localDayKey(nowMs - 86400000)

  const windowed = data.runs.filter((r) => {
    if (state.hideSkippedRuns && r.category === 'skipped') return false
    const k = localDayKey(r.timestampMs)
    if (state.runWindow === 'today') return k === todayKey
    if (state.runWindow === 'yesterday') return k === yestKey
    return true
  })

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="cc-filter-bar">
        <div class="cc-filter-groups">
          <div class="cc-seg" role="group" aria-label="时间窗口">
            <button type="button" class="cc-seg-btn ${state.runWindow === 'today' ? 'is-active' : ''}" data-action="run-window" data-value="today">今天</button>
            <button type="button" class="cc-seg-btn ${state.runWindow === 'yesterday' ? 'is-active' : ''}" data-action="run-window" data-value="yesterday">昨天</button>
            <button type="button" class="cc-seg-btn ${state.runWindow === 'last7d' ? 'is-active' : ''}" data-action="run-window" data-value="last7d">近 7 天</button>
          </div>
          <button type="button" class="cc-btn cc-btn-sm ${state.hideSkippedRuns ? 'cc-btn-subtle' : ''}" data-action="toggle-hide-skipped">
            ${state.hideSkippedRuns ? '已隐藏 0-Token 跳过' : '显示全部（含跳过）'}
          </button>
        </div>
        <span class="cc-panel-sub cc-num">共 ${windowed.length} 条记录${state.snapshot?.archivedRunCount ? ` · 含 ${state.snapshot.archivedRunCount} 条本地归档` : ''}</span>
      </div>

      <div class="cc-panel">
        ${
          windowed.length === 0
            ? '<div style="padding:28px;text-align:center;color:var(--on-surface-muted);">当前时间窗口内无执行记录。</div>'
            : windowed
                .slice(0, 60)
                .map((run) => {
                  const tone =
                    run.category === 'failed'
                      ? 'error'
                      : run.category === 'running'
                        ? 'primary'
                        : run.category === 'completed'
                          ? 'success'
                          : 'neutral'
                  const statusText =
                    run.category === 'failed'
                      ? '失败'
                      : run.category === 'running'
                        ? '运行中'
                        : run.category === 'completed'
                          ? '成功'
                          : '跳过'
                  return `
                    <div class="cc-auto-row">
                      <div class="cc-auto-left">
                        <span class="cc-tag ${tone !== 'neutral' ? `is-${tone}` : ''}">${statusText}</span>
                        <div class="cc-auto-info">
                          <div class="cc-auto-head">
                            <span class="cc-card-title">${esc(run.automationName)}</span>
                            <span class="cc-card-sub cc-mono">${esc(formatHostName(run.hostLabel, run.environment))} · ${esc(run.botName)}</span>
                            ${run.archived ? '<span class="cc-tag">已归档</span>' : ''}
                          </div>
                          <div class="cc-card-sub cc-clamp-2">${esc(run.error || run.summaryText)}</div>
                        </div>
                      </div>
                      <div class="cc-auto-right">
                        <span class="cc-card-sub cc-mono">${formatClock(run.timestampMs)}${run.durationMs ? ` · ${formatDuration(run.durationMs)}` : ''}</span>
                        <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="inspect-run" data-payload="${esc(JSON.stringify({ runId: run.id }))}">查看详情</button>
                      </div>
                    </div>`
                })
                .join('')
        }
      </div>
    </div>
  `
}

/**
 * Screen 3: Bot Fleet & Automation Sub-module
 */
function renderDesktopBots(data) {
  const snap = state.snapshot
  const workingBots = data.bots.filter((b) => b.status === 'working').length
  const totalHosts = data.nodes.length || 1
  const hostSummary = data.nodes
    .map((n) => `${n.isLocal ? (snap?.localHostName || '本机') : n.name} · ${n.botCount}`)
    .join(' / ')

  const slots = snap?.scheduleSlots24h || []
  const collisionSlot = slots.find((s) => s.collision) || null
  const recentAutos = data.automations.slice(0, 4)

  return `
    <div style="display:flex;flex-direction:column;gap:16px;">
      <!-- Top 4 Flat KPI Cards (Unified Vertical Stack Rhythm) -->
      <div class="cc-kpi-grid">
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">在线主机</div>
            <div class="cc-kpi-val">${data.onlineNodes}/${totalHosts}</div>
          </div>
          <span class="cc-panel-sub">${data.onlineNodes === totalHosts ? '全机在线' : '部分离线'}</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">活跃 Bot</div>
            <div class="cc-kpi-val">${data.bots.length}<span class="cc-unit">个</span></div>
          </div>
          <span class="cc-panel-sub">执行中 ${workingBots}</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">今日自动化成功率</div>
            <div class="cc-kpi-val ${data.todaySuccessRate === null || data.todaySuccessRate >= 85 ? 'is-success' : ''}">${data.todaySuccessRate !== null ? `${data.todaySuccessRate}%` : '100%'}</div>
          </div>
          <span class="cc-panel-sub">启用 ${data.automations.filter((a) => a.enabled).length} 项</span>
        </div>
        <div class="cc-kpi-card">
          <div>
            <div class="cc-kpi-label">可清理闲置会话</div>
            <div class="cc-kpi-val">${data.totalClosableHint}<span class="cc-unit">条</span></div>
          </div>
          ${
            data.bots[0]
              ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="open-cleanup" data-bot-id="${esc(data.bots[0].id)}">清理闲置</button>`
              : ''
          }
        </div>
      </div>

      <!-- Main Area A: Cross-Host Bot Fleet Table -->
      <div class="cc-panel">
        <div class="cc-panel-head">
          <h2 class="cc-panel-title">跨机 Bot 舰队花名册</h2>
          <span class="cc-panel-sub cc-mono">${esc(hostSummary || '本机')}</span>
        </div>
        <div class="cc-table-wrap">
          <table class="cc-table">
            <thead>
              <tr>
                <th>Bot 名称与职责定位</th>
                <th>所属主机</th>
                <th>底层模型</th>
                <th>当前状态</th>
                <th>活跃会话</th>
                <th style="text-align:right;">快捷操作</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.bots.length === 0
                  ? '<tr><td colspan="6" style="text-align:center;color:var(--on-surface-muted);padding:24px;">暂未发现 Bot 列表</td></tr>'
                  : data.bots
                      .map((bot) => {
                        const statusMap = {
                          working: { text: '执行中', tone: 'success' },
                          attention:
                            bot.attentionReason === 'auto_failed'
                              ? { text: '定时异常', tone: 'error' }
                              : { text: '待拍板', tone: 'warning' },
                          idle: { text: '待命', tone: 'neutral' },
                          paused: { text: '已暂停', tone: 'error' }
                        }[bot.status] || { text: '待命', tone: 'neutral' }
                        const isExpanded = state.expandedBotIds.has(bot.id)
                        const spec = bot.specialty ? bot.specialty.slice(0, 38) : bot.latestPreview ? bot.latestPreview.slice(0, 38) : '通用协作'
                        return `
                          <tr>
                            <td>
                              <button
                                type="button"
                                style="display:flex;align-items:center;gap:10px;text-align:left;width:100%;"
                                data-action="open-chat"
                                data-payload="${esc(JSON.stringify({ botId: bot.id, botName: bot.name, chatSessionId: bot.latestSessionId, worktreeId: bot.worktreeId || null, environment: bot.environment }))}"
                                title="点击跳转至「${esc(bot.name)}」页面"
                              >
                                ${renderBotAvatar(bot, 'lg', bot.status === 'working' || bot.status === 'attention' || bot.status === 'paused' ? bot.status : null)}
                                <div style="min-width:0;">
                                  <span class="cc-bot-cell-name">${esc(bot.name)}</span>
                                  <span class="cc-bot-cell-spec">${esc(spec)}</span>
                                </div>
                              </button>
                            </td>
                            <td class="cc-mono" style="font-size:12px;">${esc(formatHostName(bot.hostLabel, bot.environment))}</td>
                            <td class="cc-mono" style="font-size:12px;">${esc(bot.modelLabel || bot.agent)}</td>
                            <td><span class="cc-tag ${statusMap.tone !== 'neutral' ? `is-${statusMap.tone}` : ''}">${bot.status === 'working' ? ICONS.spinner() : ''}<span>${statusMap.text}</span></span></td>
                            <td class="cc-mono">
                              <button type="button" class="cc-btn cc-btn-ghost cc-btn-sm" data-action="toggle-bot-sessions" data-bot-id="${esc(bot.id)}" title="展开子会话">
                                <span>${bot.chatCount ?? bot.sessions.length}</span>
                                ${bot.sessions.length > 0 ? ICONS.chevronRight(isExpanded) : ''}
                              </button>
                            </td>
                            <td style="text-align:right;">
                              <div class="cc-row-actions">
                                <button
                                  type="button"
                                  class="cc-btn cc-btn-xs cc-btn-subtle"
                                  data-action="open-chat"
                                  data-payload="${esc(JSON.stringify({ botId: bot.id, botName: bot.name, chatSessionId: bot.latestSessionId, worktreeId: bot.worktreeId || null, environment: bot.environment }))}"
                                >对话</button>
                                <button
                                  type="button"
                                  class="cc-btn cc-btn-xs cc-btn-subtle"
                                  data-action="dispatch-to-bot"
                                  data-bot-key="${esc(`${bot.environment || 'local'}::${bot.id}`)}"
                                >派单</button>
                                <button
                                  type="button"
                                  class="cc-btn cc-btn-xs cc-btn-ghost"
                                  data-action="open-cleanup"
                                  data-bot-id="${esc(bot.id)}"
                                >清理</button>
                              </div>
                            </td>
                          </tr>
                          ${
                            isExpanded && bot.sessions.length > 0
                              ? `<tr><td colspan="6" style="background:var(--surface-low);padding:10px 16px;">
                                  <div style="display:flex;flex-direction:column;gap:6px;">
                                    ${bot.sessions
                                      .map(
                                        (s) => `
                                      <div class="cc-sub-row">
                                        <span style="display:flex;align-items:center;gap:8px;min-width:0;">
                                          <span class="cc-dot cc-dot-sm ${s.state === 'working' ? 'is-success' : s.state === 'attention' ? 'is-warning' : 'is-muted'}"></span>
                                          <span class="cc-truncate" style="font-weight:500;">${esc(s.title)}</span>
                                          ${s.preview ? `<span class="cc-truncate" style="color:var(--on-surface-muted);">${esc(s.preview)}</span>` : ''}
                                        </span>
                                        <button type="button" class="cc-btn cc-btn-sm cc-btn-ghost" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: bot.id, botName: bot.name, chatSessionId: s.id, environment: bot.environment }))}">打开</button>
                                      </div>`
                                      )
                                      .join('')}
                                  </div>
                                </td></tr>`
                              : ''
                          }`
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Main Area B: Compact Automations Sub-module (24h Timeline + Top Rules) -->
      <div class="cc-panel">
        <div class="cc-panel-head">
          <div style="display:flex;align-items:baseline;gap:10px;">
            <h2 class="cc-panel-title">自动化调度与 24h 触发时间轴</h2>
            <span class="cc-panel-sub">子模块 · 仅展示今日排期与异常</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${
              collisionSlot
                ? `<span class="cc-tag is-warning cc-mono">${String(collisionSlot.hour).padStart(2, '0')}:00 ${collisionSlot.count} 项并发</span>`
                : '<span class="cc-tag is-success">今日排期无并发撞车</span>'
            }
            <button type="button" class="cc-btn cc-btn-sm cc-btn-ghost" data-action="switch-tab" data-tab="automations">管理全部 (${data.automations.length})</button>
          </div>
        </div>

        ${render24hTimelineStrip(slots)}

        ${
          recentAutos.length === 0
            ? '<div style="padding:18px;text-align:center;color:var(--on-surface-muted);font-size:12px;">当前主机下暂无已配置的自动化定时规则。</div>'
            : recentAutos.map((a) => renderCompactAutoRow(a, data.runs, false)).join('')
        }
      </div>
    </div>
  `
}

function render24hTimelineStrip(slots) {
  const safeSlots = Array.from({ length: 24 }, (_, h) => slots[h] || { hour: h, count: 0, collision: false, automations: [] })
  return `
    <div class="cc-timeline-24h">
      <div class="cc-track-24h">
        <div class="cc-track-bars">
          ${safeSlots
            .map((slot) => {
              const heightPx = slot.count === 0 ? 4 : Math.min(28, 8 + slot.count * 6)
              const cls = slot.collision ? 'is-collision' : slot.count > 0 ? 'has-runs' : ''
              const tip =
                slot.count > 0
                  ? `${String(slot.hour).padStart(2, '0')}:00：${slot.count} 项（${slot.automations.map((a) => a.name).join('、')}）`
                  : `${String(slot.hour).padStart(2, '0')}:00：空闲`
              return `<div class="cc-hour-cell" title="${esc(tip)}"><span class="cc-hour-pip ${cls}" style="height:${heightPx}px;"></span></div>`
            })
            .join('')}
        </div>
        <div class="cc-hour-labels">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </div>
    </div>
  `
}

function renderAuto7DayDots(auto, allRuns) {
  const autoRuns = allRuns.filter((r) => r.automationId === auto.id && r.hostLabel === auto.hostLabel)
  const pills = []
  for (let i = 6; i >= 0; i--) {
    const r = autoRuns[i]
    const cls = !r ? '' : r.category === 'failed' ? 'is-err' : r.category === 'skipped' ? 'is-skip' : 'is-ok'
    pills.push(`<span class="cc-trend-pill ${cls}"></span>`)
  }
  return `<div class="cc-trend-dots" aria-label="近 7 次趋势">${pills.join('')}</div>`
}

function renderCompactAutoRow(auto, allRuns, allowBulkSelect) {
  const scopedKey = `${auto.hostLabel}:${auto.id}`
  const checked = state.selectedAutoKeys.has(scopedKey)
  const isEditing = state.editingAutoKey === scopedKey
  const healthBadge =
    auto.health && auto.health.level !== 'ok'
      ? `<span class="cc-tag is-${auto.health.level === 'failing' || auto.health.level === 'bot_missing' ? 'error' : 'warning'}">${esc(auto.health.label || '异常')}</span>`
      : auto.hasPrecheck
        ? '<span class="cc-tag" title="已配置免费本地前置脚本：无待办时自动跳过，不消耗大模型 Token">0-Token 前置检查</span>'
        : ''

  return `
    <div class="cc-auto-row">
      <div class="cc-auto-left">
        ${
          allowBulkSelect
            ? `<input type="checkbox" aria-label="勾选 ${esc(auto.name)}" data-action="toggle-select-auto" data-auto-key="${esc(scopedKey)}" ${checked ? 'checked' : ''} style="margin-top:3px;" />`
            : ''
        }
        <div class="cc-auto-info">
          <div class="cc-auto-head">
            <span class="cc-card-title">${esc(auto.name)}</span>
            ${!auto.enabled ? '<span class="cc-tag">已暂停</span>' : ''}
            ${healthBadge}
          </div>
          <div class="cc-card-sub cc-mono">${esc(formatHostName(auto.hostLabel, auto.environment))} · ${esc(auto.botName)} · ${esc(auto.scheduleHuman)}</div>
          ${auto.health?.detail ? `<div class="cc-card-sub">${esc(auto.health.detail)}</div>` : ''}
        </div>
      </div>
      <div class="cc-auto-right">
        ${renderAuto7DayDots(auto, allRuns)}
        <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="run-auto" data-payload="${esc(JSON.stringify({ automationId: auto.id, environment: auto.environment }))}">立即运行</button>
        <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="toggle-edit-auto" data-auto-key="${esc(scopedKey)}">${isEditing ? '收起编辑' : '编辑配置'}</button>
        <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="toggle-auto-enabled" data-auto-id="${esc(auto.id)}" data-enabled="${auto.enabled ? 'false' : 'true'}" data-env="${esc(auto.environment || '')}">${auto.enabled ? '暂停' : '启用'}</button>
      </div>
    </div>
    ${isEditing ? renderInlineAutoEditor(auto, scopedKey) : ''}
  `
}

function renderInlineAutoEditor(auto, scopedKey) {
  const defaultExpiry = auto.expiresAtMs ? new Date(auto.expiresAtMs).toISOString().slice(0, 10) : ''
  const draft =
    state.editDraft && state.editDraft.key === scopedKey
      ? state.editDraft
      : {
          key: scopedKey,
          schedule: auto.scheduleRaw || '',
          expiryDate: defaultExpiry,
          precheck: auto.precheckCommand || '',
          prompt: auto.prompt || ''
        }
  return `
    <form class="cc-editor" data-form="edit-auto" data-auto-key="${esc(scopedKey)}" data-auto-id="${esc(auto.id)}" data-host="${esc(auto.hostLabel)}" data-env="${esc(auto.environment || '')}">
      <div class="cc-form-grid">
        <label class="cc-field">
          <span class="cc-field-label">调度规则（Cron / RRULE）</span>
          <input type="text" name="schedule" class="cc-input cc-mono" value="${esc(draft.schedule)}" placeholder="如 0 9 * * * 或 FREQ=DAILY;BYHOUR=9" />
        </label>
        <label class="cc-field">
          <span class="cc-field-label">自动到期停用日期（可选）</span>
          <input type="date" name="expiryDate" class="cc-input cc-mono" value="${esc(draft.expiryDate)}" />
        </label>
      </div>
      <label class="cc-field">
        <span class="cc-field-label">Precheck 门禁脚本（返回非 0 时 0-Token 跳过）</span>
        <input type="text" name="precheck" class="cc-input cc-mono" value="${esc(draft.precheck)}" placeholder="留空表示不启用 Precheck" />
      </label>
      <label class="cc-field">
        <span class="cc-field-label">执行 Prompt</span>
        <textarea name="prompt" class="cc-textarea" placeholder="留空则不修改当前 Prompt">${esc(draft.prompt)}</textarea>
      </label>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="cc-btn cc-btn-sm" data-action="toggle-edit-auto" data-auto-key="${esc(scopedKey)}">取消</button>
        <button type="submit" class="cc-btn cc-btn-sm cc-btn-primary">保存修改</button>
      </div>
    </form>
  `
}

/**
 * Full Automations Sub-module View (#panel-automations)
 */
function renderDesktopAutomations(data) {
  const snap = state.snapshot
  const filteredAutos = data.automations.filter((a) => {
    if (state.autoHealthFilter === 'issues') return a.health && a.health.level !== 'ok'
    if (state.autoHealthFilter === 'enabled') return a.enabled
    if (state.autoHealthFilter === 'disabled') return !a.enabled
    return true
  })

  const issueCount = data.automations.filter((a) => a.health && a.health.level !== 'ok').length
  const enabledCount = data.automations.filter((a) => a.enabled).length
  const trend7d = snap?.dailyTrend7d || []
  const maxTrend = Math.max(1, ...trend7d.map((d) => d.total))

  return `
    <div style="display:flex;flex-direction:column;gap:16px;">
      <!-- 24h Schedule Collision + 7-Day Health Trend -->
      <div class="cc-master-detail" style="grid-template-columns:minmax(0,1.4fr) minmax(300px,1fr);">
        <div class="cc-panel">
          <div class="cc-panel-head">
            <h2 class="cc-panel-title">今日 24h 触发排期与并发雷达</h2>
            <span class="cc-panel-sub">悬停查看每小时并发清单</span>
          </div>
          ${render24hTimelineStrip(snap?.scheduleSlots24h || [])}
        </div>

        <div class="cc-panel">
          <div class="cc-panel-head">
            <h2 class="cc-panel-title">近 7 天执行健康趋势</h2>
            <span class="cc-panel-sub">绿色成功，红色异常，灰色跳过</span>
          </div>
          <div class="cc-trend-chart">
            ${trend7d
              .map((d) => {
                const okH = Math.round((d.completed / maxTrend) * 48)
                const errH = Math.round((d.failed / maxTrend) * 48)
                const skipH = Math.round((d.skipped / maxTrend) * 48)
                return `
                  <div class="cc-trend-day" title="${esc(`${d.label}：成功 ${d.completed} / 失败 ${d.failed} / 跳过 ${d.skipped}`)}">
                    <div class="cc-trend-bar-track">
                      ${okH > 0 ? `<span class="cc-trend-seg-ok" style="height:${okH}px;"></span>` : ''}
                      ${errH > 0 ? `<span class="cc-trend-seg-err" style="height:${errH}px;"></span>` : ''}
                      ${skipH > 0 ? `<span class="cc-trend-seg-skip" style="height:${skipH}px;"></span>` : ''}
                    </div>
                    <span class="cc-mono" style="font-size:12px;color:var(--on-surface-muted);">${esc(d.label)}</span>
                  </div>`
              })
              .join('')}
          </div>
        </div>
      </div>

      <!-- Filter + Bulk Operations -->
      <div class="cc-filter-bar">
        <div class="cc-seg" role="group" aria-label="自动化状态筛选">
          <button type="button" class="cc-seg-btn ${state.autoHealthFilter === 'all' ? 'is-active' : ''}" data-action="auto-filter" data-value="all">全部 (${data.automations.length})</button>
          <button type="button" class="cc-seg-btn ${state.autoHealthFilter === 'issues' ? 'is-active' : ''}" data-action="auto-filter" data-value="issues">需关注 (${issueCount})</button>
          <button type="button" class="cc-seg-btn ${state.autoHealthFilter === 'enabled' ? 'is-active' : ''}" data-action="auto-filter" data-value="enabled">已启用 (${enabledCount})</button>
          <button type="button" class="cc-seg-btn ${state.autoHealthFilter === 'disabled' ? 'is-active' : ''}" data-action="auto-filter" data-value="disabled">已暂停 (${data.automations.length - enabledCount})</button>
        </div>

        ${
          state.selectedAutoKeys.size > 0
            ? `
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="cc-panel-sub cc-num">已选 ${state.selectedAutoKeys.size} 项</span>
            <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="bulk-auto" data-bulk-act="enable">批量启用</button>
            <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="bulk-auto" data-bulk-act="disable">批量暂停</button>
            ${
              state.pendingDeleteConfirm
                ? `<button type="button" class="cc-btn cc-btn-sm cc-btn-danger" data-action="bulk-auto-confirm-delete">确认删除 ${state.selectedAutoKeys.size} 项</button>`
                : `<button type="button" class="cc-btn cc-btn-sm cc-btn-danger" data-action="bulk-auto-arm-delete">批量删除</button>`
            }
          </div>`
            : ''
        }
      </div>

      <div class="cc-panel">
        ${
          filteredAutos.length === 0
            ? '<div style="padding:28px;text-align:center;color:var(--on-surface-muted);">当前筛选下没有定时规则。</div>'
            : filteredAutos.map((a) => renderCompactAutoRow(a, data.runs, true)).join('')
        }
      </div>
    </div>
  `
}

/* ==========================================================================
   RENDERING — ORCA RIGHT-SIDEBAR COMPANION (Stitch Screen 4: 390×900)
   ========================================================================== */

function renderCompanionShell(data) {
  const snap = state.snapshot
  const totalHosts = data.nodes.length || 1
  const pollSec = snap?.settings?.pollIntervalSeconds || 30
  const gpu = snap?.gpuStatus
  const vramTag = gpu && gpu.vramTotalMb > 0 ? `${(gpu.vramUsedMb / 1024).toFixed(1)}/${Math.round(gpu.vramTotalMb / 1024)}G` : ''

  return `
    <div class="cc-companion">
      <!-- Pure 2-Row Header: Row 1 = Brand + Window Popouts, Row 2 = View Tabs -->
      <header class="cc-comp-head">
        <div class="cc-comp-row1">
          <div class="cc-comp-brand-row">
            <div class="cc-brand-mark is-sm">${ICONS.brand()}</div>
            <div class="cc-comp-brand">
              <h1 class="cc-comp-title">Orca 控制台</h1>
              <div class="cc-comp-status">
                <span class="cc-dot cc-dot-sm ${data.onlineNodes > 0 ? 'is-success' : 'is-warning'}"></span>
                <span>${data.onlineNodes} 台在线</span>
                ${vramTag ? `<span class="cc-mono" style="color:var(--on-surface-muted);">RTX ${esc(vramTag)}</span>` : ''}
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <button type="button" class="cc-btn cc-btn-subtle cc-btn-sm" data-action="open-popout-office" title="在独立大屏窗口打开 3D 实况办公室">
              ${ICONS.cube()}
              <span>3D</span>
            </button>
            <button type="button" class="cc-btn cc-btn-primary cc-btn-sm" data-action="open-popout" title="在独立大屏窗口打开全域看板">
              ${ICONS.popout()}
              <span>大屏</span>
            </button>
          </div>
        </div>

        <div class="cc-seg cc-seg-6" role="tablist" aria-label="伴侣面板视图">
          <button type="button" id="tab-board" role="tab" aria-selected="${state.tab === 'board' || state.tab === 'ops' || state.tab === 'office' ? 'true' : 'false'}" aria-controls="panel-board" class="cc-seg-btn ${state.tab === 'board' || state.tab === 'ops' || state.tab === 'office' ? 'is-active' : ''}" data-action="switch-tab" data-tab="board">看板</button>
          <button type="button" id="tab-workflow" role="tab" aria-selected="${state.tab === 'workflow' ? 'true' : 'false'}" aria-controls="panel-workflow" class="cc-seg-btn ${state.tab === 'workflow' ? 'is-active' : ''}" data-action="switch-tab" data-tab="workflow"><span>工作流</span>${data.activeFlowCount > 0 ? `<span class="cc-tab-num is-primary">${data.activeFlowCount}</span>` : ''}</button>
          <button type="button" id="tab-items" role="tab" aria-selected="${state.tab === 'items' ? 'true' : 'false'}" aria-controls="panel-items" class="cc-seg-btn ${state.tab === 'items' ? 'is-active' : ''}" data-action="switch-tab" data-tab="items"><span>事项</span>${data.openBotItems.length > 0 ? `<span class="cc-tab-num">${data.openBotItems.length}</span>` : ''}</button>
          <button type="button" id="tab-timeline" role="tab" aria-selected="${state.tab === 'timeline' ? 'true' : 'false'}" aria-controls="panel-timeline" class="cc-seg-btn ${state.tab === 'timeline' ? 'is-active' : ''}" data-action="switch-tab" data-tab="timeline">后台</button>
          <button type="button" id="tab-bots" role="tab" aria-selected="${state.tab === 'bots' ? 'true' : 'false'}" aria-controls="panel-bots" class="cc-seg-btn ${state.tab === 'bots' ? 'is-active' : ''}" data-action="switch-tab" data-tab="bots">Bot</button>
          <button type="button" id="tab-automations" role="tab" aria-selected="${state.tab === 'automations' ? 'true' : 'false'}" aria-controls="panel-automations" class="cc-seg-btn ${state.tab === 'automations' ? 'is-active' : ''}" data-action="switch-tab" data-tab="automations">定时</button>
        </div>
      </header>

      <main class="cc-comp-body">
        ${renderStatusBanners(snap)}

        <section id="panel-board" role="tabpanel" aria-labelledby="tab-board" ${state.tab !== 'board' && state.tab !== 'office' ? 'hidden' : ''}>
          ${state.tab === 'board' || state.tab === 'office' ? renderCompanionBoard(data) : ''}
        </section>
        <section id="panel-workflow" role="tabpanel" aria-labelledby="tab-workflow" ${state.tab !== 'workflow' ? 'hidden' : ''}>
          ${state.tab === 'workflow' ? renderCompanionWorkflow(data) : ''}
        </section>
        <section id="panel-ops" role="tabpanel" aria-labelledby="tab-ops" ${state.tab !== 'ops' ? 'hidden' : ''}>
          ${state.tab === 'ops' ? renderCompanionOps(data) : ''}
        </section>
        <section id="panel-items" role="tabpanel" aria-labelledby="tab-items" ${state.tab !== 'items' ? 'hidden' : ''}>
          ${state.tab === 'items' ? renderCompanionItems(data) : ''}
        </section>
        <section id="panel-timeline" role="tabpanel" aria-labelledby="tab-timeline" ${state.tab !== 'timeline' ? 'hidden' : ''}>
          ${state.tab === 'timeline' ? renderCompanionWorkspaces(data) : ''}
        </section>
        <section id="panel-bots" role="tabpanel" aria-labelledby="tab-bots" ${state.tab !== 'bots' ? 'hidden' : ''}>
          ${state.tab === 'bots' ? renderCompanionBots(data) : ''}
        </section>
        <section id="panel-automations" role="tabpanel" aria-labelledby="tab-automations" ${state.tab !== 'automations' ? 'hidden' : ''}>
          ${state.tab === 'automations' ? renderCompanionAutomations(data) : ''}
        </section>
      </main>

      <!-- Minimal Sticky Footer (40px) -->
      <footer class="cc-comp-foot">
        ${renderCustomSelect({
          id: 'host-select',
          kind: 'host',
          value: state.hostFilter,
          ariaLabel: '切换主机范围',
          placement: 'top',
          align: 'left',
          variant: 'footer',
          options: [
            {
              value: 'all',
              label: `全部主机 (${totalHosts})`,
              meta: `${data.onlineNodes}/${totalHosts} 在线`,
              dot: data.onlineNodes > 0 ? 'success' : 'muted'
            },
            ...data.nodes.map((n) => {
              const key = n.isLocal ? 'local' : n.environment || n.name
              const lbl = n.isLocal ? snap?.localHostName || '本机' : n.name
              return {
                value: key,
                label: lbl,
                meta: n.isLocal ? '本机' : n.online ? '已配对' : '离线',
                dot: n.online ? 'success' : 'muted'
              }
            })
          ]
        })}

        <div class="cc-comp-foot-right">
          <button
            type="button"
            class="cc-btn cc-btn-icon-sm ${data.gameMode.active ? 'cc-btn-primary' : 'cc-btn-ghost'}"
            data-action="toggle-game-mode"
            data-enable="${data.gameMode.active ? 'false' : 'true'}"
            aria-label="${data.gameMode.active ? '退出游戏礼让模式' : '开启游戏礼让模式'}"
            title="${data.gameMode.active ? '游戏礼让中（点击一键恢复 Windows 任务）' : '开启游戏模式（卸载 Windows 显存并暂停定时）'}"
            ${state.gameModeBusy ? 'disabled' : ''}
          >${ICONS.gamepad()}</button>
          <button
            type="button"
            class="cc-btn cc-btn-ghost cc-btn-icon-sm"
            data-action="open-modal"
            data-modal="settings"
            aria-label="控制台设置"
            title="控制台设置（主题、刷新、多机与 GPU 接口）"
          >${ICONS.settings()}</button>
          <button type="button" class="cc-btn cc-btn-ghost cc-btn-sm cc-num" data-action="cycle-poll" title="点击切换自动刷新间隔">${pollSec}s</button>
          <button type="button" class="cc-btn cc-btn-icon-sm" data-action="refresh" aria-label="手动刷新" ${state.refreshing ? 'disabled' : ''}>
            ${ICONS.refresh(state.refreshing)}
          </button>
        </div>
      </footer>
    </div>
  `
}

function renderCompanionBoard(data) {
  const botOptions = getDispatchBotOptions()
  if (!state.dispatchBotKey && botOptions.length > 0) {
    state.dispatchBotKey = botOptions[0].key
  }

  const visibleDone = state.sidebarDoneExpanded ? data.completedItems.slice(0, 10) : data.completedItems.slice(0, 2)
  const gpu = state.snapshot?.gpuStatus
  const stalledRunIds = new Set(data.stalledTasks.map((s) => s.runId).filter(Boolean))
  const stalledDispatchIds = new Set(data.stalledTasks.map((s) => s.dispatchId).filter(Boolean))
  const stalledTerminalHandles = new Set(data.stalledTasks.map((s) => s.terminalHandle).filter(Boolean))
  const isCompItemStalled = (item) =>
    Boolean(
      (item.task?.runId && stalledRunIds.has(item.task.runId)) ||
        (item.task?.dispatchId && stalledDispatchIds.has(item.task.dispatchId)) ||
        (item.task?.terminalHandle && stalledTerminalHandles.has(item.task.terminalHandle))
    )

  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <!-- 3-Cell Interactive Pulse Strip (Aligned 1:1 with Desktop Active Counts) -->
      <div class="cc-comp-pulse" aria-label="快捷入口与实时脉搏">
        <button type="button" class="cc-comp-pulse-tile" data-action="switch-tab" data-tab="workflow">
          <span class="cc-comp-pulse-label">活跃流向</span>
          <span class="cc-comp-pulse-val ${data.activeFlowCount > 0 ? 'is-primary' : ''}">
            ${data.activeFlowCount > 0 ? ICONS.spinner() : ''}
            <span>${data.activeFlowCount}</span>
          </span>
          <span class="cc-comp-pulse-sub">共 ${data.workflowEdges.length} 条链路</span>
        </button>

        <button type="button" class="cc-comp-pulse-tile ${data.stalledTasks.length > 0 ? 'is-danger' : data.gameMode.active ? 'is-warn' : ''}" data-action="switch-tab" data-tab="ops">
          <span class="cc-comp-pulse-label">${data.stalledTasks.length > 0 ? '疑似卡死' : data.gameMode.active ? '游戏礼让' : '算力运维'}</span>
          <span class="cc-comp-pulse-val">${data.stalledTasks.length > 0 ? data.stalledTasks.length : data.gameMode.active ? '开启' : gpu && gpu.vramTotalMb > 0 ? `${(gpu.vramUsedMb / 1024).toFixed(1)}G` : `${data.costMetrics.realRuns24h}<span class="cc-unit">次</span>`}</span>
          <span class="cc-comp-pulse-sub">${data.stalledTasks.length > 0 ? '点击排查止损' : data.gameMode.active ? `已停 ${data.gameMode.pausedAutomations.length} 定时` : gpu && gpu.vramTotalMb > 0 ? `RTX / ${Math.round(gpu.vramTotalMb / 1024)}G` : `7日省 ${data.costMetrics.skippedSaves7d} 次`}</span>
        </button>

        <button type="button" class="cc-comp-pulse-tile" data-action="switch-tab" data-tab="timeline">
          <span class="cc-comp-pulse-label">活跃后台</span>
          <span class="cc-comp-pulse-val ${data.activeBgJobs.length > 0 ? 'is-primary' : ''}">
            ${data.activeBgJobs.length > 0 ? ICONS.spinner() : ''}
            <span>${data.activeBgJobs.length}</span>
          </span>
          <span class="cc-comp-pulse-sub">${data.retainedWorkerCount > 0 ? `${data.retainedWorkerCount} 保留终端` : `共 ${data.backgroundJobs.length} 项记录`}</span>
        </button>
      </div>

      <!-- Quick Dispatch Box (Compact) -->
      <form class="cc-comp-dispatch-box" data-form="dispatch" aria-label="快速派单">
        <div class="cc-comp-dispatch-row">
          <span style="color:var(--primary);display:flex;">${ICONS.terminal()}</span>
          <input
            type="text"
            name="todoTitle"
            aria-label="快速派单输入"
            class="cc-dispatch-input"
            placeholder="快速派单给 Bot 或工作区…"
            value="${esc(state.dispatchTitle)}"
            data-action="expand-comp-dispatch"
            autocomplete="off"
          />
          <button type="button" class="cc-btn cc-btn-ghost cc-btn-sm cc-mono" data-action="open-modal" data-modal="search" title="全机全文检索">⌘K</button>
        </div>
        ${
          state.sidebarDispatchExpanded || state.dispatchTitle.trim().length > 0
            ? `
          <div class="cc-comp-dispatch-extra">
            <input type="hidden" name="todoBotId" value="${esc(state.dispatchBotKey)}" />
            ${renderCustomSelect({
              id: 'dispatch-bot-comp',
              kind: 'dispatch-bot',
              value: state.dispatchBotKey,
              ariaLabel: '选择目标 Bot',
              placement: 'bottom',
              align: 'left',
              variant: 'field',
              fullWidth: true,
              options:
                botOptions.length > 0
                  ? botOptions.map((opt) => ({
                      value: opt.key,
                      label: opt.botName || opt.label,
                      meta: opt.hostLabel || ''
                    }))
                  : [{ value: '', label: '暂未发现可用 Bot' }]
            })}
            <button type="submit" class="cc-btn cc-btn-primary cc-btn-sm" ${state.dispatchBusy ? 'disabled' : ''}>派单</button>
          </div>`
            : ''
        }
      </form>

      <!-- Pinned: 待拍板 & 异常 -->
      ${
        data.attentionItems.length > 0
          ? `
        <section class="cc-comp-sec" aria-label="待拍板与异常">
          <div class="cc-comp-sec-head">
            <h2 class="cc-comp-sec-title"><span class="cc-dot is-warning"></span><span>待拍板 &amp; 异常</span></h2>
            <span class="cc-col-count">${data.attentionItems.length}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${data.attentionItems
              .slice(0, 4)
              .map(
                (item) => `
              <article class="cc-comp-action-card">
                ${renderBotAvatar({ botName: item.source }, 'md', item.tagTone === 'warning' ? 'attention' : null)}
                <div class="cc-comp-action-main">
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span class="cc-tag is-${item.tagTone}">${esc(item.tag)}</span>
                    <span class="cc-mono" style="font-size:12px;color:var(--on-surface-muted);">${esc(formatHostName(item.hostLabel, item.environment, true))}</span>
                  </div>
                  <div class="cc-card-title cc-clamp-2" style="font-weight:500;">${esc(item.title)}</div>
                </div>
                ${
                  item.primaryAction
                    ? `<button type="button" class="cc-btn cc-btn-xs ${item.tagTone === 'warning' ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="${item.primaryAction.action}" data-payload="${esc(JSON.stringify(item.primaryAction.payload))}">${esc(item.primaryAction.label === '立即重跑' ? '重跑' : item.primaryAction.label)}</button>`
                    : ''
                }
              </article>`
              )
              .join('')}
          </div>
        </section>`
          : ''
      }

      <!-- Live Execution Section -->
      <section class="cc-comp-sec" aria-label="正在执行">
        <div class="cc-comp-sec-head">
          <h2 class="cc-comp-sec-title"><span class="cc-dot is-success"></span><span>正在执行</span></h2>
          <span class="cc-col-count">${data.inProgressItems.length}</span>
        </div>
        ${
          data.inProgressItems.length === 0
            ? '<div class="cc-empty-col">当前全机空闲，没有正在运行的后台任务</div>'
            : `<div class="cc-comp-list">
                ${(state.sidebarLiveExpanded ? data.inProgressItems : data.inProgressItems.slice(0, 6))
                  .map((item) => {
                    const isNonBot = item.isBotSpawned === false
                    const primaryLine = isNonBot || item.kind === 'terminal' ? item.title : item.source || item.title
                    let secondaryLine = item.kind === 'worktree_agent' && isNonBot ? item.subtitle : item.title
                    if (secondaryLine && secondaryLine.startsWith(`${primaryLine} · `)) {
                      secondaryLine = secondaryLine.slice(primaryLine.length + 3)
                    }
                    if (!secondaryLine || secondaryLine === primaryLine) {
                      secondaryLine =
                        item.subtitle && item.subtitle !== primaryLine
                          ? item.subtitle
                          : `${item.tag} · 运行中`
                    }
                    const stalled = isCompItemStalled(item)
                    const visual = isNonBot
                      ? renderTaskIconTile(item.bgOrigin || item.kind, !stalled, 'md')
                      : renderBotAvatar({ botId: item.task?.botId, botName: item.task?.botName || primaryLine }, 'md')
                    return `
                  <button
                    type="button"
                    class="cc-comp-row"
                    data-action="${item.task ? 'focus-task' : ''}"
                    data-payload="${esc(JSON.stringify(item.task || {}))}"
                  >
                    ${visual}
                    <div class="cc-comp-row-main">
                      <span style="display:flex;align-items:center;gap:5px;min-width:0;">
                        <span class="cc-card-title cc-truncate ${isNonBot ? 'cc-mono' : ''}" style="font-size:12px;">${esc(primaryLine)}</span>
                        ${stalled ? '<span class="cc-tag is-error">超时</span>' : item.isBotSpawned === false ? '<span class="cc-tag is-primary">非 Bot</span>' : ''}
                      </span>
                      <span class="cc-card-sub cc-truncate">${esc(secondaryLine)}</span>
                    </div>
                    <div class="cc-comp-row-side">
                      <span class="cc-mono cc-live-inline" style="font-size:12px;color:var(--${stalled ? 'error' : 'primary'});">${stalled ? ICONS.alert() : ICONS.spinner()}<span>${esc(item.elapsedText)}</span></span>
                      <span class="cc-mono" style="font-size:12px;color:var(--on-surface-muted);">${esc(formatHostName(item.hostLabel, item.environment, true))}</span>
                    </div>
                  </button>`
                  })
                  .join('')}
                ${
                  data.inProgressItems.length > 6
                    ? `<button type="button" class="cc-comp-expand-btn cc-num" data-action="toggle-sidebar-live">${state.sidebarLiveExpanded ? '收起部分执行中任务' : `展开全部 ${data.inProgressItems.length} 项执行中任务`}</button>`
                    : ''
                }
              </div>`
        }
      </section>

      <!-- Collapsible Today Completed -->
      <section class="cc-comp-sec" aria-label="今日已完成">
        <div class="cc-comp-sec-head">
          <h2 class="cc-comp-sec-title"><span>今日已完成</span></h2>
          <span class="cc-col-count">${data.completedItems.length}</span>
        </div>
        ${
          data.completedItems.length === 0
            ? '<div class="cc-empty-col">今日尚无已完成任务</div>'
            : `<div class="cc-comp-list">
                ${visibleDone
                  .map(
                    (item) => `
                  <button
                    type="button"
                    class="cc-comp-row"
                    data-action="${item.runId ? 'inspect-run' : item.focusPayload ? 'focus-task' : ''}"
                    data-payload="${esc(JSON.stringify(item.runId ? { runId: item.runId } : item.focusPayload || {}))}"
                  >
                    ${
                      item.kind === 'worktree_agent' || item.kind === 'terminal'
                        ? renderTaskIconTile(item.kind === 'terminal' ? 'terminal' : 'independent_agent', false, 'sm')
                        : renderBotAvatar({ botId: item.focusPayload?.botId, botName: item.actor }, 'sm')
                    }
                    <div class="cc-comp-row-main">
                      <span class="cc-card-title cc-truncate" style="font-weight:500;font-size:12px;">${esc(item.title)}</span>
                      <span class="cc-card-sub cc-mono cc-truncate">${esc(formatHostName(item.hostLabel, item.environment, true))} · ${esc(item.actor)} · ${esc(item.timeLabel)}</span>
                    </div>
                    <span class="cc-mono" style="font-size:12px;color:var(--on-surface-muted);flex-shrink:0;">${esc(item.durationText || '完成')}</span>
                  </button>`
                  )
                  .join('')}
                ${
                  data.completedItems.length > 2
                    ? `<button type="button" class="cc-comp-expand-btn cc-num" data-action="toggle-sidebar-done">${state.sidebarDoneExpanded ? '收起完成记录' : `查看今日全部 ${data.completedItems.length} 项完成记录`}</button>`
                    : ''
                }
              </div>`
        }
      </section>
    </div>
  `
}

function renderCompanionWorkflow(data) {
  const allEdges = data.workflowEdges || []
  const filteredEdges = allEdges.filter((e) => {
    if (state.workflowFilter === 'active') return e.status === 'active' || e.status === 'waiting'
    if (state.workflowFilter === 'handoff') return e.kind === 'handoff'
    if (state.workflowFilter === 'independent') return e.kind === 'independent' || e.fromType === 'independent'
    return true
  })

  // Nest Level 3 workers spawned by a Level 2 receiver Bot cleanly underneath that Bot
  const receiverBotIds = new Set(filteredEdges.filter((e) => e.toType === 'bot').map((e) => e.toId))
  /** @type {Map<string, any[]>} */
  const nestedByMidBot = new Map()
  const topEdges = []
  for (const e of filteredEdges) {
    if (e.fromType === 'bot' && e.toType !== 'bot' && receiverBotIds.has(e.fromId)) {
      const list = nestedByMidBot.get(e.fromId) || []
      list.push(e)
      nestedByMidBot.set(e.fromId, list)
    } else {
      topEdges.push(e)
    }
  }

  /** @type {Map<string, { key: string, fromType: string, fromId: string, fromLabel: string, hostLabel: string, environment: string | null, activeCount: number, edges: any[] }>} */
  const chainMap = new Map()
  for (const e of topEdges) {
    const key = `${e.fromType}:${e.fromId}`
    let chain = chainMap.get(key)
    if (!chain) {
      chain = {
        key,
        fromType: e.fromType,
        fromId: e.fromId,
        fromLabel: e.fromLabel,
        hostLabel: e.hostLabel,
        environment: e.environment,
        activeCount: 0,
        edges: []
      }
      chainMap.set(key, chain)
    }
    chain.edges.push(e)
    if (e.status === 'active' || e.status === 'waiting') chain.activeCount += 1
  }

  const chains = Array.from(chainMap.values()).sort((a, b) => {
    const aInd = a.fromType === 'independent' ? 1 : 0
    const bInd = b.fromType === 'independent' ? 1 : 0
    if (aInd !== bInd) return aInd - bInd
    if (b.activeCount !== a.activeCount) return b.activeCount - a.activeCount
    return b.edges.length - a.edges.length
  })

  const renderEdgeActions = (e) => {
    const matchedItem =
      e.itemNumber != null ? (data.botItems || []).find((it) => it.number === e.itemNumber) : null
    const targetBotId = e.toType === 'bot' ? e.toId : e.fromType === 'bot' ? e.fromId : null
    const targetBotName = e.toType === 'bot' ? e.toLabel : e.fromType === 'bot' ? e.fromLabel : null
    const canOpenChat = Boolean(e.chatSessionId && targetBotId)
    const canFocus = Boolean(e.worktreeId || e.terminalHandle)
    const canLog = Boolean(e.dispatchId || e.terminalHandle)
    if (!canOpenChat && !canFocus && !canLog && !matchedItem) return ''
    return `
      <div class="cc-wf-v-actions">
        ${
          canOpenChat
            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: targetBotId, botName: targetBotName, chatSessionId: e.chatSessionId, worktreeId: e.worktreeId, environment: e.environment }))}">会话</button>`
            : ''
        }
        ${
          canFocus
            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify({ worktreeId: e.worktreeId, terminalHandle: e.terminalHandle, environment: e.environment }))}">聚焦</button>`
            : ''
        }
        ${
          canLog
            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="read-job-log" data-payload="${esc(JSON.stringify({ dispatchId: e.dispatchId, terminalHandle: e.terminalHandle, title: e.title, environment: e.environment, worktreeId: e.worktreeId, isRetained: e.status === 'waiting' && Boolean(e.dispatchId) }))}">日志</button>`
            : ''
        }
        ${
          e.status === 'waiting' && e.dispatchId
            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="release-worker" data-dispatch-id="${esc(e.dispatchId)}" data-env="${esc(e.environment || '')}">释放终端</button>`
            : ''
        }
        ${
          matchedItem
            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="inspect-item" data-payload="${esc(JSON.stringify({ uid: matchedItem.uid }))}">事项 #${matchedItem.number}</button>`
            : ''
        }
      </div>`
  }

  const edgeToneClass = (e) =>
    e.status === 'active'
      ? 'is-active'
      : e.status === 'waiting'
        ? 'is-waiting'
        : e.status === 'failed'
          ? 'is-failed'
          : e.kind === 'handoff'
            ? 'is-handoff'
            : ''

  const stateText = (e) =>
    ({ active: '执行中', waiting: '待拍板', failed: '异常', done: '已完成' }[e.status] || '已完成')

  const renderNodeRow = (e, isSub = false) => {
    const isExp = state.expandedWfEdgeId === e.id
    const isBotTarget = e.toType === 'bot'
    const visual = isBotTarget
      ? renderBotAvatar({ botId: e.toId, botName: e.toLabel }, 'xs')
      : renderTaskIconTile(
          e.toType === 'worker' ? 'supervised_worker' : e.toType === 'automation' ? 'automation' : 'independent_agent',
          e.status === 'active',
          'sm'
        )
    const desc = `${e.title}${e.itemNumber != null ? ` #${e.itemNumber}` : ''}`
    return `
      <button
        type="button"
        class="cc-wf-v-item ${isExp ? 'is-expanded' : ''} ${!isBotTarget ? 'is-icon-row' : ''}"
        data-action="toggle-wf-edge"
        data-wf-edge-id="${esc(e.id)}"
        aria-expanded="${isExp ? 'true' : 'false'}"
      >
        <span class="cc-wf-v-item-top">
          ${visual}
          <span class="cc-wf-v-name">${esc(e.toLabel)}</span>
          <span class="cc-wf-v-state is-${esc(e.status)}">${e.status === 'active' ? ICONS.spinner() : ''}<span>${stateText(e)}</span></span>
          ${!isSub ? `<span class="cc-mono" style="font-size:11px;color:var(--on-surface-muted);flex-shrink:0;">${formatRelTime(e.updatedAtMs)}</span>` : ''}
        </span>
        <span class="cc-wf-v-desc">${esc(desc)}</span>
      </button>
      ${isExp ? renderEdgeActions(e) : ''}`
  }

  return `
    <div class="cc-wf-v-wrap">
      <div class="cc-wf-v-head">
        <div style="display:flex;align-items:center;gap:6px;">
          <h2 class="cc-comp-sec-title">协同工作流</h2>
          ${
            data.activeFlowCount > 0
              ? `<span class="cc-tag is-primary">${ICONS.spinner()}<span>${data.activeFlowCount} 活跃</span></span>`
              : `<span class="cc-col-count">${allEdges.length}</span>`
          }
        </div>
        <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="open-popout-workflow">
          ${ICONS.popout()}
          <span>横向大图</span>
        </button>
      </div>

      <div class="cc-seg" style="width:100%;" role="group" aria-label="竖向工作流筛选">
        <button type="button" style="flex:1;" class="cc-seg-btn ${state.workflowFilter === 'all' ? 'is-active' : ''}" data-action="wf-filter" data-value="all">全部 ${allEdges.length}</button>
        <button type="button" style="flex:1;" class="cc-seg-btn ${state.workflowFilter === 'active' ? 'is-active' : ''}" data-action="wf-filter" data-value="active">进行中</button>
        <button type="button" style="flex:1;" class="cc-seg-btn ${state.workflowFilter === 'handoff' ? 'is-active' : ''}" data-action="wf-filter" data-value="handoff">Bot 互交</button>
        <button type="button" style="flex:1;" class="cc-seg-btn ${state.workflowFilter === 'independent' ? 'is-active' : ''}" data-action="wf-filter" data-value="independent">非 Bot</button>
      </div>

      ${
        chains.length === 0
          ? '<div class="cc-empty-col">当前筛选下暂无协同交付或后台支线</div>'
          : chains
              .map((chain) => {
                const rootVisual =
                  chain.fromType === 'bot'
                    ? renderBotAvatar({ botId: chain.fromId, botName: chain.fromLabel }, 'sm')
                    : renderTaskIconTile('independent_agent', chain.activeCount > 0, 'sm')
                const usedNestedIds = new Set()
                return `
                  <article class="cc-wf-v-chain">
                    <div class="cc-wf-v-root">
                      <div class="cc-wf-v-root-left">
                        ${rootVisual}
                        <span class="cc-card-title cc-truncate" style="font-size:12.5px;">${esc(chain.fromLabel)}</span>
                      </div>
                      <span class="cc-mono" style="font-size:11px;color:var(--on-surface-muted);flex-shrink:0;">${chain.edges.length} 项</span>
                    </div>

                    <div class="cc-wf-v-branches ${chain.activeCount > 0 ? 'is-active-rail' : ''}">
                      ${chain.edges
                        .map((e) => {
                          const nestedChildren =
                            e.toType === 'bot' && !usedNestedIds.has(e.toId)
                              ? nestedByMidBot.get(e.toId) || []
                              : []
                          if (nestedChildren.length > 0) usedNestedIds.add(e.toId)
                          return `
                            <div class="cc-wf-v-step ${edgeToneClass(e)}">
                              ${renderNodeRow(e, false)}
                              ${
                                nestedChildren.length > 0
                                  ? `
                                <div class="cc-wf-v-subbranches">
                                  ${nestedChildren
                                    .map(
                                      (sub) => `
                                    <div class="cc-wf-v-substep ${edgeToneClass(sub)}">
                                      ${renderNodeRow(sub, true)}
                                    </div>`
                                    )
                                    .join('')}
                                </div>`
                                  : ''
                              }
                            </div>`
                        })
                        .join('')}
                    </div>
                  </article>`
              })
              .join('')
      }
    </div>
  `
}

function renderCompanionOps(data) {
  const cm = data.costMetrics
  const gm = data.gameMode
  const gpu = state.snapshot?.gpuStatus
  const maxBotRuns = Math.max(1, ...(cm.topBots || []).map((b) => b.realRuns7d || 0))

  return `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="cc-wf-v-head">
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="switch-tab" data-tab="board" aria-label="返回看板">${ICONS.arrowLeft()}<span>看板</span></button>
          <h2 class="cc-comp-sec-title">算力与运维</h2>
        </div>
        <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="open-popout-ops">
          ${ICONS.popout()}
          <span>大屏展开</span>
        </button>
      </div>

      ${
        data.stalledTasks.length > 0
          ? `
        <div class="cc-stalled-strip" style="padding:10px;">
          <div class="cc-stalled-head" style="font-size:12px;">疑似卡死与超时 (${data.stalledTasks.length})</div>
          ${data.stalledTasks
            .slice(0, 4)
            .map(
              (st) => `
            <div class="cc-stalled-row" style="padding:7px 8px;">
              <div class="cc-stalled-main">
                <div class="cc-card-title cc-truncate" style="font-size:12px;">${esc(st.title)}</div>
                <div class="cc-card-sub cc-truncate">${esc(st.reason)}</div>
              </div>
              <button type="button" class="cc-btn cc-btn-xs cc-btn-danger" data-action="kill-stalled" data-payload="${esc(JSON.stringify(st))}">强停</button>
            </div>`
            )
            .join('')}
        </div>`
          : ''
      }

      <div class="cc-comp-action-card">
        <div class="cc-comp-action-main">
          <div class="cc-card-title" style="font-size:12.5px;">Windows 游戏模式</div>
          <div class="cc-card-sub">${gm.active ? `礼让中：已停 ${gm.pausedAutomations.length} 项定时` : gpu && gpu.online ? `RTX 显存 ${(gpu.vramUsedMb / 1024).toFixed(1)}/${Math.round(gpu.vramTotalMb / 1024)}G` : '一键卸显存并暂停 Win 定时'}</div>
        </div>
        <button type="button" class="cc-btn cc-btn-xs ${gm.active ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="toggle-game-mode" data-enable="${gm.active ? 'false' : 'true'}" ${state.gameModeBusy ? 'disabled' : ''}>${gm.active ? '恢复' : '开启'}</button>
      </div>

      <div class="cc-comp-kpi-2x2">
        <div class="cc-comp-kpi-tile">
          <span class="cc-comp-pulse-label">7日真实唤醒</span>
          <span class="cc-comp-kpi-num">${cm.realRuns7d}</span>
        </div>
        <div class="cc-comp-kpi-tile">
          <span class="cc-comp-pulse-label">GPT 按量 API</span>
          <span class="cc-comp-kpi-num" style="${cm.apiMeteredRuns7d > 0 ? 'color:var(--warning);' : ''}">${cm.apiMeteredRuns7d}</span>
        </div>
        <div class="cc-comp-kpi-tile">
          <span class="cc-comp-pulse-label">Gemini 订阅</span>
          <span class="cc-comp-kpi-num">${cm.subscriptionRuns7d}</span>
        </div>
        <div class="cc-comp-kpi-tile">
          <span class="cc-comp-pulse-label">Precheck 省流</span>
          <span class="cc-comp-kpi-num" style="color:var(--success);">${cm.skippedSaves7d}</span>
        </div>
      </div>

      ${
        (cm.topBots || []).length > 0
          ? `
        <div class="cc-comp-list">
          ${cm.topBots
            .slice(0, 5)
            .map((b) => {
              const pct = Math.max(6, Math.round(((b.realRuns7d || 0) / maxBotRuns) * 100))
              const isMetered = b.billingTier === 'api_metered'
              return `
                <div class="cc-heat-row" style="padding:8px 10px;">
                  <div class="cc-heat-top">
                    <span class="cc-card-title cc-truncate" style="font-size:12px;">${esc(b.botName)}</span>
                    <span class="cc-mono" style="font-size:11px;color:var(--on-surface-muted);">${isMetered ? 'API ' : ''}${b.realRuns7d} 次</span>
                  </div>
                  <div class="cc-heat-bar-track">
                    <div class="cc-heat-bar-fill ${isMetered ? 'is-metered' : ''}" style="width:${pct}%;"></div>
                  </div>
                </div>`
            })
            .join('')}
        </div>`
          : ''
      }

      <div class="cc-comp-action-card">
        <div class="cc-comp-action-main">
          <div class="cc-card-title" style="font-size:12.5px;">受管 Worker 保留终端</div>
          <div class="cc-card-sub">当前可释放 ${data.retainedWorkerCount} 个</div>
        </div>
        <button type="button" class="cc-btn cc-btn-xs ${data.retainedWorkerCount > 0 ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="release-all-retained" ${data.retainedWorkerCount === 0 || state.releaseBusy ? 'disabled' : ''}>一键释放</button>
      </div>
    </div>
  `
}

function renderCompanionWorkspaces(data) {
  const recentFlows = (data.workflowEdges || []).slice(0, 4)
  const bgJobs = (data.backgroundJobs || []).slice(0, 8)
  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="cc-comp-sec">
        <div class="cc-comp-sec-head">
          <h2 class="cc-comp-sec-title">协同交付与支线流向</h2>
          <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="switch-tab" data-tab="workflow">竖向工作流</button>
        </div>
        ${
          recentFlows.length === 0
            ? '<div class="cc-empty-col">暂无 Bot 互交或支线派发记录</div>'
            : `<div class="cc-comp-list">
                ${recentFlows
                  .map(
                    (e) => `
                  <div class="cc-comp-row" style="align-items:center;">
                    ${e.fromType === 'bot' ? renderBotAvatar({ botId: e.fromId, botName: e.fromLabel }, 'sm') : renderTaskIconTile('independent_agent', e.status === 'active', 'sm')}
                    <div class="cc-comp-row-main">
                      <span class="cc-card-title cc-flow-inline" style="font-size:12px;"><span class="cc-truncate">${esc(e.fromLabel)}</span>${ICONS.arrowRight()}<span class="cc-truncate">${esc(e.toLabel)}</span></span>
                      <span class="cc-card-sub cc-truncate">${esc(e.title)}</span>
                    </div>
                    <span class="cc-tag ${e.status === 'active' ? 'is-primary' : e.status === 'waiting' ? 'is-warning' : e.status === 'failed' ? 'is-error' : ''}">${e.status === 'active' ? ICONS.spinner() : ''}<span>${e.status === 'active' ? '进行中' : e.status === 'waiting' ? '待拍板' : e.status === 'failed' ? '异常' : '完成'}</span></span>
                  </div>`
                  )
                  .join('')}
              </div>`
        }
      </div>

      <div class="cc-comp-sec">
        <div class="cc-comp-sec-head">
          <h2 class="cc-comp-sec-title">全部后台任务（含非 Bot）</h2>
          <div style="display:flex;align-items:center;gap:6px;">
            ${
              data.retainedWorkerCount > 0
                ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="release-all-retained" ${state.releaseBusy ? 'disabled' : ''}>释放 ${data.retainedWorkerCount} 保留</button>`
                : ''
            }
            <span class="cc-col-count">${data.backgroundJobs.length}</span>
          </div>
        </div>
        ${
          bgJobs.length === 0
            ? '<div class="cc-empty-col">当前暂无后台支线或非 Bot 任务</div>'
            : `<div class="cc-comp-list">
                ${bgJobs
                  .map((job) => {
                    const visual =
                      job.isBotSpawned && job.ownerBotName
                        ? renderBotAvatar({ botId: job.ownerBotId, botName: job.ownerBotName }, 'sm')
                        : renderTaskIconTile(job.origin, job.status === 'running', 'sm')
                    const canFocus = Boolean(job.worktreeId || job.terminalHandle)
                    const canLog = Boolean(job.dispatchId || job.terminalHandle || job.runId)
                    return `
                    <div class="cc-comp-row" style="align-items:center;">
                      ${visual}
                      <div class="cc-comp-row-main">
                        <div style="display:flex;align-items:center;gap:5px;min-width:0;">
                          <span class="cc-card-title cc-truncate" style="font-size:12px;">${esc(job.title)}</span>
                          ${job.status === 'running' ? `<span class="cc-tag is-primary">${ICONS.spinner()}<span>运行</span></span>` : !job.isBotSpawned ? '<span class="cc-tag is-primary">非 Bot</span>' : ''}
                        </div>
                        <span class="cc-card-sub cc-mono cc-truncate">${esc(formatHostName(job.hostLabel, job.environment, true))} · ${esc(job.ownerBotName || job.workspaceName || '独立后台')}</span>
                      </div>
                      <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                        ${
                          canLog
                            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="read-job-log" data-payload="${esc(JSON.stringify({ dispatchId: job.dispatchId, terminalHandle: job.terminalHandle, runId: job.runId, title: job.title, environment: job.environment, worktreeId: job.worktreeId, isRetained: job.status === 'retained' }))}">日志</button>`
                            : ''
                        }
                        ${
                          canFocus
                            ? `<button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify({ worktreeId: job.worktreeId, terminalHandle: job.terminalHandle, environment: job.environment }))}">聚焦</button>`
                            : !canLog
                              ? `<span class="cc-tag">${job.status === 'running' ? '运行' : job.status === 'retained' ? '保留' : '结束'}</span>`
                              : ''
                        }
                      </div>
                    </div>`
                  })
                  .join('')}
              </div>`
        }
      </div>

      <div class="cc-comp-sec">
        <div class="cc-comp-sec-head">
          <h2 class="cc-comp-sec-title">跨机工作区</h2>
          <span class="cc-col-count">${data.worktrees.length}</span>
        </div>
        ${
          data.worktrees.length === 0
            ? '<div class="cc-empty-col">暂未发现 Orca 工作区</div>'
            : `<div class="cc-comp-list">
                ${data.worktrees
                  .slice(0, 12)
                  .map((wt) => {
                    const busy = wt.activeAgentCount + wt.activeTerminalCount
                    return `
                      <div class="cc-comp-row" style="align-items:center;">
                        <div class="cc-comp-row-main">
                          <div style="display:flex;align-items:center;gap:6px;">
                            <span class="cc-card-title cc-truncate" style="font-size:12px;">${esc(wt.displayName)}</span>
                            ${wt.attentionCount > 0 ? '<span class="cc-tag is-warning">待拍板</span>' : busy > 0 ? '<span class="cc-tag is-success">运行中</span>' : ''}
                          </div>
                          <span class="cc-card-sub cc-mono cc-truncate">${esc(formatHostName(wt.hostLabel, wt.environment, true))}${wt.branch ? ` · ${esc(wt.branch)}` : ''}</span>
                        </div>
                        <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify({ worktreeId: wt.id, environment: wt.environment }))}">打开</button>
                      </div>`
                  })
                  .join('')}
              </div>`
        }
      </div>
    </div>
  `
}

function renderCompanionBots(data) {
  return `
    <div class="cc-comp-sec">
      <div class="cc-comp-sec-head">
        <h2 class="cc-comp-sec-title">Bot 舰队</h2>
        <span class="cc-col-count">${data.bots.length}</span>
      </div>
      ${
        data.bots.length === 0
          ? '<div class="cc-empty-col">暂未发现 Bot</div>'
          : `<div class="cc-comp-list">
              ${data.bots
                .map((bot) => {
                  const statusBadge =
                    bot.status === 'working'
                      ? `<span class="cc-tag is-success">${ICONS.spinner()}<span>执行中</span></span>`
                      : bot.status === 'attention'
                        ? `<span class="cc-tag is-${bot.attentionReason === 'auto_failed' ? 'error' : 'warning'}">${bot.attentionReason === 'auto_failed' ? '异常' : '待拍板'}</span>`
                        : bot.status === 'paused'
                          ? '<span class="cc-tag">已暂停</span>'
                          : ''
                  return `
                    <div class="cc-comp-row" style="align-items:center;">
                      ${renderBotAvatar(bot, 'md', bot.status === 'working' || bot.status === 'attention' || bot.status === 'paused' ? bot.status : null)}
                      <button
                        type="button"
                        class="cc-comp-row-main"
                        style="text-align:left;"
                        data-action="open-chat"
                        data-payload="${esc(JSON.stringify({ botId: bot.id, botName: bot.name, chatSessionId: bot.latestSessionId, worktreeId: bot.worktreeId || null, environment: bot.environment }))}"
                        title="点击跳转至「${esc(bot.name)}」页面"
                      >
                        <span style="display:flex;align-items:center;gap:5px;min-width:0;">
                          <span class="cc-card-title cc-truncate" style="font-size:12px;">${esc(bot.name)}</span>
                          ${statusBadge}
                        </span>
                        <span class="cc-card-sub cc-mono cc-truncate">${esc(formatHostName(bot.hostLabel, bot.environment, true))} · ${esc(bot.modelLabel || bot.agent)}</span>
                      </button>
                      <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: bot.id, botName: bot.name, chatSessionId: bot.latestSessionId, worktreeId: bot.worktreeId || null, environment: bot.environment }))}">跳转</button>
                    </div>`
                })
                .join('')}
            </div>`
      }
    </div>
  `
}

function renderCompanionAutomations(data) {
  return `
    <div class="cc-comp-sec">
      <div class="cc-comp-sec-head">
        <h2 class="cc-comp-sec-title">自动化调度</h2>
        <span class="cc-col-count">${data.automations.length}</span>
      </div>
      ${
        data.automations.length === 0
          ? '<div class="cc-empty-col">暂无自动化定时任务</div>'
          : `<div class="cc-comp-list">
              ${data.automations
                .map((a) => {
                  const stateBadge = !a.enabled
                    ? '<span class="cc-tag">已暂停</span>'
                    : a.health && a.health.level !== 'ok'
                      ? `<span class="cc-tag is-${a.health.level === 'failing' || a.health.level === 'bot_missing' ? 'error' : 'warning'}">${esc(a.health.label || '异常')}</span>`
                      : a.hasPrecheck
                        ? '<span class="cc-tag">0-Token</span>'
                        : ''
                  return `
                  <div class="cc-comp-row" style="align-items:center;">
                    <div class="cc-comp-row-main">
                      <div style="display:flex;align-items:center;gap:5px;min-width:0;">
                        <span class="cc-card-title cc-truncate" style="font-size:12px;">${esc(a.name)}</span>
                        ${stateBadge}
                      </div>
                      <span class="cc-card-sub cc-mono cc-truncate">${esc(formatHostName(a.hostLabel, a.environment, true))} · ${esc(a.scheduleHuman)}</span>
                    </div>
                    <div style="display:flex;gap:4px;flex-shrink:0;">
                      <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="run-auto" data-payload="${esc(JSON.stringify({ automationId: a.id, environment: a.environment }))}">运行</button>
                      <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="toggle-auto-enabled" data-auto-id="${esc(a.id)}" data-enabled="${a.enabled ? 'false' : 'true'}" data-env="${esc(a.environment || '')}">${a.enabled ? '停' : '启'}</button>
                    </div>
                  </div>`
                })
                .join('')}
            </div>`
      }
    </div>
  `
}

/* ==========================================================================
   MODALS (⌘K Global Search, Run Inspector, Bot Cleanup, Settings, Pair Host)
   ========================================================================== */

function renderModal() {
  if (!state.modal) return ''

  if (state.modal === 'search') {
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal is-instant" role="dialog" aria-modal="true" aria-label="全机检索">
          <div class="cc-modal-head">
            <h2 class="cc-modal-title">⌘K 全机历史会话检索</h2>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            <form data-form="search" style="display:flex;gap:8px;">
              <input type="search" name="searchQuery" aria-label="全机检索关键词" class="cc-input" value="${esc(state.searchQuery)}" placeholder="输入关键词，跨全部在线主机搜索历史会话与结论…" autocomplete="off" />
              <button type="submit" class="cc-btn cc-btn-primary" ${state.searchLoading ? 'disabled' : ''}>${state.searchLoading ? '检索中…' : '检索'}</button>
            </form>
            ${state.searchError ? `<div class="cc-banner is-error">${esc(state.searchError)}</div>` : ''}
            ${
              state.searchHits.length === 0
                ? `<div class="cc-card-sub" style="padding:12px 0;">${state.searchQuery ? '未找到匹配会话，可换个关键词重试。' : '支持同时检索 Mac mini、Windows 与未来扩展的所有已配对在线主机。'}</div>`
                : `<div class="cc-comp-list">
                    ${state.searchHits
                      .map(
                        (h) => `
                      <button type="button" class="cc-comp-row" data-action="focus-task" data-payload="${esc(JSON.stringify({ botId: h.botId, chatSessionId: h.chatSessionId || h.sessionId, environment: h.environment }))}">
                        <div class="cc-comp-row-main">
                          <span class="cc-card-title cc-truncate">${esc(h.title)}</span>
                          <span class="cc-card-sub cc-mono">${esc(formatHostName(h.hostLabel, h.environment))} · ${esc(h.botName || h.agent)}${h.cwd ? ` · ${esc(h.cwd)}` : ''}</span>
                        </div>
                        <span class="cc-mono" style="font-size:12px;color:var(--on-surface-muted);flex-shrink:0;">${formatRelTime(h.updatedAtMs)}</span>
                      </button>`
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      </div>
    `
  }

  if (state.modal === 'item') {
    const it = (state.snapshot?.botItems || []).find((x) => x.uid === state.inspectedItemUid)
    if (!it) return ''
    const statusMap = {
      needs_you: { text: '需要你确认', tone: 'warning' },
      working: { text: '推进中', tone: 'success' },
      waiting: { text: '等待中', tone: 'primary' },
      planned: { text: '计划中', tone: 'primary' },
      done: { text: '已完成', tone: 'success' },
      canceled: { text: '已取消', tone: 'neutral' }
    }[it.status] || { text: it.status, tone: 'neutral' }
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal" role="dialog" aria-modal="true" aria-label="事项详情">
          <div class="cc-modal-head">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                <span class="cc-item-num">#${it.number}</span>
                <span class="cc-tag ${statusMap.tone !== 'neutral' ? `is-${statusMap.tone}` : ''}">${statusMap.text}</span>
                <span class="cc-item-bot">${esc(it.botName)}</span>
              </div>
              <h2 class="cc-modal-title">${esc(it.title)}</h2>
            </div>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            <div class="cc-detail-sec">
              <h3 class="cc-detail-sec-title">目标与验收标准</h3>
              <p class="cc-card-sub" style="font-size:13px;line-height:1.6;">${esc(it.doneMeans || '暂无额外说明')}</p>
            </div>
            ${
              it.closeNote
                ? `<div class="cc-detail-sec">
                    <h3 class="cc-detail-sec-title">结项说明</h3>
                    <p class="cc-card-sub" style="font-size:13px;line-height:1.6;">${esc(it.closeNote)}</p>
                  </div>`
                : ''
            }
            <div class="cc-card-sub cc-mono" style="display:flex;gap:14px;flex-wrap:wrap;">
              <span>更新于 ${formatRelTime(it.lastActivityAtMs)}</span>
              ${it.closedAtMs ? `<span>关闭于 ${formatRelTime(it.closedAtMs)}</span>` : ''}
            </div>
          </div>
          <div class="cc-modal-foot">
            ${
              it.botId
                ? `<button type="button" class="cc-btn cc-btn-primary" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: it.botId, botName: it.botName, chatSessionId: it.chatId, environment: it.environment }))}">打开关联会话</button>`
                : ''
            }
            <button type="button" class="cc-btn" data-action="close-modal">关闭</button>
          </div>
        </div>
      </div>
    `
  }

  if (state.modal === 'run') {
    const run = (state.snapshot?.runs || []).find((r) => r.id === state.inspectedRunId)
    if (!run) return ''
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal" role="dialog" aria-modal="true" aria-label="运行详情">
          <div class="cc-modal-head">
            <div>
              <h2 class="cc-modal-title">${esc(run.automationName)}</h2>
              <div class="cc-card-sub cc-mono">${esc(formatHostName(run.hostLabel, run.environment))} · ${esc(run.botName)} · ${formatClock(run.timestampMs)}${run.durationMs ? ` · 耗时 ${formatDuration(run.durationMs)}` : ''}</div>
            </div>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            ${run.error ? `<div class="cc-banner is-error">${esc(run.error)}</div>` : ''}
            ${
              run.precheck
                ? `<div class="cc-detail-sec">
                    <h3 class="cc-detail-sec-title">Precheck 门禁结果（退出码 ${run.precheck.exitCode ?? '—'}）</h3>
                    <div class="cc-log-well">$ ${esc(run.precheck.command)}${run.precheck.stdout ? `\n${esc(run.precheck.stdout)}` : ''}${run.precheck.stderr ? `\n${esc(run.precheck.stderr)}` : ''}</div>
                  </div>`
                : ''
            }
            <div class="cc-detail-sec">
              <h3 class="cc-detail-sec-title">执行输出快照</h3>
              <div class="cc-md">${run.outputMarkdown ? renderSafeMarkdown(run.outputMarkdown) : `<p>${esc(run.summaryText)}</p>`}</div>
            </div>
          </div>
          <div class="cc-modal-foot">
            ${
              run.chatSessionId && run.botId
                ? `<button type="button" class="cc-btn cc-btn-subtle" data-action="open-chat" data-payload="${esc(JSON.stringify({ botId: run.botId, botName: run.botName, chatSessionId: run.chatSessionId, environment: run.environment }))}">打开原会话</button>`
                : ''
            }
            ${
              run.automationId
                ? `<button type="button" class="cc-btn cc-btn-primary" data-action="run-auto" data-payload="${esc(JSON.stringify({ automationId: run.automationId, environment: run.environment }))}">立即重跑</button>`
                : ''
            }
            <button type="button" class="cc-btn" data-action="close-modal">关闭</button>
          </div>
        </div>
      </div>
    `
  }

  if (state.modal === 'cleanup' && state.cleanupBot) {
    const bot = state.cleanupBot
    const p = state.cleanupPreview
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal" role="dialog" aria-modal="true" aria-label="清理闲置会话">
          <div class="cc-modal-head">
            <h2 class="cc-modal-title">清理「${esc(bot.name)}」闲置旧会话</h2>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            <div class="cc-card-sub">将自动保护 Home 主会话与当前运行中的会话，仅收口超出静默天数的历史会话（历史记录保留可随时重新打开）。</div>
            <div class="cc-seg" role="group" aria-label="静默天数">
              ${[1, 3, 7, 14]
                .map(
                  (d) =>
                    `<button type="button" class="cc-seg-btn ${state.cleanupDays === d ? 'is-active' : ''}" data-action="cleanup-days" data-days="${d}">超过 ${d} 天</button>`
                )
                .join('')}
            </div>
            ${
              state.cleanupLoading
                ? '<div class="cc-card-sub">正在扫描可安全清理的旧会话…</div>'
                : p && p.ok
                  ? `<div class="cc-log-well">总会话数：${p.totalChats} 条\n受保护会话：${p.protectedCount} 条\n可安全收口：${p.closableCount} 条${p.sampleTitles?.length ? `\n示例：${p.sampleTitles.join(' / ')}` : ''}</div>`
                  : `<div class="cc-banner is-error">${esc(p?.message || '扫描失败')}</div>`
            }
          </div>
          <div class="cc-modal-foot">
            <button type="button" class="cc-btn" data-action="close-modal">取消</button>
            <button type="button" class="cc-btn cc-btn-primary" data-action="execute-cleanup" ${!p?.ok || p.closableCount === 0 || state.cleanupExecuting ? 'disabled' : ''}>${state.cleanupExecuting ? '清理中…' : `确认收口 ${p?.closableCount ?? 0} 条`}</button>
          </div>
        </div>
      </div>
    `
  }

  if (state.modal === 'job-log' && state.jobLogModal) {
    const jm = state.jobLogModal
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal" style="max-width:740px;" role="dialog" aria-modal="true" aria-label="后台尾部日志">
          <div class="cc-modal-head">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:2px;">
                <h2 class="cc-modal-title">${esc(jm.title)}</h2>
                ${jm.status ? `<span class="cc-tag">${esc(jm.status)}</span>` : ''}
                ${jm.source ? `<span class="cc-mono" style="font-size:11px;color:var(--on-surface-muted);">${esc(jm.source)}</span>` : ''}
              </div>
              <div class="cc-card-sub cc-mono">${esc(jm.dispatchId || jm.terminalHandle || jm.runId || '')}${jm.environment ? ` · ${esc(jm.environment)}` : ''}</div>
            </div>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            ${
              jm.loading
                ? '<div class="cc-card-sub">正在读取后台尾部日志…</div>'
                : jm.error
                  ? `<div class="cc-banner is-error">${esc(jm.error)}</div>`
                  : `<pre class="cc-log-terminal">${esc((jm.lines || []).join('\n'))}</pre>`
            }
          </div>
          <div class="cc-modal-foot">
            <button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="refresh-job-log" ${jm.loading ? 'disabled' : ''}>刷新日志</button>
            ${
              jm.worktreeId || jm.terminalHandle
                ? `<button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="focus-task" data-payload="${esc(JSON.stringify({ worktreeId: jm.worktreeId, terminalHandle: jm.terminalHandle, environment: jm.environment }))}">聚焦窗口</button>`
                : ''
            }
            ${
              jm.isRetained && jm.dispatchId
                ? `<button type="button" class="cc-btn cc-btn-sm cc-btn-subtle" data-action="release-worker" data-dispatch-id="${esc(jm.dispatchId)}" data-env="${esc(jm.environment || '')}">释放终端</button>`
                : ''
            }
            ${
              !jm.isRetained && jm.dispatchId
                ? `<button type="button" class="cc-btn cc-btn-sm cc-btn-danger" data-action="stop-worker" data-dispatch-id="${esc(jm.dispatchId)}" data-env="${esc(jm.environment || '')}">强制终止</button>`
                : ''
            }
            <button type="button" class="cc-btn cc-btn-sm cc-btn-primary" data-action="close-modal">关闭</button>
          </div>
        </div>
      </div>
    `
  }

  if (state.modal === 'settings') {
    const settings = state.snapshot?.settings || {
      pollIntervalSeconds: 30,
      notificationsEnabled: true,
      includeWindowsRemote: true,
      maxRunsFetch: 200,
      gpuHubUrl: ''
    }
    const gpu = state.snapshot?.gpuStatus
    const gm = state.snapshot?.gameMode || { active: false, pausedAutomations: [] }
    const gpuInputVal = state.settingsGpuDraft !== null ? state.settingsGpuDraft : settings.gpuHubUrl || ''
    const gpuDisabled = /^(off|none|false|disabled)$/i.test((settings.gpuHubUrl || '').trim())
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal" role="dialog" aria-modal="true" aria-label="控制台设置">
          <div class="cc-modal-head">
            <div>
              <h2 class="cc-modal-title">Orca 控制台设置</h2>
              <div class="cc-card-sub">所有更改立即生效并自动持久化到本地插件配置</div>
            </div>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            <!-- Group 1: Appearance & Notifications -->
            <div class="cc-settings-group">
              <div class="cc-settings-group-title">外观与提醒</div>
              <div class="cc-setting-row">
                <div class="cc-setting-info">
                  <div class="cc-card-title">界面明暗主题</div>
                  <div class="cc-card-sub">跟随系统或手动锁定浅色/深色</div>
                </div>
                <div class="cc-seg" role="group" aria-label="界面明暗主题">
                  <button type="button" class="cc-seg-btn ${state.theme === 'auto' ? 'is-active' : ''}" data-action="set-theme" data-theme="auto">自动</button>
                  <button type="button" class="cc-seg-btn ${state.theme === 'light' ? 'is-active' : ''}" data-action="set-theme" data-theme="light">浅色</button>
                  <button type="button" class="cc-seg-btn ${state.theme === 'dark' ? 'is-active' : ''}" data-action="set-theme" data-theme="dark">深色</button>
                </div>
              </div>

              <div class="cc-setting-row">
                <div class="cc-setting-info">
                  <div class="cc-card-title">异常与待拍板桌面通知</div>
                  <div class="cc-card-sub">仅在新发失败或需人工拍板时弹窗提醒</div>
                </div>
                <button type="button" class="cc-btn cc-btn-xs ${settings.notificationsEnabled ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="toggle-notify" ${state.settingsBusy ? 'disabled' : ''}>
                  ${settings.notificationsEnabled ? '已开启' : '已关闭'}
                </button>
              </div>
            </div>

            <!-- Group 2: Polling & Multi-host Aggregation -->
            <div class="cc-settings-group">
              <div class="cc-settings-group-title">同步与多机聚合</div>
              <div class="cc-setting-row">
                <div class="cc-setting-info">
                  <div class="cc-card-title">后台轮询周期</div>
                  <div class="cc-card-sub">自动同步全机任务与运行记录的频率</div>
                </div>
                <div class="cc-seg" role="group" aria-label="后台轮询周期">
                  ${POLL_CYCLE.map(
                    (sec) =>
                      `<button type="button" class="cc-seg-btn ${settings.pollIntervalSeconds === sec ? 'is-active' : ''}" data-action="set-poll" data-sec="${sec}">${sec}s</button>`
                  ).join('')}
                </div>
              </div>

              <div class="cc-setting-row">
                <div class="cc-setting-info">
                  <div class="cc-card-title">合并所有已配对远端节点</div>
                  <div class="cc-card-sub">并行聚合远端主机，单节点离线自动降级</div>
                </div>
                <button type="button" class="cc-btn cc-btn-xs ${settings.includeWindowsRemote ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="toggle-remote-merge" ${state.settingsBusy ? 'disabled' : ''}>
                  ${settings.includeWindowsRemote ? '已开启' : '仅看本机'}
                </button>
              </div>

              <div class="cc-setting-row">
                <div class="cc-setting-info">
                  <div class="cc-card-title">历史运行拉取上限</div>
                  <div class="cc-card-sub">用于覆盖今日、昨日与近 7 日统计</div>
                </div>
                <div class="cc-seg" role="group" aria-label="历史运行拉取上限">
                  ${MAX_RUNS_OPTIONS.map(
                    (n) =>
                      `<button type="button" class="cc-seg-btn ${settings.maxRunsFetch === n ? 'is-active' : ''}" data-action="set-max-runs" data-max-runs="${n}">${n}</button>`
                  ).join('')}
                </div>
              </div>
            </div>

            <!-- Group 3: GPU Hub & Game Mode -->
            <div class="cc-settings-group">
              <div class="cc-settings-group-title">GPU 算力遥测与礼让</div>
              <form class="cc-gpu-form" data-form="settings-gpu">
                <label class="cc-field">
                  <span class="cc-field-label">GPU Hub 状态接口地址（可选）</span>
                  <input
                    type="text"
                    name="gpuHubUrl"
                    class="cc-input cc-mono"
                    value="${esc(gpuInputVal)}"
                    placeholder="http://192.168.x.x:18081/health（留空仅探本机，填 off 关闭）"
                    autocomplete="off"
                  />
                </label>
                <div class="cc-gpu-actions">
                  <button type="submit" class="cc-btn cc-btn-xs cc-btn-primary" ${state.settingsBusy ? 'disabled' : ''}>${state.settingsBusy ? '检测中…' : '保存并测试'}</button>
                  <button type="button" class="cc-btn cc-btn-xs cc-btn-subtle" data-action="preset-gpu-url" data-url="" ${state.settingsBusy ? 'disabled' : ''}>仅探本机</button>
                  <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="preset-gpu-url" data-url="off" ${state.settingsBusy ? 'disabled' : ''}>关闭探测</button>
                </div>
              </form>
              <div class="cc-log-well">${
                gpuDisabled
                  ? '状态：已手动关闭 GPU Hub 显存探测'
                  : gpu && gpu.online
                    ? `在线：${esc(gpu.gpuName)} · 空闲 ${(gpu.vramFreeMb / 1024).toFixed(1)} / ${(gpu.vramTotalMb / 1024).toFixed(1)} GB${gpu.gamingBusy ? '（高占用礼让中）' : '（可承接算力任务）'}`
                    : '当前未检测到在线 GPU Hub（如有远端算力机，请填写上方地址并点「保存并测试」）'
              }</div>

              <div class="cc-setting-row">
                <div class="cc-setting-info">
                  <div class="cc-card-title">Windows 游戏模式 / 算力礼让</div>
                  <div class="cc-card-sub">一键卸显存并暂停 Windows 定时任务，退出时自动恢复</div>
                </div>
                <button type="button" class="cc-btn cc-btn-xs ${gm.active ? 'cc-btn-primary' : 'cc-btn-subtle'}" data-action="toggle-game-mode" data-enable="${gm.active ? 'false' : 'true'}" ${state.gameModeBusy ? 'disabled' : ''}>
                  ${gm.active ? '退出并恢复' : '开启礼让'}
                </button>
              </div>
            </div>
          </div>
          <div class="cc-modal-foot" style="justify-content:space-between;">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="open-modal" data-modal="pair">配对新主机</button>
              <button type="button" class="cc-btn cc-btn-xs cc-btn-ghost" data-action="reset-settings" ${state.settingsBusy ? 'disabled' : ''}>恢复默认</button>
            </div>
            <button type="button" class="cc-btn cc-btn-sm cc-btn-primary" data-action="close-modal">完成</button>
          </div>
        </div>
      </div>
    `
  }

  if (state.modal === 'pair') {
    const cmd = 'npm run deploy:fleet'
    return `
      <div class="cc-modal-backdrop" data-action="close-modal-backdrop">
        <div class="cc-modal" role="dialog" aria-modal="true" aria-label="配对新主机">
          <div class="cc-modal-head">
            <h2 class="cc-modal-title">扩展配对新主机（支持任意多台电脑）</h2>
            <button type="button" class="cc-btn cc-btn-ghost cc-btn-icon-sm" data-action="close-modal" aria-label="关闭">${ICONS.close()}</button>
          </div>
          <div class="cc-modal-body">
            <div class="cc-card-sub">本控制台原生支持 N 台已配对主机并行聚合与独立超时降级，离线节点不会拖慢主看板。</div>
            <div class="cc-log-well">1. 在新电脑的 Orca 中通过配对码完成环境配对（orca environment list 可见）
2. 本插件会自动探测所有已配对环境并纳入左侧主机列表
3. 如需批量同步安装插件到多台主机，在仓库根目录配置 fleet-targets.json 后执行：
   ${cmd}</div>
          </div>
          <div class="cc-modal-foot">
            <button type="button" class="cc-btn cc-btn-subtle" data-action="copy-text" data-text="${cmd}">复制部署命令</button>
            <button type="button" class="cc-btn cc-btn-primary" data-action="close-modal">知道了</button>
          </div>
        </div>
      </div>
    `
  }

  return ''
}

/* ==========================================================================
   MAIN RENDER LOOP (Preserves focus inside inputs when possible)
   ========================================================================== */

function render() {
  const root = document.getElementById('app')
  if (!root) return

  const activeEl = document.activeElement
  const activeName = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement ? activeEl.name : null
  const selStart = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement ? activeEl.selectionStart : null
  const selEnd = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement ? activeEl.selectionEnd : null
  const prevScrollY = window.scrollY
  const prevModalBody = root.querySelector('.cc-modal-body')
  const prevModalScrollTop = prevModalBody ? prevModalBody.scrollTop : 0

  if (state.loading && !state.snapshot) {
    root.innerHTML = '<div class="cc-boot">正在同步多机 Orca 控制台数据…</div>'
    return
  }

  const data = getViewData()
  // Keep dispatchBotKey synchronized with active host options
  const botOptions = getDispatchBotOptions()
  if (botOptions.length > 0 && !botOptions.some((o) => o.key === state.dispatchBotKey)) {
    state.dispatchBotKey = botOptions[0].key
  }
  const shellHtml = isDesktopLayout() ? renderDesktopShell(data) : renderCompanionShell(data)
  const modalHtml = renderModal()
  const toastHtml = state.toast
    ? `<div class="cc-toast ${state.toast.isError ? 'is-error' : ''}" role="status">${esc(state.toast.message)}</div>`
    : ''

  // Detach live 3D WebGL viewport before replacing innerHTML so its canvas & listeners survive
  if (office3dHostEl && office3dHostEl.parentNode) {
    office3dHostEl.remove()
  }

  root.innerHTML = shellHtml + modalHtml + toastHtml
  state.openSelectAnimate = false

  if (prevScrollY > 0) {
    window.scrollTo(0, prevScrollY)
  }
  if (prevModalScrollTop > 0) {
    const nextModalBody = root.querySelector('.cc-modal-body')
    if (nextModalBody) nextModalBody.scrollTop = prevModalScrollTop
  }

  syncOffice3D(data)
  if (isDesktopLayout() && state.tab === 'workflow') {
    requestAnimationFrame(() => drawWorkflowSvgEdges())
  }

  if (activeName) {
    const nextEl = root.querySelector(`[name="${activeName}"]`)
    if (nextEl instanceof HTMLInputElement || nextEl instanceof HTMLTextAreaElement) {
      nextEl.focus({ preventScroll: true })
      if (selStart !== null && selEnd !== null) {
        try {
          nextEl.setSelectionRange(selStart, selEnd)
        } catch {
          // Ignore for non-text inputs
        }
      }
    }
  }
}

/* ==========================================================================
   ACTIONS & EVENT DELEGATION
   ========================================================================== */

function updateOffice3DInspector(agent) {
  state.hovered3dAgent = agent
  const slot = document.getElementById('cc-3d-inspector-slot')
  if (!slot) return
  if (!agent) {
    slot.innerHTML = ''
    return
  }
  const statusLabel =
    agent.status === 'working'
      ? '编码干活中'
      : agent.status === 'attention'
        ? '需关注处理'
        : agent.status === 'paused'
          ? '已暂停休息'
          : '咖啡角待命'
  slot.innerHTML = `
    <div class="cc-3d-inspector">
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="cc-card-title">${esc(agent.name)}</span>
          <span class="cc-tag ${agent.status === 'working' ? 'is-success' : agent.status === 'attention' ? 'is-warning' : ''}">${statusLabel}</span>
          <span class="cc-mono cc-office-host">${esc(agent.hostLabel)}</span>
        </div>
        <div class="cc-card-sub cc-truncate">${esc(agent.taskLabel)}</div>
      </div>
    </div>
  `
}

function syncOffice3D(data) {
  const wants3D = isDesktopLayout() && state.tab === 'office'
  const mountTarget = wants3D ? document.querySelector('[data-office3d-mount="true"]') : null

  if (!wants3D || !mountTarget) {
    if (office3dCtrl) {
      office3dCtrl.destroy()
      office3dCtrl = null
    }
    if (office3dHostEl && office3dHostEl.parentNode) {
      office3dHostEl.remove()
    }
    office3dHostEl = null
    return
  }

  const agents = buildOfficeAgents(data, 11)
  const payload = { agents, onlineNodes: data.onlineNodes, workflowEdges: data.workflowEdges || [] }

  // Reuse existing mounted WebGL DOM container across re-renders so walking & camera never reset!
  if (office3dCtrl && office3dHostEl) {
    mountTarget.insertBefore(office3dHostEl, mountTarget.firstChild)
    office3dCtrl.sync(payload)
    updateOffice3DInspector(state.hovered3dAgent)
    return
  }

  if (office3dLoading) {
    if (office3dHostEl) {
      mountTarget.insertBefore(office3dHostEl, mountTarget.firstChild)
    }
    return
  }
  office3dLoading = true
  office3dError = null

  const host = document.createElement('div')
  host.className = 'cc-3d-viewport'
  const overlay = document.createElement('div')
  overlay.className = 'cc-3d-overlay'
  host.appendChild(overlay)
  office3dHostEl = host
  mountTarget.insertBefore(host, mountTarget.firstChild)

  void import('./office3d.mjs')
    .then(({ mountOffice3D }) => {
      office3dLoading = false
      const liveMount = document.querySelector('[data-office3d-mount="true"]')
      if (!isDesktopLayout() || state.tab !== 'office' || !liveMount) {
        host.remove()
        if (office3dHostEl === host) office3dHostEl = null
        return
      }
      if (host.parentNode !== liveMount) {
        liveMount.insertBefore(host, liveMount.firstChild)
      }
      office3dCtrl = mountOffice3D({
        container: host,
        overlayEl: overlay,
        initialNight: state.officeNightMode,
        onSelectAgent: async (agent) => {
          try {
            const rpc = agent.actionType === 'focus-task' ? 'radar.focusTask' : 'radar.openChat'
            const res = await callRpc(rpc, agent.actionPayload)
            if (!res?.ok) showToast(res?.message || '跳转失败', true)
            else showToast(res.message || `已跳转至「${agent.name}」`)
          } catch (err) {
            showToast(err instanceof Error ? err.message : '跳转失败', true)
          }
        },
        onHoverAgent: (agent) => {
          updateOffice3DInspector(agent)
        }
      })
      const latestData = getViewData()
      office3dCtrl.sync({
        agents: buildOfficeAgents(latestData, 11),
        onlineNodes: latestData.onlineNodes,
        workflowEdges: latestData.workflowEdges || []
      })
      office3dCtrl.setCameraPreset(state.officeCamPreset)
    })
    .catch((err) => {
      office3dLoading = false
      office3dError = `3D 办公室初始化失败：${err instanceof Error ? err.message : String(err)}`
      render()
    })
}

async function refreshSnapshot() {
  if (state.refreshing) return
  state.refreshing = true
  render()
  try {
    const [snap, avatars] = await Promise.all([
      callRpc('radar.refresh', {}),
      callRpc('radar.getAvatars', {}).catch(() => null)
    ])
    if (avatars && typeof avatars === 'object') {
      state.avatarAssets = {
        mascots: avatars.mascots || {},
        uploads: avatars.uploads || {}
      }
    }
    if (snap) state.snapshot = snap
  } catch (err) {
    showToast(err instanceof Error ? err.message : '刷新失败', true)
  } finally {
    state.refreshing = false
    state.loading = false
    render()
  }
}

async function submitDispatch(dispatchNow) {
  const title = state.dispatchTitle.trim()
  if (!title) {
    showToast('请输入任务内容后再派单', true)
    return
  }
  const botOptions = getDispatchBotOptions()
  const selected = botOptions.find((o) => o.key === state.dispatchBotKey) || botOptions[0] || null
  if (dispatchNow && !selected) {
    showToast('暂未发现可接收派单的 Bot', true)
    return
  }
  state.dispatchBusy = true
  render()
  try {
    const res = await callRpc('radar.addBoardTodo', {
      title,
      botId: selected?.botId || null,
      botName: selected?.botName || null,
      environment: selected?.environment || null,
      dispatchNow
    })
    if (res?.snapshot) state.snapshot = res.snapshot
    if (res?.ok) {
      state.dispatchTitle = ''
      state.sidebarDispatchExpanded = false
      showToast(res.message || (dispatchNow ? '已派单执行' : '已加入待办列'))
    } else {
      showToast(res?.message || '操作失败', true)
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : '派单失败', true)
  } finally {
    state.dispatchBusy = false
    render()
  }
}

async function runSearch() {
  const q = state.searchQuery.trim()
  if (!q) {
    state.searchHits = []
    state.searchError = null
    render()
    return
  }
  state.searchLoading = true
  state.searchError = null
  render()
  try {
    const res = await callRpc('radar.searchSessions', { query: q, limit: 20 })
    if (res?.ok) {
      state.searchHits = Array.isArray(res.hits) ? res.hits : []
    } else {
      state.searchError = res?.message || '全文检索失败'
    }
  } catch (err) {
    state.searchError = err instanceof Error ? err.message : '全文检索异常'
  } finally {
    state.searchLoading = false
    render()
  }
}

async function loadCleanupPreview(bot, days) {
  state.cleanupBot = bot
  state.cleanupDays = days
  state.cleanupLoading = true
  state.cleanupPreview = null
  state.modal = 'cleanup'
  render()
  try {
    const res = await callRpc('radar.previewBotCleanup', {
      botId: bot.id,
      botName: bot.name,
      environment: bot.environment,
      olderThanDays: days
    })
    state.cleanupPreview = res
  } catch (err) {
    state.cleanupPreview = { ok: false, message: err instanceof Error ? err.message : '扫描失败' }
  } finally {
    state.cleanupLoading = false
    render()
  }
}

function bindEvents() {
  const root = document.getElementById('app')
  if (!root) return

  root.addEventListener('input', (e) => {
    const target = e.target
    if (target instanceof HTMLInputElement) {
      if (target.name === 'todoTitle') {
        state.dispatchTitle = target.value
      } else if (target.name === 'searchQuery') {
        state.searchQuery = target.value
      } else if (target.name === 'gpuHubUrl') {
        state.settingsGpuDraft = target.value
      } else if (
        state.editingAutoKey &&
        (target.name === 'schedule' || target.name === 'expiryDate' || target.name === 'precheck')
      ) {
        if (!state.editDraft || state.editDraft.key !== state.editingAutoKey) {
          const auto = (state.snapshot?.automations || []).find(
            (a) => `${a.hostLabel}:${a.id}` === state.editingAutoKey
          )
          state.editDraft = {
            key: state.editingAutoKey,
            schedule: auto?.scheduleRaw || '',
            expiryDate: auto?.expiresAtMs ? new Date(auto.expiresAtMs).toISOString().slice(0, 10) : '',
            precheck: auto?.precheckCommand || '',
            prompt: auto?.prompt || ''
          }
        }
        state.editDraft[target.name] = target.value
      }
    } else if (target instanceof HTMLTextAreaElement && target.name === 'prompt' && state.editingAutoKey) {
      if (!state.editDraft || state.editDraft.key !== state.editingAutoKey) {
        const auto = (state.snapshot?.automations || []).find(
          (a) => `${a.hostLabel}:${a.id}` === state.editingAutoKey
        )
        state.editDraft = {
          key: state.editingAutoKey,
          schedule: auto?.scheduleRaw || '',
          expiryDate: auto?.expiresAtMs ? new Date(auto.expiresAtMs).toISOString().slice(0, 10) : '',
          precheck: auto?.precheckCommand || '',
          prompt: auto?.prompt || ''
        }
      }
      state.editDraft.prompt = target.value
    }
  })

  root.addEventListener('change', (e) => {
    const target = e.target
    if (target instanceof HTMLSelectElement) {
      if (target.name === 'todoBotId') {
        state.dispatchBotKey = target.value
      } else if (target.name === 'itemBotFilter') {
        state.itemBotFilter = target.value || 'all'
        state.itemsClosedExpanded = false
        render()
      } else if (target.dataset.action === 'host-select') {
        state.hostFilter = target.value
        render()
      }
    } else if (target instanceof HTMLInputElement && target.dataset.action === 'toggle-select-auto') {
      const key = target.dataset.autoKey || ''
      if (target.checked) state.selectedAutoKeys.add(key)
      else state.selectedAutoKeys.delete(key)
      state.pendingDeleteConfirm = false
      render()
    }
  })

  root.addEventListener('focusin', (e) => {
    const target = e.target
    if (target instanceof HTMLElement && target.dataset.action === 'expand-comp-dispatch' && !state.sidebarDispatchExpanded) {
      state.sidebarDispatchExpanded = true
      render()
    }
  })

  root.addEventListener('submit', async (e) => {
    const form = e.target
    if (!(form instanceof HTMLFormElement)) return
    e.preventDefault()

    const formType = form.dataset.form
    if (formType === 'dispatch') {
      await submitDispatch(true)
      return
    }
    if (formType === 'search') {
      await runSearch()
      return
    }
    if (formType === 'settings-gpu') {
      const fd = new FormData(form)
      const url = String(fd.get('gpuHubUrl') || '').trim()
      state.settingsBusy = true
      render()
      try {
        const res = await callRpc('radar.updateSettings', { gpuHubUrl: url })
        if (res?.snapshot) state.snapshot = res.snapshot
        if (res?.ok) {
          state.settingsGpuDraft = res.settings?.gpuHubUrl ?? url
        }
        showToast(res?.message || (res?.ok ? 'GPU 接口设置已更新' : '保存失败'), !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存失败', true)
      } finally {
        state.settingsBusy = false
        render()
      }
      return
    }
    if (formType === 'edit-auto') {
      const fd = new FormData(form)
      const schedule = String(fd.get('schedule') || '').trim()
      const expiryDate = String(fd.get('expiryDate') || '').trim()
      const precheck = String(fd.get('precheck') || '').trim()
      const prompt = String(fd.get('prompt') || '').trim()
      const expiresAtMs = expiryDate ? Date.parse(`${expiryDate}T23:59:59+08:00`) : null
      try {
        const res = await callRpc('radar.editAutomation', {
          automationId: form.dataset.autoId,
          hostLabel: form.dataset.host,
          environment: form.dataset.env || null,
          schedule: schedule || null,
          precheckCommand: precheck || null,
          prompt: prompt || null,
          expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : null,
          updateSchedule: schedule.length > 0,
          updatePrecheck: true,
          updatePrompt: prompt.length > 0,
          updateExpiry: true
        })
        if (res?.snapshot) state.snapshot = res.snapshot
        if (res?.ok) {
          state.editingAutoKey = null
          state.editDraft = null
          showToast(res.message || '已保存自动化配置')
        } else {
          showToast(res?.message || '保存失败', true)
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存失败', true)
      }
      render()
    }
  })

  const applySelectValue = (kind, value) => {
    if (kind === 'host') {
      state.hostFilter = value || 'all'
    } else if (kind === 'dispatch-bot') {
      state.dispatchBotKey = value || ''
    } else if (kind === 'item-bot') {
      state.itemBotFilter = value || 'all'
      state.itemsClosedExpanded = false
    }
  }

  const focusSelectTrigger = (selectId) => {
    if (!selectId) return
    const btn = root.querySelector(`[data-action="toggle-select"][data-select-id="${selectId}"]`)
    if (btn instanceof HTMLElement) btn.focus({ preventScroll: true })
  }

  window.addEventListener('pointerdown', (e) => {
    if (!state.openSelectId) return
    const target = e.target
    if (target instanceof Element && target.closest(`[data-select-root="${state.openSelectId}"]`)) {
      return
    }
    state.openSelectId = null
    state.openSelectAnimate = false
    render()
  })

  root.addEventListener('click', async (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-action]') : null
    if (!(el instanceof HTMLElement)) return
    const action = el.dataset.action

    if (action === 'toggle-select') {
      const sid = el.dataset.selectId || ''
      if (state.openSelectId === sid) {
        state.openSelectId = null
        state.openSelectAnimate = false
      } else {
        state.openSelectId = sid
        state.openSelectIndex = Number(el.dataset.selectedIndex || '0') || 0
        state.openSelectAnimate = true
      }
      render()
      if (state.openSelectId === sid) {
        const activeOpt = root.querySelector(`#cc-listbox-${sid} .cc-dropdown-option.is-selected, #cc-listbox-${sid} .cc-dropdown-option.is-highlighted`)
        if (activeOpt instanceof HTMLElement) activeOpt.scrollIntoView({ block: 'nearest' })
      }
      return
    }
    if (action === 'select-option') {
      const sid = el.dataset.selectId || ''
      const kind = el.dataset.selectKind || ''
      const val = el.dataset.selectValue ?? ''
      applySelectValue(kind, val)
      state.openSelectId = null
      state.openSelectAnimate = false
      render()
      focusSelectTrigger(sid)
      return
    }

    if (action === 'close-modal-backdrop') {
      if (e.target === el) {
        state.modal = null
        render()
      }
      return
    }
    if (action === 'close-modal') {
      state.modal = null
      render()
      return
    }
    if (action === 'switch-tab') {
      const next = el.dataset.tab
      if (next === 'office' || next === 'board' || next === 'workflow' || next === 'ops' || next === 'items' || next === 'timeline' || next === 'bots' || next === 'automations') {
        state.tab = next
        render()
      }
      return
    }
    if (action === 'toggle-game-mode') {
      const enable = el.dataset.enable === 'true'
      state.gameModeBusy = true
      render()
      try {
        const res = await callRpc('radar.toggleGameMode', { enable })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || (enable ? '已开启游戏礼让模式' : '已退出游戏模式'), !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '切换游戏模式失败', true)
      } finally {
        state.gameModeBusy = false
        render()
      }
      return
    }
    if (action === 'read-job-log' || action === 'refresh-job-log') {
      let req = null
      if (action === 'refresh-job-log' && state.jobLogModal) {
        req = {
          dispatchId: state.jobLogModal.dispatchId,
          terminalHandle: state.jobLogModal.terminalHandle,
          runId: state.jobLogModal.runId,
          title: state.jobLogModal.title,
          environment: state.jobLogModal.environment,
          worktreeId: state.jobLogModal.worktreeId,
          isRetained: state.jobLogModal.isRetained
        }
      } else {
        try {
          req = JSON.parse(el.dataset.payload || '{}')
        } catch {
          req = null
        }
      }
      if (!req) return
      state.jobLogModal = {
        loading: true,
        title: req.title || req.dispatchId || req.terminalHandle || '后台尾部日志',
        dispatchId: req.dispatchId || null,
        terminalHandle: req.terminalHandle || null,
        runId: req.runId || null,
        environment: req.environment || null,
        worktreeId: req.worktreeId || null,
        status: null,
        source: null,
        lines: [],
        error: null,
        isRetained: Boolean(req.isRetained)
      }
      state.modal = 'job-log'
      render()
      try {
        const res = await callRpc('radar.readJobLog', {
          dispatchId: req.dispatchId || null,
          terminalHandle: req.terminalHandle || null,
          runId: req.runId || null,
          title: req.title || null,
          environment: req.environment || null,
          limit: 45
        })
        if (state.jobLogModal) {
          state.jobLogModal.loading = false
          if (res?.ok) {
            state.jobLogModal.title = res.title || state.jobLogModal.title
            state.jobLogModal.status = res.status || null
            state.jobLogModal.source = res.source || null
            state.jobLogModal.lines = Array.isArray(res.lines) ? res.lines : []
            state.jobLogModal.error = null
          } else {
            state.jobLogModal.error = res?.message || '读取日志失败'
          }
        }
      } catch (err) {
        if (state.jobLogModal) {
          state.jobLogModal.loading = false
          state.jobLogModal.error = err instanceof Error ? err.message : '读取日志异常'
        }
      }
      render()
      return
    }
    if (action === 'release-worker') {
      const dispatchId = el.dataset.dispatchId || ''
      const environment = el.dataset.env || null
      if (!dispatchId) return
      try {
        const res = await callRpc('radar.releaseWorker', { dispatchId, environment })
        if (res?.snapshot) state.snapshot = res.snapshot
        if (state.modal === 'job-log' && res?.ok) state.modal = null
        showToast(res?.message || '已释放保留终端', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '释放终端失败', true)
      }
      render()
      return
    }
    if (action === 'release-all-retained') {
      state.releaseBusy = true
      render()
      try {
        const res = await callRpc('radar.releaseWorker', { allRetained: true })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || '已批量释放保留终端', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '批量释放失败', true)
      } finally {
        state.releaseBusy = false
        render()
      }
      return
    }
    if (action === 'stop-worker') {
      const dispatchId = el.dataset.dispatchId || ''
      const environment = el.dataset.env || null
      if (!dispatchId) return
      try {
        const res = await callRpc('radar.stopWorker', { dispatchId, environment })
        if (res?.snapshot) state.snapshot = res.snapshot
        if (state.modal === 'job-log' && res?.ok) state.modal = null
        showToast(res?.message || '已强制终止支线 Worker', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '停止 Worker 失败', true)
      }
      render()
      return
    }
    if (action === 'close-terminal') {
      const terminalHandle = el.dataset.terminalHandle || ''
      const environment = el.dataset.env || null
      if (!terminalHandle) return
      try {
        const res = await callRpc('radar.closeTerminal', { terminalHandle, environment })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || '已关闭终端', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '关闭终端失败', true)
      }
      render()
      return
    }
    if (action === 'kill-stalled') {
      try {
        const st = JSON.parse(el.dataset.payload || '{}')
        let res = null
        if (st.automationId && st.runId) {
          res = await callRpc('radar.cancelRun', {
            automationId: st.automationId,
            runId: st.runId,
            environment: st.environment || null
          })
        } else if (st.dispatchId) {
          res = await callRpc('radar.stopWorker', {
            dispatchId: st.dispatchId,
            environment: st.environment || null
          })
        } else if (st.terminalHandle) {
          res = await callRpc('radar.closeTerminal', {
            terminalHandle: st.terminalHandle,
            environment: st.environment || null
          })
        }
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || '已发送强制停止指令', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '强制停止失败', true)
      }
      render()
      return
    }
    if (action === 'dismiss-stalled') {
      try {
        const p = JSON.parse(el.dataset.payload || '{}')
        if (p.id) {
          state.dismissedStalledIds.add(p.id)
          render()
        }
      } catch {
        // Ignore
      }
      return
    }
    if (action === 'wf-filter') {
      const v = el.dataset.value
      if (v === 'all' || v === 'active' || v === 'handoff' || v === 'worker' || v === 'independent') {
        state.workflowFilter = v
        state.selectedWorkflowNodeId = null
        render()
      }
      return
    }
    if (action === 'select-wf-node') {
      const nid = el.dataset.wfNodeId || null
      state.selectedWorkflowNodeId = state.selectedWorkflowNodeId === nid ? null : nid
      render()
      return
    }
    if (action === 'clear-wf-node') {
      state.selectedWorkflowNodeId = null
      render()
      return
    }
    if (action === 'toggle-wf-edge') {
      const eid = el.dataset.wfEdgeId || null
      state.expandedWfEdgeId = state.expandedWfEdgeId === eid ? null : eid
      render()
      return
    }
    if (action === 'open-bg-jobs') {
      state.tab = 'timeline'
      state.workspaceSubView = 'jobs'
      render()
      return
    }
    if (action === 'bg-filter') {
      const v = el.dataset.value
      if (v === 'all' || v === 'independent' || v === 'bot' || v === 'running') {
        state.bgJobFilter = v
        render()
      }
      return
    }
    if (action === 'toggle-sidebar-live') {
      state.sidebarLiveExpanded = !state.sidebarLiveExpanded
      render()
      return
    }
    if (action === 'toggle-board-live') {
      state.boardLiveExpanded = !state.boardLiveExpanded
      render()
      return
    }
    if (action === 'item-filter') {
      const v = el.dataset.value
      if (v === 'all' || v === 'open' || v === 'needs_you' || v === 'closed') {
        state.itemStatusFilter = v
        render()
      }
      return
    }
    if (action === 'toggle-items-closed-collapse') {
      state.itemsClosedCollapsed = !state.itemsClosedCollapsed
      render()
      return
    }
    if (action === 'toggle-items-closed-expand') {
      state.itemsClosedExpanded = !state.itemsClosedExpanded
      render()
      return
    }
    if (action === 'inspect-item') {
      try {
        const payload = JSON.parse(el.dataset.payload || '{}')
        if (payload.uid) {
          state.inspectedItemUid = payload.uid
          state.modal = 'item'
          render()
        }
      } catch {
        // Ignore
      }
      return
    }
    if (action === 'office-cam') {
      const preset = el.dataset.preset || 'overview'
      state.officeCamPreset = preset
      if (office3dCtrl) office3dCtrl.setCameraPreset(preset)
      render()
      return
    }
    if (action === 'toggle-office-night') {
      state.officeNightMode = !state.officeNightMode
      if (office3dCtrl) office3dCtrl.setNightMode(state.officeNightMode)
      render()
      return
    }
    if (action === 'set-host') {
      state.hostFilter = el.dataset.host || 'all'
      render()
      return
    }
    if (action === 'board-filter') {
      state.boardOnlyAlerts = el.dataset.value === 'alerts'
      render()
      return
    }
    if (action === 'ws-subview') {
      const v = el.dataset.value
      state.workspaceSubView = v === 'runs' ? 'runs' : v === 'jobs' ? 'jobs' : 'worktrees'
      render()
      return
    }
    if (action === 'ws-filter') {
      const v = el.dataset.value
      if (v === 'all' || v === 'active' || v === 'attention' || v === 'pinned') {
        state.workspaceFilter = v
        render()
      }
      return
    }
    if (action === 'select-worktree') {
      // Ignore if clicking directly on the inner button
      if (e.target instanceof Element && e.target.closest('button')) return
      state.selectedWorktreeId = el.dataset.wtKey || null
      render()
      return
    }
    if (action === 'run-window') {
      const v = el.dataset.value
      if (v === 'today' || v === 'yesterday' || v === 'last7d') {
        state.runWindow = v
        render()
      }
      return
    }
    if (action === 'toggle-hide-skipped') {
      state.hideSkippedRuns = !state.hideSkippedRuns
      render()
      return
    }
    if (action === 'auto-filter') {
      const v = el.dataset.value
      if (v === 'all' || v === 'issues' || v === 'enabled' || v === 'disabled') {
        state.autoHealthFilter = v
        render()
      }
      return
    }
    if (action === 'toggle-sidebar-done') {
      state.sidebarDoneExpanded = !state.sidebarDoneExpanded
      render()
      return
    }
    if (action === 'toggle-bot-sessions') {
      const bid = el.dataset.botId || ''
      if (state.expandedBotIds.has(bid)) state.expandedBotIds.delete(bid)
      else state.expandedBotIds.add(bid)
      render()
      return
    }
    if (action === 'refresh') {
      await refreshSnapshot()
      return
    }
    if (action === 'add-todo-only') {
      await submitDispatch(false)
      return
    }
    if (action === 'open-popout' || action === 'open-popout-office' || action === 'open-popout-workflow' || action === 'open-popout-ops') {
      try {
        const targetTab =
          action === 'open-popout-office'
            ? 'office'
            : action === 'open-popout-workflow'
              ? 'workflow'
              : action === 'open-popout-ops'
                ? 'ops'
                : state.tab
        const res = await callRpc('radar.openPopout', { tab: targetTab })
        showToast(res?.message || (res?.ok ? '已打开独立大屏控制台' : '打开大屏失败'), !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '无法打开大屏窗口', true)
      }
      return
    }
    if (action === 'open-modal') {
      const m = el.dataset.modal
      if (m === 'search' || m === 'settings' || m === 'pair') {
        if (m === 'settings') {
          state.settingsGpuDraft = state.snapshot?.settings?.gpuHubUrl ?? ''
        }
        state.modal = m
        render()
        if (m === 'search') {
          const inp = document.querySelector('input[name="searchQuery"]')
          if (inp instanceof HTMLInputElement) inp.focus()
        }
      }
      return
    }
    if (action === 'cycle-theme') {
      const next = state.theme === 'auto' ? 'dark' : state.theme === 'dark' ? 'light' : 'auto'
      applyTheme(next)
      render()
      return
    }
    if (action === 'set-theme') {
      const t = el.dataset.theme
      if (t === 'auto' || t === 'light' || t === 'dark') {
        applyTheme(t)
        render()
      }
      return
    }
    if (action === 'cycle-poll') {
      const cur = state.snapshot?.settings?.pollIntervalSeconds || 30
      const idx = POLL_CYCLE.indexOf(cur)
      const nextSec = POLL_CYCLE[(idx + 1) % POLL_CYCLE.length]
      const res = await callRpc('radar.setPollInterval', { pollIntervalSeconds: nextSec })
      if (res?.snapshot) state.snapshot = res.snapshot
      showToast(`已切换自动刷新为 ${nextSec}s`)
      return
    }
    if (action === 'set-poll') {
      const sec = Number(el.dataset.sec)
      const res = await callRpc('radar.setPollInterval', { pollIntervalSeconds: sec })
      if (res?.snapshot) state.snapshot = res.snapshot
      showToast(`已设置刷新间隔 ${sec}s`)
      return
    }
    if (action === 'toggle-notify') {
      const next = !(state.snapshot?.settings?.notificationsEnabled === true)
      const res = await callRpc('radar.setNotificationsEnabled', { enabled: next })
      if (res?.snapshot) state.snapshot = res.snapshot
      showToast(next ? '已开启异常桌面通知' : '已关闭桌面通知')
      return
    }
    if (action === 'toggle-remote-merge') {
      const next = !(state.snapshot?.settings?.includeWindowsRemote !== false)
      state.settingsBusy = true
      render()
      try {
        const res = await callRpc('radar.updateSettings', { includeWindowsRemote: next })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(next ? '已开启多机远端聚合' : '已切换为仅显示本机数据', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '更新失败', true)
      } finally {
        state.settingsBusy = false
        render()
      }
      return
    }
    if (action === 'set-max-runs') {
      const n = Number(el.dataset.maxRuns)
      state.settingsBusy = true
      render()
      try {
        const res = await callRpc('radar.updateSettings', { maxRunsFetch: n })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.ok ? `已设置历史记录上限为 ${n} 条` : res?.message || '设置失败', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '设置失败', true)
      } finally {
        state.settingsBusy = false
        render()
      }
      return
    }
    if (action === 'preset-gpu-url') {
      const url = el.dataset.url ?? ''
      state.settingsGpuDraft = url
      state.settingsBusy = true
      render()
      try {
        const res = await callRpc('radar.updateSettings', { gpuHubUrl: url })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || '已更新 GPU 接口设置', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '更新失败', true)
      } finally {
        state.settingsBusy = false
        render()
      }
      return
    }
    if (action === 'reset-settings') {
      state.settingsBusy = true
      render()
      try {
        applyTheme('auto')
        state.settingsGpuDraft = ''
        const res = await callRpc('radar.updateSettings', {
          pollIntervalSeconds: 30,
          notificationsEnabled: true,
          includeWindowsRemote: true,
          maxRunsFetch: 200,
          gpuHubUrl: ''
        })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast('已恢复全部默认设置')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '恢复默认失败', true)
      } finally {
        state.settingsBusy = false
        render()
      }
      return
    }
    if (action === 'copy-text') {
      const text = el.dataset.text || ''
      try {
        await navigator.clipboard.writeText(text)
        showToast('已复制到剪贴板')
      } catch {
        showToast('复制失败，请手动选中复制', true)
      }
      return
    }
    if (action === 'prefill-dispatch') {
      state.dispatchTitle = el.dataset.text || ''
      state.tab = 'board'
      render()
      const inp = document.querySelector('input[name="todoTitle"]')
      if (inp instanceof HTMLInputElement) inp.focus()
      return
    }
    if (action === 'dispatch-to-bot') {
      state.dispatchBotKey = el.dataset.botKey || ''
      state.tab = 'board'
      render()
      const inp = document.querySelector('input[name="todoTitle"]')
      if (inp instanceof HTMLInputElement) inp.focus()
      return
    }
    if (action === 'open-chat') {
      try {
        const payload = JSON.parse(el.dataset.payload || '{}')
        const res = await callRpc('radar.openChat', payload)
        if (!res?.ok) showToast(res?.message || '打开会话失败', true)
        else showToast(res.message || '已跳转至目标 Bot 页面')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开会话失败', true)
      }
      return
    }
    if (action === 'focus-task') {
      try {
        const payload = JSON.parse(el.dataset.payload || '{}')
        const res = await callRpc('radar.focusTask', {
          botId: payload.botId || null,
          botName: payload.botName || null,
          chatSessionId: payload.chatSessionId || null,
          worktreeId: payload.worktreeId || payload.workspaceId || null,
          terminalHandle: payload.terminalHandle || null,
          environment: payload.environment || null
        })
        if (!res?.ok) showToast(res?.message || '聚焦目标失败', true)
        else {
          state.modal = null
          showToast(res.message || '已跳转至目标工作区')
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '聚焦失败', true)
      }
      return
    }
    if (action === 'inspect-run') {
      try {
        const payload = JSON.parse(el.dataset.payload || '{}')
        if (payload.runId) {
          state.inspectedRunId = payload.runId
          state.modal = 'run'
          render()
        }
      } catch {
        // Ignore
      }
      return
    }
    if (action === 'run-auto') {
      try {
        const payload = JSON.parse(el.dataset.payload || '{}')
        const res = await callRpc('radar.runAutomation', payload)
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || (res?.ok ? '已触发立即运行' : '触发失败'), !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '触发失败', true)
      }
      return
    }
    if (action === 'cancel-run') {
      try {
        const res = await callRpc('radar.cancelRun', {
          automationId: el.dataset.autoId,
          runId: el.dataset.runId,
          environment: el.dataset.env || null
        })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || (res?.ok ? '已请求停止运行' : '停止失败'), !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '停止失败', true)
      }
      return
    }
    if (action === 'toggle-auto-enabled') {
      try {
        const res = await callRpc('radar.toggleAutomation', {
          automationId: el.dataset.autoId,
          enabled: el.dataset.enabled === 'true',
          environment: el.dataset.env || null
        })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || '已更新启停状态', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '操作失败', true)
      }
      return
    }
    if (action === 'toggle-edit-auto') {
      const key = el.dataset.autoKey || ''
      if (state.editingAutoKey === key) {
        state.editingAutoKey = null
        state.editDraft = null
      } else {
        state.editingAutoKey = key
        const auto = (state.snapshot?.automations || []).find((a) => `${a.hostLabel}:${a.id}` === key)
        state.editDraft = auto
          ? {
              key,
              schedule: auto.scheduleRaw || '',
              expiryDate: auto.expiresAtMs ? new Date(auto.expiresAtMs).toISOString().slice(0, 10) : '',
              precheck: auto.precheckCommand || '',
              prompt: auto.prompt || ''
            }
          : null
      }
      render()
      return
    }
    if (action === 'goto-edit-auto') {
      try {
        const payload = JSON.parse(el.dataset.payload || '{}')
        state.tab = 'automations'
        state.editingAutoKey = payload.autoKey || null
        const auto = (state.snapshot?.automations || []).find((a) => `${a.hostLabel}:${a.id}` === state.editingAutoKey)
        state.editDraft = auto && state.editingAutoKey
          ? {
              key: state.editingAutoKey,
              schedule: auto.scheduleRaw || '',
              expiryDate: auto.expiresAtMs ? new Date(auto.expiresAtMs).toISOString().slice(0, 10) : '',
              precheck: auto.precheckCommand || '',
              prompt: auto.prompt || ''
            }
          : null
        render()
      } catch {
        // Ignore
      }
      return
    }
    if (action === 'bulk-auto-arm-delete') {
      state.pendingDeleteConfirm = true
      render()
      return
    }
    if (action === 'bulk-auto' || action === 'bulk-auto-confirm-delete') {
      const bulkAct = action === 'bulk-auto-confirm-delete' ? 'delete' : el.dataset.bulkAct
      const autos = state.snapshot?.automations || []
      const items = autos
        .filter((a) => state.selectedAutoKeys.has(`${a.hostLabel}:${a.id}`))
        .map((a) => ({ automationId: a.id, environment: a.environment }))
      if (items.length === 0) return
      try {
        const res = await callRpc('radar.bulkAutomations', { action: bulkAct, items })
        if (res?.snapshot) state.snapshot = res.snapshot
        state.selectedAutoKeys.clear()
        state.pendingDeleteConfirm = false
        showToast(res?.message || '批量操作已完成', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '批量操作失败', true)
      }
      return
    }
    if (action === 'dismiss-all-recent') {
      const res = await callRpc('radar.dismissRecent', { all: true })
      if (res?.snapshot) state.snapshot = res.snapshot
      showToast('已标记今日完成记录为已读')
      return
    }
    if (action === 'todo-action') {
      const id = el.dataset.todoId
      const act = el.dataset.todoAct
      try {
        const res = await callRpc('radar.updateBoardTodo', { id, action: act })
        if (res?.snapshot) state.snapshot = res.snapshot
        showToast(res?.message || '看板卡片已更新', !res?.ok)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '更新待办失败', true)
      }
      return
    }
    if (action === 'open-cleanup') {
      const bid = el.dataset.botId
      const bot = (state.snapshot?.botStatuses || []).find((b) => b.id === bid)
      if (bot) await loadCleanupPreview(bot, state.cleanupDays)
      return
    }
    if (action === 'cleanup-days') {
      const days = Number(el.dataset.days) || 3
      if (state.cleanupBot) await loadCleanupPreview(state.cleanupBot, days)
      return
    }
    if (action === 'execute-cleanup' && state.cleanupBot) {
      state.cleanupExecuting = true
      render()
      try {
        const res = await callRpc('radar.cleanupBotChats', {
          botId: state.cleanupBot.id,
          botName: state.cleanupBot.name,
          environment: state.cleanupBot.environment,
          olderThanDays: state.cleanupDays
        })
        if (res?.snapshot) state.snapshot = res.snapshot
        if (res?.ok) {
          state.modal = null
          showToast(res.message || `已清理 ${res.closedCount} 条旧会话`)
        } else {
          showToast(res?.message || '清理失败', true)
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '清理失败', true)
      } finally {
        state.cleanupExecuting = false
        render()
      }
    }
  })

  window.addEventListener('keydown', (e) => {
    if (state.openSelectId) {
      const sid = state.openSelectId
      const listbox = root.querySelector(`#cc-listbox-${sid}`)
      const opts = listbox ? Array.from(listbox.querySelectorAll('[role="option"]')) : []
      if (e.key === 'Escape' || e.key === 'Tab') {
        if (e.key === 'Escape') e.preventDefault()
        state.openSelectId = null
        state.openSelectAnimate = false
        render()
        if (e.key === 'Escape') focusSelectTrigger(sid)
        return
      }
      if (opts.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End')) {
        e.preventDefault()
        if (e.key === 'ArrowDown') state.openSelectIndex = (state.openSelectIndex + 1) % opts.length
        else if (e.key === 'ArrowUp') state.openSelectIndex = (state.openSelectIndex - 1 + opts.length) % opts.length
        else if (e.key === 'Home') state.openSelectIndex = 0
        else if (e.key === 'End') state.openSelectIndex = opts.length - 1
        state.openSelectAnimate = false
        render()
        const nextOpt = root.querySelector(`#cc-listbox-${sid} [data-option-index="${state.openSelectIndex}"]`)
        if (nextOpt instanceof HTMLElement) nextOpt.scrollIntoView({ block: 'nearest' })
        return
      }
      if (opts.length > 0 && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        const picked = opts[Math.max(0, Math.min(opts.length - 1, state.openSelectIndex))]
        if (picked instanceof HTMLElement) {
          applySelectValue(picked.dataset.selectKind || '', picked.dataset.selectValue ?? '')
        }
        state.openSelectId = null
        state.openSelectAnimate = false
        render()
        focusSelectTrigger(sid)
        return
      }
    } else if (
      (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement.dataset.action === 'toggle-select'
    ) {
      e.preventDefault()
      const trig = document.activeElement
      state.openSelectId = trig.dataset.selectId || null
      state.openSelectIndex = Number(trig.dataset.selectedIndex || '0') || 0
      state.openSelectAnimate = false
      render()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      state.openSelectId = null
      state.modal = state.modal === 'search' ? null : 'search'
      render()
      if (state.modal === 'search') {
        const inp = document.querySelector('input[name="searchQuery"]')
        if (inp instanceof HTMLInputElement) inp.focus()
      }
      return
    }
    if (e.key === 'Escape' && state.modal) {
      e.preventDefault()
      state.modal = null
      render()
    }
  })

  window.addEventListener('resize', () => {
    const prevDesktop = isDesktopLayout()
    state.viewportWidth = window.innerWidth
    if (prevDesktop !== isDesktopLayout()) {
      render()
    } else if (isDesktopLayout() && state.tab === 'workflow') {
      requestAnimationFrame(() => drawWorkflowSvgEdges())
    }
  })
}

/* ==========================================================================
   EXPLICIT ?demo=1 LOCAL VISUAL VERIFICATION FIXTURE (Never active in prod)
   ========================================================================== */

function buildDemoSnapshot() {
  const now = Date.now()
  return {
    generatedAt: now - 10_000,
    timezone: 'Asia/Shanghai',
    localHostName: 'Mac Studio',
    remoteStatus: 'merged',
    remoteHostName: 'Windows',
    remoteAutomationCount: 1,
    remoteRunCount: 2,
    archivedRunCount: 0,
    pollError: null,
    partialWarnings: [],
    settings: {
      pollIntervalSeconds: 15,
      notificationsEnabled: true,
      includeWindowsRemote: true,
      maxRunsFetch: 200,
      gpuHubUrl: ''
    },
    gpuStatus: {
      online: true,
      gpuName: 'NVIDIA RTX GPU',
      vramFreeMb: 10035,
      vramUsedMb: 6349,
      vramTotalMb: 16384,
      gpuUtilPct: 48,
      gamingBusy: false
    },
    nodes: [
      { name: '本机', environment: null, isLocal: true, online: true, botCount: 8, workingBotCount: 1, worktreeCount: 3, automationCount: 5, runCount: 14, liveTaskCount: 2 },
      { name: 'Windows GPU', environment: 'Windows', isLocal: false, online: true, botCount: 3, workingBotCount: 2, worktreeCount: 2, automationCount: 1, runCount: 4, liveTaskCount: 2 }
    ],
    botStatuses: [
      { id: 'b1', name: '全能总管', agent: 'antigravity', modelLabel: 'Gemini 4 Neon (High)', specialty: '跨机统筹与日常调度', paused: false, hostLabel: '本机', environment: null, status: 'idle', workingCount: 0, chatCount: 12, enabledAutomationCount: 2, totalAutomationCount: 2, todayRealCount: 3, todayFailedCount: 0, latestSessionId: 's1', latestActivityAtMs: now - 900_000, latestPreview: '完成多机 Orca 插件热更新部署', sessions: [{ id: 's1', title: '多机热更新部署', state: 'done', updatedAtMs: now - 900_000, preview: 'v1.0.0 已部署至全部在线节点' }] },
      { id: 'b2', name: '研发工程师', agent: 'codex', modelLabel: 'GPT-6.3 Astra', specialty: '插件架构与 PR 合并', paused: false, hostLabel: '本机', environment: null, status: 'attention', workingCount: 0, chatCount: 6, enabledAutomationCount: 1, totalAutomationCount: 1, todayRealCount: 1, todayFailedCount: 0, latestSessionId: 's2', latestActivityAtMs: now - 120_000, latestPreview: '等待确认是否合并 v1.0.0 至 main', sessions: [{ id: 's2', title: '确认合并 orca-command-center v1.0', state: 'attention', updatedAtMs: now - 120_000, preview: '全部单测与静态检查已通过，请确认合并' }] },
      { id: 'b3', name: '内容策划助手', agent: 'antigravity', modelLabel: 'Gemini 4 Carbon (High)', specialty: '视觉策展与文案排期', paused: false, hostLabel: '本机', environment: null, status: 'idle', workingCount: 0, chatCount: 15, enabledAutomationCount: 1, totalAutomationCount: 1, todayRealCount: 2, todayFailedCount: 0, latestSessionId: 's3', latestActivityAtMs: now - 3600_000, latestPreview: '整理本周 6 组图文专题大纲', sessions: [] },
      { id: 'b4', name: 'Windows 媒体算力官', agent: 'antigravity', modelLabel: 'Gemini 4 Neon (High)', specialty: '60fps 补帧与 NVENC 压制', paused: false, hostLabel: 'Windows', environment: 'Windows', status: 'working', workingCount: 1, chatCount: 4, enabledAutomationCount: 0, totalAutomationCount: 0, todayRealCount: 2, todayFailedCount: 0, latestSessionId: 's4', latestActivityAtMs: now - 258_000, latestPreview: '4K 视频 60fps 补帧与 NVENC 压制', sessions: [{ id: 's4', title: '4K 视频补帧渲染', state: 'working', updatedAtMs: now - 258_000, preview: 'RIFE + h264_nvenc 压制中' }] },
      { id: 'b5', name: 'Windows 批处理助手', agent: 'antigravity', modelLabel: 'Gemini Helium', specialty: '图像批处理与边缘校验', paused: false, hostLabel: 'Windows', environment: 'Windows', status: 'working', workingCount: 1, chatCount: 3, enabledAutomationCount: 1, totalAutomationCount: 1, todayRealCount: 1, todayFailedCount: 0, latestSessionId: 's5', latestActivityAtMs: now - 65_000, latestPreview: '批量校验 18 张透明图 Alpha 通道', sessions: [] }
    ],
    worktrees: [
      { id: 'wt1', displayName: 'orca-command-center', path: '~/projects/orca-command-center', branch: 'feat/command-center-ui', workspaceStatus: 'in-progress', hostLabel: '本机', environment: null, isMainWorktree: true, isPinned: true, isUnread: false, linkedPrLabel: 'PR #42', lastActivityAtMs: now - 180_000, activeAgentCount: 1, activeTerminalCount: 1, attentionCount: 0, agents: [{ id: 'a1', title: 'UI 架构重构', agent: 'codex', state: 'working', updatedAtMs: now - 180_000, preview: '正在打磨大屏看板与侧栏伴侣视图' }], terminals: [{ handle: 't1', title: '测试监听终端', command: 'npm test -- --watch', running: true }] },
      { id: 'wt2', displayName: 'design-studio', path: '~/projects/design-studio', branch: 'main', workspaceStatus: 'in-progress', hostLabel: '本机', environment: null, isMainWorktree: true, isPinned: false, isUnread: true, linkedPrLabel: null, lastActivityAtMs: now - 420_000, activeAgentCount: 0, activeTerminalCount: 0, attentionCount: 1, agents: [{ id: 'a2', title: '内容策划助手 等待确认', agent: 'antigravity', state: 'attention', updatedAtMs: now - 420_000, preview: '请确认本周发布专题排期' }], terminals: [] },
      { id: 'wt3', displayName: 'gpu-render-node', path: 'D:\\workspaces\\gpu-render-node', branch: 'gpu/batch-v2', workspaceStatus: 'in-progress', hostLabel: 'Windows', environment: 'Windows', isMainWorktree: true, isPinned: true, isUnread: false, linkedPrLabel: null, lastActivityAtMs: now - 258_000, activeAgentCount: 1, activeTerminalCount: 0, attentionCount: 0, agents: [{ id: 'a3', title: 'NVENC 60fps 压制队列', agent: 'antigravity', state: 'working', updatedAtMs: now - 258_000, preview: 'GPU 显存占用 6.2/16 GB · 批处理中' }], terminals: [] }
    ],
    liveTasks: [
      { id: 'lt1', kind: 'bot_chat', state: 'attention', title: '确认是否将 orca-command-center v1.0 合并至 main 分支', subtitle: '全部单测与静态检查均已通过，等待最终拍板', agent: 'codex', botId: 'b2', botName: '研发工程师', hostLabel: '本机', environment: null, chatSessionId: 's2', worktreeId: 'wt1', terminalHandle: null, automationId: null, runId: null, startedAtMs: now - 240_000, updatedAtMs: now - 120_000 },
      { id: 'lt2', kind: 'worktree_agent', state: 'working', title: 'feat/command-center-ui', subtitle: 'orca-command-center · Codex 运行中', agent: 'codex', botId: null, botName: 'orca-command-center', hostLabel: '本机', environment: null, chatSessionId: null, worktreeId: 'wt1', terminalHandle: null, automationId: null, runId: null, startedAtMs: now - 724_000, updatedAtMs: now - 20_000 },
      { id: 'lt3', kind: 'bot_chat', state: 'working', title: '4K 视频 60fps 补帧与 NVENC 压制', subtitle: '正在处理第 4/6 条渲染任务', agent: 'antigravity', botId: 'b4', botName: 'Windows 媒体算力官', hostLabel: 'Windows', environment: 'Windows', chatSessionId: 's4', worktreeId: 'wt3', terminalHandle: null, automationId: null, runId: null, startedAtMs: now - 258_000, updatedAtMs: now - 10_000 },
      { id: 'lt4', kind: 'terminal', state: 'working', title: 'npm test -- --watch', subtitle: 'orca-command-center · 测试监听终端', agent: null, botId: null, botName: 'orca-command-center', hostLabel: '本机', environment: null, chatSessionId: null, worktreeId: 'wt1', terminalHandle: 't1', automationId: null, runId: null, startedAtMs: now - 600_000, updatedAtMs: now - 15_000 }
    ],
    automations: [
      { id: 'au1', name: '每日素材巡检与对象存储同步', enabled: true, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, prompt: '检查远程素材目录并同步增量文件', precheckCommand: 'test -d ./assets', scheduleRaw: '0 9,14 * * *', scheduleHuman: '每日 09:00 / 14:00', timezone: 'Asia/Shanghai', isOnce: false, onceAtMs: null, nextRunAtMs: now + 7200_000, expiresAtMs: null, hasPrecheck: true, lastRunStatus: 'failed', lastRunCategory: 'failed', lastRunAtMs: now - 1800_000, runCountInHistory: 7, health: { level: 'failing', label: '1 次失败', detail: '同步脚本退出码 1（已重试 1 次）', runs7d: 7, realRuns7d: 7, skippedRuns7d: 0, failedRuns7d: 1, consecutiveFailures: 1 } },
      { id: 'au2', name: '晚间跨项目记忆汇总与沉淀', enabled: true, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, prompt: '整理今日各 Bot 产出并归档至 MEMORY.md', precheckCommand: 'true', scheduleRaw: '30 22 * * *', scheduleHuman: '每日 22:30', timezone: 'Asia/Shanghai', isOnce: false, onceAtMs: null, nextRunAtMs: now + 3600_000, expiresAtMs: null, hasPrecheck: true, lastRunStatus: 'completed', lastRunCategory: 'completed', lastRunAtMs: now - 82000_000, runCountInHistory: 7, health: { level: 'ok', label: null, detail: null, runs7d: 7, realRuns7d: 7, skippedRuns7d: 0, failedRuns7d: 0, consecutiveFailures: 0 } },
      { id: 'au3', name: 'GPU 节点显存健康巡检与缓存清理', enabled: true, botId: 'b5', botName: 'Windows 批处理助手', hostLabel: 'Windows', environment: 'Windows', prompt: '检测 GPU 节点显存并在空闲时卸载缓存', precheckCommand: null, scheduleRaw: '0 3 * * *', scheduleHuman: '每日 03:00', timezone: 'Asia/Shanghai', isOnce: false, onceAtMs: null, nextRunAtMs: now + 21600_000, expiresAtMs: null, hasPrecheck: false, lastRunStatus: 'completed', lastRunCategory: 'completed', lastRunAtMs: now - 40000_000, runCountInHistory: 7, health: { level: 'ok', label: null, detail: null, runs7d: 7, realRuns7d: 7, skippedRuns7d: 0, failedRuns7d: 0, consecutiveFailures: 0 } }
    ],
    runs: [
      { id: 'r1', automationId: 'au1', automationName: '每日素材巡检与对象存储同步', runNumber: 42, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, status: 'failed', category: 'failed', trigger: 'scheduled', timestampMs: now - 1800_000, startedAtMs: now - 1812_000, completedAtMs: now - 1800_000, durationMs: 12_000, summaryText: '同步脚本退出码 1（已重试 1 次）', outputMarkdown: '执行同步脚本失败，退出码 `1`，请检查远端访问凭证。', outputTruncated: false, error: '同步脚本退出码 1（已重试 1 次）', precheck: { command: 'test -d ./assets', exitCode: 0, timedOut: false, durationMs: 18, stdout: 'ok', stderr: '', error: null }, chatSessionId: 's1', workspaceId: null },
      { id: 'r2', automationId: 'au2', automationName: '每日早间全机健康日报推送', runNumber: 19, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, status: 'completed', category: 'completed', trigger: 'scheduled', timestampMs: now - 7200_000, startedAtMs: now - 7242_000, completedAtMs: now - 7200_000, durationMs: 42_000, summaryText: '全机双节点健康，所有 Bot 运行正常', outputMarkdown: '已完成今日双机巡检，全部节点在线。', outputTruncated: false, error: null, precheck: null, chatSessionId: 's1', workspaceId: null }
    ],
    recentFinished: [
      { id: 'rf1', kind: 'bot_chat', outcome: 'completed', title: '完成多机 Orca 插件热更新部署（v1.0.0）', subtitle: '本机与远端节点均处于 running 状态', botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, chatSessionId: 's1', worktreeId: null, automationId: null, runId: null, finishedAtMs: now - 840_000 },
      { id: 'rf2', kind: 'bot_chat', outcome: 'completed', title: '运行全量单元测试与构建校验', subtitle: '全部通过，0 findings', botId: 'b5', botName: 'Windows 批处理助手', hostLabel: 'Windows', environment: 'Windows', chatSessionId: null, worktreeId: 'wt3', automationId: null, runId: null, finishedAtMs: now - 2280_000 }
    ],
    boardTodos: [
      { id: 'td1', title: '整理本周设计系统专题选题池', detail: '挑选 4 组高互动配色方案', botId: 'b3', botName: '内容策划助手', environment: null, status: 'todo', createdAtMs: now - 3600_000, dispatchedAtMs: null, completedAtMs: null },
      { id: 'td2', title: '批量校验 18 张透明图边缘 Alpha 通道', detail: null, botId: 'b5', botName: 'Windows 批处理助手', environment: 'Windows', status: 'dispatched', createdAtMs: now - 300_000, dispatchedAtMs: now - 65_000, completedAtMs: null }
    ],
    botItems: [
      { uid: 'it-318', number: 318, botId: 'b4', botName: 'Windows 媒体算力官', hostLabel: 'Windows', environment: 'Windows', chatId: 's4', title: '完成 4K 视频 60fps 补帧与硬件编码批处理管线', doneMeans: '全部素材输出并通过画质抽检', closeNote: null, status: 'working', createdAtMs: now - 1800_000, updatedAtMs: now - 300_000, lastActivityAtMs: now - 300_000, closedAtMs: null },
      { uid: 'it-308', number: 308, botId: 'b2', botName: '研发工程师', hostLabel: '本机', environment: null, chatId: 's2', title: '完成跨主机工作流图窄屏适配与暗色主题精修', doneMeans: '通过 340px–1440px 全视口无溢出回归', closeNote: null, status: 'waiting', createdAtMs: now - 7200_000, updatedAtMs: now - 600_000, lastActivityAtMs: now - 600_000, closedAtMs: null },
      { uid: 'it-307', number: 307, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, chatId: 's1', title: '发布 Orca Command Center v1.0.0 社区版', doneMeans: '通过 validate/check 与双机实机验证', closeNote: '已通过全部门禁检查并完成打包。', status: 'done', createdAtMs: now - 86400_000, updatedAtMs: now - 3600_000, lastActivityAtMs: now - 3600_000, closedAtMs: now - 3600_000 },
      { uid: 'it-294', number: 294, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, chatId: 's1', title: '评估浏览器扩展候选方向与上架排期', doneMeans: '完成需求验证并确定首发排期', closeNote: '本阶段优先聚焦主线插件，暂缓立项。', status: 'canceled', createdAtMs: now - 172800_000, updatedAtMs: now - 86400_000, lastActivityAtMs: now - 86400_000, closedAtMs: now - 86400_000 },
      { uid: 'it-290', number: 290, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, chatId: 's1', title: '零权限 CSS/Tailwind 审查器原型立项', doneMeans: '完成核心需求确认并产出 MVP 方案', closeNote: '已完成方案评审。', status: 'done', createdAtMs: now - 172800_000, updatedAtMs: now - 90000_000, lastActivityAtMs: now - 90000_000, closedAtMs: now - 90000_000 }
    ],
    workflowEdges: [
      { id: 'wf-1', kind: 'handoff', status: 'active', fromType: 'bot', fromId: 'b1', fromLabel: '全能总管', toType: 'bot', toId: 'b4', toLabel: 'Windows 媒体算力官', title: '4K 视频 60fps 补帧与 NVENC 压制', subtitle: 'RIFE + h264_nvenc 跨机算力交付', hostLabel: 'Windows', environment: 'Windows', itemNumber: 318, chatSessionId: 's4', worktreeId: 'wt3', dispatchId: null, terminalHandle: null, updatedAtMs: now - 258_000 },
      { id: 'wf-2', kind: 'handoff', status: 'waiting', fromType: 'bot', fromId: 'b1', fromLabel: '全能总管', toType: 'bot', toId: 'b2', toLabel: '研发工程师', title: '确认合并 orca-command-center v1.0 协同工作流图', subtitle: '等待确认合并至 main 分支', hostLabel: '本机', environment: null, itemNumber: 307, chatSessionId: 's2', worktreeId: 'wt1', dispatchId: null, terminalHandle: null, updatedAtMs: now - 120_000 },
      { id: 'wf-3', kind: 'worker', status: 'active', fromType: 'bot', fromId: 'b4', fromLabel: 'Windows 媒体算力官', toType: 'worker', toId: 'ctx_rife_01', toLabel: 'gpu-render-node · ctx_rife', title: '60fps 补帧批处理 Worker', subtitle: '受管后台支线 · 终端活跃', hostLabel: 'Windows', environment: 'Windows', itemNumber: 318, chatSessionId: null, worktreeId: 'wt3', dispatchId: 'ctx_rife_01', terminalHandle: null, updatedAtMs: now - 90_000 },
      { id: 'wf-4', kind: 'worker', status: 'active', fromType: 'bot', fromId: 'b2', fromLabel: '研发工程师', toType: 'worker', toId: 'ctx_ui_02', toLabel: 'orca-command-center · ctx_ui', title: 'UI 静态门禁与视觉截图回归 Worker', subtitle: '受管后台支线 · 执行中', hostLabel: '本机', environment: null, itemNumber: 307, chatSessionId: null, worktreeId: 'wt1', dispatchId: 'ctx_ui_02', terminalHandle: null, updatedAtMs: now - 45_000 },
      { id: 'wf-5', kind: 'handoff', status: 'done', fromType: 'bot', fromId: 'b3', fromLabel: '内容策划助手', toType: 'bot', toId: 'b5', toLabel: 'Windows 批处理助手', title: '批量校验 18 张透明图边缘 Alpha 通道', subtitle: '边缘检查全部通过', hostLabel: 'Windows', environment: 'Windows', itemNumber: null, chatSessionId: 's5', worktreeId: 'wt3', dispatchId: null, terminalHandle: null, updatedAtMs: now - 65_000 },
      { id: 'wf-6', kind: 'independent', status: 'active', fromType: 'independent', fromId: 'independent:local', fromLabel: '非 Bot 独立任务', toType: 'worktree', toId: 'wt1', toLabel: 'orca-command-center', title: 'feat/command-center-ui（直接工作区 Codex）', subtitle: '由工作区直接拉起，非 Bot 派发', hostLabel: '本机', environment: null, itemNumber: null, chatSessionId: null, worktreeId: 'wt1', dispatchId: null, terminalHandle: null, updatedAtMs: now - 20_000 }
    ],
    backgroundJobs: [
      { id: 'bg-1', origin: 'independent_agent', isBotSpawned: false, status: 'running', title: 'feat/command-center-ui（直接工作区 Codex）', subtitle: 'orca-command-center · 独立工作区会话，非 Bot 启动', ownerBotId: null, ownerBotName: null, hostLabel: '本机', environment: null, workspaceName: 'orca-command-center', worktreeId: 'wt1', chatSessionId: null, dispatchId: null, terminalHandle: null, automationId: null, runId: null, itemNumber: null, startedAtMs: now - 724_000, updatedAtMs: now - 20_000 },
      { id: 'bg-2', origin: 'supervised_worker', isBotSpawned: true, status: 'running', title: '60fps 补帧批处理 Worker', subtitle: '受管支线 · 显存占用 6.2/16 GB', ownerBotId: 'b4', ownerBotName: 'Windows 媒体算力官', hostLabel: 'Windows', environment: 'Windows', workspaceName: 'gpu-render-node', worktreeId: 'wt3', chatSessionId: 's4', dispatchId: 'ctx_rife_01', terminalHandle: null, automationId: null, runId: null, itemNumber: 318, startedAtMs: now - 210_000, updatedAtMs: now - 30_000 },
      { id: 'bg-3', origin: 'supervised_worker', isBotSpawned: true, status: 'running', title: 'UI 静态门禁与视觉截图回归 Worker', subtitle: '受管支线 · 检查 panel/ 目录', ownerBotId: 'b2', ownerBotName: '研发工程师', hostLabel: '本机', environment: null, workspaceName: 'orca-command-center', worktreeId: 'wt1', chatSessionId: 's2', dispatchId: 'ctx_ui_02', terminalHandle: null, automationId: null, runId: null, itemNumber: 307, startedAtMs: now - 160_000, updatedAtMs: now - 45_000 },
      { id: 'bg-4', origin: 'terminal', isBotSpawned: false, status: 'running', title: 'npm test -- --watch', subtitle: '测试监听终端（独立后台进程）', ownerBotId: null, ownerBotName: null, hostLabel: '本机', environment: null, workspaceName: 'orca-command-center', worktreeId: 'wt1', chatSessionId: null, dispatchId: null, terminalHandle: 't1', automationId: null, runId: null, itemNumber: null, startedAtMs: now - 600_000, updatedAtMs: now - 15_000 },
      { id: 'bg-5', origin: 'supervised_worker', isBotSpawned: false, status: 'retained', title: 'ctx_manual_902 · 独立数据回刷脚本', subtitle: '非 Bot 启动的受管 Worker · 保留终端供复查', ownerBotId: null, ownerBotName: null, hostLabel: '本机', environment: null, workspaceName: 'scripts-toolbox', worktreeId: null, chatSessionId: null, dispatchId: 'ctx_manual_902', terminalHandle: null, automationId: null, runId: null, itemNumber: null, startedAtMs: now - 1800_000, updatedAtMs: now - 300_000 }
    ],
    stalledTasks: [
      { id: 'stalled:auto-41h', kind: 'automation', severity: 'critical', title: '长耗时任务进度兜底复核（示例）', subtitle: '全能总管 · 定时任务疑似僵死', reason: '已持续运行 41.3 小时未结束，疑似卡死或僵尸状态', elapsedMs: 41.3 * 3600_000, silentMs: 40 * 3600_000, botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, automationId: 'au1', runId: 'r1', dispatchId: null, terminalHandle: null, worktreeId: null, chatSessionId: 's1' },
      { id: 'stalled:worker-50m', kind: 'worker', severity: 'warning', title: '60fps 补帧批处理 Worker', subtitle: 'Windows 媒体算力官 · 输出停滞', reason: '已静默 35 分钟无新输出，建议检查日志或止损', elapsedMs: 52 * 60_000, silentMs: 35 * 60_000, botId: 'b4', botName: 'Windows 媒体算力官', hostLabel: 'Windows', environment: 'Windows', automationId: null, runId: null, dispatchId: 'ctx_rife_01', terminalHandle: null, worktreeId: 'wt3', chatSessionId: 's4' }
    ],
    costMetrics: {
      realRuns24h: 19,
      realRuns7d: 118,
      skippedSaves24h: 42,
      skippedSaves7d: 264,
      apiMeteredRuns24h: 4,
      apiMeteredRuns7d: 23,
      subscriptionRuns24h: 15,
      subscriptionRuns7d: 95,
      avgDurationMs7d: 148_000,
      retainedWorkerCount: 3,
      topBots: [
        { botId: 'b1', botName: '全能总管', hostLabel: '本机', environment: null, modelLabel: 'Gemini 4 Neon (High)', billingTier: 'subscription', realRuns24h: 6, realRuns7d: 38, skippedRuns7d: 82, failedRuns7d: 1, avgDurationMs: 115_000, activeSessionsCount: 12 },
        { botId: 'b2', botName: '研发工程师', hostLabel: '本机', environment: null, modelLabel: 'GPT-6.3 Astra', billingTier: 'api_metered', realRuns24h: 4, realRuns7d: 23, skippedRuns7d: 14, failedRuns7d: 0, avgDurationMs: 245_000, activeSessionsCount: 6 },
        { botId: 'b3', botName: '内容策划助手', hostLabel: '本机', environment: null, modelLabel: 'Gemini 4 Carbon (High)', billingTier: 'subscription', realRuns24h: 4, realRuns7d: 29, skippedRuns7d: 110, failedRuns7d: 0, avgDurationMs: 92_000, activeSessionsCount: 15 },
        { botId: 'b4', botName: 'Windows 媒体算力官', hostLabel: 'Windows', environment: 'Windows', modelLabel: 'Gemini 4 Neon (High)', billingTier: 'subscription', realRuns24h: 3, realRuns7d: 18, skippedRuns7d: 32, failedRuns7d: 0, avgDurationMs: 210_000, activeSessionsCount: 4 },
        { botId: 'b5', botName: 'Windows 批处理助手', hostLabel: 'Windows', environment: 'Windows', modelLabel: 'Gemini Helium', billingTier: 'subscription', realRuns24h: 2, realRuns7d: 10, skippedRuns7d: 26, failedRuns7d: 0, avgDurationMs: 42_000, activeSessionsCount: 3 }
      ],
      topAutomations: [
        { automationId: 'au1', automationName: '每日素材巡检与对象存储同步', botName: '全能总管', hostLabel: '本机', environment: null, billingTier: 'subscription', hasPrecheck: true, realRuns7d: 18, skippedRuns7d: 54, failedRuns7d: 1, avgDurationMs: 96_000 },
        { automationId: 'au-gpt', automationName: '深度代码质量回归审查', botName: '研发工程师', hostLabel: '本机', environment: null, billingTier: 'api_metered', hasPrecheck: false, realRuns7d: 12, skippedRuns7d: 0, failedRuns7d: 0, avgDurationMs: 260_000 },
        { automationId: 'au3', automationName: 'GPU 节点显存健康巡检与缓存清理', botName: 'Windows 批处理助手', hostLabel: 'Windows', environment: 'Windows', billingTier: 'subscription', hasPrecheck: false, realRuns7d: 7, skippedRuns7d: 0, failedRuns7d: 0, avgDurationMs: 38_000 }
      ]
    },
    gameMode: {
      active: false,
      activatedAtMs: null,
      pausedAutomations: [],
      lastUnloadOk: null,
      lastUnloadMessage: null
    },
    dailyTrend7d: [
      { dayKey: '2026-12-20', label: '12/20', completed: 5, failed: 0, skipped: 2, total: 7 },
      { dayKey: '2026-12-21', label: '12/21', completed: 6, failed: 0, skipped: 1, total: 7 },
      { dayKey: '2026-12-22', label: '12/22', completed: 5, failed: 1, skipped: 2, total: 8 },
      { dayKey: '2026-12-23', label: '12/23', completed: 7, failed: 0, skipped: 1, total: 8 },
      { dayKey: '2026-12-24', label: '12/24', completed: 6, failed: 0, skipped: 2, total: 8 },
      { dayKey: '2026-12-25', label: '12/25', completed: 6, failed: 0, skipped: 1, total: 7 },
      { dayKey: '2026-12-26', label: '今天', completed: 5, failed: 1, skipped: 1, total: 7 }
    ],
    scheduleSlots24h: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      count: hour === 9 ? 3 : hour === 3 || hour === 14 || hour === 22 ? 1 : 0,
      collision: hour === 9,
      automations: hour === 9
        ? [{ id: 'au1', name: '每日素材巡检', botName: '全能总管', hostLabel: '本机' }, { id: 'au2', name: '早间健康日报', botName: '全能总管', hostLabel: '本机' }, { id: 'au3', name: '专题数据采集', botName: '内容策划助手', hostLabel: '本机' }]
        : []
    }))
  }
}

function handleDemoRpc(method, input) {
  if (method === 'radar.getState' || method === 'radar.refresh') {
    return buildDemoSnapshot()
  }
  if (method === 'radar.readJobLog') {
    return {
      ok: true,
      title: input?.title || input?.dispatchId || '后台终端日志',
      source: input?.dispatchId ? 'worker_transcript' : 'terminal_stream',
      status: 'running',
      lines: [
        '[16:52:10] worker initialized (host=Windows, GPU=NVIDIA RTX)',
        '[16:52:14] loaded video interpolation pipeline (vram=4.1GB / 16.0GB)',
        '[16:53:02] frame batch 180/360 interpolated -> 60fps h264_nvenc',
        '[16:54:18] waiting for next chunk in workspace output directory...'
      ]
    }
  }
  if (method === 'radar.toggleGameMode') {
    const snap = state.snapshot || buildDemoSnapshot()
    const enable = input?.enable === true
    snap.gameMode = enable
      ? {
          active: true,
          activatedAtMs: Date.now(),
          pausedAutomations: [{ automationId: 'au3', name: 'GPU 节点显存健康巡检与缓存清理', environment: 'Windows' }],
          lastUnloadOk: true,
          lastUnloadMessage: '已卸载远端 GPU 常驻模型显存'
        }
      : { active: false, activatedAtMs: null, pausedAutomations: [], lastUnloadOk: null, lastUnloadMessage: null }
    return {
      ok: true,
      gameMode: snap.gameMode,
      snapshot: snap,
      message: enable ? '游戏礼让模式已开启：已卸载远端 GPU 显存，暂停 1 项 Windows 定时任务' : '已退出游戏模式并恢复 Windows 定时任务'
    }
  }
  if (method === 'radar.updateSettings') {
    const snap = state.snapshot || buildDemoSnapshot()
    snap.settings = {
      ...snap.settings,
      ...(typeof input?.pollIntervalSeconds === 'number' ? { pollIntervalSeconds: input.pollIntervalSeconds } : {}),
      ...(typeof input?.notificationsEnabled === 'boolean' ? { notificationsEnabled: input.notificationsEnabled } : {}),
      ...(typeof input?.includeWindowsRemote === 'boolean' ? { includeWindowsRemote: input.includeWindowsRemote } : {}),
      ...(typeof input?.maxRunsFetch === 'number' ? { maxRunsFetch: input.maxRunsFetch } : {}),
      ...(typeof input?.gpuHubUrl === 'string' ? { gpuHubUrl: input.gpuHubUrl } : {})
    }
    return { ok: true, settings: snap.settings, gpuStatus: snap.gpuStatus, snapshot: snap, message: '演示模式：设置已更新' }
  }
  return { ok: true, snapshot: state.snapshot || buildDemoSnapshot(), hits: [], message: '演示模式已响应' }
}

/* ==========================================================================
   BOOTSTRAPPING
   ========================================================================== */

async function boot() {
  applyTheme(state.theme)
  bindEvents()
  render()

  if (!IS_DEMO) {
    const orcaApi = typeof globalThis.orca !== 'undefined' ? /** @type {any} */ (globalThis.orca) : null
    if (orcaApi && typeof orcaApi.on === 'function') {
      try {
        orcaApi.on('theme', (ev) => {
          if (state.theme === 'auto' && ev && (ev.colorScheme === 'dark' || ev.colorScheme === 'light')) {
            document.documentElement.setAttribute('data-theme', ev.colorScheme)
          }
        })
      } catch {
        // Ignore if host version lacks theme event
      }
    }
    if (orcaApi?.plugin && typeof orcaApi.plugin.on === 'function') {
      orcaApi.plugin.on('radar.updated', (snapshot) => {
        if (snapshot && typeof snapshot === 'object') {
          state.snapshot = snapshot
          state.loading = false
          ensureMissingAvatarsLoaded(snapshot)
          render()
        }
      })
    } else if (orcaApi && typeof orcaApi.on === 'function') {
      orcaApi.on('radar.updated', (snapshot) => {
        if (snapshot && typeof snapshot === 'object') {
          state.snapshot = snapshot
          state.loading = false
          ensureMissingAvatarsLoaded(snapshot)
          render()
        }
      })
    } else if (IS_STANDALONE && POPOUT_TOKEN) {
      try {
        sseSource = new EventSource(`/api/events?token=${encodeURIComponent(POPOUT_TOKEN)}`)
        sseSource.addEventListener('radar.updated', (ev) => {
          try {
            const parsed = JSON.parse(ev.data)
            if (parsed && typeof parsed === 'object') {
              state.snapshot = parsed
              state.loading = false
              ensureMissingAvatarsLoaded(parsed)
              render()
            }
          } catch {
            // Ignore malformed chunk
          }
        })
      } catch {
        // Fallback to manual refresh
      }
    }
  }

  try {
    const [initial, avatars] = await Promise.all([
      callRpc('radar.getState', {}),
      callRpc('radar.getAvatars', {}).catch(() => null)
    ])
    if (avatars && typeof avatars === 'object') {
      state.avatarAssets = {
        mascots: avatars.mascots || {},
        uploads: avatars.uploads || {}
      }
    }
    if (initial) {
      state.snapshot = initial
      ensureMissingAvatarsLoaded(initial)
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : '初始化数据失败', true)
  } finally {
    state.loading = false
    render()
  }
}

void boot()
