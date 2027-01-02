import { BrowserWindow, ipcMain } from 'electron'
import { semanticIndexManager } from './manager'

export function registerIndexingIpcHandlers(): void {
  semanticIndexManager.onStatus(status => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('indexing:status', status)
    }
  })
  ipcMain.handle('indexing:status', async () => semanticIndexManager.getStatus())
  ipcMain.handle('indexing:refresh', async (_event, force?: boolean) => semanticIndexManager.refresh(Boolean(force)))
  ipcMain.handle('indexing:search', async (_event, query: string, limit?: number) => semanticIndexManager.search(String(query || ''), Number(limit) || 10))
}
