/** @vitest-environment happy-dom */

import { createApp, h, nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import PageOutlineToggle from './PageOutlineToggle.vue'
import { outlineRows, usePageOutline } from './pageOutline'

const headings = [
  { id: 'parent', level: 2 },
  { id: 'child', level: 4 },
  { id: 'leaf', level: 6 },
  { id: 'sibling', level: 4 },
  { id: 'section', level: 2 }
]

describe('page outline fold', () => {
  it('uses the heading hierarchy and counts skipped Markdown levels only once', () => {
    expect(outlineRows(headings).map(({ depth, hasChildren }) => [depth, hasChildren])).toEqual([
      [1, true],
      [2, true],
      [3, false],
      [2, false],
      [1, false]
    ])
    expect(outlineRows([{ id: 'only', level: 6 }])[0]?.depth).toBe(1)
  })

  it('starts expanded and can collapse one item or the whole outline', async () => {
    const current = ref(headings)
    const host = document.createElement('div')
    const app = createApp({
      setup() {
        const { visibleRows, collapsed, allCollapsed, toggle, toggleAll, visibleActiveId } =
          usePageOutline(() => current.value)
        return () => [
          h(PageOutlineToggle, {
            allCollapsed: allCollapsed.value,
            onToggle: toggleAll
          }),
          h(
            'ul',
            visibleRows.value.map(({ heading }) =>
              h(
                'li',
                {
                  'data-id': heading.id,
                  'data-current': heading.id === visibleActiveId('leaf'),
                  onClick: () => toggle(heading.id)
                },
                heading.id
              )
            )
          ),
          h('span', { 'data-collapsed': [...collapsed.value].join(',') })
        ]
      }
    })
    app.mount(host)
    try {
      await nextTick()
      expect(host.querySelector('button')?.getAttribute('title')).toBe('全部折叠')
      expect(host.querySelectorAll('li')).toHaveLength(5)
      expect(host.querySelector('[data-current="true"]')?.textContent).toBe('leaf')

      host.querySelector<HTMLButtonElement>('button')!.click()
      await nextTick()
      expect(host.querySelector('button')?.getAttribute('title')).toBe('全部展开')
      expect([...host.querySelectorAll('li')].map((node) => node.textContent)).toEqual([
        'parent',
        'section'
      ])

      host.querySelector<HTMLButtonElement>('button')!.click()
      await nextTick()
      host.querySelector<HTMLElement>('[data-id="parent"]')!.click()
      await nextTick()
      expect(host.querySelector('button')?.getAttribute('title')).toBe('全部折叠')
      expect([...host.querySelectorAll('li')].map((node) => node.textContent)).toEqual([
        'parent',
        'section'
      ])
    } finally {
      app.unmount()
    }
  })
})
