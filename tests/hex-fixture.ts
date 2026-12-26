import { DatabaseSync } from 'node:sqlite'

export const question = 'Could the voice interface help me find my place again after a call?'
export const correction =
  'I changed my mind about an automatic jump. Could I preview the latest replies and then choose?'
export const longMessage = 'Reading position. '.repeat(500) + 'An anchor should survive reflow.'

export function createHexFixture(file: string) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE threads(thread TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE messages (n INTEGER PRIMARY KEY,"to" TEXT, "from" TEXT, author TEXT, at TEXT, body TEXT, taken_by TEXT);
    INSERT INTO threads VALUES('original','Returning after a call'),('another','A different conversation');
  `)
  const insert = db.prepare('INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?)')
  function message(n: number, author: string, body: string, channel = 'telegram', thread = 'original') {
    const at = new Date(Date.UTC(2026, 9, 6, 10, n)).toISOString()
    insert.run(n, thread, channel, author, at, body, n < 12 ? 'first' : 'second')
  }
  message(0, 'hex', 'No thread was attached.', 'terminal', '')
  message(1, 'owner', question)
  message(2, 'hex', 'What kind of interruption do you mean?')
  message(3, 'owner', 'Calls.')
  message(4, 'hex', 'Go straight to the newest message.')
  message(5, 'prompt', 'Revisit the prototype.', 'terminal')
  message(6, 'hex', longMessage, 'terminal')
  for (let i = 7; i <= 21; i++) message(i, 'hex', 'Experiment ' + i + '.')
  message(22, 'owner', correction)
  message(23, 'hex', 'You might keep the reading spot and use a reversible jump.')
  message(24, 'owner', 'Which keyboard shortcuts do we need?', 't3', 'another')
  db.close()
}
