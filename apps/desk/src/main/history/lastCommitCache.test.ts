import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { clearNoteLastCommitCache, getNoteLastCommitTime } from './lastCommitCache'

function createRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-desk-commit-cache-'))
  execFileSync('git', ['init'], { cwd: dir })
  return dir
}

function commitFile(dir: string, rel: string, content: string, isoDate: string): void {
  const abs = path.join(dir, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content, 'utf8')
  execFileSync('git', ['add', '.'], { cwd: dir })
  execFileSync('git', ['commit', '-m', `update ${rel}`], {
    cwd: dir,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_AUTHOR_DATE: isoDate,
      GIT_COMMITTER_DATE: isoDate
    }
  })
}

const dirs: string[] = []
afterEach(() => {
  clearNoteLastCommitCache()
  while (dirs.length) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true })
  }
})

describe('getNoteLastCommitTime', () => {
  it('caches per HEAD and invalidates after a new commit', async () => {
    const dir = createRepo()
    dirs.push(dir)

    const d1 = '2026-12-10T10:00:00+08:00'
    const d2 = '2026-12-11T12:30:00+08:00'
    commitFile(dir, 'notes/0001. First.md', '# First\n', d1)

    expect(await getNoteLastCommitTime(dir, '0001')).toBe(Math.floor(Date.parse(d1) / 1000))
    expect(await getNoteLastCommitTime(dir, '0002')).toBeNull()

    // New commit changes HEAD -> cache refreshes automatically.
    commitFile(dir, 'notes/0002. Second.md', '# Second\n', d2)
    expect(await getNoteLastCommitTime(dir, '0002')).toBe(Math.floor(Date.parse(d2) / 1000))
    expect(await getNoteLastCommitTime(dir, '0001')).toBe(Math.floor(Date.parse(d1) / 1000))
  })

  it('returns null for a non-git directory', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-desk-nogit-'))
    dirs.push(dir)
    expect(await getNoteLastCommitTime(dir, '0001')).toBeNull()
  })
})
