import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

import { WorkspaceManager } from './workspaceManager'

it('creates Desk knowledge bases with CommonMark spacing unless opted in later', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desk-create-kb-'))
  const manager = new WorkspaceManager()
  try {
    await manager.setWorkspace(root, false)
    const folderName = 'default-spacing'
    const { knowledgeBaseId, overview } = await manager.createKnowledgeBase({ folderName })

    const config = JSON.parse(await readFile(join(root, folderName, 'tnotes.json'), 'utf8'))
    expect(config.markdown?.lineBreaks).toBeUndefined()
    expect(overview.knowledgeBases.find((kb) => kb.id === knowledgeBaseId)?.lineBreaks).toBe(
      'commonmark'
    )
  } finally {
    await manager.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
