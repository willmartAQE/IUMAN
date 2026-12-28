import { join } from 'path'
import { app } from 'electron'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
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
  maxTokens: 4096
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
    console.error('[Database] Errore caricamento:', error)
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
    console.error('[Database] Errore salvataggio:', error)
  }
}

/**
 * Inizializza il database.
 */
export function initDatabase(): void {
  dbPath = join(app.getPath('userData'), 'localgravity.json')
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
    return settings as EngineConfig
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
