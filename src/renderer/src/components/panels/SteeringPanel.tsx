import { useCallback, useEffect, useState } from 'react'
import type { SteeringContextResult, SteeringDocument, SteeringSummary } from '@shared/steering'
import { useAppStore } from '../../store'

export function SteeringPanel({ onBack }: { onBack: () => void }): JSX.Element {
  const { workspacePath, openFiles, activeFilePath, showToast, refreshFileTree } = useAppStore()
  const [documents, setDocuments] = useState<SteeringSummary[]>([])
  const [selected, setSelected] = useState<SteeringDocument | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [patterns, setPatterns] = useState('')
  const [previewPrompt, setPreviewPrompt] = useState('')
  const [preview, setPreview] = useState<SteeringContextResult | null>(null)
  const [busy, setBusy] = useState(false)

  const loadDocuments = useCallback(async (preferredId?: string) => {
    const result = await window.iuman.listSteering()
    if (!result.success) {
      showToast(result.error || 'Unable to load Steering files.', 'error')
      return
    }
    setDocuments(result.documents)
    const id = preferredId || selected?.id || result.documents[0]?.id
    if (!id) {
      setSelected(null)
      return
    }
    const detail = await window.iuman.getSteering(id)
    if (detail.success && detail.document) {
      setSelected(detail.document)
      setPatterns(detail.document.fileMatch.join('\n'))
    }
  }, [selected?.id, showToast])

  useEffect(() => {
    if (workspacePath) void loadDocuments()
  }, [loadDocuments, workspacePath])

  const selectDocument = async (id: string): Promise<void> => {
    const result = await window.iuman.getSteering(id)
    if (!result.success || !result.document) {
      showToast(result.error || 'Unable to open Steering file.', 'error')
      return
    }
    setSelected(result.document)
    setPatterns(result.document.fileMatch.join('\n'))
    setPreview(null)
  }

  const handleCreate = async (): Promise<void> => {
    if (!newTitle.trim()) return
    const result = await window.iuman.createSteering(newTitle)
    if (!result.success || !result.document) {
      showToast(result.error || 'Unable to create Steering file.', 'error')
      return
    }
    setNewTitle('')
    setSelected(result.document)
    setPatterns('')
    await loadDocuments(result.document.id)
    refreshFileTree()
  }

  const handleGenerateDefaults = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.iuman.generateDefaultSteering()
      if (!result.success) throw new Error(result.error || 'Unable to generate default Steering files')
      await loadDocuments(result.documents[0]?.id)
      refreshFileTree()
      showToast(result.documents.length > 0
        ? `Created ${result.documents.length} Steering file${result.documents.length === 1 ? '' : 's'}.`
        : 'Default Steering files already exist.', 'success')
    } catch (error) {
      showToast((error as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async (): Promise<void> => {
    if (!selected) return
    const result = await window.iuman.saveSteering({
      ...selected,
      fileMatch: patterns.split(/[\n,]/).map(pattern => pattern.trim()).filter(Boolean)
    })
    if (!result.success || !result.document) {
      showToast(result.error || 'Unable to save Steering file.', 'error')
      return
    }
    setSelected(result.document)
    setPatterns(result.document.fileMatch.join('\n'))
    await loadDocuments(result.document.id)
    refreshFileTree()
    showToast('Steering file saved.', 'success')
  }

  const handleDelete = async (): Promise<void> => {
    if (!selected || !window.confirm(`Delete Steering file “${selected.title}”?`)) return
    const result = await window.iuman.deleteSteering(selected.id)
    if (!result.success) {
      showToast(result.error || 'Unable to delete Steering file.', 'error')
      return
    }
    setSelected(null)
    await loadDocuments()
    refreshFileTree()
  }

  const handlePreview = async (): Promise<void> => {
    const paths = [activeFilePath, ...openFiles.map(file => file.path)].filter((path): path is string => Boolean(path))
    const result = await window.iuman.previewSteering({ filePaths: paths, prompt: previewPrompt })
    if (!result.success || !result.context) {
      showToast(result.error || 'Unable to preview Steering context.', 'error')
      return
    }
    setPreview(result.context)
  }

  if (!workspacePath) {
    return <div className="h-full flex items-center justify-center text-sm text-lg-text-dim">Open a workspace to use Steering.</div>
  }

  return (
    <div className="h-full flex bg-lg-bg">
      <aside className="w-72 flex-shrink-0 border-r border-lg-border bg-lg-surface flex flex-col">
        <div className="p-3 border-b border-lg-border">
          <div className="flex items-center justify-between">
            <button onClick={onBack} className="text-xs text-lg-accent hover:underline">← Specs</button>
            <span className="text-xs font-semibold text-lg-text">Steering</span>
          </div>
          <p className="mt-2 text-[10px] text-lg-text-dim">Persistent workspace instructions injected into local model prompts.</p>
        </div>
        <div className="p-3 border-b border-lg-border space-y-2">
          <button onClick={() => void handleGenerateDefaults()} disabled={busy} className="w-full py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">
            {busy ? 'Generating…' : 'Generate product, tech, structure'}
          </button>
          <div className="flex gap-2">
            <input value={newTitle} onChange={event => setNewTitle(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void handleCreate() }} placeholder="New Steering file" className="flex-1 min-w-0 bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text outline-none focus:border-lg-accent" />
            <button onClick={() => void handleCreate()} disabled={!newTitle.trim()} className="px-2 rounded bg-lg-surface2 text-lg-text text-xs disabled:opacity-40">+</button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {documents.length === 0 && <p className="p-4 text-xs text-center text-lg-text-dim">No Steering files.</p>}
          {documents.map(document => (
            <button key={document.id} onClick={() => void selectDocument(document.id)} className={`w-full p-3 text-left border-b border-lg-border ${selected?.id === document.id ? 'bg-lg-accent/15' : 'hover:bg-lg-surface2'}`}>
              <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-lg-text truncate">{document.title}</span><span className="text-[9px] text-lg-accent">{document.inclusion}</span></div>
              <p className="mt-1 text-[10px] text-lg-text-dim line-clamp-2">{document.contentPreview || 'Empty guidance file'}</p>
            </button>
          ))}
        </div>
      </aside>

      {!selected ? (
        <main className="flex-1 flex items-center justify-center text-center"><div><div className="text-3xl mb-3">🧭</div><p className="text-sm text-lg-text">Generate defaults or create a Steering file.</p></div></main>
      ) : (
        <main className="flex-1 min-w-0 flex flex-col">
          <header className="p-4 border-b border-lg-border bg-lg-surface flex items-end gap-3">
            <label className="flex-1"><span className="block text-[10px] text-lg-text-dim mb-1">Title</span><input value={selected.title} onChange={event => setSelected({ ...selected, title: event.target.value })} className="w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text outline-none focus:border-lg-accent" /></label>
            <label><span className="block text-[10px] text-lg-text-dim mb-1">Inclusion</span><select value={selected.inclusion} onChange={event => setSelected({ ...selected, inclusion: event.target.value as SteeringDocument['inclusion'] })} className="bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text"><option value="always">Always</option><option value="fileMatch">File match</option><option value="manual">Manual</option></select></label>
            <button onClick={() => void handleSave()} className="px-3 py-1.5 rounded bg-lg-success text-white text-xs">Save</button>
            <button onClick={() => void handleDelete()} className="px-3 py-1.5 rounded bg-lg-surface2 text-lg-error text-xs">Delete</button>
          </header>

          {selected.inclusion === 'fileMatch' && (
            <div className="px-4 py-3 border-b border-lg-border bg-lg-surface2/30">
              <label className="text-[10px] text-lg-text-dim">Glob patterns, one per line</label>
              <textarea value={patterns} onChange={event => setPatterns(event.target.value)} rows={3} placeholder={'src/**/*.ts\ntests/**/*.test.ts'} className="mt-1 w-full bg-lg-bg border border-lg-border rounded p-2 font-mono text-xs text-lg-text resize-none outline-none focus:border-lg-accent" />
            </div>
          )}
          {selected.inclusion === 'manual' && <div className="px-4 py-2 text-xs text-lg-text-dim border-b border-lg-border">Reference this file with <code className="text-lg-accent">@steering:{selected.id}</code>.</div>}

          <div className="flex-1 min-h-0 flex">
            <div className="flex-1 min-w-0 p-4 flex flex-col">
              <textarea value={selected.content} onChange={event => setSelected({ ...selected, content: event.target.value })} spellCheck={false} className="flex-1 w-full bg-[#0b0b0d] border border-lg-border rounded-lg p-4 font-mono text-xs leading-5 text-lg-text resize-none outline-none focus:border-lg-accent" />
            </div>
            <aside className="w-[36%] border-l border-lg-border bg-lg-surface flex flex-col">
              <div className="p-3 border-b border-lg-border">
                <h3 className="text-xs font-semibold text-lg-text">Context preview</h3>
                <p className="mt-1 text-[10px] text-lg-text-dim">Uses open files plus manual references below.</p>
                <input value={previewPrompt} onChange={event => setPreviewPrompt(event.target.value)} placeholder={`Try @steering:${selected.id}`} className="mt-2 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text outline-none focus:border-lg-accent" />
                <button onClick={() => void handlePreview()} className="mt-2 w-full py-1.5 rounded bg-lg-surface2 text-lg-text text-xs">Preview included context</button>
              </div>
              <div className="flex-1 overflow-auto p-3">
                {!preview ? <p className="text-xs text-lg-text-dim">No preview yet.</p> : (
                  <><div className="space-y-1 mb-3">{preview.included.map(item => <div key={item.id} className="text-[10px] text-lg-accent">✓ {item.id} <span className="text-lg-text-dim">{item.reason}</span></div>)}</div><pre className="text-[10px] leading-4 text-lg-text-dim whitespace-pre-wrap">{preview.content || 'No Steering files matched.'}</pre></>
                )}
              </div>
            </aside>
          </div>
        </main>
      )}
    </div>
  )
}
