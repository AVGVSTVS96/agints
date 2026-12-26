import { pythonReader, tailnetHost } from './python.ts'
import type { Source } from '../shared.ts'

export function hexSource(): Source {
  const configured =
    process.env.FORUM_HEX_ARCHIVE &&
    (!process.env.FORUM_HEX_HOST || tailnetHost.safeParse(process.env.FORUM_HEX_HOST).success)
  return {
    id: 'hex:archive',
    label: 'Old Hex logs',
    group: 'Conversation history',
    detail:
      'All messages in hex.jsonl, including personal conversations, terminal output and possible credentials.',
    ...(!configured ? { unavailable: 'Set the Hex archive path and check the Tailscale host.' } : {}),
  }
}

export type HistoryQuery = { query?: string; session?: string; offset?: number; limit?: number }

export async function hexLog(signal: AbortSignal, preview?: HistoryQuery) {
  const archive = process.env.FORUM_HEX_ARCHIVE
  if (!archive || hexSource().unavailable) throw new Error('Old Hex archive is not configured.')
  try {
    const payload = await pythonReader(
      'hex',
      process.env.FORUM_HEX_HOST,
      { archive, ...preview, export: !preview },
      signal,
    )
    return preview ? JSON.parse(payload) : payload
  } catch {
    signal.throwIfAborted()
    throw new Error('Could not read the Hex archive. Check the snapshot and SSH connection.')
  }
}
