// @ts-check

const BARE_URL_RE =
  /https?:\/\/[^\s<>"')\]`\uff08\uff09\u3010\u3011\u300a\u300b\u300c\u300d\u300e\u300f\uff0c\u3002\uff1b\uff1a\uff01\uff1f\u3001]+/g

/**
 * Strictly escapes HTML special characters so raw HTML/XSS payloads remain inert text.
 * @param {unknown} raw
 * @returns {string}
 */
export function escapeHtml(raw) {
  const str = typeof raw === 'string' ? raw : raw == null ? '' : String(raw)
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Allows only `http:` and `https:` URLs for external links.
 * Rejects `javascript:`, `vbscript:`, `data:`, and malformed URLs.
 * @param {unknown} rawUrl
 * @returns {string | null}
 */
export function sanitizeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return null
  }
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Extracts a safe local path string from a `file://` URL for click-to-copy reference chips.
 * @param {unknown} rawUrl
 * @returns {string | null}
 */
export function extractSafeFilePath(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return null
  }
  const trimmed = rawUrl.trim()
  if (!/^file:\/\//i.test(trimmed)) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'file:') {
      return null
    }
    const decoded = decodeURIComponent(parsed.pathname || '')
    return decoded || null
  } catch {
    return null
  }
}

/**
 * Renders inline Markdown on plain text segments with strict HTML escaping.
 * @param {string} rawText
 * @returns {string}
 */
function renderInlinePlainSegment(rawText) {
  if (!rawText) {
    return ''
  }
  /** @type {string[]} */
  const placeholders = []

  // Markdown links [label](href)
  let withTokens = rawText.replace(
    /\[((?:[^[\]]|\[[^[\]]*\])+)\]\(([^)\s]+)\)/g,
    (_match, label, rawHref) => {
      const token = `\u0000L${placeholders.length}\u0000`
      const safeUrl = sanitizeExternalUrl(rawHref)
      if (safeUrl) {
        placeholders.push(
          `<a href="${escapeHtml(safeUrl)}" class="md-link" data-action="open-external" data-url="${escapeHtml(safeUrl)}" rel="noopener noreferrer" title="${escapeHtml(safeUrl)}">${escapeHtml(label)}</a>`
        )
        return token
      }
      const filePath = extractSafeFilePath(rawHref)
      if (filePath) {
        placeholders.push(
          `<button type="button" class="md-file-ref" data-action="copy-text" data-copy-text="${escapeHtml(filePath)}" title="点击复制路径：${escapeHtml(filePath)}">${escapeHtml(label)}</button>`
        )
        return token
      }
      // Disallowed protocol (javascript:, data:, etc.) — render inert escaped label only.
      placeholders.push(escapeHtml(label))
      return token
    }
  )

  // Bare http(s) URLs outside tokenized links
  withTokens = withTokens.replace(BARE_URL_RE, (matchedUrl) => {
    const cleaned = matchedUrl.replace(/[.,;:!?`）》】」』，。；：！？、]+$/, '')
    const trailing = matchedUrl.slice(cleaned.length)
    const safeUrl = sanitizeExternalUrl(cleaned)
    if (!safeUrl) {
      return matchedUrl
    }
    const token = `\u0000L${placeholders.length}\u0000`
    placeholders.push(
      `<a href="${escapeHtml(safeUrl)}" class="md-link" data-action="open-external" data-url="${escapeHtml(safeUrl)}" rel="noopener noreferrer" title="${escapeHtml(safeUrl)}">${escapeHtml(cleaned)}</a>`
    )
    return `${token}${trailing}`
  })

  // Escape all remaining characters so raw HTML tags (<script>, <img onerror=...>) become inert text.
  let escaped = escapeHtml(withTokens)

  // Bold & italic on escaped text
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  escaped = escaped.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')

  // Restore sanitized link/chip tokens
  return escaped.replace(/\u0000L(\d+)\u0000/g, (_m, idxStr) => {
    const idx = Number(idxStr)
    return placeholders[idx] ?? ''
  })
}

/**
 * Formats inline code spans and delegates non-code text to `renderInlinePlainSegment`.
 * @param {string} line
 * @returns {string}
 */
export function formatInlineMarkdown(line) {
  if (!line) {
    return ''
  }
  const parts = line.split(/(`[^`]+`)/g)
  let out = ''
  for (const part of parts) {
    if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
      out += `<code class="md-code">${escapeHtml(part.slice(1, -1))}</code>`
    } else {
      out += renderInlinePlainSegment(part)
    }
  }
  return out
}

/**
 * Strictly XSS-safe lightweight Markdown renderer supporting headings, unordered/ordered lists,
 * bold, italic, inline code, fenced code blocks, blockquotes, horizontal rules, and safe links.
 * @param {string | null | undefined} rawMarkdown
 * @returns {string}
 */
export function renderSafeMarkdown(rawMarkdown) {
  if (typeof rawMarkdown !== 'string' || !rawMarkdown.trim()) {
    return ''
  }

  const lines = rawMarkdown.replace(/\r\n/g, '\n').split('\n')
  /** @type {string[]} */
  const blocks = []
  let i = 0

  while (i < lines.length) {
    const trimmed = lines[i].trim()
    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      /** @type {string[]} */
      const codeLines = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) {
        i++
      }
      const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : ''
      blocks.push(`<pre class="md-pre"${langAttr}><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
      continue
    }

    // Horizontal rule
    if (/^(?:---|\*\*\*|___)$/.test(trimmed)) {
      blocks.push('<hr class="md-hr" />')
      i++
      continue
    }

    // Heading (# to ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = Math.min(6, headingMatch[1].length + 2)
      blocks.push(`<h${level} class="md-h">${formatInlineMarkdown(headingMatch[2].trim())}</h${level}>`)
      i++
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      /** @type {string[]} */
      const quoteLines = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push(
        `<blockquote class="md-quote">${quoteLines.map((ql) => formatInlineMarkdown(ql)).join('<br />')}</blockquote>`
      )
      continue
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      /** @type {string[]} */
      const items = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, ''))}</li>`)
        i++
      }
      blocks.push(`<ul class="md-list">${items.join('')}</ul>`)
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      /** @type {string[]} */
      const items = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`)
        i++
      }
      blocks.push(`<ol class="md-list">${items.join('')}</ol>`)
      continue
    }

    // Plain paragraph
    /** @type {string[]} */
    const paraLines = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(?:---|\*\*\*|___)$/.test(lines[i].trim())
    ) {
      paraLines.push(formatInlineMarkdown(lines[i].trim()))
      i++
    }
    if (paraLines.length > 0) {
      blocks.push(`<p class="md-p">${paraLines.join('<br />')}</p>`)
    }
  }

  return blocks.join('')
}
