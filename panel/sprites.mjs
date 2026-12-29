// @ts-check

/**
 * Pure inline SVG Mini Agent Avatars for Bot Fleet rows in Orca Command Center.
 * - Zero emoji, zero external image URLs
 * - GPU-composited animations (transform & opacity only)
 */

const SHIRT_PALETTES = [
  { shirt: '#3B5BDB', shade: '#2B44B5', hair: '#23263A', screen: '#5C7CFA' }, // Cobalt Dev
  { shirt: '#0F766E', shade: '#115E59', hair: '#1F2430', screen: '#2DD4BF' }, // Teal Ops
  { shirt: '#C2410C', shade: '#9A3412', hair: '#2B211E', screen: '#FB923C' }, // Terracotta Creative
  { shirt: '#6D28D9', shade: '#5B21B6', hair: '#221E33', screen: '#A78BFA' }, // Plum Media
  { shirt: '#1D4ED8', shade: '#1E40AF', hair: '#1E293B', screen: '#60A5FA' }, // Sapphire Compute
  { shirt: '#15803D', shade: '#166534', hair: '#1E2A22', screen: '#4ADE80' }  // Forest Research
]

/**
 * @param {string} name
 */
function hashName(name) {
  let h = 0
  const str = String(name || 'orca')
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

/**
 * @param {string} name
 * @param {string | null | undefined} environment
 */
function resolveAgentAppearance(name, environment) {
  const idx = hashName(name) % SHIRT_PALETTES.length
  const pal = SHIRT_PALETTES[idx]
  const lower = String(name || '').toLowerCase()
  const hasGlasses = /研发|代码|审查|工程|codex|dev|architect/.test(lower)
  const hasHeadset = /媒体|视频|算力|健身|语音|剪辑|攻坚/.test(lower)
  const isRemoteGpu = Boolean(environment && /win|gpu|rtx|cuda/i.test(environment))
  return { ...pal, hasGlasses, hasHeadset, isRemoteGpu }
}

/**
 * Render a standalone 28x28 bust avatar (used in Bot Fleet table rows).
 * @param {{
 *   name: string,
 *   status: 'working' | 'attention' | 'idle' | 'paused',
 *   environment?: string | null,
 *   size?: 'desk' | 'mini'
 * }} opts
 * @returns {string}
 */
export function renderAgentSprite(opts) {
  const status = opts.status || 'idle'
  const app = resolveAgentAppearance(opts.name, opts.environment)
  const stateClass = `cc-agent-mini is-${status}`
  return `<svg class="${stateClass}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <rect x="2" y="2" width="28" height="28" rx="7" fill="var(--surface-container)" />
    <g class="cc-ag-body">
      <rect x="7" y="21" width="18" height="9" rx="4.5" fill="${app.shirt}" />
      <rect x="13" y="21" width="6" height="4" rx="1.5" fill="${app.shade}" opacity="0.45" />
      <rect x="10" y="8" width="12" height="12" rx="4" fill="#FDE4CF" />
      <path d="M10 12.5C10 9.4 12.2 7.5 16 7.5C19.8 7.5 22 9.4 22 12.5V11C20.4 10.1 18.2 9.8 15.8 10.1C13.4 10.4 11.4 11.2 10 12.5Z" fill="${app.hair}" />
      ${
        status === 'paused'
          ? '<path d="M12.5 14.5H14.5M17.5 14.5H19.5" stroke="#23263A" stroke-width="1.4" stroke-linecap="round" />'
          : '<rect x="12.6" y="13.4" width="1.8" height="2.2" rx="0.9" fill="#23263A" /><rect x="17.6" y="13.4" width="1.8" height="2.2" rx="0.9" fill="#23263A" />'
      }
      ${
        app.hasGlasses
          ? '<rect x="11.4" y="12.4" width="4.1" height="3.8" rx="1" stroke="#334155" stroke-width="1" /><rect x="16.5" y="12.4" width="4.1" height="3.8" rx="1" stroke="#334155" stroke-width="1" /><line x1="15.5" y1="14.2" x2="16.5" y2="14.2" stroke="#334155" stroke-width="1" />'
          : ''
      }
      ${
        app.hasHeadset
          ? '<path d="M9.5 13.5V12C9.5 8.5 12.4 6.5 16 6.5C19.6 6.5 22.5 8.5 22.5 12V13.5" stroke="#475569" stroke-width="1.3" stroke-linecap="round" /><rect x="8.3" y="12.5" width="2.2" height="4" rx="1" fill="#475569" /><rect x="21.5" y="12.5" width="2.2" height="4" rx="1" fill="#475569" />'
          : ''
      }
    </g>
    ${
      status === 'working'
        ? `<rect class="cc-ag-spark" x="22" y="4" width="6" height="4.5" rx="1.2" fill="${app.screen}" />`
        : status === 'attention'
          ? '<circle class="cc-ag-flag" cx="25" cy="7" r="4" fill="#F59E0B" /><path d="M25 5.2V7.4M25 8.9H25.01" stroke="#FFFFFF" stroke-width="1.3" stroke-linecap="round" />'
          : ''
    }
  </svg>`
}
