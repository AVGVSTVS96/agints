import { execFile } from 'node:child_process'
import { parseArgs, promisify } from 'node:util'
import { z } from 'zod'
import type { Source } from '../shared.ts'

const exec = promisify(execFile)
function reader() {
  const value = process.env.FORUM_X_READER?.trim().replace(/^@/, '')
  return value && /^\w{1,15}$/.test(value) ? value.toLowerCase() : undefined
}

function accounts() {
  const profiles = new Map<string, string>()
  const configured = process.env.FORUM_X_PROFILES?.trim()
  if (!configured) return profiles
  for (const entry of configured.split(',')) {
    const match = /^([a-z0-9_-]+)\s*=\s*@?(\w{1,15})$/i.exec(entry.trim())
    if (!match) throw new Error('FORUM_X_PROFILES must contain comma-separated id=handle pairs.')
    const key = 'x:' + match[1]
    if (profiles.has(key)) throw new Error('FORUM_X_PROFILES requires unique profile IDs.')
    profiles.set(key, match[2])
  }
  return profiles
}

function host() {
  const value = process.env.FORUM_X_HOST?.trim() ?? ''
  return /^(?:[a-z0-9_][\w.-]*@)?[a-z0-9][\w.-]*$/i.test(value) ? value : undefined
}

export function socialSources(): Source[] {
  return Array.from(accounts(), ([id, handle]) => ({
    id,
    label: '@' + handle,
    group: 'X',
    detail: 'Read this profile’s posts, reposts and replies on demand through xfeed.',
    ...(!host() || !reader()
      ? { unavailable: 'Configure FORUM_X_HOST and FORUM_X_READER on the server.' }
      : {}),
  }))
}

export function handles(keys: string[]) {
  return [...accounts()].filter(([key]) => keys.includes(key)).map(([, name]) => name)
}

export async function timeline(keys: string[], signal: AbortSignal, args: string[] = []) {
  const users = handles(keys)
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      pages: { type: 'string' },
      replies: { type: 'boolean' },
      reposts: { type: 'boolean' },
      json: { type: 'boolean' },
    },
  })
  const [action = 'user', name = users[0]] = positionals
  const handle = users.find((user) => user.toLowerCase() === name?.replace(/^@/, '').toLowerCase())
  if (action !== 'user' || !handle || positionals.length > 2)
    throw new Error('Use xfeed user with a granted handle.')
  const { replies, reposts } = values
  if (replies && reposts) throw new Error('Choose --replies or --reposts.')
  const pages = z.coerce.number().int().positive().optional().parse(values.pages)
  const remote = host()
  const identity = reader()
  if (!remote || !identity) throw new Error('X reader unavailable. Check FORUM_X_HOST and FORUM_X_READER.')
  // The profile tab can omit reposts. Use X's own filter with the granted handle.
  const query = reposts
    ? `search 'from:${handle} filter:nativeretweets'`
    : 'user ' + handle + (replies ? ' --replies' : '')
  const command = [
    `test "$(xfeed whoami | tr '[:upper:]' '[:lower:]')" = "@${identity}" || exit 41`,
    'xfeed ' + query + (pages ? ' --pages ' + pages : '') + ' --json || exit 42',
  ].join('\n')
  try {
    const { stdout } = await exec(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=5',
        '-o',
        'StrictHostKeyChecking=yes',
        '-o',
        'ForwardAgent=no',
        '-o',
        'ClearAllForwardings=yes',
        '--',
        remote,
        command,
      ],
      {
        signal,
        maxBuffer: Infinity,
        env: { HOME: process.env.HOME, PATH: process.env.PATH, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK },
      },
    )
    if (!reposts) return stdout
    return stdout
      .split('\n')
      .filter((line) => line.trim() && JSON.parse(line).reposted_by?.toLowerCase() === handle.toLowerCase())
      .map((line) => line + '\n')
      .join('')
  } catch (error) {
    signal.throwIfAborted()
    if ((error as { code?: number }).code === 41)
      throw new Error('Could not confirm the configured X session on the xfeed host.')
    throw new Error('X read unavailable. Check xfeed and its SSH connection.')
  }
}
