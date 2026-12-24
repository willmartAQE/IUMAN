import { contextBridge, ipcRenderer } from 'electron'

/**
 * Preload script — espone API minimale e tipizzata al renderer.
 * contextIsolation: true, nodeIntegration: false, sandbox: true
 */

// Tipi esposti al renderer
export interface LocalGravityAPI {
  // Settings
  getSettings: () => Promise<Settings>
  saveSettings: (settings: Settings) => Promise<{ success: boolean; error?: string }>
  // App info
  getAppInfo: () => Promise<AppInfo>
  // Dialog
  openWorkspace: () => Promise<{ canceled: boolean; path: string | null }>
  // Engine
  getEngineStatus: () => Promise<EngineStatus>
}

export interface Settings {
  engineBaseUrl: string
  enginePort: number
  modelName: string
  contextLength: number
  maxTokens: number
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  arch: string
}

export interface EngineStatus {
  running: boolean
  endpoint: string | null
  modelName: string | null
  error: string | null
}

// Esponi le API in modo sicuro
contextBridge.exposeInMainWorld('localgravity', {
  // Settings
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: Settings): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('settings:save', settings),
  // App info
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('app:info'),
  // Dialog
  openWorkspace: (): Promise<{ canceled: boolean; path: string | null }> =>
    ipcRenderer.invoke('dialog:openWorkspace'),
  // Engine
  getEngineStatus: (): Promise<EngineStatus> => ipcRenderer.invoke('engine:status')
} satisfies LocalGravityAPI)
