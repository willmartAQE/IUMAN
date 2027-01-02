import { ipcMain } from 'electron'
import { validationManager } from './manager'

export function registerValidationIpcHandlers(): void {
  ipcMain.handle('validation:getConfiguration', async () => {
    try { return { success: true, configuration: await validationManager.getConfiguration() } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })

  ipcMain.handle('validation:saveConfiguration', async (_event, config: unknown) => {
    try { return { success: true, configuration: await validationManager.saveConfiguration(config) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })

  ipcMain.handle('validation:trust', async () => {
    try { return { success: true, configuration: await validationManager.trust() } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })

  ipcMain.handle('validation:discoverCommands', async () => {
    try { return { success: true, commands: await validationManager.discoverCommands() } }
    catch (error) { return { success: false, commands: [], error: (error as Error).message } }
  })
}
