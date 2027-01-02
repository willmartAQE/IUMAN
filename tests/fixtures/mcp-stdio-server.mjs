import readline from 'node:readline'

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
const respond = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`)
const fail = (id, code, message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`)

lines.on('line', line => {
  if (!line.trim()) return
  const message = JSON.parse(line)
  if (message.id === undefined) return
  switch (message.method) {
    case 'initialize':
      respond(message.id, {
        protocolVersion: message.params?.protocolVersion || '2025-11-25',
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: 'iuman-test-mcp', version: '1.0.0' }
      })
      break
    case 'ping':
      respond(message.id, {})
      break
    case 'tools/list':
      respond(message.id, {
        tools: [{
          name: 'add_numbers',
          description: 'Add two numbers',
          inputSchema: {
            type: 'object',
            properties: { a: { type: 'number' }, b: { type: 'number' } },
            required: ['a', 'b']
          },
          annotations: { readOnlyHint: true, destructiveHint: false }
        }]
      })
      break
    case 'tools/call': {
      if (message.params?.name !== 'add_numbers') {
        fail(message.id, -32602, 'Unknown tool')
        break
      }
      const a = Number(message.params.arguments?.a)
      const b = Number(message.params.arguments?.b)
      respond(message.id, {
        content: [{ type: 'text', text: `${a + b}` }],
        structuredContent: { sum: a + b }
      })
      break
    }
    case 'resources/list':
      respond(message.id, { resources: [{ uri: 'test://status', name: 'Status', mimeType: 'text/plain' }] })
      break
    case 'prompts/list':
      respond(message.id, { prompts: [{ name: 'review', description: 'Review code' }] })
      break
    default:
      fail(message.id, -32601, `Method not found: ${message.method}`)
  }
})
