import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import simpleGit from 'simple-git'
import * as XLSX from 'xlsx'
import { CheckpointManager } from '../src/main/checkpoints/manager'
import { GitWorkspaceManager } from '../src/main/git/manager'
import { DiagnosticsManager, parseDiagnosticOutput } from '../src/main/diagnostics/manager'
import { parseFantacalcioListText, processAttachmentBuffer } from '../src/main/attachments/extract'
import { ToolsManager } from '../src/main/tools'

const root = await fs.mkdtemp(join(tmpdir(), 'iuman-workspace-tools-'))
const workspace = join(root, 'workspace')
await fs.mkdir(workspace)
const gitWrapper = join(root, 'git-arm64.sh')
await fs.writeFile(gitWrapper, '#!/bin/sh\nexec /usr/bin/arch -arm64 /usr/bin/git "$@"\n', { mode: 0o700 })

try {
  const git = simpleGit({ baseDir: workspace }).customBinary(gitWrapper)
  await git.init()
  await git.addConfig('user.name', 'IUMAN Test')
  await git.addConfig('user.email', 'iuman@example.test')
  await fs.writeFile(join(workspace, 'tracked.ts'), 'export const value = 1\n')
  await fs.writeFile(join(workspace, 'package.json'), JSON.stringify({
    name: 'workspace-test',
    scripts: {
      typecheck: 'node -e "console.error(\'tracked.ts(2,3): error TS2322: Test type error\'); process.exit(2)"',
      lint: 'node -e "process.exit(0)"',
      test: 'node -e "console.error(\'FAIL sample regression\'); process.exit(1)"'
    }
  }))
  await git.add(['tracked.ts', 'package.json'])
  await git.commit('initial')

  const checkpoints = new CheckpointManager(join(root, 'checkpoints'))
  const manager = new GitWorkspaceManager(checkpoints, gitWrapper)
  manager.setWorkspace(workspace)
  let status = await manager.status()
  assert.equal(status.isRepository, true)
  assert.equal(status.files.length, 0)

  await fs.writeFile(join(workspace, 'tracked.ts'), 'export const value = 2\n')
  await fs.writeFile(join(workspace, 'new.ts'), 'export const created = true\n')
  status = await manager.status()
  assert.deepEqual(status.files.map(file => file.path).sort(), ['new.ts', 'tracked.ts'])
  await manager.stage(['tracked.ts'])
  status = await manager.status()
  assert.equal(status.files.find(file => file.path === 'tracked.ts')?.staged, true)
  const stagedDiff = await manager.diff('tracked.ts', true)
  assert.match(stagedDiff, /value = 2/)
  await manager.unstage(['tracked.ts'])
  assert.equal((await manager.status()).files.find(file => file.path === 'tracked.ts')?.staged, false)

  const discarded = await manager.discard('tracked.ts')
  assert.equal(await fs.readFile(join(workspace, 'tracked.ts'), 'utf8'), 'export const value = 1\n')
  assert(discarded.checkpointId)
  const restored = await checkpoints.rollback(discarded.checkpointId, workspace)
  assert.equal(restored.success, true)
  assert.equal(await fs.readFile(join(workspace, 'tracked.ts'), 'utf8'), 'export const value = 2\n')

  await manager.stage(['tracked.ts'])
  status = await manager.commit('update tracked value')
  assert.equal(status.files.some(file => file.path === 'tracked.ts'), false)
  assert.equal(status.commits[0].message, 'update tracked value')
  await assert.rejects(manager.checkoutBranch('bad branch'), /Invalid/)

  const parsed = parseDiagnosticOutput('src/main.ts(10,4): error TS2345: Bad argument', 'typescript', workspace)
  assert.equal(parsed[0].path, 'src/main.ts')
  assert.equal(parsed[0].line, 10)
  assert.equal(parsed[0].code, 'TS2345')

  const diagnostics = new DiagnosticsManager()
  diagnostics.setWorkspace(workspace)
  let diagnosticsResult = await diagnostics.run('problems')
  assert.equal(diagnosticsResult.success, false)
  assert.equal(diagnosticsResult.diagnostics[0].path, 'tracked.ts')
  assert.equal(diagnosticsResult.diagnostics[0].line, 2)
  diagnosticsResult = await diagnostics.run('tests')
  assert.equal(diagnosticsResult.diagnostics[0].source, 'test')

  const commandTools = new ToolsManager()
  commandTools.setWorkspace(workspace)
  const pythonResult = await commandTools.runCommand('python -c "print(6 * 7)"')
  assert.equal(pythonResult.success, true)
  assert.match(JSON.stringify(pythonResult.data), /42/)
  assert.match(JSON.stringify(pythonResult.data), /python3/)
  const failedCommand = await commandTools.runCommand('python -c "import sys; sys.exit(3)"')
  assert.equal(failedCommand.success, false)
  assert.match(failedCommand.error || '', /code 3/)

  const textAttachment = await processAttachmentBuffer('notes.md', Buffer.from('# Notes\nUse the API.'), 'text/markdown')
  assert.equal(textAttachment.kind, 'text')
  assert.match(textAttachment.context, /Use the API/)
  const csvAttachment = await processAttachmentBuffer('data.csv', Buffer.from('name,value\nalpha,1\n'), 'text/csv')
  assert.equal(csvAttachment.kind, 'data')
  assert.match(csvAttachment.context, /alpha, 1/)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['name', 'value'], ['beta', 2]]), 'Data')
  const spreadsheet = await processAttachmentBuffer('data.xlsx', XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(spreadsheet.kind, 'data')
  assert.match(spreadsheet.context, /beta,2/)
  const docx = await fs.readFile('node_modules/mammoth/test/test-data/tables.docx')
  const document = await processAttachmentBuffer('tables.docx', docx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.equal(document.kind, 'document')
  assert(document.context.length > 30)
  const imageAttachment = await processAttachmentBuffer('shot.png', Buffer.from('fake-png'), 'image/png')
  assert.equal(imageAttachment.kind, 'image')
  assert.match(imageAttachment.previewDataUrl || '', /^data:image\/png;base64,/)

  const structured = parseFantacalcioListText([
    'Listone Serie A 2026/2027',
    '4 calciatori in elenco',
    'PORTIERI1', 'QCALCIATORESQUADRAETÀPRESO', '20MAIGNAN', 'MIL', '32',
    'DIFENSORI1', 'QCALCIATORESQUADRAETÀPRESO', '10DE MARZI GIORGIO', 'ROM', '20',
    'CENTROCAMPISTI1', 'QCALCIATORESQUADRAETÀPRESO', '8ROSSI', 'JUV', '24',
    'ATTACCANTI1', 'QCALCIATORESQUADRAETÀPRESO', '15BIANCHI', 'INT', '27'
  ].join('\n'))
  assert.equal(structured?.rows.length, 4)
  assert.match(structured?.csv || '', /10,DE MARZI GIORGIO,ROM,20,,DIFENSORI/)
  assert.equal((structured?.csv.trim().split('\n').length || 0), 5)

  console.log('workspace tools tests: PASS')
} finally {
  await fs.rm(root, { recursive: true, force: true })
}
