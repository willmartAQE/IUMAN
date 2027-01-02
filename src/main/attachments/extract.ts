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
const MAX_CONTEXT_CHARS = 100000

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

export interface StructuredFootballRow {
  role: string
  quotation: number
  player: string
  team: string
  age: number
}

export interface StructuredFootballTable {
  rows: StructuredFootballRow[]
  csv: string
  summary: string
}

function csvCell(value: string | number): string {
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function parseFantacalcioListText(text: string): StructuredFootballTable | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map(line => line.trim()).filter(Boolean)
  const declaredTotal = Number(lines.find(line => /\d+ calciatori in elenco/i.test(line))?.match(/(\d+)\s+calciatori/i)?.[1] || 0)
  const expectedByRole = new Map<string, number>()
  const rows: StructuredFootballRow[] = []
  let role = ''
  for (let index = 0; index < lines.length; index++) {
    const category = lines[index].match(/^(PORTIERI|DIFENSORI|CENTROCAMPISTI|ATTACCANTI)(?:\s+segue)?(\d+)$/i)
    if (category) {
      role = category[1].toUpperCase()
      if (!expectedByRole.has(role)) expectedByRole.set(role, Number(category[2]))
      continue
    }
    if (!role || lines[index] === 'QCALCIATORESQUADRAETÀPRESO') continue
    if (/^(?:fantacalcio-online\.com|In verde|Listone Serie A|FANTACALCIO)/i.test(lines[index])) continue
    const player = lines[index].match(/^(\d+)([^\d].+)$/)
    if (!player) continue
    const team = lines[index + 1]
    const age = lines[index + 2]
    if (!/^[A-Z]{2,4}$/.test(team || '') || !/^\d{1,2}$/.test(age || '')) continue
    rows.push({ role, quotation: Number(player[1]), player: player[2].trim(), team, age: Number(age) })
    index += 2
  }
  if (rows.length === 0 || !expectedByRole.size) return null
  for (const [category, expected] of expectedByRole) {
    const actual = rows.filter(row => row.role === category).length
    if (actual !== expected) throw new Error(`Structured PDF extraction is incomplete for ${category}: expected ${expected}, found ${actual}`)
  }
  if (declaredTotal && rows.length !== declaredTotal) throw new Error(`Structured PDF extraction is incomplete: expected ${declaredTotal} rows, found ${rows.length}`)
  const csv = [
    'Q,CALCIATORE,SQUADRA,ETÀ,PRESO,RUOLO',
    ...rows.map(row => [row.quotation, row.player, row.team, row.age, '', row.role].map(csvCell).join(','))
  ].join('\n') + '\n'
  return {
    rows,
    csv,
    summary: `${rows.length} players extracted across ${expectedByRole.size} roles (${[...expectedByRole].map(([name, count]) => `${name}: ${count}`).join(', ')})`
  }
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
    const parsed = await pdfParse(buffer)
    const table = parseFantacalcioListText(parsed.text)
    const summary = table ? `\nStructured table detected: ${table.summary}. PRESO is empty in the source; values are not shifted from the next row.\n` : '\n'
    return { ...base, kind: 'document', context: `PDF ${name}:${summary}${safeText(parsed.text)}` }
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
