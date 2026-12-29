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
  temperature: number
  topP: number
  systemPrompt: string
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

  // Conversazioni
  conversations: Conversation[]
  activeConversationId: string | null
  conversationsLoaded: boolean
  loadConversations: () => Promise<void>
  createConversation: () => Promise<string>
  deleteConversation: (id: string) => Promise<void>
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
  })),

  // Conversazioni
  conversations: [],
  activeConversationId: null,
  conversationsLoaded: false,
  
  loadConversations: async () => {
    try {
      const result = await window.localgravity.listConversations()
      const loadedConversations: Conversation[] = await Promise.all(
        result.conversations.map(async (conv) => {
          const messagesResult = await window.localgravity.getConversationMessages(conv.id)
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
      set({ 
        conversations: loadedConversations, 
        conversationsLoaded: true,
        activeConversationId: loadedConversations.length > 0 ? loadedConversations[0].id : null
      })
    } catch (error) {
      console.error('Errore caricamento conversazioni:', error)
      set({ conversationsLoaded: true })
    }
  },
  
  createConversation: async () => {
    const id = crypto.randomUUID()
    const now = Date.now()
    
    // Crea nel database
    await window.localgravity.createConversation(id, 'Nuova chat')
    
    const conversation: Conversation = {
      id,
      title: 'Nuova chat',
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
    await window.localgravity.deleteConversation(id)
    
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
  
  setActiveConversation: (id) => set({ activeConversationId: id }),
  
  addMessage: async (conversationId, message) => {
    // Salva nel database
    await window.localgravity.addConversationMessage(conversationId, {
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
        window.localgravity.updateConversationTitle(conversationId, conv.title)
      }
      
      return { conversations: updatedConversations }
    })
  },
  
  updateConversationTitle: (id, title) => {
    window.localgravity.updateConversationTitle(id, title)
    set((state) => ({
      conversations: state.conversations.map(c => 
        c.id === id ? { ...c, title, updatedAt: Date.now() } : c
      )
    }))
  },
  
  getActiveConversation: () => {
    const state = useAppStore.getState()
    return state.conversations.find(c => c.id === state.activeConversationId) || null
  }
}))
