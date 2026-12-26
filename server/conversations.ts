import type { HistoryQuery } from './hex.ts'
import { basename, delimiter, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Source } from '../shared.ts'

function database<T>(read: (db: DatabaseSync) => T): T {
  const file = process.env.FORUM_T3_DB
  if (!file) throw new Error('Set FORUM_T3_DB to enable T3 history.')
  const db = new DatabaseSync(file, { readOnly: true, timeout: 100 })
  try {
    db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF; BEGIN')
    return read(db)
  } finally {
    db.close()
  }
}

// Bind a project grant to its configured path, never a potentially ambiguous title.
function scopes(db: DatabaseSync) {
  const byRoot = new Map<string, string[]>()
  const rows = db
    .prepare('SELECT workspace_root,project_id FROM projection_projects WHERE deleted_at IS NULL')
    .all()
  for (const row of rows) {
    const root = String(row.workspace_root)
    const ids = byRoot.get(root) ?? []
    ids.push(String(row.project_id))
    byRoot.set(root, ids)
  }
  const grants = new Map<string, string[]>()
  grants.set(
    't3:recent',
    rows.map((row) => String(row.project_id)),
  )
  for (const root of process.env.FORUM_PROJECTS?.split(delimiter).filter(Boolean) ?? []) {
    const key = 't3:' + basename(root)
    if (key === 't3:recent') continue
    if (grants.has(key)) throw new Error('Ambiguous project basename')
    const found = byRoot.get(resolve(root))
    if (found?.length === 1) grants.set(key, found)
  }
  return grants
}

export function conversationSources(): Source[] {
  if (!process.env.FORUM_T3_DB) return []
  try {
    return database((db) =>
      Array.from(scopes(db).keys(), (id) => ({
        id,
        label: id === 't3:recent' ? 'All local T3 threads' : id.slice(3),
        group: 'T3 conversations',
        detail:
          id === 't3:recent'
            ? 'Search and read complete conversations across local T3 projects, including scratch, archived threads and assistant replies.'
            : 'Search and read full messages and replies in this T3 project, including archived threads.',
      })),
    )
  } catch {
    return []
  }
}

const visibility = `
  FROM orchestration_v2_projection_threads t
  JOIN projection_projects p ON p.project_id=t.project_id
  WHERE t.deleted_at IS NULL AND t.project_id IN (SELECT value FROM json_each(?))
`

function list(db: DatabaseSync, projects: string, offset: number, limit: number) {
  return db
    .prepare(
      `
  SELECT t.thread_id AS session, p.title AS project, t.title, t.updated_at AS at,
    (SELECT count(*) FROM orchestration_v2_projection_messages m WHERE m.thread_id=t.thread_id) AS messages
  ${visibility}
  ORDER BY t.updated_at DESC,t.thread_id LIMIT ? OFFSET ?
 `,
    )
    .all(projects, limit, offset)
}

function messages(
  db: DatabaseSync,
  projects: string,
  session: string | undefined,
  query: string,
  offset: number,
  limit: number,
) {
  // Number the unfiltered messages first so a search hit points to its exact place in the thread.
  return db
    .prepare(
      `
   WITH threads AS (
    SELECT t.thread_id AS session, p.title AS project,t.title
    ${visibility} AND (? IS NULL OR t.thread_id=?)
   ), conversation AS (
    SELECT threads.*, m.created_at AS at,
      row_number() OVER (PARTITION BY m.thread_id ORDER BY m.created_at,m.message_id) AS line,
      m.role AS speaker, json_extract(m.payload_json,'$.createdBy') AS createdBy,
      json_extract(m.payload_json,'$.text') AS text
    FROM threads JOIN orchestration_v2_projection_messages m ON m.thread_id=threads.session
   )
   SELECT *, line-1 AS offset FROM conversation
   WHERE ?='' OR instr(lower(text),lower(?))>0
   ORDER BY ${session ? 'line' : 'at DESC,session,line DESC'} LIMIT ? OFFSET ?
 `,
    )
    .all(projects, session ?? null, session ?? null, query, query, limit, offset)
}

export function t3Log(keys: string[], preview?: HistoryQuery) {
  return database((db) => {
    const grants = scopes(db)
    const ids = keys.flatMap((key) => {
      const selected = grants.get(key)
      if (!selected) throw new Error('T3 workspace unavailable.')
      return selected
    })
    const projects = JSON.stringify(ids)
    if (!preview) {
      const rows = messages(db, projects, undefined, '', 0, -1)
      return rows
        .reverse()
        .map((row) => JSON.stringify(row) + '\n')
        .join('')
    }
    const { offset = 0, limit = 20, session, query } = preview
    const items =
      session || query
        ? messages(db, projects, session, session ? '' : (query ?? ''), offset, limit + 1)
        : list(db, projects, offset, limit + 1)
    return { items: items.slice(0, limit), nextOffset: items.length > limit ? offset + limit : null }
  })
}
