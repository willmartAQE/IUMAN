import readline from 'node:readline'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { promisify } from 'node:util'
import { join } from 'node:path'

const execFileAsync = promisify(execFile)
const workspace = process.env.IUMAN_WORKSPACE || process.cwd()
const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
const respond = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
const fail = (id, code, message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
const text = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })

async function git(args) {
  const result = await execFileAsync('/usr/bin/git', args, { cwd: workspace, timeout: 30000, maxBuffer: 2 * 1024 * 1024 })
  return (result.stdout || result.stderr || '').trim()
}

const tools = [
  { name: 'git_status', description: 'Show the current branch and concise Git status', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: 'git_diff', description: 'Show the current Git diff', inputSchema: { type: 'object', properties: { staged: { type: 'boolean' } } }, annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: 'git_log', description: 'Show recent Git commits', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 50 } } }, annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: 'workspace_scripts', description: 'List package.json scripts and dependencies', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: 'workspace_diagnostics', description: 'Inspect workspace metadata and configuration files', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, destructiveHint: false } }
]

async function callTool(name, args = {}) {
  if (name === 'git_status') return text(await git(['status', '--short', '--branch']))
  if (name === 'git_diff') return text(await git(['diff', ...(args.staged ? ['--cached'] : [])]))
  if (name === 'git_log') {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 10))
    return text(await git(['log', '--oneline', '--decorate', '-n', String(limit)]))
  }
  if (name === 'workspace_scripts') {
    const data = JSON.parse(await fs.readFile(join(workspace, 'package.json'), 'utf8'))
    return text({ scripts: data.scripts || {}, dependencies: Object.keys(data.dependencies || {}), devDependencies: Object.keys(data.devDependencies || {}) })
  }
  if (name === 'workspace_diagnostics') {
    const names = await fs.readdir(workspace)
    const packageJson = await fs.readFile(join(workspace, 'package.json'), 'utf8').then(JSON.parse).catch(() => null)
    return text({ workspace, hasGit: names.includes('.git'), hasTypeScript: names.includes('tsconfig.json'), packageName: packageJson?.name || null, scripts: Object.keys(packageJson?.scripts || {}), topLevelEntries: names.filter(name => !name.startsWith('.')).slice(0, 100) })
  }
  throw new Error('Unknown tool: ' + name)
}

lines.on('line', async line => {
  if (!line.trim()) return
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.id === undefined) return
  try {
    if (message.method === 'initialize') {
      respond(message.id, { protocolVersion: message.params?.protocolVersion || '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'iuman-workspace-tools', version: '1.0.0' } })
    } else if (message.method === 'ping') respond(message.id, {})
    else if (message.method === 'tools/list') respond(message.id, { tools })
    else if (message.method === 'tools/call') respond(message.id, await callTool(message.params?.name, message.params?.arguments))
    else if (message.method === 'resources/list') respond(message.id, { resources: [] })
    else if (message.method === 'prompts/list') respond(message.id, { prompts: [] })
    else fail(message.id, -32601, 'Method not found: ' + message.method)
  } catch (error) {
    fail(message.id, -32000, error instanceof Error ? error.message : String(error))
  }
})
