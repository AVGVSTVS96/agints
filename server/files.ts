import { pythonReader, tailnetHost } from './python.ts'
import { z } from 'zod'
import type { Source } from '../shared.ts'

const config = z.array(
  z.object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/),
    label: z.string().min(1),
    host: tailnetHost.optional(),
    roots: z.array(z.string().regex(/^(?:~)?\//)).min(1),
  }),
)
export function machines() {
  const rows = config.parse(JSON.parse(process.env.FORUM_FILES || '[]'))
  if (new Set(rows.map((m) => m.id)).size !== rows.length)
    throw new Error('Duplicate machine in FORUM_FILES.')
  return rows
}
export function fileSources(): Source[] {
  return machines().map((m) => ({
    id: 'files:' + m.id,
    label: m.label + (m.host ? ' · Tailscale' : ''),
    group: 'Files',
    detail:
      'Browse, search and read files under ' +
      m.roots.join(', ') +
      '. Includes hidden and uncommitted files.',
  }))
}

export async function remoteFiles(
  machine: ReturnType<typeof machines>[number],
  args: string[],
  signal: AbortSignal,
) {
  const [command = 'roots', ...params] = args
  try {
    return await pythonReader('files', machine.host, { roots: machine.roots, command, params }, signal)
  } catch {
    signal.throwIfAborted()
    throw new Error(
      'Check the path and connection. Use roots, ls PATH, cat PATH, rg TEXT PATH or find PATH GLOB.',
    )
  }
}
