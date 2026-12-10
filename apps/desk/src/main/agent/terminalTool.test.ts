import { describe, expect, it, vi } from 'vitest'

import { runAgentTerminalCommand, type AgentTerminalHost } from './terminalTool'

import type { TerminalDataEvent, TerminalSessionDto } from '../../shared/contracts'

function fakeSession(overrides: Partial<TerminalSessionDto> = {}): TerminalSessionDto {
  return {
    id: 'term-1',
    generation: 1,
    knowledgeBaseId: 'kb-1',
    knowledgeBaseName: 'test',
    title: 'test',
    cwd: '/tmp/test',
    shell: '/bin/zsh',
    status: 'running',
    pid: 1234,
    cols: 80,
    rows: 24,
    exitCode: null,
    exitSignal: null,
    error: null,
    createdAt: Date.now(),
    ...overrides
  }
}

function createFakeHost(initial: TerminalSessionDto[] = []): {
  host: AgentTerminalHost
  writes: Array<{ sessionId: string; data: string; generation: number }>
  emitData: (event: TerminalDataEvent) => void
  createSpy: ReturnType<typeof vi.fn>
} {
  const sessions = [...initial]
  const observers = new Set<(event: TerminalDataEvent) => void>()
  const writes: Array<{ sessionId: string; data: string; generation: number }> = []
  const createSpy = vi.fn((input) => {
    const created = fakeSession({
      id: `term-${sessions.length + 1}`,
      knowledgeBaseId: input.knowledgeBaseId,
      knowledgeBaseName: input.knowledgeBaseName,
      cwd: input.cwd
    })
    sessions.push(created)
    return created
  })

  const emitData = (event: TerminalDataEvent): void => {
    for (const listener of observers) listener(event)
  }

  const host: AgentTerminalHost = {
    list: () => sessions,
    create: createSpy,
    write: (sessionId, data, generation) => {
      writes.push({ sessionId, data, generation })
      const tokenMatch = /__TN_DONE_([a-f0-9]+):/.exec(data)
      if (!tokenMatch) return
      const token = tokenMatch[1]
      const exitCode = data.includes('exit 2') ? 2 : 0
      queueMicrotask(() => {
        emitData({
          sessionId,
          generation,
          data: `\x1b[32mhello from desk terminal\x1b[0m\r\n__TN_DONE_${token}:${exitCode}__\r\n`,
          bytes: 64
        })
      })
    },
    observeData: (listener) => {
      observers.add(listener)
      return () => observers.delete(listener)
    }
  }

  return { host, writes, emitData, createSpy }
}

describe('runAgentTerminalCommand', () => {
  it('reuses an existing running terminal for the knowledge base and captures clean output', async () => {
    const { host, writes, createSpy } = createFakeHost([fakeSession()])
    const result = await runAgentTerminalCommand({
      command: 'echo hello',
      knowledgeBaseId: 'kb-1',
      knowledgeBaseName: 'test',
      cwd: '/tmp/test',
      signal: new AbortController().signal,
      manager: host,
      initDelayMs: 0
    })

    expect(createSpy).not.toHaveBeenCalled()
    expect(writes).toHaveLength(1)
    expect(writes[0]?.sessionId).toBe('term-1')
    expect(writes[0]?.data).toContain('echo hello')
    expect(result.ok).toBe(true)
    expect(result.detail).toContain('hello from desk terminal')
    expect(result.detail).not.toContain('\x1b[')
    expect(result.detail).not.toContain('__TN_DONE_')
  })

  it('creates a terminal session when none is running for the knowledge base', async () => {
    const { host, createSpy } = createFakeHost([])
    const result = await runAgentTerminalCommand({
      command: 'pwd',
      knowledgeBaseId: 'kb-2',
      knowledgeBaseName: 'demo',
      cwd: '/tmp/demo',
      signal: new AbortController().signal,
      manager: host,
      initDelayMs: 0
    })

    expect(createSpy).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(true)
  })

  it('reports non-zero exit codes as ok: false with output detail', async () => {
    const { host } = createFakeHost([fakeSession()])
    const result = await runAgentTerminalCommand({
      command: 'exit 2',
      knowledgeBaseId: 'kb-1',
      knowledgeBaseName: 'test',
      cwd: '/tmp/test',
      signal: new AbortController().signal,
      manager: host,
      initDelayMs: 0
    })

    expect(result.ok).toBe(false)
    expect(result.summary).toContain('退出码 2')
  })
})
