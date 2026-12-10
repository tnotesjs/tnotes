import { contextBridge, ipcRenderer } from 'electron'

import { IPC_CHANNELS } from '../shared/contracts'

import type {
  AppSettings,
  AskpassPromptDto,
  AttachmentCopyImageResult,
  AttachmentExportImageResult,
  AttachmentPushLocalResult,
  AttachmentReleaseLocalResult,
  McpServerStatusDto,
  SelectionClearRequest,
  SelectionReportRequest,
  SelectionStatus,
  ActiveNoteClearRequest,
  ActiveNoteReportRequest,
  PinClearRequest,
  PinDiskRevalidateRequest,
  PinnedContextDto,
  PinnedContextState,
  PinSelectionRequest,
  PinValidateRequest,
  AttachmentWriteLocalRequest,
  AttachmentWriteLocalResult,
  ExcalidrawDerivedRefDto,
  KbFilesListResultDto,
  KbReadmeDto,
  KbTextFileDto,
  KbDemoEntryDto,
  SidebarExtrasDto,
  ExcalidrawDocumentDto,
  ExcalidrawDocumentRefDto,
  ExcalidrawSourceProbeDto,
  HistoryAssetDto,
  HistoryListResultDto,
  HistoryApplyResultDto,
  HistoryNoteDto,
  HistoryRestorePlanDto,
  HistorySnapshotDto,
  ImageSettingsValidateResult,
  ImageOptimizePreviewResult,
  AgentEvent,
  AgentAttachmentSaveRequest,
  AgentImageRef,
  AgentListedModel,
  AgentProviderKind,
  AgentKeyStatus,
  AgentStoredChat,
  AgentToolCallRequest,
  AgentToolResult,
  AgentTurnRequest,
  AgentTurnResult,
  ImageTokenStatus,
  ImageUploadResult,
  GitOperationResult,
  GitRepositoryStateDto,
  BootstrapPayload,
  DeleteCommitResultDto,
  DeletePreviewDto,
  DeleteTargetDto,
  DeskApi,
  DeskResult,
  ExternalNoteChangeEvent,
  KbBuildResult,
  KnowledgeBaseDetail,
  KnowledgeBaseCreateRequest,
  KnowledgeBaseCreateResult,
  KnowledgeBaseSettingsDto,
  AssetKbSummaryDto,
  AssetScanProgressDto,
  AssetScanReportDto,
  AssetJournalDto,
  AssetOperationPlanDto,
  AssetOperationResultDto,
  AssetOptimizePreviewDto,
  AssetGateQueryEvent,
  AssetPrepareApplyEvent,
  AssetAppliedEvent,
  AssetApplySettledEvent,
  KbStructureRequest,
  KbStructureResult,
  NoteCreateManyRequest,
  NoteCreateManyResult,
  NoteCreateRequest,
  NoteDocumentDto,
  NotesTableResolveRequest,
  NotesTableResolveResult,
  NoteMutationDto,
  NoteReindexRequest,
  NoteRenameRequest,
  NoteSaveRequest,
  NoteUpdateConfigRequest,
  PreviewStartResult,
  PreviewStateDto,
  BackgroundFailureDto,
  CommandTaskClaimRequest,
  CommandTaskDto,
  CommandTaskLogEvent,
  CommandTaskStage,
  TerminalCreateRequest,
  TerminalDataEvent,
  TerminalOpenAtEvent,
  TerminalSessionDto,
  RecoveryDeleteRequest,
  RecoveryWriteRequest,
  SearchResultDto,
  TabShortcutCommand,
  TabCloseChoice,
  ContextMenuAction,
  KnowledgeSidebarMenuChoice,
  KnowledgeSidebarMenuRequest,
  NavigatorSidebarMenuAction,
  NavigatorSidebarMenuRequest,
  TocCreateGroupRequest,
  TocDeleteRequest,
  TocMoveRequest,
  TocRenameGroupRequest,
  UpdateStatusDto,
  WebOpenRequestedEvent,
  WebTabState,
  WorkspaceSession,
  WorkspaceOverview
} from '../shared/contracts'

function invoke<T>(channel: string, input?: unknown): Promise<DeskResult<T>> {
  return ipcRenderer.invoke(channel, input) as Promise<DeskResult<T>>
}

const api: DeskApi = {
  bootstrap: () => invoke<BootstrapPayload>(IPC_CHANNELS.bootstrap),
  app: {
    closeWindow: () => invoke<void>(IPC_CHANNELS.windowClose),
    toggleDevTools: () => invoke<void>(IPC_CHANNELS.windowToggleDevTools),
    onBeforeClose: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC_CHANNELS.appBeforeClose, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.appBeforeClose, listener)
    },
    onDeskOpen: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        target: { knowledgeBaseId: string; noteUuid: string }
      ): void => callback(target)
      ipcRenderer.on(IPC_CHANNELS.deskOpen, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.deskOpen, listener)
    },
    confirmCloseReady: (proceed) => invoke<void>(IPC_CHANNELS.appCloseReady, { proceed }),
    confirmTabClose: (titles) => invoke<TabCloseChoice>(IPC_CHANNELS.tabConfirmClose, titles),
    showContextMenu: (request) =>
      invoke<ContextMenuAction | null>(IPC_CHANNELS.contextMenuShow, request),
    showKnowledgeSidebarMenu: (request: KnowledgeSidebarMenuRequest) =>
      invoke<KnowledgeSidebarMenuChoice | null>(IPC_CHANNELS.knowledgeSidebarMenuShow, request),
    showNavigatorSidebarMenu: (request: NavigatorSidebarMenuRequest) =>
      invoke<NavigatorSidebarMenuAction | null>(IPC_CHANNELS.navigatorSidebarMenuShow, request),
    onTabShortcut: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, command: TabShortcutCommand): void =>
        callback(command)
      ipcRenderer.on(IPC_CHANNELS.tabShortcut, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.tabShortcut, listener)
    }
  },
  updates: {
    status: () => invoke<UpdateStatusDto>(IPC_CHANNELS.updateStatus),
    check: () => invoke<UpdateStatusDto>(IPC_CHANNELS.updateCheck),
    openReleasePage: () => invoke<void>(IPC_CHANNELS.updateOpenRelease),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatusDto): void =>
        callback(status)
      ipcRenderer.on(IPC_CHANNELS.updateChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.updateChanged, listener)
    }
  },
  workspace: {
    choose: () => invoke<WorkspaceOverview>(IPC_CHANNELS.workspaceChoose),
    set: (path) => invoke<WorkspaceOverview>(IPC_CHANNELS.workspaceSet, path),
    refresh: () => invoke<WorkspaceOverview>(IPC_CHANNELS.workspaceRefresh),
    reveal: () => invoke<void>(IPC_CHANNELS.workspaceReveal),
    revealKnowledgeBase: (knowledgeBaseId) =>
      invoke<void>(IPC_CHANNELS.workspaceRevealKnowledgeBase, knowledgeBaseId),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, overview: WorkspaceOverview): void =>
        callback(overview)
      ipcRenderer.on(IPC_CHANNELS.workspaceChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.workspaceChanged, listener)
    }
  },
  settings: {
    update: (next) => invoke<AppSettings>(IPC_CHANNELS.settingsUpdate, next),
    export: () => invoke<void>(IPC_CHANNELS.settingsExport),
    import: () => invoke<AppSettings>(IPC_CHANNELS.settingsImport),
    reset: () => invoke<AppSettings>(IPC_CHANNELS.settingsReset),
    readRaw: () => invoke<string>(IPC_CHANNELS.settingsReadRaw),
    writeRaw: (json) => invoke<AppSettings>(IPC_CHANNELS.settingsWriteRaw, json),
    imageTokenStatus: () => invoke<ImageTokenStatus>(IPC_CHANNELS.imageTokenStatus),
    updateImageToken: (request) => invoke<ImageTokenStatus>(IPC_CHANNELS.imageTokenUpdate, request),
    validateImageSettings: (request) =>
      invoke<ImageSettingsValidateResult>(IPC_CHANNELS.imageSettingsValidate, request),
    previewOptimizeImage: (request) =>
      invoke<ImageOptimizePreviewResult>(IPC_CHANNELS.imageOptimizePreview, request)
  },
  knowledgeBases: {
    create: (request: KnowledgeBaseCreateRequest) =>
      invoke<KnowledgeBaseCreateResult>(IPC_CHANNELS.knowledgeBaseCreate, request),
    read: (knowledgeBaseId) =>
      invoke<KnowledgeBaseDetail>(IPC_CHANNELS.knowledgeBaseRead, knowledgeBaseId),
    readSettings: (knowledgeBaseId) =>
      invoke<KnowledgeBaseSettingsDto>(IPC_CHANNELS.knowledgeBaseReadSettings, knowledgeBaseId),
    writeSettings: (request) =>
      invoke<KnowledgeBaseDetail>(IPC_CHANNELS.knowledgeBaseWriteSettings, request),
    writeIcon: (request) =>
      invoke<KnowledgeBaseDetail>(IPC_CHANNELS.knowledgeBaseWriteIcon, request),
    revealIcon: (knowledgeBaseId) =>
      invoke<void>(IPC_CHANNELS.knowledgeBaseRevealIcon, knowledgeBaseId),
    onOpenSettingsRequested: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, knowledgeBaseId: string): void =>
        callback(knowledgeBaseId)
      ipcRenderer.on(IPC_CHANNELS.kbOpenSettingsRequested, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.kbOpenSettingsRequested, listener)
    },
    onOpenAssetsRequested: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, knowledgeBaseId: string): void =>
        callback(knowledgeBaseId)
      ipcRenderer.on(IPC_CHANNELS.kbOpenAssetsRequested, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.kbOpenAssetsRequested, listener)
    },
    onPinToggleRequested: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, knowledgeBaseId: string): void =>
        callback(knowledgeBaseId)
      ipcRenderer.on(IPC_CHANNELS.kbPinToggleRequested, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.kbPinToggleRequested, listener)
    }
  },
  kbFiles: {
    list: (request) => invoke<KbFilesListResultDto>(IPC_CHANNELS.kbFilesList, request),
    read: (request) => invoke<KbTextFileDto>(IPC_CHANNELS.kbFilesRead, request)
  },
  sidebar: {
    extras: (request) => invoke<SidebarExtrasDto>(IPC_CHANNELS.sidebarExtras, request)
  },
  demos: {
    list: (request) => invoke<KbDemoEntryDto[]>(IPC_CHANNELS.demosList, request)
  },
  kbReadme: {
    read: (request) => invoke<KbReadmeDto>(IPC_CHANNELS.kbReadmeRead, request),
    write: (request) => invoke<KbReadmeDto>(IPC_CHANNELS.kbReadmeWrite, request)
  },
  excalidraw: {
    create: (request) => invoke<ExcalidrawDocumentRefDto>(IPC_CHANNELS.excalidrawCreate, request),
    read: (request) => invoke<ExcalidrawDocumentDto>(IPC_CHANNELS.excalidrawRead, request),
    write: (request) => invoke<ExcalidrawDocumentRefDto>(IPC_CHANNELS.excalidrawWrite, request),
    copy: (request) => invoke<ExcalidrawDocumentRefDto>(IPC_CHANNELS.excalidrawCopy, request),
    writeDerived: (request) =>
      invoke<ExcalidrawDerivedRefDto>(IPC_CHANNELS.excalidrawWriteDerived, request),
    sourceForDerived: (request) =>
      invoke<ExcalidrawSourceProbeDto>(IPC_CHANNELS.excalidrawSourceForDerived, request)
  },
  history: {
    list: (request) => invoke<HistoryListResultDto>(IPC_CHANNELS.historyList, request),
    snapshot: (request) => invoke<HistorySnapshotDto>(IPC_CHANNELS.historySnapshot, request),
    readNote: (request) => invoke<HistoryNoteDto>(IPC_CHANNELS.historyReadNote, request),
    readAsset: (request) => invoke<HistoryAssetDto>(IPC_CHANNELS.historyReadAsset, request),
    plan: (request) => invoke<HistoryRestorePlanDto>(IPC_CHANNELS.historyPlan, request),
    apply: (request) => invoke<HistoryApplyResultDto>(IPC_CHANNELS.historyApply, request)
  },
  assets: {
    scan: (knowledgeBaseId, generation) =>
      invoke<AssetScanReportDto>(IPC_CHANNELS.assetsScan, { knowledgeBaseId, generation }),
    cancel: (knowledgeBaseId) => invoke<void>(IPC_CHANNELS.assetsScanCancel, knowledgeBaseId),
    summaries: () => invoke<AssetKbSummaryDto[]>(IPC_CHANNELS.assetsSummaries),
    planRename: (knowledgeBaseId, fromRelPath, toRelPath, generation) =>
      invoke<AssetOperationPlanDto>(IPC_CHANNELS.assetsPlanRename, {
        knowledgeBaseId,
        fromRelPath,
        toRelPath,
        generation
      }),
    planRecycle: (knowledgeBaseId, relPaths, generation, options) =>
      invoke<AssetOperationPlanDto>(IPC_CHANNELS.assetsPlanRecycle, {
        knowledgeBaseId,
        relPaths,
        generation,
        targeted: options?.targeted
      }),
    planMerge: (knowledgeBaseId, keepRelPath, dropRelPaths, generation) =>
      invoke<AssetOperationPlanDto>(IPC_CHANNELS.assetsPlanMerge, {
        knowledgeBaseId,
        keepRelPath,
        dropRelPaths,
        generation
      }),
    previewOptimize: (knowledgeBaseId, relPaths, options, generation) =>
      invoke<AssetOptimizePreviewDto>(IPC_CHANNELS.assetsPreviewOptimize, {
        knowledgeBaseId,
        relPaths,
        options,
        generation
      }),
    planOptimize: (knowledgeBaseId, relPaths, options, generation) =>
      invoke<AssetOperationPlanDto>(IPC_CHANNELS.assetsPlanOptimize, {
        knowledgeBaseId,
        relPaths,
        options,
        generation
      }),
    apply: (knowledgeBaseId, planId) =>
      invoke<AssetOperationResultDto>(IPC_CHANNELS.assetsApply, { knowledgeBaseId, planId }),
    restore: (knowledgeBaseId, planId) =>
      invoke<AssetOperationResultDto>(IPC_CHANNELS.assetsRestore, { knowledgeBaseId, planId }),
    history: (knowledgeBaseId) =>
      invoke<AssetJournalDto[]>(IPC_CHANNELS.assetsHistory, knowledgeBaseId),
    onScanProgress: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: AssetScanProgressDto): void =>
        callback(progress)
      ipcRenderer.on(IPC_CHANNELS.assetsScanProgress, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.assetsScanProgress, listener)
    },
    onGateQuery: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: AssetGateQueryEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.assetsGateQuery, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.assetsGateQuery, listener)
    },
    replyGate: (requestId, knowledgeBaseId, snapshot) => {
      ipcRenderer.send(IPC_CHANNELS.assetsGateReply, { requestId, knowledgeBaseId, snapshot })
    },
    onPrepareApply: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: AssetPrepareApplyEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.assetsPrepareApply, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.assetsPrepareApply, listener)
    },
    onApplied: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: AssetAppliedEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.assetsApplied, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.assetsApplied, listener)
    },
    onApplySettled: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: AssetApplySettledEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.assetsApplySettled, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.assetsApplySettled, listener)
    }
  },
  notes: {
    read: (knowledgeBaseId, noteUuid) =>
      invoke<NoteDocumentDto>(IPC_CHANNELS.noteRead, {
        knowledgeBaseId,
        noteUuid
      }),
    resolveTable: (request: NotesTableResolveRequest) =>
      invoke<NotesTableResolveResult>(IPC_CHANNELS.noteResolveTable, request),
    save: (request: NoteSaveRequest) => invoke<NoteMutationDto>(IPC_CHANNELS.noteSave, request),
    create: (request: NoteCreateRequest) =>
      invoke<NoteMutationDto>(IPC_CHANNELS.noteCreate, request),
    createMany: (request: NoteCreateManyRequest) =>
      invoke<NoteCreateManyResult>(IPC_CHANNELS.noteCreateMany, request),
    structure: (request: KbStructureRequest) =>
      invoke<KbStructureResult>(IPC_CHANNELS.noteStructure, request),
    rename: (request: NoteRenameRequest) =>
      invoke<NoteMutationDto>(IPC_CHANNELS.noteRename, request),
    reindex: (request: NoteReindexRequest) =>
      invoke<NoteMutationDto>(IPC_CHANNELS.noteReindex, request),
    updateConfig: (request: NoteUpdateConfigRequest) =>
      invoke<NoteMutationDto>(IPC_CHANNELS.noteUpdateConfig, request),
    copyPath: (knowledgeBaseId, noteUuid) =>
      invoke<string>(IPC_CHANNELS.noteCopyPath, { knowledgeBaseId, noteUuid }),
    revealInFileManager: (knowledgeBaseId, noteUuid) =>
      invoke<void>(IPC_CHANNELS.noteRevealInFileManager, { knowledgeBaseId, noteUuid }),
    lastCommitTime: (knowledgeBaseId, noteIndex) =>
      invoke<number | null>(IPC_CHANNELS.noteLastCommitTime, { knowledgeBaseId, noteIndex }),
    onExternalChanged: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: ExternalNoteChangeEvent
      ): void => callback(payload)
      ipcRenderer.on(IPC_CHANNELS.noteExternalChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.noteExternalChanged, listener)
    }
  },
  attachments: {
    writeLocal: (request: AttachmentWriteLocalRequest) =>
      invoke<AttachmentWriteLocalResult>(IPC_CHANNELS.attachmentWriteLocal, request),
    uploadImage: (request) =>
      invoke<ImageUploadResult>(IPC_CHANNELS.attachmentUploadImage, request),
    pullRemote: (request) =>
      invoke<AttachmentWriteLocalResult>(IPC_CHANNELS.attachmentPullRemote, request),
    pushLocal: (request) =>
      invoke<AttachmentPushLocalResult>(IPC_CHANNELS.attachmentPushLocal, request),
    releaseLocal: (request) =>
      invoke<AttachmentReleaseLocalResult>(IPC_CHANNELS.attachmentReleaseLocal, request),
    copyImage: (request) =>
      invoke<AttachmentCopyImageResult>(IPC_CHANNELS.attachmentCopyImage, request),
    exportImage: (request) =>
      invoke<AttachmentExportImageResult>(IPC_CHANNELS.attachmentExportImage, request)
  },
  build: (knowledgeBaseId) => invoke<KbBuildResult>(IPC_CHANNELS.kbBuild, knowledgeBaseId),
  search: (request) => invoke<SearchResultDto[]>(IPC_CHANNELS.searchQuery, request),
  git: {
    list: () => invoke<GitRepositoryStateDto[]>(IPC_CHANNELS.gitList),
    refresh: (knowledgeBaseId) =>
      invoke<GitRepositoryStateDto[]>(IPC_CHANNELS.gitRefresh, knowledgeBaseId),
    setFocus: (knowledgeBaseId) => invoke<null>(IPC_CHANNELS.gitFocus, knowledgeBaseId),
    fetch: (knowledgeBaseId, taskId, run) =>
      invoke<GitOperationResult>(IPC_CHANNELS.gitFetch, { knowledgeBaseId, taskId, run }),
    pull: (knowledgeBaseId, taskId, run) =>
      invoke<GitOperationResult>(IPC_CHANNELS.gitPull, { knowledgeBaseId, taskId, run }),
    publish: (knowledgeBaseId, taskId, run) =>
      invoke<GitOperationResult>(IPC_CHANNELS.gitPublish, { knowledgeBaseId, taskId, run }),
    onStateChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: GitRepositoryStateDto): void =>
        callback(state)
      ipcRenderer.on(IPC_CHANNELS.gitStateChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.gitStateChanged, listener)
    }
  },
  ide: {
    showKnowledgeBaseMenu: (knowledgeBaseId) =>
      invoke<void>(IPC_CHANNELS.ideShowKnowledgeBaseMenu, knowledgeBaseId),
    showNoteMenu: (knowledgeBaseId, noteUuid) =>
      invoke<void>(IPC_CHANNELS.ideShowNoteMenu, { knowledgeBaseId, noteUuid }),
    showFileMenu: (knowledgeBaseId, path) =>
      invoke<void>(IPC_CHANNELS.ideShowFileMenu, { knowledgeBaseId, path }),
    openKnowledgeBase: (knowledgeBaseId) =>
      invoke<void>(IPC_CHANNELS.ideOpenKnowledgeBase, knowledgeBaseId),
    openNote: (knowledgeBaseId, noteUuid) =>
      invoke<void>(IPC_CHANNELS.ideOpenNote, { knowledgeBaseId, noteUuid }),
    openDemo: (request) => invoke<void>(IPC_CHANNELS.ideOpenDemo, request)
  },
  toc: {
    move: (request: TocMoveRequest) => invoke<KnowledgeBaseDetail>(IPC_CHANNELS.tocMove, request),
    createGroup: (request: TocCreateGroupRequest) =>
      invoke<KnowledgeBaseDetail>(IPC_CHANNELS.tocCreateGroup, request),
    renameGroup: (request: TocRenameGroupRequest) =>
      invoke<KnowledgeBaseDetail>(IPC_CHANNELS.tocRenameGroup, request),
    previewDelete: (knowledgeBaseId, entry: DeleteTargetDto) =>
      invoke<DeletePreviewDto>(IPC_CHANNELS.tocPreviewDelete, {
        knowledgeBaseId,
        entry
      }),
    delete: (request: TocDeleteRequest) =>
      invoke<KnowledgeBaseDetail>(IPC_CHANNELS.tocDelete, request),
    commitBeforeDelete: (request) =>
      invoke<DeleteCommitResultDto>(IPC_CHANNELS.tocCommitBeforeDelete, request)
  },
  session: {
    read: () => invoke<WorkspaceSession | null>(IPC_CHANNELS.sessionRead),
    save: (session) => invoke<void>(IPC_CHANNELS.sessionSave, session)
  },
  recovery: {
    write: (request: RecoveryWriteRequest) => invoke<void>(IPC_CHANNELS.recoveryWrite, request),
    delete: (request: RecoveryDeleteRequest) => invoke<void>(IPC_CHANNELS.recoveryDelete, request)
  },
  web: {
    create: (request) => invoke<WebTabState>(IPC_CHANNELS.webCreate, request),
    layout: (request) => invoke<void>(IPC_CHANNELS.webLayout, request),
    hideAll: () => invoke<void>(IPC_CHANNELS.webHideAll),
    close: (tabId) => invoke<void>(IPC_CHANNELS.webClose, tabId),
    navigate: (request) => invoke<WebTabState>(IPC_CHANNELS.webNavigate, request),
    goBack: (tabId) => invoke<void>(IPC_CHANNELS.webGoBack, tabId),
    goForward: (tabId) => invoke<void>(IPC_CHANNELS.webGoForward, tabId),
    reload: (tabId) => invoke<void>(IPC_CHANNELS.webReload, tabId),
    stop: (tabId) => invoke<void>(IPC_CHANNELS.webStop, tabId),
    selectAll: (tabId) => invoke<void>(IPC_CHANNELS.webSelectAll, tabId),
    openExternal: (url) => invoke<void>(IPC_CHANNELS.webOpenExternal, url),
    clearBrowsingData: () => invoke<void>(IPC_CHANNELS.webClearBrowsingData),
    onStateChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: WebTabState): void =>
        callback(state)
      ipcRenderer.on(IPC_CHANNELS.webStateChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.webStateChanged, listener)
    },
    onOpenRequested: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: WebOpenRequestedEvent): void =>
        callback(payload)
      ipcRenderer.on(IPC_CHANNELS.webOpenRequested, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.webOpenRequested, listener)
    }
  },
  preview: {
    start: (request) => invoke<PreviewStartResult>(IPC_CHANNELS.previewStart, request),
    stop: (knowledgeBaseId) => invoke<PreviewStateDto>(IPC_CHANNELS.previewStop, knowledgeBaseId),
    list: () => invoke<PreviewStateDto[]>(IPC_CHANNELS.previewList),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: PreviewStateDto): void =>
        callback(state)
      ipcRenderer.on(IPC_CHANNELS.previewChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.previewChanged, listener)
    }
  },
  selection: {
    report: (request: SelectionReportRequest) =>
      invoke<{ accepted: boolean; status: SelectionStatus; reason?: string }>(
        IPC_CHANNELS.selectionReport,
        request
      ),
    clear: (request: SelectionClearRequest) =>
      invoke<{ cleared: boolean }>(IPC_CHANNELS.selectionClear, request)
  },
  agent: {
    keyStatus: () => invoke<AgentKeyStatus>(IPC_CHANNELS.agentKeyStatus),
    updateKey: (request: { providerId: string; apiKey?: string; clear: boolean }) =>
      invoke<AgentKeyStatus>(IPC_CHANNELS.agentKeyUpdate, request),
    cursorLogin: (request: { providerId: string }) =>
      invoke<{ status: AgentKeyStatus; email: string }>(IPC_CHANNELS.agentCursorLogin, request),
    listModels: (request: { providerId: string; kind?: AgentProviderKind; baseUrl?: string }) =>
      invoke<AgentListedModel[]>(IPC_CHANNELS.agentListModels, request),
    saveAttachment: (request: AgentAttachmentSaveRequest) =>
      invoke<AgentImageRef>(IPC_CHANNELS.agentAttachmentSave, request),
    readAttachment: (request: { id: string }) =>
      invoke<string>(IPC_CHANNELS.agentAttachmentRead, request),
    turn: (request: AgentTurnRequest) => invoke<AgentTurnResult>(IPC_CHANNELS.agentTurn, request),
    cancel: () => invoke<void>(IPC_CHANNELS.agentCancel),
    onEvent: (callback: (event: AgentEvent) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, event: AgentEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.agentEvent, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.agentEvent, listener)
    },
    onToolCall: (callback: (request: AgentToolCallRequest) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, request: AgentToolCallRequest): void =>
        callback(request)
      ipcRenderer.on(IPC_CHANNELS.agentToolCall, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.agentToolCall, listener)
    },
    toolResult: (result: AgentToolResult) => invoke<void>(IPC_CHANNELS.agentToolResult, result),
    listChats: (workspacePath: string) =>
      invoke<AgentStoredChat[]>(IPC_CHANNELS.agentChatsList, { workspacePath }),
    saveChat: (request: { workspacePath: string; chat: AgentStoredChat }) =>
      invoke<void>(IPC_CHANNELS.agentChatsSave, request),
    deleteChat: (request: { workspacePath: string; chatId: string }) =>
      invoke<void>(IPC_CHANNELS.agentChatsDelete, request)
  },
  mcp: {
    status: () => invoke<McpServerStatusDto>(IPC_CHANNELS.mcpStatus),
    setEnabled: (enabled: boolean) =>
      invoke<McpServerStatusDto>(IPC_CHANNELS.mcpSetEnabled, { enabled }),
    rotateToken: () => invoke<McpServerStatusDto>(IPC_CHANNELS.mcpRotateToken),
    onChanged: (callback: (status: McpServerStatusDto) => void) => {
      const listener = (_event: unknown, status: McpServerStatusDto): void => callback(status)
      ipcRenderer.on(IPC_CHANNELS.mcpChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.mcpChanged, listener)
    }
  },
  clipboard: {
    setPlainText: (text: string, html?: string) =>
      invoke<{ text: string; html: string }>(IPC_CHANNELS.clipboardSetPlainText, { text, html })
  },
  context: {
    pinSelection: (request: PinSelectionRequest) =>
      invoke<{ accepted: boolean; reason?: string }>(IPC_CHANNELS.contextPinSelection, request),
    validatePin: (request: PinValidateRequest) =>
      invoke<{ state: PinnedContextState }>(IPC_CHANNELS.contextPinValidate, request),
    revalidatePinFromDisk: (request: PinDiskRevalidateRequest) =>
      invoke<{ state: PinnedContextState }>(IPC_CHANNELS.contextPinRevalidateFromDisk, request),
    clearPin: (request: PinClearRequest) =>
      invoke<{ cleared: boolean }>(IPC_CHANNELS.contextPinClear, request),
    onPinChanged: (callback: (context: PinnedContextDto) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, context: PinnedContextDto): void =>
        callback(context)
      ipcRenderer.on(IPC_CHANNELS.contextPinChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.contextPinChanged, listener)
    },
    reportActiveNote: (request: ActiveNoteReportRequest) =>
      invoke<{ accepted: boolean }>(IPC_CHANNELS.contextActiveNoteReport, request),
    clearActiveNote: (request: ActiveNoteClearRequest) =>
      invoke<{ cleared: boolean }>(IPC_CHANNELS.contextActiveNoteClear, request)
  },
  backgroundFailures: {
    list: () => invoke<BackgroundFailureDto[]>(IPC_CHANNELS.backgroundFailureList),
    clear: () => invoke<void>(IPC_CHANNELS.backgroundFailureClear),
    /** 仅 E2E 内部使用（主进程按 DESK_E2E_EXPOSE_INTERNALS 门禁） */
    injectForTest: (request: {
      knowledgeBaseId: string
      kind: 'git-fetch' | 'git-push'
      reason: string
      message: string
    }) => invoke<BackgroundFailureDto>(IPC_CHANNELS.backgroundFailureInject, request),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, items: BackgroundFailureDto[]): void =>
        callback(items)
      ipcRenderer.on(IPC_CHANNELS.backgroundFailureChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.backgroundFailureChanged, listener)
    }
  },
  commandTask: {
    claim: (request: CommandTaskClaimRequest) =>
      invoke<CommandTaskDto>(IPC_CHANNELS.commandTaskClaim, request),
    list: () => invoke<CommandTaskDto[]>(IPC_CHANNELS.commandTaskList),
    close: (taskId: string) => invoke<void>(IPC_CHANNELS.commandTaskClose, { taskId }),
    cancel: (taskId: string) => invoke<void>(IPC_CHANNELS.commandTaskCancel, { taskId }),
    /** 进入 Git 之前声明本轮已开始；返回该轮是否仍是当前运行 */
    begin: (taskId: string, run: number) =>
      invoke<boolean>(IPC_CHANNELS.commandTaskBegin, { taskId, run }),
    retry: (taskId: string) => invoke<void>(IPC_CHANNELS.commandTaskRetry, { taskId }),
    /** 上报阶段；返回 false 表示该轮已不是当前运行，不得继续进入 Git */
    reportStage: (taskId: string, run: number, stage: CommandTaskStage, label: string) =>
      invoke<boolean>(IPC_CHANNELS.commandTaskStage, { taskId, run, stage, label }),
    finish: (
      taskId: string,
      run: number,
      status: 'done' | 'failed' | 'timeout' | 'canceled',
      error: string | null
    ) => invoke<void>(IPC_CHANNELS.commandTaskFinish, { taskId, run, status, error }),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: CommandTaskDto): void =>
        callback(state)
      ipcRenderer.on(IPC_CHANNELS.commandTaskChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.commandTaskChanged, listener)
    },
    onLog: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: CommandTaskLogEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.commandTaskLog, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.commandTaskLog, listener)
    },
    onClosed: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, taskId: string): void => callback(taskId)
      ipcRenderer.on(IPC_CHANNELS.commandTaskClosed, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.commandTaskClosed, listener)
    },
    onReveal: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, taskId: string): void => callback(taskId)
      ipcRenderer.on(IPC_CHANNELS.commandTaskReveal, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.commandTaskReveal, listener)
    },
    onRetryRequested: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, taskId: string): void => callback(taskId)
      ipcRenderer.on(IPC_CHANNELS.commandTaskRetryRequested, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.commandTaskRetryRequested, listener)
    }
  },
  askpass: {
    answer: (id: string, value: string | null) =>
      invoke<void>(IPC_CHANNELS.askpassAnswer, { id, value }),
    onRequest: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, prompt: AskpassPromptDto): void =>
        callback(prompt)
      ipcRenderer.on(IPC_CHANNELS.askpassRequest, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.askpassRequest, listener)
    },
    onDismiss: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, id: string): void => callback(id)
      ipcRenderer.on(IPC_CHANNELS.askpassDismiss, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.askpassDismiss, listener)
    }
  },
  terminal: {
    create: (request: TerminalCreateRequest) =>
      invoke<TerminalSessionDto>(IPC_CHANNELS.terminalCreate, request),
    list: () => invoke<TerminalSessionDto[]>(IPC_CHANNELS.terminalList),
    restart: (sessionId: string) =>
      invoke<TerminalSessionDto>(IPC_CHANNELS.terminalRestart, { sessionId }),
    rename: (sessionId: string, title: string) =>
      invoke<TerminalSessionDto>(IPC_CHANNELS.terminalRename, { sessionId, title }),
    close: (sessionId: string) => invoke<void>(IPC_CHANNELS.terminalClose, { sessionId }),
    write: (sessionId: string, data: string, generation: number) =>
      invoke<void>(IPC_CHANNELS.terminalWrite, { sessionId, data, generation }),
    resize: (sessionId: string, cols: number, rows: number) =>
      invoke<void>(IPC_CHANNELS.terminalResize, { sessionId, cols, rows }),
    ack: (sessionId: string, bytes: number, generation: number) =>
      invoke<void>(IPC_CHANNELS.terminalAck, { sessionId, bytes, generation }),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: TerminalSessionDto): void =>
        callback(state)
      ipcRenderer.on(IPC_CHANNELS.terminalChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.terminalChanged, listener)
    },
    onData: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: TerminalDataEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.terminalData, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.terminalData, listener)
    },
    onClosed: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, sessionId: string): void =>
        callback(sessionId)
      ipcRenderer.on(IPC_CHANNELS.terminalClosed, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.terminalClosed, listener)
    },
    onOpenAt: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: TerminalOpenAtEvent): void =>
        callback(event)
      ipcRenderer.on(IPC_CHANNELS.terminalOpenAt, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.terminalOpenAt, listener)
    }
  },
  onLog: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, line: string): void => callback(line)
    ipcRenderer.on(IPC_CHANNELS.log, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.log, listener)
  }
}

contextBridge.exposeInMainWorld('desk', api)
