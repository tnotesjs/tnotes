import { describe, expect, it, vi } from 'vitest'

import { parseBingHtml, parseDuckDuckGoHtml, runAgentWebSearch, unwrapBingUrl } from './webSearch'

describe('webSearch', () => {
  it('parses Bing HTML results and unwraps base64 redirect URLs', () => {
    const target = 'https://example.com/docs/intro'
    const encoded = `a1${Buffer.from(target, 'utf8').toString('base64url')}`
    expect(unwrapBingUrl(`https://www.bing.com/ck/a?u=${encoded}`)).toBe(target)

    const html = `
      <ol id="b_results">
        <li class="b_algo">
          <h2><a href="https://www.bing.com/ck/a?u=${encoded}">TypeScript &amp; <b>Docs</b></a></h2>
          <div class="b_caption"><p>Official TypeScript handbook &amp; notes.</p></div>
        </li>
      </ol>
    `
    expect(parseBingHtml(html, 5)).toEqual([
      {
        title: 'TypeScript & Docs',
        url: target,
        snippet: 'Official TypeScript handbook & notes.'
      }
    ])
  })

  it('falls back to DuckDuckGo HTML when Bing fails', async () => {
    const ddgHtml = `
      <div class="result">
        <a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fvuejs.org%2F">Vue.js</a>
        <a class="result__snippet">The Progressive JavaScript Framework</a>
      </div>
    `
    expect(parseDuckDuckGoHtml(ddgHtml, 5)).toEqual([
      {
        title: 'Vue.js',
        url: 'https://vuejs.org/',
        snippet: 'The Progressive JavaScript Framework'
      }
    ])

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(new Response(ddgHtml, { status: 200 }))

    const result = await runAgentWebSearch({ query: 'Vue.js', limit: 3 }, undefined, fetchImpl)
    expect(result.ok).toBe(true)
    expect(result.summary).toContain('找到 1 条结果')
    expect(result.detail).toContain('Vue.js')
    expect(result.detail).toContain('https://vuejs.org/')
  })
})
