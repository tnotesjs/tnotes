/** @vitest-environment happy-dom */

if (typeof localStorage === 'undefined') {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value))
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      }
    }
  })
}

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import WordList from './WordList.vue'
import { WORD_LIST_FEATURES_FULL, WORD_LIST_FEATURES_STATIC } from './wordListFeatures'
import { deskWordListStorageScope, wordListStorageKey } from './wordListStorage'

const apps: App[] = []

async function mount(
  words: string[],
  storageScope?: string,
  extraProps: Record<string, unknown> = {}
): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () =>
      h(WordList, {
        words,
        features: { ...WORD_LIST_FEATURES_STATIC },
        ...(storageScope === undefined ? {} : { storageScope }),
        ...extraProps
      })
  })
  app.mount(host)
  apps.push(app)
  await nextTick()
  return host
}

function checkbox(host: HTMLElement, index: number): HTMLInputElement {
  return host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[index]!
}

async function toggle(host: HTMLElement, index: number): Promise<void> {
  checkbox(host, index).click()
  await nextTick()
}

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('WordList', () => {
  it('每个词只显示一份序号', async () => {
    const host = await mount(['cancel', 'sake'])
    expect([...host.querySelectorAll('.index')].map((node) => node.textContent)).toEqual([
      '1.',
      '2.'
    ])
  })

  it('保留原始重复词条', async () => {
    const host = await mount(['to', 'have', 'to'])
    expect([...host.querySelectorAll('a')].map((node) => node.textContent?.trim())).toEqual([
      'to',
      'have',
      'to'
    ])
  })

  it('右键单词打开自定义菜单，且不再包含 Pin 和 Auto Show Card', async () => {
    const host = await mount(['cancel'])
    const link = host.querySelector('a')!
    link.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 8, clientY: 12 })
    )
    await nextTick()
    const menu = document.querySelector('.rightClickMenu')?.textContent ?? ''
    expect(menu).toContain('Pronounce')
    expect(menu).not.toContain('Pin')
    expect(menu).not.toContain('Auto Show Card')
  })

  it('未注入作用域时沿用 pathname + 单词作为键（SSG 行为不变）', async () => {
    const host = await mount(['apple'])
    await toggle(host, 0)
    expect(localStorage.getItem(`${window.location.pathname}-apple`)).toBe('true')
  })

  it('不同笔记作用域的勾选态互不影响', async () => {
    const scopeA = deskWordListStorageScope('kb', 'note-a')
    const scopeB = deskWordListStorageScope('kb', 'note-b')
    const a = await mount(['apple', 'cherry'], scopeA)
    await toggle(a, 0)
    expect(checkbox(a, 0).checked).toBe(true)
    expect(localStorage.getItem(wordListStorageKey(scopeA, '', 'apple'))).toBe('true')
    expect(localStorage.getItem(`${window.location.pathname}-apple`)).toBe(null)

    const b = await mount(['apple', 'cherry'], scopeB)
    expect(checkbox(b, 0).checked).toBe(false)
    expect(checkbox(b, 1).checked).toBe(false)

    // 同一作用域重新挂载能读回勾选态
    const again = await mount(['apple', 'cherry'], scopeA)
    expect(checkbox(again, 0).checked).toBe(true)
  })
})

async function openWordDetail(host: HTMLElement, index = 0): Promise<void> {
  const link = host.querySelectorAll('a')[index]!
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('WordList relative images', () => {
  it('卡片里把 ./cancel.webp 改写成该单词文件的 raw URL', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => '![](./cancel.webp)\n\n- cancel\n'
      }))
    )

    const host = await mount(['cancel'], undefined, {
      features: { ...WORD_LIST_FEATURES_FULL }
    })
    await openWordDetail(host)

    const img = document.querySelector('.wordCardContent img') as HTMLImageElement | null
    expect(img?.getAttribute('src')).toBe(
      'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/cancel.webp'
    )
  })

  it('自定义 wordsRawBaseUrl 时相对图片跟该前缀走', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => '![](./cancel.webp)\n'
      }))
    )

    const host = await mount(['cancel'], undefined, {
      features: { ...WORD_LIST_FEATURES_FULL },
      wordsRawBaseUrl: 'https://cdn.example.com/words/'
    })
    await openWordDetail(host)

    const img = document.querySelector('.wordCardContent img') as HTMLImageElement | null
    expect(img?.getAttribute('src')).toBe('https://cdn.example.com/words/cancel.webp')
  })

  it('原有绝对 CDN 图片地址保持不变', async () => {
    const cdn = 'https://cdn.jsdelivr.net/gh/tnotesjs/en-words@main/cancel.webp'
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => `![](${cdn})\n`
      }))
    )

    const host = await mount(['cancel'], undefined, {
      features: { ...WORD_LIST_FEATURES_FULL }
    })
    await openWordDetail(host)

    const img = document.querySelector('.wordCardContent img') as HTMLImageElement | null
    expect(img?.getAttribute('src')).toBe(cdn)
  })
})

describe('WordList split pane', () => {
  it('keeps term presses inside the widget so the Desk editor does not open the link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '- cancel definition' }))
    )
    const host = await mount(['cancel'], undefined, { features: WORD_LIST_FEATURES_FULL })
    const hostPress = vi.fn()
    host.addEventListener('mousedown', hostPress)
    host.querySelector('a')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(hostPress).not.toHaveBeenCalled()
    await openWordDetail(host)
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('cancel')
  })

  it('only fetches the clicked term and caches a successful definition', async () => {
    const fetch = vi.fn(async () => ({ ok: true, text: async () => '- definition of sake' }))
    vi.stubGlobal('fetch', fetch)
    const host = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    expect(fetch).not.toHaveBeenCalled()

    await openWordDetail(host, 1)
    await vi.waitFor(() =>
      expect(host.querySelector('.wordCardContent')?.textContent).toContain('definition of sake')
    )
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/sake.md'
    )

    host.querySelector<HTMLButtonElement>('[aria-label="关闭详情"]')!.click()
    await nextTick()
    await openWordDetail(host, 1)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('can retry a failed term request instead of caching a temporary failure', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, text: async () => '- recovered definition' })
    vi.stubGlobal('fetch', fetch)
    const host = await mount(['cancel'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    expect(host.querySelector('.word-detail-error')?.textContent).toContain('无法加载单词内容')
    host.querySelector<HTMLButtonElement>('.word-detail-retry')!.click()
    await vi.waitFor(() =>
      expect(host.querySelector('.wordCardContent')?.textContent).toContain('recovered definition')
    )
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not replace the current term when an earlier request finishes late', async () => {
    let finishFirst!: (response: { ok: boolean; text: () => Promise<string> }) => void
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce({ ok: true, text: async () => '- sake definition' })
    vi.stubGlobal('fetch', fetch)
    const host = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    await openWordDetail(host, 1)
    finishFirst({ ok: true, text: async () => '- cancel definition' })

    await vi.waitFor(() =>
      expect(host.querySelector('.wordCardContent')?.textContent).toContain('sake definition')
    )
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('sake')
  })

  it('点击单词后右侧显示详情，切换单词后面板立刻更新，关闭后右栏消失', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        text: async () => `- ${String(url).split('/').pop()}\n`
      }))
    )
    const host = await mount(['cancel', 'sake'], undefined, {
      features: { ...WORD_LIST_FEATURES_FULL }
    })
    const links = [...host.querySelectorAll('a')]
    links[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await openWordDetail(host)
    expect(host.querySelector('.word-detail-pane')).not.toBeNull()
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('cancel')
    expect(host.querySelector('.word-list-splitter')).not.toBeNull()
    const copy = host.querySelector('[aria-label="复制词条 Markdown"]')!
    expect(copy.parentElement?.classList.contains('word-detail-float')).toBe(true)
    expect(copy.closest('.word-detail-tools, .word-detail-scroll')).toBeNull()
    const floatButtons = [...host.querySelectorAll('.word-detail-float button')].map(
      (button) => button.getAttribute('aria-label')
    )
    expect(floatButtons).toEqual(['复制词条 Markdown', '关闭分页', '全屏查看'])
    expect(host.querySelector('[aria-label="在 GitHub 打开"]')).not.toBeNull()

    links[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('sake')

    host.querySelector<HTMLButtonElement>('[aria-label="关闭详情"]')!.click()
    await nextTick()
    expect(host.querySelector('.word-detail-pane')).toBeNull()
  })

  it('only shows each pane’s scroll thumb during that pane’s scroll activity', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '- cancel definition' }))
    )
    const host = await mount(['cancel'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    const list = host.querySelector('.word-list-pane')!
    const detail = host.querySelector('.word-detail-scroll')!
    expect(host.querySelectorAll('.is-scrolling')).toHaveLength(0)

    list.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(list.classList.contains('is-scrolling')).toBe(true)
    expect(detail.classList.contains('is-scrolling')).toBe(false)

    vi.advanceTimersByTime(300)
    detail.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(300)
    await nextTick()
    expect(list.classList.contains('is-scrolling')).toBe(false)
    expect(detail.classList.contains('is-scrolling')).toBe(true)

    host.querySelector<HTMLButtonElement>('[aria-label="关闭详情"]')!.click()
    await openWordDetail(host)
    expect(host.querySelectorAll('.is-scrolling')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pages a word card on --- and resets to the first page when switching words', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        text: async () =>
          String(url).includes('cancel')
            ? '![](./cancel.webp)\n\n---\n\n- cancel definition\n'
            : '- sake definition\n'
      }))
    )
    const host = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    expect(host.querySelector('.wordCardContent')?.textContent).not.toContain('cancel definition')
    expect(host.querySelector('.word-detail-pager')?.textContent).toContain('1 / 2')

    host.querySelector<HTMLButtonElement>('[aria-label="下一页"]')!.click()
    await nextTick()
    expect(host.querySelector('.wordCardContent')?.textContent).toContain('cancel definition')

    await openWordDetail(host, 1)
    expect(host.querySelector('.word-detail-pager')).toBeNull()
    expect(host.querySelector('.wordCardContent')?.textContent).toContain('sake definition')

    await openWordDetail(host)
    expect(host.querySelector('.word-detail-pager')?.textContent).toContain('1 / 2')
    expect(host.querySelector('.wordCardContent')?.textContent).not.toContain('cancel definition')
  })

  it('keeps a card-sized placeholder and pager while the next word is loading', async () => {
    let finishNext!: (response: { ok: boolean; text: () => Promise<string> }) => void
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('sake')) {
          return new Promise((resolve) => {
            finishNext = resolve
          })
        }
        return {
          ok: true,
          text: async () => '![](./cancel.webp)\n\n---\n\n- cancel definition\n'
        }
      })
    )
    const host = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    expect(host.querySelector('.word-card-slot')).toBeNull()

    await openWordDetail(host, 1)
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('sake')
    expect(host.querySelector('.word-card-slot')).not.toBeNull()
    expect(host.querySelector('.word-detail-pager')?.textContent).toContain('1 / 2')
    expect(host.querySelector<HTMLButtonElement>('[aria-label="下一页"]')?.disabled).toBe(true)

    finishNext({
      ok: true,
      text: async () => '![](./sake.webp)\n\n---\n\n- sake definition\n'
    })
    await vi.waitFor(() => expect(host.querySelector('.word-card-slot')).toBeNull())
    expect(host.querySelector('.wordCardContent img')?.getAttribute('src')).toContain('sake.webp')
    expect(host.querySelector('.word-detail-pager')?.textContent).toContain('1 / 2')
  })

  it('paints an opaque background when the word list is fullscreen', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => '![](./cancel.webp)\n\n---\n\n- cancel definition\n'
      }))
    )
    const host = await mount(['cancel'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    host.querySelector<HTMLButtonElement>('[aria-label="全屏查看"]')!.click()
    await nextTick()
    expect(host.querySelector('.tn-word-list')?.classList.contains('is-fullscreen')).toBe(true)
  })

  it('copies Markdown with the same resolved image addresses that the card previews', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { userAgent: 'Desktop', clipboard: { writeText } })
    const source =
      '![relative](./those.webp "caption")\n\n![absolute](https://img.example.test/card.webp)\n\n- those\n'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => source }))
    )
    const host = await mount(['those'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    host.querySelector<HTMLButtonElement>('[aria-label="复制词条 Markdown"]')!.click()
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      source.replace(
        './those.webp',
        'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/those.webp'
      )
    )
  })

  it('navigates by row, including duplicate words, only in the focused WordList', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '- definition' }))
    )
    const first = await mount(['to', 'have', 'to'], undefined, {
      features: WORD_LIST_FEATURES_FULL
    })
    const second = await mount(['one', 'two'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(first)
    await openWordDetail(second)
    const firstRoot = first.querySelector<HTMLElement>('.tn-word-list')!
    const secondRoot = second.querySelector<HTMLElement>('.tn-word-list')!
    const selected = (host: HTMLElement) => host.querySelector('.selected .index')?.textContent
    async function press(root: HTMLElement, key: string) {
      root.focus()
      root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await nextTick()
    }

    await press(firstRoot, 'ArrowRight')
    expect(selected(first)).toBe('1.')
    await press(firstRoot, 'ArrowDown')
    expect(selected(first)).toBe('2.')
    expect(first.querySelector('.word-detail-title')?.textContent).toBe('have')
    expect(first.querySelector<HTMLButtonElement>('[aria-label="下一词"]')?.disabled).toBe(false)
    await press(firstRoot, 'ArrowDown')
    expect(selected(first)).toBe('3.')
    await press(firstRoot, 'ArrowUp')
    expect(selected(first)).toBe('2.')
    expect(selected(second)).toBe('1.')

    await press(secondRoot, 'ArrowRight')
    expect(selected(first)).toBe('2.')
    expect(selected(second)).toBe('1.')
    await press(secondRoot, 'ArrowDown')
    expect(selected(second)).toBe('2.')
    await press(secondRoot, 'ArrowUp')
    expect(selected(second)).toBe('1.')
    expect(second.querySelector<HTMLButtonElement>('[aria-label="上一词"]')?.disabled).toBe(false)

    const outside = document.createElement('button')
    document.body.append(outside)
    await press(outside, 'ArrowRight')
    expect(selected(first)).toBe('2.')
    expect(selected(second)).toBe('1.')
  })

  it('does not draw a focus outline on a word link after arrow-key switching', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '- definition' }))
    )
    const host = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    const root = host.querySelector<HTMLElement>('.tn-word-list')!
    const link = host.querySelectorAll('a')[0]!
    link.focus()
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    await nextTick()
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('sake')
    expect(link.matches(':focus')).toBe(true)
  })

  it('leaves arrow keys to the image preview while the preview is open', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        text: async () =>
          String(url).includes('cancel')
            ? '![](./cancel.webp)\n\n---\n\n- cancel definition\n'
            : '![](./sake.webp)\n\n---\n\n- sake definition\n'
      }))
    )
    const host = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    const root = host.querySelector<HTMLElement>('.tn-word-list')!
    const preview = document.createElement('div')
    preview.className = 'tn-image-preview'
    document.body.append(preview)

    root.focus()
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    await nextTick()
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('cancel')
    expect(host.querySelector('.word-detail-pager')?.textContent).toContain('1 / 2')

    preview.remove()
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    await nextTick()
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('sake')
  })

  it('does not reopen or reset the detail when there is only one word to navigate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '- definition' }))
    )
    const host = await mount(['cancel'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(host)
    const pane = host.querySelector<HTMLElement>('.word-detail-scroll')!
    pane.scrollTop = 42
    for (const name of ['上一词', '下一词']) {
      expect(host.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)?.disabled).toBe(true)
    }
    const root = host.querySelector<HTMLElement>('.tn-word-list')!
    root.focus()
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(pane.scrollTop).toBe(42)
    expect(host.querySelector('.word-detail-title')?.textContent).toBe('cancel')
  })

  it('uses Space for only the active word and reflects its checkbox state in the title', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '- definition' }))
    )
    const first = await mount(['cancel', 'sake'], undefined, { features: WORD_LIST_FEATURES_FULL })
    const second = await mount(['another'], undefined, { features: WORD_LIST_FEATURES_FULL })
    await openWordDetail(first, 1)
    await openWordDetail(second)
    const root = first.querySelector<HTMLElement>('.tn-word-list')!
    const header = first.querySelector('.word-detail-tools')!
    const title = header.querySelector<HTMLButtonElement>('.word-detail-title')!
    const outside = document.createElement('textarea')
    document.body.append(outside)

    async function space(target: HTMLElement, repeat = false) {
      target.focus()
      const event = new KeyboardEvent('keydown', {
        key: ' ',
        repeat,
        bubbles: true,
        cancelable: true
      })
      target.dispatchEvent(event)
      await nextTick()
      return event.defaultPrevented
    }

    expect(await space(root)).toBe(true)
    expect(checkbox(first, 1).checked).toBe(true)
    expect(checkbox(first, 0).checked).toBe(false)
    expect(checkbox(second, 0).checked).toBe(false)
    expect(title.getAttribute('aria-pressed')).toBe('true')
    expect(header.querySelector('[role="status"]')?.textContent).toBe('已勾选')

    expect(await space(root, true)).toBe(true)
    expect(await space(checkbox(first, 0))).toBe(false)
    expect(await space(outside)).toBe(false)
    expect(checkbox(first, 1).checked).toBe(true)

    await toggle(first, 1)
    expect(title.getAttribute('aria-pressed')).toBe('false')
    title.click()
    await nextTick()
    expect(checkbox(first, 1).checked).toBe(true)
    expect(title.getAttribute('aria-pressed')).toBe('true')
    title.click()
    await nextTick()
    expect(checkbox(first, 1).checked).toBe(false)
    await space(root)
    await space(root)
    expect(checkbox(first, 1).checked).toBe(false)
  })

  it('手机端点击单词直接打开 GitHub 链接', async () => {
    vi.stubGlobal('navigator', { userAgent: 'iPhone' })
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const host = await mount(['cancel'], undefined, {
      features: { ...WORD_LIST_FEATURES_FULL }
    })
    host
      .querySelector('a')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(open).toHaveBeenCalledWith(
      'https://github.com/tnotesjs/en-words/blob/main/cancel.md',
      '_blank',
      'noopener'
    )
    expect(host.querySelector('.word-detail-pane')).toBeNull()
  })
})

describe('wordListStorage', () => {
  it('有作用域用作用域，否则退回 pathname', () => {
    expect(wordListStorageKey('', '/notes/a', 'apple')).toBe('/notes/a-apple')
    expect(wordListStorageKey(undefined, '/notes/a', 'apple')).toBe('/notes/a-apple')
    expect(wordListStorageKey('scope', '/index.html', 'apple')).toBe('scope-apple')
  })

  it('Desk 作用域带知识库和笔记维度，缺一项时为空', () => {
    expect(deskWordListStorageScope('kb1', 'n1')).toBe('tnotes-desk:word-list:kb1:n1')
    expect(deskWordListStorageScope('kb1', 'n1')).not.toBe(deskWordListStorageScope('kb1', 'n2'))
    expect(deskWordListStorageScope('kb1', 'n1')).not.toBe(deskWordListStorageScope('kb2', 'n1'))
    expect(deskWordListStorageScope('', 'n1')).toBe('')
    expect(deskWordListStorageScope('kb1', '')).toBe('')
  })
})
