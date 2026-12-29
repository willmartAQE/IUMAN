/**
 * Terminal Manager - Stub (node-pty disabled for build)
 */

import { BrowserWindow } from 'electron'

class TerminalManager {
  private terminals: Set<string> = new Set()

  create(id: string, cwd?: string): void {
    this.terminals.add(id)
    console.log(`[Terminal] Created stub terminal: ${id}`)
  }

  write(id: string, data: string): void {
    // Stub - does nothing
  }

  resize(id: string, cols: number, rows: number): void {
    // Stub - does nothing
  }

  destroy(id: string): void {
    this.terminals.delete(id)
    console.log(`[Terminal] Destroyed: ${id}`)
  }

  list(): string[] {
    return Array.from(this.terminals)
  }
}

export const terminalManager = new TerminalManager()
