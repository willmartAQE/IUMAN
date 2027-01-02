import { promises as fs } from 'fs'
import { extname, basename } from 'path'
import { BrowserWindow, dialog } from 'electron'
import { modelRouter } from '../routing/modelRouter'
import { mimeForExtension, processAttachmentBuffer, safeText } from './extract'
import type { CodingAttachment, AttachmentAnalysisResult } from '@shared/workspace'

export class AttachmentManager {
  async selectFiles(): Promise<CodingAttachment[]> {
    const result = await dialog.showOpenDialog(BrowserWindow.getAllWindows()[0], {
      title: 'Attach files to Coding chat',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Supported files', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'json', 'yaml', 'yml', 'ts', 'tsx', 'js', 'jsx', 'py', 'html', 'css', 'xml', 'log'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (result.canceled) return []
    if (result.filePaths.length > 10) throw new Error('Attach at most 10 files at a time')
    const attachments: CodingAttachment[] = []
    let total = 0
    for (const path of result.filePaths) {
      const stats = await fs.stat(path)
      total += stats.size
      if (total > 50 * 1024 * 1024) throw new Error('Total attachment size exceeds 50 MB')
      attachments.push(await processAttachmentBuffer(basename(path), await fs.readFile(path), mimeForExtension(extname(path).toLowerCase())))
    }
    return attachments
  }

  async processClipboardImage(request: { name?: string; mimeType: string; dataBase64: string }): Promise<CodingAttachment> {
    const buffer = Buffer.from(request.dataBase64, 'base64')
    if (!request.mimeType.startsWith('image/')) throw new Error('Clipboard attachment is not an image')
    return processAttachmentBuffer(request.name || `screenshot-${Date.now()}.png`, buffer, request.mimeType)
  }

  async analyzeImages(prompt: string, attachments: CodingAttachment[]): Promise<AttachmentAnalysisResult> {
    const images = attachments.filter(attachment => attachment.kind === 'image' && attachment.imageBase64)
    if (images.length === 0) return { success: true, context: '' }
    if (images.length > 4) return { success: false, context: '', error: 'Analyze at most 4 images per message' }
    try {
      const decision = await modelRouter.route(`Analyze attached screenshots and images for a coding task: ${prompt}`, 'vision')
      if (decision.backend !== 'ollama') throw new Error('The selected local backend does not support image input')
      const response = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: decision.model,
          stream: false,
          keep_alive: '5m',
          messages: [{
            role: 'user',
            content: [
              'Analyze the attached image(s) for a software-engineering task.',
              'Transcribe all visible text exactly, including error messages, labels, file names, and code.',
              'Then describe layout, UI state, diagrams, visual defects, and any details relevant to the user request.',
              `User request: ${prompt || 'Read and explain the attachment.'}`
            ].join('\n'),
            images: images.map(image => image.imageBase64)
          }],
          options: { temperature: 0.1, num_ctx: 8192, num_predict: 2048 }
        }),
        signal: AbortSignal.timeout(180000)
      })
      if (!response.ok) throw new Error(`Vision model returned HTTP ${response.status}`)
      const data = await response.json() as { message?: { content?: string }; error?: string }
      const content = data.message?.content?.trim()
      if (!content) throw new Error(data.error || 'Vision model returned no image analysis')
      return { success: true, model: decision.model, context: `IMAGE ANALYSIS (${decision.model}):\n${safeText(content)}` }
    } catch (error) {
      return { success: false, context: '', error: `${(error as Error).message}. Install a vision-capable Ollama model such as gemma3:4b to read screenshots.` }
    }
  }
}

export const attachmentManager = new AttachmentManager()
