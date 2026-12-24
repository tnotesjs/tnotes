/** Split a word note on standalone `---` lines. Empty pages are kept only when nothing else remains. */
export function splitWordPages(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const pages: string[] = []
  let current: string[] = []

  for (const line of lines) {
    if (line.trim() === '---') {
      pages.push(current.join('\n'))
      current = []
      continue
    }
    current.push(line)
  }
  pages.push(current.join('\n'))

  const meaningful = pages.filter((page) => page.trim())
  return meaningful.length ? meaningful : ['']
}
