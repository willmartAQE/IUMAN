import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { HookManager } from '../src/main/hooks/manager'

const root = await fs.mkdtemp(join(tmpdir(), 'iuman-hooks-'))
const userRoot = join(root, 'user')
const workspace = join(root, 'workspace')
const fixture = resolve('tests/fixtures/hook-command.mjs')
const node = process.execPath
await fs.mkdir(join(workspace, '.iuman'), { recursive: true })
await fs.mkdir(userRoot, { recursive: true })

try {
  await fs.writeFile(join(userRoot, 'hooks.json'), JSON.stringify({
    hooks: [{ id: 'rules', name: 'User rules', event: 'beforeAgentTask', type: 'prompt', prompt: 'User-level rule' }]
  }))
  await fs.writeFile(join(workspace, '.iuman', 'hooks.json'), JSON.stringify({
    hooks: [
      { id: 'rules', name: 'Workspace rules', event: 'beforeAgentTask', type: 'prompt', prompt: 'Use ${workspaceFolder} for ${event}.' },
      { id: 'tool-context', name: 'Tool context', event: 'beforeTool', type: 'command', command: `"${node}" "${fixture}" allow`, injectOutput: true },
      { id: 'protect-ts', name: 'Protect TS', event: 'beforeFileWrite', type: 'command', command: `"${node}" "${fixture}" deny`, filePattern: 'src/**/*.ts' }
    ]
  }))

  const manager = new HookManager(userRoot)
  await manager.setWorkspace(workspace)
  let configuration = await manager.getConfiguration()
  assert.equal(configuration.effectiveHooks.length, 3)
  assert.equal(configuration.effectiveHooks.find(hook => hook.id === 'rules')?.source, 'workspace')
  assert(configuration.effectiveHooks.every(hook => !hook.trusted))

  // Untrusted hooks never run.
  let result = await manager.runEvent('beforeAgentTask', { path: 'src/main.ts' })
  assert.equal(result.allowed, true)
  assert.deepEqual(result.context, [])

  await manager.trustHook('rules')
  result = await manager.runEvent('beforeAgentTask', { path: 'src/main.ts' })
  assert.equal(result.allowed, true)
  assert.match(result.context[0], new RegExp(workspace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.match(result.context[0], /beforeAgentTask/)

  await manager.trustHook('tool-context')
  result = await manager.runEvent('beforeTool', { toolName: 'read_file' })
  assert.equal(result.allowed, true)
  assert.match(result.context[0], /Hook context for beforeTool/)

  await manager.trustHook('protect-ts')
  result = await manager.runEvent('beforeFileWrite', { path: 'README.md' })
  assert.equal(result.allowed, true)
  result = await manager.runEvent('beforeFileWrite', { path: 'src/main.ts' })
  assert.equal(result.allowed, false)
  assert.equal(result.blockedBy, 'protect-ts')
  assert.match(result.reason || '', /Denied by test hook/)

  configuration = await manager.getConfiguration()
  const protectedHook = configuration.effectiveHooks.find(hook => hook.id === 'protect-ts')
  assert.equal(protectedHook?.lastRun?.blocked, true)
  assert.equal(protectedHook?.lastRun?.success, false)

  // Configuration changes invalidate trust.
  configuration = await manager.saveWorkspaceConfig({
    hooks: [{ id: 'rules', name: 'Workspace rules changed', event: 'beforeAgentTask', type: 'prompt', prompt: 'Changed instruction' }]
  })
  assert.equal(configuration.effectiveHooks[0].trusted, false)
  result = await manager.runEvent('beforeAgentTask', {})
  assert.deepEqual(result.context, [])

  const log = await fs.readFile(join(userRoot, 'hook-runs.jsonl'), 'utf8')
  assert.match(log, /"hookId":"rules"/)
  assert.match(log, /"blocked":true/)
  const trust = JSON.parse(await fs.readFile(join(userRoot, 'hooks-trust.json'), 'utf8')) as Record<string, string>
  assert(Object.values(trust).every(hash => /^[a-f0-9]{64}$/.test(hash)))
  await manager.closeAll()
  console.log('hooks tests: PASS')
} finally {
  await fs.rm(root, { recursive: true, force: true })
}
