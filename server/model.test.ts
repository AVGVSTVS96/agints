import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chatGPT } from './model.ts'

test('the ChatGPT adapter requires ChatGPT auth, uses the resident model and passes data on stdin', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agints-cli-'))
  const old = process.env
  process.env = {
    ...old,
    PATH: dir + ':' + old.PATH,
    OPENAI_API_KEY: 'must-not-inherit',
    CODEX_API_KEY: 'must-not-inherit',
  }
  const cli = join(dir, 'codex')
  writeFileSync(cli, '#!/bin/sh\necho "Logged in using an API key"\n', { mode: 0o700 })
  const provider = await chatGPT()
  t.after(() => {
    provider.close()
    process.env = old
    rmSync(dir, { recursive: true, force: true })
  })
  const signal = new AbortController().signal
  assert.equal(provider.configured(), false)
  await assert.rejects(provider.generate([], signal), /Log in with ChatGPT/)
  writeFileSync(
    cli,
    `#!/bin/sh
if [ "$1" = "login" ]; then echo "Logged in using ChatGPT" >&2; exit 0; fi
node -e 'console.log(JSON.stringify({args:process.argv,stdin:require("fs").readFileSync(0,"utf8"),keys:!!(process.env.OPENAI_API_KEY||process.env.CODEX_API_KEY)}))' -- "$@"`,
  )
  await provider.login()
  assert.equal(provider.configured(), true)
  const result = JSON.parse(
    await provider.generate([{ role: 'user', content: 'private observation' }], signal),
  )
  assert.equal(result.keys, false)
  assert.equal(result.stdin, 'private observation')
  assert.equal(result.args.includes('private observation'), false)
  for (const arg of [
    '--ephemeral',
    '--ignore-user-config',
    'read-only',
    'web_search="disabled"',
    'gpt-6.3-astra',
    'model_reasoning_effort="low"',
    '--output-schema',
  ])
    assert.ok(result.args.includes(arg))
  const web = JSON.parse(await provider.generate([], signal, { threads: [], sources: ['web:search'] }))
  assert.ok(web.args.includes('web_search="live"'))
  assert.ok(!web.args.includes('web_search="disabled"'))
})
