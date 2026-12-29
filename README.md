# Orca Command Center（Orca 全域控制台）

An all-in-one **multi-host Command Center & fullscreen mission board** plugin for [Orca](https://orca.dev) (`manifestVersion: 2`, `trusted-worker`).

面向 **Orca 多机 / 多 Bot 协同** 的全域控制台插件：把右侧伴侣面板与可弹出的独立大屏看板融为一体，在一个视图中看清所有主机的任务队列、Bot 互相交付工作流、非 Bot 独立后台任务、3D 实况办公室、Bot 事项、自动化排期与算力/额度消耗。

---

## Preview / 界面预览

| 大屏全域看板（Desktop Kanban） | 跨机协同工作流图（Workflow DAG） | 右侧伴侣面板（Sidebar Companion） |
| :---: | :---: | :---: |
| ![Desktop Kanban](docs/preview-desktop.png) | ![Workflow Graph](docs/preview-workflow.png) | ![Sidebar Companion](docs/preview-sidebar.png) |

---

## Key Features / 核心能力

- **Multi-Host Global Kanban（跨机全域任务看板）**
  - Parallel aggregation across local + N paired Orca remote environments with per-node 2s timeout isolation (offline hosts never stall the board).
  - Live 4-cell pulse strip, Quick Dispatch (`派单执行` / `存待办`), `⌘K` cross-host full-text session search, and 4 priority columns (`待拍板 & 异常`, `进行中`, `待办与 24h 排期`, `今日已完成`).
- **Bot-to-Bot & Background Branch Workflow Graph（Bot 协同与支线工作流）**
  - Desktop 3-column interactive SVG Bezier DAG + narrow-screen vertical tree with standalone **「工作流」** top-level tab.
  - Visualizes **Bot → Bot handoffs**, **Bot → supervised Worker branches**, and **non-Bot independent worktree/terminal tasks** in one flow.
- **3D Live Office（3D 实况办公室）**
  - Interactive Three.js 3D office scene driven by live Bot/Worktree states (coding at desks, coffee lounge idle, glowing collaboration arcs, day/night lighting, click-to-jump directly to Orca).
- **Full Background Jobs, Tail Logs & Watchdog（全部后台任务、尾部日志与卡死守护）**
  - Captures non-Bot worktree agents, supervised workers, and active terminals; supports inline tail log viewer (`worker-read` / `terminal read`), one-click release of retained terminals, and stalled/zombie task watchdog.
- **Bot Fleet, Items & Automation Scheduler（Bot 舰队、事项清单与自动化调度）**
  - Real Orca Bot avatars, Bot items (`#number` open/closed list), idle chat cleanup preview & batch close, 24h collision radar, 7-day trend chart, inline Cron/RRULE/Precheck/Prompt editor, and `NO_REPLY` / `skipped_precheck` noise-free health diagnostics.
- **Cost & Optional GPU Telemetry（额度统计、内嵌设置与可选 GPU 礼让）**
  - 7-day metered API vs subscription invocation heatmap, 0-Token Precheck savings counter, built-in **Settings modal** (accessible from both desktop rail and sidebar footer), and optional GPU telemetry / Game Mode yield (auto-discovers paired LAN GPU Hub or uses your configured endpoint).

---

## Installation / 安装方式

### From GitHub / Orca Community Plugins

```bash
orca plugin install LemonZZH/orca-command-center
```

Because `orca-command-center` runs as a `trusted-worker` plugin (needed to read local/paired Orca CLI state and open workspaces/terminals), Orca will display the capability summary and cryptographic fingerprint on first install. Re-run with `--approve <fingerprint>` to complete installation:

```bash
orca plugin install LemonZZH/orca-command-center --approve <fingerprint>
```

### From a Local Clone / 本地源码安装

```bash
git clone https://github.com/LemonZZH/orca-command-center.git
cd orca-command-center
npm test
npm run validate
orca plugin install .
```

---

## Configuration / 设置项说明

Open **Settings → Plugins → Orca Command Center** in Orca:

| Setting | Default | Description |
| --- | --- | --- |
| `pollIntervalSeconds` | `30` | Background polling interval (`15` / `30` / `60` / `120` / `300` s) |
| `notificationsEnabled` | `true` | Desktop alerts only for newly failed runs or tasks needing approval |
| `includeWindowsRemote` | `true` | Automatically aggregate all paired remote Orca environments |
| `gpuHubUrl` | `""` | Optional GPU Hub health endpoint (e.g. `http://192.168.x.x:18081/health`); leave empty for loopback-only probe, or set `off` to disable |
| `maxRunsFetch` | `200` | Max recent automation runs fetched per poll (`100`–`500`) |

### Multi-Machine Local Deploy (Optional)

To deploy from source to multiple SSH hosts, copy the example below to a gitignored `fleet-targets.json` at the repo root and run `npm run deploy:fleet`:

```json
[
  { "name": "local", "type": "local" },
  {
    "name": "remote-win",
    "type": "ssh-windows",
    "host": "my-win-host",
    "remoteDir": "D:\\orca-plugins\\orca-command-center",
    "orcaBin": "C:\\Users\\<User>\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe"
  }
]
```

---

## Development & Verification / 开发与校验

```bash
npm test            # Run all unit & worker integration tests (Node built-in test runner)
npm run validate    # Validate manifest & structure via Orca CLI
npm run check       # Static & render check via Orca CLI
npm run release-entry  # Emit Orca catalog release entry JSON for committed HEAD
```

---

## Credits & License / 致谢与协议

- Bundled 3D assets include CC0 models from Kenney (see [panel/assets3d/KENNEY_CC0_LICENSE.txt](panel/assets3d/KENNEY_CC0_LICENSE.txt)) and Three.js (MIT, see [panel/vendor/THREE.LICENSE](panel/vendor/THREE.LICENSE)).
- Released under the [MIT License](LICENSE).
