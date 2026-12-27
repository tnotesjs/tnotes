import { describe, expect, it } from 'vitest'

import { createMarkdownCompiler } from '../src/markdown'
import type { LineBreakMode } from '@tnotesjs/ui/line-breaks'

const configFor = (lineBreaks: LineBreakMode) => ({
  root: '/',
  outDir: '/',
  cacheDir: '/',
  publicDir: '/',
  base: '/',
  title: 't',
  description: '',
  lang: 'zh',
  port: 0,
  discussions: false,
  sidebar: 'deferred' as const,
  ignoreDeadLinks: true,
  head: [] as Array<[string, Record<string, string>, string?]>,
  markdown: { lineNumbers: false, math: false, imageLazyLoading: false, lineBreaks }
})

const SPACER = 'class="tn-blank-line" aria-hidden="true"'

async function render(source: string, mode: LineBreakMode = 'visual'): Promise<string> {
  const compiler = await createMarkdownCompiler(configFor(mode))
  await compiler.prepare([source])
  return compiler.compile(source, '/kb/notes/0001.md', '/notes/1').html
}

const runs = (html: string) =>
  [...html.matchAll(/class="tn-blank-line" aria-hidden="true" style="--tn-blank-rows:(\d+)"/g)].map(
    (match) => Number(match[1])
  )

const blankRows = (html: string) => runs(html).reduce((sum, rows) => sum + rows, 0)

describe('visual line breaks', () => {
  it('keeps CommonMark when the mode is commonmark', async () => {
    const html = await render('a\nb\n\n\n\nc\n', 'commonmark')
    expect(html).not.toContain('<br>')
    expect(html).not.toContain('data-tn-visual-block')
    expect(runs(html)).toEqual([])
  })

  it('renders a single newline as <br>', async () => {
    expect(await render('第一行\n第二行\n')).toContain('第一行<br>\n第二行')
  })

  it('preserves explicit hard breaks in both modes without treating them as empty rows', async () => {
    for (const mode of ['commonmark', 'visual'] as const) {
      const html = await render('a  \nb\\\nc\n', mode)
      expect(html).toContain('a<br>\nb<br>\nc')
      expect(runs(html)).toEqual([])
    }
  })

  it.each([0, 1, 10, 25])('renders all %i blank rows at a heading boundary', async (count) => {
    const html = await render(`## Title\n${'\n'.repeat(count)}body\n`)
    expect(runs(html)).toEqual(count ? [count] : [])
    expect(html).toMatch(/<h2[^>]*data-tn-visual-block/)
    expect(html).toContain('<p data-tn-visual-block="">body</p>')
  })

  it('renders paragraph gaps once per run and accepts CRLF and whitespace-only rows', async () => {
    const html = await render('a\r\n \t\r\n\r\nb\r\n\r\nc\r\n')
    expect(runs(html)).toEqual([2, 1])
  })

  it('ignores blank lines at the start and end of the note', async () => {
    expect(runs(await render('\n\n\n\na\n\n\n\n'))).toEqual([])
  })

  it('does not count metadata, reference definitions or comments as blank rows', async () => {
    const html = await render(
      '---\nid: x\n---\n\n\n\na [ref]\n\n[ref]: /url\n\nb\n\n<!-- note -->\n\nc\n'
    )
    expect(runs(html)).toEqual([2, 2])
    expect(html).toContain('<a href="/url">ref</a>')
  })

  it('leaves fence, table and HTML contents alone but spaces around them', async () => {
    const fence = await render('```js\nconst a = 1\n\n\n\nconst b = 2\n```\n\n\nafter\n')
    expect(fence).toContain(encodeURIComponent('const a = 1\n\n\n\nconst b = 2'))
    expect(fence).toMatch(/<div data-tn-code="[^"]+" data-tn-visual-block=""/)
    expect(runs(fence)).toEqual([2])

    const table = await render('| a |\n| - |\n| 1 |\n\n\n\nafter\n')
    expect(runs(table)).toEqual([3])

    const html = await render('<div>\nx\n</div>\n\n\nafter\n')
    expect(runs(html)).toEqual([2])
    expect(html).toContain('<div>\nx\n</div>')

    const image = await render('![caption](image.png)\n\nnext\n')
    expect(image).toMatch(/<figure[^>]*data-tn-visual-block/)
    expect(runs(image)).toEqual([1])
  })

  it('keeps internal list spacing and does not change legacy quote syntax', async () => {
    expect(runs(await render('- a\n\n\n- b\n'))).toEqual([])
    const quote = '> a\n>\n>\n> b\n'
    for (const mode of ['commonmark', 'visual'] as const) {
      const html = await render(quote, mode)
      expect(html).not.toContain('<blockquote')
      expect(runs(html)).toEqual([])
    }
  })

  it('spaces blocks before and after a list by its last non-blank line', async () => {
    const html = await render('before\n\n- a\n- b\n\n\nafter\n')
    expect(html).toContain('<ul data-tn-visual-block="">')
    expect(runs(html)).toEqual([1, 2])
  })

  it('keeps every blank line in callout bodies, title and closing fence included', async () => {
    const html = await render('::: tip\n\n\na\n\n\n\nb\n\n\n:::\n')
    expect(runs(html)).toEqual([2, 3, 2])
    expect(html.indexOf(SPACER)).toBeLessThan(html.indexOf('>a</p>'))
    expect(html.lastIndexOf(SPACER)).toBeGreaterThan(html.indexOf('>b</p>'))
  })

  it('spaces a single blank line inside callouts, as the editor shows it', async () => {
    expect(blankRows(await render('::: tip 标题\n\n正文\n\n:::\n'))).toBe(2)
    expect(blankRows(await render('::: tip\n甲\n\n乙\n:::\n'))).toBe(1)
    expect(blankRows(await render('::: details\n正文\n:::\n'))).toBe(0)
  })

  it('spaces the blocks around a callout from its closing fence', async () => {
    expect(runs(await render('before\n\n::: tip\nx\n:::\n\nafter\n'))).toEqual([1, 1])
    expect(runs(await render('before\n\n\n::: tip\nx\n:::\n\n\nafter\n'))).toEqual([2, 2])
  })

  it('does not space inside non-callout containers', async () => {
    const html = await render('::: code-group\n```js [a]\n1\n```\n\n\n\n```js [b]\n2\n```\n:::\n')
    expect(runs(html)).toEqual([])
  })

  it('owns gaps in the section before closing it, including nested and blank-only sections', async () => {
    const html = (await render('## A\n### Child\n\ntext\n\n\n## B\n\n## C\n'))
      .trim()
      .replace(/>\s+</g, '><')
    expect(runs(html)).toEqual([1, 2, 1])
    expect(html).toMatch(/>A<\/h2><div class="tn-heading-body"><h3[^>]*>Child<\/h3>/)
    expect(html).toMatch(
      /text<\/p><div [^>]+--tn-blank-rows:2"><\/div><\/div><\/div><h2[^>]*>B<\/h2>/
    )
    expect(html).toMatch(
      />B<\/h2><div class="tn-heading-body"><div [^>]+--tn-blank-rows:1"><\/div><\/div><h2[^>]*>C<\/h2>$/
    )
  })

  it('marks SFC note wrappers so hydration uses the compiled visual section tree', async () => {
    const compiler = await createMarkdownCompiler(configFor('visual'))
    const note = compiler.compile(
      '## Heading\n\nbody\n\n<style scoped>\np {color:red}\n</style>\n',
      '/kb/notes/0001.md',
      '/notes/1'
    )
    expect(note.hasUserSfc).toBe(true)
    expect(note.vueSource).toContain('<template><div class="tn-prose tn-prose-visual">')
    expect(runs(note.html)).toEqual([1])
  })
})
