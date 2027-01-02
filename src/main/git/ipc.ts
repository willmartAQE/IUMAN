import { ipcMain } from 'electron'
import { gitWorkspaceManager } from './manager'

export function registerGitIpcHandlers(): void {
  ipcMain.handle('git:status', async () => gitWorkspaceManager.status())
  ipcMain.handle('git:diff', async (_event, path?: string, staged?: boolean) => {
    try { return { success: true, diff: await gitWorkspaceManager.diff(path, Boolean(staged)) } }
    catch (error) { return { success: false, diff: '', error: (error as Error).message } }
  })
  ipcMain.handle('git:stage', async (_event, paths: string[]) => {
    try { return { success: true, status: await gitWorkspaceManager.stage(paths) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:unstage', async (_event, paths: string[]) => {
    try { return { success: true, status: await gitWorkspaceManager.unstage(paths) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:commit', async (_event, message: string) => {
    try { return { success: true, status: await gitWorkspaceManager.commit(message) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:createBranch', async (_event, name: string) => {
    try { return { success: true, status: await gitWorkspaceManager.createBranch(name) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:checkoutBranch', async (_event, name: string) => {
    try { return { success: true, status: await gitWorkspaceManager.checkoutBranch(name) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:push', async () => {
    try { return { success: true, status: await gitWorkspaceManager.push() } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:pull', async () => {
    try { return { success: true, status: await gitWorkspaceManager.pull() } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('git:discard', async (_event, path: string) => {
    try { return { success: true, ...(await gitWorkspaceManager.discard(path)) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
}
