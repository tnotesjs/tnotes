import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'

import { tnotesMarkdown } from './language'

function topLevel(doc: string): Array<{ name: string; text: string }> {
  const state = EditorState.create({ doc, extensions: [tnotesMarkdown()] })
  const tree = ensureSyntaxTree(state, doc.length, 5000)
  if (!tree) throw new Error('parse timeout')
  const nodes: Array<{ name: string; text: string }> = []
  const cursor = tree.cursor()
  if (!cursor.firstChild()) return nodes
  do {
    nodes.push({ name: cursor.name, text: doc.slice(cursor.from, cursor.to) })
  } while (cursor.nextSibling())
  return nodes
}

function names(doc: string, nodeName: string): string[] {
  const state = EditorState.create({ doc, extensions: [tnotesMarkdown()] })
  const tree = ensureSyntaxTree(state, doc.length, 5000)!
  const found: string[] = []
  tree.iterate({
    enter(node) {
      if (node.name === nodeName) found.push(doc.slice(node.from, node.to))
    }
  })
  return found
}

describe('tnotesMarkdown', () => {
  it('parses frontmatter only at document start', () => {
    const doc = '---\ntitle: 闭包\n---\n\n# 闭包\n\n正文\n'
    expect(topLevel(doc).map((node) => node.name)).toEqual([
      'Frontmatter',
      'ATXHeading1',
      'Paragraph'
    ])
    expect(topLevel(doc)[0].text).toBe('---\ntitle: 闭包\n---')
  })

  it('treats an unclosed leading --- as a thematic break', () => {
    expect(topLevel('---\n\n正文\n')[0].name).toBe('HorizontalRule')
  })

  it('parses callouts as open / close lines around normal markdown', () => {
    const doc = [
      ':::: tip 外层',
      '外层正文',
      '::: warning 内层',
      '内层',
      ':::',
      '```md',
      ':::',
      '```',
      '::::',
      '',
      '后续段落'
    ].join('\n')
    // 提示块是复合块，正文按普通 Markdown 解析；容器里的开启行不嵌套
    const nodes = topLevel(doc)
    expect(nodes.map((node) => node.name)).toEqual(['Callout', 'Paragraph'])
    expect(nodes[0].text.endsWith('::::')).toBe(true)
    expect(names(doc, 'CalloutOpen')).toEqual(['::: warning 内层'])
  })

  it('closes a callout at the first long-enough ::: line, even inside an open fence', () => {
    const doc = '::: tip\n正文\n```js\nconst a = 1\n:::\n后文\n'
    const nodes = topLevel(doc)
    expect(nodes.map((node) => node.name)).toEqual(['Callout', 'Paragraph'])
    expect(nodes[0].text.endsWith(':::')).toBe(true)
  })

  it('lets callout fence lines interrupt a paragraph', () => {
    expect(topLevel('::: tip\n正文\n:::\n后文\n').map((node) => node.name)).toEqual([
      'Callout',
      'Paragraph'
    ])
  })

  it('parses code-group containers as one block', () => {
    const doc = '::: code-group\n```js [a.js]\na\n```\n```js [b.js]\nb\n```\n:::\n'
    expect(topLevel(doc).map((node) => node.name)).toEqual(['Container'])
    expect(names(doc, 'ContainerInfo')).toEqual(['code-group'])
  })

  it('parses block and inline math', () => {
    const doc = '$$\na^2+b^2\n$$\n\n' + String.raw`价格 $5，公式 $x^2$ 和 \(\frac{a}{b}\)`
    expect(topLevel(doc)[0].name).toBe('BlockMath')
    expect(names(doc, 'InlineMath')).toEqual(['$x^2$', String.raw`\(\frac{a}{b}\)`])
    expect(names(doc, 'MathMark')).toEqual(['$$', '$$', '$', '$', '\\(', '\\)'])
    expect(names(doc, 'MathContent').slice(1)).toEqual(['x^2', String.raw`\frac{a}{b}`])
  })

  it('does not parse currency, escaped delimiters, inline code, or fenced code as math', () => {
    const doc = [
      String.raw`价格 $5—$10，转义 \$x\$、\\(x\\)，行内代码 ` + '`$x$ \\(x\\)`',
      '',
      '```text',
      String.raw`$x$ \(x\)`,
      '```',
      '',
      String.raw`没闭合的 \(x 后仍然有 \(\text{a}\)`
    ].join('\n')
    expect(names(doc, 'InlineMath')).toEqual([String.raw`\(\text{a}\)`])
    expect(names(doc, 'InlineCode')).toEqual(['`$x$ \\(x\\)`'])
    expect(names(doc, 'CodeText')).toEqual([String.raw`$x$ \(x\)`])
    expect(names('正文 $$x^2$$ 和 $$x$', 'InlineMath')).toEqual([])
  })

  it('keeps the formula of a single-line block math', () => {
    const doc = '$$\\frac{a}{b} \\geq c$$\n\n$$\n\\frac{a}{b} \\geq c\n$$\n'
    expect(topLevel(doc).map((node) => node.name)).toEqual(['BlockMath', 'BlockMath'])
    expect(names(doc, 'MathContent').map((text) => text.trim())).toEqual([
      '\\frac{a}{b} \\geq c',
      '\\frac{a}{b} \\geq c'
    ])
  })

  it('parses single-line and multiline \\[ ... \\] block math', () => {
    const doc = '\\[\\frac{a}{b} \\geq c\\]\n\n\\[\n\\sum_{i=1}^{n} i\n\\]\n'
    expect(topLevel(doc).map((node) => node.name)).toEqual(['BlockMath', 'BlockMath'])
    expect(names(doc, 'MathContent').map((text) => text.trim())).toEqual([
      '\\frac{a}{b} \\geq c',
      '\\sum_{i=1}^{n} i'
    ])
  })

  it('parses a standalone Vue component as its own block', () => {
    const doc = ['介绍。', '', `<NotesTable :ids="['0028', '0014', '0002']" />`, '', '后文'].join(
      '\n'
    )
    expect(topLevel(doc).map((node) => node.name)).toEqual([
      'Paragraph',
      'ComponentBlock',
      'Paragraph'
    ])
    expect(topLevel(doc)[1].text).toBe(`<NotesTable :ids="['0028', '0014', '0002']" />`)
  })

  it('parses a multiline WordList as one component block', () => {
    const doc = ['<WordList :words="[', "'闭包',", ']" />', '', '后文'].join('\n')
    expect(topLevel(doc).map((node) => node.name)).toEqual(['ComponentBlock', 'Paragraph'])
  })

  it('parses the WordList note sample without swallowing the following heading', () => {
    const doc = [
      '最终效果如下：',
      '',
      '<WordList :words="[',
      "'cancel',",
      ']" />',
      '',
      '### 1.3. 词典数据源'
    ].join('\n')
    expect(topLevel(doc).map((node) => node.name)).toEqual([
      'Paragraph',
      'ComponentBlock',
      'ATXHeading3'
    ])
  })

  it('keeps GFM tables, task lists and strikethrough', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n\n- [ ] 待办\n\n~~删~~\n'
    expect(topLevel(doc).map((node) => node.name)).toEqual(['Table', 'BulletList', 'Paragraph'])
    expect(names(doc, 'TaskMarker')).toEqual(['[ ]'])
    expect(names(doc, 'Strikethrough')).toEqual(['~~删~~'])
  })

  it('leaves ==text== as plain text', () => {
    expect(names('前 ==重点== 后\n', 'Highlight')).toEqual([])
    expect(names('前 ==重点== 后\n', 'Paragraph').join('')).toContain('==重点==')
  })
})
