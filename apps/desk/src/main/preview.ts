import type { DevServerLock } from '@tnotesjs/ssg'

import { deskLog } from './log'

import type { PreviewStartResult, PreviewStateDto } from '../shared/contracts'

/** Minimal structural type — avoids coupling to a specific vite install copy. */
interface PreviewServerLike {
  close: () => Promise<void>
}

interface PreviewHandle {
  state: PreviewStateDto
  server: PreviewServerLike | null
  external: { lock: DevServerLock; kbId?: string } | null
  stopping: boolean
}

function idle(
  state: Pick<PreviewStateDto, 'knowledgeBaseId' | 'knowledgeBaseName'>
): PreviewStateDto {
  return {
    knowledgeBaseId: state.knowledgeBaseId,
    knowledgeBaseName: state.knowledgeBaseName,
    status: 'idle',
    port: null,
    baseUrl: null,
    error: null
  }
}

/** dirName（0001. 标题）→ 规范路由 `/notes/{n}`。 */
function notePreviewUrl(baseUrl: string, noteDirName?: string): string {
  if (!noteDirName) return baseUrl
  const index = noteDirName.match(/^(\d{1,4})\b/)?.[1]
  if (!index) return `${baseUrl}notes/${encodeURIComponent(noteDirName)}`
  return `${baseUrl}notes/${Number(index)}`
}

/**
 * Embedded preview: runs @tnotesjs/ssg's on-demand Vite SSR in-process.
 * No per-kb package.json / tn:dev script needed.
 */
export class PreviewManager {
  private handles = new Map<string, PreviewHandle>()
  /** 正在启动的 KB：并发点击预览复用同一个 in-flight 启动，避免建出两个 dev server。 */
  private starting = new Map<string, Promise<PreviewStartResult>>()
  private stopping = new Map<string, Promise<PreviewStateDto>>()
  private listener: ((state: PreviewStateDto) => void) | null = null

  onChanged(listener: (state: PreviewStateDto) => void): () => void {
    this.listener = listener
    return () => {
      if (this.listener === listener) this.listener = null
    }
  }

  list(): PreviewStateDto[] {
    return [...this.handles.values()].map((handle) => ({ ...handle.state }))
  }

  async start(
    knowledgeBaseId: string,
    knowledgeBaseName: string,
    repoDir: string,
    noteDirName?: string
  ): Promise<PreviewStartResult> {
    const stopping = this.stopping.get(knowledgeBaseId)
    if (stopping) await stopping
    const existing = this.handles.get(knowledgeBaseId)
    if (existing?.server) {
      return {
        state: { ...existing.state },
        url: existing.state.baseUrl ? notePreviewUrl(existing.state.baseUrl, noteDirName) : null
      }
    }
    const inFlight = this.starting.get(knowledgeBaseId)
    if (inFlight) return await inFlight

    const task = this.beginStart(knowledgeBaseId, knowledgeBaseName, repoDir, noteDirName)
    this.starting.set(knowledgeBaseId, task)
    try {
      return await task
    } finally {
      if (this.starting.get(knowledgeBaseId) === task) this.starting.delete(knowledgeBaseId)
    }
  }

  private async beginStart(
    knowledgeBaseId: string,
    knowledgeBaseName: string,
    repoDir: string,
    noteDirName?: string
  ): Promise<PreviewStartResult> {
    const state: PreviewStateDto = {
      knowledgeBaseId,
      knowledgeBaseName,
      status: 'starting',
      port: null,
      baseUrl: null,
      error: null
    }
    const handle: PreviewHandle = { state, server: null, external: null, stopping: false }
    this.handles.set(knowledgeBaseId, handle)
    this.emit(state)

    try {
      const { createDevServer, isDevServerAlreadyRunningError, resolveConfig } =
        await import('@tnotesjs/ssg')
      const config = await resolveConfig(repoDir)
      let port = config.port
      let baseUrl = `http://localhost:${port}${config.base}`
      try {
        const started = await createDevServer(repoDir)
        handle.server = started
        const address = started.httpServer?.address()
        port = address && typeof address === 'object' ? address.port : config.port
        baseUrl = `http://localhost:${port}${config.base}`
      } catch (error) {
        if (!isDevServerAlreadyRunningError(error)) throw error
        if (!error.url) throw new Error('本知识库的站点预览正在启动，请稍后重试')
        port = error.port
        baseUrl = error.url.replace('127.0.0.1', 'localhost')
        handle.external = { lock: error.lock, kbId: config.kbId }
        deskLog('preview', 'reuse existing', { knowledgeBaseId, port, url: baseUrl })
      }
      handle.state = {
        ...handle.state,
        status: 'ready',
        port,
        baseUrl,
        error: null
      }
      if (!handle.stopping) {
        this.emit(handle.state)
        deskLog('preview', 'started', { knowledgeBaseId, port })
      }
    } catch (error) {
      handle.state = {
        ...handle.state,
        status: 'error',
        error: error instanceof Error ? error.message : String(error)
      }
      if (!handle.stopping) this.emit(handle.state)
      deskLog('preview', 'start failed', handle.state.error)
    }

    // Stop waits for this start to settle and then closes the actual server.
    if (handle.stopping) return { state: idle(handle.state), url: null }
    return {
      state: { ...handle.state },
      url: handle.state.baseUrl ? notePreviewUrl(handle.state.baseUrl, noteDirName) : null
    }
  }

  async stop(knowledgeBaseId: string): Promise<PreviewStateDto> {
    return this.stopPreview(knowledgeBaseId, true)
  }

  async stopAll(): Promise<void> {
    // Changing workspaces or quitting Desk is not an explicit Stop for an
    // independently launched preview.
    await Promise.all([...this.handles.keys()].map((id) => this.stopPreview(id, false)))
  }

  private async stopPreview(
    knowledgeBaseId: string,
    stopExternal: boolean
  ): Promise<PreviewStateDto> {
    const existing = this.stopping.get(knowledgeBaseId)
    if (existing) return existing
    const handle = this.handles.get(knowledgeBaseId)
    if (!handle) {
      return idle({ knowledgeBaseId, knowledgeBaseName: knowledgeBaseId })
    }
    const stopping = this.finishStop(handle, stopExternal)
    this.stopping.set(knowledgeBaseId, stopping)
    try {
      return await stopping
    } finally {
      this.stopping.delete(knowledgeBaseId)
    }
  }

  private async finishStop(handle: PreviewHandle, stopExternal: boolean): Promise<PreviewStateDto> {
    const { knowledgeBaseId } = handle.state
    handle.stopping = true
    try {
      await this.starting.get(knowledgeBaseId)
      if (handle.server) {
        await handle.server.close()
      } else if (stopExternal && handle.external) {
        const { lock, kbId } = handle.external
        const { stopExternalDevServer } = await import('@tnotesjs/ssg')
        await stopExternalDevServer(lock, kbId)
      }
    } catch (error) {
      // Keep the handle so a failed shutdown is visible and can be retried.
      handle.stopping = false
      this.emit(handle.state)
      throw error
    }
    this.handles.delete(knowledgeBaseId)
    const state = idle(handle.state)
    this.emit(state)
    return state
  }

  private emit(state: PreviewStateDto): void {
    this.listener?.({ ...state })
  }
}

export const previewManager = new PreviewManager()
