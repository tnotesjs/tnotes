/**
 * The visual layout of markdown-it output in SSG and Desk cards. Source maps
 * determine blank rows between blocks; CSS determines how high a row is.
 * Lists and quotes keep their internal Markdown semantics, and opaque blocks
 * (fences, raw HTML, components) are measured only at their outer edges.
 */

export type LineBreakMode = 'commonmark' | 'visual'

export const VISUAL_BLOCK_ATTR = 'data-tn-visual-block'

/** One element per run, so a long gap does not require one DOM node per row. */
export function blankLineSpacer(rows: number): string {
  return rows > 0
    ? `<div class="tn-blank-line" aria-hidden="true" style="--tn-blank-rows:${rows}"></div>\n`
    : ''
}

export function resolveLineBreakMode(value: unknown): LineBreakMode {
  return value === 'visual' ? 'visual' : 'commonmark'
}

/** Structural subset of markdown-it's Token, so this module stays dependency-free. */
interface BlockToken {
  type: string
  block: boolean
  nesting: number
  level: number
  tag: string
  map: [number, number] | null
  hidden: boolean
  content: string
  attrSet(name: string, value: string): void
}

interface CoreState {
  src: string
  tokens: BlockToken[]
  Token: new (type: string, tag: string, nesting: -1 | 0 | 1) => BlockToken
}

interface MarkdownLike {
  set(options: { breaks: boolean }): unknown
  core: { ruler: { push(name: string, rule: (state: CoreState) => void): void } }
}

const CALLOUT_OPEN = /^container_(?:quote|tip|warning|danger|details)_open$/
const CONTAINER_FENCE = /^\s*:{3,}\s*$/
const MANAGED_TAGS = /^(?:p|h[1-6]|ol|ul|blockquote|table|figure|hr|pre)$/
const BLANK_LINE = /^[ \t]*$/

/** Callout bodies get spacers too; other containers render their own way. */
export function isSpacedContainer(type: string): boolean {
  return CALLOUT_OPEN.test(type)
}

interface Scope {
  level: number
  /** Line after the previous block in this scope; null before the first block. */
  lastEnd: number | null
  close?: string
  /** Callout bodies: the closing `:::` line, which spaces like a block. */
  closeLine?: number
}

function blockEnd(token: BlockToken, [start, mapEnd]: [number, number], lines: string[]): number {
  let end = mapEnd
  // markdown-it-container ends its map on the closing `:::` line itself.
  if (token.type.startsWith('container_') && CONTAINER_FENCE.test(lines[end] ?? '')) end += 1
  // Lists and quotes can swallow the trailing blanks in their source map.
  while (end > start + 1 && BLANK_LINE.test(lines[end - 1] ?? '')) end -= 1
  return end
}

function isVisibleBlock(token: BlockToken): boolean {
  if (!token.block || token.hidden || token.nesting < 0 || token.type === 'frontmatter') {
    return false
  }
  // These HTML tokens have source ranges but no rendered box of their own.
  return (
    token.type !== 'html_block' ||
    !/^(?:\s*<!--[\s\S]*?-->)*\s*$|^\s*<(script|style)\b[\s\S]*<\/\1>\s*$/i.test(token.content)
  )
}

function htmlToken(state: CoreState, content: string, level = 0): BlockToken {
  const token = new state.Token('html_block', '', 0)
  token.block = true
  token.level = level
  token.content = content
  return token
}

/** Normalize only addressable block edges; do not restyle raw HTML or component internals. */
function managesOuterMargins(token: BlockToken): boolean {
  return (
    MANAGED_TAGS.test(token.tag) ||
    token.type === 'fence' ||
    token.type === 'code_block' ||
    /^container_.+_open$/.test(token.type)
  )
}

function insertBlankLineSpacers(state: CoreState): BlockToken[] {
  const lines = state.src.split('\n')
  const out: BlockToken[] = []
  const stack: Scope[] = [{ level: 0, lastEnd: null }]
  const pushGap = (from: number, to: number, level: number): void => {
    let rows = 0
    // Unrendered reference definitions also leave holes between token maps.
    // Only physical blank lines in those holes contribute height.
    for (let i = from; i < to; i++) {
      if (BLANK_LINE.test(lines[i]!)) rows += 1
    }
    if (rows > 0) out.push(htmlToken(state, blankLineSpacer(rows), level))
  }
  for (const token of state.tokens) {
    const scope = stack[stack.length - 1]!
    if (scope.close && token.type === scope.close && token.level === scope.level - 1) {
      if (scope.closeLine !== undefined && scope.lastEnd !== null) {
        pushGap(scope.lastEnd, scope.closeLine, scope.level)
      }
      stack.pop()
      out.push(token)
      continue
    }
    if (token.map && token.level === scope.level && isVisibleBlock(token)) {
      if (scope.lastEnd !== null) {
        pushGap(scope.lastEnd, token.map[0], scope.level)
      }
      const end = blockEnd(token, token.map, lines)
      scope.lastEnd = end
      if (managesOuterMargins(token)) token.attrSet(VISUAL_BLOCK_ATTR, '')
      if (token.nesting === 1 && isSpacedContainer(token.type)) {
        // The title line spaces like a block, so does a closing fence.
        const closed = CONTAINER_FENCE.test(lines[end - 1] ?? '') && end - 1 > token.map[0]
        stack.push({
          level: token.level + 1,
          lastEnd: token.map[0] + 1,
          close: token.type.replace(/_open$/, '_close'),
          closeLine: closed ? end - 1 : undefined
        })
      }
    }
    out.push(token)
  }
  return out
}

/**
 * Gaps occur before the next block in source order, so the gap preceding a
 * peer/ancestor heading is emitted inside the old section, before closing it.
 * Open bodies lazily: a trailing or adjacent empty heading needs no toggle.
 */
function wrapHeadingSections(state: CoreState, tokens: BlockToken[]): BlockToken[] {
  const out: BlockToken[] = []
  const sections: Array<{ level: number; opened: boolean }> = []
  const openBody = (): void => {
    const section = sections[sections.length - 1]
    if (!section || section.opened) return
    section.opened = true
    out.push(htmlToken(state, '<div class="tn-heading-body">\n'))
  }
  const closeBody = (): void => {
    if (sections.pop()?.opened) out.push(htmlToken(state, '</div>\n'))
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.level === 0 && token.type === 'heading_open') {
      const level = Number(token.tag.slice(1))
      while (sections.length && sections[sections.length - 1]!.level >= level) closeBody()
      openBody()
      // markdown-it headings always consist of an opening, inline and closing token.
      out.push(token, tokens[i + 1]!, tokens[i + 2]!)
      i += 2
      sections.push({ level, opened: false })
    } else {
      if (token.level === 0 && isVisibleBlock(token)) openBody()
      out.push(token)
    }
  }
  while (sections.length) closeBody()
  return out
}

/** `commonmark` keeps its normal block margins and soft breaks. */
export function useLineBreaks(
  md: MarkdownLike,
  mode: LineBreakMode,
  { headingSections = false } = {}
): void {
  if (mode !== 'visual') return
  md.set({ breaks: true })
  md.core.ruler.push('tn_visual_layout', (state) => {
    const tokens = insertBlankLineSpacers(state)
    state.tokens = headingSections ? wrapHeadingSections(state, tokens) : tokens
  })
}
