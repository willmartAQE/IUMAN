import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { SteeringManager, matchesGlob } from '../src/main/steering/manager'

const workspace = await fs.mkdtemp(join(tmpdir(), 'iuman-steering-'))
const manager = new SteeringManager()

try {
  await fs.mkdir(join(workspace, 'src', 'components'), { recursive: true })
  await fs.writeFile(join(workspace, 'README.md'), '# Example\n\nA local-first test product.\n')
  await fs.writeFile(join(workspace, 'package.json'), JSON.stringify({
    scripts: { test: 'node --test', build: 'tsc' },
    dependencies: { react: '^18.0.0' },
    devDependencies: { typescript: '^5.0.0' }
  }))
  await fs.writeFile(join(workspace, 'src', 'components', 'Button.tsx'), 'export const Button = () => null\n')

  assert.equal(matchesGlob('src/App.tsx', 'src/**/*.tsx'), true)
  assert.equal(matchesGlob('src/components/Button.tsx', 'src/**/*.tsx'), true)
  assert.equal(matchesGlob('src/components/Button.ts', 'src/**/*.tsx'), false)
  assert.equal(matchesGlob('README.md', '*.md'), true)

  const defaults = await manager.generateDefaults(workspace)
  assert.deepEqual(defaults.map(document => document.id), ['product', 'tech', 'structure'])
  assert.equal((await manager.generateDefaults(workspace)).length, 0)
  assert.equal((await manager.list(workspace)).length, 3)

  let context = await manager.buildContext(workspace, ['src/components/Button.tsx'], 'Create a button')
  assert.deepEqual(context.included.map(item => item.id), ['product', 'structure', 'tech'])
  assert.match(context.content, /local-first test product/)
  assert.match(context.content, /npm run test/)

  const styles = await manager.create(workspace, 'React component rules')
  const savedStyles = await manager.save(workspace, {
    ...styles,
    inclusion: 'fileMatch',
    fileMatch: ['src/**/*.tsx'],
    content: '# React rules\n\nUse function components.'
  })
  assert.equal(savedStyles.inclusion, 'fileMatch')
  context = await manager.buildContext(workspace, ['src/components/Button.tsx'], '')
  assert(context.included.some(item => item.id === savedStyles.id && item.reason.includes('Button.tsx')))
  context = await manager.buildContext(workspace, ['src/server.ts'], '')
  assert(!context.included.some(item => item.id === savedStyles.id))

  const manual = await manager.create(workspace, 'Release safety')
  await manager.save(workspace, {
    ...manual,
    inclusion: 'manual',
    fileMatch: [],
    content: '# Release safety\n\nNever publish without explicit approval.'
  })
  context = await manager.buildContext(workspace, [], 'Prepare files only')
  assert(!context.included.some(item => item.id === manual.id))
  context = await manager.buildContext(workspace, [], `Prepare files with @steering:${manual.id}`)
  assert(context.included.some(item => item.id === manual.id && item.reason.includes('manual reference')))

  const raw = await fs.readFile(join(workspace, '.iuman', 'steering', `${savedStyles.id}.md`), 'utf8')
  assert.match(raw, /^---\ntitle:/)
  assert.match(raw, /inclusion: fileMatch/)
  assert.match(raw, /fileMatch: \["src\/\*\*\/\*\.tsx"\]/)

  await manager.delete(workspace, manual.id)
  await assert.rejects(manager.get(workspace, manual.id))
  console.log('steering tests: PASS')
} finally {
  await fs.rm(workspace, { recursive: true, force: true })
}
