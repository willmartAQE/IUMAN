import { ipcMain } from 'electron'
import { mcpManager } from './manager'

export function registerMcpIpcHandlers(): void {
  ipcMain.handle('mcp:getConfiguration', async () => {
    try {
      return { success: true, configuration: await mcpManager.getConfiguration() }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('mcp:saveWorkspaceConfig', async (_event, config: unknown) => {
    try {
      return { success: true, configuration: await mcpManager.saveWorkspaceConfig(config) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('mcp:createStarterPack', async () => {
    try {
      return { success: true, configuration: await mcpManager.createStarterPack() }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('mcp:trustAndConnect', async (_event, name: string) => {
    try {
      return { success: true, servers: await mcpManager.trustAndConnect(String(name)) }
    } catch (error) {
      return { success: false, servers: await mcpManager.listServers().catch(() => []), error: (error as Error).message }
    }
  })

  ipcMain.handle('mcp:connect', async (_event, name: string) => {
    try {
      await mcpManager.connect(String(name))
      return { success: true, servers: await mcpManager.listServers() }
    } catch (error) {
      return { success: false, servers: await mcpManager.listServers().catch(() => []), error: (error as Error).message }
    }
  })

  ipcMain.handle('mcp:disconnect', async (_event, name: string) => {
    try {
      await mcpManager.disconnect(String(name))
      return { success: true, servers: await mcpManager.listServers() }
    } catch (error) {
      return { success: false, servers: await mcpManager.listServers().catch(() => []), error: (error as Error).message }
    }
  })
}
