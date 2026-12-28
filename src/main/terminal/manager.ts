/**
 * Terminal Manager - Vero PTY con node-pty
 */

import * as pty from 'node-pty'
import { BrowserWindow } from 'electron'

interface TerminalInstance {
  id: string
  pty: pty.IPty
  cols: number
  rows: number
}

class TerminalManager {
  private terminals: Map<string, TerminalInstance> = new Map()
  private defaultShell: string
  private defaultCwd: string

  constructor() {
    this.defaultShell = process.env.SHELL || '/bin/zsh'
    this.defaultCwd = process.env.HOME || '/Users'
    console.log('[Terminal] Shell:', this.defaultShell)
  }

  /**
   * Crea un nuovo terminale con PTY reale
   */
  create(id: string, cwd?: string): void {
    const workingDir = cwd || this.defaultCwd

    // Crea un vero PTY
    const ptyProcess = pty.spawn(this.defaultShell, [], {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd: workingDir,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8'
      }
    })

    this.terminals.set(id, {
      id,
      pty: ptyProcess,
      cols: 80,
      rows: 24
    })

    // Invia output al renderer
    ptyProcess.onData((data: string) => {
      this.sendToRenderer(id, data)
    })

    // Gestisci chiusura
    ptyProcess.onExit(({ exitCode }: { exitCode: number }) => {
      this.sendToRenderer(id, `\r\n\x1b[33m[Processo terminato con codice ${exitCode}]\x1b[0m\r\n`)
      this.terminals.delete(id)
    })

    console.log(`[Terminal] Created PTY: ${id} in ${workingDir}`)
  }

  /**
   * Scrive nel terminale
   */
  write(id: string, data: string): void {
    const instance = this.terminals.get(id)
    if (!instance) {
      return
    }
    instance.pty.write(data)
  }

  /**
   * Ridimensiona il terminale
   */
  resize(id: string, cols: number, rows: number): void {
    const instance = this.terminals.get(id)
    if (!instance) return

    instance.pty.resize(cols, rows)
    instance.cols = cols
    instance.rows = rows
  }

  /**
   * Invia dati al renderer
   */
  private sendToRenderer(id: string, data: string): void {
    const win = BrowserWindow.getAllWindows()[0]
    if (win && !win.isDestroyed()) {
      win.webContents.send('terminal:data', id, data)
    }
  }

  /**
   * Distrugge un terminale
   */
  destroy(id: string): void {
    const instance = this.terminals.get(id)
    if (instance) {
      try {
        instance.pty.kill()
      } catch {
        // Già terminato
      }
      this.terminals.delete(id)
      console.log(`[Terminal] Destroyed: ${id}`)
    }
  }

  /**
   * Distrugge tutti i terminali
   */
  destroyAll(): void {
    for (const id of this.terminals.keys()) {
      this.destroy(id)
    }
  }

  /**
   * Ottiene la lista dei terminali attivi
   */
  list(): string[] {
    return Array.from(this.terminals.keys())
  }
}

export const terminalManager = new TerminalManager()
