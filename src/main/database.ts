import { join } from 'path'
import { app } from 'electron'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'fs'
import type { EngineConfig } from './engine/types'

interface DatabaseData {
  settings: Record<string, unknown>
  projects: Array<{
    id: string
    name: string
    path: string
    mode: string
    createdAt: number
    updatedAt: number
  }>
  chatSessions: Array<{
    id: string
    projectId: string
    title: string | null
    createdAt: number
    updatedAt: number
  }>
  messages: Array<{
    id: string
    sessionId: string
    role: 'system' | 'user' | 'assistant' | 'tool'
    content: string
    metadata: string | null
    createdAt: number
  }>
}

let dbPath: string
let data: DatabaseData

// Settings di default
const DEFAULT_SETTINGS: EngineConfig = {
  baseUrl: 'http://127.0.0.1',
  port: 8080,
  modelName: 'default',
  contextLength: 16384,
  maxTokens: 4096,
  temperature: 0.7,
  topP: 0.9,
  systemPrompt: '',
  routingMode: 'auto'
}

// Database vuoto di default
const DEFAULT_DATA: DatabaseData = {
  settings: {},
  projects: [],
  chatSessions: [],
  messages: []
}

/**
 * Carica il database dal file JSON.
 */
function loadDatabase(): DatabaseData {
  try {
    if (existsSync(dbPath)) {
      const content = readFileSync(dbPath, 'utf-8')
      return JSON.parse(content)
    }
  } catch (error) {
    console.error('[Database] Load error:', error)
  }
  return { ...DEFAULT_DATA }
}

/**
 * Salva il database su file JSON.
 */
function saveDatabase(): void {
  try {
    const dir = join(app.getPath('userData'))
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf-8')
  } catch (error) {
    console.error('[Database] Save error:', error)
  }
}

/**
 * Inizializza il database.
 */
export function initDatabase(): void {
  const userData = app.getPath('userData')
  const legacyPath = join(userData, 'localgravity.json')
  dbPath = join(userData, 'iuman.json')
  if (!existsSync(dbPath) && existsSync(legacyPath)) {
    renameSync(legacyPath, dbPath)
  }
  data = loadDatabase()

  // Inserisci settings di default se non esistono
  if (!data.settings.engineConfig) {
    data.settings.engineConfig = DEFAULT_SETTINGS
    saveDatabase()
  }

  console.log('[Database] Inizializzato:', dbPath)
}

/**
 * Ottiene le settings dal database.
 */
export function getSettings(): EngineConfig {
  const settings = data.settings.engineConfig
  if (settings) {
    const config = settings as EngineConfig
    if (config.systemPrompt === 'Sei un esperto programmatore. Fornisci codice pulito, commentato e seguendo le best practice. Rispondi in italiano.') {
      config.systemPrompt = 'You are an expert software engineer. Produce clean, maintainable code and follow best practices. Reply in English.'
      saveDatabase()
    }
    return config
  }
  return DEFAULT_SETTINGS
}

/**
 * Salva le settings nel database.
 */
export function saveSettings(settings: EngineConfig): void {
  data.settings.engineConfig = settings
  data.settings['engineConfig_updatedAt'] = Date.now()
  saveDatabase()
}

// === Conversazioni ===

export interface ConversationData {
  id: string
  title: string
  createdAt: number
  updatedAt: number
}

export interface MessageData {
  id: string
  conversationId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: number
}

/**
 * Ottiene tutte le conversazioni.
 */
export function getConversations(): ConversationData[] {
  return data.chatSessions.map(session => ({
    id: session.id,
    title: session.title === 'Nuova chat' ? 'New chat' : (session.title || 'New chat'),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt
  }))
}

/**
 * Crea una nuova conversazione.
 */
export function createConversation(id: string, title: string = 'New chat'): ConversationData {
  const now = Date.now()
  const conversation: ConversationData = {
    id,
    title,
    createdAt: now,
    updatedAt: now
  }
  
  data.chatSessions.push({
    id: conversation.id,
    projectId: '', // Non usiamo projectId per ora
    title: conversation.title,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt
  })
  
  saveDatabase()
  return conversation
}

/**
 * Aggiorna il titolo di una conversazione.
 */
export function updateConversationTitle(id: string, title: string): void {
  const session = data.chatSessions.find(s => s.id === id)
  if (session) {
    session.title = title
    session.updatedAt = Date.now()
    saveDatabase()
  }
}

/**
 * Elimina una conversazione e i suoi messaggi.
 */
export function deleteConversation(id: string): void {
  data.chatSessions = data.chatSessions.filter(s => s.id !== id)
  data.messages = data.messages.filter(m => m.sessionId !== id)
  saveDatabase()
}

/**
 * Elimina tutti i messaggi di una conversazione, mantenendo la conversazione.
 */
export function clearConversationMessages(conversationId: string): void {
  data.messages = data.messages.filter(m => m.sessionId !== conversationId)
  const session = data.chatSessions.find(s => s.id === conversationId)
  if (session) {
    session.updatedAt = Date.now()
  }
  saveDatabase()
}

/**
 * Ottiene i messaggi di una conversazione.
 */
export function getMessages(conversationId: string): MessageData[] {
  return data.messages
    .filter(m => m.sessionId === conversationId)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(m => ({
      id: m.id,
      conversationId: m.sessionId,
      role: m.role as 'user' | 'assistant' | 'system',
      content: m.content,
      timestamp: m.createdAt
    }))
}

/**
 * Aggiunge un messaggio a una conversazione.
 */
export function addMessage(conversationId: string, message: MessageData): void {
  data.messages.push({
    id: message.id,
    sessionId: conversationId,
    role: message.role,
    content: message.content,
    metadata: null,
    createdAt: message.timestamp
  })
  
  // Aggiorna updatedAt della conversazione
  const session = data.chatSessions.find(s => s.id === conversationId)
  if (session) {
    session.updatedAt = Date.now()
  }
  
  saveDatabase()
}
