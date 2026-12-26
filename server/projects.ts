import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const roots = (value?: string) =>
  value
    ?.split(delimiter)
    .filter(Boolean)
    .map((path) => resolve(path)) ?? []

export function projects() {
  const repos = new Map<string, string>()
  if (process.env.FORUM_PROJECTS || process.env.FORUM_WORKSPACES) repos.set('git:recent', '')
  for (const path of roots(process.env.FORUM_PROJECTS)) {
    const key = 'git:' + basename(path)
    if (repos.has(key)) throw new Error('Use unique repository names other than recent in FORUM_PROJECTS.')
    repos.set(key, path)
  }
  return repos
}

// Only the workspace grant permits discovery. Don't follow child symlinks or enter nested checkouts.
async function workspace() {
  const repos = new Map<string, string>()
  async function discover(path: string, recursive: boolean) {
    let entries
    try {
      entries = await readdir(path, { withFileTypes: true })
    } catch {
      return
    }
    if (entries.some((entry) => entry.name === '.git' && !entry.isSymbolicLink())) {
      const name = basename(path)
      let key = name
      for (let i = 2; repos.has(key) && repos.get(key) !== path; i++) key = name + '-' + i
      repos.set(key, path)
      return
    }
    if (!recursive) return
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'node_modules') await discover(join(path, entry.name), true)
    }
  }
  for (const path of roots(process.env.FORUM_PROJECTS)) await discover(path, false)
  for (const path of roots(process.env.FORUM_WORKSPACES)) await discover(path, true)
  return repos
}

export async function repositories(keys: string[]) {
  if (keys.includes('git:recent')) return workspace()
  const selected = new Map<string, string>()
  for (const [key, path] of projects()) if (keys.includes(key)) selected.set(key.slice(4), path)
  return selected
}

// Only run read commands. Keep host options (output paths, pagers, external diffs, etc.) out of argv.
export async function git(repos: Map<string, string>, args: string[], signal: AbortSignal) {
  if (!args.length || args[0] === 'repos') return [...repos.keys()].sort().join('\n') + '\n'
  const repo = args[0] === '-C' ? args.splice(0, 2)[1] : repos.size === 1 ? [...repos.keys()][0] : ''
  const path = repos.get(repo)
  if (!path) throw new Error('Use git repos, then git -C NAME …')
  const command = args.shift()
  if (!command || !['log', 'show', 'ls-tree', 'grep', 'diff'].includes(command))
    throw new Error('Available git reads: log, show, ls-tree, grep, diff.')
  const flags =
    /^(-[pinFrl]+|-\d+|-n|--(?:oneline|stat|shortstat|name-only|name-status|reverse|all|first-parent|no-merges|no-patch|no-color|full-tree|fixed-strings|ignore-case|follow)|--(?:grep|since|until|author|skip|max-count|format|pretty|date)=.+)$/
  const paths = args.indexOf('--')
  const options = paths === -1 ? args : args.slice(0, paths)
  if (options.some((a) => a.startsWith('-') && !flags.test(a))) throw new Error('Unsupported Git option.')
  // Keep the index (:file) and working copy outside the committed-history grant.
  if (command !== 'grep' && options.some((a) => a.startsWith(':')))
    throw new Error('Use a committed revision, e.g. git show HEAD:path.')
  if (command === 'grep') {
    const words = options.filter((a) => !a.startsWith('-'))
    if (!words.length) throw new Error('Supply a search term.')
    if (words.length === 1) args.splice(options.length, 0, 'HEAD')
    if (paths === -1) args.push('--')
  }
  if (command === 'diff') {
    const revisions = options.filter((a) => !a.startsWith('-'))
    if (revisions.length !== 2 || revisions.some((r) => !/^([a-f0-9]{4,64}|HEAD)([~^][0-9]*)*$/.test(r)))
      throw new Error('Use two commits, e.g. git diff HEAD~1 HEAD.')
    if (paths === -1) args.push('--')
  }
  if (command === 'ls-tree' && !options.some((a) => !a.startsWith('-')))
    args.splice(options.length, 0, 'HEAD')
  try {
    const { stdout } = await exec(
      'git',
      [
        '--no-pager',
        '--no-optional-locks',
        '-C',
        path,
        command,
        ...(['log', 'show', 'diff'].includes(command)
          ? ['--no-ext-diff', '--no-textconv', '--no-color']
          : []),
        ...(['log', 'show'].includes(command) ? ['--no-show-signature'] : []),
        ...args,
      ],
      {
        signal,
        maxBuffer: Infinity,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          GIT_CEILING_DIRECTORIES: dirname(path),
          GIT_NO_LAZY_FETCH: '1',
          GIT_TERMINAL_PROMPT: '0',
        },
      },
    )
    return stdout
  } catch (error) {
    signal.throwIfAborted()
    if (command === 'grep' && (error as { code?: number }).code === 1) return ''
    throw new Error('Git could not read that revision or path.')
  }
}
