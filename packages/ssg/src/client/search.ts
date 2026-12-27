import type { MatchInfo } from 'minisearch'

const SEARCH_TOKEN = /[\u3400-\u9fff]|[\p{L}\p{N}_-]+/gu
const EXCERPT_LENGTH = 120

export const tokenizeSearch = (value: string) => value.match(SEARCH_TOKEN) ?? []

export const normalizeSearchTerm = (term: string) => term.toLowerCase()

export interface SearchTextPart {
  text: string
  hit: boolean
}

function codePointBoundary(value: string, index: number): number {
  const current = value.charCodeAt(index)
  const previous = value.charCodeAt(index - 1)
  return current >= 0xdc00 && current <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff
    ? index - 1
    : index
}

/**
 * Use MiniSearch's matched document terms, not the raw query: prefix and fuzzy
 * searches can match different text. Token offsets come from the original
 * string so normalizing case cannot shift the highlighted ranges.
 */
export function formatSearchText(
  value: string,
  match: MatchInfo | undefined,
  field: 'title' | 'text'
): SearchTextPart[] {
  const terms = new Set(
    Object.entries(match ?? {})
      .filter(([, fields]) => fields.includes(field))
      .map(([word]) => word)
  )
  const tokens = terms.size ? value.matchAll(SEARCH_TOKEN) : undefined
  let token = tokens?.next().value
  while (token && !terms.has(normalizeSearchTerm(token[0]))) token = tokens?.next().value

  const limit = field === 'text' ? EXCERPT_LENGTH : value.length
  const anchor = token?.index ?? 0
  const lead = Math.min(40, Math.max(0, limit - (token?.[0].length ?? 0)))
  const start = codePointBoundary(
    value,
    Math.min(Math.max(0, anchor - lead), Math.max(0, value.length - limit))
  )
  const end = codePointBoundary(value, Math.min(start + limit, value.length))
  const parts: SearchTextPart[] = []
  const append = (text: string, hit = false) => {
    if (!text) return
    const last = parts.at(-1)
    if (last?.hit === hit) last.text += text
    else parts.push({ text, hit })
  }
  if (start > 0) append('…')
  let cursor = start
  while (token && token.index < end) {
    if (terms.has(normalizeSearchTerm(token[0]))) {
      append(value.slice(cursor, token.index))
      cursor = Math.min(token.index + token[0].length, end)
      append(value.slice(token.index, cursor), true)
    }
    token = tokens?.next().value
  }
  append(value.slice(cursor, end) + (end < value.length ? '…' : ''))
  return parts
}
