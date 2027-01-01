import { checkpointManager, type CheckpointManager } from './manager'
import { toolsManager, type ToolsManager } from '../tools'

export interface FileChange {
  path: string
  content: string
}

export interface ApplyFileChangesRequest {
  label?: string
  changes: FileChange[]
}

export interface ApplyFileChangesResult {
  success: boolean
  checkpointId?: string
  files: string[]
  error?: string
}

export async function applyFileChanges(
  workspace: string,
  request: ApplyFileChangesRequest,
  checkpoints: CheckpointManager = checkpointManager,
  tools: ToolsManager = toolsManager
): Promise<ApplyFileChangesResult> {
  if (!request || !Array.isArray(request.changes) || request.changes.length === 0) {
    return { success: false, error: 'No file changes were provided', files: [] }
  }

  const seen = new Set<string>()
  for (const change of request.changes) {
    if (!change || typeof change.path !== 'string' || !change.path.trim() || typeof change.content !== 'string') {
      return { success: false, error: 'Every file change must contain a path and text content', files: [] }
    }
    if (seen.has(change.path)) {
      return { success: false, error: `Duplicate file change: ${change.path}`, files: [] }
    }
    seen.add(change.path)
  }

  const checkpointId = await checkpoints.begin(workspace, request.label || 'Generated file changes')
  const written: string[] = []
  try {
    for (const change of request.changes) {
      await checkpoints.captureFile(checkpointId, change.path)
      const result = await tools.writeFile(change.path, change.content)
      if (!result.success) throw new Error(result.error || `Unable to write ${change.path}`)
      written.push(change.path)
    }
    await checkpoints.finalize(checkpointId)
    return { success: true, checkpointId, files: written }
  } catch (error) {
    const rollback = await checkpoints.rollback(checkpointId, workspace)
    const message = (error as Error).message
    return {
      success: false,
      error: rollback.success ? message : `${message}. Rollback failed: ${rollback.error || 'unknown error'}`,
      files: written
    }
  }
}
