import { create } from 'zustand'

/**
 * Modalità operative dell'app.
 * - Coding: IDE con file tree, editor, terminale, agent tools
 * - Browser: navigazione web con agent
 * - Scrittura: editor distraction-free per romanzi/articoli
 */
export type AppMode = 'coding' | 'browser' | 'writing'

interface AppState {
  // Modalità corrente
  mode: AppMode
  setMode: (mode: AppMode) => void

  // Workspace aperto
  workspacePath: string | null
  setWorkspacePath: (path: string | null) => void

  // Stato engine
  engineRunning: boolean
  setEngineRunning: (running: boolean) => void

  // Pannello destro: tab attiva
  rightPanelTab: 'terminal' | 'browser'
  setRightPanelTab: (tab: 'terminal' | 'browser') => void

  // Pannello centrale: tab attiva
  centerPanelTab: 'chat' | 'artifacts'
  setCenterPanelTab: (tab: 'chat' | 'artifacts') => void
}

export const useAppStore = create<AppState>((set) => ({
  mode: 'coding',
  setMode: (mode) => set({ mode }),

  workspacePath: null,
  setWorkspacePath: (path) => set({ workspacePath: path }),

  engineRunning: false,
  setEngineRunning: (running) => set({ engineRunning: running }),

  rightPanelTab: 'terminal',
  setRightPanelTab: (tab) => set({ rightPanelTab: tab }),

  centerPanelTab: 'chat',
  setCenterPanelTab: (tab) => set({ centerPanelTab: tab })
}))
