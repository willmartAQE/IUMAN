import { useAppStore } from '../../store'
import { useEffect, useRef, useState } from 'react'
import { Terminal } from 'xterm'
import { FitAddon } from '@xterm/addon-fit'
import type { GitFileChange, GitWorkspaceStatus, WorkspaceDiagnostic } from '@shared/workspace'
import type { IndexStatus, SemanticSearchResult } from '@shared/indexing'
import 'xterm/css/xterm.css'

type RightPanelTab = 'terminal' | 'git' | 'search' | 'problems'

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

export function PanelRight(): JSX.Element {
  const { engineStatus, tokensPerSecond, generationStatus } = useAppStore()
  const [tab, setTab] = useState<RightPanelTab>('terminal')
  const tabs: Array<{ id: RightPanelTab; label: string }> = [
    { id: 'terminal', label: '⌨ Terminal' },
    { id: 'git', label: '⑂ Git' },
    { id: 'search', label: '⌕ Search' },
    { id: 'problems', label: '⚠ Problems' }
  ]
  return (
    <div className="flex flex-col h-full bg-lg-surface">
      <div className="flex items-center border-b border-lg-border flex-shrink-0">
        {tabs.map(item => <button key={item.id} onClick={() => setTab(item.id)} className={`flex-1 px-2 py-2 text-[10px] font-medium border-b-2 ${tab === item.id ? 'text-lg-accent border-lg-accent bg-lg-bg' : 'text-lg-text-dim border-transparent hover:text-lg-text'}`}>{item.label}</button>)}
      </div>
      <div className="flex-1 min-h-0 overflow-hidden">
        <div className={tab === 'terminal' ? 'h-full' : 'hidden'}><TerminalPanel /></div>
        {tab === 'git' && <GitPanel />}
        {tab === 'search' && <SearchPanel />}
        {tab === 'problems' && <ProblemsPanel />}
      </div>
      <div className="flex-shrink-0 border-t border-lg-border bg-lg-bg px-3 py-2" title={engineStatus.error || engineStatus.endpoint || undefined}>
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${engineStatus.running && engineStatus.modelLoaded ? 'bg-lg-success' : engineStatus.running ? 'bg-lg-warning' : 'bg-lg-text-dim'}`} />
          <span className="flex-1 min-w-0 truncate text-[10px] font-medium text-lg-text" title={engineStatus.modelName || 'No model loaded'}>{engineStatus.modelName || 'No model loaded'}</span>
          <span className="text-[10px] font-mono text-lg-accent whitespace-nowrap">{tokensPerSecond !== null ? `${tokensPerSecond.toFixed(1)} tok/s` : '— tok/s'}</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-[9px]">
          <span className={`flex-1 min-w-0 truncate ${generationStatus?.phase === 'error' ? 'text-lg-error' : generationStatus?.phase === 'completed' ? 'text-lg-success' : generationStatus ? 'text-lg-warning' : 'text-lg-text-dim'}`} title={generationStatus?.message || 'Ready'}>
            {generationStatus ? generationStatus.message : engineStatus.modelLoaded ? 'Ready' : 'Engine offline'}
          </span>
          <span className="font-mono text-lg-text-dim whitespace-nowrap">{generationStatus ? `${Math.floor(generationStatus.elapsedSeconds / 60)}:${String(generationStatus.elapsedSeconds % 60).padStart(2, '0')}` : '0:00'}</span>
          {typeof generationStatus?.progress === 'number' && <span className="font-mono text-lg-text-dim whitespace-nowrap">{Math.round(generationStatus.progress)}%</span>}
        </div>
        {typeof generationStatus?.progress === 'number' && <div className="mt-1.5 h-1 bg-lg-surface2 rounded-full overflow-hidden"><div className="h-full bg-lg-accent transition-all" style={{ width: `${Math.max(0, Math.min(100, generationStatus.progress))}%` }} /></div>}
      </div>
    </div>
  )
}

function GitPanel(): JSX.Element {
  const { workspacePath, fileTreeVersion, showToast, refreshFileTree } = useAppStore()
  const [status, setStatus] = useState<GitWorkspaceStatus | null>(null)
  const [selected, setSelected] = useState<GitFileChange | null>(null)
  const [diff, setDiff] = useState('')
  const [commitMessage, setCommitMessage] = useState('')
  const [branchName, setBranchName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async (): Promise<void> => {
    if (!workspacePath) return
    setStatus(await window.iuman.getGitStatus())
  }
  useEffect(() => { void load() }, [workspacePath, fileTreeVersion])

  const chooseFile = async (file: GitFileChange): Promise<void> => {
    setSelected(file)
    const result = await window.iuman.getGitDiff(file.path, file.staged && file.workingTree === ' ')
    setDiff(result.success ? result.diff || '(No textual diff. The file may be binary.)' : result.error || 'Unable to load diff')
  }
  const update = (next?: GitWorkspaceStatus): void => {
    if (next) setStatus(next)
    else void load()
    refreshFileTree()
  }
  const act = async (operation: () => Promise<{ success: boolean; status?: GitWorkspaceStatus; error?: string }>): Promise<void> => {
    setBusy(true)
    try {
      const result = await operation()
      if (!result.success) showToast(result.error || 'Git operation failed.', 'error')
      else update(result.status)
    } finally { setBusy(false) }
  }

  if (!workspacePath) return <EmptyRightPanel icon="⑂" message="Open a workspace to use Git." />
  if (!status) return <EmptyRightPanel icon="…" message="Loading Git status…" />
  if (!status.isRepository) return <EmptyRightPanel icon="⑂" message={status.error || 'Not a Git repository.'} />

  return (
    <div className="h-full flex flex-col">
      <div className="p-2 border-b border-lg-border space-y-2">
        <div className="flex items-center gap-2"><select value={status.branch} onChange={event => { if (window.confirm(`Switch to branch ${event.target.value}?`)) void act(() => window.iuman.checkoutGitBranch(event.target.value)) }} disabled={busy} className="flex-1 min-w-0 bg-lg-bg border border-lg-border rounded px-2 py-1 text-[10px] text-lg-text">{status.branches.map(branch => <option key={branch}>{branch}</option>)}</select><button onClick={() => void load()} className="text-xs text-lg-accent">↻</button></div>
        <div className="flex gap-1"><input value={branchName} onChange={event => setBranchName(event.target.value)} placeholder="new branch" className="flex-1 min-w-0 bg-lg-bg border border-lg-border rounded px-2 py-1 text-[10px] text-lg-text" /><button onClick={() => void act(() => window.iuman.createGitBranch(branchName))} disabled={!branchName.trim() || busy} className="px-2 rounded bg-lg-surface2 text-[10px] text-lg-text disabled:opacity-40">Create</button></div>
        <div className="flex gap-1"><button onClick={() => { if (window.confirm('Pull fast-forward changes from the tracked remote?')) void act(() => window.iuman.pullGitBranch()) }} disabled={busy} className="flex-1 py-1 rounded bg-lg-surface2 text-[10px] text-lg-text">Pull</button><button onClick={() => { if (window.confirm('Push this branch to its remote?')) void act(() => window.iuman.pushGitBranch()) }} disabled={busy} className="flex-1 py-1 rounded bg-lg-surface2 text-[10px] text-lg-text">Push</button></div>
        <div className="text-[9px] text-lg-text-dim">{status.tracking || 'No upstream'} · ↑{status.ahead} ↓{status.behind}</div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {status.files.length === 0 && <p className="p-4 text-xs text-center text-lg-text-dim">Working tree clean.</p>}
        {status.files.map(file => <button key={file.path} onClick={() => void chooseFile(file)} className={`w-full px-2 py-1.5 flex items-center gap-2 text-left border-b border-lg-border ${selected?.path === file.path ? 'bg-lg-accent/15' : 'hover:bg-lg-surface2'}`}><span className={`w-6 text-[9px] font-mono ${file.conflicted ? 'text-lg-error' : file.staged ? 'text-lg-success' : 'text-lg-warning'}`}>{file.index}{file.workingTree}</span><span className="flex-1 truncate text-[10px] text-lg-text" title={file.path}>{file.path}</span></button>)}
      </div>
      {selected && <div className="h-[42%] border-t border-lg-border flex flex-col"><div className="p-2 flex items-center gap-1"><button onClick={() => void act(() => selected.staged ? window.iuman.unstageGitFiles([selected.path]) : window.iuman.stageGitFiles([selected.path]))} className="px-2 py-1 rounded bg-lg-accent text-white text-[9px]">{selected.staged ? 'Unstage' : 'Stage'}</button><button onClick={() => { if (window.confirm(`Discard all changes to ${selected.path}? A checkpoint will be created.`)) void act(() => window.iuman.discardGitFile(selected.path)) }} className="px-2 py-1 rounded bg-lg-error text-white text-[9px]">Discard</button></div><pre className="flex-1 overflow-auto p-2 bg-[#0b0b0d] text-[9px] leading-4 text-lg-text-dim whitespace-pre-wrap">{diff}</pre></div>}
      <div className="p-2 border-t border-lg-border flex gap-1"><input value={commitMessage} onChange={event => setCommitMessage(event.target.value)} placeholder="Commit message" className="flex-1 min-w-0 bg-lg-bg border border-lg-border rounded px-2 py-1 text-[10px] text-lg-text" /><button onClick={() => void act(async () => { const result = await window.iuman.commitGitChanges(commitMessage); if (result.success) setCommitMessage(''); return result })} disabled={!commitMessage.trim() || busy} className="px-2 rounded bg-lg-success text-white text-[10px] disabled:opacity-40">Commit</button></div>
    </div>
  )
}

function SearchPanel(): JSX.Element {
  const { workspacePath, showToast, setMode, openFile, setEditorLocation } = useAppStore()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SemanticSearchResult[]>([])
  const [status, setStatus] = useState<IndexStatus | null>(null)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    void window.iuman.getIndexStatus().then(setStatus)
    return window.iuman.onIndexStatus(setStatus)
  }, [workspacePath])

  const runSearch = async (): Promise<void> => {
    if (!query.trim()) return
    setSearching(true)
    try {
      const response = await window.iuman.semanticSearch(query, 15)
      setStatus(response.status)
      setResults(response.results)
    } catch (error) {
      showToast((error as Error).message, 'error')
    } finally { setSearching(false) }
  }

  const openResult = async (result: SemanticSearchResult): Promise<void> => {
    const file = await window.iuman.readFile(result.path)
    if (!file.success || !file.data) return showToast(file.error || 'Unable to open indexed file.', 'error')
    openFile({ path: result.path, name: result.path.split('/').pop() || result.path, content: file.data.content, isDirty: false })
    setEditorLocation(result.path, result.startLine, 1)
    setMode('coding')
  }

  if (!workspacePath) return <EmptyRightPanel icon="⌕" message="Open a workspace to search its local index." />
  return <div className="h-full flex flex-col">
    <div className="p-2 border-b border-lg-border space-y-2">
      <div className="flex gap-1"><input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void runSearch() }} placeholder="Search behavior, concepts, or symbols" className="flex-1 min-w-0 bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-[10px] text-lg-text" /><button onClick={() => void runSearch()} disabled={!query.trim() || searching} className="px-2 rounded bg-lg-accent text-white text-[10px] disabled:opacity-40">Search</button></div>
      <div className="flex items-center gap-2 text-[9px] text-lg-text-dim"><span className={`w-2 h-2 rounded-full ${status?.state === 'ready' ? 'bg-lg-success' : status?.state === 'indexing' ? 'bg-lg-warning animate-pulse' : status?.state === 'error' ? 'bg-lg-error' : 'bg-lg-text-dim'}`} /><span className="flex-1">{status?.state || 'idle'} · {status?.files || 0} files · {status?.chunks || 0} chunks</span><button onClick={() => void window.iuman.refreshSemanticIndex(true).then(setStatus)} className="text-lg-accent">Reindex</button></div>
      {status?.error && <div className="text-[9px] text-lg-error">{status.error}</div>}
    </div>
    <div className="flex-1 overflow-y-auto">{results.length === 0 && <p className="p-4 text-center text-xs text-lg-text-dim">{searching ? 'Searching…' : 'Search uses a local, incremental code-aware index.'}</p>}{results.map((result, index) => <button key={`${result.path}-${result.startLine}-${index}`} onClick={() => void openResult(result)} className="w-full p-2 text-left border-b border-lg-border hover:bg-lg-surface2"><div className="flex items-center gap-2"><span className="flex-1 truncate text-[10px] font-mono text-lg-accent">{result.path}:{result.startLine}-{result.endLine}</span><span className="text-[9px] text-lg-text-dim">{result.score.toFixed(2)}</span></div><pre className="mt-1 max-h-28 overflow-hidden text-[9px] leading-4 text-lg-text-dim whitespace-pre-wrap">{result.excerpt.slice(0, 900)}</pre>{result.matchedTerms.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{result.matchedTerms.slice(0, 8).map(term => <span key={term} className="px-1 rounded bg-lg-surface text-[8px] text-lg-text-dim">{term}</span>)}</div>}</button>)}</div>
  </div>
}

function ProblemsPanel(): JSX.Element {
  const { workspacePath, showToast, setMode, openFile, setEditorLocation } = useAppStore()
  const [diagnostics, setDiagnostics] = useState<WorkspaceDiagnostic[]>([])
  const [running, setRunning] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  useEffect(() => {
    void window.iuman.getDiagnostics().then(result => setDiagnostics(result.diagnostics))
    return window.iuman.onDiagnosticsProgress(data => setProgress(data.message))
  }, [workspacePath])
  const run = async (mode: 'problems' | 'tests' | 'build'): Promise<void> => {
    setRunning(mode)
    setProgress('Starting…')
    const result = await window.iuman.runDiagnostics(mode)
    setDiagnostics(result.diagnostics)
    if (!result.success && result.error) showToast(result.error, 'error')
    setRunning(null)
    setProgress('')
  }
  const openProblem = async (problem: WorkspaceDiagnostic): Promise<void> => {
    if (!problem.path) return
    const result = await window.iuman.readFile(problem.path)
    if (!result.success || !result.data) return showToast(result.error || 'Unable to open diagnostic file.', 'error')
    openFile({ path: problem.path, name: problem.path.split('/').pop() || problem.path, content: result.data.content, isDirty: false })
    setEditorLocation(problem.path, problem.line, problem.column)
    setMode('coding')
  }
  const codingPrompt = (problem: WorkspaceDiagnostic, action: 'Explain' | 'Fix'): void => {
    const location = problem.path ? `${problem.path}:${problem.line || 1}:${problem.column || 1}` : 'workspace'
    setMode('coding')
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('iuman:prefill-chat', { detail: { prompt: `${action} this ${problem.source} problem at ${location}:\n\n${problem.message}\n\n${problem.raw || ''}`, autoSend: action === 'Fix' } }))
    }, 0)
  }
  const createSpec = async (problem: WorkspaceDiagnostic): Promise<void> => {
    const result = await window.iuman.createSpec({ name: `Fix ${problem.code || problem.source} problem`, description: `Resolve this diagnostic and add regression verification.\n\nPath: ${problem.path || 'workspace'}\nLocation: ${problem.line || 1}:${problem.column || 1}\nSource: ${problem.source}\nMessage: ${problem.message}\n\n${problem.raw || ''}` })
    if (!result.success) showToast(result.error || 'Unable to create Spec.', 'error')
    else { setMode('specs'); showToast('Created a Spec from the diagnostic.', 'success') }
  }
  const addToTask = async (problem: WorkspaceDiagnostic): Promise<void> => {
    const result = await window.iuman.addDiagnosticToActiveSpecTask([
      `Diagnostic from ${problem.source}${problem.code ? ` (${problem.code})` : ''}:`,
      `- Path: ${problem.path || 'workspace'}${problem.line ? `:${problem.line}:${problem.column || 1}` : ''}`,
      `- Message: ${problem.message}`,
      problem.raw ? `- Raw output: ${problem.raw}` : ''
    ].filter(Boolean).join('\n'))
    if (!result.success) showToast(result.error || 'Unable to add diagnostic to the active task.', 'error')
    else showToast('Diagnostic added to the active Spec task.', 'success')
  }
  if (!workspacePath) return <EmptyRightPanel icon="⚠" message="Open a workspace to run diagnostics." />
  return <div className="h-full flex flex-col"><div className="p-2 border-b border-lg-border flex gap-1"><button onClick={() => void run('problems')} disabled={Boolean(running)} className="flex-1 py-1 rounded bg-lg-accent text-white text-[9px] disabled:opacity-40">Typecheck + Lint</button><button onClick={() => void run('tests')} disabled={Boolean(running)} className="px-2 py-1 rounded bg-lg-surface2 text-[9px] text-lg-text disabled:opacity-40">Tests</button><button onClick={() => void run('build')} disabled={Boolean(running)} className="px-2 py-1 rounded bg-lg-surface2 text-[9px] text-lg-text disabled:opacity-40">Build</button>{running && <button onClick={() => void window.iuman.cancelDiagnostics()} className="px-2 py-1 rounded bg-lg-error text-white text-[9px]">Stop</button>}</div>{progress && <div className="px-2 py-1 text-[9px] text-lg-warning border-b border-lg-border">{progress}</div>}<div className="flex-1 overflow-y-auto">{diagnostics.length === 0 && <p className="p-4 text-center text-xs text-lg-text-dim">No diagnostics. Run a check to refresh.</p>}{diagnostics.map(problem => <div key={problem.id} className="p-2 border-b border-lg-border hover:bg-lg-surface2"><button onClick={() => void openProblem(problem)} className="w-full text-left"><div className="flex items-start gap-2"><span className={problem.severity === 'error' ? 'text-lg-error' : problem.severity === 'warning' ? 'text-lg-warning' : 'text-lg-accent'}>{problem.severity === 'error' ? '●' : '▲'}</span><div className="min-w-0"><div className="text-[10px] text-lg-text">{problem.message}</div><div className="mt-1 text-[9px] font-mono text-lg-text-dim truncate">{problem.path || problem.source}{problem.line ? `:${problem.line}:${problem.column || 1}` : ''} {problem.code || ''}</div></div></div></button><div className="mt-2 flex gap-1"><button onClick={() => codingPrompt(problem, 'Explain')} className="px-2 py-0.5 rounded bg-lg-surface text-[9px] text-lg-text">Explain</button><button onClick={() => codingPrompt(problem, 'Fix')} className="px-2 py-0.5 rounded bg-lg-accent text-[9px] text-white">Fix</button><button onClick={() => void createSpec(problem)} className="px-2 py-0.5 rounded bg-lg-surface text-[9px] text-lg-text">Create Spec</button><button onClick={() => void addToTask(problem)} className="px-2 py-0.5 rounded bg-lg-surface text-[9px] text-lg-text">Add to Task</button></div></div>)}</div></div>
}

function EmptyRightPanel({ icon, message }: { icon: string; message: string }): JSX.Element {
  return <div className="h-full flex flex-col items-center justify-center p-4 text-center"><div className="text-2xl opacity-50">{icon}</div><p className="mt-2 text-xs text-lg-text-dim">{message}</p></div>
}

function TerminalPanel(): JSX.Element {
  const { workspacePath } = useAppStore()
  const terminalRef = useRef<HTMLDivElement>(null)
  const xtermRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const terminalIdRef = useRef<string>(`terminal-${Date.now()}`)
  useEffect(() => {
    if (!terminalRef.current || xtermRef.current) return
    const xterm = new Terminal({ theme: { background: '#1e1e1e', foreground: '#d4d4d4', cursor: '#ffffff', cursorAccent: '#1e1e1e', selectionBackground: '#264f78', black: '#000000', red: '#cd3131', green: '#0dbc79', yellow: '#e5e510', blue: '#2472c8', magenta: '#bc3fbc', cyan: '#11a8cd', white: '#e5e5e5', brightBlack: '#666666', brightRed: '#f14c4c', brightGreen: '#23d18b', brightYellow: '#f5f543', brightBlue: '#3b8eea', brightMagenta: '#d670d6', brightCyan: '#29b8db', brightWhite: '#e5e5e5' }, fontFamily: 'Menlo, Monaco, "Courier New", monospace', fontSize: 13, lineHeight: 1.2, cursorBlink: true, cursorStyle: 'block', scrollback: 5000 })
    const fitAddon = new FitAddon(); xterm.loadAddon(fitAddon); xterm.open(terminalRef.current); setTimeout(() => fitAddon.fit(), 100)
    xtermRef.current = xterm; fitAddonRef.current = fitAddon
    const unsubData = window.iuman.onTerminalData((id, data) => { if (id === terminalIdRef.current) xtermRef.current?.write(data) })
    const unsubExit = window.iuman.onTerminalExit((id, code) => { if (id === terminalIdRef.current) xtermRef.current?.write(`\r\n[Process exited with code ${code}]\r\n`) })
    void window.iuman.createTerminal(terminalIdRef.current, workspacePath || undefined)
    xterm.onData(data => { void window.iuman.writeTerminal(terminalIdRef.current, data) })
    const handleResize = (): void => { fitAddonRef.current?.fit(); const dims = fitAddonRef.current?.proposeDimensions(); if (dims) void window.iuman.resizeTerminal(terminalIdRef.current, dims.cols, dims.rows) }
    const resizeObserver = new ResizeObserver(handleResize); resizeObserver.observe(terminalRef.current)
    return () => { unsubData(); unsubExit(); resizeObserver.disconnect(); void window.iuman.destroyTerminal(terminalIdRef.current); xterm.dispose(); xtermRef.current = null }
  }, [])
  useEffect(() => { if (workspacePath && xtermRef.current) void window.iuman.writeTerminal(terminalIdRef.current, `cd ${shellQuote(workspacePath)}\n`) }, [workspacePath])
  return <div className="flex flex-col h-full"><div className="flex items-center justify-between px-3 py-1.5 border-b border-lg-border"><span className="text-[10px] text-lg-text-dim font-mono">zsh</span><button onClick={() => xtermRef.current?.clear()} className="text-[10px] text-lg-text-dim hover:text-lg-text" title="Clear">🗑️</button></div><div ref={terminalRef} className="flex-1 bg-[#0d0d0f] p-2" /></div>
}
