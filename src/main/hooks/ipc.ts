import { ipcMain } from 'electron'
import { hookManager } from './manager'

export function registerHookIpcHandlers(): void {
  ipcMain.handle('hooks:getConfiguration', async () => {
    try {
      return { success: true, configuration: await hookManager.getConfiguration() }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('hooks:saveWorkspaceConfig', async (_event, config: unknown) => {
    try {
      return { success: true, configuration: await hookManager.saveWorkspaceConfig(config) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('hooks:trust', async (_event, id: string) => {
    try {
      return { success: true, hooks: await hookManager.trustHook(String(id)) }
    } catch (error) {
      return { success: false, hooks: await hookManager.listHooks().catch(() => []), error: (error as Error).message }
    }
  })

  ipcMain.handle('hooks:test', async (_event, event: string) => {
    try {
      const result = await hookManager.runEvent(event as never, { test: true, path: 'src/example.ts' })
      return { success: true, result, hooks: await hookManager.listHooks() }
    } catch (error) {
      return { success: false, hooks: await hookManager.listHooks().catch(() => []), error: (error as Error).message }
    }
  })
}
