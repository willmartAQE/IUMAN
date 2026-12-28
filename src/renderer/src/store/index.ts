import { create } from 'zustand'

/**
 * Modalità operative dell'app.
 */
export type AppMode = 'coding' | 'browser' | 'writing'

/**
 * Stato dell'engine LLM.
 */
export interface EngineStatus {
  running: boolean
  endpoint: string | null
  modelName: string | null
  modelLoaded: boolean
  error: string | null
  lastCheck: number | null
}

/**
 * Settings dell'applicazione.
 */
export interface AppSettings {
  baseUrl: string
  port: number
  modelName: string
  contextLength: number
  maxTokens: number
}

/**
 * File aperto nell'editor.
 */
export interface OpenFile {
  path: string
  name: string
  content: string
  language?: string
  isDirty: boolean
}

interface AppState {
  // Modalità corrente
  mode: AppMode
  setMode: (mode: AppMode) => void

  // Workspace aperto
  workspacePath: string | null
  setWorkspacePath: (path: string | null) => void

  // Stato engine
  engineStatus: EngineStatus
  setEngineStatus: (status: EngineStatus) => void

  // Settings
  settings: AppSettings | null
  setSettings: (settings: AppSettings) => void

  // Settings modal
  settingsModalOpen: boolean
  setSettingsModalOpen: (open: boolean) => void

  // File tree refresh
  fileTreeVersion: number
  refreshFileTree: () => void

  // Editor: file aperti
  openFiles: OpenFile[]
  activeFilePath: string | null
  openFile: (file: OpenFile) => void
  closeFile: (path: string) => void
  setActiveFile: (path: string | null) => void
  updateFileContent: (path: string, content: string) => void
  markFileDirty: (path: string, isDirty: boolean) => void
}

const defaultEngineStatus: EngineStatus = {
  running: false,
  endpoint: null,
  modelName: null,
  modelLoaded: false,
  error: null,
  lastCheck: null
}

export const useAppStore = create<AppState>((set) => ({
  mode: 'coding',
  setMode: (mode) => set({ mode }),

  workspacePath: null,
  setWorkspacePath: (path) => set({ workspacePath: path }),

  engineStatus: defaultEngineStatus,
  setEngineStatus: (status) => set({ engineStatus: status }),

  settings: null,
  setSettings: (settings) => set({ settings }),

  settingsModalOpen: false,
  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),

  fileTreeVersion: 0,
  refreshFileTree: () => set((state) => ({ fileTreeVersion: state.fileTreeVersion + 1 })),

  // Editor state
  openFiles: [],
  activeFilePath: null,
  
  openFile: (file) => set((state) => {
    const existing = state.openFiles.find(f => f.path === file.path)
    if (existing) {
      return { activeFilePath: file.path }
    }
    return {
      openFiles: [...state.openFiles, file],
      activeFilePath: file.path
    }
  }),
  
  closeFile: (path) => set((state) => {
    const newFiles = state.openFiles.filter(f => f.path !== path)
    let newActive = state.activeFilePath
    if (state.activeFilePath === path) {
      newActive = newFiles.length > 0 ? newFiles[newFiles.length - 1].path : null
    }
    return { openFiles: newFiles, activeFilePath: newActive }
  }),
  
  setActiveFile: (path) => set({ activeFilePath: path }),
  
  updateFileContent: (path, content) => set((state) => ({
    openFiles: state.openFiles.map(f => 
      f.path === path ? { ...f, content, isDirty: true } : f
    )
  })),
  
  markFileDirty: (path, isDirty) => set((state) => ({
    openFiles: state.openFiles.map(f => 
      f.path === path ? { ...f, isDirty } : f
    )
  }))
}))
