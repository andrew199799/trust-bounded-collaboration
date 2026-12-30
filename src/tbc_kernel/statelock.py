"""Cross-platform single-writer file lock for SQLite kernel state."""
from __future__ import annotations

import os
from pathlib import Path
from typing import IO

from .errors import StateLockError


class StateLock:
    """Non-blocking OS advisory lock preventing concurrent writers on one SQLite DB."""

    def __init__(self, db_path: str | Path) -> None:
        raw = str(db_path)
        self._memory = raw == ":memory:"
        self.lock_path: Path | None = None if self._memory else Path(raw).resolve().with_suffix(Path(raw).suffix + ".lock")
        self._handle: IO[bytes] | None = None

    @property
    def acquired(self) -> bool:
        return self._memory or self._handle is not None

    def acquire(self) -> None:
        if self._memory or self._handle is not None:
            return
        assert self.lock_path is not None
        self.lock_path.parent.mkdir(parents=True, exist_ok=True)
        handle = open(self.lock_path, "a+b")
        try:
            handle.seek(0, os.SEEK_END)
            if handle.tell() == 0:
                handle.write(b"1")
                handle.flush()
            handle.seek(0)
            if os.name == "nt":
                import msvcrt

                try:
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                except OSError as exc:
                    raise StateLockError(f"State database lock is already held: {self.lock_path}") from exc
            else:
                import fcntl

                try:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError as exc:
                    raise StateLockError(f"State database lock is already held: {self.lock_path}") from exc
        except Exception:
            handle.close()
            raise
        self._handle = handle

    def release(self) -> None:
        if self._handle is None:
            return
        handle = self._handle
        self._handle = None
        try:
            if os.name == "nt":
                import msvcrt

                handle.seek(0)
                try:
                    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
                except OSError:
                    pass
            else:
                import fcntl

                try:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass
        finally:
            handle.close()

    def __enter__(self) -> StateLock:
        self.acquire()
        return self

    def __exit__(self, *_exc: object) -> None:
        self.release()
