import asyncio
import json

from fastapi.testclient import TestClient

from app.core.cache import movie_cache
from app.main import app
from app.models import MovieInfo
from app.scraper import service


def test_batch_stream_yields_events_and_preserves_counts(monkeypatch):
    movie_cache.clear()

    async def fake_scrape(code, **_kwargs):
        await asyncio.sleep(0.03 if code.endswith("01") else 0.005)
        if code == "BAD-002":
            raise service.ScrapeError("未找到")
        return MovieInfo(code=code, title=f"Title {code}")

    monkeypatch.setattr(service, "scrape_movie", fake_scrape)
    monkeypatch.setattr(service, "get_client", lambda _settings=None: object())

    client = TestClient(app)
    res = client.post(
        "/api/movies/batch/stream",
        json={"codes": ["ABC-001", "BAD-002", "ABC-003"]},
    )
    assert res.status_code == 200
    events = [
        json.loads(line.removeprefix("data:").strip())
        for line in res.text.splitlines()
        if line.startswith("data:")
    ]
    assert events[0] == {"type": "start", "total": 3}
    items = [e for e in events if e["type"] == "item"]
    errs = [e for e in events if e["type"] == "error_item"]
    assert {e["movie"]["code"] for e in items} == {"ABC-001", "ABC-003"}
    assert len(errs) == 1 and errs[0]["code"] == "BAD-002"
    assert events[-1] == {"type": "done", "total": 3, "succeeded": 2, "failed": 1}
