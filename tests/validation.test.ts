import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ValidationManager, parseReviewVerdict } from '../src/main/validation/manager'
import { CheckpointManager } from '../src/main/checkpoints/manager'
import type { SpecData, SpecTask } from '../src/shared/specs'

const root = await fs.mkdtemp(join(tmpdir(), 'iuman-validation-'))
const userRoot = join(root, 'user')
const workspace = join(root, 'workspace')
await fs.mkdir(workspace, { recursive: true })
await fs.mkdir(userRoot, { recursive: true })
await fs.writeFile(join(workspace, 'package.json'), JSON.stringify({ scripts: { typecheck: 'tsc --noEmit', test: 'node --test', build: 'vite build' } }))

const task: SpecTask = { id: 'T1', title: 'Implement feature', description: 'Add tested behavior.', status: 'in_progress', updatedAt: Date.now() }
const spec: SpecData = {
  id: 'feature', name: 'Feature', description: 'Feature spec', phase: 'execution', createdAt: Date.now(), updatedAt: Date.now(),
  taskCount: 1, completedTaskCount: 0, workspace, requirements: '# Requirements', design: '# Design', tasksDocument: '', tasks: [task],
  approvals: { requirements: true, design: true, tasks: true }
}

try {
  assert.equal(parseReviewVerdict('No blocking findings.\nVERDICT: PASS'), 'pass')
  assert.equal(parseReviewVerdict('A regression exists.\nVERDICT: FAIL'), 'fail')
  assert.equal(parseReviewVerdict('No final marker'), null)
  const checkpoints = new CheckpointManager(join(root, 'checkpoints'))
  const manager = new ValidationManager(userRoot, checkpoints)
  await manager.setWorkspace(workspace)
  let configuration = await manager.getConfiguration()
  assert.equal(configuration.config.enabled, false)
  assert.equal(configuration.trusted, true)
  const discovered = await manager.discoverCommands()
  assert.deepEqual(discovered.map(command => command.name), ['npm run typecheck', 'npm run test'])

  configuration = await manager.saveConfiguration({
    enabled: true,
    runReview: false,
    failTaskOnReviewFindings: true,
    failTaskOnTestFailure: true,
    testCommands: [{ name: 'success', command: process.execPath, args: ['-e', 'require("fs").writeFileSync("validated.ts", "generated"); console.log("validated")'], timeoutMs: 5000 }]
  })
  assert.equal(configuration.trusted, false)
  let result = await manager.validateTask(spec, task)
  assert.equal(result.status, 'error')
  assert.match(result.message || '', /requires approval/)

  configuration = await manager.trust()
  assert.equal(configuration.trusted, true)
  result = await manager.validateTask(spec, task)
  assert.equal(result.status, 'passed')
  assert.equal(result.tests[0].success, true)
  assert.match(result.tests[0].output, /validated/)
  assert(result.checkpointId)
  assert.equal((await checkpoints.rollback(result.checkpointId!, workspace)).success, true)
  await assert.rejects(fs.access(join(workspace, 'validated.ts')))

  await manager.saveConfiguration({
    ...configuration.config,
    testCommands: [{ name: 'failure', command: process.execPath, args: ['-e', 'console.error("broken"); process.exit(2)'], timeoutMs: 5000 }]
  })
  assert.equal((await manager.getConfiguration()).trusted, false)
  await manager.trust()
  result = await manager.validateTask(spec, task)
  assert.equal(result.status, 'failed')
  assert.equal(result.tests[0].exitCode, 2)
  assert.match(result.tests[0].output, /broken/)

  const trust = JSON.parse(await fs.readFile(join(userRoot, 'validation-trust.json'), 'utf8')) as Record<string, string>
  assert(Object.values(trust).every(hash => /^[a-f0-9]{64}$/.test(hash)))
  console.log('validation tests: PASS')
} finally {
  await fs.rm(root, { recursive: true, force: true })
}
