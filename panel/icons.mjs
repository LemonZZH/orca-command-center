// @ts-check

/**
 * Crisp 1.5px stroke linear SVG icons matching Orca Command Center DESIGN.md.
 * Zero emoji, zero external icon fonts.
 */

/**
 * @param {string} body
 * @param {string} [className]
 * @returns {string}
 */
function svg(body, className = 'cc-ico') {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

export const ICONS = {
  brand: () =>
    '<img class="cc-brand-img" src="./assets3d/icons/brand-orca.webp" alt="" decoding="sync" aria-hidden="true" />',
  arrowLeft: () =>
    '<img class="cc-ico-arrow is-back" src="./assets3d/icons/arrow-left.webp" alt="" decoding="sync" aria-hidden="true" />',
  arrowRight: () =>
    '<img class="cc-ico-arrow is-flow" src="./assets3d/icons/arrow-right.webp" alt="" decoding="sync" aria-hidden="true" />',
  kanban: () =>
    svg('<rect x="3" y="3" width="7" height="9" rx="1.2" /><rect x="14" y="3" width="7" height="5" rx="1.2" /><rect x="14" y="12" width="7" height="9" rx="1.2" /><rect x="3" y="16" width="7" height="5" rx="1.2" />'),
  cube: () =>
    svg('<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><polyline points="3.29 7 12 12 20.71 7" /><line x1="12" y1="22" x2="12" y2="12" />'),
  terminal: () =>
    svg('<polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" />'),
  worktree: () =>
    svg('<line x1="6" y1="3" x2="6" y2="15" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" />'),
  bots: () =>
    svg('<rect x="4" y="4" width="16" height="16" rx="2.5" /><rect x="9" y="9" width="6" height="6" rx="0.8" /><line x1="9" y1="1" x2="9" y2="4" /><line x1="15" y1="1" x2="15" y2="4" /><line x1="9" y1="20" x2="9" y2="23" /><line x1="15" y1="20" x2="15" y2="23" />'),
  clock: () =>
    svg('<circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" />'),
  monitor: () =>
    svg('<rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />'),
  server: () =>
    svg('<rect width="18" height="7" x="3" y="4" rx="1.5" /><rect width="18" height="7" x="3" y="13" rx="1.5" /><path d="M7 7.5h.01" /><path d="M7 16.5h.01" />'),
  plus: () =>
    svg('<line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />'),
  search: () =>
    svg('<circle cx="11" cy="11" r="7.5" /><line x1="21" y1="21" x2="16.65" y2="16.65" />'),
  sun: () =>
    svg('<circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />'),
  moon: () =>
    svg('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />'),
  settings: () =>
    svg('<circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />'),
  refresh: (spinning = false) =>
    svg(
      '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" />',
      spinning ? 'cc-ico cc-spin' : 'cc-ico'
    ),
  popout: () =>
    svg('<path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />'),
  chevronDown: () =>
    svg('<polyline points="6 9 12 15 18 9" />'),
  chevronRight: (rotated = false) =>
    svg('<polyline points="9 18 15 12 9 6" />', rotated ? 'cc-ico cc-chev is-open' : 'cc-ico cc-chev'),
  close: () =>
    svg('<line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />'),
  check: () =>
    svg('<polyline points="20 6 9 17 4 12" />'),
  copy: () =>
    svg('<rect width="14" height="14" x="8" y="8" rx="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />'),
  chat: () =>
    svg('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" /><path d="M8 12h.01" /><path d="M12 12h.01" /><path d="M16 12h.01" />'),
  play: () =>
    svg('<polygon points="7 5 19 12 7 19 7 5" />'),
  stop: () =>
    svg('<rect x="6" y="6" width="12" height="12" rx="2" />'),
  pause: () =>
    svg('<rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" />'),
  edit: () =>
    svg('<path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />'),
  trash: () =>
    svg('<path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />'),
  broom: () =>
    svg('<path d="M19 4 9 14" /><path d="M5 13c1.5 1.5 3.5 2.5 6 2l-2 5-5-1 1-6Z" />'),
  bell: (enabled = true) =>
    enabled
      ? svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />')
      : svg('<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" /><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /><path d="m2 2 20 20" />'),
  gpu: () =>
    svg('<rect x="5" y="5" width="14" height="14" rx="2" /><rect x="9" y="9" width="6" height="6" /><path d="M9 1v4" /><path d="M15 1v4" /><path d="M9 19v4" /><path d="M15 19v4" /><path d="M1 9h4" /><path d="M1 15h4" /><path d="M19 9h4" /><path d="M19 15h4" />'),
  alert: () =>
    svg('<circle cx="12" cy="12" r="9" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />'),
  timeline: () =>
    svg('<path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" />'),
  pin: () =>
    svg('<path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1Z" />'),
  inbox: () =>
    svg('<polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />'),
  checkCircle: () =>
    svg('<circle cx="12" cy="12" r="9" /><path d="m9 12 2 2 4-4" />', 'cc-ico cc-ico-item-done'),
  slashCircle: () =>
    svg('<circle cx="12" cy="12" r="9" /><line x1="7.5" y1="16.5" x2="16.5" y2="7.5" />', 'cc-ico cc-ico-item-cancel'),
  workflow: () =>
    svg('<rect x="3" y="4" width="6" height="6" rx="1.5" /><rect x="15" y="4" width="6" height="6" rx="1.5" /><rect x="15" y="14" width="6" height="6" rx="1.5" /><path d="M9 7h6" /><path d="M12 7v10h3" />'),
  layers: () =>
    svg('<polygon points="12 3 21 7.5 12 12 3 7.5 12 3" /><polyline points="3 12 12 16.5 21 12" /><polyline points="3 16.5 12 21 21 16.5" />'),
  gauge: () =>
    svg('<path d="M12 14l4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" />'),
  gamepad: () =>
    svg('<line x1="6" y1="12" x2="10" y2="12" /><line x1="8" y1="10" x2="8" y2="14" /><line x1="15" y1="13" x2="15.01" y2="13" /><line x1="18" y1="11" x2="18.01" y2="11" /><rect x="2" y="6" width="20" height="12" rx="4" />'),
  fileText: () =>
    svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" />'),
  spinner: () =>
    '<svg class="cc-spinner-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-opacity="0.22" stroke-width="2" /><path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>'
}
