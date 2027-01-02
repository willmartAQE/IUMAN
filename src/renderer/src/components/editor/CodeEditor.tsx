import { useEffect, useRef, useState } from 'react'
import * as monaco from 'monaco-editor'
import { configureMonaco } from './monaco-config'

interface CodeEditorProps {
  filePath: string | null
  content: string
  language?: string
  onChange?: (content: string) => void
  readOnly?: boolean
  revealLocation?: { line: number; column: number; requestId: number } | null
}

// Configura Monaco una sola volta
let monacoConfigured = false

export function CodeEditor({ filePath, content, language, onChange, readOnly = false, revealLocation }: CodeEditorProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const [isReady, setIsReady] = useState(false)

  // Inizializza Monaco
  useEffect(() => {
    if (!containerRef.current || editorRef.current) return

    if (!monacoConfigured) {
      configureMonaco()
      monacoConfigured = true
    }

    editorRef.current = monaco.editor.create(containerRef.current, {
      value: content,
      language: language || detectLanguage(filePath),
      theme: 'iuman-dark',
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'SF Mono', monospace",
      lineHeight: 1.6,
      padding: { top: 16, bottom: 16 },
      scrollBeyondLastLine: false,
      minimap: { enabled: true, scale: 1 },
      wordWrap: 'on',
      automaticLayout: true,
      readOnly,
      tabSize: 2,
      renderLineHighlight: 'all',
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      smoothScrolling: true,
      bracketPairColorization: { enabled: true },
      guides: {
        bracketPairs: true,
        indentation: true
      }
    })

    // Listen for content changes
    editorRef.current.onDidChangeModelContent(() => {
      if (onChange && !readOnly) {
        onChange(editorRef.current?.getValue() || '')
      }
    })

    setIsReady(true)

    return () => {
      editorRef.current?.dispose()
      editorRef.current = null
    }
  }, [])

  // Aggiorna contenuto quando cambia file
  useEffect(() => {
    if (editorRef.current && content !== undefined) {
      const currentValue = editorRef.current.getValue()
      if (currentValue !== content) {
        editorRef.current.setValue(content)
      }
    }
  }, [content])

  // Aggiorna linguaggio quando cambia file
  useEffect(() => {
    if (editorRef.current && filePath) {
      const model = editorRef.current.getModel()
      if (model) {
        monaco.editor.setModelLanguage(model, language || detectLanguage(filePath))
      }
    }
  }, [filePath, language])

  useEffect(() => {
    if (!editorRef.current || !revealLocation) return
    const position = { lineNumber: revealLocation.line, column: revealLocation.column }
    editorRef.current.setPosition(position)
    editorRef.current.revealPositionInCenter(position)
    editorRef.current.focus()
  }, [revealLocation?.requestId])

  return (
    <div ref={containerRef} className="h-full w-full bg-lg-bg" />
  )
}

// Rileva il linguaggio dal percorso file
function detectLanguage(filePath: string | null | undefined): string {
  if (!filePath) return 'plaintext'
  
  const ext = filePath.split('.').pop()?.toLowerCase()
  
  const langMap: Record<string, string> = {
    'ts': 'typescript',
    'tsx': 'typescriptreact',
    'js': 'javascript',
    'jsx': 'javascriptreact',
    'py': 'python',
    'rb': 'ruby',
    'go': 'go',
    'rs': 'rust',
    'java': 'java',
    'kt': 'kotlin',
    'swift': 'swift',
    'c': 'c',
    'cpp': 'cpp',
    'h': 'c',
    'hpp': 'cpp',
    'cs': 'csharp',
    'php': 'php',
    'html': 'html',
    'htm': 'html',
    'css': 'css',
    'scss': 'scss',
    'sass': 'scss',
    'less': 'less',
    'json': 'json',
    'xml': 'xml',
    'yaml': 'yaml',
    'yml': 'yaml',
    'md': 'markdown',
    'markdown': 'markdown',
    'sql': 'sql',
    'sh': 'shell',
    'bash': 'shell',
    'zsh': 'shell',
    'ps1': 'powershell',
    'dockerfile': 'dockerfile',
    'makefile': 'makefile',
    'toml': 'toml',
    'ini': 'ini',
    'env': 'plaintext',
    'txt': 'plaintext',
    'log': 'plaintext'
  }
  
  return langMap[ext || ''] || 'plaintext'
}

// Editor vuoto quando nessun file è aperto
export function EmptyEditor(): JSX.Element {
  return (
    <div className="h-full w-full flex flex-col items-center justify-center bg-lg-bg text-center px-8">
      <div className="text-6xl mb-6 opacity-30">📝</div>
      <h3 className="text-lg font-medium text-lg-text mb-2">No file open</h3>
      <p className="text-sm text-lg-text-dim max-w-md">
        Select a file from the left panel to open it in the editor.
        You can also ask the agent to create or modify files.
      </p>
    </div>
  )
}
