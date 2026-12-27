import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import MiniSearch from 'minisearch'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { DevServerAlreadyRunningError, DevServerPortInUseError } from '../src/devLock'
import { runSsgCli } from '../src/cli'
import { buildSite, createDevServer, previewSite } from '../src/site'
import { normalizeSearchTerm, tokenizeSearch } from '../src/client/search'

let root = ''

function write(relativePath: string, content: string) {
  const filename = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(filename), { recursive: true })
  fs.writeFileSync(filename, content)
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-site-'))
  write(
    'tnotes.json',
    JSON.stringify(
      {
        base: '/fixture/',
        title: 'Fixture',
        description: 'SSG fixture',
        repositoryUrl: 'https://github.com/tnotesjs/TNotes.fixture',
        icon: { src: '../assets/kb-icon.svg' }
      },
      null,
      2
    )
  )
  write('assets/kb-icon.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  write(
    'TOC.md',
    `- 分组 A
  - [x] 0001. 首页笔记
  - 分组 A1
    - [ ] 0002. 指南
`
  )
  write(
    'LocalMessage.vue',
    `<script setup lang="ts">defineProps<{ text: string }>()</script>
<template><strong class="local-message">{{ text }}</strong></template>`
  )
  write(
    'notes/0001. 首页笔记.md',
    `---
id: 00000000-0000-4000-8000-000000000001
description: 首页描述
---
<script setup>
import LocalMessage from '../LocalMessage.vue'
const message = 'Vue SFC works'
</script>

# 首页笔记

<LocalMessage :text="message" />

[阅读指南](./0002.%20指南.md)

![图片](../assets/pic.txt) {w=50%}

![](../assets/pic.txt)
`
  )
  write(
    'notes/0002. 指南.md',
    `---
id: 00000000-0000-4000-8000-000000000002
---
# 指南

## 示例

### 细节

[回首页](/)

<BilibiliVideo id="BV17H4y1p7DD" />

::: tip 提示
容器管线正常。搜索中文。
:::

$x^2$

\`\`\`js
console.log(1)
\`\`\`

\`\`\`mermaid
graph TD
  A --> B
\`\`\`

\`\`\`mindmap
- 根
  - 子
\`\`\`

\`\`\`js [long.js]
` +
      Array.from({ length: 30 }, (_, index) => `console.log(${index})`).join('\n') +
      `
\`\`\`

\`\`\`text [one-line.txt]
` +
      'x'.repeat(400) +
      `
\`\`\`

::: footprints 2026-09-06 12:00
一段足迹正文。
:::
` +
      '\n行内 `{{ count }}`。正文 {{ n }}。\n'
  )
  write('assets/pic.txt', 'asset file')
  write('public/fixture.txt', 'public asset')

  await buildSite(root)
}, 120_000)

afterAll(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
})

const dist = (...segments: string[]) => path.join(root, '.tnotes/dist', ...segments)

describe('static site build', () => {
  it('renders one note toolbar outside the article and preserves original Markdown', () => {
    const html = fs.readFileSync(dist('notes/1.html'), 'utf8')
    expect(html.match(/class="tn-article-tools"/g)).toHaveLength(1)
    expect(html).not.toContain('aria-label="在 GitHub 中打开这篇笔记"')
    expect(html).toContain('class="tn-article-title"')
    expect(html).toContain('class="tn-article-title-index"')
    expect(html).toContain(
      'https://github.com/tnotesjs/TNotes.fixture/blob/main/notes/0001.%20%E9%A6%96%E9%A1%B5%E7%AC%94%E8%AE%B0.md'
    )
    expect(html).toContain('class="tn-article-pager"')
    expect(html).not.toContain('tn-article-pager-link is-prev')
    expect(html).toContain('tn-article-pager-link is-next')
    const note2Html = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(note2Html).toContain('tn-article-pager-link is-prev')
    expect(note2Html).not.toContain('tn-article-pager-link is-next')
    expect(html).toContain('aria-label="标准页宽"')
    expect(html).toContain('aria-label="复制笔记原文"')
    expect(html).toContain('aria-label="折叠所有标题"')
    const payload = html.match(/<script[^>]*id="tn-page-data"[^>]*>([\s\S]*?)<\/script>/)![1]!
    expect(JSON.parse(payload).source).toBe(
      fs.readFileSync(path.join(root, 'notes/0001. 首页笔记.md'), 'utf8')
    )
    expect(fs.readFileSync(dist('404.html'), 'utf8')).not.toContain('class="tn-article-tools"')
  })
  it('keeps notes on their own routes and leaves / as the kb home', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    expect(home).toContain('>首页<')
    expect(home).toContain('2 篇')
    expect(home).toContain('字')
    expect(home).not.toContain('Vue SFC works')
    const noteHtml = fs.readFileSync(dist('notes/1.html'), 'utf8')
    expect(noteHtml).toContain('Vue SFC works')
    expect(noteHtml).toContain('首页笔记')
    expect(noteHtml).toContain('href="/fixture/notes/2"')
    expect(noteHtml).toContain('src="/fixture/assets/pic.txt"')
    expect(noteHtml).toContain('<figure class="tn-image">')
    expect(noteHtml).toContain('<figcaption>图片</figcaption>')
    expect(noteHtml).toContain('width:50%')
    expect(fs.existsSync(dist('404.html'))).toBe(true)
  })

  it('每个代码块 SSR 都带折叠 Icon，且默认展开', () => {
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(guide).toContain('tn-code-block__collapse-btn')
    expect(guide).toContain('aria-label="收起代码"')
    expect(guide).toContain('aria-expanded="true"')
    // 折叠是页面内的视图状态：SSR 出来的块都不是收起态
    expect(guide).not.toContain('tn-code-block is-collapsed')
  })

  it('renders the TOC sidebar with status dots and note indices', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    expect(home).toContain('分组 A')
    // Status is a coloured dot, not an emoji; the title stays the headline.
    expect(home).toContain('tn-site-sidebar-status')
    expect(home).toContain('data-done="true"')
    expect(home).toContain('data-done="false"')
    expect(home).toContain('>首页<')
    expect(home).toContain('>0001<')
    expect(home).toContain('>首页笔记<')
    expect(home).toContain('>指南<')
    expect(home).not.toContain('✅')
    expect(home).not.toContain('⏰')
  })

  it('keeps the sidebar filter beside one closed More control in the static page', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    expect(home).toMatch(
      /<input\b[^>]*aria-label="筛选目录"[^>]*>[\s\S]*?<button\b[^>]*aria-controls="site-sidebar-more"[^>]*aria-expanded="false"/
    )
    const menu = home.match(/<div\b[^>]*id="site-sidebar-more"[^>]*>[\s\S]*?<\/div>/)?.[0]
    expect(menu).toMatch(/^[^>]+style="display:none;"/)
    expect(menu).not.toContain('<svg')
    expect(menu?.match(/<button\b/g)).toHaveLength(2)
    expect(menu).toMatch(
      /隐藏编号\s*<\/button>\s*<hr[^>]*>\s*<button[^>]*>\s*展开全部\s*<\/button>\s*<\/div>$/
    )
  })

  it('prerenders the shared outline rail, its anchor targets, and matching toggle styles', () => {
    const note = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(note).toContain('class="note-outline-frame" data-mode="rail"')
    expect(note).toMatch(/class="(?=[^"]*\bnote-outline__tick\b)(?=[^"]*\bis-active\b)[^"]+"/)
    expect(note).toContain(`href="#${encodeURIComponent('示例')}"`)

    const toggle = note.match(/<button[^>]*class="tn-outline-toggle"[^>]*>/)?.[0] ?? ''
    const scopeIds = [...toggle.matchAll(/data-v-[a-f\d]+/g)].map(([scope]) => scope)
    const css = fs
      .readdirSync(dist('_chunks'))
      .filter((name) => name.endsWith('.css'))
      .map((name) => fs.readFileSync(dist('_chunks', name), 'utf8'))
      .join('\n')
    expect(scopeIds.some((scope) => css.includes(`.tn-outline-toggle[${scope}]`))).toBe(true)
  })

  it('keeps search before GitHub and renders an icon for automatic theme by default', () => {
    const html = fs.readFileSync(dist('index.html'), 'utf8')
    expect(html).toMatch(/tn-site-search-button[\s\S]*tn-site-repo-link/)
    const themeButton = html.match(
      /<button[^>]*class="tn-site-theme-button"[^>]*>[\s\S]*?<\/button>/
    )?.[0]
    expect(themeButton).toContain('data-theme-mode="auto"')
    expect(themeButton).toContain('title="当前：自动，点击切换为浅色"')
    expect(themeButton).toMatch(/>\s*<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>\s*<\/button>$/)
  })

  it('SSR 出来的目录只展开当前笔记所在的分支', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    // The label names the action, so it also names the state: 分组 A wraps the
    // current note and stays open, its sibling 分组 A1 is folded. Asserting the
    // class instead would be fragile — the folded class renders *before* the
    // static one, and `is-collapsed` is shared with the code-block components.
    expect(home).toContain('aria-label="展开 分组 A"')
    expect(home).toContain('aria-label="展开 分组 A1"')
    expect(home).toContain('data-tn-key="0"')
    // Chevron and title are separate hit areas: disclosure vs navigation.
    expect(home).toContain('tn-site-sidebar-toggle')
    expect(home).toContain('tn-site-sidebar-link')
  })

  it('默认延迟渲染时，笔记页静态 HTML 不重复完整目录', () => {
    const note = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(note).toContain('查看完整笔记目录')
    expect(note).toContain('href="/fixture/"')
    expect(note).not.toContain('aria-label="收起 分组 A"')
    expect(note).not.toContain('tn-site-sidebar-status')
    expect(fs.readFileSync(dist('404.html'), 'utf8')).toContain('查看完整笔记目录')
    expect(fs.readFileSync(dist('index.html'), 'utf8')).not.toContain('查看完整笔记目录')
  })

  it('每篇笔记末尾都挂上按 id 绑定的评论块', () => {
    const note = fs.readFileSync(dist('notes/1.html'), 'utf8')
    // The note's own id is the whole binding: giscus maps one discussion per term.
    expect(note).toContain('class="tn-discussions"')
    expect(note).toContain('discussions_q=00000000-0000-4000-8000-000000000001')
    expect(note).toContain('正在载入评论')
    expect(fs.readFileSync(dist('index.html'), 'utf8')).not.toContain('class="tn-discussions"')
    // The 404 is generated and has no note identity, so there is no thread to key.
    expect(fs.readFileSync(dist('404.html'), 'utf8')).not.toContain('class="tn-discussions"')
  })

  it('discussions 为 false 时笔记页不挂评论块', async () => {
    const closedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-discussions-off-'))
    try {
      const writeClosed = (relativePath: string, content: string) => {
        const filename = path.join(closedRoot, relativePath)
        fs.mkdirSync(path.dirname(filename), { recursive: true })
        fs.writeFileSync(filename, content)
      }
      writeClosed('tnotes.json', JSON.stringify({ title: 'Closed', discussions: false }, null, 2))
      writeClosed('TOC.md', '- [ ] 0001. 第一篇\n')
      writeClosed(
        'notes/0001. 第一篇.md',
        `---
id: 00000000-0000-4000-8000-000000000099
---
# 第一篇
`
      )
      await buildSite(closedRoot)
      const html = fs.readFileSync(path.join(closedRoot, '.tnotes/dist/notes/1.html'), 'utf8')
      expect(html).not.toContain('class="tn-discussions"')
    } finally {
      fs.rmSync(closedRoot, { recursive: true, force: true })
    }
  }, 120_000)

  it('每页都带上 kb 声明的站标', () => {
    // The kb declares a local icon. Remote http(s) URLs are not site icons.
    // Every page needs the rebased href or the tab falls back to a blank favicon.
    for (const page of ['index.html', 'notes/2.html']) {
      const html = fs.readFileSync(dist(page), 'utf8')
      expect(html).toContain('<link rel="icon" type="image/svg+xml"')
      expect(html).toContain('href="/fixture/assets/kb-icon.svg"')
    }
  })

  it('标题链到 kb 的仓库，且走新标签页', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    expect(home).toContain('href="https://github.com/tnotesjs/TNotes.fixture"')
    expect(home).toContain('rel="noopener noreferrer"')
  })

  it('目录高亮跟随规范笔记路由，首页也能点亮当前项', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    expect(home).toContain('aria-current="page"')
    expect(home).toContain('>首页<')
    const note = fs.readFileSync(dist('notes/2.html'), 'utf8')
    // Deferred note HTML has no tree yet, so the current-item mark waits for hydration.
    expect(note).not.toContain('aria-current="page"')
    expect(note).toContain('查看完整笔记目录')
  })

  it('首屏状态闸门脚本只在存在会话状态时生效', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    // Key carries the site base: storage is per-origin and every TNotes KB
    // shares one origin.
    expect(home).toContain('tnotes-sidebar:1:/fixture/')
    expect(home).toContain('tn-sb-restore')
    // Fallback so a bundle that never arrives cannot hide navigation forever.
    expect(home).toMatch(
      /setTimeout\(function\(\)\{e\.classList\.remove\('tn-sb-restore'\)\},\d+\)/
    )
  })

  it('renders the TNotes block set', () => {
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(guide).toContain('tn-custom-block tip')
    expect(guide).toContain('tn-mermaid')
    expect(guide).toMatch(/tn-mindmap|mindmap/i)
    expect(guide).toContain('一段足迹正文。')
    expect(guide).toContain('mjx') // mathjax
  })

  it('renders markdown mustaches as visible text', () => {
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(guide).toMatch(/\{\{\s*count\s*\}\}|&#123;&#123;\s*count\s*&#125;&#125;/)
    expect(guide).toMatch(/\{\{\s*n\s*\}\}|&#123;&#123;\s*n\s*&#125;&#125;/)
  })

  it('产物不含机器路径（Vite manifest 的键、SFC 的 __file 元数据）', () => {
    // 画布已不再由站点客户端渲染（笔记里就是一张派生 SVG）：字体不再随产物分发
    const leaked: string[] = []
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const next = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(next)
        else {
          const content = fs.readFileSync(next)
          if (content.includes('/Users/') || content.includes('/home/')) leaked.push(next)
        }
      }
    }
    walk(dist())
    expect(leaked).toEqual([])
  })

  it('copies library assets and public files into dist', () => {
    expect(fs.readFileSync(dist('assets/pic.txt'), 'utf8')).toBe('asset file')
    expect(fs.readFileSync(dist('fixture.txt'), 'utf8')).toBe('public asset')
  })

  it('gives the bilibili player the full text width', () => {
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(guide).toContain('class="tn-bilibili-video')
    expect(guide).toContain('bvid=BV17H4y1p7DD')
    const css = fs
      .readdirSync(dist('_chunks'))
      .filter((name) => name.endsWith('.css'))
      .map((name) => fs.readFileSync(path.join(dist('_chunks'), name), 'utf8'))
      .join('\n')
    expect(css).toContain('.tn-bilibili-video')
    expect(css).toMatch(/\.tn-bilibili-video[^{]*\{[^}]*width:\s*100%/)
    expect(css).toMatch(/aspect-ratio:\s*16\s*\/\s*9/)
    expect(css).toContain('.tn-footprints')
    expect(css).toContain('.fp-layout-1')
    expect(css).toContain('.fp-layout-2')
  })

  it('keeps mermaid and mindmap sources on island hosts for client hydrate', () => {
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(guide).toContain('data-tn-island="mermaid"')
    expect(guide).toContain('data-tn-island="mindmap"')
    expect(guide).toContain('data-tn-island="footprints"')
    expect(guide).toContain('data-tn-code=')
  })

  it('ships the mindmap level control in the server-rendered page', () => {
    // Readers get the same 「层」 control the editor has, and it has to be in the
    // SSR markup — an island-only control would flash in after hydration.
    // Asserted structurally: the label copy carries the range and changes with it.
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(guide).toContain('class="mindmap-preview-expand')
    expect(guide).toContain('class="mindmap-preview-expand-input')
    expect(guide).toMatch(/aria-label="默认展开层级[^"]*"/)
  })

  it('does not compile note bodies into the shared client bundle', () => {
    const chunkDir = dist('_chunks')
    const js = fs
      .readdirSync(chunkDir)
      .filter((name) => name.endsWith('.js'))
      .map((name) => fs.readFileSync(path.join(chunkDir, name), 'utf8'))
      .join('\n')
    expect(js).not.toContain('Vue SFC works')
    expect(js).not.toContain('容器管线正常')
    expect(js).not.toContain('一段足迹正文')
  })

  it('injects a single hashed client bundle into every HTML page', () => {
    const home = fs.readFileSync(dist('index.html'), 'utf8')
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    expect(home).not.toContain('entry.ts')
    expect(home).toMatch(/<script type="module" src="\/fixture\/_chunks\/[^"]+\.js"><\/script>/)
    expect(home).toMatch(/<link rel="stylesheet" href="\/fixture\/_chunks\/[^"]+\.css" \/>/)
    // Stylesheets must land in <head> — at the body's end they are discovered
    // after the SSR page parses and first paint flashes unstyled content.
    const head = home.slice(0, home.indexOf('</head>'))
    expect(head).toContain('rel="stylesheet"')
    expect(home.indexOf('rel="stylesheet"')).toBeLessThan(home.indexOf('<body>'))
    const homeScript = home.match(/<script type="module" src="([^"]+)"><\/script>/)?.[1]
    const guideScript = guide.match(/<script type="module" src="([^"]+)"><\/script>/)?.[1]
    expect(homeScript).toBe(guideScript)
  })

  it('ships scoped styles matching the prerendered outline toggle and its icon', () => {
    const guide = fs.readFileSync(dist('notes/2.html'), 'utf8')
    const toggle = guide.match(
      /<button\b[^>]*class="tn-outline-toggle"[^>]*>[\s\S]*?<\/button>/
    )?.[0]
    const scope = toggle?.match(/^<button\b[^>]*\b(data-v-[\da-f]+)\b/)?.[1]
    expect(scope).toBeDefined()
    expect(toggle).toMatch(new RegExp(`<svg\\b[^>]*\\b${scope}\\b`))

    const css = Array.from(
      guide.matchAll(/<link rel="stylesheet" href="\/fixture\/([^"]+\.css)" \/>/g),
      ([, file]) => fs.readFileSync(dist(file!), 'utf8')
    ).join('\n')
    expect(css).toContain(`.tn-outline-toggle[${scope}]`)
    expect(css).toContain(`.tn-outline-toggle svg[${scope}]`)
  })

  it('emits a serialized local-search index', () => {
    const serialized = fs.readFileSync(dist('search-index.json'), 'utf8')
    const index = JSON.parse(serialized) as { documentCount: number }
    expect(index.documentCount).toBe(3)
    const search = MiniSearch.loadJSON(serialized, {
      fields: ['title', 'headings', 'text'],
      storeFields: ['route', 'title', 'text'],
      tokenize: tokenizeSearch,
      processTerm: normalizeSearchTerm
    })
    expect(search.search('首页笔记')[0]?.route).toBe('/notes/1')
    expect(search.search('中文')[0]?.route).toBe('/notes/2')
    expect(search.search('草稿')).toHaveLength(0)
  })

  it('serves the generated site under its configured base', async () => {
    const server = await previewSite(root, { port: 0, host: '127.0.0.1' })
    try {
      const address = server.httpServer.address()
      if (!address || typeof address === 'string') throw new Error('Missing preview port')
      const response = await fetch(`http://127.0.0.1:${address.port}/fixture/`)
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('>首页<')
      const note = await fetch(`http://127.0.0.1:${address.port}/fixture/notes/1`)
      expect(note.status).toBe(200)
      expect(await note.text()).toContain('首页笔记')
      const guide = await fetch(`http://127.0.0.1:${address.port}/fixture/notes/2`)
      expect(guide.status).toBe(200)
      expect(await guide.text()).toContain('提示')
      const alias = await fetch(`http://127.0.0.1:${address.port}/fixture/notes/0001.%20首页笔记`, {
        redirect: 'manual'
      })
      expect(alias.status).toBe(302)
      expect(alias.headers.get('location')).toBe('/fixture/notes/1')
      const byId = await fetch(
        `http://127.0.0.1:${address.port}/fixture/notes/00000000-0000-4000-8000-000000000001`,
        { redirect: 'manual' }
      )
      expect(byId.status).toBe(302)
      expect(byId.headers.get('location')).toBe('/fixture/notes/1')
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.httpServer.close((error) => (error ? reject(error) : resolve()))
      )
    }
  })

  it('serves pages on demand without rebuilding the whole site', { timeout: 60_000 }, async () => {
    const server = await createDevServer(root, { port: 0 })
    try {
      const address = server.httpServer?.address()
      if (!address || typeof address === 'string') throw new Error('Missing dev port')
      const response = await fetch(`http://127.0.0.1:${address.port}/fixture/notes/1`)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain('Vue SFC works')
      expect(html).toContain('id="tn-page-data"')
      // Dev styles are inlined into <head> so first paint is styled without
      // waiting on the JS module graph (link tags still flash in Safari and
      // embedded webviews).
      const head = html.slice(0, html.indexOf('</head>'))
      expect(head).toContain('<style>')
      expect(head).toContain('--tn-c-')
      // Asset URLs already carry the base; Vite's transformIndexHtml would
      // prepend it again (/fixture/fixture/assets/...), so dev must not
      // rebase. The HMR client and entry script are injected manually.
      expect(html).toContain('src="/fixture/assets/pic.txt"')
      expect(html).not.toContain('/fixture/fixture/')
      expect(html).toContain('src="/fixture/@vite/client"')
      expect(html).toContain('src="/fixture/entry.ts"')
    } finally {
      await server.close()
    }
  })

  it('serves a working search index in dev', { timeout: 60_000 }, async () => {
    const server = await createDevServer(root, { port: 0 })
    try {
      const address = server.httpServer?.address()
      if (!address || typeof address === 'string') throw new Error('Missing dev port')
      const response = await fetch(`http://127.0.0.1:${address.port}/fixture/search-index.json`)
      expect(response.status).toBe(200)
      const search = MiniSearch.loadJSON(await response.text(), {
        fields: ['title', 'headings', 'text'],
        storeFields: ['route', 'title', 'text'],
        tokenize: tokenizeSearch,
        processTerm: normalizeSearchTerm
      })
      expect(search.search('指南')[0]?.route).toBe('/notes/2')
    } finally {
      await server.close()
    }
  })

  it(
    'picks up a single-note edit without a full session rebuild',
    { timeout: 60_000 },
    async () => {
      const server = await createDevServer(root, { port: 0 })
      try {
        const address = server.httpServer?.address()
        if (!address || typeof address === 'string') throw new Error('Missing dev port')
        const url = `http://127.0.0.1:${address.port}/fixture/notes/2`
        const before = await (await fetch(url)).text()
        expect(before).toContain('容器管线正常')

        const file = path.join(root, 'notes', '0002. 指南.md')
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8') + '\n\n增量更新生效。\n')

        const deadline = Date.now() + 15_000
        let after = ''
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 300))
          after = await (await fetch(url)).text()
          if (after.includes('增量更新生效')) break
        }
        expect(after).toContain('增量更新生效')
      } finally {
        await server.close()
      }
    }
  )

  it('同一知识库第二次启动不会清掉第一次的缓存', { timeout: 60_000 }, async () => {
    const server = await createDevServer(root, { port: 0 })
    try {
      const marker = path.join(root, 'node_modules/.tnotes-ssg/keep-alive.txt')
      fs.writeFileSync(marker, 'alive')
      await expect(createDevServer(root, { port: 0 })).rejects.toBeInstanceOf(
        DevServerAlreadyRunningError
      )
      expect(fs.readFileSync(marker, 'utf8')).toBe('alive')
    } finally {
      await server.close()
    }
  })

  it('配置端口被其他程序占用时失败，不改用其他端口', { timeout: 60_000 }, async () => {
    const occupied = await new Promise<net.Server>((resolve, reject) => {
      const blocker = net.createServer()
      blocker.once('error', reject)
      blocker.listen(0, '127.0.0.1', () => resolve(blocker))
    })
    const address = occupied.address()
    if (!address || typeof address === 'string') throw new Error('Missing occupied port')
    const conflictRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-port-'))
    try {
      fs.writeFileSync(
        path.join(conflictRoot, 'tnotes.json'),
        JSON.stringify({ title: 'Port', port: address.port })
      )
      fs.writeFileSync(path.join(conflictRoot, 'TOC.md'), '- [ ] 0001. 第一篇\n')
      fs.mkdirSync(path.join(conflictRoot, 'notes'))
      fs.writeFileSync(
        path.join(conflictRoot, 'notes/0001. 第一篇.md'),
        '---\nid: 00000000-0000-4000-8000-000000000088\n---\n# 第一篇\n'
      )
      await expect(createDevServer(conflictRoot)).rejects.toBeInstanceOf(DevServerPortInUseError)
    } finally {
      await new Promise<void>((resolve, reject) =>
        occupied.close((error) => (error ? reject(error) : resolve()))
      )
      fs.rmSync(conflictRoot, { recursive: true, force: true })
    }
  })

  it('CLI 发现本库预览已在运行时打印现有地址', { timeout: 60_000 }, async () => {
    const server = await createDevServer(root, { port: 0 })
    const logs: string[] = []
    const original = console.log
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '))
    }
    try {
      await runSsgCli(['dev', root])
      expect(logs.some((line) => line.includes('已在运行'))).toBe(true)
      expect(logs.some((line) => line.includes('http://127.0.0.1:'))).toBe(true)
    } finally {
      console.log = original
      await server.close()
    }
  })
})

describe('dead links', () => {
  it('fails a build when an internal target does not exist', async () => {
    const invalidRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-deadlink-'))
    try {
      const w = (rel: string, content: string) => {
        const file = path.join(invalidRoot, rel)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, content)
      }
      w('TOC.md', '- [ ] 0001. 首页\n')
      w('notes/0001. 首页.md', '# 首页\n\n[缺失](./0002. 不存在.md)\n')
      await expect(buildSite(invalidRoot)).rejects.toThrow('dead link')
    } finally {
      fs.rmSync(invalidRoot, { recursive: true, force: true })
    }
  })

  it('does not fail when fenced code looks like a markdown link', { timeout: 30_000 }, async () => {
    const validRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-codelink-'))
    try {
      const w = (rel: string, content: string) => {
        const file = path.join(validRoot, rel)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, content)
      }
      w('TOC.md', '- [ ] 0001. 首页\n')
      w(
        'notes/0001. 首页.md',
        "# 首页\n\n```ts\nif (prefix === '[' && suffix.startsWith('](')) {}\n```\n"
      )
      await buildSite(validRoot)
    } finally {
      fs.rmSync(validRoot, { recursive: true, force: true })
    }
  })

  it(
    'renders git last-updated time above the prev/next pager for committed notes',
    { timeout: 30_000 },
    async () => {
      const { execFileSync } = await import('node:child_process')
      const gitRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-updated-'))
      try {
        const git = (...args: string[]) =>
          execFileSync('git', args, {
            cwd: gitRoot,
            env: {
              ...process.env,
              GIT_AUTHOR_NAME: 'Test',
              GIT_AUTHOR_EMAIL: 'test@example.com',
              GIT_COMMITTER_NAME: 'Test',
              GIT_COMMITTER_EMAIL: 'test@example.com',
              GIT_AUTHOR_DATE: '2026-12-11T08:05:00+08:00',
              GIT_COMMITTER_DATE: '2026-12-11T08:05:00+08:00'
            }
          })
        const w = (rel: string, content: string) => {
          const file = path.join(gitRoot, rel)
          fs.mkdirSync(path.dirname(file), { recursive: true })
          fs.writeFileSync(file, content)
        }
        git('init')
        w('TOC.md', '- [ ] 0001. 第一篇\n- [ ] 0002. 第二篇\n')
        w('notes/0001. 第一篇.md', '# 第一篇\n\n正文一。\n')
        w('notes/0002. 第二篇.md', '# 第二篇\n\n正文二。\n')
        git('add', '.')
        git('commit', '-m', 'init notes')

        await buildSite(gitRoot)
        const html = fs.readFileSync(path.join(gitRoot, '.tnotes/dist/notes/1.html'), 'utf8')
        expect(html).toContain('class="tn-article-updated"')
        expect(html).toMatch(/最近更新：\d{4}\.\d{2}\.\d{2} 周[日一二三四五六] \d{2}:\d{2}/)
        expect(html.indexOf('class="tn-site-article"')).toBeLessThan(
          html.indexOf('class="tn-article-updated"')
        )
        expect(html.indexOf('class="tn-article-updated"')).toBeLessThan(
          html.indexOf('class="tn-article-pager"')
        )
        // Also carried inside serialized page data for SPA navigation.
        const dataMatch = html.match(
          /<script type="application\/json" id="tn-page-data">([^<]+)<\/script>/
        )
        expect(dataMatch?.[1]).toContain('"lastUpdated"')
      } finally {
        fs.rmSync(gitRoot, { recursive: true, force: true })
      }
    }
  )
})

describe('sidebar always', () => {
  it('sidebar 为 always 时，笔记页静态 HTML 仍展开当前分支', { timeout: 60_000 }, async () => {
    const alwaysRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-ssg-sidebar-always-'))
    const writeAlways = (relativePath: string, content: string) => {
      const filename = path.join(alwaysRoot, relativePath)
      fs.mkdirSync(path.dirname(filename), { recursive: true })
      fs.writeFileSync(filename, content)
    }
    try {
      writeAlways(
        'tnotes.json',
        JSON.stringify({ title: 'Always', base: '/always/', sidebar: 'always' }, null, 2)
      )
      writeAlways(
        'TOC.md',
        `- 分组 A
  - [ ] 0001. 第一篇
  - 分组 A1
    - [ ] 0002. 第二篇
`
      )
      writeAlways('notes/0001. 第一篇.md', '# 第一篇\n')
      writeAlways('notes/0002. 第二篇.md', '# 第二篇\n')
      await buildSite(alwaysRoot)
      const note = fs.readFileSync(path.join(alwaysRoot, '.tnotes/dist/notes/2.html'), 'utf8')
      expect(note).toContain('aria-label="收起 分组 A"')
      expect(note).toContain('aria-label="收起 分组 A1"')
      expect(note).toContain('aria-current="page"')
      expect(note).not.toContain('查看完整笔记目录')
    } finally {
      fs.rmSync(alwaysRoot, { recursive: true, force: true })
    }
  })
})
