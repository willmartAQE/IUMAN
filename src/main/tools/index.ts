/**
 * Tool per filesystem e shell.
 * Tutte le operazioni sono limitate al workspace aperto.
 */

import { promises as fs } from 'fs'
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
      return { valid: false, error: 'Nessun workspace aperto' }
    }

    // Risolvi il percorso completo
    const fullPath = path.startsWith('/') ? path : join(this.workspacePath, path)
    
    // Verifica che sia dentro il workspace
    const relativePath = relative(this.workspacePath, fullPath)
    if (relativePath.startsWith('..') || relativePath.startsWith('/')) {
      return { valid: false, error: 'Percorso fuori dal workspace' }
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
      return { success: false, error: `Errore lettura file: ${(error as Error).message}` }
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
      return { success: false, error: `Errore scrittura file: ${(error as Error).message}` }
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
      return { success: false, error: `Errore lettura directory: ${(error as Error).message}` }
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
      return { success: false, error: `Errore ricerca: ${(error as Error).message}` }
    }
  }

  /**
   * Esegue un comando shell.
   */
  async runCommand(command: string, timeout: number = 30000): Promise<ToolResult> {
    if (!this.workspacePath) {
      return { success: false, error: 'Nessun workspace aperto' }
    }

    // Verifica che il comando sia nella whitelist o chiedi conferma
    const cmdParts = command.split(' ')
    const baseCmd = cmdParts[0]
    
    // Per ora accettiamo tutti i comandi (la conferma è gestita a livello superiore)
    
    try {
      const result = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
        const proc = spawn('sh', ['-c', command], {
          cwd: this.workspacePath!,
          env: { ...process.env, TERM: 'xterm-256color' }
        })

        let stdout = ''
        let stderr = ''

        proc.stdout.on('data', (data) => stdout += data)
        proc.stderr.on('data', (data) => stderr += data)

        const timer = setTimeout(() => {
          proc.kill()
          reject(new Error('Comando interrotto per timeout'))
        }, timeout)

        proc.on('close', (code) => {
          clearTimeout(timer)
          resolve({ stdout, stderr })
        })

        proc.on('error', reject)
      })

      return { 
        success: true, 
        data: { 
          stdout: result.stdout.slice(0, 10000), // Limita output
          stderr: result.stderr.slice(0, 1000)
        } 
      }
    } catch (error) {
      return { success: false, error: `Errore esecuzione: ${(error as Error).message}` }
    }
  }
}

// Singleton
export const toolsManager = new ToolsManager()
