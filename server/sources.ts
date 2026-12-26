import type { Source, Timeline } from '../shared.ts'
import { hexSource, hexLog, type HistoryQuery } from './hex.ts'
import { fileSources, machines, remoteFiles } from './files.ts'
import { githubSources, github } from './github.ts'
import { projects, repositories, git } from './projects.ts'
import { conversationSources, t3Log } from './conversations.ts'
import { newsSources, feed } from './news.ts'
import { socialSources, timeline } from './social.ts'

function localGit(): Source[] {
  return Array.from(projects().keys(), (id) => ({
    id,
    label: id === 'git:recent' ? 'Across local workspaces' : id.slice(4),
    group: 'Git',
    detail:
      id === 'git:recent'
        ? 'Read every repository under the configured workspaces, including personal repositories and past commits.'
        : 'Browse committed files, search code and read history and diffs.',
  }))
}

export function catalog() {
  return [
    ...githubSources(),
    ...fileSources(),
    ...localGit(),
    ...(process.env.FORUM_HEX_ARCHIVE ? [hexSource()] : []),
    ...conversationSources(),
    ...socialSources(),
    ...newsSources(),
  ]
}

export function validateSources(keys: string[]) {
  const available = new Set(
    catalog()
      .filter((s) => !s.unavailable)
      .map((s) => s.id),
  )
  if (keys.some((k) => !available.has(k)))
    throw new Error('A source is unavailable. Review the selected sources.')
}

export async function previewSource(
  id: string,
  options: HistoryQuery & { timeline?: Timeline },
  signal: AbortSignal,
) {
  validateSources([id])
  switch (id.split(':')[0]) {
    case 'hex':
      return hexLog(signal, options)
    case 't3':
      return t3Log([id], options)
    case 'git':
      return git(await repositories([id]), id === 'git:recent' ? [] : ['log', '-10'], signal)
    case 'github':
      return github([id], signal)
    case 'files': {
      const machine = machines().find((m) => 'files:' + m.id === id)!
      return remoteFiles(machine, [], signal)
    }
    case 'x':
      return timeline(
        [id],
        signal,
        options.timeline && options.timeline !== 'posts' ? ['--' + options.timeline] : [],
      )
    default:
      return feed(id, signal)
  }
}
