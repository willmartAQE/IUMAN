import { useAppStore } from '../../store'
import { useState, useEffect, useCallback } from 'react'

interface FileItem {
  name: string
  path: string
  type: 'file' | 'directory'
  size?: number
  modified?: number
}

/**
 * Pannello sinistro: file tree reale.
 */
export function PanelLeft(): JSX.Element {
  const { workspacePath, setWorkspacePath, fileTreeVersion } = useAppStore()
  const [files, setFiles] = useState<FileItem[]>([])
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem('iuman-expanded-dirs') || '[]') as string[])
    } catch {
      return new Set<string>()
    }
  })
  const [loading, setLoading] = useState(false)
  const [selectedFile, setSelectedFile] = useState<string | null>(() => localStorage.getItem('iuman-selected-file'))

  useEffect(() => {
    localStorage.setItem('iuman-expanded-dirs', JSON.stringify(Array.from(expandedDirs)))
  }, [expandedDirs])

  useEffect(() => {
    if (selectedFile) localStorage.setItem('iuman-selected-file', selectedFile)
    else localStorage.removeItem('iuman-selected-file')
  }, [selectedFile])

  // Carica contenuto directory
  const loadDirectory = useCallback(async (path: string = '.'): Promise<void> => {
    if (!workspacePath) return
    setLoading(true)
    try {
      const result = await window.iuman.listDirectory(path)
      if (result.success && result.data) {
        setFiles(result.data)
      }
    } catch (error) {
      console.error('Error loading directory:', error)
    }
    setLoading(false)
  }, [workspacePath])

  // Carica root quando workspace cambia o fileTreeVersion cambia
  useEffect(() => {
    if (workspacePath) {
      loadDirectory('.')
    }
  }, [workspacePath, loadDirectory, fileTreeVersion])

  const handleOpenWorkspace = async (): Promise<void> => {
    const result = await window.iuman.openWorkspace()
    if (!result.canceled && result.path) {
      setWorkspacePath(result.path)
      // Il workspace è già impostato nel toolsManager dall'IPC handler
    }
  }

  const handleToggleDir = async (path: string): Promise<void> => {
    const newExpanded = new Set(expandedDirs)
    if (newExpanded.has(path)) {
      newExpanded.delete(path)
    } else {
      newExpanded.add(path)
    }
    setExpandedDirs(newExpanded)
  }

  const handleFileClick = async (file: FileItem): Promise<void> => {
    setSelectedFile(file.path)
    if (file.type === 'file') {
      const result = await window.iuman.readFile(file.path)
      if (result.success && result.data) {
        useAppStore.getState().openFile({
          path: file.path,
          name: file.name,
          content: result.data.content,
          isDirty: false
        })
      }
    }
  }

  const formatSize = (bytes?: number): string => {
    if (!bytes) return ''
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <div className="flex flex-col h-full bg-lg-surface border-r border-lg-border">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-lg-border">
        <h2 className="text-xs font-semibold text-lg-text-dim uppercase tracking-wider">Explorer</h2>
        <button onClick={handleOpenWorkspace} className="text-xs text-lg-accent hover:text-lg-accent-hover" title="Open folder">📂</button>
      </div>

      {/* Workspace path */}
      {workspacePath && (
        <div className="px-3 py-1.5 border-b border-lg-border bg-lg-bg">
          <span className="text-[10px] text-lg-text-dim font-mono truncate block" title={workspacePath}>
            📁 {workspacePath.split('/').pop()}
          </span>
        </div>
      )}

      {/* File tree */}
      <div className="flex-1 overflow-auto">
        {!workspacePath ? (
          <WelcomePanel onOpen={handleOpenWorkspace} />
        ) : loading ? (
          <div className="flex items-center justify-center h-full">
            <span className="text-sm text-lg-text-dim">Loading...</span>
          </div>
        ) : (
          <div className="py-1">
            {files.map((file) => (
              <FileTreeItem
                key={file.path}
                file={file}
                depth={0}
                expandedDirs={expandedDirs}
                selectedFile={selectedFile}
                onToggle={handleToggleDir}
                onClick={handleFileClick}
                workspacePath={workspacePath}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Singolo item del file tree.
 */
function FileTreeItem({
  file,
  depth,
  expandedDirs,
  selectedFile,
  onToggle,
  onClick,
  workspacePath
}: {
  file: FileItem
  depth: number
  expandedDirs: Set<string>
  selectedFile: string | null
  onToggle: (path: string) => void
  onClick: (file: FileItem) => void
  workspacePath: string
}): JSX.Element {
  const [children, setChildren] = useState<FileItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const expanded = expandedDirs.has(file.path)
  const selected = selectedFile === file.path

  // Quando la sessione viene ripristinata, ricarica automaticamente i
  // figli delle directory che erano espanse prima della chiusura.
  useEffect(() => {
    if (file.type !== 'directory' || !expanded || loaded) return
    let active = true
    window.iuman.listDirectory(file.path).then(result => {
      if (active && result.success && result.data) {
        setChildren(result.data)
        setLoaded(true)
      }
    })
    return () => { active = false }
  }, [expanded, file.path, file.type, loaded])

  const handleClick = async (): Promise<void> => {
    if (file.type === 'directory') {
      if (!loaded) {
        const result = await window.iuman.listDirectory(file.path)
        if (result.success && result.data) {
          setChildren(result.data)
          setLoaded(true)
        }
      }
      onToggle(file.path)
    } else {
      onClick(file)
    }
  }

  const icon = file.type === 'directory' ? (expanded ? '📂' : '📁') : getFileIcon(file.name)

  return (
    <>
      <div
        className={`flex items-center gap-1.5 px-2 py-0.5 cursor-pointer hover:bg-lg-surface2 ${
          selected ? 'bg-lg-accent/20' : ''
        }`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        onClick={handleClick}
      >
        <span className="text-xs">{icon}</span>
        <span className="text-xs text-lg-text truncate">{file.name}</span>
      </div>
      {file.type === 'directory' && expanded && loaded && children.map((child) => (
        <FileTreeItem
          key={child.path}
          file={child}
          depth={depth + 1}
          expandedDirs={expandedDirs}
          selectedFile={selectedFile}
          onToggle={onToggle}
          onClick={onClick}
          workspacePath={workspacePath}
        />
      ))}
    </>
  )
}

function getFileIcon(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase()
  const icons: Record<string, string> = {
    ts: 'TS', tsx: '⚛️', js: 'JS', jsx: '⚛️',
    json: '{ }', md: '📝', css: '🎨', html: '🌐',
    py: '🐍', go: '🔵', rs: '🦀', java: '☕',
    png: '🖼️', jpg: '🖼️', svg: '🖼️', gif: '🖼️',
    zip: '📦', tar: '📦', gz: '📦'
  }
  return icons[ext || ''] || '📄'
}

function WelcomePanel({ onOpen }: { onOpen: () => void }): JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center h-full px-4 text-center animate-fade-in">
      <div className="text-4xl mb-4">🪐</div>
      <h3 className="text-sm font-semibold text-lg-text mb-2">Welcome to IUMAN</h3>
      <p className="text-xs text-lg-text-dim mb-4">Open a folder to get started.</p>
      <button onClick={onOpen} className="px-4 py-2 bg-lg-accent hover:bg-lg-accent-hover text-white text-xs font-medium rounded-lg">Open workspace folder</button>
    </div>
  )
}
