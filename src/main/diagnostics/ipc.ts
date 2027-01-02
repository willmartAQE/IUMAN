import { BrowserWindow, ipcMain } from 'electron'
import { diagnosticsManager } from './manager'

export function registerDiagnosticsIpcHandlers(): void {
  ipcMain.handle('diagnostics:get', async () => ({ diagnostics: diagnosticsManager.getDiagnostics() }))
  ipcMain.handle('diagnostics:run', async (_event, mode: 'problems' | 'tests' | 'build') => {
    try {
      return await diagnosticsManager.run(mode, message => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('diagnostics:progress', { mode, message })
        }
      })
    } catch (error) {
      return { success: false, diagnostics: [], commands: [], error: (error as Error).message }
    }
  })
  ipcMain.handle('diagnostics:cancel', async () => {
    diagnosticsManager.cancel()
    return { success: true }
  })
}
