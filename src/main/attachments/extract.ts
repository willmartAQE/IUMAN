import { randomUUID } from 'crypto'
import { extname } from 'path'
import mammoth from 'mammoth'
import pdfParse from 'pdf-parse'
import * as XLSX from 'xlsx'
import Papa from 'papaparse'
import type { CodingAttachment } from '@shared/workspace'

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tiff', '.heic'])
const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.json', '.jsonc', '.yaml', '.yml', '.toml', '.ini', '.env', '.xml', '.html', '.htm', '.css', '.scss', '.less', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.sql', '.sh', '.bash', '.zsh', '.ps1', '.log', '.csv'])
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const MAX_CONTEXT_CHARS = 1000000

export function mimeForExtension(extension: string): string {
  return ({
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.tiff': 'image/tiff', '.heic': 'image/heic',
    '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel', '.csv': 'text/csv'
  } as Record<string, string>)[extension] || 'application/octet-stream'
}

export function safeText(value: string): string {
  const cleaned = value.replace(/\0/g, '').trim()
  return cleaned.length > MAX_CONTEXT_CHARS
    ? `${cleaned.slice(0, MAX_CONTEXT_CHARS)}\n\n[Attachment content truncated]`
    : cleaned
}

async function renderPdfPage(pageData: any): Promise<string> {
  const textContent = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false }) as {
    items: Array<{ str?: string; transform?: number[] }>
  }
  let lastY: number | undefined
  let text = ''
  for (const item of textContent.items) {
    const value = item.str || ''
    const y = item.transform?.[5]
    text += lastY === undefined || y === lastY ? value : `\n${value}`
    lastY = y
  }
  return text.trim()
}

export async function processAttachmentBuffer(name: string, buffer: Buffer, suppliedMime: string): Promise<CodingAttachment> {
  if (buffer.length > MAX_FILE_BYTES) throw new Error(`${name} exceeds the 25 MB attachment limit`)
  const extension = extname(name).toLowerCase()
  const mimeType = suppliedMime || mimeForExtension(extension)
  const base = { id: randomUUID(), name, mimeType, size: buffer.length }
  if (mimeType.startsWith('image/') || IMAGE_EXTENSIONS.has(extension)) {
    if (buffer.length > MAX_IMAGE_BYTES) throw new Error(`${name} exceeds the 15 MB image limit`)
    const imageBase64 = buffer.toString('base64')
    return { ...base, kind: 'image', context: `Image attachment: ${name} (${mimeType}, ${buffer.length} bytes).`, imageBase64, previewDataUrl: `data:${mimeType};base64,${imageBase64}` }
  }
  if (extension === '.pdf') {
    const pages: string[] = []
    const parsed = await pdfParse(buffer, {
      pagerender: async pageData => {
        const text = await renderPdfPage(pageData)
        pages.push(text)
        return text
      }
    })
    const pageSections = pages.map((page, index) => `--- PDF PAGE ${index + 1} OF ${parsed.numpages} ---\n${page}`).join('\n\n')
    return {
      ...base,
      kind: 'document',
      context: `PDF ${name}\nPages: ${parsed.numpages}\nRendered pages: ${pages.length}\n\n${safeText(pageSections || parsed.text)}`
    }
  }
  if (extension === '.docx') {
    const parsed = await mammoth.extractRawText({ buffer })
    return { ...base, kind: 'document', context: `Word document ${name}:\n${safeText(parsed.value)}` }
  }
  if (extension === '.xlsx' || extension === '.xls') {
    const workbook = XLSX.read(buffer, { type: 'buffer' })
    const content = workbook.SheetNames.slice(0, 20).map(sheetName => `## Sheet: ${sheetName}\n${XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName], { blankrows: false })}`).join('\n\n')
    return { ...base, kind: 'data', context: `Spreadsheet ${name}:\n${safeText(content)}` }
  }
  if (extension === '.csv') {
    const parsed = Papa.parse<string[]>(buffer.toString('utf-8'), { skipEmptyLines: true, preview: 2000 })
    return { ...base, kind: 'data', context: `CSV ${name}:\n${safeText(parsed.data.map(row => row.join(', ')).join('\n'))}` }
  }
  if (TEXT_EXTENSIONS.has(extension) || mimeType.startsWith('text/')) {
    return { ...base, kind: 'text', context: `File ${name}:\n${safeText(buffer.toString('utf-8'))}` }
  }
  return { ...base, kind: 'binary', context: `Binary attachment ${name} (${mimeType}, ${buffer.length} bytes). Its contents could not be converted to text.` }
}
