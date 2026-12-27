// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { SHARED_CODE_GROUP_CONTRACT } from '@tnotesjs/ui/code'
import {
  isKnownContainerName,
  isStructuredCalloutSource,
  parseContainerFences,
  parseContainerSource,
  preservedContainerSource,
  rebuildContainerSource,
  renderContainerFromSource,
  splitCalloutBody,
  destroyContainerPreview
} from './containerBody'

describe('parseContainerSource', () => {
  it('parses a bare-titled container', () => {
    const parsed = parseContainerSource('::: details 展开查看：说明\n\n正文  \n\n:::\n')
    expect(parsed).toEqual({
      name: 'details',
      title: '展开查看：说明',
      body: '正文  ',
      hasBody: true
    })
  })

  it('parses an untitled callout and keeps body whitespace', () => {
    const parsed = parseContainerSource('::: tip\nline  one\n\ntwo\n:::\n')
    expect(parsed.name).toBe('tip')
    expect(parsed.title).toBe('')
    expect(parsed.body).toBe('line  one\n\ntwo')
    expect(parsed.hasBody).toBe(true)
  })
})

describe('rebuildContainerSource', () => {
  it('rewrites title and body while keeping colon count', () => {
    const previous = ':::: tip 💡 TIP\n\nold\n\n::::\n'
    expect(rebuildContainerSource(previous, { title: '新标题', body: '新正文' })).toBe(
      ':::: tip 新标题\n\n新正文\n\n::::\n'
    )
  })

  it('keeps an empty body shell valid', () => {
    expect(
      rebuildContainerSource('::: quote ℹ️ INFO\n\n\n\n:::\n', { title: 'ℹ️ INFO', body: '' })
    ).toBe('::: quote ℹ️ INFO\n\n\n:::\n')
  })

  it('identifies structured callout names', () => {
    expect(isStructuredCalloutSource('::: tip\n\n:::\n')).toBe(true)
    expect(isStructuredCalloutSource('::: code-group\n\n:::\n')).toBe(false)
    expect(isStructuredCalloutSource('::: swiper\n\n:::\n')).toBe(false)
  })
})

describe('renderContainerFromSource', () => {
  it('renders details with the summary title and body content', () => {
    const el = renderContainerFromSource(
      '::: details 展开查看\n\n![a](https://cdn.example/a.png)\n\nsome **bold** text\n\n:::'
    )
    expect(el).toBeInstanceOf(HTMLDetailsElement)
    expect(el.querySelector('summary')?.textContent).toContain('展开查看')
    const img = el.querySelector('img')
    expect(img?.getAttribute('src')).toBe('https://cdn.example/a.png')
    expect(el.querySelector('strong')?.textContent).toBe('bold')
    expect(el.getAttribute('data-type')).toBeNull()
  })

  it('strikes through checked task text inside a callout, not the checkbox', () => {
    const el = renderContainerFromSource('::: tip\n\n- [x] 已完成\n- [ ] 未完成\n\n:::')
    const done = el.querySelector('.cm-lp-task-done')
    expect(done?.textContent).toContain('已完成')
    expect(done?.querySelector('input')).toBeNull()
    expect(done?.previousElementSibling).toHaveProperty('checked', true)
    const open = [...el.querySelectorAll('.task-list-item')].find((item) =>
      item.textContent?.includes('未完成')
    )
    expect(open?.querySelector('.cm-lp-task-done')).toBeNull()
  })

  it('renders callouts with class and default title', () => {
    const warning = renderContainerFromSource('::: warning\ncareful\n:::')
    expect(warning.className).toBe('tn-custom-block warning')
    expect(warning.querySelector('.tn-alert-label')?.textContent).toBe('警告')
  })

  it('renders callout bodies with the kb line-break mode', () => {
    const source = '::: tip\n甲\n乙\n\n\n丙\n:::'
    const plain = renderContainerFromSource(source)
    expect(plain.querySelector('br')).toBeNull()
    expect(plain.querySelector('.tn-blank-line')).toBeNull()

    const visual = renderContainerFromSource(
      source,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'visual'
    )
    expect(visual.innerHTML).toMatch(/甲<br>\s*乙/)
    const gap = visual.querySelector<HTMLElement>('.tn-blank-line')!
    expect(gap.style.getPropertyValue('--tn-blank-rows')).toBe('2')
    expect(gap.nextElementSibling?.textContent).toBe('丙')
  })

  it('keeps visual callout edge blanks and gaps across separately mounted code', () => {
    const source = [
      '::: details 标题',
      '',
      'before',
      '',
      '',
      '```js',
      'alpha',
      '',
      'beta',
      '```',
      '',
      'after',
      '',
      '::: code-group',
      '```js [a.js]',
      'const a = 1',
      '```',
      ':::',
      '',
      '',
      ':::'
    ].join('\n')
    const { body, leadingBlankRows, trailingBlankRows } = parseContainerFences(source)
    expect([leadingBlankRows, trailingBlankRows]).toEqual([1, 2])
    expect(splitCalloutBody(body, true)).toEqual([
      { kind: 'markdown', text: 'before' },
      { kind: 'gap', rows: 2 },
      { kind: 'code', info: 'js', code: 'alpha\n\nbeta' },
      { kind: 'gap', rows: 1 },
      { kind: 'markdown', text: 'after' },
      { kind: 'gap', rows: 1 },
      { kind: 'code-group', body: '```js [a.js]\nconst a = 1\n```' }
    ])
    const visual = renderContainerFromSource(
      source,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'visual'
    )
    try {
      const gaps = [...visual.querySelectorAll<HTMLElement>('.tn-blank-line')]
      expect(gaps.map((gap) => gap.style.getPropertyValue('--tn-blank-rows'))).toEqual([
        '1',
        '2',
        '1',
        '1',
        '2'
      ])
      expect(gaps[1]!.nextElementSibling?.matches('.tn-alert-code[data-tn-visual-block]')).toBe(
        true
      )
      expect(
        gaps[3]!.nextElementSibling?.matches('.custom-block-code-group[data-tn-visual-block]')
      ).toBe(true)
      expect(gaps[4]!.nextElementSibling).toBeNull()
      expect(visual.querySelector('.tn-alert-body')?.textContent).toMatch(/before[\s\S]+after/)
    } finally {
      destroyContainerPreview(visual)
    }
  })

  it('does not treat note as a known container', () => {
    expect(isKnownContainerName('note')).toBe(false)
    expect(isKnownContainerName('tip')).toBe(true)
    expect(isKnownContainerName('code-group')).toBe(true)
  })

  it('applies {w=} on an image inside a callout and drops the attr text', () => {
    const el = renderContainerFromSource(
      '::: tip\n\n![](https://example.com/a.webp) {w=596px}\n\n:::',
      (src) => src
    )
    const image = el.querySelector('img')
    expect(image?.getAttribute('src')).toBe('https://example.com/a.webp')
    expect(image?.style.width).toBe('596px')
    expect(el.textContent ?? '').not.toContain('w=596')
  })

  it('centers a callout image when align=center is set', () => {
    const el = renderContainerFromSource(
      '::: tip\n\n![](https://example.com/a.webp) {w=50% align=center}\n\n:::',
      (src) => src
    )
    const image = el.querySelector('img')
    expect(image?.style.width).toBe('50%')
    expect(image?.style.marginLeft).toBe('auto')
    expect(image?.style.marginRight).toBe('auto')
    expect(el.textContent ?? '').not.toContain('align=')
  })

  it('table inside a callout renders one image per cell; body images outside tables untouched', () => {
    const el = renderContainerFromSource(
      [
        '::: tip',
        '',
        '![p](https://e.com/p.png) ![q](https://e.com/q.png)',
        '',
        '| pics |',
        '| --- |',
        '| ![a](https://e.com/a.png) ![b](https://e.com/b.png) ![c](https://e.com/c.png) |',
        '',
        ':::'
      ].join('\n'),
      (src) => src
    )
    const cell = el.querySelector('td')
    expect(cell).not.toBeNull()
    expect(cell!.querySelectorAll('img')).toHaveLength(1)
    expect(cell!.querySelector('img')?.getAttribute('src')).toBe('https://e.com/a.png')
    const outside = [...el.querySelectorAll('img')].filter((img) => !img.closest('td, th'))
    expect(outside.map((img) => img.getAttribute('src'))).toEqual([
      'https://e.com/p.png',
      'https://e.com/q.png'
    ])
  })

  it('leaves a brace run that is not an image attr', () => {
    const el = renderContainerFromSource(
      '::: tip\n\n![](https://example.com/a.webp) {not-an-attr}\n\n:::',
      (src) => src
    )
    expect(el.querySelector('img')?.style.width).toBe('')
    expect(el.textContent ?? '').toContain('{not-an-attr}')
  })

  it('shows an empty state when a swiper has no images', () => {
    const el = renderContainerFromSource('::: swiper\n\n123\n\n:::')
    expect(el.classList.contains('is-empty')).toBe(true)
    expect(el.querySelector('.tn-swiper-empty')?.textContent).toBe('empty swiper')
    expect(el.querySelector('.swiper-slide')).toBeNull()
    expect(el.textContent).not.toContain('123')
  })

  it('resolves relative images through the provided resolver', () => {
    const el = renderContainerFromSource('::: swiper\n\n![1](./assets/1.png)\n\n:::', (src) => {
      return src === './assets/1.png' ? 'tnotes-asset://asset?path=1' : src
    })
    expect(el.classList.contains('tn-swiper')).toBe(true)
    const img = el.querySelector('img')
    expect(img?.getAttribute('src')).toBe('tnotes-asset://asset?path=1')
    expect(el.querySelector('.swiper-slide')?.getAttribute('data-title')).toBe('1')
  })

  it('builds tabbed swiper slides from image alts', () => {
    const el = renderContainerFromSource(
      '::: swiper\n\n![封面](./a.png)\n\n![细节](./b.png)\n\n:::',
      (src) => src
    )
    const tabs = [...el.querySelectorAll('.tn-tab')].map((tab) => tab.textContent)
    expect(tabs).toEqual(['封面', '细节'])
    expect(el.querySelector('.tn-tab.active')?.textContent).toBe('封面')
    expect(el.querySelectorAll('.swiper-slide')).toHaveLength(2)
    expect(el.querySelector('.tn-tab-prev')?.textContent).toBe('<')
    expect(el.querySelector('.tab-tab-line')?.textContent).toBe('/')
    expect(el.querySelector('.tn-tab-next')?.textContent).toBe('>')
    expect((el.querySelector('.tn-swiper-tabs') as HTMLElement).style.padding).toBe(
      '0px 0.8rem 0px 3rem'
    )
  })

  it('sizes a swiper image and aligns it only when align is written', () => {
    const sized = renderContainerFromSource(
      '::: swiper\n\n![](./a.webp) {w=640px}\n\n:::',
      (src) => src
    )
    expect(sized.querySelector('img')?.style.width).toBe('640px')
    expect(sized.querySelector('.swiper-slide')?.classList.contains('is-align-left')).toBe(false)
    expect(sized.querySelector('.cm-lp-image-more')).toBeNull()
    expect(sized.textContent).not.toContain('{w=640px}')

    const aligned = renderContainerFromSource(
      '::: swiper\n\n![右](./b.png) {align=right}\n\n:::',
      (src) => src
    )
    expect(aligned.querySelector('.swiper-slide')?.classList.contains('is-align-right')).toBe(true)
  })

  it('edits swiper alignment / size / delete from the ⋯ native menu (no old toolbar)', async () => {
    const choices = ['image-align-left', 'image-reset-size', 'image-delete', 'image-align-center']
    const showContextMenu = vi.fn(async () => ({ ok: true, value: choices.shift() ?? null }))
    vi.stubGlobal('desk', { app: { showContextMenu } })
    try {
      const commits: Array<{
        index: number
        align?: string | null
        width?: string
        remove?: true
      }> = []
      const el = renderContainerFromSource(
        '::: swiper\n\n![](./a.webp) {w=640px}\n\n:::',
        (src) => src,
        undefined,
        {
          readOnly: false,
          commit: (index, next) => commits.push({ index, ...next })
        }
      )
      expect(el.querySelector('.tn-swiper-image-toolbar')).toBeNull()
      expect(el.querySelector('.tn-swiper-resize')).toBeNull()
      expect(el.querySelectorAll('.cm-lp-image-handle')).toHaveLength(4)
      const more = el.querySelector<HTMLButtonElement>('.tn-swiper-frame .cm-lp-image-more')!
      for (let i = 0; i < 4; i += 1) {
        more.click()
        await Promise.resolve()
        await Promise.resolve()
      }
      expect(showContextMenu).toHaveBeenCalledWith({
        kind: 'image',
        align: 'center',
        hasWidth: true,
        editable: true,
        remote: false,
        local: false,
        copyable: false
      })
      expect(commits).toEqual([
        { index: 0, align: 'left' },
        { index: 0, width: '' },
        { index: 0, remove: true },
        { index: 0, align: null }
      ])
      expect(el.querySelector('.tn-swiper-frame')?.getAttribute('style')).toContain('640px')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('omits swiper tab nav for a single slide', () => {
    const el = renderContainerFromSource('::: swiper\n\n![only](./a.png)\n\n:::', (src) => src)
    expect(el.querySelector('.tn-tab')).toBeNull()
    expect(el.querySelector('.tn-tab-prev')).toBeNull()
    expect(el.querySelector('.tn-tab-next')).toBeNull()
  })

  it('cycles swiper slides via prev/next nav', () => {
    const el = renderContainerFromSource(
      '::: swiper\n\n![a](./a.png)\n\n![b](./b.png)\n\n![c](./c.png)\n\n:::',
      (src) => src
    )
    const next = el.querySelector('.tn-tab-next') as HTMLButtonElement
    const prev = el.querySelector('.tn-tab-prev') as HTMLButtonElement
    const activeTitle = (): string | undefined =>
      el.querySelector('.tn-tab.active')?.textContent ?? undefined

    next.click()
    expect(activeTitle()).toBe('b')
    next.click()
    expect(activeTitle()).toBe('c')
    next.click()
    expect(activeTitle()).toBe('a')
    prev.click()
    expect(activeTitle()).toBe('c')
  })

  it('renders both inline math delimiters inside a callout', () => {
    const body = String.raw`$1 < 2$ 和 \(x^2\)`
    const el = renderContainerFromSource(`::: tip\n\n${body}\n\n:::`)
    expect(el.querySelectorAll('.katex')).toHaveLength(2)
    expect(el.textContent).not.toContain('$1 < 2$')
    expect(el.textContent).not.toContain('\\(x^2\\)')
  })

  it('resolves reference links from definitions outside the callout', () => {
    const el = renderContainerFromSource(
      '::: quote\n\n[百度][1]\n\n:::',
      (src) => src,
      new Map([['1', 'https://www.baidu.com']])
    )
    const link = el.querySelector('a')
    expect(link?.textContent).toBe('百度')
    expect(link?.getAttribute('href')).toBe('https://www.baidu.com')
  })

  it('sanitizes script tags in the body', () => {
    const el = renderContainerFromSource('::: tip\n<script>alert(1)</script>ok\n:::')
    expect(el.querySelector('script')).toBeNull()
    expect(el.textContent).toBe('提示alert(1)ok')
  })

  it('renders details with a working manual toggle', () => {
    const el = renderContainerFromSource('::: details\n\ncontent\n\n:::') as HTMLDetailsElement
    expect(el.open).toBe(false)
    el.querySelector('summary')?.dispatchEvent(
      new Event('click', { bubbles: true, cancelable: true })
    )
    expect(el.open).toBe(true)
  })

  it('visualizes a code fence inside a tip and leaves mermaid and nested callouts as source', () => {
    const el = renderContainerFromSource(
      [
        '::: tip',
        '',
        '```js',
        'const a = 1',
        '```',
        '',
        '```mermaid',
        'graph TD',
        '```',
        '',
        '::: warning',
        '',
        '内层',
        '',
        ':::',
        '',
        ':::'
      ].join('\n')
    )
    expect(el.querySelector('[data-tn-vue-mount]')).not.toBeNull()
    const source = [...el.querySelectorAll('.tn-container-source')].map(
      (node) => node.textContent ?? ''
    )
    expect(source.some((text) => text.includes('```mermaid'))).toBe(true)
    expect(source.some((text) => text.includes('::: warning'))).toBe(true)
    expect(el.querySelector('.tn-custom-block.warning')).toBeNull()
    destroyContainerPreview(el)
  })

  it('visualizes a code group nested in a tip', () => {
    const el = renderContainerFromSource(
      ['::: tip', '', '::: code-group', '```js [a.js]', 'aaa', '```', ':::', '', ':::'].join('\n')
    )
    expect(el.querySelector('.custom-block-code-group, [data-tn-vue-mount]')).not.toBeNull()
    destroyContainerPreview(el)
  })

  it('builds a tabbed code group with the first tab active', async () => {
    const el = renderContainerFromSource(
      [
        '::: code-group',
        '```html [App.vue]',
        '<div></div>',
        '```',
        '',
        '```js [main.js]',
        'const x = 1',
        '```',
        ':::'
      ].join('\n')
    )
    const tabs = Array.from(el.querySelectorAll('.code-group-tab'))
    expect(tabs).toHaveLength(2)
    expect(tabs[0].classList.contains('active')).toBe(true)
    expect(tabs[1].classList.contains('active')).toBe(false)
    expect(tabs[0].textContent).toBe('App.vue')
    expect(tabs[1].textContent).toBe('main.js')
    const panels = Array.from(el.querySelectorAll('.code-group-panel'))
    expect(panels).toHaveLength(2)
    expect(panels[0].classList.contains('active')).toBe(true)
    expect(panels[1].classList.contains('active')).toBe(false)
    // Clicking the second tab switches the active panel.
    tabs[1].dispatchEvent(new Event('click', { bubbles: true, cancelable: true }))
    await nextTick()
    expect(panels[1].classList.contains('active')).toBe(true)
    expect(panels[0].classList.contains('active')).toBe(false)
  })

  it('matches the shared Core/Desk code-group contract', async () => {
    const el = renderContainerFromSource(SHARED_CODE_GROUP_CONTRACT.source)
    await vi.waitFor(() => {
      expect(el.querySelectorAll('.tn-code-highlight')).toHaveLength(2)
    })

    const tabs = [...el.querySelectorAll('.code-group-tab')].map((tab) => tab.textContent)
    expect(tabs).toEqual(SHARED_CODE_GROUP_CONTRACT.items.map((item) => item.title))
    const blocks = [...el.querySelectorAll('.tn-code-block')]
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.classList.contains('has-line-numbers')).toBe(true)
    expect(blocks[1]?.classList.contains('has-line-numbers')).toBe(false)
    expect(
      [...blocks[0]!.querySelectorAll('[data-line]')].map((line) => ({
        line: line.getAttribute('data-line'),
        highlighted: line.classList.contains('highlighted')
      }))
    ).toEqual([
      { line: '4', highlighted: false },
      { line: '5', highlighted: true }
    ])
    expect(blocks[0]?.textContent).toContain('console.log(1)')
    expect(blocks[1]?.textContent).toContain('const value: number = 2')
  })
})

describe('未改动的结构化容器保持字节不变', () => {
  const baseline = { source: '::: tip   标题\n\n\n正文\n\n:::  ', title: '标题', body: '正文' }

  it('没改动时返回原始源码（不做模板规范化）', () => {
    expect(preservedContainerSource(baseline, baseline.source, { body: '正文' })).toBe(
      baseline.source
    )
    expect(
      preservedContainerSource(baseline, baseline.source, { title: ' 标题 ', body: '正文' })
    ).toBe(baseline.source)
  })

  it('正文或标题被改动时返回 null，交给调用方重建', () => {
    expect(preservedContainerSource(baseline, baseline.source, { body: '改过了' })).toBeNull()
    expect(
      preservedContainerSource(baseline, baseline.source, { title: '新标题', body: '正文' })
    ).toBeNull()
  })

  it('源码被外部改动时不再沿用基线', () => {
    expect(
      preservedContainerSource(baseline, '::: tip 标题\n\n正文\n\n:::', { body: '正文' })
    ).toBeNull()
  })

  it('没有基线时返回 null', () => {
    expect(preservedContainerSource(null, baseline.source, { body: '正文' })).toBeNull()
  })
})
