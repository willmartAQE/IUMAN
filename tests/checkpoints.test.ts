import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { CheckpointManager } from '../src/main/checkpoints/manager'
import { applyFileChanges } from '../src/main/checkpoints/applyChanges'
import { buildDiff } from '../src/renderer/src/utils/diff'
import type { ToolsManager } from '../src/main/tools'

const base = await fs.mkdtemp(join(tmpdir(), 'iuman-checkpoints-'))
const workspace = join(base, 'workspace')
const checkpointRoot = join(base, 'checkpoints')
await fs.mkdir(workspace)

const checkpoints = new CheckpointManager(checkpointRoot)
const tools = {
  async writeFile(path: string, content: string) {
    const target = resolve(workspace, path)
    if (!target.startsWith(`${resolve(workspace)}/`)) {
      return { success: false, error: 'Path is outside the workspace' }
    }
    await fs.mkdir(dirname(target), { recursive: true })
    await fs.writeFile(target, content)
    return { success: true, data: { path, size: content.length } }
  }
}

try {
  // An in-progress agent task must never be exposed by global Undo.
  await fs.writeFile(join(workspace, 'pending.txt'), 'before')
  const pending = await checkpoints.begin(workspace, 'Pending')
  await checkpoints.captureFile(pending, 'pending.txt')
  assert.equal(await checkpoints.getLatest(workspace), null)
  assert.equal((await checkpoints.rollback(pending, workspace)).success, true)

  // Captured but unchanged files do not create an Undo checkpoint.
  await fs.writeFile(join(workspace, 'unchanged.txt'), 'same')
  const unchanged = await checkpoints.begin(workspace, 'No effective change')
  await checkpoints.captureFile(unchanged, 'unchanged.txt')
  await fs.writeFile(join(workspace, 'unchanged.txt'), 'same')
  assert.equal(await checkpoints.finalize(unchanged), false)

  // Undo restores an existing file exactly.
  await fs.writeFile(join(workspace, 'existing.txt'), 'original\ntext')
  const existing = await checkpoints.begin(workspace, 'Edit existing')
  await checkpoints.captureFile(existing, 'existing.txt')
  await fs.writeFile(join(workspace, 'existing.txt'), 'changed')
  await checkpoints.finalize(existing)
  assert.equal((await checkpoints.getLatest(workspace))?.label, 'Edit existing')
  assert.equal((await checkpoints.undoLast(workspace)).success, true)
  assert.equal(await fs.readFile(join(workspace, 'existing.txt'), 'utf8'), 'original\ntext')

  // Undo removes a file created by the checkpoint.
  const created = await checkpoints.begin(workspace, 'Create file')
  await checkpoints.captureFile(created, 'new/nested.txt')
  await fs.mkdir(join(workspace, 'new'), { recursive: true })
  await fs.writeFile(join(workspace, 'new/nested.txt'), 'new')
  await checkpoints.finalize(created)
  assert.equal((await checkpoints.undoLast(workspace)).success, true)
  await assert.rejects(fs.access(join(workspace, 'new/nested.txt')))

  // A multi-file apply produces one checkpoint and restores every file.
  await fs.writeFile(join(workspace, 'one.txt'), 'one-before')
  const applied = await applyFileChanges(workspace, {
    label: 'Two files',
    changes: [
      { path: 'one.txt', content: 'one-after' },
      { path: 'two.txt', content: 'two-after' }
    ]
  }, checkpoints, tools as unknown as ToolsManager)
  assert.equal(applied.success, true)
  assert.deepEqual(applied.files, ['one.txt', 'two.txt'])
  assert.equal((await checkpoints.undoLast(workspace)).success, true)
  assert.equal(await fs.readFile(join(workspace, 'one.txt'), 'utf8'), 'one-before')
  await assert.rejects(fs.access(join(workspace, 'two.txt')))

  // Command-style workspace snapshots restore changed/deleted files and remove new files.
  await fs.writeFile(join(workspace, 'snapshot-a.txt'), 'A-before')
  await fs.writeFile(join(workspace, 'snapshot-b.txt'), 'B-before')
  const commandCheckpoint = await checkpoints.begin(workspace, 'Command snapshot')
  await checkpoints.captureFiles(commandCheckpoint, ['snapshot-a.txt', 'snapshot-b.txt'])
  await fs.writeFile(join(workspace, 'snapshot-a.txt'), 'A-after')
  await fs.rm(join(workspace, 'snapshot-b.txt'))
  await fs.writeFile(join(workspace, 'snapshot-new.txt'), 'new')
  await checkpoints.captureAbsentFiles(commandCheckpoint, ['snapshot-new.txt'])
  await checkpoints.finalize(commandCheckpoint)
  assert.equal((await checkpoints.undoLast(workspace)).success, true)
  assert.equal(await fs.readFile(join(workspace, 'snapshot-a.txt'), 'utf8'), 'A-before')
  assert.equal(await fs.readFile(join(workspace, 'snapshot-b.txt'), 'utf8'), 'B-before')
  await assert.rejects(fs.access(join(workspace, 'snapshot-new.txt')))

  // A failed batch rolls back itself without consuming an older checkpoint.
  await fs.writeFile(join(workspace, 'stable.txt'), 'stable-before')
  const older = await checkpoints.begin(workspace, 'Older checkpoint')
  await checkpoints.captureFile(older, 'stable.txt')
  await fs.writeFile(join(workspace, 'stable.txt'), 'stable-after')
  await checkpoints.finalize(older)

  await fs.writeFile(join(workspace, 'batch.txt'), 'batch-before')
  const failed = await applyFileChanges(workspace, {
    label: 'Failing batch',
    changes: [
      { path: 'batch.txt', content: 'batch-after' },
      { path: '../outside.txt', content: 'blocked' }
    ]
  }, checkpoints, tools as unknown as ToolsManager)
  assert.equal(failed.success, false)
  assert.equal(await fs.readFile(join(workspace, 'batch.txt'), 'utf8'), 'batch-before')
  assert.equal((await checkpoints.getLatest(workspace))?.id, older)
  assert.equal(await fs.readFile(join(workspace, 'stable.txt'), 'utf8'), 'stable-after')

  // Retention keeps the newest 20 completed checkpoints per workspace.
  for (let index = 0; index < 21; index++) {
    const id = await checkpoints.begin(workspace, `Retention ${index}`)
    const path = `retention-${index}.txt`
    await checkpoints.captureFile(id, path)
    await fs.writeFile(join(workspace, path), String(index))
    await checkpoints.finalize(id)
  }
  const checkpointIndex = JSON.parse(await fs.readFile(join(checkpointRoot, 'index.json'), 'utf8'))
  assert.equal(
    checkpointIndex.checkpoints.filter((item: { workspace: string }) => item.workspace === resolve(workspace)).length,
    20
  )

  // Diff review counts new files correctly and preserves separated edits.
  assert.deepEqual(buildDiff('', 'alpha\nbeta\n'), {
    lines: [
      { type: 'added', text: 'alpha' },
      { type: 'added', text: 'beta' }
    ],
    additions: 2,
    removals: 0
  })
  const diff = buildDiff('a\nb\nc\nd\ne\nf\ng\nh\ni', 'a\nB\nc\nd\ne\nf\ng\nH\ni')
  assert.equal(diff.additions, 2)
  assert.equal(diff.removals, 2)
  assert(diff.lines.some(line => line.type === 'added' && line.text === 'B'))
  assert(diff.lines.some(line => line.type === 'added' && line.text === 'H'))
  assert.deepEqual(buildDiff('same', 'same'), { lines: [], additions: 0, removals: 0 })

  console.log('checkpoint/diff tests: PASS')
} finally {
  await fs.rm(base, { recursive: true, force: true })
}
