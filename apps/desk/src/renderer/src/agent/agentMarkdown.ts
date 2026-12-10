import DOMPurify from 'dompurify'
import katex from 'katex'
import MarkdownIt from 'markdown-it'

import { matchInlineMath } from '../editor/markdown/inlineMath'

type AgentMarkdown = InstanceType<typeof MarkdownIt>

interface BlockToken {
  content: string
  markup: string
  block: boolean
  map: [number, number] | null
}

interface BlockState {
  src: string
  sCount: number[]
  blkIndent: number
  bMarks: number[]
  tShift: number[]
  eMarks: number[]
  line: number
  push(type: string, tag: string, nesting: number): BlockToken
}

interface InlineToken {
  content: string
  markup: string
}

interface InlineState {
  src: string
  pos: number
  posMax: number
  push(type: string, tag: string, nesting: number): InlineToken
}

/**
 * 给 markdown-it 接上 `$…$`、`\(...\)` 和 `$$…$$`。没闭合的定界符仍按普通 Markdown 处理，
 * 避免流式输出写到一半时把后面的正文吞进公式。
 */
export function installMarkdownMath(markdown: AgentMarkdown): void {
  markdown.block.ruler.before('fence', 'math_block', mathBlock)
  // CommonMark's escape rule would consume `\(` before the math rule sees it.
  markdown.inline.ruler.before('escape', 'math_inline', mathInline)
  markdown.renderer.rules.math_inline = (tokens, idx) =>
    renderKatex(tokens[idx].content, tokens[idx].markup, false)
  markdown.renderer.rules.math_block = (tokens, idx) =>
    renderKatex(tokens[idx].content, tokens[idx].markup, true)
}

export function createAgentMarkdown(): AgentMarkdown {
  const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true })
  installMarkdownMath(markdown)
  return markdown
}

export function renderAgentMarkdown(markdown: AgentMarkdown, text: string): string {
  return DOMPurify.sanitize(markdown.render(text || ''))
}

function renderKatex(source: string, open: string, displayMode: boolean): string {
  try {
    const html = katex.renderToString(source, { throwOnError: false, displayMode, output: 'html' })
    if (html) return displayMode ? `${html}\n` : html
  } catch {
    // 解析失败时退回源码，避免把公式吞掉。
  }
  const raw = open + source + (open === '\\(' ? '\\)' : open)
  return `${escapeHtml(raw)}${displayMode ? '\n' : ''}`
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 行首 `$$ … $$` 或 `\[ … \]`。空内容、以及还没写到闭合定界符的块，都不认。 */
function mathBlock(
  state: BlockState,
  startLine: number,
  endLine: number,
  silent: boolean
): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const start = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]
  if (start + 1 >= max) return false
  const head = state.src.slice(start, start + 2)
  let openDelim: '$$' | '\\['
  let closeDelim: '$$' | '\\]'
  if (head === '$$') {
    openDelim = '$$'
    closeDelim = '$$'
  } else if (head === '\\[') {
    openDelim = '\\['
    closeDelim = '\\]'
  } else {
    return false
  }

  const rest = state.src.slice(start + 2, max).trimEnd()
  let content = ''
  let nextLine = startLine
  if (rest.endsWith(closeDelim) && rest.length >= 2) {
    content = rest.slice(0, -2)
    nextLine = startLine + 1
  } else if (!rest.trim()) {
    const lines: string[] = []
    let close = -1
    for (let line = startLine + 1; line < endLine; line += 1) {
      const lineStart = state.bMarks[line] + state.tShift[line]
      const current = state.src.slice(lineStart, state.eMarks[line]).trimEnd()
      if (current.endsWith(closeDelim)) {
        close = line
        const before = current.slice(0, -2)
        if (before) lines.push(before)
        break
      }
      lines.push(state.src.slice(state.bMarks[line], state.eMarks[line]))
    }
    if (close < 0) return false
    content = lines.join('\n')
    nextLine = close + 1
  } else {
    return false
  }
  if (!content.trim()) return false
  if (silent) return true
  const token = state.push('math_block', 'div', 0)
  token.content = content
  token.markup = openDelim
  token.block = true
  token.map = [startLine, nextLine]
  state.line = nextLine
  return true
}

function mathInline(state: InlineState, silent: boolean): boolean {
  const match = matchInlineMath(state.src, state.pos, state.posMax)
  if (!match) return false
  if (!silent) {
    const token = state.push('math_inline', 'span', 0)
    token.content = state.src.slice(match.openTo, match.closeFrom)
    token.markup = state.src.slice(state.pos, match.openTo)
  }
  state.pos = match.to
  return true
}
