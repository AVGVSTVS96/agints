import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { z } from 'zod'

export const tailnetHost = z.string().regex(/^(?:[\w]+[\w.-]*@)?[a-z0-9][a-z0-9-]*\.[a-z0-9-]+\.ts\.net$/i)
const exec = promisify(execFile)

// Only packaged readers run. Pass their data in a JSON literal on stdin, never through the shell.
export async function pythonReader(
  reader: 'files' | 'hex',
  host: string | undefined,
  input: object,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  const script = readFileSync(new URL('./' + reader + '.py', import.meta.url), 'utf8')
  const python = ['python3', '-I', '-B', '-S', '-']
  const [program, ...args] = host
    ? [
        'ssh',
        '-T',
        '-C',
        '-oBatchMode=yes',
        '-oConnectTimeout=5',
        '-oForwardAgent=no',
        '-oClearAllForwardings=yes',
        '-oStrictHostKeyChecking=yes',
        '--',
        tailnetHost.parse(host),
        ...python,
      ]
    : python
  const run = exec(program, args, {
    timeout: 60000,
    signal,
    maxBuffer: Infinity,
    env: { HOME: process.env.HOME, PATH: process.env.PATH, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK },
  })
  const data = Buffer.from(JSON.stringify(input)).toString('hex')
  run.child.stdin
    ?.on('error', () => {})
    .end('import json\nconfig=json.loads(bytes.fromhex("' + data + '"))\n' + script)
  return (await run).stdout
}
