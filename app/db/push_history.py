from __future__ import annotations

import sqlite3

from app.db.connection import get_connection


def _push_history_row(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "code": row["code"],
        "magnet_link": row["magnet_link"],
        "magnet_title": row["magnet_title"],
        "backend": row["backend"],
        "folder_id": row["folder_id"],
        "folder_name": row["folder_name"],
        "folder_path": row["folder_path"],
        "success": bool(row["success"]),
        "message": row["message"],
        "created_at": row["created_at"],
    }


def add_push_history(
    user_id: int,
    *,
    code: str = "",
    magnet_link: str = "",
    magnet_title: str = "",
    backend: str = "",
    folder_id: str = "",
    folder_name: str = "",
    folder_path: str = "",
    success: bool = False,
    message: str = "",
) -> dict:
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO push_history (
                user_id, code, magnet_link, magnet_title, backend,
                folder_id, folder_name, folder_path, success, message
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                code or "",
                magnet_link or "",
                magnet_title or "",
                backend or "",
                folder_id or "",
                folder_name or "",
                folder_path or "",
                1 if success else 0,
                message or "",
            ),
        )
        conn.commit()
        return get_push_history_item(cursor.lastrowid)


def get_push_history_item(history_id: int) -> dict | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM push_history WHERE id = ?",
            (history_id,),
        ).fetchone()
        return _push_history_row(row) if row else None


def list_push_history(
    user_id: int,
    limit: int = 50,
    *,
    offset: int = 0,
    q: str = "",
    status: str = "",
    backend: str = "",
) -> list[dict]:
    items, _ = query_push_history(
        user_id,
        limit=limit,
        offset=offset,
        q=q,
        status=status,
        backend=backend,
    )
    return items


def query_push_history(
    user_id: int,
    *,
    limit: int = 50,
    offset: int = 0,
    q: str = "",
    status: str = "",
    backend: str = "",
) -> tuple[list[dict], int]:
    safe_limit = max(1, min(int(limit or 50), 200))
    safe_offset = max(0, int(offset or 0))
    clauses = ["user_id = ?"]
    params: list = [user_id]

    keyword = (q or "").strip()
    if keyword:
        like = f"%{keyword}%"
        clauses.append("(code LIKE ? OR magnet_title LIKE ? OR magnet_link LIKE ? OR message LIKE ?)")
        params.extend([like, like, like, like])

    if status == "success":
        clauses.append("success = 1")
    elif status == "failed":
        clauses.append("success = 0")

    backend_val = (backend or "").strip().lower()
    if backend_val in {"cd2", "p115"}:
        clauses.append("LOWER(backend) = ?")
        params.append(backend_val)

    where_sql = " AND ".join(clauses)
    with get_connection() as conn:
        total_row = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM push_history WHERE {where_sql}",
            params,
        ).fetchone()
        total = int(total_row["cnt"] if total_row else 0)
        rows = conn.execute(
            f"""
            SELECT * FROM push_history
            WHERE {where_sql}
            ORDER BY datetime(created_at) DESC, id DESC
            LIMIT ? OFFSET ?
            """,
            [*params, safe_limit, safe_offset],
        ).fetchall()
        return [_push_history_row(row) for row in rows], total


def push_history_stats(user_id: int) -> dict[str, int]:
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) AS success_count,
                SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed_count
            FROM push_history
            WHERE user_id = ?
            """,
            (user_id,),
        ).fetchone()
        return {
            "total": int((row["total"] if row else 0) or 0),
            "success": int((row["success_count"] if row else 0) or 0),
            "failed": int((row["failed_count"] if row else 0) or 0),
        }
