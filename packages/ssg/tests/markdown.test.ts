import { describe, expect, it } from 'vitest'

import {
  collectCodeLanguages,
  createMarkdownCompiler,
  escapeVueMustaches,
  extractMarkdownLinks,
  extractPageData
} from '../src/markdown'

const compilerConfig = {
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
  markdown: {
    lineNumbers: false,
    math: false,
    imageLazyLoading: false,
    lineBreaks: 'commonmark' as const
  }
}

describe('note identity for the comments component', () => {
  const note = (body: string) =>
    extractPageData(compilerConfig, body, '/kb/notes/0001.md', '/notes/1')

  it('carries the frontmatter id into the page data', () => {
    const data = note('---\nid: 11111111-2222-4333-8444-555555555555\n---\n\n# 标题\n')
    expect(data.noteId).toBe('11111111-2222-4333-8444-555555555555')
  })

  it('leaves it out when the note has no id', () => {
    expect(note('---\nid: "  "\n---\n\n# 标题\n').noteId).toBeUndefined()
    expect(note('# 标题\n').noteId).toBeUndefined()
  })

  it('carries the note verbatim for the copy button', () => {
    const raw = '---\nid: 11111111-2222-4333-8444-555555555555\n---\n\n# 标题\n\n正文\n'
    expect(note(raw).source).toBe(raw)
  })
})

describe('page outline headings', () => {
  const headings = (body: string) =>
    extractPageData(compilerConfig, body, '/kb/notes/0044.md', '/notes/44').headings.map(
      (heading) => `${heading.level} ${heading.text}`
    )

  it('ignores heading lines inside a longer fence wrapping shorter fences', () => {
    const body = [
      '# 0044. 常用 Prompt',
      '',
      '## 3. 精读笔记生成 DEMO',
      '',
      '### 3.2. Prompt',
      '',
      '````md',
      '# 精读笔记生成 DEMO',
      '',
      '## 💻 demos.1 - 知识点 1 的名称',
      '',
      '```html [App.vue]',
      '```',
      '',
      '## 💻 demos.n - 知识点 n 的名称',
      '````',
      '',
      '## 4. 分析对话记录优化笔记内容'
    ].join('\n')
    expect(headings(body)).toEqual([
      '2 3. 精读笔记生成 DEMO',
      '3 3.2. Prompt',
      '2 4. 分析对话记录优化笔记内容'
    ])
  })

  it('ignores a heading inside a markdown code fence', () => {
    const body = ['## 111', '', '```md', '## 123', '', '111', '```', '', '## 222'].join('\n')
    expect(headings(body)).toEqual(['2 111', '2 222'])
  })

  it('ignores headings inside a container, including a nested one and a fence', () => {
    const body = [
      '## 外',
      '',
      ':::: tip',
      '## 外层容器',
      '',
      '::: warning',
      '## 内层',
      ':::',
      '',
      '```md',
      '## 示例',
      '```',
      '',
      '## 仍在容器里',
      '::::',
      '',
      '## 后'
    ].join('\n')
    expect(headings(body)).toEqual(['2 外', '2 后'])
  })

  it('ignores headings in tilde fences and does not close on a fence with an info string', () => {
    const body = ['~~~md', '## 示例', '```js', '~~~', '## 正文标题'].join('\n')
    expect(headings(body)).toEqual(['2 正文标题'])
  })

  it('does not take the title from a code block', () => {
    const data = extractPageData(
      compilerConfig,
      '```sh\n# 注释\n```\n\n# 真标题\n',
      '/kb/notes/0001.md',
      '/notes/1'
    )
    expect(data.title).toBe('真标题')
  })
})

describe('heading sections for the fold-all control', () => {
  const render = async (body: string) => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    return compiler.compile(body, 'n.md', '/n', 'n').html
  }
  /** One open tag per section; the matching `</div>` carries no marker of its own. */
  const sections = (html: string) => (html.match(/<div class="tn-heading-body">/g) ?? []).length

  it('wraps each heading section, nested by level', async () => {
    const html = await render('## A\n\ntext\n\n### A.1\n\nsub\n\n## B\n\nb\n')
    expect(html.replace(/>\s+</g, '><').trim()).toBe(
      [
        '<h2 id="a" tabindex="-1">A</h2>',
        '<div class="tn-heading-body">',
        '<p>text</p>',
        '<h3 id="a1" tabindex="-1">A.1</h3>',
        '<div class="tn-heading-body"><p>sub</p></div>',
        '</div>',
        '<h2 id="b" tabindex="-1">B</h2>',
        '<div class="tn-heading-body"><p>b</p></div>'
      ].join('')
    )
  })

  it('supports all six heading levels', async () => {
    for (let level = 1; level <= 6; level += 1) {
      const html = await render(`${'#'.repeat(level)} Title\n\nbody\n`)
      expect(sections(html)).toBe(1)
      expect(html).toContain(`</h${level}>`)
    }
  })

  it('leaves a heading with nothing under it unwrapped', async () => {
    const html = await render('## 空章节\n\n## 有内容\n\ntext\n')
    expect(sections(html)).toBe(1)
    expect(html).not.toContain('空章节</h2><div')
  })

  it('keeps container headings with the section around them', async () => {
    // 容器里的标题不是章节：它跟着外层章节一起折叠，所以只有外层那一个包裹。
    expect(sections(await render('## A\n\n> ## 引用标题\n'))).toBe(1)
    expect(sections(await render('## A\n\n::: details\n\n### 里层\n\nx\n\n:::\n'))).toBe(1)
  })

  it('still renders a heading inside a callout', async () => {
    const html = await render('::: tip\n\n## 容器标题\n\n正文\n\n:::\n')
    expect(html).toContain('<h2')
    expect(html).toContain('容器标题')
    expect(sections(html)).toBe(0)
  })

  it('folds a section that runs to the end of the note', async () => {
    const html = await render('# 标题\n\n正文\n')
    expect(sections(html)).toBe(1)
    expect(html.trimEnd().endsWith('</div>')).toBe(true)
  })
})

describe('Markdown compatibility helpers', () => {
  it('collects only fenced-code languages needed by a site', () => {
    expect(
      collectCodeLanguages([
        '```ts\nconst value = 1\n```',
        '```TS\nconst other = 2\n```\n```python\npass\n```',
        '```mermaid\ngraph TD\n```'
      ]).sort()
    ).toEqual(['mermaid', 'python', 'ts'])
  })

  it('does not treat markdown-like text inside code as a link', () => {
    expect(
      extractMarkdownLinks(
        [
          '[真实](./0002.%20指南.md)',
          '',
          '```ts',
          "if (prefix === '[' && suffix.startsWith('](')) {}",
          "const href = '[x](./missing.md)'",
          '```',
          '',
          '`[内联](./no.md)`'
        ].join('\n')
      )
    ).toEqual(['./0002.%20指南.md'])
  })

  it('leaves ==text== as literal text', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile('前 ==重点== 后，a == b\n', 'n.md', '/n', 'n')
    expect(html).not.toContain('<mark>')
    expect(html).toContain('==重点==')
    expect(html).toContain('a == b')
  })

  it('applies {w=} inside a GFM table cell and hides the attr text', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      ['| pic |', '| --- |', '| ![](../assets/pic.png) {w=366px} |', ''].join('\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('style="width:366px;max-width:100%;height:auto"')
    expect(html).not.toContain('{w=366px}')
    expect(html).toContain('<td>')
  })

  it('centers a table-cell image when align=center is set', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      '| a |\n| --- |\n| ![](../assets/pic.png) {w=50% align=center} |\n',
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('width:50%')
    expect(html).toContain('margin-left:auto')
    expect(html).toContain('margin-right:auto')
    expect(html).not.toContain('{w=50%')
    expect(html).not.toContain('align=center')
  })

  it('renders standalone image width, caption, and alignment', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      '![说明](../assets/pic.png) {w=50% align=center}\n',
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('class="tn-image tn-image--center"')
    expect(html).toContain('style="width:50%;max-width:100%"')
    expect(html).toContain('width:100%')
    expect(html).toContain('<figcaption>说明</figcaption>')
  })

  it('wraps a tight-list image in figure so the caption can center', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      ['- first', '- ![图 0](https://example.com/pic.png)', ''].join('\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('<figure class="tn-image">')
    expect(html).toContain('<figcaption>图 0</figcaption>')
    expect(html).toMatch(/<li>\s*<figure class="tn-image">/)
    expect(html).not.toMatch(/<li>\s*<img /)
  })

  it('leaves ::: note as text instead of a custom block', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile('::: note\n\n123\n\n:::\n', 'n.md', '/n', 'n')
    expect(html).not.toContain('tn-custom-block')
    expect(html).toContain('::: note')
    expect(html).toContain('123')
  })

  it('renders tip/quote/warning/danger/details as typed custom blocks', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      [
        '::: tip 💡 TIP\n\nbody\n\n:::',
        '::: quote\n\nquote\n\n:::',
        '::: warning\n\nwarn\n\n:::',
        '::: danger\n\nerr\n\n:::',
        '::: details 细节\n\nhidden\n\n:::'
      ].join('\n\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('class="tn-custom-block tip"')
    expect(html).toContain('class="tn-custom-block quote"')
    expect(html).toContain('class="tn-custom-block warning"')
    expect(html).toContain('class="tn-custom-block danger"')
    expect(html).toContain('<details class="tn-custom-block details">')
    expect(html).toContain('tn-details-fold')
    expect(html).toContain('<summary>')
    expect(html).toContain('细节</span></summary>')
    expect(html).toContain('tn-alert-icon')
  })

  it.each(['commonmark', 'visual'] as const)(
    'renders a nested callout and mermaid inside a tip as source (%s)',
    async (lineBreaks) => {
      const compiler = await createMarkdownCompiler({
        ...compilerConfig,
        markdown: { ...compilerConfig.markdown, lineBreaks }
      })
      const { html } = compiler.compile(
        [
          ':::: tip',
          '',
          '::: warning',
          '',
          '内层',
          '',
          ':::',
          '',
          '```mermaid',
          'graph TD',
          '```',
          '',
          '::::'
        ].join('\n'),
        'n.md',
        '/n',
        'n'
      )
      expect(html).toContain('class="tn-custom-block tip"')
      expect(html).not.toContain('tn-custom-block warning')
      expect(html).not.toContain('data-tn-island="mermaid"')
      expect(html).toContain('::: warning')
      expect(html).toContain('graph TD')
      const managedSources = html.match(
        /<pre class="tn-container-source" data-tn-visual-block="">/g
      )
      if (lineBreaks === 'visual') {
        expect(managedSources).toHaveLength(2)
        expect([...html.matchAll(/--tn-blank-rows:(\d+)/g)].map((match) => match[1])).toEqual([
          '1',
          '1',
          '1'
        ])
      } else {
        expect(managedSources).toBeNull()
        expect(html).not.toContain('tn-blank-line')
      }
    }
  )

  it('emits hydratable island hosts for mermaid, mindmap, and code', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    await compiler.prepare(['```js\nconsole.log(1)\n```'])
    const { html } = compiler.compile(
      [
        '```js',
        'console.log(1)',
        '```',
        '',
        '```mermaid',
        'graph TD',
        '  A --> B',
        '```',
        '',
        '```mindmap',
        '- 根',
        '  - 子',
        '```'
      ].join('\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('data-tn-code="')
    expect(html).toContain('data-tn-island="mermaid"')
    expect(html).toContain('data-tn-island="mindmap"')
  })

  it('emits a hydratable island host for footprints', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const source = [
      '::: footprints 2026-09-06 12:00',
      '',
      '第一段',
      '',
      '第二段',
      '',
      '第三段',
      '',
      '![](../assets/a.png)',
      '',
      '![](../assets/b.png)',
      '',
      ':::'
    ].join('\n')
    await compiler.prepare([source])
    const { html } = compiler.compile(source, 'n.md', '/n', 'n')
    expect(html).toContain('data-tn-island="footprints"')
    expect(html).toContain('data-images="')
    expect(html).toContain(':images=')
    expect(html).toContain('<Footprints')
  })

  it('marks the mindmap island for the level control so the island mounts it too', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    await compiler.prepare(['```mindmap\n- 根\n  - 子\n```'])
    const { html } = compiler.compile(
      ['```mindmap', '- 根', '  - 子', '```'].join('\n'),
      'n.md',
      '/n',
      'n'
    )

    // Asserted on the SSR output in site.test.ts; here just pin the host markup
    // the client island reads.
    expect(html).toContain(':expandLevelControl="true"')
  })

  it('passes the fence height to the mindmap island', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const source = ['```mindmap [根] 2 h=520', '- 子', '```'].join('\n')
    await compiler.prepare([source])
    const { html } = compiler.compile(source, 'n.md', '/n', 'n')
    expect(html).toContain('data-height="520"')
    expect(html).toContain(':height="520"')
    expect(html).toContain('data-expand="2"')
  })

  it('hides all but the first code-group panel in SSR HTML', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const source = [
      '::: code-group',
      '',
      '```js [a.js]',
      'console.log(1)',
      '```',
      '',
      '```ts [b.ts]',
      'console.log(2)',
      '```',
      '',
      ':::'
    ].join('\n')
    await compiler.prepare([source])
    const { html } = compiler.compile(source, 'n.md', '/n', 'n')
    // Without the initial state every panel paints stacked until
    // hydrateIslands runs — a visible flash on each navigation.
    expect(html).toContain('<div class="tn-code-group__panel active" role="tabpanel">')
    expect(html).toContain(
      '<div class="tn-code-group__panel" role="tabpanel" hidden style="display:none">'
    )
  })

  it('exposes structured outline headings with github-style ids', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html, data } = compiler.compile(
      ['# 标题', '', '## 建议按这个顺序点', '', '### 小节', ''].join('\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(data.headings).toEqual([
      { text: '建议按这个顺序点', level: 2, id: '建议按这个顺序点' },
      { text: '小节', level: 3, id: '小节' }
    ])
    expect(html).toContain('id="建议按这个顺序点"')
    expect(html).toContain('id="小节"')
  })

  it('treats markdown mustaches as literal text, not Vue interpolations', async () => {
    expect(escapeVueMustaches('{{ n }}')).toBe('&#123;&#123; n &#125;&#125;')
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      ['inline `{{ count }}`', '', 'prose {{ n }}', '', '<span>{{ live }}</span>', ''].join('\n'),
      '/notes/n.md',
      '/n',
      'n'
    )
    expect(html).toContain('&#123;&#123; count &#125;&#125;')
    expect(html).toContain('&#123;&#123; n &#125;&#125;')
    expect(html).toContain('&#123;&#123; live &#125;&#125;')
    expect(html).not.toMatch(/\{\{/)
  })
})

describe('swiper empty state', () => {
  it('replaces a swiper with no images and keeps one that has an image', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      [
        '::: swiper',
        '',
        '123',
        '',
        ':::',
        '',
        '::: swiper',
        '',
        '![封面](./a.png)',
        '',
        ':::'
      ].join('\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('class="tn-swiper is-empty"')
    expect(html).toContain('empty swiper')
    expect(html).not.toContain('123')
    expect(html).toContain('class="swiper-slide"')
    expect(html).toContain('alt="封面"')
  })

  it('keeps a sized image as a slide and centers it unless align is written', async () => {
    const compiler = await createMarkdownCompiler(compilerConfig)
    const { html } = compiler.compile(
      [
        '::: swiper',
        '',
        '![](./a.webp) {w=640px}',
        '',
        '![右](./b.png) {align=right}',
        '',
        ':::'
      ].join('\n'),
      'n.md',
      '/n',
      'n'
    )
    expect(html).toContain('style="width:640px"')
    expect(html).not.toContain('{w=640px}')
    expect(html).toContain('class="swiper-slide"')
    expect(html).toContain('class="swiper-slide is-align-right"')
    expect(html).not.toContain('is-align-left')
  })
})
