import { describe, expect, it } from 'vitest'

import {
  resolveWordImageSrc,
  rewriteWordMarkdownImages,
  shouldKeepImageSrc
} from './wordListImages'

const CANCEL_FILE = 'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/cancel.md'
const CANCEL_IMAGE =
  'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/cancel.webp'
const CUSTOM_FILE = 'https://cdn.example.com/words/cancel.md'
const CUSTOM_IMAGE = 'https://cdn.example.com/words/cancel.webp'
const CDN_IMAGE = 'https://cdn.jsdelivr.net/gh/tnotesjs/en-words@main/cancel.webp'

describe('shouldKeepImageSrc', () => {
  it('keeps http(s), protocol-relative, and data URLs', () => {
    expect(shouldKeepImageSrc(CDN_IMAGE)).toBe(true)
    expect(shouldKeepImageSrc('http://example.com/a.webp')).toBe(true)
    expect(shouldKeepImageSrc('//cdn.example.com/a.webp')).toBe(true)
    expect(shouldKeepImageSrc('data:image/webp;base64,AAAA')).toBe(true)
  })

  it('rewrites relative paths', () => {
    expect(shouldKeepImageSrc('./cancel.webp')).toBe(false)
    expect(shouldKeepImageSrc('cancel.webp')).toBe(false)
    expect(shouldKeepImageSrc('../cancel.webp')).toBe(false)
  })
})

describe('resolveWordImageSrc', () => {
  it('resolves ./file, bare file, and ../ against the word file URL', () => {
    expect(resolveWordImageSrc('./cancel.webp', CANCEL_FILE)).toBe(CANCEL_IMAGE)
    expect(resolveWordImageSrc('cancel.webp', CANCEL_FILE)).toBe(CANCEL_IMAGE)
    expect(resolveWordImageSrc('../cancel.webp', CANCEL_FILE)).toBe(
      'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/cancel.webp'
    )
  })

  it('uses a custom word-file base', () => {
    expect(resolveWordImageSrc('./cancel.webp', CUSTOM_FILE)).toBe(CUSTOM_IMAGE)
  })

  it('leaves absolute and data URLs unchanged', () => {
    expect(resolveWordImageSrc(CDN_IMAGE, CANCEL_FILE)).toBe(CDN_IMAGE)
    expect(resolveWordImageSrc('//cdn.example.com/a.webp', CANCEL_FILE)).toBe(
      '//cdn.example.com/a.webp'
    )
    expect(resolveWordImageSrc('data:image/png;base64,abc', CANCEL_FILE)).toBe(
      'data:image/png;base64,abc'
    )
  })
})

describe('rewriteWordMarkdownImages', () => {
  it('rewrites the cancel.md relative image to the GitHub raw URL', () => {
    expect(rewriteWordMarkdownImages('![](./cancel.webp)\n\n- cancel\n', CANCEL_FILE)).toBe(
      `![](${CANCEL_IMAGE})\n\n- cancel\n`
    )
  })

  it('rewrites bare filenames, titles, and angle-bracket destinations', () => {
    expect(rewriteWordMarkdownImages('![cancel](cancel.webp)', CANCEL_FILE)).toBe(
      `![cancel](${CANCEL_IMAGE})`
    )
    expect(rewriteWordMarkdownImages('![](./cancel.webp "cancel")', CANCEL_FILE)).toBe(
      `![](${CANCEL_IMAGE} "cancel")`
    )
    expect(rewriteWordMarkdownImages('![](<./cancel.webp>)', CANCEL_FILE)).toBe(
      `![](<${CANCEL_IMAGE}>)`
    )
  })

  it('rewrites HTML img src and leaves other attributes alone', () => {
    expect(rewriteWordMarkdownImages('<img src="./cancel.webp" alt="cancel">', CANCEL_FILE)).toBe(
      `<img src="${CANCEL_IMAGE}" alt="cancel">`
    )
    expect(rewriteWordMarkdownImages("<img src='cancel.webp'>", CANCEL_FILE)).toBe(
      `<img src='${CANCEL_IMAGE}'>`
    )
    expect(
      rewriteWordMarkdownImages(
        `<img data-src="./untouched.webp" alt="src='untouched' >" SRC = './cancel.webp'>`,
        CANCEL_FILE
      )
    ).toBe(`<img data-src="./untouched.webp" alt="src='untouched' >" SRC = '${CANCEL_IMAGE}'>`)
  })

  it('changes only actual image destinations, preserving code examples and line endings', () => {
    const markdown = [
      '```md',
      '![](./example.webp)',
      '```',
      '`<img src="./example.webp">`',
      '\\![](./example.webp)',
      '- ![the [word]](./cancel.webp "caption")'
    ].join('\r\n')
    expect(rewriteWordMarkdownImages(markdown, CANCEL_FILE)).toBe(
      markdown.replace('./cancel.webp', CANCEL_IMAGE)
    )
  })

  it('leaves absolute CDN URLs, protocol-relative URLs, and data URLs intact', () => {
    const markdown = [
      `![](${CDN_IMAGE})`,
      '![](//cdn.example.com/cancel.webp)',
      '![](data:image/webp;base64,AAAA)',
      `<img src="${CDN_IMAGE}">`
    ].join('\n')
    expect(rewriteWordMarkdownImages(markdown, CANCEL_FILE)).toBe(markdown)
  })

  it('rewrites relative images against a custom raw base', () => {
    expect(rewriteWordMarkdownImages('![](./cancel.webp)', CUSTOM_FILE)).toBe(
      `![](${CUSTOM_IMAGE})`
    )
  })
})
