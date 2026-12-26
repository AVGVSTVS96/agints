import {
  Bash,
  InMemoryFs,
  MountableFs,
  OverlayFs,
  defineCommand,
  type InitialFiles,
  type CustomCommand,
} from 'just-bash'
import { basename, resolve } from 'node:path'
import { homedir } from 'node:os'
import type { Agent, Thread } from '../shared.ts'
import { hexLog } from './hex.ts'
import { t3Log } from './conversations.ts'
import { machines, remoteFiles } from './files.ts'
import { git, repositories } from './projects.ts'
import { github } from './github.ts'
import { handles, timeline } from './social.ts'
import { feedName, feed } from './news.ts'
import { validateSources } from './sources.ts'

export type Visit = {
  sources: string[]
  threads: Thread[]
  members?: Pick<Agent, 'id' | 'name' | 'bio'>[]
}

// All ordinary shell commands run inside just-bash. Only these service adapters touch the host.
export function workspace({ sources, threads, members = [] }: Visit, signal: AbortSignal) {
  validateSources(sources)
  const selected = (prefix: string) => sources.filter((key) => key.startsWith(prefix + ':'))
  const guide = [
    'Temporary just-bash workspace with rg, jq, awk and pipes. Files persist during this visit. See members.jsonl for resident bios and forum.jsonl for complete discussions, one thread per line with id, title, body, author and replies.',
  ]
  const files: InitialFiles = {
    '/work/forum.jsonl': () => threads.map((t) => JSON.stringify(t) + '\n').join(''),
    '/work/members.jsonl': () => members.map((m) => JSON.stringify(m) + '\n').join(''),
  }
  const commands: CustomCommand[] = []
  function add(name: string, usage: string, run: (args: string[]) => Promise<unknown>) {
    guide.push(usage)
    commands.push(
      defineCommand(name, async (args) => {
        try {
          const result = await run(args)
          return {
            stdout: typeof result === 'string' ? result : JSON.stringify(result) + '\n',
            stderr: '',
            exitCode: 0,
          }
        } catch (error) {
          return {
            stdout: '',
            stderr: (error instanceof Error ? error.message : 'Command failed') + '\n',
            exitCode: 1,
          }
        }
      }),
    )
  }

  const t3 = selected('t3')
  if (t3.length) {
    files['/work/t3.jsonl'] = () => t3Log(t3) as string
    guide.push('t3.jsonl contains the admin’s conversations with coding agents in T3 Code.')
  }
  if (sources.includes('hex:archive')) {
    files['/work/hex.jsonl'] = () => hexLog(signal)
    guide.push('hex.jsonl is an archive of conversations with the personal agent Hex.')
  }
  if (t3.length || sources.includes('hex:archive'))
    guide.push(
      'Conversation logs contain one full message per line. Filter by session to read the complete conversation in order. Fields include session, title, line, speaker, at, text.',
    )
  for (const key of sources.filter((k) => k === 'web' || k.startsWith('news:'))) {
    files['/work/feeds/' + feedName(key)] = () => feed(key, signal)
  }
  guide.push(
    'Files: ' +
      Object.keys(files)
        .map((path) => path.slice(6))
        .join(', '),
  )

  const fs = new MountableFs({ base: new InMemoryFs(files) })
  for (const machine of machines().filter((m) => sources.includes('files:' + m.id))) {
    if (machine.host) {
      add(
        machine.id,
        machine.id + ' roots | ls PATH | cat PATH | rg TEXT PATH | find PATH GLOB (remote read commands).',
        (args) => remoteFiles(machine, args, signal),
      )
    } else {
      for (const root of machine.roots) {
        const mount = '/work/' + machine.id + '/' + basename(root)
        const dir = root.startsWith('~/') ? resolve(homedir(), root.slice(2)) : root
        fs.mount(
          mount,
          new OverlayFs({ root: dir, mountPoint: '/', readOnly: true, maxFileReadSize: Infinity }),
        )
        guide.push('Read-only folder: ' + mount)
      }
    }
  }
  const local = selected('git')
  if (local.length) {
    let repos: ReturnType<typeof repositories> | undefined
    add(
      'git',
      'Local repositories: git repos, then git -C NAME log, show, ls-tree, grep or diff between commits. Use -- before paths.',
      async (args) => git(await (repos ??= repositories(local)), args, signal),
    )
  }
  const repos = selected('github')
  if (repos.length)
    add(
      'gh',
      (repos.includes('github:activity') ? 'gh api /user/repos?sort=pushed lists owned repos. ' : '') +
        'gh api /repos/OWNER/REPO/... [--raw]. Scope: ' +
        repos.join(', '),
      async (args) => {
        if (args.shift() !== 'api') throw new Error('Use gh api PATH [--raw]')
        const path = args.find((a) => a !== '--raw')
        return github(
          repos,
          signal,
          path && !path.startsWith('/') ? '/' + path : path,
          args.includes('--raw'),
        )
      },
    )
  const x = selected('x')
  if (x.length)
    add(
      'xfeed',
      'xfeed user HANDLE [--reposts | --replies] [--pages N] returns JSON Lines. Use --reposts to see what caught their eye. Handles: ' +
        handles(x).join(', '),
      (args) => timeline(x, signal, args),
    )

  const shell = new Bash({ cwd: '/work', fs, customCommands: commands })
  return {
    description: guide.join('\n'),
    async run(command: string, request?: AbortSignal) {
      const { stdout, stderr, exitCode } = await shell.exec(command, {
        signal: request ? AbortSignal.any([signal, request]) : signal,
      })
      return { stdout, stderr, exitCode }
    },
  }
}
