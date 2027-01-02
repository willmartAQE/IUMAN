import assert from 'node:assert/strict'
import { sanitizeMcp } from '../src/main/extensions/sanitize'

const result = sanitizeMcp({
  mcpServers: {
    remote: {
      type: 'http',
      url: 'https://example.com/mcp',
      headers: {
        Authorization: 'Bearer literal-secret',
        'X-Safe': '${env:SAFE_HEADER}'
      },
      allowRemote: true
    },
    local: {
      type: 'stdio',
      command: 'node',
      args: ['server.mjs'],
      env: {
        API_TOKEN: 'literal-token',
        SAFE_TOKEN: '${env:SAFE_TOKEN}',
        ELECTRON_RUN_AS_NODE: '1',
        IUMAN_WORKSPACE: '${workspaceFolder}'
      }
    }
  }
})

const remote = result.config.mcpServers.remote
const local = result.config.mcpServers.local
assert(remote.type === 'http')
assert(local.type !== 'http')
assert.equal(remote.headers?.Authorization, '${env:IUMAN_REMOTE_AUTHORIZATION}')
assert.equal(remote.headers?.['X-Safe'], '${env:SAFE_HEADER}')
assert.equal(local.env?.API_TOKEN, '${env:IUMAN_LOCAL_API_TOKEN}')
assert.equal(local.env?.SAFE_TOKEN, '${env:SAFE_TOKEN}')
assert.equal(local.env?.ELECTRON_RUN_AS_NODE, '1')
assert.equal(local.env?.IUMAN_WORKSPACE, '${workspaceFolder}')
assert.equal(result.warnings.length, 2)
console.log('extensions bundle tests: PASS')
