export type SpecDocumentType = 'requirements' | 'design' | 'tasks'
import type { TaskValidationResult } from './validation'

export type SpecTaskStatus = 'pending' | 'in_progress' | 'paused' | 'completed' | 'failed'
export type SpecPhase = 'requirements' | 'design' | 'tasks' | 'execution' | 'completed'

export interface SpecTask {
  id: string
  title: string
  description: string
  status: SpecTaskStatus
  checkpointId?: string
  checkpointIds?: string[]
  resumeContext?: string
  validation?: TaskValidationResult
  error?: string
  updatedAt: number
}

export interface SpecApprovals {
  requirements: boolean
  design: boolean
  tasks: boolean
}

export interface SpecSummary {
  id: string
  name: string
  description: string
  phase: SpecPhase
  createdAt: number
  updatedAt: number
  taskCount: number
  completedTaskCount: number
}

export interface SpecRecoveryState {
  reason: 'interrupted_task' | 'state_rebuilt'
  detectedAt: number
  taskId?: string
  message: string
}

export interface SpecValidCheckpoint {
  taskId: string
  checkpointId: string
  completedAt: number
}

export interface SpecData extends SpecSummary {
  workspace: string
  requirements: string
  design: string
  tasksDocument: string
  tasks: SpecTask[]
  approvals: SpecApprovals
  activeTaskId?: string
  last_valid_checkpoint?: SpecValidCheckpoint
  recoveryRequired?: SpecRecoveryState
}

export interface SpecTaskEvent {
  specId: string
  taskId: string
  message?: string
  token?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: Record<string, unknown>
  chunk?: string
  stream?: 'stdout' | 'stderr'
}
