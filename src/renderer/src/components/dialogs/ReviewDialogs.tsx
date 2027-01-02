import { useState } from 'react'
import { buildDiff } from '../../utils/diff'

export interface DiffFile {
  path: string
  originalContent: string
  content: string
}

export function DiffReviewDialog({
  title,
  files,
  onApprove,
  onReject
}: {
  title: string
  files: DiffFile[]
  onApprove: () => void | Promise<void>
  onReject: () => void
}): JSX.Element {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [isApplying, setIsApplying] = useState(false)
  const selected = files[Math.min(selectedIndex, files.length - 1)]
  const diff = buildDiff(selected.originalContent, selected.content)
  const totalAdditions = files.reduce((total, file) => total + buildDiff(file.originalContent, file.content).additions, 0)
  const totalRemovals = files.reduce((total, file) => total + buildDiff(file.originalContent, file.content).removals, 0)

  const handleApprove = async (): Promise<void> => {
    if (isApplying) return
    setIsApplying(true)
    try {
      await onApprove()
    } finally {
      setIsApplying(false)
    }
  }

  return (
    <div className="absolute inset-0 z-[70] flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-5xl h-[78vh] bg-lg-surface border border-lg-border rounded-xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-lg-border flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-lg-text">{title}</h3>
            <p className="text-xs text-lg-text-dim mt-1">
              {files.length} file{files.length === 1 ? '' : 's'} · <span className="text-lg-success">+{totalAdditions}</span> · <span className="text-lg-error">-{totalRemovals}</span>
            </p>
          </div>
          <span className="text-[10px] text-lg-text-dim">A checkpoint will be created before applying.</span>
        </div>

        <div className="flex flex-1 min-h-0">
          <div className="w-56 flex-shrink-0 border-r border-lg-border overflow-y-auto bg-lg-bg">
            {files.map((file, index) => {
              const fileDiff = buildDiff(file.originalContent, file.content)
              return (
                <button
                  key={`${file.path}-${index}`}
                  onClick={() => setSelectedIndex(index)}
                  className={`w-full px-3 py-2 text-left border-b border-lg-border ${selectedIndex === index ? 'bg-lg-accent/15' : 'hover:bg-lg-surface2'}`}
                >
                  <div className="text-xs text-lg-text font-mono truncate">{file.path}</div>
                  <div className="text-[10px] mt-1"><span className="text-lg-success">+{fileDiff.additions}</span> <span className="text-lg-error">-{fileDiff.removals}</span></div>
                </button>
              )
            })}
          </div>

          <div className="flex-1 min-w-0 overflow-auto bg-[#0b0b0d] font-mono text-xs leading-5">
            <div className="sticky top-0 px-3 py-2 bg-lg-surface border-b border-lg-border text-lg-text">{selected.path}</div>
            <div className="py-2">
              {diff.lines.length === 0 ? (
                <div className="px-4 py-3 text-lg-text-dim">No changes.</div>
              ) : diff.lines.map((line, index) => (
                <div
                  key={index}
                  className={`px-3 whitespace-pre-wrap break-all ${line.type === 'added' ? 'bg-green-500/10 text-green-300' : line.type === 'removed' ? 'bg-red-500/10 text-red-300' : line.type === 'omitted' ? 'text-lg-text-dim/60 italic' : 'text-lg-text-dim'}`}
                >
                  <span className="inline-block w-5 select-none opacity-60">{line.type === 'added' ? '+' : line.type === 'removed' ? '-' : line.type === 'omitted' ? '·' : ' '}</span>{line.text}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-lg-border flex justify-end gap-2">
          <button onClick={onReject} disabled={isApplying} className="px-4 py-2 text-xs rounded-lg bg-lg-surface2 text-lg-text hover:bg-lg-border disabled:opacity-50">Reject</button>
          <button onClick={() => void handleApprove()} disabled={isApplying} className="px-4 py-2 text-xs rounded-lg bg-lg-accent text-white hover:bg-lg-accent-hover disabled:opacity-50">
            {isApplying ? 'Applying…' : 'Apply changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ConfirmationDialog({
  toolName,
  args,
  onApprove,
  onReject
}: {
  toolName: string
  args: Record<string, unknown>
  onApprove: () => void
  onReject: () => void
}): JSX.Element {
  const isWriteFile = toolName === 'write_file'
  const isRunCommand = toolName === 'run_command'

  return (
    <div className="absolute inset-0 z-[70] flex items-center justify-center bg-black/50">
      <div className="w-full max-w-lg mx-4 bg-lg-surface border border-lg-border rounded-xl shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-lg-border flex items-center gap-2">
          <span className="text-lg">⚠️</span>
          <span className="text-sm font-medium text-lg-text">Confirmation required</span>
        </div>

        <div className="px-4 py-3 space-y-2">
          {isWriteFile && (
            <>
              <p className="text-xs text-lg-text-dim">The agent wants to write to:</p>
              <p className="text-sm font-mono text-lg-accent break-all">{String(args.path)}</p>
              <p className="text-xs text-lg-text-dim mt-2">Content preview:</p>
              <pre className="text-xs font-mono bg-lg-bg rounded p-2 max-h-48 overflow-auto whitespace-pre-wrap">
                {String(args.content ?? '').slice(0, 1500)}
                {String(args.content ?? '').length > 1500 ? '\n... (truncated)' : ''}
              </pre>
            </>
          )}

          {isRunCommand && (
            <>
              <p className="text-xs text-lg-text-dim">The agent wants to run this command in the workspace:</p>
              <pre className="text-sm font-mono bg-lg-bg rounded p-2 overflow-auto">{String(args.command)}</pre>
            </>
          )}

          {!isWriteFile && !isRunCommand && (
            <>
              <p className="text-xs text-lg-text-dim">Tool: <span className="font-mono text-lg-accent">{toolName}</span></p>
              <pre className="text-xs font-mono bg-lg-bg rounded p-2 overflow-auto">{JSON.stringify(args, null, 2)}</pre>
            </>
          )}
        </div>

        <div className="px-4 py-3 border-t border-lg-border flex justify-end gap-2">
          <button onClick={onReject} className="px-3 py-1.5 text-xs rounded-lg bg-lg-surface2 text-lg-text hover:bg-lg-border">Reject</button>
          <button onClick={onApprove} className="px-3 py-1.5 text-xs rounded-lg bg-lg-accent text-white hover:bg-lg-accent-hover">Approve</button>
        </div>
      </div>
    </div>
  )
}
