from __future__ import annotations

from app.db.connection import get_connection


def upsert_local_video(
    user_id: int,
    *,
    code: str,
    name: str,
    path: str,
    root: str,
    size: int,
) -> bool:
    added = upsert_local_videos_batch(user_id, root, [(code, name, path, size)])
    return added > 0


def upsert_local_videos_batch(
    user_id: int,
    root: str,
    rows: list[tuple[str, str, str, int]],
) -> int:
    """Batch upsert videos inside one SQLite WAL transaction; returns count of newly added paths."""
    if not rows:
        return 0
    deduped: dict[str, tuple[str, str, str, int]] = {}
    for code, name, path, size in rows:
        if path:
            deduped[path] = (code, name, path, int(size or 0))
    items = list(deduped.values())
    if not items:
        return 0

    paths = [path for _, _, path, _ in items]
    with get_connection() as conn:
        existing: set[str] = set()
        for start in range(0, len(paths), 400):
            chunk = paths[start : start + 400]
            marks = ",".join("?" for _ in chunk)
            found = conn.execute(
                f"SELECT path FROM local_videos WHERE user_id = ? AND path IN ({marks})",
                (user_id, *chunk),
            ).fetchall()
            existing.update(row["path"] for row in found)

        conn.executemany(
            """
            INSERT INTO local_videos (user_id, code, name, path, root, size, seen_at)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(user_id, path) DO UPDATE SET
                code = excluded.code,
                name = excluded.name,
                root = excluded.root,
                size = excluded.size,
                seen_at = datetime('now')
            """,
            [(user_id, code, name, path, root, size) for code, name, path, size in items],
        )
        conn.commit()
    return sum(1 for _, _, path, _ in items if path not in existing)


def list_local_videos(user_id: int, root: str | None = None) -> list[dict]:
    with get_connection() as conn:
        if root is None:
            rows = conn.execute(
                """
                SELECT code, name, path, root, size, seen_at
                FROM local_videos
                WHERE user_id = ?
                ORDER BY code, path
                """,
                (user_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT code, name, path, root, size, seen_at
                FROM local_videos
                WHERE user_id = ? AND root = ?
                ORDER BY code, path
                """,
                (user_id, root),
            ).fetchall()
        return [dict(row) for row in rows]


def local_library_stats(user_id: int) -> dict[str, int]:
    from app.duplicates import extract_part_tag

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT
                COUNT(*) AS total_videos,
                COUNT(DISTINCT code) AS unique_codes,
                COALESCE(SUM(size), 0) AS total_bytes
            FROM local_videos
            WHERE user_id = ?
            """,
            (user_id,),
        ).fetchone()
        dup_candidates = conn.execute(
            """
            SELECT code, name
            FROM local_videos
            WHERE user_id = ? AND code IN (
                SELECT code FROM local_videos
                WHERE user_id = ?
                GROUP BY code
                HAVING COUNT(*) >= 2
            )
            """,
            (user_id, user_id),
        ).fetchall()
        counts: dict[tuple[str, str], int] = {}
        for item in dup_candidates:
            key = (item["code"], extract_part_tag(item["name"] or ""))
            counts[key] = counts.get(key, 0) + 1
        dup_groups = sum(1 for c in counts.values() if c >= 2)
        return {
            "total_videos": int((row["total_videos"] if row else 0) or 0),
            "unique_codes": int((row["unique_codes"] if row else 0) or 0),
            "total_bytes": int((row["total_bytes"] if row else 0) or 0),
            "duplicate_groups": dup_groups,
        }


def list_local_videos_by_codes(user_id: int, codes: list[str]) -> list[dict]:
    wanted = [code for code in dict.fromkeys(codes) if code]
    if not wanted:
        return []
    found: list[dict] = []
    with get_connection() as conn:
        for start in range(0, len(wanted), 400):
            chunk = wanted[start : start + 400]
            marks = ",".join("?" for _ in chunk)
            rows = conn.execute(
                f"""
                SELECT code, name, path, root, size, seen_at
                FROM local_videos
                WHERE user_id = ? AND code IN ({marks})
                ORDER BY code, path
                """,
                (user_id, *chunk),
            ).fetchall()
            found.extend(dict(row) for row in rows)
    return found


def delete_local_videos_by_path(path: str) -> int:
    with get_connection() as conn:
        cursor = conn.execute("DELETE FROM local_videos WHERE path = ?", (path,))
        conn.commit()
        return cursor.rowcount


def delete_local_videos_for_root(user_id: int, root: str) -> int:
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM local_videos WHERE user_id = ? AND root = ?",
            (user_id, root),
        )
        conn.commit()
        return cursor.rowcount


def delete_local_videos_missing(user_id: int, root: str, keep_paths: set[str]) -> int:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT path FROM local_videos WHERE user_id = ? AND root = ?",
            (user_id, root),
        ).fetchall()
        gone = [row["path"] for row in rows if row["path"] not in keep_paths]
        for start in range(0, len(gone), 400):
            chunk = gone[start : start + 400]
            marks = ",".join("?" for _ in chunk)
            conn.execute(
                f"DELETE FROM local_videos WHERE user_id = ? AND path IN ({marks})",
                (user_id, *chunk),
            )
        conn.commit()
        return len(gone)
