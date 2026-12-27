import MiniSearch from 'minisearch'
import { describe, expect, it } from 'vitest'

import { formatSearchText, normalizeSearchTerm, tokenizeSearch } from '../src/client/search'

const flattened = (parts: ReturnType<typeof formatSearchText>) =>
  parts.map(({ text }) => text).join('')

describe('site search result text', () => {
  it('centres the snippet on a body match past the first 120 characters', () => {
    const body = `${'前文。'.repeat(70)}关联条目 Git-Notes 0027，附有使用说明。${'后文。'.repeat(70)}`
    const parts = formatSearchText(body, { '0027': ['text'] }, 'text')
    expect(parts.filter(({ hit }) => hit)).toEqual([{ text: '0027', hit: true }])
    expect(flattened(parts)).toMatch(/^….*关联条目 Git-Notes 0027，附有使用说明。.*…$/)
    expect(flattened(parts).length).toBeLessThanOrEqual(122)
  })

  it.each(['moto', 'motocycle'])('highlights the indexed term for a query of %s', (query) => {
    const title = 'Motorcycle Basics'
    const index = new MiniSearch({
      fields: ['title'],
      tokenize: tokenizeSearch,
      processTerm: normalizeSearchTerm
    })
    index.add({ id: 1, title })
    const [result] = index.search(query, { prefix: true, fuzzy: 0.2 })
    expect(result).toBeDefined()
    expect(formatSearchText(title, result?.match, 'title')).toEqual([
      { text: 'Motorcycle', hit: true },
      { text: ' Basics', hit: false }
    ])
  })

  it('uses original offsets and joins adjacent Chinese hits', () => {
    const text = 'İstanbul 学习手册'
    const match = { 'i\u0307stanbul': ['title'], 学: ['title'], 习: ['title'] }
    expect(formatSearchText(text, match, 'title')).toEqual([
      { text: 'İstanbul', hit: true },
      { text: ' ', hit: false },
      { text: '学习', hit: true },
      { text: '手册', hit: false }
    ])
  })

  it('does not highlight a body term merely because the title or heading matched', () => {
    const text = '学习资料和参考文档'
    expect(formatSearchText(text, { 学: ['title'], 习: ['headings'] }, 'text')).toEqual([
      { text, hit: false }
    ])
  })

  it('keeps emoji intact at either edge of the excerpt', () => {
    const leading = '甲'.repeat(141) + '😀' + '中'.repeat(39) + '0027，' + '乙'.repeat(100)
    expect(flattened(formatSearchText(leading, { '0027': ['text'] }, 'text'))).toMatch(/^…😀/)
    const trailing = '甲'.repeat(119) + '😀更多内容'
    expect(flattened(formatSearchText(trailing, undefined, 'text'))).toBe('甲'.repeat(119) + '…')
    expect(formatSearchText('', undefined, 'text')).toEqual([])
  })
})
