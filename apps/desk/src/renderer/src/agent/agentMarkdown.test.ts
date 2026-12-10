// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { createAgentMarkdown, renderAgentMarkdown } from './agentMarkdown'

const markdown = createAgentMarkdown()

function render(text: string): string {
  return renderAgentMarkdown(markdown, text)
}

describe('agent markdown math', () => {
  it('renders inline math and leaves currency dollars alone', () => {
    const html = render(String.raw`时间 $O(n)$，空间 \(O(n)\)。价格 $5 和 $x^2$ 公式`)
    expect(html.match(/class="katex"/g)).toHaveLength(3)
    expect(html).toContain('style="')
    expect(html).not.toContain('$O(n)$')
    expect(html).not.toContain(String.raw`\(O(n)\)`)
    expect(html).not.toContain('$x^2$')
    expect(html).toContain('$5')
  })

  it('renders a single-line and a multiline block formula', () => {
    const single = markdown.render('$$\\sum_{i=1}^{n} i$$')
    expect(single).toContain('katex-display')
    expect(single).not.toContain('$$')
    const block = markdown.render('$$\na^2+b^2\n$$')
    expect(block).toContain('katex-display')
    expect(block).not.toContain('<p>$$')
    const sanitized = render('把 $O(n)$ 和 $$a^2$$ 放在一起')
    expect(sanitized).toContain('class="katex"')
    expect(sanitized).toContain('style="')
  })

  it('keeps dollars inside code, and keeps unclosed or empty dollars as source', () => {
    expect(render('行内 `$O(n)$` 保持源码')).toContain('$O(n)$')
    expect(render('```\n$O(n)$\n```')).toContain('$O(n)$')
    expect(render('```\n$O(n)$\n```')).not.toContain('class="katex"')
    const open = render('流式 $O(n 还没写完')
    expect(open).not.toContain('class="katex"')
    expect(open).toContain('$O(n')
    expect(render('$$\n$$')).not.toContain('class="katex"')
    expect(render('$$$$')).not.toContain('class="katex"')
    expect(markdown.render('半截 $$\n\\sum\n后面的正文')).not.toContain('katex-display')
    expect(render('半截 $$\n\\sum\n后面的正文')).toContain('后面的正文')
  })

  it('does not treat a closing dollar before a space or a digit as math', () => {
    expect(render('不是 $x $ 公式')).not.toContain('class="katex"')
    expect(render('不是 $x$2 公式')).not.toContain('class="katex"')
  })

  it('leaves escaped and unclosed delimiters as Markdown text and never renders code spans', () => {
    const code = String.raw`$x$ \(y\)`
    const source = [
      String.raw`价格 $5—$10，转义 \$x\$、\\(x\\)。`,
      '',
      `行内 \`${code}\``,
      '',
      '```text',
      code,
      '```',
      '',
      String.raw`流式 \(x 还没写完`,
      '',
      String.raw`正文 $$x^2$$ 和 $$x$`
    ].join('\n')
    const html = render(source)
    expect(html).not.toContain('class="katex"')
    expect(html).toContain('价格 $5—$10')
    expect(html).toContain(String.raw`转义 $x$、\(x\)`)
    expect(html).toContain(`<code>${code}</code>`)
    expect(html).toContain(`language-text">${code}`)
    expect(html).toContain('还没写完')
  })

  it('renders underscores inside math instead of emphasis', () => {
    const html = render('公式 $a_b$ 结束')
    expect(html).toContain('class="katex"')
    expect(html).not.toContain('<em>')
  })

  it('renders the comparison table with formulas in the cells', () => {
    const source = [
      '| | s.1 递归 | s.2 迭代（栈） |',
      '|---|---|---|',
      String.raw`| 时间 | $O(n)$ | \(O(n)\) |`,
      '| 空间 | $O(h)$，调用栈 | $O(h)$，显式栈 |'
    ].join('\n')
    const raw = markdown.render(source)
    expect(raw).toContain('<table>')
    expect(raw).toContain('<thead>')
    expect(raw).toContain('<tbody>')
    expect(raw).not.toContain('|---|')
    const html = render(source)
    expect(html.match(/class="katex"/g)).toHaveLength(4)
    expect(html).toContain('style="')
    expect(html).not.toContain('$O(n)$')
    expect(html).toContain('s.1 递归')
  })

  it('renders \\[ ... \\] block math in both single-line and multiline forms', () => {
    const html = renderAgentMarkdown(markdown, '\\[E = mc^2\\]\n\n\\[\n\\sum_{i=1}^{n} i\n\\]\n')
    expect(html).toContain('katex-display')
    expect(html).not.toContain('\\[')
    expect(html).not.toContain('\\]')
  })
})
