import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { Source } from '../shared.ts'

const exec = promisify(execFile)
const projectName = /^[a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i
const across = 'github:activity'
export function githubSources(): Source[] {
  const names = (process.env.FORUM_GITHUB_REPOS ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  return [
    {
      id: across,
      label: 'Across my GitHub projects',
      group: 'GitHub',
      detail:
        'Browse repositories owned by the signed-in GitHub account, including private projects. Read code, commits, PRs and issues.',
    },
    ...[...new Set(names)].map((name) => {
      if (!projectName.test(name))
        throw new Error('FORUM_GITHUB_REPOS must contain comma-separated owner/repo names.')
      return {
        id: 'github:' + name,
        label: name,
        group: 'GitHub',
        detail: 'Read repository files, commits, pull requests, issues and comments through the GitHub API.',
      }
    }),
  ]
}

// Pin both host and method. Reject redirects, including moved repositories, so a read cannot leave its grant.
async function get(path: string, token: string, signal: AbortSignal, raw = false) {
  const response = await fetch('https://api.github.com' + path, {
    method: 'GET',
    signal,
    redirect: 'manual',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'User-Agent': 'agints',
    },
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(
      'GitHub read failed (HTTP ' + response.status + '). Check the path and repository access.',
    )
  }
  return raw ? response.text() : response.json()
}

export async function github(keys: string[], signal: AbortSignal, path?: string, raw = false) {
  signal.throwIfAborted()
  const first = keys[0]
  const allowed = keys.map((k) => k.slice('github:'.length).toLowerCase())
  const all = keys.includes(across)
  const target = path ?? (all ? '/user/repos?sort=pushed&per_page=10' : '/repos/' + first.slice(7))
  const [route, query] = target.split(/\?(.*)/)
  const list = all && route === '/user/repos'
  if (list) {
    const parameters = new URLSearchParams(query)
    for (const key of parameters.keys()) {
      if (!['page', 'per_page', 'sort', 'direction', 'since', 'before'].includes(key))
        throw new Error('Only owner repository listings are available.')
    }
    parameters.set('type', 'owner')
    path = route + '?' + parameters
  } else {
    const [, , owner, name] = route.split('/')
    const project = owner + '/' + name
    if (
      !route.startsWith('/repos/') ||
      route.includes('//') ||
      !owner ||
      !name ||
      !projectName.test(project) ||
      (!all && !allowed.includes(project.toLowerCase())) ||
      /[\\#\x00-\x1f]|%(?:2e|2f|25|5c)/i.test(route) ||
      route.split('/').some((part) => part === '..' || part === '.')
    )
      throw new Error('Use a repository read path within the selected GitHub source.')
    path = target
  }
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(20000)])
  // The CLI resolves its own credential. Never pass the token to the model or include CLI output in errors.
  const { stdout } = await exec('gh', ['auth', 'token', '--hostname', 'github.com'], {
    signal: timeout,
  }).catch(() => {
    timeout.throwIfAborted()
    throw new Error('Sign in to GitHub with gh on the server.')
  })
  const token = stdout.trim()
  if (all && !list && !allowed.includes(route.split('/').slice(2, 4).join('/').toLowerCase())) {
    const { login } = await get('/user', token, timeout)
    if (route.split('/')[2].toLowerCase() !== login.toLowerCase())
      throw new Error('This repository is not owned by the active GitHub account.')
  }
  return get(path, token, timeout, raw)
}
