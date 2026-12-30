from pathlib import Path

import pytest

from app import db
from app.library import (
    add_library_path,
    code_from_link,
    duplicate_groups,
    lookup_library,
    scan_library,
)


@pytest.fixture
def library_db(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "library.db")
    db.init_db()
    with db.get_connection() as conn:
        conn.execute(
            "INSERT INTO users (id, username, email, password_hash) VALUES (1, 'u', 'u@e.com', 'x')"
        )
        conn.commit()
    monkeypatch.setattr("app.library.resolve_directory", lambda path: Path(path))
    return tmp_path


def _video(folder: Path, name: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(b"video")


def test_manual_scan_appends_and_lists_same_code(library_db):
    first = library_db / "first"
    second = library_db / "second"
    _video(first, "MEYD-921-C.mp4")
    _video(second, "MEYD-921.mkv")
    _video(first, "readme.txt")
    add_library_path(1, str(first))
    add_library_path(1, str(second))

    first_result = scan_library(1, str(first), reconcile=False)
    assert first_result["added"] == 1
    assert first_result["duplicates"] == []

    second_result = scan_library(1, str(second), reconcile=False)
    assert second_result["added"] == 1
    assert [group["code"] for group in second_result["duplicates"]] == ["MEYD-921"]
    assert len(second_result["duplicates"][0]["files"]) == 2

    # 再扫一次只更新，不重复追加
    again = scan_library(1, str(first), reconcile=False)
    assert again["added"] == 0
    assert len(db.list_local_videos(1)) == 2


def test_cd1_and_cd2_are_not_treated_as_duplicates(library_db):
    folder = library_db / "parts"
    _video(folder, "ABP-583-C-cd1.mp4")
    _video(folder, "ABP-583-C-cd2.mp4")
    _video(folder, "STARS-761 2023-cd1.mp4")
    _video(folder, "STARS-761 2023-cd2.mp4")
    add_library_path(1, str(folder))
    res = scan_library(1, str(folder), reconcile=False)
    assert res["duplicates"] == []
    assert duplicate_groups(1) == []
    assert db.local_library_stats(1)["duplicate_groups"] == 0

    # 同一分盘出现两份文件时仍应判为重复
    _video(folder, "ABP-583-cd1.mkv")
    res2 = scan_library(1, str(folder), reconcile=False)
    assert len(res2["duplicates"]) == 1
    assert res2["duplicates"][0]["code"] == "ABP-583"
    assert res2["duplicates"][0]["part"] == "CD1"
    assert db.local_library_stats(1)["duplicate_groups"] == 1


def test_daily_scan_removes_records_for_missing_files(library_db):
    folder = library_db / "videos"
    kept = folder / "SSIS-001.mp4"
    gone = folder / "ABP-123.mp4"
    _video(folder, kept.name)
    _video(folder, gone.name)
    add_library_path(1, str(folder))
    scan_library(1, str(folder), reconcile=False)
    gone.unlink()

    result = scan_library(1, str(folder), reconcile=True)
    assert result["removed"] == 1
    assert [row["name"] for row in db.list_local_videos(1)] == ["SSIS-001.mp4"]
    assert duplicate_groups(1) == []


def test_lookup_finds_existing_code_from_number_or_link(library_db):
    folder = library_db / "videos"
    _video(folder, "IPX-177.mp4")
    add_library_path(1, str(folder))
    scan_library(1, str(folder), reconcile=False)

    by_code = lookup_library(1, ["IPX-177"], [])
    assert by_code[0]["code"] == "IPX-177"
    assert by_code[0]["files"][0]["name"] == "IPX-177.mp4"
    assert by_code[0]["files"][0]["size"] == 5

    link = "magnet:?xt=urn:btih:abc&dn=IPX-177-C.mkv"
    assert code_from_link(link) == "IPX-177"
    by_link = lookup_library(1, [], [link])
    assert by_link[0]["links"] == [link]
    assert lookup_library(1, ["SSIS-001"], []) == []

    # 磁力链接本身不含番号时，通过 items 传入番号也能匹配并带回原链接，方便跳过已存在资源
    plain_link = "magnet:?xt=urn:btih:1234567890abcdef"
    by_items = lookup_library(
        1,
        [],
        [],
        items=[
            {"code": "ipx-177", "link": plain_link},
            {"code": "SSIS-001", "link": "magnet:?xt=urn:btih:fedcba0987654321"},
        ],
    )
    assert len(by_items) == 1
    assert by_items[0]["code"] == "IPX-177"
    assert by_items[0]["links"] == [plain_link]
    assert by_items[0]["codes"] == ["ipx-177"]
