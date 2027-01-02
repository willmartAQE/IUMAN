import { useCallback, useEffect, useRef, useState } from 'react'
import type { SpecData, SpecDocumentType, SpecSummary, SpecTask } from '@shared/specs'
import { useAppStore } from '../../store'
import { ConfirmationDialog, DiffReviewDialog } from '../dialogs/ReviewDialogs'
import { SteeringPanel } from './SteeringPanel'

type SpecConfirmation = {
  requestId: string
  toolName: string
  args: Record<string, unknown>
}
type SpecConfirmationInput = SpecConfirmation & { specId: string; taskId: string }

const documentLabels: Record<SpecDocumentType, string> = {
  requirements: 'Requirements',
  design: 'Design',
  tasks: 'Tasks'
}

export function SpecsPanel(): JSX.Element {
  const {
    workspacePath,
    showToast,
    refreshFileTree,
    openFiles,
    updateFileContent,
    markFileDirty,
    closeFile
  } = useAppStore()
  const [specs, setSpecs] = useState<SpecSummary[]>([])
  const [selected, setSelected] = useState<SpecData | null>(null)
  const [activeDocument, setActiveDocument] = useState<SpecDocumentType>('requirements')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState<SpecDocumentType | null>(null)
  const [executingTaskId, setExecutingTaskId] = useState<string | null>(null)
  const [runningAll, setRunningAll] = useState(false)
  const [editingTasks, setEditingTasks] = useState(false)
  const [taskLog, setTaskLog] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [showSteering, setShowSteering] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [pendingConfirmation, setPendingConfirmation] = useState<SpecConfirmation | null>(null)
  const selectedIdRef = useRef<string | null>(null)

  const setSelectedSpec = useCallback((spec: SpecData | null) => {
    selectedIdRef.current = spec?.id || null
    setSelected(spec)
  }, [])

  const loadSpecs = useCallback(async (preferredId?: string) => {
    if (!workspacePath) {
      setSpecs([])
      setSelectedSpec(null)
      return
    }
    const result = await window.iuman.listSpecs()
    if (!result.success) {
      showToast(result.error || 'Unable to load specs.', 'error')
      return
    }
    setSpecs(result.specs)
    const targetId = preferredId || selectedIdRef.current || result.specs[0]?.id
    if (!targetId) {
      setSelectedSpec(null)
      return
    }
    const detail = await window.iuman.getSpec(targetId)
    if (detail.success && detail.spec) setSelectedSpec(detail.spec)
  }, [setSelectedSpec, showToast, workspacePath])

  useEffect(() => {
    void loadSpecs()
  }, [loadSpecs])

  useEffect(() => {
    if (!selected) return
    setDraft(selected[activeDocument === 'tasks' ? 'tasksDocument' : activeDocument])
  }, [activeDocument, selected])

  const prepareConfirmation = useCallback(async (data: SpecConfirmationInput) => {
    let args = data.args
    if ((data.toolName === 'write_file' || data.toolName === 'finalize_attachment_export') && typeof data.args.path === 'string') {
      const original = await window.iuman.readFile(data.args.path)
      args = {
        ...data.args,
        originalContent: original.success && original.data ? original.data.content : ''
      }
    }
    setPendingConfirmation({ requestId: data.requestId, toolName: data.toolName, args })
  }, [])

  useEffect(() => {
    void window.iuman.getPendingSpecConfirmation().then(result => {
      if (result.confirmation) void prepareConfirmation(result.confirmation)
    })
    const unsubGenerationToken = window.iuman.onSpecGenerationToken(data => {
      if (data.id === selectedIdRef.current) setDraft(current => current + data.token)
    })
    const unsubGenerationStatus = window.iuman.onSpecGenerationStatus(data => {
      if (data.status === 'error') {
        setGenerating(null)
        showToast(data.error || `Unable to generate ${data.type}.`, 'error')
      }
    })
    const unsubTaskStatus = window.iuman.onSpecTaskEvent('status', data => {
      if (data.specId !== selectedIdRef.current) return
      if (data.message) setTaskLog(current => `${current}${current ? '\n' : ''}${data.message}`)
    })
    const unsubTaskToken = window.iuman.onSpecTaskEvent('token', data => {
      if (data.specId === selectedIdRef.current && data.token) setTaskLog(current => current + data.token)
    })
    const unsubToolCall = window.iuman.onSpecTaskEvent('toolCall', data => {
      if (data.specId === selectedIdRef.current && data.toolName) {
        setTaskLog(current => `${current}\n\n→ ${data.toolName}`)
      }
    })
    const unsubToolResult = window.iuman.onSpecTaskEvent('toolResult', data => {
      if (data.specId === selectedIdRef.current && data.toolName) {
        const success = (data.result as { success?: boolean } | undefined)?.success
        setTaskLog(current => `${current}\n${success === false ? '✗' : '✓'} ${data.toolName}`)
      }
    })
    const unsubToolOutput = window.iuman.onSpecTaskEvent('toolOutput', data => {
      if (data.specId === selectedIdRef.current && data.chunk) setTaskLog(current => current + data.chunk)
    })
    const unsubConfirmation = window.iuman.onSpecConfirmationRequest(data => {
      void prepareConfirmation(data)
    })
    return () => {
      unsubGenerationToken()
      unsubGenerationStatus()
      unsubTaskStatus()
      unsubTaskToken()
      unsubToolCall()
      unsubToolResult()
      unsubToolOutput()
      unsubConfirmation()
    }
  }, [prepareConfirmation, showToast])

  const refreshSelected = useCallback(async (id: string) => {
    const result = await window.iuman.getSpec(id)
    if (result.success && result.spec) setSelectedSpec(result.spec)
    await loadSpecs(id)
  }, [loadSpecs, setSelectedSpec])

  const handleCreate = async (): Promise<void> => {
    if (!newName.trim() || !newDescription.trim()) return
    setLoading(true)
    try {
      const result = await window.iuman.createSpec({ name: newName, description: newDescription })
      if (!result.success || !result.spec) throw new Error(result.error || 'Unable to create spec')
      setNewName('')
      setNewDescription('')
      setShowCreate(false)
      setActiveDocument('requirements')
      setSelectedSpec(result.spec)
      await loadSpecs(result.spec.id)
      showToast('Spec created.', 'success')
    } catch (error) {
      showToast((error as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleGenerate = async (type: SpecDocumentType): Promise<void> => {
    if (!selected || generating) return
    setGenerating(type)
    setActiveDocument(type)
    setDraft('')
    try {
      const result = await window.iuman.generateSpecDocument({ id: selected.id, type })
      if (!result.success || !result.spec) throw new Error(result.error || `Unable to generate ${type}`)
      setSelectedSpec(result.spec)
      showToast(`${documentLabels[type]} generated. Review and approve it.`, 'success')
      await loadSpecs(result.spec.id)
    } catch (error) {
      showToast((error as Error).message, 'error')
    } finally {
      setGenerating(null)
    }
  }

  const handleSave = async (): Promise<SpecData | null> => {
    if (!selected) return null
    const result = await window.iuman.saveSpecDocument({ id: selected.id, type: activeDocument, content: draft })
    if (!result.success || !result.spec) {
      showToast(result.error || 'Unable to save document.', 'error')
      return null
    }
    setSelectedSpec(result.spec)
    await loadSpecs(result.spec.id)
    showToast(`${documentLabels[activeDocument]} saved.`, 'success')
    return result.spec
  }

  const handleApprove = async (): Promise<void> => {
    if (!selected) return
    const saved = await handleSave()
    if (!saved) return
    const result = await window.iuman.approveSpecDocument({ id: saved.id, type: activeDocument })
    if (!result.success || !result.spec) {
      showToast(result.error || 'Unable to approve document.', 'error')
      return
    }
    setSelectedSpec(result.spec)
    await loadSpecs(result.spec.id)
    const next: SpecDocumentType | null = activeDocument === 'requirements'
      ? 'design'
      : activeDocument === 'design' ? 'tasks' : null
    if (next) setActiveDocument(next)
    if (activeDocument === 'tasks') setEditingTasks(false)
    showToast(`${documentLabels[activeDocument]} approved.`, 'success')
  }

  const executeTask = useCallback(async (specId: string, task: SpecTask): Promise<SpecData | null> => {
    setExecutingTaskId(task.id)
    setTaskLog(`Executing ${task.id}: ${task.title}\n\n`)
    try {
      const result = await window.iuman.executeSpecTask({ specId, taskId: task.id })
      if (result.paused && result.spec) {
        setSelectedSpec(result.spec)
        showToast(`${task.id} paused. Use Resume to continue.`, 'warning')
        return result.spec
      }
      if (!result.success || !result.spec) {
        showToast(result.error || `${task.id} failed.`, 'error')
        if (result.spec) setSelectedSpec(result.spec)
        return result.spec || null
      }
      setSelectedSpec(result.spec)
      showToast(`${task.id} completed.`, 'success')
      return result.spec
    } finally {
      setExecutingTaskId(null)
      refreshFileTree()
      await loadSpecs(specId)
    }
  }, [loadSpecs, refreshFileTree, setSelectedSpec, showToast])

  const handleRunAll = async (): Promise<void> => {
    if (!selected || runningAll) return
    setRunningAll(true)
    try {
      let current = selected
      for (const task of current.tasks.filter(item => item.status !== 'completed')) {
        const updated = await executeTask(current.id, task)
        if (!updated) break
        current = updated
        const completed = current.tasks.find(item => item.id === task.id)?.status === 'completed'
        if (!completed) break
      }
    } finally {
      setRunningAll(false)
    }
  }

  const handleRollback = async (task: SpecTask): Promise<void> => {
    if (!selected || !task.checkpointId) return
    if (!window.confirm(`Rollback all file changes made by ${task.id}: ${task.title}?`)) return
    const result = await window.iuman.rollbackSpecTask({ specId: selected.id, taskId: task.id })
    if (!result.success || !result.spec) {
      showToast(result.error || 'Unable to roll back task.', 'error')
      return
    }
    for (const path of result.files) {
      const restored = await window.iuman.readFile(path)
      if (restored.success && restored.data && openFiles.some(file => file.path === path)) {
        updateFileContent(path, restored.data.content)
        markFileDirty(path, false)
      } else if (!restored.success && openFiles.some(file => file.path === path)) {
        closeFile(path)
      }
    }
    setSelectedSpec(result.spec)
    refreshFileTree()
    await loadSpecs(result.spec.id)
    showToast(`${task.id} rolled back.`, 'success')
  }

  const handleRecovery = async (action: 'restore' | 'keep'): Promise<void> => {
    if (!selected) return
    const result = await window.iuman.recoverSpec({ specId: selected.id, action })
    if (!result.success || !result.spec) {
      showToast(result.error || 'Unable to resolve spec recovery.', 'error')
      return
    }
    for (const path of result.files) {
      const restored = await window.iuman.readFile(path)
      if (restored.success && restored.data && openFiles.some(file => file.path === path)) {
        updateFileContent(path, restored.data.content)
        markFileDirty(path, false)
      } else if (!restored.success && openFiles.some(file => file.path === path)) {
        closeFile(path)
      }
    }
    setSelectedSpec(result.spec)
    refreshFileTree()
    await loadSpecs(result.spec.id)
    showToast(action === 'restore' ? 'Restored the last valid spec checkpoint.' : 'Kept the current workspace state.', 'success')
  }

  const handleDelete = async (): Promise<void> => {
    if (!selected || !window.confirm(`Delete the spec “${selected.name}”?`)) return
    const result = await window.iuman.deleteSpec(selected.id)
    if (!result.success) {
      showToast(result.error || 'Unable to delete spec.', 'error')
      return
    }
    setSelectedSpec(null)
    await loadSpecs()
    showToast('Spec deleted.', 'success')
  }

  const respondConfirmation = async (approved: boolean): Promise<void> => {
    if (!pendingConfirmation) return
    await window.iuman.respondSpecConfirmation(pendingConfirmation.requestId, approved)
    setPendingConfirmation(null)
  }

  if (!workspacePath) {
    return (
      <div className="h-full flex items-center justify-center bg-lg-bg text-center">
        <div><div className="text-3xl mb-3">📋</div><p className="text-sm text-lg-text">Open a workspace to create a spec.</p></div>
      </div>
    )
  }

  if (showSteering) return <SteeringPanel onBack={() => setShowSteering(false)} />

  const approved = selected?.approvals[activeDocument] || false
  const canGenerate = activeDocument === 'requirements'
    || (activeDocument === 'design' && selected?.approvals.requirements)
    || (activeDocument === 'tasks' && selected?.approvals.design)
  const completedPercent = selected?.taskCount
    ? Math.round((selected.completedTaskCount / selected.taskCount) * 100)
    : 0

  return (
    <div className="h-full flex bg-lg-bg relative">
      {pendingConfirmation && (pendingConfirmation.toolName === 'write_file' || pendingConfirmation.toolName === 'finalize_attachment_export') ? (
        <DiffReviewDialog
          title="Review spec task change"
          files={[{
            path: String(pendingConfirmation.args.path || ''),
            content: String(pendingConfirmation.args.content || ''),
            originalContent: String(pendingConfirmation.args.originalContent || '')
          }]}
          onApprove={() => respondConfirmation(true)}
          onReject={() => void respondConfirmation(false)}
        />
      ) : pendingConfirmation ? (
        <ConfirmationDialog
          toolName={pendingConfirmation.toolName}
          args={pendingConfirmation.args}
          onApprove={() => void respondConfirmation(true)}
          onReject={() => void respondConfirmation(false)}
        />
      ) : null}

      <aside className="w-64 border-r border-lg-border bg-lg-surface flex flex-col flex-shrink-0">
        <div className="p-3 border-b border-lg-border flex items-center justify-between">
          <div><h2 className="text-sm font-semibold text-lg-text">Specs</h2><p className="text-[10px] text-lg-text-dim">Requirements → Design → Tasks</p></div>
          <div className="flex gap-1">
            <button onClick={() => setShowSteering(true)} className="px-2 py-1 rounded bg-lg-surface2 text-lg-accent text-xs" title="Workspace Steering">🧭</button>
            <button onClick={() => setShowCreate(value => !value)} className="px-2 py-1 rounded bg-lg-accent text-white text-xs">+ New</button>
          </div>
        </div>
        {showCreate && (
          <div className="p-3 border-b border-lg-border space-y-2">
            <input value={newName} onChange={event => setNewName(event.target.value)} placeholder="Spec name" className="w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text outline-none focus:border-lg-accent" />
            <textarea value={newDescription} onChange={event => setNewDescription(event.target.value)} placeholder="What should IUMAN build?" rows={5} className="w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text resize-none outline-none focus:border-lg-accent" />
            <button onClick={() => void handleCreate()} disabled={loading || !newName.trim() || !newDescription.trim()} className="w-full py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">Create spec</button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          {specs.length === 0 && <p className="p-4 text-xs text-center text-lg-text-dim">No specs in this workspace.</p>}
          {specs.map(spec => (
            <button key={spec.id} onClick={() => void refreshSelected(spec.id)} className={`w-full text-left p-3 border-b border-lg-border ${selected?.id === spec.id ? 'bg-lg-accent/15' : 'hover:bg-lg-surface2'}`}>
              <div className="text-xs font-medium text-lg-text truncate">{spec.name}</div>
              <div className="mt-1 flex items-center justify-between text-[10px] text-lg-text-dim"><span className="capitalize">{spec.phase}</span><span>{spec.completedTaskCount}/{spec.taskCount}</span></div>
            </button>
          ))}
        </div>
      </aside>

      {!selected ? (
        <main className="flex-1 flex items-center justify-center text-center"><div><div className="text-3xl mb-3">🧭</div><p className="text-sm text-lg-text">Create or select a spec.</p></div></main>
      ) : (
        <main className="flex-1 min-w-0 flex flex-col">
          <header className="px-5 py-3 border-b border-lg-border bg-lg-surface flex items-center gap-4">
            <div className="min-w-0 flex-1"><h1 className="text-sm font-semibold text-lg-text truncate">{selected.name}</h1><p className="text-xs text-lg-text-dim truncate">{selected.description}</p></div>
            <div className="w-40"><div className="flex justify-between text-[10px] text-lg-text-dim mb-1"><span>Progress</span><span>{completedPercent}%</span></div><div className="h-1.5 bg-lg-bg rounded overflow-hidden"><div className="h-full bg-lg-success" style={{ width: `${completedPercent}%` }} /></div></div>
            <button onClick={() => void handleDelete()} className="text-xs text-lg-text-dim hover:text-lg-error" title="Delete spec">🗑️</button>
          </header>

          {selected.recoveryRequired && (
            <div className="mx-4 mt-3 p-3 rounded-lg border border-lg-warning bg-lg-warning/10 flex items-center gap-3">
              <div className="flex-1">
                <p className="text-xs font-semibold text-lg-warning">Workspace recovery recommended</p>
                <p className="mt-1 text-xs text-lg-text">
                  {selected.recoveryRequired.message} Restore from the last valid checkpoint
                  {selected.last_valid_checkpoint ? ` (${selected.last_valid_checkpoint.taskId})` : ''}?
                </p>
              </div>
              <button onClick={() => void handleRecovery('keep')} className="px-3 py-1.5 rounded bg-lg-surface2 text-lg-text text-xs">Keep current state</button>
              <button onClick={() => void handleRecovery('restore')} className="px-3 py-1.5 rounded bg-lg-warning text-black text-xs font-medium">Restore checkpoint</button>
            </div>
          )}

          <div className="flex border-b border-lg-border bg-lg-surface">
            {(['requirements', 'design', 'tasks'] as SpecDocumentType[]).map(type => (
              <button key={type} onClick={() => setActiveDocument(type)} className={`px-5 py-2 text-xs border-b-2 ${activeDocument === type ? 'border-lg-accent text-lg-text' : 'border-transparent text-lg-text-dim'}`}>
                {selected.approvals[type] ? '✓ ' : ''}{documentLabels[type]}
              </button>
            ))}
            {selected.approvals.tasks && <button onClick={() => setActiveDocument('tasks')} className="ml-auto px-5 py-2 text-xs text-lg-accent">Execution</button>}
          </div>

          {activeDocument !== 'tasks' || !selected.approvals.tasks || editingTasks ? (
            <div className="flex-1 min-h-0 flex flex-col p-4 gap-3">
              <div className="flex items-center gap-2">
                <button onClick={() => void handleGenerate(activeDocument)} disabled={!canGenerate || Boolean(generating)} className="px-3 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">
                  {generating === activeDocument ? `Generating ${documentLabels[activeDocument]}…` : `Generate ${documentLabels[activeDocument]}`}
                </button>
                <button onClick={() => void handleSave()} disabled={Boolean(generating)} className="px-3 py-1.5 rounded bg-lg-surface2 text-lg-text text-xs disabled:opacity-40">Save draft</button>
                <button onClick={() => void handleApprove()} disabled={Boolean(generating) || !draft.trim()} className="px-3 py-1.5 rounded bg-lg-success text-white text-xs disabled:opacity-40">{approved ? 'Re-approve' : 'Approve'}</button>
                {!canGenerate && <span className="text-xs text-lg-warning">Approve the previous phase first.</span>}
                {generating && <button onClick={() => void window.iuman.cancelSpecOperation()} className="ml-auto px-3 py-1.5 rounded bg-lg-error text-white text-xs">Stop</button>}
              </div>
              <textarea value={draft} onChange={event => setDraft(event.target.value)} spellCheck={false} className="flex-1 min-h-0 w-full bg-[#0b0b0d] border border-lg-border rounded-lg p-4 font-mono text-xs leading-5 text-lg-text resize-none outline-none focus:border-lg-accent" placeholder={`Generate or write ${activeDocument}…`} />
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex">
              <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-3">
                <div className="flex items-center gap-2 sticky top-0 bg-lg-bg pb-2 z-10">
                  <button onClick={() => void handleRunAll()} disabled={runningAll || Boolean(executingTaskId)} className="px-3 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">▶ Run all pending</button>
                  {(runningAll || executingTaskId) && <button onClick={() => void window.iuman.cancelSpecOperation()} className="px-3 py-1.5 rounded bg-lg-warning text-black text-xs">⏸ Pause task</button>}
                  <button onClick={() => { setEditingTasks(true); setDraft(selected.tasksDocument) }} className="ml-auto px-3 py-1.5 rounded bg-lg-surface2 text-lg-text text-xs">Edit task plan</button>
                </div>
                {selected.tasks.map(task => (
                  <div key={task.id} className="border border-lg-border rounded-lg bg-lg-surface p-3">
                    <div className="flex items-start gap-3">
                      <span className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${task.status === 'completed' ? 'bg-lg-success text-white' : task.status === 'failed' ? 'bg-lg-error text-white' : task.status === 'paused' ? 'bg-lg-accent text-white' : task.status === 'in_progress' ? 'bg-lg-warning text-black animate-pulse' : 'bg-lg-surface2 text-lg-text-dim'}`}>{task.status === 'completed' ? '✓' : task.status === 'failed' ? '!' : task.status === 'paused' ? 'Ⅱ' : task.status === 'in_progress' ? '●' : '○'}</span>
                      <div className="flex-1 min-w-0"><h3 className="text-xs font-semibold text-lg-text">{task.id}: {task.title}</h3><p className="mt-1 text-xs text-lg-text-dim whitespace-pre-wrap">{task.description}</p>{task.validation && <div className={`mt-2 p-2 rounded border text-[10px] ${task.validation.status === 'passed' ? 'border-lg-success/40 text-lg-success' : task.validation.status === 'skipped' ? 'border-lg-border text-lg-text-dim' : 'border-lg-error/40 text-lg-error'}`}><div className="font-semibold">Validation: {task.validation.status}</div>{task.validation.tests.map(test => <div key={`${test.name}-${test.durationMs}`} className="mt-1 font-mono">{test.success ? '✓' : '✗'} {test.command} · {test.durationMs} ms</div>)}{task.validation.review && <details className="mt-1"><summary>Review verdict: {task.validation.review.verdict}</summary><pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-lg-text-dim">{task.validation.review.output || task.validation.review.error}</pre></details>}{task.validation.message && <div className="mt-1">{task.validation.message}</div>}</div>}{task.error && <p className="mt-2 text-xs text-lg-error">{task.error}</p>}</div>
                      <div className="flex gap-2">
                        {task.status !== 'completed' && <button onClick={() => void executeTask(selected.id, task)} disabled={Boolean(executingTaskId)} className="px-2 py-1 rounded bg-lg-accent text-white text-[10px] disabled:opacity-40">{task.status === 'paused' ? 'Resume' : 'Run'}</button>}
                        {task.checkpointId && <button onClick={() => void handleRollback(task)} disabled={Boolean(executingTaskId)} className="px-2 py-1 rounded bg-lg-surface2 text-lg-warning text-[10px] disabled:opacity-40">Rollback</button>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <aside className="w-[38%] border-l border-lg-border bg-[#0b0b0d] flex flex-col">
                <div className="px-3 py-2 border-b border-lg-border text-xs font-medium text-lg-text">Task output</div>
                <pre className="flex-1 overflow-auto p-3 text-[11px] leading-5 font-mono text-lg-text-dim whitespace-pre-wrap">{taskLog || 'Task execution output will appear here.'}</pre>
              </aside>
            </div>
          )}
        </main>
      )}
    </div>
  )
}
