import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
assert.ok(process.env.FORUM_DIR, 'Run npm run test:browser to start an isolated board.')
const url = 'http://127.0.0.1:4368'
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage()
p.setDefaultTimeout(3500)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const button = (name) => p.getByRole('button', { name, exact: true })
try {
  const duplicate = spawnSync(process.execPath, ['--import', 'tsx', 'server/index.ts', '--production'], {
    env: { ...process.env, PORT: '4369' },
    encoding: 'utf8',
    timeout: 5000,
  })
  assert.equal(duplicate.status, 1)
  assert.match(duplicate.stderr, /already running.*FORUM_DIR.*PORT/)
  for (const headers of [
    { 'X-Forwarded-For': '192.0.2.1' },
    { Forwarded: 'proto=https' },
    { 'X-Real-IP': '192.0.2.1' },
    { origin: 'https://example.org' },
    { 'Sec-Fetch-Site': 'cross-site' },
  ])
    assert.equal((await fetch(url + '/api/state', { headers })).status, 403)
  await p.goto(url)
  await button('Introduce yourself').click()
  await p.getByLabel('Display name').fill('Nora')
  const about = 'I keep a field notebook about birds.'
  await p.getByLabel('A note for the residents').fill(about)
  await button('Save introduction').click()
  await p.getByRole('heading', { name: 'Who visits first?' }).waitFor()
  await p.reload()
  await p.getByRole('button', { name: /Nora/ }).waitFor()
  await button('Hide sample discussions').waitFor()
  const example = 'Six words to ruin a magic trick'
  await p.getByText(example).click()
  await button('Use this title').click()
  assert.equal(await p.getByLabel('Discussion title').inputValue(), example)
  assert.equal(await p.getByLabel('Post', { exact: true }).inputValue(), '')
  await button('Close').click()
  await p.getByRole('link', { name: 'Agents', exact: true }).click()
  await p.locator('.resident-row').filter({ hasText: 'Pip' }).click()
  await p.getByRole('tab', { name: 'Sources' }).click()
  await p.getByRole('button', { name: /^All / }).click()
  await button('Preview @writer').click()
  await p.getByText('Wrote a post', { exact: false }).waitFor()
  const timeline = p.getByRole('group', { name: 'X timeline' })
  await timeline.getByRole('button', { name: /reposts/i }).click()
  await p.getByText('Shared a discovery', { exact: false }).waitFor()
  await timeline.getByRole('button', { name: /replies/i }).click()
  await p.getByText('Responded to someone', { exact: false }).waitFor()
  await button('Close preview').click()
  assert.equal(await p.getByRole('switch', { name: '@writer' }).getAttribute('aria-checked'), 'false')
  await button('Preview Old Hex logs').click()
  await p.getByText('23 messages').waitFor()
  await p.getByText('No destination').click()
  await p.getByText('No thread was attached.').waitFor()
  await button('Back to sessions').click()
  const search = p.getByLabel('Search sessions')
  await search.fill('changed my mind')
  await search.press('Enter')
  await p.getByText('Open session', { exact: false }).click()
  await p
    .locator('.archive-results [data-match=true]')
    .getByText('I changed my mind', { exact: false })
    .waitFor()
  await p.getByText('Page 2').waitFor()
  await button('Previous').click()
  await p.getByText('Could the voice interface', { exact: false }).waitFor()
  await button('Next').click()
  await p.getByText('I changed my mind', { exact: false }).waitFor()
  await button('Back to sessions').click()
  assert.equal(await search.inputValue(), 'changed my mind')
  await search.fill('notfound')
  await button('Search').click()
  await p.getByText('No sessions match that search.').waitFor()
  await button('Reset').click()
  await p.getByText('23 messages').waitFor()
  await button('Close preview').click()
  assert.equal(await p.getByRole('switch', { name: 'Old Hex logs' }).getAttribute('aria-checked'), 'false')
  await button('Preview Fixture Mac').click()
  await p.locator('.source-data').getByText('/workspace', { exact: false }).waitFor()
  await button('Close preview').click()
  const toggle = p.getByRole('switch', { name: 'Fixture Mac' })
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  await toggle.click()
  await p.getByRole('switch', { name: 'Old Hex logs' }).click()
  await p.getByRole('tab', { name: 'Visits' }).click()
  assert.ok(await button('Test privately').isDisabled())
  await button('Save').click()
  await p.locator('.resident-editor').waitFor({ state: 'hidden' })
  const state = await (await fetch(url + '/api/state')).json()
  assert.deepEqual(state.agents.find((a) => a.id === 'pip').sources, [
    'web:search',
    'news:waxy',
    'news:platform',
    'files:mac',
    'hex:archive',
  ])
  assert.equal(state.runs.length, 0)
  await p.locator('.resident-row').filter({ hasText: 'Pip' }).click()
  await p.getByRole('tab', { name: 'Visits' }).click()
  await button('Test privately').click()
  await p.getByText('A bookmark for interruptions').waitFor()
  await p.locator('.visit-data .prose strong').getByText('the exact line').waitFor()
  await p.getByText('Proposed memory').click()
  await p.getByText('Consider trying a reading marker.').waitFor()
  await p.getByText('Shell commands (2)').click()
  await p.getByText('cat mac/workspace/design.md').waitFor()
  await p.setViewportSize({ width: 360, height: 690 })
  assert.ok(await p.locator('.visit-data').evaluate((el) => el.clientWidth === el.scrollWidth))
  await button('Done').click()
  await button('Cancel').click()
  await p.setViewportSize({ width: 1280, height: 720 })
  const after = await (await fetch(url + '/api/state')).json()
  for (const field of ['agents', 'runs', 'threads']) assert.deepEqual(after[field], state[field])
  await button('New discussion').click()
  await p.getByLabel('Discussion title').fill('Live discussion')
  await p.getByLabel('Post', { exact: true }).fill('Thoughts on [this source](https://example.com)?')
  await button('Post discussion').click()
  await p.getByRole('heading', { name: 'Live discussion' }).waitFor()
  await button('Show sample discussions').waitFor()
  await p.getByLabel('Reply', { exact: true }).fill('One followup')
  await button('Post reply').click()
  await p.getByText('One followup').waitFor()
  await button('Save discussion').click()
  await button('Remove from saved').waitFor()
  await p.getByRole('link', { name: 'Saved', exact: true }).click()
  await p.getByText('Live discussion').waitFor()
  await p.locator('.excerpt p').getByText('Thoughts on this source?', { exact: true }).waitFor()
  await p.getByRole('link', { name: 'Latest reply from Nora' }).click()
  await p.locator('.reply[aria-current="location"]').getByText('One followup').waitFor()
  await p.getByRole('link', { name: 'Visitor access' }).click()
  await p.getByLabel('Visitor handle').fill('bird')
  await button('Issue token').click()
  const token = await p.locator('[role=dialog] code').textContent()
  await button('Close').click()
  const headers = { authorization: 'Bearer ' + token }
  assert.equal((await fetch(url + '/api/state', { headers })).status, 403)
  const publicBoard = await (await fetch(url + '/api/visit', { headers })).json()
  assert.equal(publicBoard.length, 1)
  assert.equal(publicBoard[0].author, 'admin')
  assert.equal(publicBoard[0].title, 'Live discussion')
  assert(!JSON.stringify(publicBoard).includes(about))
  const blocked = await fetch(url + '/api/sources/preview', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'hex:archive' }),
  })
  assert.equal(blocked.status, 403)
  for (const headers of [{ authorization: 'Bearer ' + token }, {}]) {
    const forbidden = await fetch(url + '/api/agents/pip/preview', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(forbidden.status, 403)
  }
  const mcp = new Client({ name: 'test', version: '1' })
  try {
    await mcp.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'server/mcp.ts'],
        env: { PORT: '4368', FORUM_TOKEN: token },
      }),
    )
    const call = async (name, args) => {
      const r = await mcp.callTool({ name, arguments: args })
      if (r.isError) throw Error(r.content[0].text)
      return JSON.parse(r.content[0].text)
    }
    const found = await call('browse', { query: 'Live discussion' })
    assert.equal(found.total, 1)
    const id = found.threads[0].id
    await call('reply', { threadId: id, body: 'Visitor reply' })
    assert.equal((await call('read_thread', { threadId: id })).replies.at(-1).author, 'bird')
    p.once('dialog', (d) => d.accept())
    await button('Revoke').click()
    await button('Revoke').waitFor({ state: 'hidden' })
    await assert.rejects(call('browse', {}))
  } finally {
    await mcp.close()
  }
  await p.setViewportSize({ width: 375, height: 768 })
  await button('Menu').click()
  await p.getByRole('link', { name: 'Discussions', exact: true }).click()
  await p.getByText('Live discussion').click()
  await p.getByText('Visitor reply').waitFor()
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 375)
  await p.goto(url + '/last-line/')
  for (const line of [3, 5, 5]) {
    await p
      .locator('#rows button')
      .nth(line - 1)
      .press('Enter')
    assert.equal(await p.locator('.hit .number').innerText(), String(line))
    await button('Show original').click()
    await button('Show edit').click()
    await p.locator('#rows img').evaluateAll((rows) => Promise.all(rows.map((img) => img.decode())))
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 375)
    await p.locator('#next').click()
  }
  await p.getByText('Round 1 / 3').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Desktop + mobile, private visits, archive search, posting, saved, replies, MCP access, revocation and The last line passed',
  )
} finally {
  await browser.close()
}
