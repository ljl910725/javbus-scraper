from __future__ import annotations

from app.db.connection import get_connection
from app.db.missing_subs import close_stale_nosub_replace_jobs

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER PRIMARY KEY,
    settings_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS push_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    magnet_link TEXT NOT NULL DEFAULT '',
    magnet_title TEXT NOT NULL DEFAULT '',
    backend TEXT NOT NULL DEFAULT '',
    folder_id TEXT NOT NULL DEFAULT '',
    folder_name TEXT NOT NULL DEFAULT '',
    folder_path TEXT NOT NULL DEFAULT '',
    success INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_history_user_created
    ON push_history(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_push_history_user_success
    ON push_history(user_id, success, id DESC);

CREATE TABLE IF NOT EXISTS ignored_missing_subs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL DEFAULT '',
    part TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    size TEXT NOT NULL DEFAULT '',
    parent_dir TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ignored',
    magnet_link TEXT NOT NULL DEFAULT '',
    magnet_title TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    last_checked_at TEXT,
    replaced_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE (user_id, path)
);

CREATE INDEX IF NOT EXISTS idx_ignored_missing_subs_user_status
    ON ignored_missing_subs(user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS nosub_replace_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    folders_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'running',
    scanned INTEGER NOT NULL DEFAULT 0,
    videos INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    replaced_count INTEGER NOT NULL DEFAULT 0,
    not_found_count INTEGER NOT NULL DEFAULT 0,
    push_failed_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_nosub_replace_jobs_user
    ON nosub_replace_jobs(user_id, id DESC);

CREATE TABLE IF NOT EXISTS nosub_replace_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    magnet_title TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (job_id) REFERENCES nosub_replace_jobs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_nosub_replace_items_job
    ON nosub_replace_items(job_id, id);

CREATE TABLE IF NOT EXISTS known_subtitle_files (
    user_id INTEGER NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, path),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_known_subtitle_files_user
    ON known_subtitle_files(user_id);

CREATE TABLE IF NOT EXISTS local_videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL,
    root TEXT NOT NULL DEFAULT '',
    seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    size INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE (user_id, path)
);

CREATE INDEX IF NOT EXISTS idx_local_videos_user_code
    ON local_videos(user_id, code);

CREATE INDEX IF NOT EXISTS idx_local_videos_user_root
    ON local_videos(user_id, root);
"""


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(_SCHEMA_SQL)
        columns = {row[1] for row in conn.execute("PRAGMA table_info(local_videos)")}
        if "size" not in columns:
            conn.execute("ALTER TABLE local_videos ADD COLUMN size INTEGER NOT NULL DEFAULT 0")
        conn.commit()
    close_stale_nosub_replace_jobs()
