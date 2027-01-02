import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { McpManager } from '../src/main/mcp/manager'

const root = await fs.mkdtemp(join(tmpdir(), 'iuman-mcp-'))
const userRoot = join(root, 'user')
const workspace = join(root, 'workspace')
const fixture = resolve('tests/fixtures/mcp-stdio-server.mjs')
await fs.mkdir(join(workspace, '.iuman'), { recursive: true })
await fs.mkdir(userRoot, { recursive: true })

const httpServer = createServer(async (request, response) => {
  if (request.method === 'GET') {
    response.writeHead(405).end()
    return
  }
  if (request.method === 'DELETE') {
    response.writeHead(200).end()
    return
  }
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  const message = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { id?: number; method: string; params?: Record<string, unknown> }
  if (message.id === undefined) {
    response.writeHead(202).end()
    return
  }
  let result: unknown
  if (message.method === 'initialize') {
    result = { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'http-test', version: '1.0.0' } }
  } else if (message.method === 'tools/list') {
    result = { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] }
  } else if (message.method === 'tools/call') {
    const args = message.params?.arguments as { text?: string } | undefined
    result = { content: [{ type: 'text', text: args?.text || '' }] }
  } else if (message.method === 'resources/list') {
    result = { resources: [] }
  } else if (message.method === 'prompts/list') {
    result = { prompts: [] }
  } else {
    result = {}
  }
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
})
await new Promise<void>(resolveListen => httpServer.listen(0, '127.0.0.1', resolveListen))
const httpAddress = httpServer.address()
if (!httpAddress || typeof httpAddress === 'string') throw new Error('Unable to start HTTP MCP fixture')
const localHttpUrl = `http://127.0.0.1:${httpAddress.port}/mcp`

try {
  await fs.writeFile(join(userRoot, 'mcp.json'), JSON.stringify({
    mcpServers: {
      calculator: { type: 'stdio', command: '/missing/user/server' }
    }
  }))
  await fs.writeFile(join(workspace, '.iuman', 'mcp.json'), JSON.stringify({
    mcpServers: {
      calculator: {
        type: 'stdio',
        command: process.execPath,
        args: [fixture],
        env: { IUMAN_TEST_WORKSPACE: '${workspaceFolder}' },
        enabled: true
      }
    }
  }))

  const manager = new McpManager(userRoot)
  await manager.setWorkspace(workspace)
  let configuration = await manager.getConfiguration()
  assert.equal(configuration.effectiveServers.length, 1)
  assert.equal(configuration.effectiveServers[0].source, 'workspace')
  assert.equal(configuration.effectiveServers[0].trusted, false)
  await assert.rejects(manager.connect('calculator'), /requires approval/)

  let servers = await manager.trustAndConnect('calculator')
  const connected = servers[0]
  assert.equal(connected.state, 'connected')
  assert.equal(connected.trusted, true)
  assert.equal(connected.toolCount, 1)
  assert.equal(connected.resourceCount, 1)
  assert.equal(connected.promptCount, 1)
  assert.equal(connected.tools[0].name, 'add_numbers')
  assert.equal(connected.tools[0].readOnly, true)

  const definitions = manager.getToolDefinitions()
  assert.equal(definitions.length, 1)
  assert.equal(definitions[0].function.name, 'mcp__calculator__add_numbers')
  assert.deepEqual(definitions[0].function.parameters.required, ['a', 'b'])
  const call = await manager.callTool(definitions[0].function.name, { a: 2, b: 3 })
  assert.equal(call.success, true)
  assert.match(JSON.stringify(call.data), /"sum":5/)

  await manager.disconnect('calculator')
  assert.equal((await manager.listServers())[0].state, 'disconnected')
  assert.equal(manager.getToolDefinitions().length, 0)

  const restartedManager = new McpManager(userRoot)
  await restartedManager.setWorkspace(workspace)
  assert.equal((await restartedManager.listServers())[0].state, 'connected')
  await restartedManager.closeAll()

  // Streamable HTTP works on localhost and still requires explicit trust.
  configuration = await manager.saveWorkspaceConfig({
    mcpServers: {
      localHttp: { type: 'http', url: localHttpUrl, enabled: true }
    }
  })
  assert.equal(configuration.effectiveServers.find(server => server.name === 'localHttp')?.transport, 'http')
  servers = await manager.trustAndConnect('localHttp')
  assert.equal(servers.find(server => server.name === 'localHttp')?.state, 'connected')
  const httpTool = manager.getToolDefinitions()[0]
  const httpCall = await manager.callTool(httpTool.function.name, { text: 'hello MCP' })
  assert.equal(httpCall.success, true)
  assert.match(JSON.stringify(httpCall.data), /hello MCP/)

  // A configuration change invalidates prior trust and remote HTTPS needs explicit opt-in.
  configuration = await manager.saveWorkspaceConfig({
    mcpServers: {
      calculator: {
        type: 'stdio',
        command: process.execPath,
        args: [fixture, '--changed'],
        enabled: true
      },
      remote: {
        type: 'http',
        url: 'https://example.com/mcp',
        allowRemote: false,
        enabled: true
      }
    }
  })
  assert.equal(configuration.effectiveServers.find(server => server.name === 'calculator')?.trusted, false)
  await assert.rejects(manager.trustAndConnect('remote'), /allowRemote/)

  // The built-in starter pack generates and connects a dependency-free local server.
  const starterWorkspace = join(root, 'starter-workspace')
  await fs.mkdir(starterWorkspace, { recursive: true })
  await fs.writeFile(join(starterWorkspace, 'package.json'), JSON.stringify({ name: 'starter', scripts: { test: 'echo ok' } }))
  const starterManager = new McpManager(join(root, 'starter-user'))
  await starterManager.setWorkspace(starterWorkspace)
  let starterConfiguration = await starterManager.createStarterPack()
  assert(starterConfiguration.workspaceConfig.mcpServers['iuman-workspace-tools'])
  await fs.access(join(starterWorkspace, '.iuman', 'mcp-servers', 'workspace-tools.mjs'))
  let starterServers = await starterManager.trustAndConnect('iuman-workspace-tools')
  assert.equal(starterServers[0].state, 'connected')
  assert.equal(starterServers[0].toolCount, 5)
  const diagnosticsTool = starterManager.getToolDefinitions().find(tool => tool.function.name.endsWith('workspace_diagnostics'))
  assert(diagnosticsTool)
  const diagnostics = await starterManager.callTool(diagnosticsTool!.function.name, {})
  assert.equal(diagnostics.success, true)
  assert.match(JSON.stringify(diagnostics.data), /starter/)
  await starterManager.closeAll()

  const trust = JSON.parse(await fs.readFile(join(userRoot, 'mcp-trust.json'), 'utf8')) as Record<string, string>
  assert(Object.keys(trust).some(key => key.includes('calculator')))
  assert(Object.values(trust).every(value => /^[a-f0-9]{64}$/.test(value)))
  await manager.closeAll()
  console.log('mcp tests: PASS')
} finally {
  await new Promise<void>(resolveClose => httpServer.close(() => resolveClose()))
  await fs.rm(root, { recursive: true, force: true })
}
