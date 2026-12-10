import { spawn } from 'node:child_process'

const COMMIT_PREFIX = '__TN_CT__'
const NOTE_INDEX_PATTERN = /^(\d{4})[.\s-]/
const ASSET_OWNER_PATTERN = /^(\d{4})-/
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

/**
 * 从仓库相对路径识别所属笔记的四位编号（与 Desk 历史面板规则一致）：
 * - `notes/0001. xxx.md`（含同编号的旧文件名）
 * - `assets/0001-xxx.png`（同编号资源）
 */
export function noteIndexFromGitPath(relPath: string): string | null {
  const normalized = relPath.replace(/\\/g, '/')
  if (normalized.startsWith('notes/')) {
    const base = normalized.slice('notes/'.length)
    if (base.includes('/')) return null
    return NOTE_INDEX_PATTERN.exec(base)?.[1] ?? null
  }
  if (normalized.startsWith('assets/')) {
    const base = normalized.slice('assets/'.length)
    if (base.includes('/')) return null
    return ASSET_OWNER_PATTERN.exec(base)?.[1] ?? null
  }
  return null
}

/**
 * 格式化笔记最近一次 commit 时间：`yyyy.MM.dd EEE HH:mm`（本地时区）。
 */
export function formatNoteCommitTime(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return ''
  const date = new Date(unixSeconds * 1000)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (value: number): string => String(value).padStart(2, '0')
  const year = date.getFullYear()
  const month = pad(date.getMonth() + 1)
  const day = pad(date.getDate())
  const weekday = WEEKDAYS[date.getDay()] ?? ''
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())
  return `${year}.${month}.${day} ${weekday} ${hours}:${minutes}`
}

export interface ScanNoteLastCommitTimesOptions {
  gitExecutable?: string
  env?: NodeJS.ProcessEnv
}

/**
 * 整库单次流式扫描 `git log`，返回每篇笔记（按四位编号）最近一次相关 commit 的
 * committer 时间（Unix 秒）。
 *
 * - 只启一次 `git log`，不按笔记逐篇调用；
 * - 流式按 NUL（`-z`）切分读取 stdout，避免 `execFile` 的 `maxBuffer` 溢出，
 *   适配 `TNotes.leetcode` 等数千篇笔记的大体量知识库；
 * - 非 Git 仓库或尚无提交时返回空 Map，不抛错。
 */
export async function scanNoteLastCommitTimes(
  repoRoot: string,
  options: ScanNoteLastCommitTimesOptions = {}
): Promise<Map<string, number>> {
  const result = new Map<string, number>()

  await new Promise<void>((resolve) => {
    let child
    try {
      child = spawn(
        options.gitExecutable ?? 'git',
        [
          '-c',
          'core.quotepath=false',
          'log',
          `--format=${COMMIT_PREFIX}%ct`,
          '--name-only',
          '--no-renames',
          '-z',
          '--',
          'notes',
          'assets'
        ],
        {
          cwd: repoRoot,
          env: {
            ...process.env,
            ...options.env,
            GIT_TERMINAL_PROMPT: '0',
            LC_ALL: 'C'
          },
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true
        }
      )
    } catch {
      resolve()
      return
    }

    let currentTime = 0
    let remainder = ''

    const consumeToken = (raw: string): void => {
      const token = raw.replace(/^[\r\n]+/, '')
      if (!token) return
      if (token.startsWith(COMMIT_PREFIX)) {
        const parsed = Number(token.slice(COMMIT_PREFIX.length))
        currentTime = Number.isFinite(parsed) && parsed > 0 ? parsed : 0
        return
      }
      if (currentTime <= 0) return
      const index = noteIndexFromGitPath(token)
      if (index && !result.has(index)) {
        result.set(index, currentTime)
      }
    }

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      const text = remainder + chunk
      const parts = text.split('\0')
      remainder = parts.pop() ?? ''
      for (const part of parts) consumeToken(part)
    })

    child.on('error', () => resolve())
    child.on('close', (code) => {
      if (remainder) consumeToken(remainder)
      if (code !== 0) result.clear()
      resolve()
    })
  })

  return result
}

/**
 * 读取仓库当前 `HEAD` OID（用于运行时缓存校验）；非仓库或无提交返回 null。
 */
export async function readGitHeadOid(
  repoRoot: string,
  options: ScanNoteLastCommitTimesOptions = {}
): Promise<string | null> {
  return await new Promise<string | null>((resolve) => {
    let child
    try {
      child = spawn(options.gitExecutable ?? 'git', ['rev-parse', '--verify', 'HEAD'], {
        cwd: repoRoot,
        env: {
          ...process.env,
          ...options.env,
          GIT_TERMINAL_PROMPT: '0',
          LC_ALL: 'C'
        },
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      })
    } catch {
      resolve(null)
      return
    }
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      output += chunk
    })
    child.on('error', () => resolve(null))
    child.on('close', (code) => {
      const oid = output.trim()
      resolve(code === 0 && /^[0-9a-f]{40}$/i.test(oid) ? oid : null)
    })
  })
}
