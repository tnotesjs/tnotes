import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  formatNoteCommitTime,
  noteIndexFromGitPath,
  readGitHeadOid,
  scanNoteLastCommitTimes
} from '../src/gitLastUpdated'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function git(cwd: string, args: string[], env: Record<string, string> = {}): void {
  execFileSync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      ...env
    },
    stdio: 'ignore'
  })
}

describe('gitLastUpdated', () => {
  it('extracts 4-digit note index from note and asset paths', () => {
    expect(noteIndexFromGitPath('notes/0001. 两数之和.md')).toBe('0001')
    expect(noteIndexFromGitPath('notes/0662. 二叉树最大宽度【中等】.md')).toBe('0662')
    expect(noteIndexFromGitPath('assets/0001-diagram.png')).toBe('0001')
    expect(noteIndexFromGitPath('README.md')).toBeNull()
    expect(noteIndexFromGitPath('TOC.md')).toBeNull()
  })

  it('formats unix timestamps as yyyy.MM.dd EEE HH:mm', () => {
    const sample = new Date(2026, 11, 11, 6, 5, 0)
    expect(formatNoteCommitTime(Math.floor(sample.getTime() / 1000))).toBe('2026.12.11 周五 06:05')
    expect(formatNoteCommitTime(0)).toBe('')
  })

  it('scans a git repo in a single streaming pass, tracking renames and assets by note index', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-git-last-'))
    tempDirs.push(dir)
    fs.mkdirSync(path.join(dir, 'notes'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true })

    git(dir, ['init'])
    fs.writeFileSync(path.join(dir, 'notes/0001. 旧标题.md'), '# 1\n')
    fs.writeFileSync(path.join(dir, 'notes/0002. 另一篇.md'), '# 2\n')
    git(dir, ['add', '.'])
    git(dir, ['commit', '-m', 'c1'], {
      GIT_COMMITTER_DATE: '2026-01-01T10:00:00+08:00',
      GIT_AUTHOR_DATE: '2026-01-01T10:00:00+08:00'
    })

    // Rename 0001 and add an asset for 0002 in a later commit
    fs.renameSync(path.join(dir, 'notes/0001. 旧标题.md'), path.join(dir, 'notes/0001. 新标题.md'))
    fs.writeFileSync(path.join(dir, 'assets/0002-cover.png'), 'png')
    git(dir, ['add', '.'])
    git(dir, ['commit', '-m', 'c2'], {
      GIT_COMMITTER_DATE: '2026-02-02T15:30:00+08:00',
      GIT_AUTHOR_DATE: '2026-02-02T15:30:00+08:00'
    })

    const t2 = Math.floor(new Date('2026-02-02T15:30:00+08:00').getTime() / 1000)
    const times = await scanNoteLastCommitTimes(dir)
    expect(times.get('0001')).toBe(t2)
    expect(times.get('0002')).toBe(t2)

    const head = await readGitHeadOid(dir)
    expect(head).toMatch(/^[0-9a-f]{40}$/)
  })

  it('returns an empty map for non-git directories', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnotes-nogit-'))
    tempDirs.push(dir)
    const times = await scanNoteLastCommitTimes(dir)
    expect(times.size).toBe(0)
    expect(await readGitHeadOid(dir)).toBeNull()
  })
})
