import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

// One-time browser-state migration from the previous product name.
const legacyPrefix = ['local', 'gravity'].join('')
const storageMigrations: Array<[string, string]> = [
  [`${legacyPrefix}-session-v1`, 'iuman-session-v1'],
  [`${legacyPrefix}-chat-draft`, 'iuman-chat-draft'],
  [`${legacyPrefix}-chat-sidebar`, 'iuman-chat-sidebar'],
  [`${legacyPrefix}-expanded-dirs`, 'iuman-expanded-dirs'],
  [`${legacyPrefix}-selected-file`, 'iuman-selected-file'],
  [`${legacyPrefix}-left-panel-width`, 'iuman-left-panel-width'],
  [`${legacyPrefix}-right-panel-width`, 'iuman-right-panel-width']
]
for (const [legacyKey, newKey] of storageMigrations) {
  if (localStorage.getItem(newKey) === null && localStorage.getItem(legacyKey) !== null) {
    localStorage.setItem(newKey, localStorage.getItem(legacyKey)!)
  }
}

export function cleanWritingResponse(raw: string): string {
  let text = raw.trim()
  const taggedText = text.match(/<testo[^>]*>([\s\S]*?)<\/testo>/i)
  if (taggedText) text = taggedText[1].trim()
  const fencedText = text.match(/^```(?:\w+)?\s*\n?([\s\S]*?)\n?```$/)
  if (fencedText) text = fencedText[1].trim()
  text = text.replace(/^(?:testo\s+(?:corretto|rivisto|riscritto)|versione\s+(?:corretta|rivista))\s*:\s*/i, '')
  const firstParagraphBreak = text.indexOf('\n\n')
  if (firstParagraphBreak > 0) {
    const firstParagraph = text.slice(0, firstParagraphBreak).trim()
    if (/^(?:certo|ecco|sono pronto|qui (?:ci sono|trovi)|di seguito|ho (?:scritto|creato)|ti propongo)\b/i.test(firstParagraph)) {
      text = text.slice(firstParagraphBreak + 2).trim()
    }
  }
  return text.replace(/^\s*---\s*\n?/, '').replace(/\n?\s*---\s*$/, '').trim()
}

/**
 * Modalità operative dell'app.
 */
export type AppMode = 'coding' | 'browser' | 'writing' | 'specs'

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
  temperature?: number
  topP?: number
  systemPrompt?: string
  routingMode?: 'auto' | 'speed' | 'quality' | 'fixed'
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

/**
 * Messaggio di chat.
 */
export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: number
}

/**
 * Conversazione.
 */
export interface Conversation {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
  updatedAt: number
}

interface AppState {
  // Modalità corrente
  mode: AppMode
  setMode: (mode: AppMode) => void

  // Notifiche globali e metriche generazione
  toast: { id: number; message: string; type: 'warning' | 'error' | 'success' } | null
  showToast: (message: string, type?: 'warning' | 'error' | 'success') => void
  dismissToast: () => void
  tokensPerSecond: number | null
  setTokensPerSecond: (value: number | null) => void
  generationStatus: {
    phase: 'preparing' | 'prompt' | 'generating' | 'tool' | 'continuing' | 'completed' | 'error' | 'idle'
    message: string
    elapsedSeconds: number
    progress?: number
    generatedTokens?: number
  } | null
  setGenerationStatus: (status: AppState['generationStatus']) => void

  // Workspace aperto
  workspacePath: string | null
  setWorkspacePath: (path: string | null) => void

  // Browser integrato
  browserUrl: string
  setBrowserUrl: (url: string) => void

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
  editorLocation: { path: string; line: number; column: number; requestId: number } | null
  openFile: (file: OpenFile) => void
  closeFile: (path: string) => void
  setActiveFile: (path: string | null) => void
  updateFileContent: (path: string, content: string) => void
  markFileDirty: (path: string, isDirty: boolean) => void
  setEditorLocation: (path: string, line?: number, column?: number) => void

  // Documento modalità Scrittura (resta in memoria cambiando modalità)
  writingTitle: string
  writingContent: string
  writingFilePath: string | null
  writingDirty: boolean
  writingAssistantInput: string
  writingAssistantText: string
  writingAssistantLoading: boolean
  writingAssistantError: string | null
  writingGenerationBaseContent: string
  writingGenerationBaseDirty: boolean
  writingGenerationMode: 'replace' | 'append'
  setWritingTitle: (title: string) => void
  setWritingContent: (content: string) => void
  setWritingAssistantInput: (input: string) => void
  setWritingAssistantText: (text: string) => void
  beginWritingGeneration: (mode: 'replace' | 'append') => void
  appendWritingToken: (token: string) => void
  stopWritingGeneration: () => void
  completeWritingGeneration: () => void
  failWritingGeneration: (error: string) => void
  markWritingSaved: (path: string) => void
  newWritingDocument: () => void

  // Conversazioni
  conversations: Conversation[]
  activeConversationId: string | null
  conversationsLoaded: boolean
  loadConversations: () => Promise<void>
  createConversation: () => Promise<string>
  deleteConversation: (id: string) => Promise<void>
  clearConversationMessages: (id: string) => Promise<void>
  setActiveConversation: (id: string | null) => void
  addMessage: (conversationId: string, message: ChatMessage) => Promise<void>
  updateConversationTitle: (id: string, title: string) => void
  getActiveConversation: () => Conversation | null
}

const defaultEngineStatus: EngineStatus = {
  running: false,
  endpoint: null,
  modelName: null,
  modelLoaded: false,
  error: null,
  lastCheck: null
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
  mode: 'coding',
  setMode: (mode) => set({ mode }),

  toast: null,
  showToast: (message, type = 'warning') => set({
    toast: { id: Date.now(), message, type }
  }),
  dismissToast: () => set({ toast: null }),
  tokensPerSecond: null,
  setTokensPerSecond: (value) => set({ tokensPerSecond: value }),
  generationStatus: null,
  setGenerationStatus: (status) => set({ generationStatus: status }),

  workspacePath: null,
  setWorkspacePath: (path) => {
    if (path) {
      window.iuman.setWorkspace(path).catch(console.error)
    }
    set({ workspacePath: path })
  },

  browserUrl: '',
  setBrowserUrl: (url) => set({ browserUrl: url }),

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
  editorLocation: null,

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
  })),

  setEditorLocation: (path, line = 1, column = 1) => set({
    activeFilePath: path,
    editorLocation: { path, line: Math.max(1, line), column: Math.max(1, column), requestId: Date.now() }
  }),

  // Documento Scrittura: vive nello store globale, quindi non viene perso
  // quando il pannello viene smontato passando a Coding o Browser.
  writingTitle: 'Untitled',
  writingContent: '',
  writingFilePath: null,
  writingDirty: false,
  writingAssistantInput: '',
  writingAssistantText: '',
  writingAssistantLoading: false,
  writingAssistantError: null,
  writingGenerationBaseContent: '',
  writingGenerationBaseDirty: false,
  writingGenerationMode: 'replace',
  setWritingTitle: (title) => set({ writingTitle: title, writingDirty: true }),
  setWritingContent: (content) => set({ writingContent: content, writingDirty: true }),
  setWritingAssistantInput: (input) => set({ writingAssistantInput: input }),
  setWritingAssistantText: (text) => set({ writingAssistantText: text }),
  beginWritingGeneration: (mode) => set((state) => {
    const separator = mode === 'append' && state.writingContent.trim() ? '\n\n' : ''
    return {
      writingAssistantText: '',
      writingAssistantLoading: true,
      writingAssistantError: null,
      writingGenerationBaseContent: state.writingContent,
      writingGenerationBaseDirty: state.writingDirty,
      writingGenerationMode: mode,
      writingContent: mode === 'append' ? `${state.writingContent}${separator}` : '',
      writingDirty: true
    }
  }),
  appendWritingToken: (token) => set((state) => ({
    writingAssistantText: state.writingAssistantText + token,
    writingContent: state.writingContent + token,
    writingDirty: true
  })),
  stopWritingGeneration: () => set((state) => {
    const partial = cleanWritingResponse(state.writingAssistantText) || state.writingAssistantText.trim()
    const separator = state.writingGenerationMode === 'append' && state.writingGenerationBaseContent.trim() ? '\n\n' : ''
    return {
      writingAssistantText: partial,
      writingContent: state.writingGenerationMode === 'append'
        ? `${state.writingGenerationBaseContent}${separator}${partial}`
        : partial,
      writingAssistantLoading: false,
      writingAssistantError: null,
      writingDirty: true
    }
  }),
  completeWritingGeneration: () => set((state) => {
    const cleaned = cleanWritingResponse(state.writingAssistantText)
    const separator = state.writingGenerationMode === 'append' && state.writingGenerationBaseContent.trim() ? '\n\n' : ''
    return {
      writingAssistantText: cleaned,
      writingContent: state.writingGenerationMode === 'append'
        ? `${state.writingGenerationBaseContent}${separator}${cleaned}`
        : cleaned,
      writingAssistantLoading: false,
      writingDirty: true
    }
  }),
  failWritingGeneration: (error) => set((state) => {
    if (!state.writingAssistantLoading) return {}
    return {
      writingAssistantLoading: false,
      writingAssistantError: error,
      writingContent: state.writingGenerationBaseContent,
      writingDirty: state.writingGenerationBaseDirty
    }
  }),
  markWritingSaved: (path) => set({ writingFilePath: path, writingDirty: false }),
  newWritingDocument: () => set({
    writingTitle: 'Untitled',
    writingContent: '',
    writingFilePath: null,
    writingDirty: false,
    writingAssistantInput: '',
    writingAssistantText: '',
    writingAssistantLoading: false,
    writingAssistantError: null,
    writingGenerationBaseContent: '',
    writingGenerationBaseDirty: false,
    writingGenerationMode: 'replace'
  }),

  // Conversazioni
  conversations: [],
  activeConversationId: null,
  conversationsLoaded: false,

  loadConversations: async () => {
    try {
      const result = await window.iuman.listConversations()
      const loadedConversations: Conversation[] = await Promise.all(
        result.conversations.map(async (conv) => {
          const messagesResult = await window.iuman.getConversationMessages(conv.id)
          return {
            id: conv.id,
            title: conv.title,
            messages: messagesResult.messages.map(m => ({
              id: m.id,
              role: m.role,
              content: m.content,
              timestamp: m.timestamp
            })),
            createdAt: conv.createdAt,
            updatedAt: conv.updatedAt
          }
        })
      )
      set((state) => ({
        conversations: loadedConversations,
        conversationsLoaded: true,
        activeConversationId: state.activeConversationId && loadedConversations.some(c => c.id === state.activeConversationId)
          ? state.activeConversationId
          : loadedConversations.length > 0 ? loadedConversations[0].id : null
      }))
    } catch (error) {
      console.error('Failed to load conversations:', error)
      set({ conversationsLoaded: true })
    }
  },

  createConversation: async () => {
    const id = crypto.randomUUID()
    const now = Date.now()

    // Crea nel database
    await window.iuman.createConversation(id, 'New chat')

    const conversation: Conversation = {
      id,
      title: 'New chat',
      messages: [],
      createdAt: now,
      updatedAt: now
    }

    set((state) => ({
      conversations: [conversation, ...state.conversations],
      activeConversationId: id
    }))

    return id
  },

  deleteConversation: async (id) => {
    // Elimina dal database
    await window.iuman.deleteConversation(id)

    set((state) => {
      const newConversations = state.conversations.filter(c => c.id !== id)
      let newActiveId = state.activeConversationId
      if (state.activeConversationId === id) {
        newActiveId = newConversations.length > 0 ? newConversations[0].id : null
      }
      return {
        conversations: newConversations,
        activeConversationId: newActiveId
      }
    })
  },

  clearConversationMessages: async (id) => {
    // Svuota i messaggi nel database mantenendo la conversazione
    await window.iuman.clearConversationMessages(id)

    set((state) => ({
      conversations: state.conversations.map(c =>
        c.id === id ? { ...c, messages: [] } : c
      )
    }))
  },

  setActiveConversation: (id) => set({ activeConversationId: id }),

  addMessage: async (conversationId, message) => {
    // Salva nel database
    await window.iuman.addConversationMessage(conversationId, {
      id: message.id,
      conversationId: conversationId,
      role: message.role,
      content: message.content,
      timestamp: message.timestamp
    })

    set((state) => {
      const updatedConversations = state.conversations.map(c =>
        c.id === conversationId
          ? {
              ...c,
              messages: [...c.messages, message],
              updatedAt: Date.now(),
              // Aggiorna titolo se è il primo messaggio utente
              title: c.messages.length === 0 && message.role === 'user'
                ? message.content.slice(0, 50) + (message.content.length > 50 ? '...' : '')
                : c.title
            }
          : c
      )

      // Aggiorna titolo nel database se necessario
      const conv = updatedConversations.find(c => c.id === conversationId)
      if (conv && conv.messages.length === 1 && message.role === 'user') {
        window.iuman.updateConversationTitle(conversationId, conv.title)
      }

      return { conversations: updatedConversations }
    })
  },

  updateConversationTitle: (id, title) => {
    window.iuman.updateConversationTitle(id, title)
    set((state) => ({
      conversations: state.conversations.map(c =>
        c.id === id ? { ...c, title, updatedAt: Date.now() } : c
      )
    }))
  },

  getActiveConversation: () => {
    const state = get()
    return state.conversations.find(c => c.id === state.activeConversationId) || null
  }
    }),
    {
      name: 'iuman-session-v1',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        mode: state.mode,
        workspacePath: state.workspacePath,
        browserUrl: state.browserUrl,
        openFiles: state.openFiles,
        activeFilePath: state.activeFilePath,
        writingTitle: state.writingTitle,
        writingContent: state.writingContent,
        writingFilePath: state.writingFilePath,
        writingDirty: state.writingDirty,
        writingAssistantInput: state.writingAssistantInput,
        writingAssistantText: state.writingAssistantText,
        writingAssistantError: state.writingAssistantError,
        activeConversationId: state.activeConversationId
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.writingTitle === 'Senza titolo') state.writingTitle = 'Untitled'
        // Restore the workspace in the main process, not only in the UI.
        if (state?.workspacePath) {
          window.iuman.setWorkspace(state.workspacePath).catch(console.error)
        }
      }
    }
  )
)
