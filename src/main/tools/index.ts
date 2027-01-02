/**
 * Tool per filesystem, shell e web.
 * Tutte le operazioni filesystem sono limitate al workspace aperto.
 */

import { existsSync, promises as fs } from 'fs'
import { join, relative, resolve, dirname } from 'path'
import { spawn } from 'child_process'
import type { ToolResult, FileInfo, SearchResult } from './types'

/**
 * Gestore dei tool per l'agente.
 * Mantiene il percorso del workspace e valida tutte le operazioni.
 */
export class ToolsManager {
  private workspacePath: string | null = null
  private allowedCommands: string[] = ['npm', 'node', 'git', 'python3', 'pip3', 'ls', 'cat', 'mkdir', 'rm', 'cp', 'mv', 'echo']

  /**
   * Imposta il workspace corrente.
   */
  setWorkspace(path: string): void {
    this.workspacePath = path
  }

  /**
   * Ottiene il workspace corrente.
   */
  getWorkspace(): string | null {
    return this.workspacePath
  }

  /**
   * Valida che il percorso sia dentro il workspace.
   */
  private validatePath(path: string): { valid: boolean; fullPath?: string; error?: string } {
    if (!this.workspacePath) {
      return { valid: false, error: 'No workspace is open' }
    }

    // Risolvi il percorso completo
    const fullPath = path.startsWith('/') ? path : join(this.workspacePath, path)

    // Verifica che sia dentro il workspace
    const relativePath = relative(this.workspacePath, fullPath)
    if (relativePath.startsWith('..') || relativePath.startsWith('/')) {
      return { valid: false, error: 'Path is outside the workspace' }
    }

    return { valid: true, fullPath }
  }

  /**
   * Legge il contenuto di un file.
   */
  async readFile(path: string): Promise<ToolResult> {
    const validation = this.validatePath(path)
    if (!validation.valid) {
      return { success: false, error: validation.error }
    }

    try {
      const content = await fs.readFile(validation.fullPath!, 'utf-8')
      return { success: true, data: { path, content } }
    } catch (error) {
      return { success: false, error: `File read error: ${(error as Error).message}` }
    }
  }

  /**
   * Scrive un file (con conferma utente gestita a livello superiore).
   */
  async writeFile(path: string, content: string): Promise<ToolResult> {
    const validation = this.validatePath(path)
    if (!validation.valid) {
      return { success: false, error: validation.error }
    }

    try {
      // Crea le directory necessarie
      const dir = dirname(validation.fullPath!)
      await fs.mkdir(dir, { recursive: true })

      await fs.writeFile(validation.fullPath!, content, 'utf-8')
      return { success: true, data: { path, size: content.length } }
    } catch (error) {
      return { success: false, error: `File write error: ${(error as Error).message}` }
    }
  }

  /**
   * Elenca il contenuto di una directory.
   */
  async listDirectory(path: string = '.'): Promise<ToolResult> {
    const validation = this.validatePath(path)
    if (!validation.valid) {
      return { success: false, error: validation.error }
    }

    try {
      const entries = await fs.readdir(validation.fullPath!, { withFileTypes: true })
      const items: FileInfo[] = await Promise.all(
        entries.map(async (entry): Promise<FileInfo> => {
          const fullPath = join(validation.fullPath!, entry.name)
          const stats = entry.isSymbolicLink()
            ? await fs.lstat(fullPath).catch(() => null)
            : await fs.stat(fullPath).catch(() => null)

          return {
            name: entry.name,
            path: relative(this.workspacePath!, fullPath),
            type: entry.isDirectory() ? 'directory' : 'file',
            size: stats?.size,
            modified: stats?.mtimeMs
          }
        })
      )

      // Ordina: directory prima, poi file, alfabetico
      items.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
        return a.name.localeCompare(b.name)
      })

      return { success: true, data: items }
    } catch (error) {
      return { success: false, error: `Directory read error: ${(error as Error).message}` }
    }
  }

  /**
   * Cerca testo nel codice usando grep (semplificato, ripgrep richiede binario).
   */
  async searchCode(query: string, path: string = '.'): Promise<ToolResult> {
    const validation = this.validatePath(path)
    if (!validation.valid) {
      return { success: false, error: validation.error }
    }

    try {
      // Per ora usiamo grep nativo
      const results: SearchResult[] = []

      // Implementazione semplificata con grep
      const grepProcess = spawn('grep', ['-rn', '--include=*.ts', '--include=*.tsx', '--include=*.js', '--include=*.jsx', '--include=*.py', '--include=*.md', query, validation.fullPath!])

      const output = await new Promise<string>((resolve, reject) => {
        let stdout = ''
        let stderr = ''
        grepProcess.stdout.on('data', (data) => stdout += data)
        grepProcess.stderr.on('data', (data) => stderr += data)
        grepProcess.on('close', (code) => {
          if (code === 0 || code === 1) resolve(stdout) // grep restituisce 1 se non trova nulla
          else resolve(stdout || stderr)
        })
        grepProcess.on('error', reject)
      })

      // Parsa output
      output.split('\n').filter(Boolean).forEach((line: string) => {
        const match = line.match(/^([^:]+):(\d+):(.*)$/)
        if (match) {
          results.push({
            path: relative(this.workspacePath!, match[1]),
            line: parseInt(match[2]),
            column: 0,
            content: match[3].trim()
          })
        }
      })

      return { success: true, data: results.slice(0, 100) } // Limita risultati
    } catch (error) {
      return { success: false, error: `Search error: ${(error as Error).message}` }
    }
  }

  /**
   * Scarica il contenuto di una pagina web.
   */
  async webFetch(url: string): Promise<ToolResult> {
    try {
      // Validazione URL
      const parsedUrl = new URL(url)
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return { success: false, error: 'Unsupported protocol. Use HTTP or HTTPS.' }
      }

      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      })

      if (!response.ok) {
        return { success: false, error: `HTTP error: ${response.status} ${response.statusText}` }
      }

      const contentType = response.headers.get('content-type') || ''
      let content: string

      if (contentType.includes('application/json')) {
        const json = await response.json()
        content = JSON.stringify(json, null, 2)
      } else {
        // Per HTML e altri contenuti di testo
        content = await response.text()

        // Se è HTML, estrai il contenuto testuale principale
        if (contentType.includes('text/html')) {
          // Rimuovi script, style, e tag vari per ottenere testo pulito
          content = content
            .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
            .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
            .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, '')
            .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, '')
            .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 15000) // Limita a 15KB di testo
        }
      }

      return {
        success: true,
        data: {
          url,
          contentType,
          content: content.slice(0, 20000) // Limita a 20KB totali
        }
      }
    } catch (error) {
      return { success: false, error: `Fetch error: ${(error as Error).message}` }
    }
  }

  /**
   * Ottiene informazioni su un repository GitHub.
   */
  async githubFetch(owner: string, repo: string, path: string = ''): Promise<ToolResult> {
    try {
      // Costruisci l'URL dell'API GitHub
      let apiUrl = `https://api.github.com/repos/${owner}/${repo}`

      if (path) {
        // Se c'è un path, ottieni il contenuto del file/directory
        apiUrl += `/contents/${path}`
      }

      const response = await fetch(apiUrl, {
        headers: {
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'IUMAN-IDE'
        }
      })

      if (!response.ok) {
        if (response.status === 404) {
          return { success: false, error: 'Repository or path not found' }
        }
        return { success: false, error: `GitHub API error: ${response.status}` }
      }

      const data = await response.json()

      // Se è un file, decodifica il contenuto base64
      if (data.type === 'file' && data.content) {
        const content = Buffer.from(data.content, 'base64').toString('utf-8')
        return {
          success: true,
          data: {
            type: 'file',
            name: data.name,
            path: data.path,
            size: data.size,
            content: content.slice(0, 20000)
          }
        }
      }

      // Se è una directory, lista i contenuti
      if (Array.isArray(data)) {
        const items = data.map((item: { name: string; type: string; path: string; size?: number }) => ({
          name: item.name,
          type: item.type,
          path: item.path,
          size: item.size
        }))
        return {
          success: true,
          data: {
            type: 'directory',
            path,
            items
          }
        }
      }

      // Info del repository
      return {
        success: true,
        data: {
          type: 'repo',
          name: data.name,
          fullName: data.full_name,
          description: data.description,
          stars: data.stargazers_count,
          language: data.language,
          url: data.html_url
        }
      }
    } catch (error) {
      return { success: false, error: `GitHub error: ${(error as Error).message}` }
    }
  }

  private normalizeLocalExecutables(command: string): string {
    const python3 = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].find(existsSync)
    const pip3 = ['/opt/homebrew/bin/pip3', '/usr/local/bin/pip3', '/usr/bin/pip3'].find(existsSync)
    let normalized = command
    if (python3) normalized = normalized.replace(/(^|(?:&&|\|\||;)\s*)python3?(?=\s|$)/g, `$1${python3}`)
    if (pip3) normalized = normalized.replace(/(^|(?:&&|\|\||;)\s*)pip3?(?=\s|$)/g, `$1${pip3}`)
    return normalized
  }

  /**
   * Esegue un comando shell.
   * @param onChunk callback opzionale invocato man mano che arriva output
   *                (stdout/stderr), per mostrarlo live nell'UI invece di
   *                aspettare la fine del comando.
   */
  async runCommand(
    command: string,
    timeout: number = 30000,
    onChunk?: (chunk: string, stream: 'stdout' | 'stderr') => void
  ): Promise<ToolResult> {
    if (!this.workspacePath) {
      return { success: false, error: 'No workspace is open' }
    }

    // Per ora accettiamo tutti i comandi (la conferma è gestita a livello superiore)

    try {
      const normalizedCommand = this.normalizeLocalExecutables(command)
      const result = await new Promise<{ stdout: string; stderr: string; exitCode: number | null }>((resolve, reject) => {
        const proc = spawn('sh', ['-c', normalizedCommand], {
          cwd: this.workspacePath!,
          env: { ...process.env, TERM: 'xterm-256color' }
        })

        let stdout = ''
        let stderr = ''

        proc.stdout.on('data', (data) => {
          const text = data.toString()
          stdout += text
          onChunk?.(text, 'stdout')
        })
        proc.stderr.on('data', (data) => {
          const text = data.toString()
          stderr += text
          onChunk?.(text, 'stderr')
        })

        const timer = setTimeout(() => {
          proc.kill()
          reject(new Error('Command timed out'))
        }, timeout)

        proc.on('close', (code) => {
          clearTimeout(timer)
          resolve({ stdout, stderr, exitCode: code })
        })

        proc.on('error', reject)
      })

      return {
        success: result.exitCode === 0,
        data: {
          stdout: result.stdout.slice(0, 10000), // Limita output
          stderr: result.stderr.slice(0, 1000),
          exitCode: result.exitCode,
          commandUsed: normalizedCommand !== command ? normalizedCommand : undefined
        },
        error: result.exitCode === 0 ? undefined : `Command exited with code ${result.exitCode}`
      }
    } catch (error) {
      return { success: false, error: `Execution error: ${(error as Error).message}` }
    }
  }
}

// Singleton
export const toolsManager = new ToolsManager()
