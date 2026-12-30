"""Immutable, content-addressed attachment storage and bundle digest calculation."""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from .errors import AttachmentError, AttachmentIntegrityError

DEFAULT_MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024  # 20 MiB

ALLOWED_ATTACHMENT_EXTENSIONS: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".json": "application/json",
    ".csv": "text/csv; charset=utf-8",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
}

ALLOWED_ATTACHMENT_ROLES = frozenset({"meaning_bearing", "supplemental_unreviewed"})
_REF_RE = re.compile(r"^([0-9a-f]{64})(\.[a-z0-9]{1,8})$")


def normalize_attachment_role(role: str | None) -> str:
    value = (role or "meaning_bearing").strip()
    if value not in ALLOWED_ATTACHMENT_ROLES:
        raise AttachmentError(
            f"Unsupported attachment role {value!r}; expected one of {sorted(ALLOWED_ATTACHMENT_ROLES)}."
        )
    return value


def compute_artifact_bundle_sha256(
    content: str,
    attachments: list[dict[str, Any]] | None = None,
) -> str:
    """Compute a deterministic SHA-256 over artifact text plus ordered immutable attachments."""
    content_sha = hashlib.sha256(content.encode("utf-8")).hexdigest()
    normalized_refs = []
    for item in attachments or []:
        normalized_refs.append(
            {
                "ref": str(item.get("ref") or ""),
                "sha256": str(item.get("sha256") or ""),
                "bytes": int(item.get("bytes") or 0),
                "role": normalize_attachment_role(item.get("role")),
            }
        )
    payload = {
        "schema": "tbc.artifact_bundle.v1",
        "content_sha256": content_sha,
        "attachments": normalized_refs,
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class AttachmentStore:
    """Content-addressed attachment store (`<sha256><ext>`) with strict extension allowlist."""

    def __init__(self, root_dir: str | Path, *, max_bytes: int = DEFAULT_MAX_ATTACHMENT_BYTES) -> None:
        self.root = Path(root_dir).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.max_bytes = int(max_bytes)

    def _validate_filename(self, filename: str) -> tuple[str, str, str]:
        if not isinstance(filename, str):
            raise AttachmentError("Attachment filename must be a string.")
        if any(ord(ch) < 32 or ch == "\x7f" for ch in filename):
            raise AttachmentError("Attachment filename must not contain control characters.")
        if "/" in filename or "\\" in filename:
            raise AttachmentError("Attachment filename must not contain path separators.")
        safe_name = filename.strip()
        if not safe_name or safe_name in (".", ".."):
            raise AttachmentError("Attachment filename must not be empty.")
        ext = Path(safe_name).suffix.lower()
        mime = ALLOWED_ATTACHMENT_EXTENSIONS.get(ext)
        if mime is None:
            raise AttachmentError(f"Disallowed attachment extension {ext!r}.")
        return safe_name, ext, mime

    def put_bytes(
        self,
        data: bytes,
        *,
        filename: str,
        description: str = "",
        role: str = "meaning_bearing",
    ) -> dict[str, Any]:
        if not isinstance(data, (bytes, bytearray)):
            raise AttachmentError("Attachment data must be bytes.")
        raw = bytes(data)
        if not raw:
            raise AttachmentError("Attachment data must not be empty.")
        if len(raw) > self.max_bytes:
            raise AttachmentError(f"Attachment exceeds maximum allowed size ({self.max_bytes} bytes).")
        safe_name, ext, mime = self._validate_filename(filename)
        norm_role = normalize_attachment_role(role)
        digest = hashlib.sha256(raw).hexdigest()
        ref = f"{digest}{ext}"
        target = self.root / ref
        if not target.exists():
            fd, tmp_name = tempfile.mkstemp(prefix=".tbc_att_", suffix=".tmp", dir=str(self.root))
            tmp_path = Path(tmp_name)
            try:
                with os.fdopen(fd, "wb") as fh:
                    fh.write(raw)
                    fh.flush()
                    os.fsync(fh.fileno())
                os.replace(tmp_path, target)
            finally:
                if tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
        return {
            "ref": ref,
            "name": safe_name,
            "sha256": digest,
            "mime": mime,
            "bytes": len(raw),
            "role": norm_role,
            "description": description.strip(),
            "content_kind": "evidence_not_instructions",
        }

    def get_bytes(self, ref: str) -> tuple[bytes, str]:
        match = _REF_RE.fullmatch(ref.strip())
        if not match:
            raise AttachmentError(f"Invalid attachment reference: {ref!r}")
        expected_sha, ext = match.groups()
        mime = ALLOWED_ATTACHMENT_EXTENSIONS.get(ext)
        if mime is None:
            raise AttachmentError(f"Disallowed attachment extension in ref: {ref!r}")
        path = self.root / ref
        if not path.is_file():
            raise AttachmentIntegrityError(f"Attachment missing from store: {ref}")
        data = path.read_bytes()
        actual_sha = hashlib.sha256(data).hexdigest()
        if actual_sha != expected_sha:
            raise AttachmentIntegrityError(f"Attachment SHA-256 mismatch for {ref}")
        return data, mime

    def verify_ref(self, ref: str) -> bool:
        self.get_bytes(ref)
        return True


class EphemeralAttachmentStore(AttachmentStore):
    """In-memory attachment store for `:memory:` databases and unit tests."""

    def __init__(self, *, max_bytes: int = DEFAULT_MAX_ATTACHMENT_BYTES) -> None:
        self.max_bytes = int(max_bytes)
        self._blobs: dict[str, bytes] = {}

    def put_bytes(
        self,
        data: bytes,
        *,
        filename: str,
        description: str = "",
        role: str = "meaning_bearing",
    ) -> dict[str, Any]:
        if not isinstance(data, (bytes, bytearray)):
            raise AttachmentError("Attachment data must be bytes.")
        raw = bytes(data)
        if not raw:
            raise AttachmentError("Attachment data must not be empty.")
        if len(raw) > self.max_bytes:
            raise AttachmentError(f"Attachment exceeds maximum allowed size ({self.max_bytes} bytes).")
        safe_name, ext, mime = self._validate_filename(filename)
        norm_role = normalize_attachment_role(role)
        digest = hashlib.sha256(raw).hexdigest()
        ref = f"{digest}{ext}"
        self._blobs.setdefault(ref, raw)
        return {
            "ref": ref,
            "name": safe_name,
            "sha256": digest,
            "mime": mime,
            "bytes": len(raw),
            "role": norm_role,
            "description": description.strip(),
            "content_kind": "evidence_not_instructions",
        }

    def get_bytes(self, ref: str) -> tuple[bytes, str]:
        match = _REF_RE.fullmatch(ref.strip())
        if not match:
            raise AttachmentError(f"Invalid attachment reference: {ref!r}")
        expected_sha, ext = match.groups()
        mime = ALLOWED_ATTACHMENT_EXTENSIONS.get(ext)
        if mime is None:
            raise AttachmentError(f"Disallowed attachment extension in ref: {ref!r}")
        data = self._blobs.get(ref)
        if data is None:
            raise AttachmentIntegrityError(f"Attachment missing from store: {ref}")
        if hashlib.sha256(data).hexdigest() != expected_sha:
            raise AttachmentIntegrityError(f"Attachment SHA-256 mismatch for {ref}")
        return data, mime
