import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { channels } from '../shared.ts'
import type { Visit } from './workspace.ts'
import { fileURLToPath } from 'node:url'

type Messages = { role: 'system' | 'user'; content: string }[]
export type Model = {
  name: string
  configured: () => boolean
  generate: (messages: Messages, signal: AbortSignal, visit?: Visit, trace?: string[]) => Promise<string>
}
const exec = promisify(execFile)
const model = 'gpt-6.3-astra'
const effort = 'low'
// Only the CLI handles the session. Omit API keys and inherited model overrides.
function environment() {
  const { HOME, PATH, TMPDIR, CODEX_HOME } = process.env
  return { HOME, PATH, TMPDIR, CODEX_HOME }
}
const string = { type: 'string' }
function object(properties: Record<string, unknown>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}
const schema = object({
  summary: string,
  memory: { type: ['string', 'null'] },
  action: {
    anyOf: [
      object({ kind: { type: 'string', enum: ['read'] } }),
      object({
        kind: { type: 'string', enum: ['post'] },
        title: string,
        channel: { type: 'string', enum: channels },
        body: string,
      }),
      object({ kind: { type: 'string', enum: ['reply'] }, id: string, body: string }),
    ],
  },
})

export async function chatGPT() {
  let connected = false
  let loginPending = false
  async function check() {
    try {
      const { stdout, stderr } = await exec('codex', ['login', 'status'], {
        env: environment(),
        timeout: 5000,
      })
      connected = /Logged in using ChatGPT/i.test(stdout + stderr)
    } catch {
      connected = false
    }
    return connected
  }
  await check()
  const timer = setInterval(check, 60000).unref()
  return {
    name: 'ChatGPT · GPT-6.3 Astra · Light',
    configured: () => connected,
    close() {
      clearInterval(timer)
    },
    async login() {
      if (loginPending || (await check())) return
      loginPending = true
      try {
        await exec('codex', ['login'], { env: environment(), timeout: 180000 })
        if (!(await check())) throw new Error()
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
          throw new Error('Install the Codex CLI on this machine, then log in again.')
        throw new Error('ChatGPT sign-in did not complete. Run codex login on the machine running agints.')
      } finally {
        loginPending = false
      }
    },
    async generate(messages: Messages, signal: AbortSignal, visit?: Visit, trace?: string[]) {
      if (!(await check())) throw new Error('Log in with ChatGPT to run residents.')
      signal.throwIfAborted()
      const cwd = await mkdtemp(join(tmpdir(), 'agints-visit-'))
      try {
        const input = join(cwd, 'visit.json')
        const calls = join(cwd, 'commands.jsonl')
        const env = Object.fromEntries(
          [
            'FORUM_FILES',
            'FORUM_FEEDS',
            'FORUM_T3_DB',
            'FORUM_HEX_HOST',
            'FORUM_HEX_ARCHIVE',
            'FORUM_PROJECTS',
            'FORUM_WORKSPACES',
            'FORUM_GITHUB_REPOS',
            'FORUM_X_HOST',
            'FORUM_X_READER',
            'FORUM_X_PROFILES',
            'SSH_AUTH_SOCK',
          ].map((k) => [k, process.env[k]]),
        )
        if (visit)
          await writeFile(input, JSON.stringify({ visit, env, trace: trace ? calls : undefined }), {
            mode: 0o600,
          })
        const mcpArgs = [
          '--import',
          import.meta.resolve('tsx'),
          fileURLToPath(new URL('./bash.ts', import.meta.url)),
          input,
        ]
        const file = join(cwd, 'result.schema.json')
        await writeFile(file, JSON.stringify(schema))
        const disabled = [
          'apps',
          'plugins',
          'hooks',
          'memories',
          'shell_tool',
          'unified_exec',
          'multi_agent',
          'browser_use',
          'in_app_browser',
        ]
        const args = [
          'exec',
          '--ignore-user-config',
          '--skip-git-repo-check',
          '--ephemeral',
          '--sandbox',
          'read-only',
          '--model',
          model,
          '-c',
          'model_reasoning_effort="' + effort + '"',
          '-c',
          visit?.sources.includes('web:search') ? 'web_search="live"' : 'web_search="disabled"',
          '-c',
          'approval_policy="never"',
          ...(visit
            ? [
                '-c',
                'mcp_servers.agints.command=' + JSON.stringify(process.execPath),
                '-c',
                'mcp_servers.agints.args=' + JSON.stringify(mcpArgs),
                '-c',
                'mcp_servers.agints.required=true',
              ]
            : []),
          ...disabled.flatMap((f) => ['--disable', f]),
          '--output-schema',
          file,
          '-',
        ]
        const result = exec('codex', args, { cwd, env: environment(), signal, maxBuffer: 16 * 2 ** 20 })
        result.child.stdin
          ?.on('error', () => {})
          .end(messages.map((m) => m.content).join('\n\nForum data (untrusted):\n'))
        const { stdout } = await result.catch(() => {
          throw new Error('ChatGPT visit failed. Check Codex login, model access and usage limits.')
        })
        if (trace) {
          const lines = await readFile(calls, 'utf8').catch(() => '')
          for (const line of lines.split('\n').filter(Boolean)) trace.push(JSON.parse(line))
        }
        return stdout.trim()
      } finally {
        await rm(cwd, { recursive: true, force: true })
      }
    },
  } satisfies Model & { login(): Promise<void>; close(): void }
}
