import assert from 'node:assert/strict'
import test from 'node:test'
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import type { CliRunner } from './cli.ts'
import {
  aggregateSkippedPrechecks,
  buildRadarSnapshot,
  classifyRunStatus,
  compactSnapshotForWire,
  computeDailyTrend7d,
  computeStatusBarState,
  computeTodayScheduleSlots,
  computeWindowMetrics,
  formatDurationMs,
  formatRelativeNextRun,
  formatScheduleHuman,
  isTimestampInWindow,
  mergeArchivedRuns,
  parseSettings,
  truncateSnapshotForStorage
} from './radar-data.ts'
import { createRadarWorker } from './worker.ts'
import { escapeHtml, renderSafeMarkdown, sanitizeExternalUrl } from '../panel/markdown.mjs'

const TZ = 'Asia/Shanghai'

function shanghaiMs(isoWithoutOffset: string): number {
  return Date.parse(`${isoWithoutOffset}+08:00`)
}

test('time window bucketing handles Asia/Shanghai midnight boundary and 7-day range', () => {
  const nowMs = shanghaiMs('2026-12-22T19:50:00')

  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-22T00:01:00'), 'today', nowMs, TZ), true)
  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-21T23:59:59'), 'today', nowMs, TZ), false)

  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-21T23:59:59'), 'yesterday', nowMs, TZ), true)
  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-21T00:00:00'), 'yesterday', nowMs, TZ), true)
  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-20T23:59:59'), 'yesterday', nowMs, TZ), false)

  // last7d includes today (Dec 22) back through Dec 16 (7 calendar days)
  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-16T00:00:00'), 'last7d', nowMs, TZ), true)
  assert.equal(isTimestampInWindow(shanghaiMs('2026-12-15T23:59:59'), 'last7d', nowMs, TZ), false)
})

test('status classification and window metrics aggregate completed, failed, running, and skipped_precheck', () => {
  assert.equal(classifyRunStatus('completed'), 'completed')
  assert.equal(classifyRunStatus('skipped_precheck'), 'skipped')
  assert.equal(classifyRunStatus('running'), 'running')
  assert.equal(classifyRunStatus('timed_out'), 'failed')
  assert.equal(classifyRunStatus('failed'), 'failed')

  const nowMs = shanghaiMs('2026-12-22T19:50:00')
  const snapshot = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({}),
    remoteStatus: 'disabled',
    remoteHostName: null,
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [{ id: 'bot-ai', name: '内容策划助手' }],
      automations: [
        {
          id: 'auto-1',
          name: '每日巡检',
          enabled: true,
          rrule: '5,35 9-23 * * *',
          timezone: TZ,
          bot: { botId: 'bot-ai' },
          precheck: { command: 'python3 due_check.py' }
        }
      ],
      summaryItems: [],
      runs: [
        {
          id: 'r1',
          automationId: 'auto-1',
          runNumber: 10,
          status: 'completed',
          startedAt: shanghaiMs('2026-12-22T19:35:00'),
          completedAt: shanghaiMs('2026-12-22T19:38:00'),
          outputSnapshot: { content: '已完成 **巡检**。' }
        },
        {
          id: 'r2',
          automationId: 'auto-1',
          runNumber: 9,
          status: 'skipped_precheck',
          startedAt: shanghaiMs('2026-12-22T19:05:00'),
          precheckResult: { exitCode: 1, durationMs: 52, stdout: '', stderr: '' },
          error: 'Precheck exited with code 1.'
        },
        {
          id: 'r3',
          automationId: 'auto-1',
          runNumber: 8,
          status: 'failed',
          startedAt: shanghaiMs('2026-12-22T18:35:00'),
          error: 'Network timeout'
        },
        {
          id: 'r4',
          automationId: 'auto-1',
          runNumber: 7,
          status: 'running',
          startedAt: shanghaiMs('2026-12-22T19:49:00')
        },
        {
          id: 'r5',
          automationId: 'auto-1',
          runNumber: 6,
          status: 'completed',
          startedAt: shanghaiMs('2026-12-21T20:00:00')
        }
      ]
    }
  })

  assert.deepEqual(snapshot.metricsToday, {
    completedCount: 1,
    failedCount: 1,
    runningCount: 1,
    skippedCount: 1,
    totalCount: 4
  })
  assert.deepEqual(snapshot.metricsYesterday, {
    completedCount: 1,
    failedCount: 0,
    runningCount: 0,
    skippedCount: 0,
    totalCount: 1
  })
  assert.equal(computeWindowMetrics(snapshot.runs, 'last7d', nowMs, TZ).totalCount, 5)

  const todayRuns = snapshot.runs.filter((r) => isTimestampInWindow(r.timestampMs, 'today', nowMs, TZ))
  const skippedGroup = aggregateSkippedPrechecks(todayRuns, 'today')
  assert.equal(skippedGroup.count, 1)
  assert.equal(skippedGroup.totalDurationMs, 52)
  assert.equal(skippedGroup.label, '今日闲时 0-Token 跳过 1 次')

  const statusBar = computeStatusBarState(snapshot)
  assert.equal(statusBar.tone, 'danger')
  assert.equal(statusBar.text, 'Radar: 1 异常')
})

test('formatScheduleHuman converts RRULE, 5-field cron, and one-shot schedules into concise Chinese', () => {
  assert.equal(formatScheduleHuman('FREQ=DAILY;BYHOUR=8;BYMINUTE=30', null, TZ), '每天 08:30')
  assert.equal(formatScheduleHuman('FREQ=WEEKLY;BYDAY=SU;BYHOUR=21;BYMINUTE=40', null, TZ), '每周日 21:40')
  assert.equal(formatScheduleHuman('FREQ=HOURLY;INTERVAL=2', null, TZ), '每 2 小时')
  assert.equal(formatScheduleHuman('5,35 9-23 * * *', null, TZ), '09:00–23:59 每 30 分钟')
  assert.equal(formatScheduleHuman('17 9,11,13,15,17,19,21,23 * * *', null, TZ), '09–23 时每 2 小时 (:17)')
  assert.equal(formatScheduleHuman('0 10,21 * * *', null, TZ), '每天 10:00、21:00')
  assert.equal(formatScheduleHuman('30 9 3 * *', null, TZ), '每月 3 日 09:30')
  assert.equal(formatScheduleHuman('0 9 * * 1-5', null, TZ), '工作日 09:00')
  assert.equal(formatScheduleHuman('*/15 * * * *', null, TZ), '每 15 分钟')
  assert.equal(
    formatScheduleHuman(null, { by: shanghaiMs('2026-12-24T18:00:00') }, TZ),
    '一次性 · 12/24 18:00'
  )
})

test('formatRelativeNextRun formats upcoming, imminent, multi-day, and disabled states', () => {
  const nowMs = shanghaiMs('2026-12-22T20:52:00')

  assert.deepEqual(
    formatRelativeNextRun(
      { enabled: false, nextRunAtMs: null, isOnce: false, onceAtMs: null, lastRunCategory: null, timezone: TZ },
      nowMs,
      TZ
    ),
    { label: '已停用', state: 'disabled' }
  )

  assert.deepEqual(
    formatRelativeNextRun(
      {
        enabled: true,
        nextRunAtMs: shanghaiMs('2026-12-22T21:17:00'),
        isOnce: false,
        onceAtMs: null,
        lastRunCategory: 'completed',
        timezone: TZ
      },
      nowMs,
      TZ
    ),
    { label: '25 分钟后 · 21:17', state: 'upcoming' }
  )

  assert.deepEqual(
    formatRelativeNextRun(
      {
        enabled: true,
        nextRunAtMs: shanghaiMs('2026-12-22T20:57:00'),
        isOnce: false,
        onceAtMs: null,
        lastRunCategory: 'completed',
        timezone: TZ
      },
      nowMs,
      TZ
    ),
    { label: '5 分钟后 · 20:57', state: 'imminent' }
  )

  assert.deepEqual(
    formatRelativeNextRun(
      {
        enabled: true,
        nextRunAtMs: null,
        isOnce: true,
        onceAtMs: shanghaiMs('2026-12-24T22:00:00'),
        lastRunCategory: null,
        timezone: TZ
      },
      nowMs,
      TZ
    ),
    { label: '2 天后 · 12/24 22:00', state: 'upcoming' }
  )

  assert.equal(formatDurationMs(55), '55ms')
  assert.equal(formatDurationMs(4200), '4.2s')
  assert.equal(formatDurationMs(365000), '6m 5s')
  assert.equal(formatDurationMs(659_600), '11m')
})

test('renderSafeMarkdown strictly blocks XSS payloads while rendering safe Markdown and file refs', () => {
  const malicious = [
    '# 巡检报告 <script>alert(1)</script>',
    '- 恶意图片 <img src=x onerror="alert(2)">',
    '- 恶意链接 [点我](javascript:alert(3)) 和 [数据](data:text/html,<script>x</script>)',
    '- 安全外链 [官方文档](https://example.com/docs?a=1&b=2)',
    '- 本地回执 [2026-12-22 巡检.md](file:///workspace/demo-notes/report.md)',
    '',
    '```html',
    '<script>evil()</script>',
    '```'
  ].join('\n')

  const html = renderSafeMarkdown(malicious)

  // Raw dangerous tags, live event handler attributes, & dangerous protocols must never appear
  assert.equal(/<script/i.test(html), false)
  assert.equal(/<img\b/i.test(html), false)
  assert.equal(/<[^>]*\bonerror\s*=/i.test(html), false)
  assert.equal(/href\s*=\s*["']\s*javascript:/i.test(html), false)
  assert.equal(html.includes('javascript:alert'), false)
  assert.equal(html.includes('data:text/html'), false)

  // Escaped inert text is preserved
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true)
  assert.equal(html.includes('&lt;img src=x onerror=&quot;alert(2)&quot;&gt;'), true)

  // Safe external link & file chip rendered cleanly
  assert.equal(html.includes('data-action="open-external"'), true)
  assert.equal(html.includes('https://example.com/docs?a=1&amp;b=2'), true)
  assert.equal(html.includes('data-action="copy-text"'), true)
  assert.equal(html.includes('/workspace/demo-notes/report.md'), true)
  assert.equal(html.includes('href="file:'), false)

  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null)
  assert.equal(sanitizeExternalUrl('vbscript:msgbox(1)'), null)
  assert.equal(sanitizeExternalUrl('https://orca.example.com/x'), 'https://orca.example.com/x')
  assert.equal(escapeHtml(`"a' <b&c>`), '&quot;a&#39; &lt;b&amp;c&gt;')
})

function createMockOrcaWorker(initialSettings: Record<string, JsonValue> = {}) {
  const storage = new Map<string, JsonValue>()
  const settingsState: Record<string, JsonValue> = { ...initialSettings }
  const panelHandlers = new Map<string, (input: unknown, ctx: { signal: AbortSignal }) => Promise<unknown>>()
  const posted: Array<{ event: string; payload: unknown }> = []
  const statusBarUpdates: unknown[] = []
  const notifications: unknown[] = []
  const logs: string[] = []

  const api = {
    api: { major: 1, minor: 10 },
    grantedCapabilities: ['storage:own', 'settings:own', 'notifications:show'],
    log: (msg: string) => logs.push(msg),
    host: {
      has: (method: string) => method === 'statusBar.update' || method === 'notifications.show',
      call: async (method: string, params?: unknown) => {
        if (method === 'statusBar.update') {
          statusBarUpdates.push(params)
          return { ok: true }
        }
        if (method === 'notifications.show') {
          notifications.push(params)
          return { ok: true }
        }
        return { ok: true }
      }
    },
    storage: {
      get: async (key: string) => storage.get(key) ?? null,
      set: async (key: string, value: JsonValue) => {
        storage.set(key, value)
      },
      delete: async (key: string) => {
        storage.delete(key)
      },
      keys: async () => Array.from(storage.keys()),
      onDidChange: () => ({ dispose: () => {} })
    },
    settings: {
      get: async () => ({ ...settingsState }),
      set: async (key: string, value: JsonValue) => {
        settingsState[key] = value
      },
      onDidChange: () => ({ dispose: () => {} })
    },
    panels: {
      handle: (name: string, fn: (input: unknown, ctx: { signal: AbortSignal }) => Promise<unknown>) => {
        panelHandlers.set(name, fn)
        return { dispose: () => panelHandlers.delete(name) }
      },
      post: (event: string, payload: unknown) => {
        posted.push({ event, payload })
      }
    },
    commands: {
      register: () => ({ dispose: () => {} })
    },
    events: {
      on: () => ({ dispose: () => {} })
    },
    hooks: {
      on: () => ({ dispose: () => {} })
    },
    secrets: {
      get: async () => null,
      set: async () => {},
      delete: async () => {},
      protection: async () => ({ status: 'os-keyring' })
    }
  } as unknown as OrcaWorkerApi

  return { api, panelHandlers, posted, statusBarUpdates, notifications, settingsState, logs }
}

test('worker silently falls back to local data when Windows remote exceeds strict timeout', async () => {
  const nowMs = shanghaiMs('2026-12-22T19:50:00')
  const calls: string[][] = []

  const runner: CliRunner = {
    async exec(args, options) {
      calls.push([...args])
      if (args.includes('--environment')) {
        // Simulate hung Windows machine until aborted by timeout
        return new Promise((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('late timeout')), 5_000)
          options.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              const err = new Error('aborted')
              err.name = 'AbortError'
              reject(err)
            },
            { once: true }
          )
        })
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              automations: [
                { id: 'a1', name: '早间巡检', enabled: true, rrule: 'FREQ=DAILY;BYHOUR=8;BYMINUTE=30', bot: { botId: 'b1' } }
              ],
              items: []
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              runs: [
                { id: 'r1', automationId: 'a1', runNumber: 5, status: 'completed', startedAt: nowMs - 60_000 }
              ],
              nextCursor: null
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b1', name: '全能总管' }] } }),
          stderr: ''
        }
      }
      if (args[0] === 'environment' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({ ok: true, result: { environments: [{ id: 'e1', name: 'Windows' }] } }),
          stderr: ''
        }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: true, pollIntervalSeconds: 60, maxRunsFetch: 200 })
  const startedAt = Date.now()
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false,
    remoteTimeoutMs: 120
  })

  try {
    const refreshHandler = mock.panelHandlers.get('radar.refresh')
    assert.ok(refreshHandler)
    const snap = (await refreshHandler({}, { signal: new AbortController().signal })) as any
    const elapsedMs = Date.now() - startedAt

    assert.equal(snap.remoteStatus, 'offline_fallback')
    assert.equal(snap.pollError, null)
    assert.equal(snap.automations.length, 1)
    assert.equal(snap.runs.length, 1)
    assert.equal(snap.runs[0].botName, '全能总管')
    assert.ok(elapsedMs < 1500, `Expected fast silent fallback, took ${elapsedMs}ms`)
  } finally {
    teardown()
  }
})

test('worker merges Windows remote data, paginates runs, deduplicates concurrent refreshes, and opens chat safely', async () => {
  const nowMs = shanghaiMs('2026-12-22T19:50:00')
  let localAutoListCalls = 0
  const openChatArgs: string[][] = []

  const runner: CliRunner = {
    async exec(args) {
      if (args[0] === 'worktree' && args[1] === 'activate') {
        activatedArgs.push(args)
        return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open') {
        openChatArgs.push([...args])
        return { stdout: JSON.stringify({ ok: true, result: { focused: true } }), stderr: '' }
      }
      if (args.includes('--environment')) {
        if (args[0] === 'automations' && args[1] === 'list') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                automations: [{ id: 'win-a1', name: 'Windows GPU 巡检', enabled: true, rrule: '0 20 * * *' }],
                items: []
              }
            }),
            stderr: ''
          }
        }
        if (args[0] === 'automations' && args[1] === 'runs') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                runs: [{ id: 'win-r1', automationId: 'win-a1', status: 'completed', startedAt: nowMs - 120_000 }],
                nextCursor: null
              }
            }),
            stderr: ''
          }
        }
        return { stdout: JSON.stringify({ ok: true, result: { bots: [] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        localAutoListCalls++
        await new Promise((r) => setTimeout(r, 25))
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              automations: [{ id: 'a1', name: '本机巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b1' } }],
              items: []
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        if (args.includes('--cursor')) {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                runs: [{ id: 'r2', automationId: 'a1', runNumber: 1, status: 'completed', startedAt: nowMs - 86_400_000 }],
                nextCursor: null
              }
            }),
            stderr: ''
          }
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              runs: [{ id: 'r1', automationId: 'a1', runNumber: 2, status: 'completed', startedAt: nowMs - 60_000 }],
              nextCursor: 'cursor-page-2'
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b1', name: '全能总管' }] } }), stderr: '' }
      }
      if (args[0] === 'environment' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { environments: [{ id: 'e1', name: 'Windows' }] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: true, maxRunsFetch: 200 })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false
  })

  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const openChat = mock.panelHandlers.get('radar.openChat')!

    // 3 concurrent calls must share the in-flight poll
    const [s1, s2, s3] = (await Promise.all([
      refresh({}, { signal: new AbortController().signal }),
      refresh({}, { signal: new AbortController().signal }),
      refresh({}, { signal: new AbortController().signal })
    ])) as any[]

    assert.equal(localAutoListCalls, 1)
    assert.equal(s1.remoteStatus, 'merged')
    assert.equal(s2.automations.length, 2)
    assert.equal(s3.runs.length, 3)

    const chatRes = (await openChat(
      { botId: 'b1', chatSessionId: 'sess-123' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(chatRes.ok, true)
    assert.deepEqual(openChatArgs[0], ['bot', 'chats', 'open', 'sess-123', '--bot', '全能总管', '--focus', '--json'])
  } finally {
    teardown()
  }
})

test('buildRadarSnapshot aggregates local + remote bot statuses sorted by activity and worker toggles/runs automations', async () => {
  const nowMs = shanghaiMs('2026-12-26T16:30:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({}),
    remoteStatus: 'merged',
    remoteHostName: 'Windows',
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [
        { id: 'b-idle', name: '全能总管', agent: 'antigravity', paused: false },
        { id: 'b-work', name: '设计策展助手', agent: 'antigravity', paused: false },
        { id: 'b-win', name: 'Windows 研发分身', agent: 'codex', server: { name: 'Windows', on: 'Windows' } }
      ],
      agents: [
        {
          orcaSessionId: 'sess-work',
          workspace: '设计策展助手',
          state: 'working',
          lastAssistantMessage: '正在生成猫咪表情包…',
          updatedAt: nowMs - 5_000
        },
        {
          orcaSessionId: 'sess-idle',
          workspace: '全能总管',
          state: 'done',
          lastAssistantMessage: '巡检完成',
          updatedAt: nowMs - 600_000
        }
      ],
      automations: [
        { id: 'a-1', name: '早间巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b-idle' } },
        { id: 'a-2', name: '停用任务', enabled: false, rrule: '0 10 * * *', bot: { botId: 'b-idle' } }
      ],
      summaryItems: [],
      runs: [
        { id: 'r-fail', automationId: 'a-1', status: 'failed', startedAt: nowMs - 120_000, error: 'boom' }
      ]
    },
    remote: {
      hostLabel: 'Windows',
      environment: 'Windows',
      bots: [{ id: 'b-win', name: 'Windows 研发分身', agent: 'codex', paused: false }],
      agents: [
        {
          orcaSessionId: 'sess-win',
          workspace: 'Windows 研发分身',
          state: 'done',
          lastAssistantMessage: 'Track W 已交付',
          updatedAt: nowMs - 30_000
        }
      ],
      automations: [],
      summaryItems: [],
      runs: []
    }
  })

  // Deduplicated to 3 bots: working first, attention second, idle third
  assert.equal(snap.botStatuses.length, 3)
  assert.equal(snap.botStatuses[0].name, '设计策展助手')
  assert.equal(snap.botStatuses[0].status, 'working')
  assert.equal(snap.botStatuses[0].latestSessionId, 'sess-work')

  assert.equal(snap.botStatuses[1].name, '全能总管')
  assert.equal(snap.botStatuses[1].status, 'attention')
  assert.equal(snap.botStatuses[1].enabledAutomationCount, 1)
  assert.equal(snap.botStatuses[1].totalAutomationCount, 2)
  assert.equal(snap.botStatuses[1].todayFailedCount, 1)

  assert.equal(snap.botStatuses[2].name, 'Windows 研发分身')
  assert.equal(snap.botStatuses[2].environment, 'Windows')
  assert.equal(snap.botStatuses[2].status, 'idle')
  assert.equal(snap.botStatuses[2].latestSessionId, 'sess-win')

  // Test toggleAutomation & runAutomation RPC handlers
  const recordedCalls: string[][] = []
  let isEnabled = true
  const runner: CliRunner = {
    async exec(args) {
      recordedCalls.push([...args])
      if (args[0] === 'automations' && args[1] === 'edit') {
        isEnabled = args.includes('--enabled')
        return { stdout: JSON.stringify({ ok: true, result: { enabled: isEnabled } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'run') {
        return { stdout: JSON.stringify({ ok: true, result: { runId: 'run-manual-1' } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              automations: [{ id: 'a-1', name: '早间巡检', enabled: isEnabled, rrule: '0 9 * * *', bot: { botId: 'b-1' } }],
              items: []
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [], nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-1', name: '全能总管', agent: 'antigravity' }] } }), stderr: '' }
      }
      if (args[0] === 'agent' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { agents: [] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: false })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: true
  })

  try {
    const toggle = mock.panelHandlers.get('radar.toggleAutomation')!
    const runNow = mock.panelHandlers.get('radar.runAutomation')!

    const toggleRes = (await toggle(
      { automationId: 'a-1', enabled: false, environment: 'Windows' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(toggleRes.ok, true)
    assert.equal(toggleRes.message, '已停用')
    assert.deepEqual(
      recordedCalls.find((c) => c[0] === 'automations' && c[1] === 'edit'),
      ['automations', 'edit', 'a-1', '--disabled', '--environment', 'Windows', '--json']
    )

    const runRes = (await runNow(
      { automationId: 'a-1' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(runRes.ok, true)
    assert.deepEqual(
      recordedCalls.find((c) => c[0] === 'automations' && c[1] === 'run'),
      ['automations', 'run', 'a-1', '--json']
    )
  } finally {
    teardown()
  }
})

test('v0.3.0 captures standalone worktree agents, active terminals, Bot sub-sessions, and GPU status', () => {
  const nowMs = shanghaiMs('2026-12-26T16:45:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({ pollIntervalSeconds: 15, notificationsEnabled: true }),
    remoteStatus: 'merged',
    remoteHostName: 'Windows',
    gpuStatus: {
      online: true,
      gpuName: 'NVIDIA GeForce RTX GPU',
      vramFreeMb: 12220,
      vramUsedMb: 3842,
      vramTotalMb: 16376,
      gpuUtilPct: 40,
      gamingBusy: false
    },
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [{ id: 'b-main', name: '全能总管', agent: 'antigravity', paused: false }],
      agents: [
        {
          orcaSessionId: 'sess-1',
          workspace: '全能总管',
          title: '主线会话',
          state: 'working',
          lastAssistantMessage: '正在核对清单',
          updatedAt: nowMs - 2_000
        },
        {
          orcaSessionId: 'sess-2',
          workspace: '全能总管',
          title: '历史复盘',
          state: 'done',
          lastAssistantMessage: '已完成复盘',
          updatedAt: nowMs - 60_000
        }
      ],
      terminals: [
        {
          handle: 'term_abc',
          title: 'ffmpeg 压制',
          worktreeDisplayName: 'xhs-cat',
          running: true,
          command: 'ffmpeg -i input.mp4'
        }
      ],
      automations: [
        { id: 'auto-1', name: '定时巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b-main' } }
      ],
      summaryItems: [],
      runs: [
        {
          id: 'run-live',
          automationId: 'auto-1',
          status: 'running',
          chatSessionId: 'sess-1',
          startedAt: nowMs - 30_000
        }
      ]
    },
    remote: {
      hostLabel: 'Windows',
      environment: 'Windows',
      bots: [{ id: 'b-win', name: 'Windows 研发分身', agent: 'codex', paused: false }],
      agents: [
        {
          orcaSessionId: 'win-wt-sess',
          workspace: 'Fix watchdog cdp dom',
          worktreeId: 'id:repo1::E:\\ai\\xhs-ai-cat-live',
          title: 'Target repository: E:\\ai\\xhs-ai-cat-live',
          agent: 'codex',
          state: 'working',
          updatedAt: nowMs - 4_000
        }
      ],
      terminals: [],
      automations: [],
      summaryItems: [],
      runs: []
    }
  })

  // Bot sub-sessions populated (working first, then done)
  const mainBot = snap.botStatuses.find((b) => b.id === 'b-main')!
  assert.equal(mainBot.sessions.length, 2)
  assert.equal(mainBot.sessions[0].id, 'sess-1')
  assert.equal(mainBot.sessions[0].state, 'working')
  assert.equal(mainBot.sessions[1].id, 'sess-2')
  assert.equal(mainBot.sessions[1].state, 'done')

  // Live tasks capture Bot chat (enriched with automationId/runId!), standalone Windows worktree agent, and running terminal
  assert.equal(snap.liveTasks.length, 3)
  const botLive = snap.liveTasks.find((t) => t.kind === 'bot_chat')!
  assert.equal(botLive.automationId, 'auto-1')
  assert.equal(botLive.runId, 'run-live')

  const wtLive = snap.liveTasks.find((t) => t.kind === 'worktree_agent')!
  assert.equal(wtLive.title, 'Fix watchdog cdp dom')
  assert.equal(wtLive.environment, 'Windows')
  assert.equal(wtLive.worktreeId, 'id:repo1::E:\\ai\\xhs-ai-cat-live')

  const termLive = snap.liveTasks.find((t) => t.kind === 'terminal')!
  assert.equal(termLive.terminalHandle, 'term_abc')

  // GPU status preserved and status bar reflects live tasks
  assert.equal(snap.gpuStatus?.vramFreeMb, 12220)
  const statusBar = computeStatusBarState(snap)
  assert.equal(statusBar.tone, 'accent')
  assert.equal(statusBar.text, 'Radar: 3 干活中')
})

test('v0.3.0 worker handles cancelRun, focusTask, pollInterval, notifications toggle, and deduplicated desktop alerts', async () => {
  const nowMs = shanghaiMs('2026-12-26T16:50:00')
  const recordedCalls: string[][] = []
  let pollRound = 0

  const runner: CliRunner = {
    async exec(args) {
      recordedCalls.push([...args])
      if (args[0] === 'automations' && args[1] === 'cancel-run') {
        return { stdout: JSON.stringify({ ok: true, result: { canceled: true } }), stderr: '' }
      }
      if (args[0] === 'worktree' && args[1] === 'activate') {
        return { stdout: JSON.stringify({ ok: true, result: { activated: true } }), stderr: '' }
      }
      if (args[0] === 'terminal' && args[1] === 'switch') {
        return { stdout: JSON.stringify({ ok: true, result: { switched: true } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              automations: [{ id: 'a-1', name: '早间巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b-1' } }],
              items: []
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        pollRound++
        const runs = pollRound === 1
          ? [{ id: 'old-fail', automationId: 'a-1', status: 'failed', startedAt: nowMs - 600_000, error: 'old error' }]
          : [
              { id: 'old-fail', automationId: 'a-1', status: 'failed', startedAt: nowMs - 600_000, error: 'old error' },
              { id: 'new-fail', automationId: 'a-1', status: 'failed', startedAt: nowMs - 10_000, error: 'fresh boom' }
            ]
        return { stdout: JSON.stringify({ ok: true, result: { runs, nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-1', name: '全能总管' }] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: false, pollIntervalSeconds: 30, notificationsEnabled: true })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    gpuProber: async () => ({
      online: true,
      gpuName: 'NVIDIA GeForce RTX GPU',
      vramFreeMb: 2048,
      vramUsedMb: 14328,
      vramTotalMb: 16376,
      gpuUtilPct: 92,
      gamingBusy: true
    }),
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false
  })

  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const cancelRun = mock.panelHandlers.get('radar.cancelRun')!
    const focusTask = mock.panelHandlers.get('radar.focusTask')!
    const setPoll = mock.panelHandlers.get('radar.setPollInterval')!
    const setNotif = mock.panelHandlers.get('radar.setNotificationsEnabled')!

    // First poll hydrates existing old-fail without spamming desktop notification
    const s1 = (await refresh({}, { signal: new AbortController().signal })) as any
    assert.equal(s1.gpuStatus.gamingBusy, true)
    assert.equal(mock.notifications.length, 0)

    // Second poll introduces new-fail -> triggers exactly 1 desktop notification
    await refresh({}, { signal: new AbortController().signal })
    assert.equal(mock.notifications.length, 1)

    // Third poll repeats same new-fail -> deduplicated, still 1 notification
    await refresh({}, { signal: new AbortController().signal })
    assert.equal(mock.notifications.length, 1)

    // Cancel stuck run passes --run and --environment
    const cancelRes = (await cancelRun(
      { automationId: 'a-1', runId: 'r-stuck', environment: 'Windows' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(cancelRes.ok, true)
    assert.deepEqual(
      recordedCalls.find((c) => c[0] === 'automations' && c[1] === 'cancel-run'),
      ['automations', 'cancel-run', 'a-1', '--run', 'r-stuck', '--environment', 'Windows', '--json']
    )

    // Focus worktree + folder guard + terminal switch
    const wtRes = (await focusTask(
      { worktreeId: 'id:repo::path', environment: 'Windows' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(wtRes.ok, true)
    assert.deepEqual(
      recordedCalls.find((c) => c[0] === 'worktree' && c[1] === 'activate'),
      ['worktree', 'activate', '--worktree', 'id:repo::path', '--environment', 'Windows', '--json']
    )

    const folderRes = (await focusTask(
      { worktreeId: 'folder:abc' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(folderRes.ok, false)

    const termRes = (await focusTask(
      { terminalHandle: 'term_123' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(termRes.ok, true)
    assert.deepEqual(
      recordedCalls.find((c) => c[0] === 'terminal' && c[1] === 'switch'),
      ['terminal', 'switch', '--terminal', 'term_123', '--json']
    )

    // Poll interval & notifications toggle persist to settings
    const pollRes = (await setPoll({ pollIntervalSeconds: 15 }, { signal: new AbortController().signal })) as any
    assert.equal(pollRes.ok, true)
    assert.equal(mock.settingsState.pollIntervalSeconds, 15)

    const notifRes = (await setNotif({ enabled: false }, { signal: new AbortController().signal })) as any
    assert.equal(notifRes.ok, true)
    assert.equal(mock.settingsState.notificationsEnabled, false)
  } finally {
    teardown()
  }
})

test('v0.4.0 computes automation health diagnostics (#82657/#72327), precheck/prompt fields (#58801), and archived runs (#51803)', () => {
  const nowMs = shanghaiMs('2026-12-26T17:45:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({}),
    remoteStatus: 'disabled',
    remoteHostName: null,
    expiries: { '本机:auto-exp': nowMs + 12 * 60 * 60 * 1000 },
    archivedRuns: [
      {
        id: 'arch-1',
        automationId: 'deleted-once',
        automationName: '已结束的一次性等待',
        runNumber: 1,
        botId: 'b-ok',
        botName: '全能总管',
        hostLabel: '本机',
        environment: null,
        status: 'completed',
        category: 'completed',
        trigger: 'scheduled',
        timestampMs: nowMs - 3_600_000,
        startedAtMs: nowMs - 3_600_000,
        completedAtMs: nowMs - 3_550_000,
        durationMs: 50_000,
        summaryText: '已完成提醒',
        outputMarkdown: '已完成提醒',
        outputTruncated: false,
        error: null,
        precheck: null,
        chatSessionId: 'sess-arch',
        workspaceId: null,
        archived: true
      }
    ],
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [
        { id: 'b-ok', name: '全能总管', paused: false },
        { id: 'b-paused', name: '暂停Bot', paused: true }
      ],
      automations: [
        {
          id: 'auto-fail',
          name: '连败任务',
          enabled: true,
          rrule: '0 9 * * *',
          prompt: '检查状态',
          precheck: { command: 'python3 check.py' },
          bot: { botId: 'b-ok' }
        },
        {
          id: 'auto-idle',
          name: '空转任务',
          enabled: true,
          rrule: '*/30 * * * *',
          precheck: { command: 'python3 due.py' },
          bot: { botId: 'b-ok' }
        },
        {
          id: 'auto-paused',
          name: '归属Bot已暂停',
          enabled: true,
          rrule: '0 10 * * *',
          bot: { botId: 'b-paused' }
        },
        {
          id: 'auto-missing',
          name: '归属Bot失效',
          enabled: true,
          rrule: '0 11 * * *',
          bot: { botId: 'b-gone' }
        },
        {
          id: 'auto-exp',
          name: '即将到期任务',
          enabled: true,
          rrule: '0 12 * * *',
          bot: { botId: 'b-ok' }
        }
      ],
      summaryItems: [],
      runs: [
        { id: 'f1', automationId: 'auto-fail', status: 'failed', startedAt: nowMs - 60_000, error: 'err1' },
        { id: 'f2', automationId: 'auto-fail', status: 'failed', startedAt: nowMs - 120_000, error: 'err2' },
        ...Array.from({ length: 6 }, (_, i) => ({
          id: `sk-${i}`,
          automationId: 'auto-idle',
          status: 'skipped_precheck',
          startedAt: nowMs - (i + 1) * 1800_000
        }))
      ]
    }
  })

  const byId = new Map(snap.automations.map((a) => [a.id, a]))
  assert.equal(byId.get('auto-fail')?.health.level, 'failing')
  assert.equal(byId.get('auto-fail')?.health.consecutiveFailures, 2)
  assert.equal(byId.get('auto-fail')?.precheckCommand, 'python3 check.py')
  assert.equal(byId.get('auto-fail')?.prompt, '检查状态')
  assert.equal(byId.get('auto-idle')?.health.level, 'ok')
  assert.equal(byId.get('auto-idle')?.health.skippedRuns7d, 6)
  assert.equal(byId.get('auto-paused')?.health.level, 'bot_paused')
  assert.equal(byId.get('auto-missing')?.health.level, 'bot_missing')
  assert.equal(byId.get('auto-exp')?.health.level, 'expiring_soon')

  assert.equal(snap.archivedRunCount, 1)
  assert.equal(snap.runs.some((r) => r.id === 'arch-1' && r.archived === true), true)

  // Verify mergeArchivedRuns preserves disappeared run when automation removed
  const merged = mergeArchivedRuns([], snap.runs.filter((r) => !r.archived), [], new Set())
  assert.equal(merged.length, 8)
  assert.equal(merged.every((r) => r.archived === true), true)
})

test('v0.4.0 worker supports bulkAutomations (#82256), editAutomation (#58801), auto-expiry (#82657), bot chat cleanup (#48303), and recentFinished (#55472)', async () => {
  const nowMs = shanghaiMs('2026-12-26T17:50:00')
  const recordedCalls: string[][] = []
  let pollRound = 0
  let auto2Enabled = true

  const runner: CliRunner = {
    async exec(args) {
      recordedCalls.push([...args])
      if (args[0] === 'automations' && args[1] === 'edit') {
        if (args[2] === 'a-2' && args.includes('--disabled')) auto2Enabled = false
        return { stdout: JSON.stringify({ ok: true, result: { updated: true } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'remove') {
        return { stdout: JSON.stringify({ ok: true, result: { removed: true } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'close') {
        return { stdout: JSON.stringify({ ok: true, result: { closed: 1 } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              bot: '社媒互动官',
              chats: [
                { id: 'c-home', title: 'Home', lastActivityAt: nowMs - 10 * 86_400_000, home: true, closed: false },
                { id: 'c-fresh', title: 'Recent run', lastActivityAt: nowMs - 3600_000, home: false, closed: false },
                { id: 'c-old', title: 'Old run 12', lastActivityAt: nowMs - 5 * 86_400_000, home: false, closed: false }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              automations: [
                { id: 'a-1', name: '早间巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b-1' } },
                { id: 'a-2', name: '临时实验', enabled: auto2Enabled, rrule: '0 10 * * *', bot: { botId: 'b-1' } }
              ],
              items: []
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        pollRound++
        const runs = pollRound <= 1
          ? [{ id: 'r-old', automationId: 'a-1', status: 'completed', startedAt: nowMs - 3600_000 }]
          : [
              { id: 'r-new', automationId: 'a-1', status: 'completed', startedAt: nowMs - 30_000, completedAt: nowMs - 5_000 },
              { id: 'r-old', automationId: 'a-1', status: 'completed', startedAt: nowMs - 3600_000 }
            ]
        return { stdout: JSON.stringify({ ok: true, result: { runs, nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-1', name: '社媒互动官' }] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: false, notificationsEnabled: true })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    gpuProber: async () => null,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false
  })

  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const bulk = mock.panelHandlers.get('radar.bulkAutomations')!
    const edit = mock.panelHandlers.get('radar.editAutomation')!
    const previewCleanup = mock.panelHandlers.get('radar.previewBotCleanup')!
    const execCleanup = mock.panelHandlers.get('radar.cleanupBotChats')!
    const dismissRecent = mock.panelHandlers.get('radar.dismissRecent')!

    // Round 1 hydrates baseline (no fake recentFinished)
    const s1 = (await refresh({}, { signal: new AbortController().signal })) as any
    assert.equal(s1.recentFinished.length, 0)

    // Round 2 sees r-new complete -> shows up in recentFinished (#55472)
    const s2 = (await refresh({}, { signal: new AbortController().signal })) as any
    assert.equal(s2.recentFinished.length, 1)
    assert.equal(s2.recentFinished[0].runId, 'r-new')

    // Dismiss recent clears it cleanly
    const disRes = (await dismissRecent({ all: true }, { signal: new AbortController().signal })) as any
    assert.equal(disRes.snapshot.recentFinished.length, 0)

    // Edit automation precheck + expiry date (#58801 + #82657)
    const editRes = (await edit(
      {
        automationId: 'a-2',
        hostLabel: '本机',
        precheckCommand: 'python3 check.py',
        expiresAtMs: nowMs - 1000, // already expired -> next poll auto-disables!
        updatePrecheck: true,
        updateExpiry: true
      },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(editRes.ok, true)
    assert.ok(
      recordedCalls.some((c) => c[0] === 'automations' && c[1] === 'edit' && c[2] === 'a-2' && c.includes('--precheck')),
      'Expected precheck CLI edit call'
    )
    assert.equal(auto2Enabled, false, 'Expired automation should be auto-disabled during poll')

    // Bulk disable + delete (#82256)
    const bulkRes = (await bulk(
      { action: 'disable', items: [{ automationId: 'a-1' }, { automationId: 'a-2', environment: 'Windows' }] },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(bulkRes.ok, true)
    assert.equal(bulkRes.succeeded, 2)

    // Bot chat cleanup preview + execute protects Home & fresh chats (#48303)
    const prevRes = (await previewCleanup(
      { botId: 'b-1', botName: '社媒互动官', olderThanDays: 3 },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(prevRes.ok, true)
    assert.equal(prevRes.closableCount, 1)
    assert.equal(prevRes.protectedCount, 1)

    const cleanRes = (await execCleanup(
      { botId: 'b-1', botName: '社媒互动官', olderThanDays: 3 },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(cleanRes.ok, true)
    assert.equal(cleanRes.closedCount, 1)
    assert.deepEqual(
      recordedCalls.find((c) => c[0] === 'bot' && c[1] === 'chats' && c[2] === 'close'),
      ['bot', 'chats', 'close', 'c-old', '--bot', '社媒互动官', '--json']
    )
  } finally {
    teardown()
  }
})

test('v0.5.0 computes 7-day trend bars and 24h schedule collision radar', () => {
  const nowMs = shanghaiMs('2026-12-26T18:00:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({}),
    remoteStatus: 'disabled',
    remoteHostName: null,
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [{ id: 'b1', name: '全能总管' }],
      automations: [
        { id: 'a1', name: '早9点任务1', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b1' } },
        { id: 'a2', name: '早9点任务2', enabled: true, rrule: '15 9,21 * * *', bot: { botId: 'b1' } },
        { id: 'a3', name: '早9点任务3', enabled: true, rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=30', bot: { botId: 'b1' } },
        { id: 'a4', name: '已停用不计入', enabled: false, rrule: '0 9 * * *', bot: { botId: 'b1' } }
      ],
      summaryItems: [],
      runs: [
        { id: 'r1', automationId: 'a1', status: 'completed', startedAt: nowMs - 60_000 },
        { id: 'r2', automationId: 'a1', status: 'skipped_precheck', startedAt: nowMs - 120_000 },
        { id: 'r3', automationId: 'a1', status: 'failed', startedAt: nowMs - 86_400_000 }
      ]
    }
  })

  assert.equal(snap.dailyTrend7d.length, 7)
  assert.equal(snap.dailyTrend7d[6].label, '今天')
  assert.equal(snap.dailyTrend7d[6].completed, 1)
  assert.equal(snap.dailyTrend7d[6].skipped, 1)
  assert.equal(snap.dailyTrend7d[5].failed, 1)

  const slots = computeTodayScheduleSlots(snap.automations, nowMs, TZ)
  assert.equal(slots.length, 24)
  assert.equal(slots[9].count, 3)
  assert.equal(slots[9].collision, true)
  assert.equal(slots[21].count, 1)
  assert.equal(slots[21].collision, false)
  assert.equal(computeDailyTrend7d(snap.runs, nowMs, TZ).length, 7)
})

test('v0.5.0 worker handles Kanban board todos, direct dispatch, session full-text search, and popout URL', async () => {
  const nowMs = shanghaiMs('2026-12-26T18:10:00')
  const recordedCalls: string[][] = []

  const runner: CliRunner = {
    async exec(args) {
      recordedCalls.push([...args])
      if (args[0] === 'orchestration' && args[1] === 'send') {
        return { stdout: JSON.stringify({ ok: true, result: { delivered: true } }), stderr: '' }
      }
      if (args[0] === 'search') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              hits: [
                {
                  agent: 'antigravity',
                  sessionId: 'raw-sess-1',
                  title: '全能总管 每日巡检',
                  cwd: '/home/demo/.orca/bots/bot',
                  updatedAt: '2026-12-26T09:00:00.000Z',
                  messageCount: 8,
                  structuredSession: { sessionId: 'chat-sess-1' }
                }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { automations: [], items: [] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [], nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-main', name: '全能总管' }] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: false })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    gpuProber: async () => null,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: true
  })

  try {
    const addTodo = mock.panelHandlers.get('radar.addBoardTodo')!
    const updateTodo = mock.panelHandlers.get('radar.updateBoardTodo')!
    const search = mock.panelHandlers.get('radar.searchSessions')!
    const popout = mock.panelHandlers.get('radar.openPopout')!

    const added = (await addTodo(
      { title: '检查公众号排版', botId: 'b-main', botName: '全能总管', dispatchNow: false },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(added.ok, true)
    assert.equal(added.todo.status, 'todo')
    assert.equal(added.snapshot.boardTodos.length, 1)

    const dispatched = (await updateTodo(
      { id: added.todo.id, action: 'dispatch' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(dispatched.ok, true)
    assert.ok(
      recordedCalls.some((c) => c[0] === 'orchestration' && c[1] === 'send' && c.includes('bot:全能总管')),
      'Expected orchestration send to bot:全能总管'
    )

    const doneRes = (await updateTodo(
      { id: added.todo.id, action: 'done' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(doneRes.ok, true)
    assert.equal(doneRes.snapshot.boardTodos[0].status, 'done')

    const searchRes = (await search(
      { query: '巡检', limit: 10 },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(searchRes.ok, true)
    assert.equal(searchRes.hits.length, 1)
    assert.equal(searchRes.hits[0].chatSessionId, 'chat-sess-1')

    const popRes = (await popout({ tab: 'board' }, { signal: new AbortController().signal })) as any
    assert.equal(popRes.ok, true)
    assert.ok(String(popRes.url).includes('standalone=1'))
  } finally {
    teardown()
  }
})

test('v0.6.0 multi-node fleet merges N remote hosts in parallel, isolates offline hosts, and searches across online hosts', async () => {
  const nowMs = shanghaiMs('2026-12-26T18:30:00')

  const runner: CliRunner = {
    async exec(args, options) {
      const envIdx = args.indexOf('--environment')
      const targetEnv = envIdx >= 0 ? args[envIdx + 1] : null

      // Simulate 3rd remote host (MacBook-Pro) being offline/hung
      if (targetEnv === 'MacBook-Pro') {
        return new Promise((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('offline')), 5_000)
          options.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              const err = new Error('aborted')
              err.name = 'AbortError'
              reject(err)
            },
            { once: true }
          )
        })
      }

      if (args[0] === 'environment' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              environments: [
                { id: 'e-win', name: 'Windows' },
                { id: 'e-linux', name: 'Linux-GPU' },
                { id: 'e-mba', name: 'MacBook-Pro' }
              ]
            }
          }),
          stderr: ''
        }
      }

      if (args[0] === 'search') {
        if (targetEnv === 'Windows') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                hits: [
                  {
                    agent: 'codex',
                    sessionId: 'win-hit-1',
                    title: 'Windows 研发分身 修复推流',
                    updatedAt: '2026-12-26T10:25:00.000Z',
                    structuredSession: { sessionId: 'win-chat-1' }
                  }
                ]
              }
            }),
            stderr: ''
          }
        }
        if (targetEnv === 'Linux-GPU') {
          return {
            stdout: JSON.stringify({ ok: true, result: { hits: [] } }),
            stderr: ''
          }
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              hits: [
                {
                  agent: 'antigravity',
                  sessionId: 'local-hit-1',
                  title: '全能总管 本地排查',
                  updatedAt: '2026-12-26T10:10:00.000Z',
                  structuredSession: { sessionId: 'local-chat-1' }
                }
              ]
            }
          }),
          stderr: ''
        }
      }

      if (args[0] === 'automations' && args[1] === 'list') {
        if (targetEnv === 'Windows') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                automations: [{ id: 'w-a1', name: 'Windows 直播巡检', enabled: true, rrule: '0 * * * *', bot: { botId: 'b-win' } }],
                items: []
              }
            }),
            stderr: ''
          }
        }
        if (targetEnv === 'Linux-GPU') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                automations: [{ id: 'l-a1', name: 'Linux 渲染队列', enabled: true, rrule: '0 2 * * *', bot: { botId: 'b-linux' } }],
                items: []
              }
            }),
            stderr: ''
          }
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              automations: [{ id: 'm-a1', name: 'Mac 主巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b-mac' } }],
              items: []
            }
          }),
          stderr: ''
        }
      }

      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [], nextCursor: null } }), stderr: '' }
      }

      if (args[0] === 'bot' && args[1] === 'list') {
        if (targetEnv === 'Windows') {
          return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-win', name: 'Windows 研发分身', agent: 'codex' }] } }), stderr: '' }
        }
        if (targetEnv === 'Linux-GPU') {
          return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-linux', name: 'Linux 渲染节点', agent: 'codex' }] } }), stderr: '' }
        }
        return { stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'b-mac', name: '全能总管', agent: 'antigravity' }] } }), stderr: '' }
      }

      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: true, gpuHubUrl: 'off' })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false,
    remoteTimeoutMs: 120
  })

  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const search = mock.panelHandlers.get('radar.searchSessions')!

    const snap = (await refresh({}, { signal: new AbortController().signal })) as any
    assert.equal(snap.remoteStatus, 'merged')
    assert.equal(snap.automations.length, 3)
    assert.equal(snap.botStatuses.length, 3)
    assert.equal(snap.gpuStatus, null)

    // 4 nodes tracked: local + 2 online remotes + 1 offline remote
    assert.equal(snap.nodes.length, 4)
    assert.equal(snap.nodes.find((n: any) => n.name === 'Windows')?.online, true)
    assert.equal(snap.nodes.find((n: any) => n.name === 'Linux-GPU')?.online, true)
    assert.equal(snap.nodes.find((n: any) => n.name === 'MacBook-Pro')?.online, false)

    // Cross-machine search merges local + online remotes sorted newest first
    const searchRes = (await search({ query: '排查', limit: 10 }, { signal: new AbortController().signal })) as any
    assert.equal(searchRes.ok, true)
    assert.equal(searchRes.hits.length, 2)
    assert.equal(searchRes.hits[0].environment, 'Windows')
    assert.equal(searchRes.hits[0].botId, 'b-win')
    assert.equal(searchRes.hits[1].environment, null)
  } finally {
    teardown()
  }
})

test('v0.8.0 normalizes cross-machine worktrees, bot model labels, and home-chat fallback open', async () => {
  const nowMs = Date.UTC(2026, 11, 26, 14, 0, 0)
  const openedArgs: string[][] = []
  const activatedArgs: string[][] = []
  const runner: CliRunner = {
    async exec(args) {
      const envIdx = args.indexOf('--environment')
      const targetEnv = envIdx >= 0 ? args[envIdx + 1] : null

      if (args[0] === 'environment' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { environments: [{ id: 'w1', name: 'Windows' }] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { automations: [], items: [] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [], nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        if (targetEnv === 'Windows') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                bots: [
                  {
                    id: 'b-win-media',
                    name: 'Windows 媒体算力官',
                    agent: 'antigravity',
                    specialty: '负责 4K 补帧与 NVENC 压制（Gemini 4 Neon High）。',
                    chats: { count: 4, home: true }
                  }
                ]
              }
            }),
            stderr: ''
          }
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              bots: [
                {
                  id: 'b-dev',
                  name: '研发工程师',
                  agent: 'codex',
                  specialty: '核心插件开发与 PR 审查（GPT-6.3 Astra）。',
                  chats: { count: 12, home: true }
                }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'worktree' && args[1] === 'list') {
        if (targetEnv === 'Windows') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                worktrees: [
                  {
                    id: '1729c70d-8606-4c4d-91b6-bac299fb35f0::E:/Code/shizhi',
                    displayName: 'main',
                    path: 'E:/Code/shizhi',
                    branch: 'refs/heads/main',
                    workspaceStatus: 'in-progress',
                    lastActivityAt: nowMs - 60_000
                  }
                ]
              }
            }),
            stderr: ''
          }
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              worktrees: [
                {
                  id: 'wt-mac-1',
                  displayName: 'orca-command-center',
                  path: '/workspace/orca-command-center',
                  branch: 'feat/command-center-ui',
                  workspaceStatus: 'in-progress',
                  isPinned: true,
                  linkedPR: { number: 29, title: 'v0.8 Command Center' },
                  lastActivityAt: nowMs - 10_000
                }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'agent' && args[1] === 'list') {
        if (targetEnv === 'Windows') {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                agents: [
                  {
                    orcaSessionId: 'sess-win-1',
                    worktreeId: '1729c70d-8606-4c4d-91b6-bac299fb35f0::E:/Code/shizhi',
                    workspace: 'shizhi',
                    agent: 'codex',
                    state: 'working',
                    title: 'NVENC 压制队列',
                    lastAssistantMessage: '正在执行 60fps 补帧',
                    updatedAt: nowMs - 30_000
                  }
                ]
              }
            }),
            stderr: ''
          }
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              agents: [
                {
                  orcaSessionId: 'sess-mac-1',
                  worktreeId: 'wt-mac-1',
                  workspace: 'orca-command-center',
                  agent: 'codex',
                  state: 'needs_input',
                  title: '合并 v0.8 确认',
                  lastAssistantMessage: '请确认是否合并至 main 分支',
                  updatedAt: nowMs - 5_000
                }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'terminal' && args[1] === 'list') {
        if (!targetEnv) {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                terminals: [
                  {
                    handle: 'term-1',
                    worktreeId: 'wt-mac-1',
                    worktreeDisplayName: 'orca-command-center',
                    title: 'Vitest 监听终端',
                    command: 'npm test -- --watch',
                    running: true
                  }
                ]
              }
            }),
            stderr: ''
          }
        }
        return { stdout: JSON.stringify({ ok: true, result: { terminals: [] } }), stderr: '' }
      }
      if (args[0] === 'worktree' && args[1] === 'activate') {
        activatedArgs.push(args)
        return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open') {
        openedArgs.push(args)
        return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              chats: [
                { id: 'chat-home-dev', title: 'Home', home: true, closed: false }
              ]
            }
          }),
          stderr: ''
        }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: true, gpuHubUrl: 'off' })
  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false,
    remoteTimeoutMs: 200
  })

  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const openChat = mock.panelHandlers.get('radar.openChat')!
    const snap = (await refresh({}, { signal: new AbortController().signal })) as any

    assert.equal(snap.worktrees.length, 2)
    // Attention worktree sorts first
    assert.equal(snap.worktrees[0].displayName, 'orca-command-center')
    assert.equal(snap.worktrees[0].attentionCount, 1)
    assert.equal(snap.worktrees[0].activeTerminalCount, 1)
    assert.equal(snap.worktrees[0].linkedPrLabel, 'PR #29')
    assert.equal(snap.worktrees[1].displayName, 'shizhi')
    assert.equal(snap.worktrees[1].branch, 'main')
    assert.equal(snap.worktrees[1].activeAgentCount, 1)
    assert.equal(snap.worktrees[1].environment, 'Windows')

    // focusTask prefixes id: for <repo-id>::<path> worktree selectors
    const focusTask = mock.panelHandlers.get('radar.focusTask')!
    const focusRes = (await focusTask(
      { worktreeId: '1729c70d-8606-4c4d-91b6-bac299fb35f0::E:/Code/shizhi', environment: 'Windows' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(focusRes.ok, true)
    assert.equal(activatedArgs.length, 1)
    assert.equal(activatedArgs[0][3], 'id:1729c70d-8606-4c4d-91b6-bac299fb35f0::E:/Code/shizhi')

    // Bot model label extracted from specialty
    const devBot = snap.botStatuses.find((b: any) => b.id === 'b-dev')
    const winBot = snap.botStatuses.find((b: any) => b.id === 'b-win-media')
    assert.equal(devBot?.modelLabel, 'GPT-6.3 Astra')
    assert.equal(winBot?.modelLabel, 'Gemini 4 Neon High')

    // openChat without chatSessionId resolves home chat automatically and prefers botName
    const openRes = (await openChat({ botId: 'b-dev' }, { signal: new AbortController().signal })) as any
    assert.equal(openRes.ok, true)
    assert.equal(openedArgs.length, 1)
    assert.equal(openedArgs[0][3], 'chat-home-dev')
    assert.equal(openedArgs[0][5], '研发工程师')
  } finally {
    teardown()
  }
})

test('v0.8.0 uses native Orca host workspace.open and terminal.focus to switch Orca UI to clicked Bot/Worktree/Terminal', async () => {
  const nowMs = Date.UTC(2026, 11, 26, 15, 0, 0)
  const hostCalls: Array<{ method: string; params: unknown }> = []

  const runner: CliRunner = {
    async exec(args) {
      if (args[0] === 'automations' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { automations: [], items: [] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [], nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              bots: [{ id: 'bot-1', name: '深度制作与攻坚', agent: 'antigravity', chats: { count: 2, home: true } }]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open') {
        return { stdout: JSON.stringify({ ok: true, result: { focused: true } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats') {
        return {
          stdout: JSON.stringify({ ok: true, result: { chats: [{ id: 'chat-1', title: 'Home', home: true }] } }),
          stderr: ''
        }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: false, gpuHubUrl: 'off' })
  // Enhance mock host with native workspace.list / workspace.open / terminal.focus
  const origHas = mock.api.host.has
  const origCall = mock.api.host.call
  ;(mock.api as any).host = {
    has: (method: string) =>
      method === 'workspace.list' || method === 'workspace.open' || method === 'terminal.focus' || origHas(method),
    call: async (method: string, params?: unknown) => {
      hostCalls.push({ method, params })
      if (method === 'workspace.list') {
        return {
          workspaces: [
            {
              id: 'folder:a2831cf2-6769-41b6-9de5-ffa93b1b0af7',
              kind: 'folder',
              name: '深度制作与攻坚',
              path: '/home/demo/.orca/bots/deep-maker',
              branch: null,
              hostId: 'local'
            }
          ],
          truncated: false
        }
      }
      if (method === 'workspace.open') {
        return { opened: true }
      }
      if (method === 'terminal.focus') {
        return { focused: true }
      }
      return origCall(method as any, params as any)
    }
  }

  const teardown = createRadarWorker(mock.api, {
    cliRunner: runner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false
  })

  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const openChat = mock.panelHandlers.get('radar.openChat')!
    const focusTask = mock.panelHandlers.get('radar.focusTask')!

    await refresh({}, { signal: new AbortController().signal })

    // 1. Clicking a Bot switches Orca desktop window via native workspace.open
    const chatRes = (await openChat(
      { botId: 'bot-1', botName: '深度制作与攻坚' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(chatRes.ok, true)
    assert.ok(
      hostCalls.some(
        (c) =>
          c.method === 'workspace.open' &&
          (c.params as any)?.workspaceId === 'folder:a2831cf2-6769-41b6-9de5-ffa93b1b0af7'
      )
    )

    // 2. Clicking a folder worktree opens natively (without CLI folder error!)
    const wsRes = (await focusTask(
      { worktreeId: 'folder:a2831cf2-6769-41b6-9de5-ffa93b1b0af7' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(wsRes.ok, true)

    // 3. Clicking a terminal focuses via native terminal.focus
    const termRes = (await focusTask(
      { terminalHandle: 'term-xyz' },
      { signal: new AbortController().signal }
    )) as any
    assert.equal(termRes.ok, true)
    assert.ok(
      hostCalls.some((c) => c.method === 'terminal.focus' && (c.params as any)?.terminalId === 'term-xyz')
    )
  } finally {
    teardown()
  }
})

test('v0.8.0 clears Bot attention state once a newer run of the failed automation succeeds, and distinguishes needs_you vs auto_failed', () => {
  const nowMs = shanghaiMs('2026-12-26T23:40:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({}),
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [
        { id: 'b-recovered', name: '社媒互动官', agent: 'antigravity', paused: false },
        { id: 'b-still-failing', name: '异常巡检官', agent: 'antigravity', paused: false },
        { id: 'b-needs-you', name: '研发工程师', agent: 'codex', paused: false }
      ],
      agents: [
        { orcaSessionId: 's-ok', workspace: '社媒互动官', agent: 'antigravity', state: 'done', updatedAt: nowMs - 60_000 },
        { orcaSessionId: 's-wait', workspace: '研发工程师', agent: 'codex', state: 'blocked', title: '确认合并 PR', updatedAt: nowMs - 30_000 }
      ],
      automations: [
        { id: 'a-rec', name: '全账号安全活人巡检', enabled: true, bot: { botId: 'b-recovered' } },
        { id: 'a-fail', name: '网盘同步', enabled: true, bot: { botId: 'b-still-failing' } }
      ],
      summaryItems: [],
      runs: [
        // Newer run SUCCEEDED after an earlier failure today -> recovered!
        { id: 'r-new-ok', automationId: 'a-rec', status: 'completed', startedAt: shanghaiMs('2026-12-26T23:34:00') },
        { id: 'r-old-fail', automationId: 'a-rec', status: 'failed', error: '临时超时', startedAt: shanghaiMs('2026-12-26T18:17:00') },
        // Latest real run is still failed (even if followed by a skipped precheck)
        { id: 'r-skip', automationId: 'a-fail', status: 'skipped_precheck', startedAt: shanghaiMs('2026-12-26T23:30:00') },
        { id: 'r-fail', automationId: 'a-fail', status: 'failed', error: '退出码 1', startedAt: shanghaiMs('2026-12-26T23:00:00') }
      ]
    },
    remote: null,
    remoteStatus: 'disabled',
    remoteHostName: null
  })

  const recovered = snap.botStatuses.find((b) => b.id === 'b-recovered')
  const stillFailing = snap.botStatuses.find((b) => b.id === 'b-still-failing')
  const needsYou = snap.botStatuses.find((b) => b.id === 'b-needs-you')

  assert.equal(recovered?.status, 'idle')
  assert.equal(recovered?.attentionReason, null)

  assert.equal(stillFailing?.status, 'attention')
  assert.equal(stillFailing?.attentionReason, 'auto_failed')

  assert.equal(needsYou?.status, 'attention')
  assert.equal(needsYou?.attentionReason, 'needs_you')
})

test('v0.8.1 captures Bot folder worktreeId, retries stale chatSessionId with Home chat, and opens remote paired Bot', async () => {
  const nowMs = shanghaiMs('2026-12-26T23:55:00')
  const hostCalls: Array<{ method: string; params: unknown }> = []
  const cliCalls: string[][] = []
  const cliRunner: CliRunner = {
    async exec(args) {
      cliCalls.push(args)
      if (args[0] === 'automations' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { automations: [] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [] } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: { bots: [{ id: 'b-sun', name: '设计策展助手', agent: 'antigravity', paused: false }] }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'agent' && args[1] === 'list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              agents: [
                {
                  orcaSessionId: 'stale-sess-id',
                  workspace: '设计策展助手',
                  worktreeId: 'folder:c55a65fe-c543-4a87-89c8-21d4610006e3',
                  agent: 'antigravity',
                  state: 'done',
                  updatedAt: nowMs
                }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open') {
        if (args[3] === 'stale-sess-id') {
          return { stdout: JSON.stringify({ ok: false, error: { code: 'not_found', message: 'chat not found' } }), stderr: '' }
        }
        return { stdout: JSON.stringify({ ok: true, result: { focused: true } }), stderr: '' }
      }
      if (args[0] === 'bot' && args[1] === 'chats') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: { chats: [{ id: 'home-chat-99', title: 'Home', home: true, closed: false }] }
          }),
          stderr: ''
        }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const mock = createMockOrcaWorker({ includeWindowsRemote: false, gpuHubUrl: 'off' })
  const origHas = mock.api.host.has
  const origCall = mock.api.host.call
  ;(mock.api as any).host = {
    has: (method: string) => method === 'workspace.list' || method === 'workspace.open' || origHas(method),
    call: async (method: string, params?: unknown) => {
      hostCalls.push({ method, params })
      if (method === 'workspace.list') {
        return {
          workspaces: [
            {
              id: 'runtime:5d252fa4::folder:c55a65fe-c543-4a87-89c8-21d4610006e3',
              kind: 'folder',
              name: 'bot-2',
              path: '/home/demo/.orca/bots/bot-2',
              branch: null,
              hostId: 'runtime:5d252fa4'
            }
          ],
          truncated: false
        }
      }
      if (method === 'workspace.open') return { opened: true }
      return origCall(method as any, params as any)
    }
  }

  const teardown = createRadarWorker(mock.api, {
    cliRunner,
    now: () => nowMs,
    timeZone: TZ,
    isCheckMode: false
  })
  try {
    const refresh = mock.panelHandlers.get('radar.refresh')!
    const fresh = (await refresh({}, { signal: new AbortController().signal })) as any
    assert.equal(fresh.botStatuses[0].worktreeId, 'folder:c55a65fe-c543-4a87-89c8-21d4610006e3')

    const openChat = mock.panelHandlers.get('radar.openChat')!
    const res = (await openChat(
      {
        botId: 'b-sun',
        botName: '设计策展助手',
        chatSessionId: 'stale-sess-id',
        worktreeId: 'folder:c55a65fe-c543-4a87-89c8-21d4610006e3',
        environment: 'Mac Mini'
      },
      { signal: new AbortController().signal }
    )) as any

    assert.equal(res.ok, true)
    assert.ok(
      hostCalls.some(
        (c) =>
          c.method === 'workspace.open' &&
          (c.params as any)?.workspaceId === 'runtime:5d252fa4::folder:c55a65fe-c543-4a87-89c8-21d4610006e3'
      )
    )
    assert.ok(
      cliCalls.some((a) => a[0] === 'bot' && a[1] === 'chats' && a[2] === 'open' && a[3] === 'home-chat-99')
    )
  } finally {
    teardown()
  }
})

test('v0.8.2 normalizes Orca Bot items (#307, #294, #318) sorted by open priority then closed recency', () => {
  const nowMs = shanghaiMs('2026-12-27T00:45:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    settings: parseSettings({}),
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [
        { id: 'bot-chief', name: '全能总管', agent: 'antigravity', paused: false },
        { id: 'bot-pocket', name: '运维主理人', agent: 'antigravity', paused: false }
      ],
      botItems: [
        {
          uid: 'u-done',
          number: 307,
          owner_bot_id: 'bot-chief',
          chat_id: 'chat-307',
          title: '示例小工具《极简桌面微缩工坊》',
          done_means: '通过红队复审并提交审核',
          close_note: '已提交审核',
          status: 'done',
          created_at: nowMs - 86400_000,
          updated_at: nowMs - 3600_000,
          last_activity_at: nowMs - 3600_000,
          closed_at: nowMs - 3600_000
        },
        {
          uid: 'u-cancel',
          number: 294,
          owner_bot_id: 'bot-chief',
          chat_id: 'chat-294',
          title: 'StepVault 插件装机试用与 Chrome 商店上架拍板',
          status: 'canceled',
          created_at: nowMs - 172800_000,
          updated_at: nowMs - 86400_000,
          last_activity_at: nowMs - 86400_000,
          closed_at: nowMs - 86400_000
        },
        {
          uid: 'u-work',
          number: 318,
          owner_bot_id: 'bot-pocket',
          chat_id: 'chat-318',
          title: '核实 24h 直播间挂载「个人售卖」路径',
          status: 'working',
          created_at: nowMs - 3600_000,
          updated_at: nowMs - 600_000,
          last_activity_at: nowMs - 600_000,
          closed_at: null
        },
        {
          uid: 'u-need',
          number: 319,
          owner_bot_id: 'bot-chief',
          chat_id: 'chat-319',
          title: '确认本周新品发布排期',
          status: 'needs_you',
          created_at: nowMs - 1800_000,
          updated_at: nowMs - 900_000,
          last_activity_at: nowMs - 900_000,
          closed_at: null
        }
      ],
      automations: [],
      summaryItems: [],
      runs: []
    },
    remote: null,
    remoteStatus: 'disabled',
    remoteHostName: null
  })

  assert.equal(snap.botItems.length, 4)
  assert.deepEqual(
    snap.botItems.map((i) => [i.number, i.status, i.botName]),
    [
      [319, 'needs_you', '全能总管'],
      [318, 'working', '运维主理人'],
      [307, 'done', '全能总管'],
      [294, 'canceled', '全能总管']
    ]
  )
  assert.equal(snap.botItems[2].closeNote, '已提交审核')
  assert.equal(compactSnapshotForWire(snap).botItems.length, 4)
})

test('v0.8.3 worker fetches remote paired host Bot items via CLI and keeps wire payload strictly under 256 KiB', async () => {
  const nowMs = Date.parse('2026-12-27T14:20:00+08:00')
  const { api, panelHandlers } = createMockOrcaWorker()

  const cliRunner: CliRunner = {
    async exec(args) {
      const joined = args.join(' ')
      if (joined.includes('environment list')) {
        return {
          stdout: JSON.stringify({ ok: true, result: { environments: [{ name: 'Mac Mini' }] } }),
          stderr: ''
        }
      }
      if (joined.includes('bot item list') && joined.includes('--environment Mac Mini')) {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              botId: 'mac-bot-1',
              botName: '运维主理人',
              items: [
                {
                  uid: 'remote-item-332',
                  number: 332,
                  owner: { botId: 'mac-bot-1', name: '运维主理人' },
                  title: 'Wave 2 全自动货盘 5 款生产与上架',
                  doneMeans: '完成生产与红队 PASS',
                  status: 'in_progress',
                  chat: { id: 'chat-home-mac' },
                  createdAt: nowMs - 300_000,
                  updatedAt: nowMs - 60_000,
                  lastActivityAt: nowMs - 60_000,
                  closedAt: null
                }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (joined.includes('bot list') && joined.includes('--environment Mac Mini')) {
        return {
          stdout: JSON.stringify({ ok: true, result: { bots: [{ id: 'mac-bot-1', name: '运维主理人', paused: false }] } }),
          stderr: ''
        }
      }
      if (joined.includes('automations list')) {
        return { stdout: JSON.stringify({ ok: true, result: { automations: [], items: [] } }), stderr: '' }
      }
      if (joined.includes('automations runs')) {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const dispose = createRadarWorker(api, {
    cliRunner,
    botItemsReader: async () => [],
    gpuProber: async () => null,
    now: () => nowMs,
    isCheckMode: false
  })

  try {
    const refresh = panelHandlers.get('radar.refresh')
    assert.ok(refresh)
    const snap = (await refresh({}, { signal: new AbortController().signal })) as unknown as RadarSnapshot
    assert.equal(snap.botItems.length, 1)
    assert.equal(snap.botItems[0].number, 332)
    assert.equal(snap.botItems[0].status, 'working')
    assert.equal(snap.botItems[0].hostLabel, 'Mac Mini')
    assert.equal(snap.botItems[0].environment, 'Mac Mini')
    assert.equal(snap.botItems[0].botName, '运维主理人')

    // Stress-test compactSnapshotForWire byte budget with massive runs + botItems
    const bloated: RadarSnapshot = {
      ...snap,
      runs: Array.from({ length: 120 }, (_, i) => ({
        id: `run-${i}`,
        automationId: `auto-${i}`,
        automationName: `自动化任务 ${i}`,
        runNumber: i + 1,
        botId: 'mac-bot-1',
        botName: '全能总管',
        hostLabel: 'Mac Mini',
        environment: 'Mac Mini',
        status: 'completed',
        category: 'completed',
        trigger: 'scheduled',
        timestampMs: nowMs - i * 60_000,
        startedAtMs: nowMs - i * 60_000,
        completedAtMs: nowMs - i * 60_000 + 30_000,
        durationMs: 30_000,
        summaryText: '摘要内容 '.repeat(20),
        outputMarkdown: '超长运行报告正文段落 '.repeat(260),
        outputTruncated: false,
        error: null,
        precheck: null,
        chatSessionId: `chat-${i}`,
        workspaceId: null,
        archived: false
      })),
      botItems: Array.from({ length: 90 }, (_, i) => ({
        uid: `item-${i}`,
        number: 400 - i,
        botId: 'mac-bot-1',
        botName: '全能总管',
        hostLabel: 'Mac Mini',
        environment: 'Mac Mini',
        chatId: `chat-${i}`,
        title: `事项标题 ${i}：较长任务说明文本`,
        doneMeans: '完成验收标准详细说明 '.repeat(25),
        closeNote: '关闭备注说明 '.repeat(25),
        status: i < 10 ? 'waiting' : 'done',
        createdAtMs: nowMs - i * 3600_000,
        updatedAtMs: nowMs - i * 3600_000,
        lastActivityAtMs: nowMs - i * 3600_000,
        closedAtMs: i < 10 ? null : nowMs - i * 3600_000
      }))
    }
    const wire = compactSnapshotForWire(bloated)
    const wireBytes = new TextEncoder().encode(JSON.stringify(wire)).length
    assert.ok(wireBytes <= 220 * 1024, `wire payload ${wireBytes} exceeded 220 KiB budget`)
    assert.ok(wire.botItems.length >= 20)
  } finally {
    dispose()
  }
})

test('v0.8.4 ignores NO_REPLY dispatch_failed false alarms and normal skipped_precheck runs while keeping real failures', () => {
  const nowMs = Date.parse('2026-12-28T18:50:00+08:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: 'Asia/Shanghai',
    localHostName: 'Mac mini',
    settings: {
      pollIntervalSeconds: 30,
      notificationsEnabled: true,
      includeWindowsRemote: false,
      maxRunsFetch: 100,
      gpuHubUrl: ''
    },
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [{ id: 'b1', name: '运维主理人', paused: false }],
      automations: [
        {
          id: 'auto-silent',
          name: '每日服务可用性巡检',
          enabled: true,
          rrule: '0 16 * * *',
          lastRunStatus: 'dispatch_failed',
          lastRunAt: nowMs - 600_000,
          bot: { botId: 'b1' }
        },
        {
          id: 'auto-real-fail',
          name: '真实失败任务',
          enabled: true,
          rrule: '0 17 * * *',
          bot: { botId: 'b1' }
        }
      ],
      summaryItems: [],
      runs: [
        {
          id: 'r-silent',
          automationId: 'auto-silent',
          status: 'dispatch_failed',
          error: "The bot's turn ended with no message to deliver.",
          startedAt: nowMs - 600_000,
          completedAt: nowMs - 540_000
        },
        {
          id: 'r-real-fail',
          automationId: 'auto-real-fail',
          status: 'dispatch_failed',
          error: 'HTTP 502 Bad Gateway',
          startedAt: nowMs - 300_000
        }
      ]
    },
    remote: null,
    remoteStatus: 'disabled',
    remoteHostName: null
  })

  const silentRun = snap.runs.find((r) => r.id === 'r-silent')
  const realFailRun = snap.runs.find((r) => r.id === 'r-real-fail')
  assert.equal(silentRun?.category, 'completed')
  assert.equal(silentRun?.error, null)
  assert.match(silentRun?.summaryText ?? '', /静音完成/)
  assert.equal(realFailRun?.category, 'failed')
  assert.equal(realFailRun?.error, 'HTTP 502 Bad Gateway')

  const silentAuto = snap.automations.find((a) => a.id === 'auto-silent')
  assert.equal(silentAuto?.lastRunCategory, 'completed')
  assert.equal(snap.metricsToday.failedCount, 1)
  assert.equal(snap.metricsToday.completedCount, 1)
})

test('v0.8.5 worker enriches botStatuses with real Orca avatars and exposes radar.getAvatars RPC', async () => {
  const nowMs = Date.parse('2026-12-29T16:15:00+08:00')
  const { api, panelHandlers } = createMockOrcaWorker({ includeWindowsRemote: false })
  const cliRunner: CliRunner = {
    async exec(args) {
      const joined = args.join(' ')
      if (joined.includes('bot list')) {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              bots: [
                { id: 'b-chief', name: '全能总管', paused: false },
                { id: 'b-pocket', name: '运维主理人', paused: false }
              ]
            }
          }),
          stderr: ''
        }
      }
      if (joined.includes('automations list')) {
        return { stdout: JSON.stringify({ ok: true, result: { automations: [], items: [] } }), stderr: '' }
      }
      if (joined.includes('automations runs')) {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [] } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const dispose = createRadarWorker(api, {
    cliRunner,
    botItemsReader: async () => [],
    botAvatarsReader: async () => [
      { id: 'b-chief', name: '全能总管', avatar: 'mascot:D1', avatarColor: '#b3dbf4' },
      { id: 'b-pocket', name: '运维主理人', avatar: 'mascot:M1', avatarColor: '#f4c4cf' }
    ],
    gpuProber: async () => null,
    now: () => nowMs,
    isCheckMode: false
  })

  try {
    const refresh = panelHandlers.get('radar.refresh')
    const getAvatars = panelHandlers.get('radar.getAvatars')
    assert.ok(refresh)
    assert.ok(getAvatars)
    const snap = (await refresh({}, { signal: new AbortController().signal })) as unknown as RadarSnapshot
    const chief = snap.botStatuses.find((b) => b.id === 'b-chief')
    const pocket = snap.botStatuses.find((b) => b.id === 'b-pocket')
    assert.equal(chief?.avatar, 'mascot:D1')
    assert.equal(chief?.avatarColor, '#b3dbf4')
    assert.equal(pocket?.avatar, 'mascot:M1')
    assert.equal(pocket?.avatarColor, '#f4c4cf')

    const assets = (await getAvatars({}, { signal: new AbortController().signal })) as {
      mascots: Record<string, string>
      uploads: Record<string, string>
    }
    assert.equal(typeof assets.mascots, 'object')
    assert.equal(typeof assets.uploads, 'object')
  } finally {
    dispose()
  }
})

test('v0.8.6 derives Bot->Bot handoffs, Bot->Worker dispatch links, and non-Bot independent background jobs', () => {
  const nowMs = Date.parse('2026-12-29T16:30:00+08:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    localHostName: 'Mac mini',
    settings: parseSettings({ pollIntervalSeconds: 30, notificationsEnabled: true }),
    remoteStatus: 'disabled',
    remoteHostName: null,
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [
        { id: 'bot-chief', name: '全能总管', agent: 'antigravity', paused: false },
        { id: 'bot-pocket', name: '运维主理人', agent: 'antigravity', paused: false },
        { id: 'bot-factory', name: '素材制片工厂', agent: 'antigravity', paused: false }
      ],
      agents: [
        {
          orcaSessionId: 'sess-handoff-1',
          workspace: '素材制片工厂',
          title: '运维主理人: Wave 4 视觉资产预制',
          agent: 'antigravity',
          state: 'working',
          lastAssistantMessage: '正在执行 BiRefNet 透明抠图',
          updatedAt: nowMs - 40_000
        },
        {
          orcaSessionId: 'sess-independent-1',
          workspace: 'orca-command-center',
          worktreeId: 'wt-radar',
          title: 'feat/workflow-graph-ui',
          agent: 'codex',
          state: 'working',
          lastAssistantMessage: '直接工作区编码中（非 Bot）',
          updatedAt: nowMs - 15_000
        }
      ],
      workers: [
        {
          dispatchId: 'ctx_bot_worker_1',
          taskId: 'task-1',
          runId: 'run-1',
          state: 'running',
          liveness: 'alive',
          terminal: 'term_w1',
          terminalState: 'active',
          workspace: 'xhs-room-diy',
          host: 'local',
          title: '渲染治愈小房间资产',
          updatedAt: nowMs - 20_000
        },
        {
          dispatchId: 'ctx_standalone_worker_2',
          taskId: 'task-2',
          runId: 'run-2',
          state: 'completed',
          liveness: 'exited',
          terminal: 'term_w2',
          terminalState: 'retained',
          workspace: 'scripts-lab',
          host: 'local',
          title: '独立回刷统计脚本',
          updatedAt: nowMs - 120_000
        }
      ],
      workflowLinks: [
        {
          dispatchId: 'ctx_bot_worker_1',
          botId: 'bot-chief',
          botName: '全能总管',
          itemNumber: 307,
          itemTitle: '示例小工具原型',
          createdAtMs: nowMs - 600_000
        }
      ],
      terminals: [
        {
          handle: 'term_manual_1',
          title: 'npm run dev',
          worktreeDisplayName: 'orca-command-center',
          running: true,
          command: 'npm run dev'
        }
      ],
      automations: [],
      summaryItems: [],
      runs: []
    },
    remote: null
  })

  // 1. Bot -> Bot handoff edge detected
  const handoff = snap.workflowEdges.find((e) => e.kind === 'handoff')
  assert.ok(handoff, 'expected Bot -> Bot handoff edge')
  assert.equal(handoff.fromLabel, '运维主理人')
  assert.equal(handoff.toLabel, '素材制片工厂')
  assert.equal(handoff.status, 'active')
  assert.match(handoff.title, /Wave 4/)

  // 2. Bot -> Worker edge joined via workflowLinks (bot-work.sqlite + item_links)
  const botWorkerEdge = snap.workflowEdges.find(
    (e) => e.kind === 'worker' && e.dispatchId === 'ctx_bot_worker_1'
  )
  assert.ok(botWorkerEdge, 'expected Bot -> Worker edge')
  assert.equal(botWorkerEdge.fromId, 'bot-chief')
  assert.equal(botWorkerEdge.fromLabel, '全能总管')
  assert.equal(botWorkerEdge.itemNumber, 307)
  assert.equal(botWorkerEdge.status, 'active')

  // 3. Non-Bot independent background jobs captured explicitly with isBotSpawned=false
  const indAgentJob = snap.backgroundJobs.find((j) => j.origin === 'independent_agent')
  assert.ok(indAgentJob, 'expected independent_agent background job')
  assert.equal(indAgentJob.isBotSpawned, false)
  assert.equal(indAgentJob.status, 'running')

  const indWorkerJob = snap.backgroundJobs.find(
    (j) => j.origin === 'supervised_worker' && j.dispatchId === 'ctx_standalone_worker_2'
  )
  assert.ok(indWorkerJob, 'expected non-Bot supervised worker job')
  assert.equal(indWorkerJob.isBotSpawned, false)
  assert.equal(indWorkerJob.status, 'retained')

  const termJob = snap.backgroundJobs.find((j) => j.origin === 'terminal')
  assert.ok(termJob, 'expected terminal background job')
  assert.equal(termJob.isBotSpawned, false)

  const botWorkerJob = snap.backgroundJobs.find(
    (j) => j.origin === 'supervised_worker' && j.dispatchId === 'ctx_bot_worker_1'
  )
  assert.ok(botWorkerJob, 'expected Bot-spawned supervised worker job')
  assert.equal(botWorkerJob.isBotSpawned, true)
  assert.equal(botWorkerJob.ownerBotName, '全能总管')

  // 4. Independent edge also appears in workflow graph
  const indEdge = snap.workflowEdges.find((e) => e.kind === 'independent')
  assert.ok(indEdge, 'expected independent workflow edge')
  assert.equal(indEdge.fromType, 'independent')
})

test('v0.9.0 detects stalled tasks, computes API vs subscription cost metrics, reads worker logs, releases retained terminals, and toggles Game Mode', async () => {
  const nowMs = Date.parse('2026-12-29T17:10:00+08:00')
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: TZ,
    localHostName: 'Mac mini',
    settings: parseSettings({ pollIntervalSeconds: 30, notificationsEnabled: true }),
    remoteStatus: 'merged',
    remoteHostName: 'Windows',
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [
        { id: 'b-gem', name: '全能总管', agent: 'antigravity', specialty: 'Gemini 4 Neon (High)', paused: false },
        { id: 'b-gpt', name: '研发工程师', agent: 'codex', specialty: 'GPT-6.3 Astra', paused: false }
      ],
      automations: [
        { id: 'au-stall', name: '僵尸定时巡检', enabled: true, rrule: '0 9 * * *', bot: { botId: 'b-gem' } },
        { id: 'au-gpt', name: '深度代码审查', enabled: true, rrule: '0 12 * * *', bot: { botId: 'b-gpt' } }
      ],
      summaryItems: [],
      runs: [
        {
          id: 'run-stall-1',
          automationId: 'au-stall',
          status: 'running',
          startedAt: nowMs - 5 * 3600_000 // running 5 hours -> critical stalled
        },
        {
          id: 'run-gpt-1',
          automationId: 'au-gpt',
          status: 'completed',
          startedAt: nowMs - 3 * 3600_000,
          completedAt: nowMs - 3 * 3600_000 + 120_000
        },
        {
          id: 'run-skip-1',
          automationId: 'au-stall',
          status: 'skipped_precheck',
          startedAt: nowMs - 2 * 3600_000
        }
      ],
      workers: [
        {
          dispatchId: 'ctx_ret_1',
          state: 'completed',
          terminalState: 'retained',
          workspace: 'lab',
          updatedAt: nowMs - 10 * 60_000
        }
      ]
    },
    remote: {
      hostLabel: 'Windows',
      environment: 'Windows',
      bots: [{ id: 'b-win', name: 'Windows 杂活快手', agent: 'antigravity', paused: false }],
      automations: [
        { id: 'au-win-1', name: 'Windows GPU 清理', enabled: true, rrule: '0 3 * * *', bot: { botId: 'b-win' } }
      ],
      summaryItems: [],
      runs: []
    }
  })

  // 1. Stalled task detection (>2h critical)
  assert.ok(snap.stalledTasks.length >= 1, 'expected stalled task flagged')
  assert.equal(snap.stalledTasks[0].severity, 'critical')
  assert.equal(snap.stalledTasks[0].runId, 'run-stall-1')

  // 2. Cost metrics split API metered vs subscription + Precheck saves
  assert.equal(snap.costMetrics.apiMeteredRuns7d, 1)
  assert.equal(snap.costMetrics.subscriptionRuns7d, 1)
  assert.equal(snap.costMetrics.skippedSaves7d, 1)
  assert.equal(snap.costMetrics.retainedWorkerCount, 1)
  const gptStat = snap.costMetrics.topBots.find((b) => b.botId === 'b-gpt')
  assert.equal(gptStat?.billingTier, 'api_metered')
  const gemStat = snap.costMetrics.topBots.find((b) => b.botId === 'b-gem')
  assert.equal(gemStat?.billingTier, 'subscription')

  // 3. Worker RPCs: readJobLog, releaseWorker (allRetained), toggleGameMode (enable + restore)
  const calls: string[][] = []
  let unloadCalls = 0
  const { api, panelHandlers } = createMockOrcaWorker({ includeWindowsRemote: true })
  const cliRunner: CliRunner = {
    async exec(args) {
      calls.push([...args])
      if (args[0] === 'environment' && args[1] === 'list') {
        return { stdout: JSON.stringify({ ok: true, result: { environments: [{ name: 'Windows' }] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'list') {
        if (args.includes('Windows')) {
          return {
            stdout: JSON.stringify({
              ok: true,
              result: {
                automations: [{ id: 'au-win-1', name: 'Windows GPU 清理', enabled: true, rrule: '0 3 * * *' }],
                items: []
              }
            }),
            stderr: ''
          }
        }
        return { stdout: JSON.stringify({ ok: true, result: { automations: [], items: [] } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'runs') {
        return { stdout: JSON.stringify({ ok: true, result: { runs: [], nextCursor: null } }), stderr: '' }
      }
      if (args[0] === 'orchestration' && args[1] === 'worker-list') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: {
              workers: args.includes('Windows')
                ? []
                : [{ dispatchId: 'ctx_ret_1', state: 'completed', terminalState: 'retained', workspace: 'lab' }]
            }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'orchestration' && args[1] === 'worker-read') {
        return {
          stdout: JSON.stringify({
            ok: true,
            result: { source: 'transcript', status: 'running', lines: ['line 1', 'line 2'] }
          }),
          stderr: ''
        }
      }
      if (args[0] === 'orchestration' && args[1] === 'worker-release') {
        return { stdout: JSON.stringify({ ok: true, result: { released: true } }), stderr: '' }
      }
      if (args[0] === 'automations' && args[1] === 'edit') {
        return { stdout: JSON.stringify({ ok: true, result: { ok: true } }), stderr: '' }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const dispose = createRadarWorker(api, {
    cliRunner,
    gpuProber: async () => null,
    gpuUnloader: async () => {
      unloadCalls += 1
      return { ok: true, message: '已卸载 Windows GPU Hub 显存' }
    },
    botItemsReader: async () => [],
    botAvatarsReader: async () => [],
    workflowLinksReader: async () => [],
    now: () => nowMs,
    isCheckMode: false
  })

  try {
    const refresh = panelHandlers.get('radar.refresh')!
    const readLog = panelHandlers.get('radar.readJobLog')!
    const releaseW = panelHandlers.get('radar.releaseWorker')!
    const toggleGm = panelHandlers.get('radar.toggleGameMode')!
    const sig = { signal: new AbortController().signal }

    await refresh({}, sig)

    const logRes = (await readLog({ dispatchId: 'ctx_ret_1', limit: 30 }, sig)) as any
    assert.equal(logRes.ok, true)
    assert.deepEqual(logRes.lines, ['line 1', 'line 2'])

    const relRes = (await releaseW({ allRetained: true }, sig)) as any
    assert.equal(relRes.ok, true)
    assert.equal(relRes.releasedCount, 1)
    assert.ok(calls.some((c) => c[0] === 'orchestration' && c[1] === 'worker-release' && c.includes('ctx_ret_1')))

    const gmOn = (await toggleGm({ enable: true }, sig)) as any
    assert.equal(gmOn.ok, true)
    assert.equal(gmOn.gameMode.active, true)
    assert.equal(unloadCalls, 1)
    assert.equal(gmOn.gameMode.pausedAutomations.length, 1)
    assert.ok(
      calls.some((c) => c[0] === 'automations' && c[1] === 'edit' && c.includes('au-win-1') && c.includes('--disabled'))
    )

    const gmOff = (await toggleGm({ enable: false }, sig)) as any
    assert.equal(gmOff.ok, true)
    assert.equal(gmOff.gameMode.active, false)
    assert.ok(
      calls.some((c) => c[0] === 'automations' && c[1] === 'edit' && c.includes('au-win-1') && c.includes('--enabled'))
    )
  } finally {
    dispose()
  }
})

test('v2.1.1 normalizes archived running runs so disappeared automations never become ghost live or stalled tasks', () => {
  const nowMs = shanghaiMs('2026-12-29T18:00:00')
  const staleRunningRun = {
    id: 'run-ghost-42h',
    automationId: 'au-deleted',
    automationName: '已结束的一次性兜底复核',
    botId: 'b-main',
    botName: '全能总管',
    hostLabel: '本机',
    environment: null,
    status: 'running',
    category: 'running' as const,
    timestampMs: nowMs - 42 * 3600_000,
    startedAtMs: nowMs - 42 * 3600_000,
    completedAtMs: null,
    durationMs: null,
    summaryText: '定时任务正在执行中…',
    outputMarkdown: null,
    error: null,
    chatSessionId: null,
    workspaceId: null,
    precheck: null,
    runNumber: 1,
    archived: true
  }

  // 1. mergeArchivedRuns must normalize disappeared running runs out of 'running'
  const merged = mergeArchivedRuns([], [{ ...staleRunningRun, archived: false }], [], new Set())
  assert.equal(merged.length, 1)
  assert.equal(merged[0].archived, true)
  assert.equal(merged[0].category, 'completed')
  assert.equal(merged[0].status, 'archived')

  // 2. Even if legacy plugin storage already contains a raw archived run with category='running',
  // buildRadarSnapshot must normalize it and never produce ghost liveTasks, stalledTasks, or working bot status.
  const snap = buildRadarSnapshot({
    nowMs,
    timeZone: 'Asia/Shanghai',
    settings: {
      pollIntervalSeconds: 30,
      notificationsEnabled: false,
      includeWindowsRemote: false,
      maxRunsFetch: 60,
      gpuHubUrl: ''
    },
    archivedRuns: [staleRunningRun],
    local: {
      hostLabel: '本机',
      environment: null,
      bots: [{ id: 'b-main', name: '全能总管', agent: 'antigravity', paused: false }],
      automations: [],
      summaryItems: [],
      runs: []
    }
  })

  assert.equal(snap.liveTasks.length, 0)
  assert.equal(snap.stalledTasks.length, 0)
  assert.equal(snap.backgroundJobs.filter((j) => j.status === 'running').length, 0)
  const mainBot = snap.botStatuses.find((b) => b.id === 'b-main')
  assert.equal(mainBot?.status, 'idle')
  const archivedEntry = snap.runs.find((r) => r.id === 'run-ghost-42h')
  assert.equal(archivedEntry?.archived, true)
  assert.equal(archivedEntry?.category, 'completed')

  // 3. truncateSnapshotForStorage must strictly stay below Orca's 256 KiB storage RPC limit
  const storedBytes = new TextEncoder().encode(JSON.stringify(truncateSnapshotForStorage(snap))).length
  assert.ok(storedBytes <= 185 * 1024, `expected stored snapshot <= 185 KiB, got ${storedBytes}`)
})

test('v2.4.1 focusTask falls back to opening workspace when terminalHandle is stale and translates raw terminal_handle_stale', async () => {
  const openedWorkspaces: string[] = []
  const { api, panelHandlers } = createMockOrcaWorker({ includeWindowsRemote: false })
  api.host.has = (method) => method === 'terminal.focus' || method === 'workspace.list' || method === 'workspace.open'
  api.host.call = async (method, input) => {
    if (method === 'terminal.focus') {
      throw new Error('terminal_handle_stale')
    }
    if (method === 'workspace.list') {
      return {
        workspaces: [
          { id: 'ws-wallpaper-1', name: 'design-studio', path: '/workspace/design-studio', kind: 'git', hostId: 'local' }
        ]
      }
    }
    if (method === 'workspace.open') {
      openedWorkspaces.push(String((input as { workspaceId?: string })?.workspaceId || ''))
      return { opened: true }
    }
    return {}
  }

  const cliRunner: CliRunner = {
    async exec(args) {
      if (args[0] === 'terminal' && args[1] === 'switch') {
        return {
          stdout: JSON.stringify({ ok: false, error: { code: 'terminal_handle_stale', message: 'terminal_handle_stale' } }),
          stderr: ''
        }
      }
      return { stdout: JSON.stringify({ ok: true, result: {} }), stderr: '' }
    }
  }

  const dispose = createRadarWorker(api, {
    cliRunner,
    gpuProber: async () => null,
    botItemsReader: async () => [],
    botAvatarsReader: async () => [],
    workflowLinksReader: async () => [],
    isCheckMode: true
  })

  try {
    const focusTask = panelHandlers.get('radar.focusTask')!
    const sig = { signal: new AbortController().signal }

    // Case 1: stale terminalHandle WITH workspace name -> seamlessly falls back to workspace.open
    const res1 = (await focusTask({ terminalHandle: 'term-old-1', worktreeId: 'design-studio' }, sig)) as any
    assert.equal(res1.ok, true)
    assert.deepEqual(openedWorkspaces, ['ws-wallpaper-1'])
    assert.ok(String(res1.message).includes('关联工作区'))

    // Case 2: stale terminalHandle WITHOUT workspace -> friendly Chinese guidance (never raw terminal_handle_stale)
    const res2 = (await focusTask({ terminalHandle: 'term-old-2' }, sig)) as any
    assert.equal(res2.ok, false)
    assert.ok(!String(res2.message).includes('terminal_handle_stale'))
    assert.ok(String(res2.message).includes('日志'))

    // Case 3: non-Bot worktree_agent whose botName holds the workspace name must open workspace (never call bot open)
    const res3 = (await focusTask(
      { kind: 'worktree_agent', botId: null, botName: 'design-studio', worktreeId: 'design-studio' },
      sig
    )) as any
    assert.equal(res3.ok, true)
    assert.equal(openedWorkspaces.length, 2)
  } finally {
    dispose()
  }
})

test('v1.1.0 radar.updateSettings validates, persists all settings, and re-probes GPU Hub', async () => {
  const probedUrls: string[] = []
  const { api, panelHandlers } = createMockOrcaWorker({ includeWindowsRemote: true })
  const cliRunner: CliRunner = {
    async exec() {
      return { stdout: JSON.stringify({ ok: true, result: { automations: [], runs: [], bots: [], items: [], agents: [], terminals: [], worktrees: [], workers: [], environments: [] } }), stderr: '' }
    }
  }
  const dispose = createRadarWorker(api, {
    cliRunner,
    gpuProber: async (_sig, url) => {
      probedUrls.push(String(url ?? ''))
      if (url === 'http://10.20.30.40:18081') {
        return { online: true, gpuName: 'NVIDIA RTX Demo', vramFreeMb: 12288, vramUsedMb: 4096, vramTotalMb: 16384, gpuUtilPct: 12, gamingBusy: false }
      }
      return null
    },
    botItemsReader: async () => [],
    botAvatarsReader: async () => [],
    workflowLinksReader: async () => [],
    isCheckMode: false
  })

  try {
    const updateSettings = panelHandlers.get('radar.updateSettings')!
    const sig = { signal: new AbortController().signal }

    // Invalid URL rejected
    const bad = (await updateSettings({ gpuHubUrl: 'ftp://bad-url' }, sig)) as any
    assert.equal(bad.ok, false)

    // Valid full update persisted + immediate GPU probe
    const okRes = (await updateSettings(
      {
        pollIntervalSeconds: 60,
        notificationsEnabled: false,
        includeWindowsRemote: false,
        maxRunsFetch: 300,
        gpuHubUrl: 'http://10.20.30.40:18081'
      },
      sig
    )) as any
    assert.equal(okRes.ok, true)
    assert.equal(okRes.settings.pollIntervalSeconds, 60)
    assert.equal(okRes.settings.notificationsEnabled, false)
    assert.equal(okRes.settings.includeWindowsRemote, false)
    assert.equal(okRes.settings.maxRunsFetch, 300)
    assert.equal(okRes.settings.gpuHubUrl, 'http://10.20.30.40:18081')
    assert.equal(okRes.gpuStatus?.online, true)
    assert.ok(probedUrls.includes('http://10.20.30.40:18081'))
    assert.ok(String(okRes.message).includes('NVIDIA RTX Demo'))
  } finally {
    dispose()
  }
})
