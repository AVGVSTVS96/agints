import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { boardOwner } from './owner.ts'

test('the introduction follows its board across restarts and renaming keeps the same actor', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'agints-owner-'))
  const old = process.env
  process.env = { ...old, FORUM_ADMIN_ID: 'original-handle' }
  t.after(() => {
    process.env = old
    rmSync(root, { recursive: true, force: true })
  })
  const owner = boardOwner(root)
  const taken = (name: string) => name === 'pip'
  assert.equal(owner.read().name, '')
  owner.update({ name: 'Nora', about: 'I fix things.\n\n# Reading\nField guides.' }, taken)
  assert.equal(boardOwner(root).read().about, 'I fix things.\n\n# Reading\nField guides.')
  assert.throws(() => owner.update({ name: 'Pip', about: '' }, taken), /already taken/)
  assert.throws(() => owner.update({ name: 'X\n# Y', about: '' }, taken))
  assert.equal(owner.read().name, 'Nora')
  owner.update({ name: 'Noor', id: 'new-id', about: '' }, taken)
  assert.deepEqual(boardOwner(root).read(), { id: 'original-handle', name: 'Noor', about: '' })
  const path = join(root, 'about.md')
  assert.equal(readFileSync(path, 'utf8').trim(), '# Noor')
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o077, 0)
  assert.equal(boardOwner(join(root, 'another')).read().name, '')
})
