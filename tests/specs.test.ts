import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { SpecManager, parseTasksDocument } from '../src/main/specs/manager'
import { CheckpointManager } from '../src/main/checkpoints/manager'

const root = await fs.mkdtemp(join(tmpdir(), 'iuman-specs-'))
const manager = new SpecManager()

try {
  const created = await manager.create(root, 'Safe updater', 'Build an updater with rollback and tests.')
  assert.equal(created.id, 'safe-updater')
  assert.equal(created.phase, 'requirements')
  assert.equal((await manager.list(root)).length, 1)

  await assert.rejects(manager.approve(root, created.id, 'requirements'))
  let spec = await manager.saveDocument(root, created.id, 'requirements', '# Requirements\n\n1. WHEN an update exists THEN show Upgrade.\n')
  assert.equal(spec.approvals.requirements, false)
  spec = await manager.approve(root, created.id, 'requirements')
  assert.equal(spec.approvals.requirements, true)
  assert.equal(spec.phase, 'design')

  await assert.rejects(manager.approve(root, created.id, 'tasks'), /Approve the design first/)
  await manager.saveDocument(root, created.id, 'design', '# Design\n\nUse a transactional installer.\n')
  spec = await manager.approve(root, created.id, 'design')
  assert.equal(spec.phase, 'tasks')

  const tasksDocument = [
    '- [ ] T1: Implement release check',
    '  Add semantic version comparison.',
    '',
    '- [ ] T2: Add installer rollback',
    '  Restore the previous bundle when verification fails.',
    ''
  ].join('\n')
  await manager.saveDocument(root, created.id, 'tasks', '- [ ] T1: First\n\n- [ ] T1: Duplicate\n')
  await assert.rejects(manager.approve(root, created.id, 'tasks'), /unique/)
  spec = await manager.saveDocument(root, created.id, 'tasks', tasksDocument)
  assert.equal(spec.tasks.length, 2)
  assert.equal(spec.tasks[0].description, 'Add semantic version comparison.')
  spec = await manager.approve(root, created.id, 'tasks')
  assert.equal(spec.phase, 'execution')
  spec = await manager.appendTaskContext(root, created.id, 'T1', 'Diagnostic: src/updater.ts has a failing edge case.')
  assert.match(spec.tasks[0].description, /failing edge case/)
  assert.match(spec.tasksDocument, /failing edge case/)

  const checkpointManager = new CheckpointManager(join(root, '.checkpoint-test'))
  const implementationPath = join(root, 'implementation.ts')
  await fs.writeFile(implementationPath, 'original')
  const firstRunCheckpoint = await checkpointManager.begin(root, 'Spec task T1 first run')
  await checkpointManager.captureFile(firstRunCheckpoint, 'implementation.ts')
  await fs.writeFile(implementationPath, 'partial change')
  assert.equal(await checkpointManager.finalize(firstRunCheckpoint), true)

  spec = await manager.updateTask(root, created.id, 'T1', 'paused', {
    checkpointId: firstRunCheckpoint,
    resumeContext: 'Implemented the parser; tests remain.'
  })
  assert.equal(spec.tasks[0].status, 'paused')
  assert.equal(spec.tasks[0].checkpointIds?.length, 1)
  assert.match(spec.tasks[0].resumeContext || '', /tests remain/)

  const resumedCheckpoint = await checkpointManager.begin(root, 'Spec task T1 resumed')
  await checkpointManager.captureFile(resumedCheckpoint, 'implementation.ts')
  await fs.writeFile(implementationPath, 'completed change')
  assert.equal(await checkpointManager.finalize(resumedCheckpoint), true)
  spec = await manager.updateTask(root, created.id, 'T1', 'completed', { checkpointId: resumedCheckpoint })
  assert.equal(spec.completedTaskCount, 1)
  assert.deepEqual(spec.tasks[0].checkpointIds, [firstRunCheckpoint, resumedCheckpoint])
  assert.equal(spec.last_valid_checkpoint?.taskId, 'T1')
  assert.equal(spec.last_valid_checkpoint?.checkpointId, resumedCheckpoint)

  // Roll back both runs in reverse order to reach the pre-task contents.
  for (const checkpointId of [...(spec.tasks[0].checkpointIds || [])].reverse()) {
    assert.equal((await checkpointManager.rollback(checkpointId, root)).success, true)
  }
  assert.equal(await fs.readFile(implementationPath, 'utf8'), 'original')
  spec = await manager.resetTaskAfterRollback(root, created.id, 'T1')
  assert.equal(spec.tasks[0].status, 'pending')
  assert.equal(spec.tasks[0].checkpointIds, undefined)

  // Complete T1 again so it becomes the last valid checkpoint.
  const validCheckpoint = await checkpointManager.begin(root, 'Spec task T1 valid')
  await checkpointManager.captureFile(validCheckpoint, 'implementation.ts')
  await fs.writeFile(implementationPath, 'valid completed change')
  assert.equal(await checkpointManager.finalize(validCheckpoint), true)
  spec = await manager.updateTask(root, created.id, 'T1', 'completed', { checkpointId: validCheckpoint })
  assert.equal(spec.last_valid_checkpoint?.checkpointId, validCheckpoint)

  // Simulate an app crash while T2 is running. A new manager reconciles it to paused.
  await manager.updateTask(root, created.id, 'T2', 'in_progress', { resumeContext: 'Installer copied; verification remains.' })
  const restartedManager = new SpecManager()
  await restartedManager.list(root)
  spec = await restartedManager.get(root, created.id)
  assert.equal(spec.tasks[1].status, 'paused')
  assert.equal(spec.recoveryRequired?.reason, 'interrupted_task')
  assert.equal(spec.last_valid_checkpoint?.taskId, 'T1')
  const recoveryPlan = await restartedManager.getRecoveryPlan(root, created.id)
  assert.deepEqual(recoveryPlan.taskIds, ['T2'])
  assert.deepEqual(recoveryPlan.checkpointIds, [])
  spec = await restartedManager.completeRecovery(root, created.id, [], true)
  assert.equal(spec.recoveryRequired, undefined)

  // Every transition is appended to a hash-chained state.log.
  const specRoot = join(root, '.iuman', 'specs', created.id)
  const journalBeforeCorruption = (await fs.readFile(join(specRoot, 'state.log'), 'utf8')).trim().split('\n')
  assert(journalBeforeCorruption.length >= 10)
  const events = journalBeforeCorruption.map(line => JSON.parse(line) as { sequence: number; reason: string; hash: string; previousHash: string | null })
  events.forEach((event, index) => {
    assert.equal(event.sequence, index + 1)
    assert.equal(event.previousHash, index === 0 ? null : events[index - 1].hash)
  })
  assert(events.some(event => event.reason.includes('pending->in_progress')))
  assert(events.some(event => event.reason.includes('in_progress->paused')))

  // Corrupt state.json and verify a fresh process rebuilds it from state.log.
  await fs.writeFile(join(specRoot, 'state.json'), '{corrupted', 'utf8')
  const recoveryManager = new SpecManager()
  await recoveryManager.list(root)
  spec = await recoveryManager.get(root, created.id)
  assert.equal(spec.recoveryRequired?.reason, 'state_rebuilt')
  assert.equal(spec.last_valid_checkpoint?.checkpointId, validCheckpoint)
  const rebuiltState = JSON.parse(await fs.readFile(join(specRoot, 'state.json'), 'utf8')) as { last_valid_checkpoint?: { checkpointId: string } }
  assert.equal(rebuiltState.last_valid_checkpoint?.checkpointId, validCheckpoint)
  spec = await recoveryManager.completeRecovery(root, created.id, [], true)
  assert.equal(spec.recoveryRequired, undefined)

  spec = await recoveryManager.saveDocument(root, created.id, 'requirements', '# Revised requirements\n')
  assert.deepEqual(spec.approvals, { requirements: false, design: false, tasks: false })

  assert.deepEqual(parseTasksDocument('- [x] T10.2: Nested task\n  Verify it.\n').map(task => ({ id: task.id, status: task.status })), [
    { id: 'T10.2', status: 'completed' }
  ])

  await recoveryManager.delete(root, created.id)
  assert.equal((await recoveryManager.list(root)).length, 0)
  console.log('spec manager tests: PASS')
} finally {
  await fs.rm(root, { recursive: true, force: true })
}
