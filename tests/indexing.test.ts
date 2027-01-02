import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { SemanticIndexManager, tokenizeForIndex } from '../src/main/indexing/manager'

const root = await fs.mkdtemp(join(tmpdir(), 'iuman-indexing-'))
const workspace = join(root, 'workspace')
await fs.mkdir(join(workspace, 'src'), { recursive: true })
await fs.mkdir(join(workspace, 'node_modules', 'ignored'), { recursive: true })

try {
  await fs.writeFile(join(workspace, 'src/authSession.ts'), [
    'export function validateAccessToken(token: string): boolean {',
    '  return token.startsWith("iuman_")',
    '}',
    '',
    'export function restoreUserSession() {',
    '  return validateAccessToken("iuman_local")',
    '}'
  ].join('\n'))
  await fs.writeFile(join(workspace, 'src/database.ts'), 'export async function persistConversation() { return "sqlite storage" }\n')
  await fs.writeFile(join(workspace, 'README.md'), '# Project\n\nThe login flow restores a local user session.\n')
  await fs.writeFile(join(workspace, '.env'), 'SECRET=not-indexed')
  await fs.writeFile(join(workspace, 'node_modules', 'ignored', 'secret.ts'), 'export const shouldNeverAppear = true')

  assert.deepEqual(tokenizeForIndex('validateAccessToken user_session.ts'), ['validate', 'access', 'token', 'user', 'session', 'ts'])
  const manager = new SemanticIndexManager()
  await manager.setWorkspace(workspace)
  let status = await manager.refresh(true)
  assert.equal(status.state, 'ready')
  assert.equal(status.files, 3)
  assert(status.chunks >= 3)
  assert.equal(await fs.access(join(workspace, '.iuman', 'index', 'workspace-index.json')).then(() => true), true)

  let response = await manager.search('authentication token validation', 5)
  assert.equal(response.results[0].path, 'src/authSession.ts')
  assert(response.results[0].matchedTerms.includes('token'))
  response = await manager.search('database persistence repository', 5)
  assert.equal(response.results[0].path, 'src/database.ts')
  assert(!JSON.stringify(response.results).includes('SECRET'))
  assert(!JSON.stringify(response.results).includes('shouldNeverAppear'))

  await fs.writeFile(join(workspace, 'src/newFeature.ts'), 'export function automaticUpgradeCheck() { return "release version" }\n')
  status = await manager.refresh()
  assert.equal(status.files, 4)
  response = await manager.search('update release version', 5)
  assert.equal(response.results[0].path, 'src/newFeature.ts')

  await fs.rm(join(workspace, 'src/database.ts'))
  await manager.refresh()
  response = await manager.search('sqlite storage', 5)
  assert(!response.results.some(result => result.path === 'src/database.ts'))
  manager.close()

  const restored = new SemanticIndexManager()
  await restored.setWorkspace(workspace)
  const restoredStatus = restored.getStatus()
  assert.equal(restoredStatus.files, 3)
  response = await restored.search('automatic upgrade', 5)
  assert.equal(response.results[0].path, 'src/newFeature.ts')
  restored.close()
  console.log('semantic indexing tests: PASS')
} finally {
  await fs.rm(root, { recursive: true, force: true })
}
