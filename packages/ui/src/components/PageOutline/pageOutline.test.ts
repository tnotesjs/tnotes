/** @vitest-environment happy-dom */

import { createApp, h, nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import PageOutlineDepth from './PageOutlineDepth.vue'
import { outlineRows, usePageOutline } from './pageOutline'

const headings = [
  { id: 'parent', level: 2 },
  { id: 'child', level: 4 },
  { id: 'leaf', level: 6 },
  { id: 'sibling', level: 4 },
  { id: 'section', level: 2 }
]

describe('page outline depth', () => {
  it('uses the heading hierarchy and counts skipped Markdown levels only once', () => {
    expect(outlineRows(headings).map(({ depth }) => depth)).toEqual([1, 2, 3, 2, 1])
    expect(outlineRows([{ id: 'only', level: 6 }])[0]?.depth).toBe(1)
  })

  it('restores a saved limit and preserves it when navigating to and from a shorter outline', async () => {
    const key = 'outline-page-navigation'
    localStorage.setItem(key, '2')
    const current = ref(headings)
    const host = document.createElement('div')
    const mirrorHost = document.createElement('div')
    function render() {
      const { depth, maxDepth, visibleRows, setDepth, visibleActiveId } = usePageOutline(
        () => current.value,
        key
      )
      return () => [
        h(PageOutlineDepth, {
          depth: depth.value,
          maxDepth: maxDepth.value,
          onChange: setDepth
        }),
        h(
          'ul',
          visibleRows.value.map(({ heading }) =>
            h('li', { 'data-current': heading.id === visibleActiveId('leaf') }, heading.id)
          )
        )
      ]
    }
    const harness = { setup: render }
    const app = createApp(harness)
    const mirror = createApp(harness)
    app.mount(host)
    mirror.mount(mirrorHost)
    try {
      await nextTick()
      expect(host.querySelector('select')?.value).toBe('2')
      expect(host.querySelector('[data-current="true"]')?.textContent).toBe('child')
      expect(host.querySelectorAll('li')).toHaveLength(4)

      current.value = [headings[0]!]
      await nextTick()
      expect(host.querySelector('select')).toBeNull()
      current.value = headings
      await nextTick()
      expect(host.querySelector('select')?.value).toBe('2')

      const select = host.querySelector('select')!
      select.value = '1'
      select.dispatchEvent(new Event('change'))
      await nextTick()
      expect(localStorage.getItem(key)).toBe('1')
      expect(host.querySelector('[data-current="true"]')?.textContent).toBe('parent')
      expect(mirrorHost.querySelector('select')?.value).toBe('1')
      expect(mirrorHost.querySelectorAll('li')).toHaveLength(2)
    } finally {
      app.unmount()
      mirror.unmount()
      localStorage.removeItem(key)
    }
  })
})
