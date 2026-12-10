import { randomBytes } from 'node:crypto'

import type { TerminalDataEvent, TerminalSessionDto } from '../../shared/contracts'
import type { TerminalCreateInput } from '../terminalManager'
import type { AgentToolResult } from './chat'

const DEFAULT_TIMEOUT_MS = 30_000
const MAX_TIMEOUT_MS = 120_000
const MAX_DETAIL_CHARS = 12_000

/** 去掉常见 ANSI 控制序列（颜色、光标移动、OSC 标题等），让模型读到干净文本。 */
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

export interface AgentTerminalHost {
  list(): TerminalSessionDto[]
  create(input: TerminalCreateInput): TerminalSessionDto
  write(sessionId: string, data: string, generation: number): void
  observeData(listener: (event: TerminalDataEvent) => void): () => void
}

export interface RunAgentTerminalCommandInput {
  command: string
  knowledgeBaseId: string
  knowledgeBaseName: string
  cwd: string
  timeoutMs?: number
  signal: AbortSignal
  manager: AgentTerminalHost
  platform?: NodeJS.Platform
  /** 新建 shell 后等待初始提示符的毫秒数；测试可传 0。 */
  initDelayMs?: number
}

function clampTimeout(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_TIMEOUT_MS
  return Math.max(1_000, Math.min(MAX_TIMEOUT_MS, Math.trunc(value)))
}

function buildWrappedCommand(
  command: string,
  token: string,
  platform: NodeJS.Platform,
  shell: string
): string {
  if (platform === 'win32') {
    if (/cmd(?:\.exe)?$/i.test(shell)) {
      return `${command} & echo __TN_DONE_${token}:%ERRORLEVEL%__\r`
    }
    return `${command}; Write-Output "__TN_DONE_${token}:$LASTEXITCODE__"\r`
  }
  return `${command}; printf '\\n__TN_DONE_${token}:%d__\\n' $?\r`
}

function extractOutput(
  raw: string,
  token: string,
  command: string
): {
  output: string
  exitCode: number | null
} {
  const clean = stripAnsi(raw)
  const markerRe = new RegExp(`__TN_DONE_${token}:(\\d+)__`)
  const match = markerRe.exec(clean)
  const exitCode = match ? Number(match[1]) : null
  const body = match ? clean.slice(0, match.index) : clean
  const lines = body.split('\n')
  // 去掉 PTY 回显出来的命令行本身
  while (lines.length > 0) {
    const first = lines[0]!.trim()
    if (!first || first.includes(`__TN_DONE_${token}`) || first.endsWith(command.trim())) {
      lines.shift()
      continue
    }
    break
  }
  const trimmed = lines.join('\n').trim()
  return {
    output:
      trimmed.length > MAX_DETAIL_CHARS
        ? `${trimmed.slice(0, MAX_DETAIL_CHARS)}\n…（输出过长，已截断，完整内容请查看底部终端）`
        : trimmed,
    exitCode
  }
}

export async function runAgentTerminalCommand(
  input: RunAgentTerminalCommandInput
): Promise<AgentToolResult> {
  const command = input.command.trim()
  if (!command) return { ok: false, summary: '命令不能为空', detail: '' }
  if (input.signal.aborted) return { ok: false, summary: '已停止', detail: '' }

  const platform = input.platform ?? process.platform
  const timeoutMs = clampTimeout(input.timeoutMs)

  let session = input.manager
    .list()
    .find((item) => item.status === 'running' && item.knowledgeBaseId === input.knowledgeBaseId)
  let createdNew = false
  if (!session) {
    session = input.manager.create({
      knowledgeBaseId: input.knowledgeBaseId,
      knowledgeBaseName: input.knowledgeBaseName,
      cwd: input.cwd
    })
    createdNew = true
  }

  const initDelayMs = input.initDelayMs ?? (createdNew ? 250 : 0)
  if (initDelayMs > 0) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, initDelayMs)
      input.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true }
      )
    })
    if (input.signal.aborted) return { ok: false, summary: '已停止', detail: '' }
  }

  const token = randomBytes(6).toString('hex')
  const markerRe = new RegExp(`__TN_DONE_${token}:(\\d+)__`)
  const wrapped = buildWrappedCommand(command, token, platform, session.shell)

  let buffer = ''
  return new Promise<AgentToolResult>((resolve) => {
    let settled = false
    const finish = (result: AgentToolResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      offData()
      input.signal.removeEventListener('abort', onAbort)
      resolve(result)
    }

    const offData = input.manager.observeData((event) => {
      if (event.sessionId !== session!.id || event.generation !== session!.generation) return
      buffer += event.data
      if (markerRe.test(stripAnsi(buffer))) {
        const { output, exitCode } = extractOutput(buffer, token, command)
        const code = exitCode ?? 0
        finish({
          ok: code === 0,
          summary: code === 0 ? `终端执行完成：${command}` : `终端命令退出码 ${code}：${command}`,
          detail: output || `（命令已执行，退出码 ${code}，无标准输出）`
        })
      }
    })

    const timer = setTimeout(() => {
      const { output } = extractOutput(buffer, token, command)
      finish({
        ok: false,
        summary: `终端命令超时（${Math.round(timeoutMs / 1000)} 秒）：${command}`,
        detail: output || '命令仍在底部终端运行，可在终端面板查看后续输出。'
      })
    }, timeoutMs)

    const onAbort = (): void => {
      finish({ ok: false, summary: '已停止', detail: '' })
    }
    input.signal.addEventListener('abort', onAbort, { once: true })

    try {
      input.manager.write(session!.id, wrapped, session!.generation)
    } catch (error) {
      finish({
        ok: false,
        summary: error instanceof Error ? error.message : '写入终端失败',
        detail: ''
      })
    }
  })
}
