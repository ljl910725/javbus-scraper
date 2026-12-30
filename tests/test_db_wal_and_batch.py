from pathlib import Path

from app import db
from app.library import add_library_path, scan_library


def test_sqlite_wal_mode_and_batch_upsert(tmp_path, monkeypatch):
    db_path = tmp_path / "wal_test.db"
    monkeypatch.setattr(db, "DB_PATH", db_path)
    monkeypatch.setattr("app.library.resolve_directory", lambda path: Path(path))
    db.init_db()

    with db.get_connection() as conn:
        mode = conn.execute("PRAGMA journal_mode").fetchone()[0]
        assert str(mode).lower() == "wal"
        conn.execute(
            "INSERT INTO users (id, username, email, password_hash) VALUES (1, 'u', 'u@e.com', 'x')"
        )
        conn.commit()

    folder = tmp_path / "lib"
    folder.mkdir()
    for i in range(5):
        (folder / f"SSNI-{700 + i}.mp4").write_bytes(b"0" * (100 + i))
    (folder / "SSNI-700-C.mkv").write_bytes(b"0" * 500)

    add_library_path(1, str(folder))
    res = scan_library(1, str(folder), reconcile=False)
    assert res["scanned"] == 6
    assert res["added"] == 6

    stats = db.local_library_stats(1)
    assert stats["total_videos"] == 6
    assert stats["unique_codes"] == 5
    assert stats["duplicate_groups"] == 1
    assert stats["total_bytes"] == sum(100 + i for i in range(5)) + 500

    again = scan_library(1, str(folder), reconcile=False)
    assert again["added"] == 0
