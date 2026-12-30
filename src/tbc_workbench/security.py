"""Security policy and authentication defaults for the optional local TBC Workbench."""
from __future__ import annotations

from dataclasses import dataclass
import hmac
import ipaddress
import os
import secrets
from urllib.parse import urlparse

from tbc_kernel import RoleConfig

DEFAULT_ALLOWED_HTTP_HOSTS = (
    "127.0.0.1",
    "localhost",
    "::1",
    "[::1]",
)

DEFAULT_ALLOWED_API_KEY_ENVS = frozenset(
    {
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "DEEPSEEK_API_KEY",
        "DASHSCOPE_API_KEY",
        "MISTRAL_API_KEY",
        "OPENROUTER_API_KEY",
    }
)

DEFAULT_ALLOWED_LLM_HOSTS = frozenset(
    {
        "api.openai.com",
        "api.anthropic.com",
        "generativelanguage.googleapis.com",
        "api.deepseek.com",
        "dashscope.aliyuncs.com",
        "api.mistral.ai",
        "openrouter.ai",
    }
)

HTTP_ALLOWED_RUNNERS = frozenset({"mock", "openai_compatible"})


def _parse_csv_env(name: str) -> list[str]:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return []
    return [part.strip() for part in raw.split(",") if part.strip()]


@dataclass(frozen=True)
class WorkbenchSecurity:
    auth_token: str
    token_generated: bool
    allowed_http_hosts: tuple[str, ...]
    allowed_api_key_envs: frozenset[str]
    allowed_llm_hosts: frozenset[str]

    @classmethod
    def resolve(
        cls,
        *,
        auth_token: str | None = None,
        allowed_http_hosts: list[str] | None = None,
    ) -> WorkbenchSecurity:
        env_token = os.environ.get("TBC_WORKBENCH_TOKEN", "").strip()
        if auth_token is not None and auth_token.strip():
            token, generated = auth_token.strip(), False
        elif env_token:
            token, generated = env_token, False
        else:
            token, generated = secrets.token_urlsafe(32), True

        env_hosts = _parse_csv_env("TBC_WORKBENCH_ALLOWED_HOSTS")
        hosts = tuple(allowed_http_hosts or env_hosts or DEFAULT_ALLOWED_HTTP_HOSTS)

        extra_envs = set(_parse_csv_env("TBC_WORKBENCH_ALLOWED_API_KEY_ENVS"))
        extra_llm_hosts = {h.lower() for h in _parse_csv_env("TBC_WORKBENCH_ALLOWED_LLM_HOSTS")}

        return cls(
            auth_token=token,
            token_generated=generated,
            allowed_http_hosts=hosts,
            allowed_api_key_envs=DEFAULT_ALLOWED_API_KEY_ENVS | extra_envs,
            allowed_llm_hosts=DEFAULT_ALLOWED_LLM_HOSTS | extra_llm_hosts,
        )

    def token_matches(self, supplied: str | None) -> bool:
        if not supplied:
            return False
        return hmac.compare_digest(
            supplied.strip().encode("utf-8"),
            self.auth_token.encode("utf-8"),
        )

    def check_role(self, cfg: RoleConfig) -> None:
        """Fail-closed validation for RoleConfig objects supplied over HTTP."""
        runner = cfg.runner.strip().lower()
        if runner not in HTTP_ALLOWED_RUNNERS:
            raise ValueError(
                f"Runner {cfg.runner!r} is not permitted via Workbench HTTP API; "
                f"allowed: {sorted(HTTP_ALLOWED_RUNNERS)}."
            )
        if cfg.extra:
            raise ValueError("Non-empty RoleConfig.extra is forbidden over the Workbench HTTP API.")
        if cfg.secret_ref.strip():
            raise ValueError("Supplying secret_ref over the Workbench HTTP API is forbidden.")
        env_name = cfg.api_key_env.strip()
        if env_name and env_name not in self.allowed_api_key_envs:
            raise ValueError(
                f"Environment variable {cfg.api_key_env!r} is not in the Workbench allowlist."
            )
        base_url = cfg.base_url.strip()
        if base_url:
            if any(ord(ch) < 32 or ch == "\x7f" for ch in base_url):
                raise ValueError("base_url must not contain control characters.")
            parsed = urlparse(base_url)
            if parsed.username is not None or parsed.password is not None or "@" in (parsed.netloc or ""):
                raise ValueError("Embedded credentials or userinfo in base_url are forbidden.")
            if parsed.query or parsed.fragment:
                raise ValueError("Query strings and fragments in base_url are forbidden.")
            try:
                _ = parsed.port
            except ValueError as exc:
                raise ValueError("Invalid port in base_url.") from exc
            host = (parsed.hostname or "").lower()
            if not host:
                raise ValueError("base_url must include a valid hostname.")
            is_loopback = host in ("localhost", "127.0.0.1", "::1")
            if not is_loopback:
                try:
                    ip = ipaddress.ip_address(host)
                    if (
                        ip.is_private
                        or ip.is_link_local
                        or ip.is_loopback
                        or ip.is_reserved
                        or ip.is_unspecified
                        or ip.is_multicast
                    ):
                        raise ValueError("Non-loopback private, link-local, unspecified, or multicast IP base_url is forbidden.")
                except ValueError as exc:
                    if "forbidden" in str(exc):
                        raise
                if parsed.scheme != "https":
                    raise ValueError("Non-loopback base_url must use https://.")
                if host not in self.allowed_llm_hosts:
                    raise ValueError(
                        f"Host {host!r} is not in the Workbench LLM host allowlist."
                    )
            else:
                if parsed.scheme not in ("http", "https"):
                    raise ValueError("Loopback base_url must use http:// or https://.")
                if env_name in DEFAULT_ALLOWED_API_KEY_ENVS and parsed.scheme == "http":
                    raise ValueError(
                        "Forwarding cloud API key environment variables over plaintext loopback http:// is forbidden."
                    )
