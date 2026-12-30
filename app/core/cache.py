from __future__ import annotations

import threading
import time
from collections import OrderedDict
from typing import Generic, TypeVar

T = TypeVar("T")


class TTLCache(Generic[T]):
    """Thread-safe bounded LRU cache with per-entry TTL."""

    def __init__(self, *, maxsize: int = 256, ttl: float = 600.0) -> None:
        self.maxsize = max(1, int(maxsize))
        self.ttl = max(1.0, float(ttl))
        self._store: OrderedDict[str, tuple[float, T]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> T | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, value = entry
            if expires_at <= now:
                self._store.pop(key, None)
                return None
            self._store.move_to_end(key)
            return value

    def set(self, key: str, value: T, *, ttl: float | None = None) -> None:
        duration = self.ttl if ttl is None else max(0.5, float(ttl))
        expires_at = time.monotonic() + duration
        with self._lock:
            self._store[key] = (expires_at, value)
            self._store.move_to_end(key)
            while len(self._store) > self.maxsize:
                self._store.popitem(last=False)

    def delete(self, key: str) -> None:
        with self._lock:
            self._store.pop(key, None)

    def delete_prefix(self, prefix: str) -> None:
        with self._lock:
            keys = [k for k in self._store if k.startswith(prefix)]
            for key in keys:
                self._store.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


movie_cache: TTLCache = TTLCache(maxsize=500, ttl=900.0)
fuzzy_cache: TTLCache = TTLCache(maxsize=200, ttl=300.0)
subtitle_cache: TTLCache = TTLCache(maxsize=300, ttl=600.0)
push_status_cache: TTLCache = TTLCache(maxsize=64, ttl=30.0)
