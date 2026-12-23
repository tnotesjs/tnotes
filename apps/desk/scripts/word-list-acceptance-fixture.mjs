import { createFixture } from './e2e-lib.mjs'

const RAW = 'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/'
const thoseImage = `${RAW}those.webp`
const blotchImages = [
  'https://cdn.jsdelivr.net/gh/tnotesjs/imgs@main/2025-06-15-08-58-28.png',
  'https://cdn.jsdelivr.net/gh/tnotesjs/imgs@main/2025-06-15-08-58-51.png'
]

const words = (count) =>
  Array.from({ length: count }, (_, i) =>
    i === 0 ? 'review-tall' : `review-${String(i + 1).padStart(3, '0')}`
  )
const small = ['review-short', 'review-medium', 'review-tall']
const repeated = ['to', 'have', 'to']
const block = (items) => `<WordList :words="[${items.map((word) => `'${word}'`).join(', ')}]" />`

const cases = [
  [
    '固定工具栏',
    '点开 review-tall，分别滚动词卡详情与整篇笔记，观察头部和详情右上角的复制按钮。',
    [words(24)]
  ],
  ['左拖吸附收起', '点开任意词，滚动词表并记住位置，再向左拖分栏柄。', [words(32)]],
  [
    '居中切换单词',
    '从第一个 to 开始，悬停头部后向前切到最后一个 to，再向后回到开头；顺着切词时别跳过 have 或重复的 to。',
    [repeated]
  ],
  ['词汇专注模式', '点开 review-medium，收起左栏后继续用方向键切词，再展开词表。', [small]],
  ['展开词表图标', '点开词卡，收起及展开词表，查看头部图标和词名的位置。', [small]],
  [
    '复制词条与图片地址',
    '分别复制 those 和 blotch，粘贴到目录中的「06 粘贴区（辅助）」。',
    [['those', 'blotch']]
  ],
  [
    '浅深主题下的选中高亮',
    '点开任意词，在设置里切换浅色和深色主题，查看同一行的复选框边框。',
    [words(20)]
  ],
  ['关闭图标和行为', '点开任意词，再用右上角的线条叉号关闭详情。', [small]],
  ['词名移到固定头部', '点开 those：词名应在头部中央，图片前不另占一行。', [['those', 'to']]],
  [
    '头部缩窄时逐步隐藏控件',
    '点开词卡后拖宽左栏或缩窄编辑区；在专注模式下也可缩窄编辑区。',
    [small]
  ],
  [
    '打开详情前后词表高度不变',
    '先看清第 20 个词，再点开任意词，比较开关详情前后的高度。',
    [words(20)]
  ],
  [
    '词表与详情取较高一侧',
    '第一组分别试短、中、长详情。第二组有 100 个词，点开最后一词，按右键再按左键，确认会回到首词再回到末词，且当前项始终可见。',
    [small, words(100)]
  ],
  [
    '方向键只切换当前词表的单词',
    '两组各点中间一词，分别按方向键或空格。最后点本行正文，再试方向键。',
    [
      ['review-001', 'review-002', 'review-003'],
      ['review-004', 'review-005', 'review-006']
    ]
  ]
]

export const acceptanceNotes = cases.map(([name, instructions, groups], index) => {
  const number = String(index + 1).padStart(2, '0')
  const title = `${number} ${name}`
  return {
    index: String(index + 1).padStart(4, '0'),
    title,
    body: `## ${title}\n\n${instructions}\n\n${groups.map(block).join('\n\n')}\n${
      index === 0
        ? Array.from({ length: 28 }, (_, line) => `正文滚动参照 ${line + 1}。`).join('\n\n')
        : ''
    }\n`
  }
})

export function createWordListAcceptanceFixture() {
  const notes = [...acceptanceNotes]
  notes.splice(6, 0, {
    index: '0014',
    title: '06 粘贴区（辅助）',
    body: '## 06 粘贴区\n\n请在此空行粘贴复制的词条。\n\n'
  })
  const fixture = createFixture('word-list-acceptance', { kbName: 'TNotes.WordList验收', notes })
  fixture.writeProfileConfig({ theme: 'light', noteOutline: 'hidden', showFootprints: false })
  return fixture
}

const localImage =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="520"><rect width="240" height="520" fill="#e1efff"/><text x="20" y="52" fill="#223955" font-size="18">WordList 词卡</text></svg>'
  )
const shortDetail = '<div>短释义</div>'
const mediumDetail = '<div style="height: 267px">约十行高的释义样例</div>'
const tallDetail = `![词卡配图](${localImage})\n\n${Array.from(
  { length: 20 },
  (_, i) => `释义和例句 ${i + 1}。`
).join('\n\n')}`

export const clipboardSamples = {
  those: '![](./those.webp)\n\n- those\n  - 释义：那些\n',
  blotch: `- blotch\n  - 释义：斑点\n  - ![图 0](${blotchImages[0]})\n  - ![图 1](${blotchImages[1]})\n`
}

export const expectedClipboard = {
  those: clipboardSamples.those.replace('./those.webp', thoseImage),
  blotch: clipboardSamples.blotch
}

export async function routeAcceptanceWords(page, { mockRealWords = false } = {}) {
  await page.route(`${RAW}*.md`, async (route) => {
    const word = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop()).slice(
      0,
      -3
    )
    let body
    if (word === 'review-short') body = shortDetail
    else if (word === 'review-medium') body = mediumDetail
    else if (word === 'review-tall') body = tallDetail
    else if (word.startsWith('review-')) body = `- ${word}\n  - 释义样例`
    else if (mockRealWords) body = clipboardSamples[word] ?? `- ${word}\n  - 释义样例`
    if (!body) return route.continue()
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'text/plain; charset=utf-8',
      body
    })
  })

  if (mockRealWords) {
    for (const url of [thoseImage, ...blotchImages]) {
      await page.route(url, (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="#ccc"/></svg>'
        })
      )
    }
  }
}
