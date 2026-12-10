import type { AgentToolResult } from './chat'

export interface WebSearchItem {
  title: string
  url: string
  snippet: string
}

export interface WebSearchOptions {
  limit?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

const DEFAULT_LIMIT = 5
const MAX_LIMIT = 10
const REQUEST_TIMEOUT_MS = 12_000

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

/** Bing 有时会把目标 URL 编码在 `/ck/a?...&u=a1<base64url>` 里，尽量还原出真实地址。 */
export function unwrapBingUrl(rawUrl: string): string {
  const decoded = decodeHtmlEntities(rawUrl).trim()
  try {
    const parsed = new URL(decoded)
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.startsWith('/ck/a')) {
      const u = parsed.searchParams.get('u')
      if (u && u.startsWith('a1')) {
        const b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/')
        const real = Buffer.from(b64, 'base64').toString('utf8')
        if (/^https?:\/\//i.test(real)) return real
      }
    }
  } catch {
    /* keep original */
  }
  return decoded
}

export function parseBingHtml(html: string, limit: number): WebSearchItem[] {
  const items: WebSearchItem[] = []
  const blocks = html.split(/<li[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>/i).slice(1)
  for (const block of blocks) {
    if (items.length >= limit) break
    const end = block.indexOf('</li>')
    const chunk = end >= 0 ? block.slice(0, end) : block
    const titleMatch = /<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk)
    if (!titleMatch) continue
    const url = unwrapBingUrl(titleMatch[1]!)
    const title = stripTags(titleMatch[2]!)
    if (!title || !/^https?:\/\//i.test(url)) continue
    const snippetMatch = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(chunk)
    const snippet = snippetMatch ? stripTags(snippetMatch[1]!) : ''
    items.push({ title, url, snippet })
  }
  return items
}

export function parseDuckDuckGoHtml(html: string, limit: number): WebSearchItem[] {
  const items: WebSearchItem[] = []
  const blocks = html.split(/<div[^>]*class="[^"]*\bresult\b[^"]*"[^>]*>/i).slice(1)
  for (const block of blocks) {
    if (items.length >= limit) break
    const titleMatch =
      /<a[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block)
    if (!titleMatch) continue
    let url = decodeHtmlEntities(titleMatch[1]!).trim()
    try {
      const parsed = new URL(url, 'https://html.duckduckgo.com')
      const uddg = parsed.searchParams.get('uddg')
      if (uddg && /^https?:\/\//i.test(uddg)) url = uddg
    } catch {
      /* keep original */
    }
    const title = stripTags(titleMatch[2]!)
    if (!title || !/^https?:\/\//i.test(url)) continue
    const snippetMatch =
      /<[^>]*class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(block)
    const snippet = snippetMatch ? stripTags(snippetMatch[1]!) : ''
    items.push({ title, url, snippet })
  }
  return items
}

async function fetchHtml(
  url: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal
): Promise<string> {
  const controller = new AbortController()
  const onAbort = (): void => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchImpl(url, { headers: HEADERS, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.text()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export async function webSearch(
  query: string,
  options: WebSearchOptions = {}
): Promise<WebSearchItem[]> {
  const trimmed = query.trim()
  if (!trimmed) return []
  const limit = Math.max(
    1,
    Math.min(MAX_LIMIT, Math.trunc(options.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT)
  )
  const fetchImpl = options.fetchImpl ?? fetch

  const providers: Array<{ url: string; parse: (html: string, limit: number) => WebSearchItem[] }> =
    [
      {
        url: `https://www.bing.com/search?q=${encodeURIComponent(trimmed)}`,
        parse: parseBingHtml
      },
      {
        url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`,
        parse: parseDuckDuckGoHtml
      }
    ]

  let lastError: unknown = null
  for (const provider of providers) {
    if (options.signal?.aborted) throw new Error('已停止')
    try {
      const html = await fetchHtml(provider.url, fetchImpl, options.signal)
      const items = provider.parse(html, limit)
      if (items.length > 0) return items
    } catch (error) {
      lastError = error
    }
  }
  if (lastError) throw lastError
  return []
}

export async function runAgentWebSearch(
  args: Record<string, unknown>,
  signal?: AbortSignal,
  fetchImpl?: typeof fetch
): Promise<AgentToolResult> {
  const query = String(args.query ?? '').trim()
  if (!query) return { ok: false, summary: '搜索关键词不能为空', detail: '' }
  const limit = typeof args.limit === 'number' ? args.limit : DEFAULT_LIMIT
  try {
    const items = await webSearch(query, { limit, signal, fetchImpl })
    if (items.length === 0) {
      return {
        ok: true,
        summary: `联网搜索「${query}」没有找到结果`,
        detail: `没有找到与「${query}」相关的网页结果。`
      }
    }
    const detail = items
      .map((item, idx) =>
        [
          `${idx + 1}. ${item.title}`,
          `   URL: ${item.url}`,
          item.snippet ? `   ${item.snippet}` : ''
        ]
          .filter(Boolean)
          .join('\n')
      )
      .join('\n\n')
    return {
      ok: true,
      summary: `联网搜索「${query}」找到 ${items.length} 条结果`,
      detail
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      summary: `联网搜索失败：${message}`,
      detail: ''
    }
  }
}
