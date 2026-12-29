import { contextBridge, ipcRenderer } from 'electron'

// Types
export interface LocalGravityAPI {
  getSettings: () => Promise<Settings>
  saveSettings: (settings: Settings) => Promise<{ success: boolean; error?: string }>
  getAppInfo: () => Promise<AppInfo>
  openWorkspace: () => Promise<{ canceled: boolean; path: string | null }>
  getEngineStatus: () => Promise<EngineStatus>
  sendChat: (messages: Array<{ role: string; content: string }>) => Promise<{ success: boolean; error?: string }>
  onChatToken: (callback: (token: string) => void) => () => void
  onChatComplete: (callback: () => void) => () => void
  onChatError: (callback: (error: string) => void) => () => void
  // File System
  listDirectory: (path?: string) => Promise<{ success: boolean; data?: FileInfo[]; error?: string }>
  readFile: (path: string) => Promise<{ success: boolean; data?: { path: string; content: string }; error?: string }>
  writeFile: (path: string, content: string) => Promise<{ success: boolean; data?: { path: string; size: number }; error?: string }>
  searchCode: (query: string, path?: string) => Promise<{ success: boolean; data?: SearchResult[]; error?: string }>
  // Shell
  runCommand: (command: string, timeout?: number) => Promise<{ success: boolean; data?: { stdout: string; stderr: string }; error?: string }>
  openExternal: (url: string) => Promise<{ success: boolean }>
  // Workspace
  getWorkspace: () => Promise<{ path: string | null }>
  // Backend Management
  detectBackends: () => Promise<Array<{ type: string; available: boolean; name: string }>>
  startBackend: (config: BackendConfig) => Promise<{ success: boolean; error?: string }>
  stopBackend: () => Promise<{ success: boolean }>
  // HuggingFace Models
  getPopularModels: () => Promise<ModelSource[]>
  downloadModel: (url: string, name: string) => Promise<{ success: boolean; path?: string; error?: string }>
  cancelDownload: () => Promise<{ success: boolean }>
  onDownloadProgress: (callback: (progress: DownloadProgress) => void) => () => void
  listDownloadedModels: () => Promise<ModelSource[]>
  deleteModel: (name: string) => Promise<{ success: boolean }>
  selectLocalModel: () => Promise<{ canceled: boolean; path: string | null }>
  getModelsDir: () => Promise<{ path: string }>
  // Terminal
  createTerminal: (id: string, cwd?: string) => Promise<{ success: boolean }>
  writeTerminal: (id: string, data: string) => Promise<{ success: boolean }>
  resizeTerminal: (id: string, cols: number, rows: number) => Promise<{ success: boolean }>
  destroyTerminal: (id: string) => Promise<{ success: boolean }>
  listTerminals: () => Promise<{ terminals: string[] }>
  onTerminalData: (callback: (id: string, data: string) => void) => () => void
  onTerminalExit: (callback: (id: string, code: number) => void) => () => void
  // Conversations
  listConversations: () => Promise<{ conversations: ConversationData[] }>
  createConversation: (id: string, title?: string) => Promise<{ success: boolean; conversation?: ConversationData }>
  updateConversationTitle: (id: string, title: string) => Promise<{ success: boolean }>
  deleteConversation: (id: string) => Promise<{ success: boolean }>
  getConversationMessages: (id: string) => Promise<{ messages: MessageData[] }>
  addConversationMessage: (conversationId: string, message: MessageData) => Promise<{ success: boolean }>
}

export interface Settings { 
  baseUrl: string
  port: number
  modelName: string
  contextLength: number
  maxTokens: number
  temperature?: number
  topP?: number
  systemPrompt?: string
}
export interface AppInfo { name: string; version: string; platform: string; arch: string }
export interface EngineStatus { running: boolean; endpoint: string | null; modelName: string | null; modelLoaded: boolean; error: string | null; lastCheck: number | null }
export interface FileInfo { name: string; path: string; type: 'file' | 'directory'; size?: number; modified?: number }
export interface SearchResult { path: string; line: number; column: number; content: string }
export interface BackendConfig {
  type: 'ollama' | 'vllm' | 'llamacpp'
  endpoint: string
  port: number
  modelName: string
  modelPath?: string
  contextLength: number
  maxTokens: number
  gpuLayers?: number
  threads?: number
}
export interface ModelSource { type: string; name: string; path?: string; url?: string; size?: number; downloaded?: boolean }
export interface DownloadProgress { modelId: string; progress: number; downloadedBytes: number; totalBytes: number; status: string; error?: string }
export interface ConversationData { id: string; title: string; createdAt: number; updatedAt: number }
export interface MessageData { id: string; conversationId: string; role: 'user' | 'assistant' | 'system'; content: string; timestamp: number }

// Expose API
contextBridge.exposeInMainWorld('localgravity', {
  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s: Settings) => ipcRenderer.invoke('settings:save', s),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  
  // Workspace
  openWorkspace: () => ipcRenderer.invoke('dialog:openWorkspace'),
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  
  // Engine
  getEngineStatus: () => ipcRenderer.invoke('engine:status'),
  sendChat: (m: Array<{ role: string; content: string }>) => ipcRenderer.invoke('chat:send', m),
  onChatToken: (cb: (t: string) => void) => {
    const h = (_e: unknown, t: string) => cb(t)
    ipcRenderer.on('chat:token', h)
    return () => ipcRenderer.removeListener('chat:token', h)
  },
  onChatComplete: (cb: () => void) => {
    ipcRenderer.on('chat:complete', cb)
    return () => ipcRenderer.removeAllListeners('chat:complete')
  },
  onChatError: (cb: (e: string) => void) => {
    const h = (_e: unknown, e: string) => cb(e)
    ipcRenderer.on('chat:error', h)
    return () => ipcRenderer.removeListener('chat:error', h)
  },
  
  // File System
  listDirectory: (path?: string) => ipcRenderer.invoke('fs:listDirectory', path),
  readFile: (path: string) => ipcRenderer.invoke('fs:readFile', path),
  writeFile: (path: string, content: string) => ipcRenderer.invoke('fs:writeFile', path, content),
  searchCode: (query: string, path?: string) => ipcRenderer.invoke('fs:searchCode', query, path),
  
  // Shell
  runCommand: (cmd: string, timeout?: number) => ipcRenderer.invoke('shell:runCommand', cmd, timeout),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  
  // Backend Management
  detectBackends: () => ipcRenderer.invoke('backend:detect'),
  startBackend: (config: BackendConfig) => ipcRenderer.invoke('backend:start', config),
  stopBackend: () => ipcRenderer.invoke('backend:stop'),
  
  // HuggingFace Models
  getPopularModels: () => ipcRenderer.invoke('models:popular'),
  downloadModel: (url: string, name: string) => ipcRenderer.invoke('models:download', url, name),
  cancelDownload: () => ipcRenderer.invoke('models:cancelDownload'),
  onDownloadProgress: (cb: (p: DownloadProgress) => void) => {
    const h = (_e: unknown, p: DownloadProgress) => cb(p)
    ipcRenderer.on('models:downloadProgress', h)
    return () => ipcRenderer.removeListener('models:downloadProgress', h)
  },
  listDownloadedModels: () => ipcRenderer.invoke('models:list'),
  deleteModel: (name: string) => ipcRenderer.invoke('models:delete', name),
  selectLocalModel: () => ipcRenderer.invoke('models:selectLocal'),
  getModelsDir: () => ipcRenderer.invoke('models:getDir'),
  // Terminal
  createTerminal: (id: string, cwd?: string) => ipcRenderer.invoke('terminal:create', id, cwd),
  writeTerminal: (id: string, data: string) => ipcRenderer.invoke('terminal:write', id, data),
  resizeTerminal: (id: string, cols: number, rows: number) => ipcRenderer.invoke('terminal:resize', id, cols, rows),
  destroyTerminal: (id: string) => ipcRenderer.invoke('terminal:destroy', id),
  listTerminals: () => ipcRenderer.invoke('terminal:list'),
  onTerminalData: (cb: (id: string, data: string) => void) => {
    const h = (_e: unknown, id: string, data: string) => cb(id, data)
    ipcRenderer.on('terminal:data', h)
    return () => ipcRenderer.removeListener('terminal:data', h)
  },
  onTerminalExit: (cb: (id: string, code: number) => void) => {
    const h = (_e: unknown, id: string, code: number) => cb(id, code)
    ipcRenderer.on('terminal:exit', h)
    return () => ipcRenderer.removeListener('terminal:exit', h)
  },
  // Conversations
  listConversations: () => ipcRenderer.invoke('conversations:list'),
  createConversation: (id: string, title?: string) => ipcRenderer.invoke('conversations:create', id, title),
  updateConversationTitle: (id: string, title: string) => ipcRenderer.invoke('conversations:updateTitle', id, title),
  deleteConversation: (id: string) => ipcRenderer.invoke('conversations:delete', id),
  getConversationMessages: (id: string) => ipcRenderer.invoke('conversations:getMessages', id),
  addConversationMessage: (conversationId: string, message: MessageData) => ipcRenderer.invoke('conversations:addMessage', conversationId, message)
} satisfies LocalGravityAPI)
