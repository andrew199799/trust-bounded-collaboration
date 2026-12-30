"""Private-ACL secret storage so raw API keys never enter SQLite or logs."""
from __future__ import annotations

import os
import re
import secrets
import subprocess
import tempfile
from pathlib import Path
from typing import Any

_REF_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
_SENSITIVE_EXTRA_KEY_RE = re.compile(
    r"(?i)(?:^|[_-])(?:api[_-]?key|secret|token|password|passwd|credential|authorization|private[_-]?key|cookie)(?:$|[_-])"
)
_SECRET_TOKEN_RE = re.compile(
    r"(?i)(?:sk-[a-zA-Z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|"
    r"github_pat_[A-Za-z0-9_]{20,}|xai-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9_-]{12,}|"
    r"Bearer\s+[a-zA-Z0-9._-]{12,}|(?<=[?&]token=)[a-zA-Z0-9._-]{8,})"
)


def _restrict_path_acl(path: Path, *, is_dir: bool) -> None:
    if os.name == "nt":
        username = os.environ.get("USERNAME", "").strip()
        if not username:
            return
        perm = "(OI)(CI)F" if is_dir else "F"
        subprocess.run(
            ["icacls", str(path), "/inheritance:r", "/grant:r", f"{username}:{perm}"],
            check=False,
            capture_output=True,
        )
    else:
        os.chmod(path, 0o700 if is_dir else 0o600)


def atomic_private_write(target: Path, text: str) -> Path:
    """Write text atomically to a private-ACL file (POSIX 0o600 / Windows user-only ACL)."""
    target = Path(target).resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".tbc_priv_", suffix=".tmp", dir=str(target.parent))
    tmp_path = Path(tmp_name)
    try:
        if os.name != "nt":
            os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        if os.name == "nt":
            _restrict_path_acl(tmp_path, is_dir=False)
        os.replace(tmp_path, target)
        _restrict_path_acl(target, is_dir=False)
        return target
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


def redact_secret_text(text: str) -> str:
    """Scrub common bearer/API key shapes from diagnostic messages."""
    return _SECRET_TOKEN_RE.sub("[REDACTED]", text)


class SecretStore:
    """Directory-backed secret store isolating raw credentials outside SQLite."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root = Path(root_dir).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        _restrict_path_acl(self.root, is_dir=True)

    def _path_for(self, ref: str) -> Path:
        if not _REF_PATTERN.fullmatch(ref):
            raise ValueError("Invalid secret reference identifier.")
        return self.root / f"{ref}.secret"

    def put(self, value: str) -> str:
        secret_value = value.strip()
        if not secret_value:
            raise ValueError("Secret value must not be empty.")
        ref = "sec_" + secrets.token_hex(16)
        atomic_private_write(self._path_for(ref), secret_value)
        return ref

    def get(self, ref: str) -> str | None:
        if not ref:
            return None
        path = self._path_for(ref)
        if not path.is_file():
            return None
        return path.read_text(encoding="utf-8").strip()

    def delete(self, ref: str) -> bool:
        path = self._path_for(ref)
        if path.is_file():
            path.unlink()
            return True
        return False


class EphemeralSecretStore(SecretStore):
    """In-memory secret store for `:memory:` SQLite databases and unit tests."""

    def __init__(self) -> None:
        self._items: dict[str, str] = {}

    def put(self, value: str) -> str:
        secret_value = value.strip()
        if not secret_value:
            raise ValueError("Secret value must not be empty.")
        ref = "sec_" + secrets.token_hex(16)
        self._items[ref] = secret_value
        return ref

    def get(self, ref: str) -> str | None:
        return self._items.get(ref)

    def delete(self, ref: str) -> bool:
        return self._items.pop(ref, None) is not None


def validate_no_secrets_in_extra(extra: Any, *, path: str = "extra") -> None:
    """Reject secret-like keys or credential token shapes inside RoleConfig.extra."""
    if isinstance(extra, dict):
        for key, value in extra.items():
            key_str = str(key)
            child_path = f"{path}.{key_str}"
            if _SENSITIVE_EXTRA_KEY_RE.search(key_str):
                raise ValueError(
                    f"Secret-like key '{child_path}' is forbidden in RoleConfig.extra; "
                    "use RoleConfig.api_key or api_key_env instead."
                )
            validate_no_secrets_in_extra(value, path=child_path)
    elif isinstance(extra, (list, tuple)):
        for idx, item in enumerate(extra):
            validate_no_secrets_in_extra(item, path=f"{path}[{idx}]")
    elif isinstance(extra, str) and _SECRET_TOKEN_RE.search(extra):
        raise ValueError(
            f"Secret token shape detected in '{path}'; RoleConfig.extra must not carry credentials."
        )


def _redact_extra_value(value: Any) -> Any:
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for k, v in value.items():
            if _SENSITIVE_EXTRA_KEY_RE.search(str(k)):
                out[k] = "[REDACTED]"
            else:
                out[k] = _redact_extra_value(v)
        return out
    if isinstance(value, list):
        return [_redact_extra_value(item) for item in value]
    if isinstance(value, str):
        return redact_secret_text(value)
    return value


def sanitize_role_config_for_storage(
    config: dict[str, Any],
    secret_store: SecretStore,
) -> dict[str, Any]:
    """Move any inline `api_key` into SecretStore and reject credentials in `extra`."""
    cleaned = dict(config)
    validate_no_secrets_in_extra(cleaned.get("extra"), path="role_config.extra")
    raw_key = cleaned.get("api_key")
    if isinstance(raw_key, str) and raw_key.strip():
        cleaned["secret_ref"] = secret_store.put(raw_key)
    cleaned["api_key"] = None
    return cleaned


def redact_role_config(config: dict[str, Any]) -> dict[str, Any]:
    """Return a copy safe for API responses and logs (never exposing raw secrets)."""
    cleaned = dict(config)
    cleaned["api_key"] = None
    if "extra" in cleaned and cleaned["extra"]:
        cleaned["extra"] = _redact_extra_value(cleaned["extra"])
    cleaned["has_secret"] = bool(cleaned.get("secret_ref") or cleaned.get("api_key_env"))
    return cleaned
