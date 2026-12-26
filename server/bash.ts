import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { appendFileSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { workspace } from './workspace.ts'

const { visit, env, trace } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
Object.assign(process.env, env)
const stopped = new AbortController()
const shell = workspace(visit, stopped.signal)
const server = new McpServer({ name: 'agints', version: '1.0.0' })
server.registerTool(
  'bash',
  {
    description: shell.description,
    inputSchema: { command: z.string() },
    annotations: { readOnlyHint: true },
  },
  async ({ command }, { signal }) => {
    if (trace) appendFileSync(trace, JSON.stringify(command) + '\n', { mode: 0o600 })
    const { stdout, stderr, exitCode } = await shell.run(command, signal)
    return {
      content: [
        {
          type: 'text',
          text: stdout + (stderr ? '\n' + stderr : '') + (exitCode ? '\nExit ' + exitCode : ''),
        },
      ],
    }
  },
)
server.server.onclose = () => stopped.abort()
process.stdin.once('end', () => stopped.abort())
await server.connect(new StdioServerTransport())
