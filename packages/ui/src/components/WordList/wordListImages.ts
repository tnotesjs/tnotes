/**
 * Rewrite relative image URLs in en-words markdown so they resolve against the
 * word file's raw URL rather than the current note page.
 *
 * WordList injects `marked.parse()` HTML into the note page, so `./cancel.webp`
 * would otherwise request `{note-origin}/cancel.webp`.
 */

const SCHEME_OR_PROTOCOL_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

/** http(s), protocol-relative, data, and other schemes stay as written. */
export function shouldKeepImageSrc(src: string): boolean {
  const value = src.trim()
  if (!value) return true
  return SCHEME_OR_PROTOCOL_RELATIVE.test(value)
}

export function resolveWordImageSrc(src: string, wordFileUrl: string): string {
  if (shouldKeepImageSrc(src)) return src
  const value = src.trim()
  try {
    return new URL(value, wordFileUrl).href
  } catch {
    return src
  }
}

function rewriteHtmlImgSrc(markdown: string, wordFileUrl: string): string {
  return markdown.replace(/<img\b[^>]*>/gi, (tag) =>
    tag.replace(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i, (attr, dbl, sgl, bare) => {
      const raw = (dbl ?? sgl ?? bare) as string
      const rewritten = resolveWordImageSrc(raw, wordFileUrl)
      if (rewritten === raw) return attr
      if (dbl !== undefined) return `src="${rewritten}"`
      if (sgl !== undefined) return `src='${rewritten}'`
      return `src=${rewritten}`
    })
  )
}

function findClosingBracket(source: string, openIndex: number): number {
  for (let i = openIndex + 1; i < source.length; i++) {
    if (source[i] === '\\') {
      i++
      continue
    }
    if (source[i] === ']') return i
  }
  return -1
}

function parseMarkdownDestination(
  source: string,
  openParen: number
): { url: string; urlStart: number; urlEnd: number; end: number } | null {
  let i = openParen + 1
  while (i < source.length && /\s/.test(source[i]!)) i++
  if (i >= source.length) return null

  let urlStart = i
  let urlEnd: number
  if (source[i] === '<') {
    const close = source.indexOf('>', i + 1)
    if (close < 0) return null
    urlStart = i + 1
    urlEnd = close
    i = close + 1
  } else {
    while (i < source.length && source[i] !== ')' && !/\s/.test(source[i]!)) i++
    urlEnd = i
  }

  while (i < source.length && source[i] !== ')') i++
  if (source[i] !== ')') return null
  return {
    url: source.slice(urlStart, urlEnd),
    urlStart,
    urlEnd,
    end: i + 1
  }
}

function rewriteMarkdownImages(markdown: string, wordFileUrl: string): string {
  let i = 0
  let out = ''
  while (i < markdown.length) {
    const start = markdown.indexOf('![', i)
    if (start < 0) {
      out += markdown.slice(i)
      break
    }
    out += markdown.slice(i, start)
    const altEnd = findClosingBracket(markdown, start + 1)
    if (altEnd < 0 || markdown[altEnd + 1] !== '(') {
      out += markdown[start]
      i = start + 1
      continue
    }
    const dest = parseMarkdownDestination(markdown, altEnd + 1)
    if (!dest) {
      out += markdown[start]
      i = start + 1
      continue
    }
    const rewritten = resolveWordImageSrc(dest.url, wordFileUrl)
    out += markdown.slice(start, dest.urlStart) + rewritten + markdown.slice(dest.urlEnd, dest.end)
    i = dest.end
  }
  return out
}

/**
 * Rewrite markdown image destinations and HTML `<img src>` values that are
 * relative to `wordFileUrl` (the fetched `{slug}.md` raw URL).
 */
export function rewriteWordMarkdownImages(markdown: string, wordFileUrl: string): string {
  return rewriteMarkdownImages(rewriteHtmlImgSrc(markdown, wordFileUrl), wordFileUrl)
}
