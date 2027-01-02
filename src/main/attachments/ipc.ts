import { ipcMain } from 'electron'
import { attachmentManager } from './manager'
import type { CodingAttachment } from '@shared/workspace'

export function registerAttachmentIpcHandlers(): void {
  ipcMain.handle('attachments:select', async () => {
    try { return { success: true, attachments: await attachmentManager.selectFiles() } }
    catch (error) { return { success: false, attachments: [], error: (error as Error).message } }
  })
  ipcMain.handle('attachments:clipboardImage', async (_event, request: { name?: string; mimeType: string; dataBase64: string }) => {
    try { return { success: true, attachment: await attachmentManager.processClipboardImage(request) } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })
  ipcMain.handle('attachments:csvPreview', async (_event, attachmentId: string, path?: string) => {
    return attachmentManager.buildCsvExport(String(attachmentId), typeof path === 'string' ? path : undefined)
  })
  ipcMain.handle('attachments:analyzeImages', async (_event, prompt: string, attachments: CodingAttachment[]) => {
    return attachmentManager.analyzeImages(String(prompt || ''), Array.isArray(attachments) ? attachments : [])
  })
}
