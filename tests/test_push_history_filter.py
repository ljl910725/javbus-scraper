from app import db


def test_push_history_query_filters_and_stats(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "hist.db")
    db.init_db()
    with db.get_connection() as conn:
        conn.execute(
            "INSERT INTO users (id, username, email, password_hash) VALUES (1, 'u', 'u@e.com', 'x')"
        )
        conn.commit()

    db.add_push_history(1, code="SSNI-730", magnet_title="SSNI-730 4K", backend="cd2", success=True, message="ok")
    db.add_push_history(1, code="IPX-177", magnet_title="IPX-177", backend="p115", success=False, message="timeout")
    db.add_push_history(1, code="ABP-123", magnet_title="ABP-123", backend="cd2", success=True, message="ok")

    all_items, total = db.query_push_history(1)
    assert total == 3
    assert len(all_items) == 3

    failed_items, failed_total = db.query_push_history(1, status="failed")
    assert failed_total == 1
    assert failed_items[0]["code"] == "IPX-177"

    cd2_items, cd2_total = db.query_push_history(1, backend="cd2", q="SSNI")
    assert cd2_total == 1
    assert cd2_items[0]["code"] == "SSNI-730"

    stats = db.push_history_stats(1)
    assert stats == {"total": 3, "success": 2, "failed": 1}
