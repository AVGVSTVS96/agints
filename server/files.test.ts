import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  realpathSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspace } from './workspace.ts'
import { machines, remoteFiles } from './files.ts'

test('just-bash only mounts selected local roots, read-only. Tailscale uses those same boundaries.', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agints-files-')))
  const root = join(dir, 'work')
  const other = join(dir, 'elsewhere')
  const old = process.env
  process.env = {
    ...old,
    FORUM_FILES: JSON.stringify([
      { id: 'local', label: 'Local', roots: [root] },
      { id: 'other', label: 'Other', roots: [other] },
    ]),
  }
  t.after(() => {
    process.env = old
    rmSync(dir, { recursive: true, force: true })
  })
  const sub = join(root, '.draft', 'one', 'two', 'three', 'four')
  mkdirSync(sub, { recursive: true })
  mkdirSync(other)
  const file = join(sub, 'test.ts')
  const body = 'test\n'.repeat(400) + '// Reference to tokens and voice interface v2\n'
  writeFileSync(file, body)
  writeFileSync(join(other, 'outside.txt'), 'outside')
  symlinkSync(other, join(root, 'link'))
  symlinkSync(join(other, 'outside.txt'), join(root, 'outside.txt'))
  const signal = AbortSignal.timeout(10000)
  const { run } = workspace({ threads: [], sources: ['files:local'] }, signal)
  const item = 'local/work/.draft/one/two/three/four/test.ts'
  assert.equal((await run('cat ' + item)).stdout, body)
  assert.match((await run('rg --hidden "voice interface" local/work')).stdout, /voice interface/)
  for (const p of [
    'other/elsewhere/outside.txt',
    'local/work/link/outside.txt',
    'local/work/outside.txt',
    file,
  ]) {
    assert.notEqual((await run('cat ' + p)).exitCode, 0)
  }
  await assert.rejects(run('echo changed > ' + item), /read.only/)
  assert.equal(readFileSync(file, 'utf8'), body)
  const remote = (...args: string[]) => remoteFiles(machines()[0], args, signal)
  assert.equal(await remote('cat', file), body)
  assert.equal(await remote('find', root, '*.ts'), file + '\n')
  assert.match(await remote('rg', 'voice interface', root), /voice interface/)
  for (const p of [other, join(root, 'link'), join(root, 'outside.txt'), root + '/../elsewhere'])
    await assert.rejects(remote('cat', p))
  assert.throws(() => workspace({ threads: [], sources: ['files:missing'] }, signal))
})
