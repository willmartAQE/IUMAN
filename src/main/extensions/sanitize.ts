import type { McpConfigFile, McpServerConfig } from '@shared/mcp'

function envPlaceholder(server: string, key: string): string {
  const name = `IUMAN_${server}_${key}`.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase()
  return '${env:' + name + '}'
}

export function sanitizeMcp(config: McpConfigFile): { config: McpConfigFile; warnings: string[] } {
  const warnings: string[] = []
  const servers: Record<string, McpServerConfig> = {}
  for (const [name, server] of Object.entries(config.mcpServers)) {
    if (server.type === 'http') {
      const headers = server.headers ? Object.fromEntries(Object.entries(server.headers).map(([key, value]) => {
        if (/^\$\{env:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) return [key, value]
        warnings.push(`Replaced literal HTTP header ${name}.${key} with an environment placeholder`)
        return [key, envPlaceholder(name, key)]
      })) : undefined
      servers[name] = { ...server, headers }
    } else {
      const env = server.env ? Object.fromEntries(Object.entries(server.env).map(([key, value]) => {
        if (/^\$\{env:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value) || value === '1' || value === '${workspaceFolder}') return [key, value]
        warnings.push(`Replaced literal environment value ${name}.${key} with an environment placeholder`)
        return [key, envPlaceholder(name, key)]
      })) : undefined
      servers[name] = { ...server, env }
    }
  }
  return { config: { mcpServers: servers }, warnings }
}
