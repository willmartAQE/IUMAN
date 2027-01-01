import { useAppStore } from '../../store'
import { useEffect, useRef } from 'react'
import { Terminal } from 'xterm'
import { FitAddon } from '@xterm/addon-fit'
import 'xterm/css/xterm.css'

/**
 * Pannello destro: terminale integrato.
 */
export function PanelRight(): JSX.Element {
  const { workspacePath } = useAppStore()

  return (
    <div className="flex flex-col h-full bg-lg-surface">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-lg-border flex-shrink-0">
        <span className="text-xs font-medium text-lg-text-dim">⌨️ Terminal</span>
      </div>

      {/* Terminale */}
      <div className="flex-1 overflow-hidden">
        <TerminalPanel />
      </div>
    </div>
  )
}

/**
 * Terminale reale con xterm.js + node-pty
 */
function TerminalPanel(): JSX.Element {
  const { workspacePath } = useAppStore()
  const terminalRef = useRef<HTMLDivElement>(null)
  const xtermRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const terminalIdRef = useRef<string>(`terminal-${Date.now()}`)

  useEffect(() => {
    if (!terminalRef.current || xtermRef.current) return

    // Crea istanza xterm
    const xterm = new Terminal({
      theme: {
        background: '#1e1e1e',
        foreground: '#d4d4d4',
        cursor: '#ffffff',
        cursorAccent: '#1e1e1e',
        selectionBackground: '#264f78',
        black: '#000000',
        red: '#cd3131',
        green: '#0dbc79',
        yellow: '#e5e510',
        blue: '#2472c8',
        magenta: '#bc3fbc',
        cyan: '#11a8cd',
        white: '#e5e5e5',
        brightBlack: '#666666',
        brightRed: '#f14c4c',
        brightGreen: '#23d18b',
        brightYellow: '#f5f543',
        brightBlue: '#3b8eea',
        brightMagenta: '#d670d6',
        brightCyan: '#29b8db',
        brightWhite: '#e5e5e5'
      },
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 5000,
      allowTransparency: false
    })

    const fitAddon = new FitAddon()
    xterm.loadAddon(fitAddon)
    xterm.open(terminalRef.current)
    
    // Fit dopo un breve delay per assicurare il rendering
    setTimeout(() => fitAddon.fit(), 100)

    xtermRef.current = xterm
    fitAddonRef.current = fitAddon

    // Registra i listener PRIMA di creare la sessione, così non perdiamo
    // banner e prompt iniziali inviati immediatamente dal main process.
    const unsubData = window.iuman.onTerminalData((id, data) => {
      if (id === terminalIdRef.current && xtermRef.current) {
        xtermRef.current.write(data)
      }
    })

    const unsubExit = window.iuman.onTerminalExit((id, code) => {
      if (id === terminalIdRef.current) {
        xtermRef.current?.write(`\r\n[Process exited with code ${code}]\r\n`)
      }
    })

    // Crea il terminale nel main process dopo aver registrato i listener.
    window.iuman.createTerminal(terminalIdRef.current, workspacePath || undefined)

    // Invia input al backend
    xterm.onData((data) => {
      window.iuman.writeTerminal(terminalIdRef.current, data)
    })

    // Resize handler
    const handleResize = () => {
      if (fitAddonRef.current && xtermRef.current) {
        fitAddonRef.current.fit()
        const dims = fitAddonRef.current.proposeDimensions()
        if (dims) {
          window.iuman.resizeTerminal(terminalIdRef.current, dims.cols, dims.rows)
        }
      }
    }

    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(terminalRef.current)

    return () => {
      unsubData()
      unsubExit()
      resizeObserver.disconnect()
      window.iuman.destroyTerminal(terminalIdRef.current)
      xterm.dispose()
      xtermRef.current = null
    }
  }, [])

  // Aggiorna cwd quando workspace cambia
  useEffect(() => {
    if (workspacePath && xtermRef.current) {
      window.iuman.writeTerminal(terminalIdRef.current, `cd "${workspacePath}"\n`)
    }
  }, [workspacePath])

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar terminale */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-lg-border flex-shrink-0">
        <span className="text-[10px] text-lg-text-dim font-mono">zsh</span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              if (xtermRef.current) {
                xtermRef.current.clear()
              }
            }}
            className="text-[10px] text-lg-text-dim hover:text-lg-text transition-colors"
            title="Clear"
          >
            🗑️
          </button>
        </div>
      </div>

      {/* Area terminale */}
      <div ref={terminalRef} className="flex-1 bg-[#0d0d0f] p-2" />
    </div>
  )
}
