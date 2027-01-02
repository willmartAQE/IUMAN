import { ipcMain } from 'electron'
import { z } from 'zod'
import { steeringManager } from './manager'
import { toolsManager } from '../tools'

const SteeringIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
const SteeringDocumentSchema = z.object({
  id: SteeringIdSchema,
  title: z.string().min(1).max(120),
  inclusion: z.enum(['always', 'fileMatch', 'manual']),
  fileMatch: z.array(z.string().max(300)).max(30),
  content: z.string().max(100000),
  updatedAt: z.number()
})

function requireWorkspace(): string {
  const workspace = toolsManager.getWorkspace()
  if (!workspace) throw new Error('Open a workspace before using Steering')
  return workspace
}

export function registerSteeringIpcHandlers(): void {
  ipcMain.handle('steering:list', async () => {
    try {
      return { success: true, documents: await steeringManager.list(requireWorkspace()) }
    } catch (error) {
      return { success: false, documents: [], error: (error as Error).message }
    }
  })

  ipcMain.handle('steering:get', async (_event, id: string) => {
    try {
      return { success: true, document: await steeringManager.get(requireWorkspace(), SteeringIdSchema.parse(id)) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('steering:create', async (_event, title: string) => {
    try {
      const parsedTitle = z.string().min(1).max(120).parse(title)
      return { success: true, document: await steeringManager.create(requireWorkspace(), parsedTitle) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('steering:save', async (_event, document: unknown) => {
    try {
      return { success: true, document: await steeringManager.save(requireWorkspace(), SteeringDocumentSchema.parse(document)) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('steering:delete', async (_event, id: string) => {
    try {
      await steeringManager.delete(requireWorkspace(), SteeringIdSchema.parse(id))
      return { success: true }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('steering:generateDefaults', async () => {
    try {
      return { success: true, documents: await steeringManager.generateDefaults(requireWorkspace()) }
    } catch (error) {
      return { success: false, documents: [], error: (error as Error).message }
    }
  })

  ipcMain.handle('steering:preview', async (_event, request: { filePaths?: string[]; prompt?: string }) => {
    try {
      const parsed = z.object({
        filePaths: z.array(z.string().max(1000)).max(50).optional(),
        prompt: z.string().max(20000).optional()
      }).parse(request || {})
      return {
        success: true,
        context: await steeringManager.buildContext(requireWorkspace(), parsed.filePaths || [], parsed.prompt || '')
      }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })
}
