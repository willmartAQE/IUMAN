import { ipcMain, dialog, BrowserWindow } from 'electron'
import { z } from 'zod'

// Schema di validazione per i messaggi IPC
const SettingsSchema = z.object({
  engineBaseUrl: z.string().url(),
  enginePort: z.number().int().min(1).max(65535),
  modelName: z.string().min(1),
  contextLength: z.number().int().min(2048).max(128000),
  maxTokens: z.number().int().min(256).max(32768)
})

const FileReadSchema = z.object({
  path: z.string()
})

const DirectoryListSchema = z.object({
  path: z.string()
})

/**
 * Registra tutti gli handler IPC del main process.
 * M0: solo handler di base per settings e info app.
 * Gli handler per agent, tools, browser verranno aggiunti nelle milestone successive.
 */
export function registerIpcHandlers(): void {
  // --- Settings ---
  ipcMain.handle('settings:get', async () => {
    // M0: ritorna settings di default. Persistenza su SQLite in M1.
    return {
      engineBaseUrl: 'http://127.0.0.1',
      enginePort: 8080,
      modelName: 'default',
      contextLength: 16384,
      maxTokens: 4096
    }
  })

  ipcMain.handle('settings:save', async (_event, data: unknown) => {
    const parsed = SettingsSchema.safeParse(data)
    if (!parsed.success) {
      return { success: false, error: 'Dati settings non validi' }
    }
    // M0: salva in memoria. Persistenza su SQLite in M1.
    return { success: true }
  })

  // --- Info app ---
  ipcMain.handle('app:info', async () => {
    return {
      name: 'LocalGravity',
      version: '0.1.0',
      platform: process.platform,
      arch: process.arch
    }
  })

  // --- Dialog: selezione cartella workspace ---
  ipcMain.handle('dialog:openWorkspace', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, path: null }
    }
    return { canceled: false, path: result.filePaths[0] }
  })

  // --- Engine status (placeholder M0) ---
  ipcMain.handle('engine:status', async () => {
    return {
      running: false,
      endpoint: null,
      modelName: null,
      error: null
    }
  })
}
