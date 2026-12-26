"""Export log messages, or serve one page for the admin preview. Never open a live store."""

import json
import sqlite3
from pathlib import Path

archive = Path(config["archive"]).expanduser()
db = sqlite3.connect(archive.as_uri() + "?mode=ro&immutable=1", uri=True)
db.row_factory = sqlite3.Row
db.execute("PRAGMA trusted_schema=OFF")
db.execute("PRAGMA temp_store=MEMORY")
limit = config.get("limit", 20)
params = {
    "session": config.get("session"),
    "query": config.get("query", ""),
    "offset": config.get("offset", 0),
    "size": limit + 1,
}

# Same thread key and chronological order as the original 'hex log'.
messages = """
    WITH lines AS (
        SELECT n, "to" AS session, at,
               row_number() OVER (PARTITION BY "to" ORDER BY at,n) AS line
          FROM messages WHERE :session IS NULL OR "to"=:session
    )
    SELECT l.*, line-1 AS offset,
           coalesce(nullif(t.name,''),nullif(l.session,''),'No destination') AS title,
           m.author AS speaker, m."from" AS channel, m.body AS text, m.taken_by AS run
      FROM lines l JOIN messages m USING(n) LEFT JOIN threads t ON t.thread=l.session
"""
if config["export"]:
    for row in db.execute(messages + " ORDER BY l.at, l.n", params):
        print(json.dumps(dict(row), ensure_ascii=False, separators=(",", ":")))
else:
    if params["session"] is not None or params["query"]:
        sql = (
            messages
            + """
         WHERE :session IS NOT NULL OR instr(lower(m.body),lower(:query))>0
         ORDER BY CASE WHEN :session IS NULL THEN l.at END DESC, l.at, l.n
        """
        )
    else:
        sql = """
        SELECT m."to" AS session,
               coalesce(nullif(t.name,''),nullif(m."to",''),'No destination') AS title,
               max(m.at) AS at, count(*) AS messages
          FROM messages m LEFT JOIN threads t ON t.thread=m."to"
         GROUP BY m."to" ORDER BY at DESC,session
        """
    items = [
        dict(row) for row in db.execute(sql + " LIMIT :size OFFSET :offset", params)
    ]
    more = len(items) > limit
    print(
        json.dumps(
            dict(
                items=items[:limit],
                nextOffset=params["offset"] + limit if more else None,
            )
        )
    )
db.close()
