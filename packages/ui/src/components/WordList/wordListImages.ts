/**
 * Rewrite relative image URLs in en-words markdown so they resolve against the
 * word file's raw URL rather than the current note page.
 *
 * WordList uses the result for both rendering and copying, so `./cancel.webp`
 * never resolves against the current or pasted-into note.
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
  return markdown.replace(/<img\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi, (tag) =>
    tag.replace(
      /(\s+[\w:-]+\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
      (attr, prefix: string, dbl, sgl, bare) => {
        if (!/^\s+src\s*=/i.test(prefix)) return attr
        const raw = (dbl ?? sgl ?? bare) as string
        const rewritten = resolveWordImageSrc(raw, wordFileUrl)
        if (rewritten === raw) return attr
        if (dbl !== undefined) return `${prefix}"${rewritten}"`
        if (sgl !== undefined) return `${prefix}'${rewritten}'`
        return `${prefix}${rewritten}`
      }
    )
  )
}

function isEscaped(source: string, index: number): boolean {
  let backslashes = 0
  for (let i = index - 1; source[i] === '\\'; i--) backslashes++
  return backslashes % 2 !== 0
}

function findClosingBracket(source: string, openIndex: number): number {
  let depth = 1
  for (let i = openIndex + 1; i < source.length; i++) {
    if (source[i] === '\\') {
      i++
      continue
    }
    if (source[i] === '[') depth++
    if (source[i] === ']' && --depth === 0) return i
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
    let depth = 0
    for (; i < source.length && !/\s/.test(source[i]!); i++) {
      if (source[i] === '(') depth++
      if (source[i] === ')' && depth-- === 0) break
    }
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
    if (isEscaped(markdown, start)) {
      out += markdown[start]
      i = start + 1
      continue
    }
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
  // Keep literal image examples in fenced and inline code intact when copying the source.
  const codeStarts = /^ {0,3}(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)|`+/gm
  const rewrite = (source: string): string =>
    rewriteMarkdownImages(rewriteHtmlImgSrc(source, wordFileUrl), wordFileUrl)
  let from = 0
  let result = ''
  for (let match = codeStarts.exec(markdown); match; match = codeStarts.exec(markdown)) {
    const start = match.index
    if (isEscaped(markdown, start)) continue
    const fence = match[1]
    let end = -1
    if (fence) {
      const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*\\r?$`, 'gm')
      closing.lastIndex = codeStarts.lastIndex
      end = closing.exec(markdown) ? closing.lastIndex : markdown.length
    } else {
      const closing = /`+/g
      closing.lastIndex = codeStarts.lastIndex
      for (let run = closing.exec(markdown); run; run = closing.exec(markdown)) {
        if (/\r?\n[ \t]*\r?\n/.test(markdown.slice(codeStarts.lastIndex, run.index))) break
        if (run[0].length === match[0].length) {
          end = closing.lastIndex
          break
        }
      }
    }
    if (end < 0) continue
    result += rewrite(markdown.slice(from, start)) + markdown.slice(start, end)
    from = codeStarts.lastIndex = end
  }
  return result + rewrite(markdown.slice(from))
}
