import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { existsSync, statSync } from 'fs'
import { basename } from 'path'
import { homedir } from 'os'
import { randomUUID } from 'crypto'
import type { WebContents } from 'electron'

interface TerminalSession {
  id: string
  cwd: string
  inputBuffer: string
  outputBuffer: string
  commandQueue: string[]
  commandRunning: boolean
  completionMarker: string | null
  shell: ChildProcessWithoutNullStreams
  sender: WebContents
  destroying: boolean
}

/**
 * Terminale shell persistente senza node-pty.
 *
 * Mantiene la stessa zsh per tutta la sessione, quindi preserva cwd,
 * variabili esportate, alias, funzioni e ambienti attivati tra comandi.
 * Non supporta applicazioni fullscreen che richiedono un vero PTY (vim,
 * top), ma evita dipendenze native fragili su macOS/Apple Silicon.
 */
export class TerminalManager {
  private terminals = new Map<string, TerminalSession>()
  private readonly shellPath = process.env.SHELL || '/bin/zsh'

  create(id: string, cwd: string | undefined, sender: WebContents): void {
    this.destroy(id)

    const initialCwd = cwd && this.isDirectory(cwd) ? cwd : homedir()
    const shell = spawn(this.shellPath, ['-f'], {
      cwd: initialCwd,
      env: { ...process.env, TERM: 'xterm-256color', FORCE_COLOR: '1' },
      stdio: 'pipe',
      detached: true
    })

    const session: TerminalSession = {
      id,
      cwd: initialCwd,
      inputBuffer: '',
      outputBuffer: '',
      commandQueue: [],
      commandRunning: false,
      completionMarker: null,
      shell,
      sender,
      destroying: false
    }

    this.terminals.set(id, session)
    this.attachShellListeners(session)
    this.send(session, '\x1b[2J\x1b[H')
    this.send(session, 'IUMAN Terminal (persistent shell)\r\n')
    this.send(session, 'Supports shell state, live output, Ctrl+C, and cd.\r\n\r\n')
    this.showPrompt(session)
    console.log(`[Terminal] Created persistent shell: ${id} (${initialCwd})`)
  }

  write(id: string, data: string): void {
    const session = this.terminals.get(id)
    if (!session) return

    if (session.commandRunning) {
      if (data.includes('\x03')) {
        this.interrupt(session)
      } else {
        // Consente input per comandi che leggono da stdin. Senza PTY il
        // processo spesso non fa echo, quindi lo mostriamo localmente.
        const normalized = data.replace(/\r/g, '\n')
        session.shell.stdin.write(normalized)
        this.send(session, data.replace(/\r/g, '\r\n'))
      }
      return
    }

    for (let i = 0; i < data.length; i++) {
      const ch = data[i]

      if (ch === '\x03') {
        session.inputBuffer = ''
        this.send(session, '^C\r\n')
        this.showPrompt(session)
        continue
      }

      if (ch === '\x7f' || ch === '\b') {
        if (session.inputBuffer.length > 0) {
          session.inputBuffer = session.inputBuffer.slice(0, -1)
          this.send(session, '\b \b')
        }
        continue
      }

      if (ch === '\r' || ch === '\n') {
        if (ch === '\n' && i > 0 && data[i - 1] === '\r') continue
        const command = session.inputBuffer.trim()
        session.inputBuffer = ''
        this.send(session, '\r\n')
        if (command) this.submitCommand(session, command)
        else if (!session.commandRunning && session.commandQueue.length === 0) this.showPrompt(session)
        continue
      }

      // Le sequenze freccia/funzione richiedono line editing da PTY.
      if (ch === '\x1b') break

      if (ch >= ' ') {
        session.inputBuffer += ch
        this.send(session, ch)
      }
    }
  }

  resize(_id: string, _cols: number, _rows: number): void {
    // Nessun PTY da ridimensionare. API mantenuta per compatibilità.
  }

  destroy(id: string): void {
    const session = this.terminals.get(id)
    if (!session) return

    session.destroying = true
    if (!session.shell.killed) {
      try {
        // Termina l'intero gruppo (shell ed eventuale comando figlio).
        process.kill(-session.shell.pid!, 'SIGTERM')
      } catch {
        session.shell.kill('SIGTERM')
      }
    }
    this.terminals.delete(id)
    console.log(`[Terminal] Destroyed: ${id}`)
  }

  list(): string[] {
    return Array.from(this.terminals.keys())
  }

  private submitCommand(session: TerminalSession, command: string): void {
    if (session.commandRunning) {
      session.commandQueue.push(command)
      return
    }
    this.execute(session, command)
  }

  private execute(session: TerminalSession, command: string): void {
    if (command === 'clear' || command === 'reset') {
      this.send(session, '\x1b[2J\x1b[H')
      this.showPrompt(session)
      return
    }

    const marker = `__LG_DONE_${randomUUID().replace(/-/g, '')}__`
    session.commandRunning = true
    session.completionMarker = marker

    // Il comando e il marker vengono eseguiti nella STESSA shell. Questo
    // conserva export/source/alias/funzioni/cd. Il marker comunica al main
    // process exit code e nuova PWD senza mostrarli all'utente.
    const framedCommand = [
      command,
      '__lg_status=$?',
      `printf '\\n${marker}:%s:%s\\n' "$__lg_status" "$PWD"`
    ].join('\n') + '\n'

    session.shell.stdin.write(framedCommand)
  }

  private attachShellListeners(session: TerminalSession): void {
    session.shell.stdout.on('data', data => {
      session.outputBuffer += data.toString()
      this.flushCompleteLines(session)
    })

    session.shell.stderr.on('data', data => {
      this.send(session, this.toTerminalText(data.toString()))
    })

    session.shell.on('error', error => {
      this.send(session, `Shell error: ${error.message}\r\n`)
    })

    session.shell.on('close', code => {
      // Scarica eventuale output senza newline rimasto nel buffer.
      if (session.outputBuffer) {
        this.send(session, this.toTerminalText(session.outputBuffer))
        session.outputBuffer = ''
      }

      if (!session.destroying && this.terminals.has(session.id)) {
        session.commandRunning = false
        session.completionMarker = null
        this.send(session, `\r\n[Shell exited with code ${code ?? '?'}]\r\n`)
        if (!session.sender.isDestroyed()) {
          session.sender.send('terminal:exit', session.id, code ?? -1)
        }
      }
    })
  }

  private flushCompleteLines(session: TerminalSession): void {
    let newlineIndex = session.outputBuffer.indexOf('\n')

    while (newlineIndex !== -1) {
      const rawLine = session.outputBuffer.slice(0, newlineIndex).replace(/\r$/, '')
      session.outputBuffer = session.outputBuffer.slice(newlineIndex + 1)

      if (session.completionMarker && rawLine.startsWith(`${session.completionMarker}:`)) {
        const rest = rawLine.slice(session.completionMarker.length + 1)
        const separator = rest.indexOf(':')
        const status = separator >= 0 ? Number(rest.slice(0, separator)) : 0
        const newCwd = separator >= 0 ? rest.slice(separator + 1) : session.cwd

        if (this.isDirectory(newCwd)) session.cwd = newCwd
        session.commandRunning = false
        session.completionMarker = null

        if (status !== 0) this.send(session, `[exit: ${status}]\r\n`)

        const nextCommand = session.commandQueue.shift()
        if (nextCommand) {
          this.execute(session, nextCommand)
        } else {
          this.showPrompt(session)
        }
      } else if (/^__LG_DONE_[a-f0-9]+__:/i.test(rawLine)) {
        // Difesa aggiuntiva: un eventuale marker obsoleto non deve mai
        // essere mostrato all'utente.
        console.warn('[Terminal] Ignored stale completion marker')
      } else {
        this.send(session, `${rawLine}\r\n`)
      }

      newlineIndex = session.outputBuffer.indexOf('\n')
    }
  }

  private interrupt(session: TerminalSession): void {
    try {
      // La shell è process-group leader (detached=true): SIGINT raggiunge
      // anche il comando figlio. Se zsh termina, l'evento close lo segnala.
      process.kill(-session.shell.pid!, 'SIGINT')
    } catch {
      session.shell.kill('SIGINT')
    }
    this.send(session, '^C\r\n')
  }

  private isDirectory(path: string): boolean {
    try {
      return existsSync(path) && statSync(path).isDirectory()
    } catch {
      return false
    }
  }

  private showPrompt(session: TerminalSession): void {
    const folder = basename(session.cwd) || session.cwd
    this.send(session, `\x1b[32m${folder}\x1b[0m \x1b[36m$\x1b[0m `)
  }

  private send(session: TerminalSession, data: string): void {
    if (!session.sender.isDestroyed()) {
      session.sender.send('terminal:data', session.id, data)
    }
  }

  private toTerminalText(text: string): string {
    return text.replace(/\r?\n/g, '\r\n')
  }
}

export const terminalManager = new TerminalManager()
