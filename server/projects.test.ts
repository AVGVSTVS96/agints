import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { projects, git, repositories } from './projects.ts'

const signal = new AbortController().signal
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agints-repos-'))
  const old = process.env
  process.env = { ...old, FORUM_PROJECTS: '', FORUM_WORKSPACES: '' }
  t.after(() => {
    process.env = old
    rmSync(root, { recursive: true, force: true })
  })
  return root
}
function init(dir: string) {
  mkdirSync(dir, { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      dir,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=reader@example.invalid',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ])
  git('init', '-q')
  return (message: string) => {
    git('add', '-A')
    git('commit', '--allow-empty', '-qm', message)
  }
}

test('full committed Git content, history, search and diffs stay inside a repository grant', async (t) => {
  const root = fixture(t)
  const repo = join(root, 'app')
  const commit = init(repo)
  process.env.FORUM_PROJECTS = repo
  const original = 'original\n' + 'unchanged line\n'.repeat(300)
  writeFileSync(join(repo, 'notes.md'), original)
  writeFileSync(join(root, 'outside'), 'DO NOT READ')
  symlinkSync(join(root, 'outside'), join(repo, 'link'))
  commit('First commit')
  const revision = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const current = original + 'last line\n'
  writeFileSync(join(repo, 'notes.md'), current)
  commit('New version\n\nFull commit details.')
  writeFileSync(join(repo, 'notes.md'), 'work in progress')
  writeFileSync(join(repo, 'untracked'), 'untracked')
  const repos = await repositories(['git:app'])
  const run = (...args: string[]) => git(repos, args, signal)
  assert.match(await run('log'), /Full commit details/)
  assert.doesNotMatch(await run('log', '--grep=First'), /New version/)
  assert.equal(await run('show', 'HEAD:notes.md'), current)
  assert.equal(await run('show', revision + ':notes.md'), original)
  assert.equal(await run('ls-tree', '-r', '--name-only', 'HEAD'), 'link\nnotes.md\n')
  assert.equal(await run('grep', '-n', 'last line'), 'HEAD:notes.md:302:last line\n')
  assert.equal(await run('grep', 'absent'), '')
  assert.equal(await run('grep', 'work in progress', '--', 'notes.md'), '')
  await assert.rejects(run('grep', 'work in progress', 'notes.md'))
  await assert.rejects(run('show', ':notes.md'))
  assert.match(await run('diff', 'HEAD~1', 'HEAD'), /\+last line/)
  assert.doesNotMatch(await run('show', 'HEAD:link'), /DO NOT READ/)
  await assert.rejects(run('show', 'HEAD:../outside'))
  await assert.rejects(run('-C', 'other', 'log'))
  await assert.rejects(run('log', '--output=other'))
  await assert.rejects(run('add', '.'))
  await assert.rejects(git(repos, ['log'], AbortSignal.abort()), { name: 'AbortError' })
})

test('workspace grant discovers repositories and lets residents choose one to read', async (t) => {
  const root = fixture(t)
  const workspace = join(root, 'workspace')
  const explicit = join(root, 'explicit')
  init(explicit)('Explicit')
  init(join(workspace, 'app'))('App')
  init(join(workspace, 'group', 'lib'))('Nested')
  init(join(workspace, 'group', 'deep', 'nested'))('Deeply nested')
  init(join(workspace, '.private'))('Hidden')
  init(join(root, 'unlisted'))('Outside')
  symlinkSync(join(root, 'unlisted'), join(workspace, 'escape'))
  process.env.FORUM_PROJECTS = explicit
  process.env.FORUM_WORKSPACES = workspace
  assert.deepEqual([...projects().keys()], ['git:recent', 'git:explicit'])
  const repos = await repositories(['git:recent'])
  const run = (repo: string) => git(repos, ['-C', repo, 'log'], signal)
  assert.deepEqual((await git(repos, ['repos'], signal)).trim().split('\n'), [
    '.private',
    'app',
    'explicit',
    'lib',
    'nested',
  ])
  assert.match(await run('lib'), /Nested/)
  assert.match(await run('nested'), /Deeply nested/)
  await assert.rejects(run('escape'))
  await assert.rejects(run('../unlisted'))
})
