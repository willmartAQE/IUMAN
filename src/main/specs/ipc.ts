import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import { specManager } from './manager'
import { toolsManager } from '../tools'
import { engineManager } from '../engine'
import { modelRouter } from '../routing/modelRouter'
import { agentOrchestrator } from '../agent/orchestrator'
import { checkpointManager } from '../checkpoints/manager'
import { steeringManager } from '../steering/manager'
import { hookManager } from '../hooks/manager'
import { validationManager } from '../validation/manager'
import type { ChatMessage } from '../engine/types'
import type { SpecData, SpecDocumentType } from '@shared/specs'

const IdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
const TaskIdSchema = z.string().regex(/^[A-Z]*\d+(?:\.\d+)*$/)
const DocumentTypeSchema = z.enum(['requirements', 'design', 'tasks'])
type PendingSpecConfirmation = {
  resolve: (approved: boolean) => void
  payload: {
    requestId: string
    specId: string
    taskId: string
    toolName: string
    args: Record<string, unknown>
  }
}
const pendingConfirmations = new Map<string, PendingSpecConfirmation>()
let activeExecution: { specId: string; taskId: string; pauseRequested: boolean } | null = null

function requireWorkspace(): string {
  const workspace = toolsManager.getWorkspace()
  if (!workspace) throw new Error('Open a workspace before using Specs')
  return workspace
}

function send(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

function cleanGeneratedMarkdown(raw: string): string {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i)
  return (fenced ? fenced[1] : trimmed).trim()
}

function phasePrompt(spec: SpecData, type: SpecDocumentType): { system: string; user: string } {
  if (type === 'requirements') {
    return {
      system: [
        'You are a senior product engineer writing implementation-ready requirements.',
        'Return Markdown only. Do not include code fences.',
        'Use clear numbered requirements and acceptance criteria in EARS-style WHEN/IF/THEN statements.',
        'Cover behavior, error cases, security, persistence, UX, and measurable completion criteria.',
        'Do not design the implementation yet.'
      ].join('\n'),
      user: `Create requirements for this feature:\n\nName: ${spec.name}\n\nDescription:\n${spec.description}`
    }
  }
  if (type === 'design') {
    return {
      system: [
        'You are a senior software architect.',
        'Return Markdown only. Do not include code fences.',
        'Create an implementation design that satisfies every approved requirement.',
        'Include architecture, components, data flow, file changes, interfaces, failure handling, security, and test strategy.',
        'Prefer the existing project conventions and avoid unrelated refactors.'
      ].join('\n'),
      user: `Create the technical design for ${spec.name}.\n\nApproved requirements:\n${spec.requirements.slice(0, 12000)}`
    }
  }
  return {
    system: [
      'You are a senior technical lead decomposing an approved design into executable coding tasks.',
      'Return Markdown only and no code fences.',
      'Every task MUST use exactly this format: - [ ] T1: Short title',
      'Put implementation and verification details on indented lines below each task.',
      'Order tasks by dependency. Each task must be small enough for one agent run and include its own tests.',
      'Do not include headings, prose outside tasks, or completed checkboxes.'
    ].join('\n'),
    user: `Create implementation tasks for ${spec.name}.\n\nRequirements:\n${spec.requirements.slice(0, 7000)}\n\nDesign:\n${spec.design.slice(0, 9000)}`
  }
}

export function registerSpecIpcHandlers(): void {
  ipcMain.handle('specs:list', async () => {
    try {
      return { success: true, specs: await specManager.list(requireWorkspace()) }
    } catch (error) {
      return { success: false, specs: [], error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:get', async (_event, id: string) => {
    try {
      return { success: true, spec: await specManager.get(requireWorkspace(), IdSchema.parse(id)) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:create', async (_event, request: { name: string; description: string }) => {
    try {
      const parsed = z.object({ name: z.string().min(1).max(120), description: z.string().min(1).max(12000) }).parse(request)
      return { success: true, spec: await specManager.create(requireWorkspace(), parsed.name, parsed.description) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:saveDocument', async (_event, request: { id: string; type: SpecDocumentType; content: string }) => {
    try {
      const parsed = z.object({ id: IdSchema, type: DocumentTypeSchema, content: z.string().max(200000) }).parse(request)
      return { success: true, spec: await specManager.saveDocument(requireWorkspace(), parsed.id, parsed.type, parsed.content) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:approve', async (_event, request: { id: string; type: SpecDocumentType }) => {
    try {
      const parsed = z.object({ id: IdSchema, type: DocumentTypeSchema }).parse(request)
      return { success: true, spec: await specManager.approve(requireWorkspace(), parsed.id, parsed.type) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:generate', async (event, request: { id: string; type: SpecDocumentType }) => {
    try {
      const parsed = z.object({ id: IdSchema, type: DocumentTypeSchema }).parse(request)
      const workspace = requireWorkspace()
      const spec = await specManager.get(workspace, parsed.id)
      if (parsed.type === 'design' && !spec.approvals.requirements) throw new Error('Approve requirements first')
      if (parsed.type === 'tasks' && !spec.approvals.design) throw new Error('Approve the design first')

      const prompt = phasePrompt(spec, parsed.type)
      const steering = await steeringManager.buildContext(workspace, [], `${spec.description}\n${prompt.user}`)
      send('specs:generationStatus', { id: spec.id, type: parsed.type, status: 'generating' })
      await modelRouter.route(`${spec.name}: generate ${parsed.type}`, 'coding')
      let output = ''
      let generationError: string | null = null
      const messages: ChatMessage[] = [{ role: 'user', content: prompt.user }]
      await engineManager.chatStream(
        messages,
        token => {
          output += token
          event.sender.send('specs:generationToken', { id: spec.id, type: parsed.type, token })
        },
        () => {},
        error => { generationError = error },
        { systemPrompt: `${prompt.system}${steering.content ? `\n\n${steering.content}` : ''}`, temperature: 0.2, topP: 0.9, maxTokens: 3000 }
      )
      if (generationError) throw new Error(generationError)
      const content = cleanGeneratedMarkdown(output)
      if (!content) throw new Error(`The model returned an empty ${parsed.type} document`)
      const updated = await specManager.setGeneratedDocument(workspace, spec.id, parsed.type, content)
      send('specs:generationStatus', { id: spec.id, type: parsed.type, status: 'completed' })
      return { success: true, spec: updated }
    } catch (error) {
      const message = (error as Error).message
      send('specs:generationStatus', { id: request?.id, type: request?.type, status: 'error', error: message })
      return { success: false, error: message }
    }
  })

  ipcMain.handle('specs:delete', async (_event, id: string) => {
    try {
      await specManager.delete(requireWorkspace(), IdSchema.parse(id))
      return { success: true }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:executeTask', async (_event, request: { specId: string; taskId: string }) => {
    let claimedExecution = false
    try {
      const parsed = z.object({ specId: IdSchema, taskId: TaskIdSchema }).parse(request)
      const workspace = requireWorkspace()
      if (activeExecution) throw new Error(`Task ${activeExecution.taskId} is already running`)

      let spec = await specManager.get(workspace, parsed.specId)
      if (!spec.approvals.tasks) throw new Error('Approve the task plan before execution')
      const task = spec.tasks.find(item => item.id === parsed.taskId)
      if (!task) throw new Error(`Task not found: ${parsed.taskId}`)
      if (task.status === 'completed') throw new Error('This task is already completed')
      const startHooks = await hookManager.runEvent('specTaskStart', {
        specId: spec.id,
        taskId: task.id,
        title: task.title,
        path: `.iuman/specs/${spec.id}/tasks.md`
      })
      if (!startHooks.allowed) throw new Error(startHooks.reason || `Blocked by hook ${startHooks.blockedBy}`)

      const isResume = task.status === 'paused'
      activeExecution = { specId: spec.id, taskId: task.id, pauseRequested: false }
      claimedExecution = true
      spec = await specManager.updateTask(workspace, spec.id, task.id, 'in_progress', {
        resumeContext: task.resumeContext
      })
      send('specs:taskStatus', { specId: spec.id, taskId: task.id, status: 'in_progress' })

      let executionContext = task.resumeContext || ''
      const appendContext = (value: string): void => {
        executionContext = `${executionContext}${value}`.slice(-12000)
      }
      const prompt = [
        `${isResume ? 'Resume' : 'Execute'} spec task ${task.id}: ${task.title}`,
        task.description,
        '',
        isResume
          ? 'Continue from the current workspace state. Inspect existing partial changes and do not repeat completed work.'
          : 'Work directly in the open workspace. Read relevant files before editing.',
        'Implement only this task, follow the approved requirements and design, and run the task-specific tests.',
        'Use write_file for changes so every modification receives Diff Review and a checkpoint.',
        startHooks.context.length > 0 ? `\nTrusted spec hook context:\n${startHooks.context.join('\n\n').slice(0, 4000)}` : '',
        task.resumeContext ? `\nPrevious execution context:\n${task.resumeContext.slice(-1200)}` : '',
        '',
        `Requirements (reference):\n${spec.requirements.slice(0, 900)}`,
        '',
        `Design (reference):\n${spec.design.slice(0, 900)}`
      ].join('\n')

      try {
        await modelRouter.route(`${task.title}\n${task.description}`, 'coding')
        const referencedPaths = [...`${task.title}\n${task.description}`.matchAll(/\b[\w./-]+\.[A-Za-z0-9]{1,8}\b/g)]
          .map(match => match[0])
          .slice(0, 20)
        const result = await agentOrchestrator.execute(
          [{ role: 'user', content: prompt }],
          { openFilePaths: referencedPaths },
          token => {
            appendContext(token)
            send('specs:taskToken', { specId: spec.id, taskId: task.id, token })
          },
          () => send('specs:taskStatus', { specId: spec.id, taskId: task.id, status: 'finishing' }),
          error => {
            appendContext(`\nError: ${error}`)
            send('specs:taskStatus', { specId: spec.id, taskId: task.id, status: 'error', error })
          },
          (toolName, args) => {
            appendContext(`\nTool: ${toolName} ${JSON.stringify(args).slice(0, 500)}`)
            send('specs:taskToolCall', { specId: spec.id, taskId: task.id, toolName, args })
          },
          (toolName, toolResult) => {
            appendContext(`\nResult: ${toolName} ${JSON.stringify(toolResult).slice(0, 1000)}`)
            send('specs:taskToolResult', { specId: spec.id, taskId: task.id, toolName, result: toolResult })
          },
          (toolName, args) => {
            if (toolName === 'create_project') return Promise.resolve(false)
            return new Promise<boolean>(resolve => {
              const requestId = randomUUID()
              const payload = { requestId, specId: spec.id, taskId: task.id, toolName, args }
              pendingConfirmations.set(requestId, { resolve, payload })
              send('specs:confirmationRequest', payload)
            })
          },
          (toolName, chunk, stream) => {
            appendContext(`\n${toolName} ${stream}: ${chunk}`)
            send('specs:taskToolOutput', { specId: spec.id, taskId: task.id, toolName, chunk, stream })
          }
        )

        let paused = Boolean(activeExecution?.pauseRequested)
        let validation = undefined
        if (result.success && !paused) {
          send('specs:taskStatus', { specId: spec.id, taskId: task.id, status: 'validating', message: 'Running automatic tests and review…' })
          validation = await validationManager.validateTask(spec, task)
          paused = Boolean(activeExecution?.pauseRequested)
        }
        const validationPassed = !validation || validation.status === 'skipped' || validation.status === 'passed'
        const completed = result.success && !paused && validationPassed
        const status = paused ? 'paused' : completed ? 'completed' : 'failed'
        const error = paused ? 'Task paused by the user.' : !validationPassed ? validation?.message : result.error
        const updated = await specManager.updateTask(workspace, spec.id, task.id, status, {
          checkpointIds: [result.checkpointId, validation?.checkpointId].filter((id): id is string => Boolean(id)),
          error,
          resumeContext: paused ? executionContext : undefined,
          validation
        })
        send('specs:taskStatus', { specId: spec.id, taskId: task.id, status, error })
        await hookManager.runEvent('specTaskComplete', {
          specId: spec.id,
          taskId: task.id,
          status,
          success: completed,
          error,
          path: `.iuman/specs/${spec.id}/tasks.md`
        }).catch(hookError => console.error('[Hooks] specTaskComplete failed:', hookError))
        return { success: completed, paused, spec: updated, error }
      } catch (error) {
        const message = (error as Error).message
        const paused = Boolean(activeExecution?.pauseRequested)
        const status = paused ? 'paused' : 'failed'
        const updated = await specManager.updateTask(workspace, spec.id, task.id, status, {
          error: paused ? 'Task paused by the user.' : message,
          resumeContext: paused ? executionContext : undefined
        })
        send('specs:taskStatus', { specId: spec.id, taskId: task.id, status, error: message })
        await hookManager.runEvent('specTaskComplete', {
          specId: spec.id,
          taskId: task.id,
          status,
          success: false,
          error: paused ? undefined : message,
          path: `.iuman/specs/${spec.id}/tasks.md`
        }).catch(hookError => console.error('[Hooks] specTaskComplete failed:', hookError))
        return { success: false, paused, spec: updated, error: paused ? undefined : message }
      } finally {
        activeExecution = null
        claimedExecution = false
      }
    } catch (error) {
      if (claimedExecution) activeExecution = null
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:addDiagnosticToActiveTask', async (_event, context: string) => {
    try {
      const workspace = requireWorkspace()
      const summaries = await specManager.list(workspace)
      for (const summary of summaries) {
        const spec = await specManager.get(workspace, summary.id)
        const task = spec.tasks.find(item => item.status === 'in_progress' || item.status === 'paused')
        if (task) return { success: true, spec: await specManager.appendTaskContext(workspace, spec.id, task.id, String(context)) }
      }
      throw new Error('No active or paused Spec task is available')
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:pendingConfirmation', async () => ({
    confirmation: [...pendingConfirmations.values()][0]?.payload || null
  }))

  ipcMain.handle('specs:confirmationResponse', async (_event, requestId: string, approved: boolean) => {
    const pending = pendingConfirmations.get(requestId)
    if (!pending) return { success: false, error: 'Confirmation request expired' }
    pendingConfirmations.delete(requestId)
    pending.resolve(Boolean(approved))
    return { success: true }
  })

  ipcMain.handle('specs:rollbackTask', async (_event, request: { specId: string; taskId: string }) => {
    try {
      const parsed = z.object({ specId: IdSchema, taskId: TaskIdSchema }).parse(request)
      const workspace = requireWorkspace()
      const spec = await specManager.get(workspace, parsed.specId)
      const task = spec.tasks.find(item => item.id === parsed.taskId)
      if (!task) throw new Error(`Task not found: ${parsed.taskId}`)
      const checkpointIds = task.checkpointIds || (task.checkpointId ? [task.checkpointId] : [])
      if (checkpointIds.length === 0) throw new Error('This task has no checkpoint to restore')
      const files = new Set<string>()
      for (const checkpointId of [...checkpointIds].reverse()) {
        const rollback = await checkpointManager.rollback(checkpointId, workspace)
        if (!rollback.success) throw new Error(rollback.error || 'Unable to restore the task checkpoint')
        rollback.files.forEach(path => files.add(path))
      }
      const updated = await specManager.resetTaskAfterRollback(workspace, spec.id, task.id)
      return { success: true, spec: updated, files: [...files] }
    } catch (error) {
      return { success: false, files: [], error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:recover', async (_event, request: { specId: string; action: 'restore' | 'keep' }) => {
    try {
      const parsed = z.object({ specId: IdSchema, action: z.enum(['restore', 'keep']) }).parse(request)
      const workspace = requireWorkspace()
      if (parsed.action === 'keep') {
        return { success: true, spec: await specManager.completeRecovery(workspace, parsed.specId, [], true), files: [] }
      }
      const plan = await specManager.getRecoveryPlan(workspace, parsed.specId)
      const files = new Set<string>()
      for (const checkpointId of plan.checkpointIds) {
        const rollback = await checkpointManager.rollback(checkpointId, workspace)
        if (!rollback.success && rollback.error !== 'Checkpoint was already restored') {
          throw new Error(rollback.error || 'Unable to restore a recovery checkpoint')
        }
        rollback.files.forEach(path => files.add(path))
      }
      const spec = await specManager.completeRecovery(workspace, parsed.specId, plan.taskIds, false)
      return { success: true, spec, files: [...files] }
    } catch (error) {
      return { success: false, files: [], error: (error as Error).message }
    }
  })

  ipcMain.handle('specs:cancel', async () => {
    if (activeExecution) activeExecution.pauseRequested = true
    for (const pending of pendingConfirmations.values()) pending.resolve(false)
    pendingConfirmations.clear()
    agentOrchestrator.cancel()
    validationManager.cancel()
    engineManager.cancelActiveGenerations()
    return { success: true }
  })
}
