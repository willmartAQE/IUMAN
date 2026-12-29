import { ipcMain, dialog, BrowserWindow } from 'electron'
import { z } from 'zod'
import { engineManager } from '../engine'
import { getSettings, saveSettings } from '../database'
import { toolsManager } from '../tools'
import { backendManager } from '../backends'
import { terminalManager } from '../terminal'
import type { EngineConfig, EngineStatus } from '../engine/types'
import type { BackendConfig, DownloadProgress, ModelSource } from '../backends/types'

const SettingsSchema = z.object({
  baseUrl: z.string(),
  port: z.number().int().min(1).max(65535),
  modelName: z.string(),
  contextLength: z.number().int().min(2048).max(128000),
  maxTokens: z.number().int().min(256).max(32768),
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  systemPrompt: z.string().optional()
})

const BackendConfigSchema = z.object({
  type: z.enum(['ollama', 'vllm', 'llamacpp']),
  endpoint: z.string(),
  port: z.number(),
  modelName: z.string(),
  modelPath: z.string().optional(),
  contextLength: z.number().int().min(2048).max(128000),
  maxTokens: z.number().int().min(256).max(32768),
  gpuLayers: z.number().optional(),
  threads: z.number().optional()
})

export function registerIpcHandlers(): void {
  // --- Settings ---
  ipcMain.handle('settings:get', async (): Promise<EngineConfig> => {
    try {
      return getSettings()
    } catch {
      return { baseUrl: 'http://127.0.0.1', port: 11434, modelName: '', contextLength: 16384, maxTokens: 4096 }
    }
  })

  ipcMain.handle('settings:save', async (_event, data: unknown) => {
    const parsed = SettingsSchema.safeParse(data)
    if (!parsed.success) return { success: false, error: 'Dati non validi' }
    try {
      saveSettings(parsed.data)
      engineManager.configure(parsed.data)
      return { success: true }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  // --- App info ---
  ipcMain.handle('app:info', async () => ({
    name: 'LocalGravity', version: '0.1.0', platform: process.platform, arch: process.arch
  }))

  // --- Dialog ---
  ipcMain.handle('dialog:openWorkspace', async () => {
    const result = await dialog.showOpenDialog(BrowserWindow.getAllWindows()[0], {
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return { canceled: true, path: null }
    toolsManager.setWorkspace(result.filePaths[0])
    return { canceled: false, path: result.filePaths[0] }
  })

  // --- Engine ---
  ipcMain.handle('engine:status', async (): Promise<EngineStatus> => engineManager.getStatus())
  ipcMain.handle('engine:startHealthCheck', async () => { engineManager.startHealthCheck(); return { success: true } })
  ipcMain.handle('engine:stopHealthCheck', async () => { engineManager.stopHealthCheck(); return { success: true } })
  ipcMain.handle('engine:checkHealth', async () => engineManager.checkHealth())

  // --- Chat ---
  ipcMain.handle('chat:send', async (event, messages: Array<{ role: string; content: string }>) => {
    const wc = event.sender
    try {
      await engineManager.chatStream(
        messages,
        (token) => wc.send('chat:token', token),
        () => wc.send('chat:complete'),
        (error) => wc.send('chat:error', error)
      )
      return { success: true }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  // --- File System ---
  ipcMain.handle('fs:listDirectory', async (_e, path: string) => toolsManager.listDirectory(path || '.'))
  ipcMain.handle('fs:readFile', async (_e, path: string) => toolsManager.readFile(path))
  ipcMain.handle('fs:writeFile', async (_e, path: string, content: string) => toolsManager.writeFile(path, content))
  ipcMain.handle('fs:searchCode', async (_e, query: string, path: string) => toolsManager.searchCode(query, path || '.'))

  // --- Shell ---
  ipcMain.handle('shell:runCommand', async (_e, command: string, timeout: number) => 
    toolsManager.runCommand(command, timeout || 30000)
  )

  // --- Workspace ---
  ipcMain.handle('workspace:get', async () => ({ path: toolsManager.getWorkspace() }))
  ipcMain.handle('workspace:set', async (_e, path: string) => { toolsManager.setWorkspace(path); return { success: true } })

  // === Backend Management ===

  // Rileva backend disponibili
  ipcMain.handle('backend:detect', async () => {
    return await backendManager.detectAvailableBackends()
  })

  // Configura e avvia un backend
  ipcMain.handle('backend:start', async (_e, config: unknown) => {
    const parsed = BackendConfigSchema.safeParse(config)
    if (!parsed.success) {
      return { success: false, error: 'Configurazione non valida' }
    }
    return await backendManager.startBackend(parsed.data)
  })

  // Ferma il backend
  ipcMain.handle('backend:stop', async () => {
    backendManager.stopBackend()
    return { success: true }
  })

  // === HuggingFace Models ===

  // Ottieni modelli popolari
  ipcMain.handle('models:popular', async (): Promise<ModelSource[]> => {
    return backendManager.getPopularModels()
  })

  // Scarica modello
  ipcMain.handle('models:download', async (event, url: string, name: string) => {
    const wc = event.sender
    try {
      const path = await backendManager.downloadModel(url, name, (progress: DownloadProgress) => {
        wc.send('models:downloadProgress', progress)
      })
      return { success: true, path }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  // Annulla download
  ipcMain.handle('models:cancelDownload', async () => {
    backendManager.cancelDownload()
    return { success: true }
  })

  // Lista modelli scaricati
  ipcMain.handle('models:list', async (): Promise<ModelSource[]> => {
    return backendManager.listDownloadedModels()
  })

  // Elimina modello
  ipcMain.handle('models:delete', async (_e, name: string) => {
    return { success: backendManager.deleteModel(name) }
  })

  // Seleziona file GGUF locale
  ipcMain.handle('models:selectLocal', async () => {
    const path = await backendManager.selectLocalModel()
    return { canceled: !path, path }
  })

  // Ottieni percorso cartella modelli
  ipcMain.handle('models:getDir', async () => {
    return { path: backendManager.getModelsDir() }
  })

  // Apri URL nel browser esterno
  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    const { shell } = require('electron')
    await shell.openExternal(url)
    return { success: true }
  })

  // === Terminal ===

  // Crea nuovo terminale
  ipcMain.handle('terminal:create', async (_e, id: string, cwd?: string) => {
    terminalManager.create(id, cwd)
    return { success: true }
  })

  // Scrivi nel terminale
  ipcMain.handle('terminal:write', async (_e, id: string, data: string) => {
    terminalManager.write(id, data)
    return { success: true }
  })

  // Ridimensiona terminale
  ipcMain.handle('terminal:resize', async (_e, id: string, cols: number, rows: number) => {
    terminalManager.resize(id, cols, rows)
    return { success: true }
  })

  // Distruggi terminale
  ipcMain.handle('terminal:destroy', async (_e, id: string) => {
    terminalManager.destroy(id)
    return { success: true }
  })

  // Lista terminali attivi
  ipcMain.handle('terminal:list', async () => {
    return { terminals: terminalManager.list() }
  })

  // === Conversations ===

  // Ottieni tutte le conversazioni
  ipcMain.handle('conversations:list', async () => {
    const { getConversations } = require('../database')
    return { conversations: getConversations() }
  })

  // Crea nuova conversazione
  ipcMain.handle('conversations:create', async (_e, id: string, title?: string) => {
    const { createConversation } = require('../database')
    const conversation = createConversation(id, title)
    return { success: true, conversation }
  })

  // Aggiorna titolo conversazione
  ipcMain.handle('conversations:updateTitle', async (_e, id: string, title: string) => {
    const { updateConversationTitle } = require('../database')
    updateConversationTitle(id, title)
    return { success: true }
  })

  // Elimina conversazione
  ipcMain.handle('conversations:delete', async (_e, id: string) => {
    const { deleteConversation } = require('../database')
    deleteConversation(id)
    return { success: true }
  })

  // Ottieni messaggi di una conversazione
  ipcMain.handle('conversations:getMessages', async (_e, id: string) => {
    const { getMessages } = require('../database')
    return { messages: getMessages(id) }
  })

  // Aggiungi messaggio a conversazione
  ipcMain.handle('conversations:addMessage', async (_e, conversationId: string, message: unknown) => {
    const { addMessage } = require('../database')
    addMessage(conversationId, message as any)
    return { success: true }
  })
}
