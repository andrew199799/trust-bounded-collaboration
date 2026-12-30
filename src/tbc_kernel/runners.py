"""Model runner abstractions, JSON extraction, token accounting, and registry."""
from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
import re
import time
from typing import Any, Protocol

from .errors import RunnerError
from .models import RoleConfig
from .secrets import SecretStore, redact_secret_text

_FENCED_JSON_RE = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL | re.IGNORECASE)


@dataclass
class RunnerResult:
    text: str
    model: str
    duration_ms: int = 0
    token_usage: dict[str, int] = field(default_factory=dict)
    media_inspected_refs: list[str] = field(default_factory=list)


class AgentRunner(Protocol):
    async def execute(
        self,
        role_config: RoleConfig,
        system_prompt: str,
        user_prompt: str,
        *,
        role: str,
        round_no: int,
        context: dict[str, Any] | None = None,
        attachments: list[dict[str, Any]] | None = None,
        secret_store: SecretStore | None = None,
    ) -> RunnerResult: ...


def extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extract a single JSON object from raw or markdown-fenced model output."""
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("Model output is empty; expected a JSON object.")
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    match = _FENCED_JSON_RE.search(text)
    if match:
        parsed = json.loads(match.group(1))
        if isinstance(parsed, dict):
            return parsed

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(text[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("Could not extract a valid JSON object from model output.")


def normalize_token_usage(raw: dict[str, Any] | None) -> dict[str, int]:
    """Normalize prompt/completion/cache token counters across provider formats."""
    if not isinstance(raw, dict):
        return {
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "cache_read_tokens": 0,
            "cache_write_tokens": 0,
            "total_tokens": 0,
        }
    prompt = int(raw.get("prompt_tokens") or raw.get("input_tokens") or 0)
    completion = int(raw.get("completion_tokens") or raw.get("output_tokens") or 0)
    details = raw.get("prompt_tokens_details") or {}
    cache_read = int(
        raw.get("cache_read_tokens")
        or raw.get("cache_read_input_tokens")
        or (details.get("cached_tokens") if isinstance(details, dict) else 0)
        or 0
    )
    cache_write = int(
        raw.get("cache_write_tokens")
        or raw.get("cache_creation_input_tokens")
        or 0
    )
    total = int(raw.get("total_tokens") or (prompt + completion))
    return {
        "prompt_tokens": max(0, prompt),
        "completion_tokens": max(0, completion),
        "cache_read_tokens": max(0, cache_read),
        "cache_write_tokens": max(0, cache_write),
        "total_tokens": max(0, total),
    }


class MockRunner:
    """Zero-key deterministic runner delegating to the active DomainPack's mock_response."""

    async def execute(
        self,
        role_config: RoleConfig,
        system_prompt: str,
        user_prompt: str,
        *,
        role: str,
        round_no: int,
        context: dict[str, Any] | None = None,
        attachments: list[dict[str, Any]] | None = None,
        secret_store: SecretStore | None = None,
    ) -> RunnerResult:
        del system_prompt, user_prompt, attachments, secret_store
        ctx = context or {}
        pack = ctx.get("pack")
        if pack is not None:
            payload = pack.mock_response(role=role, round_no=round_no, context=ctx)
            if payload is not None:
                return RunnerResult(
                    text=json.dumps(payload, ensure_ascii=False),
                    model=role_config.model,
                    duration_ms=5,
                    token_usage={"prompt_tokens": 60, "completion_tokens": 40, "total_tokens": 100},
                )
        if role == "builder":
            fallback = {
                "title": str(ctx.get("title") or "Draft"),
                "summary": f"Synthetic mock draft round {round_no}",
                "body": f"Draft body for {ctx.get('goal', '')}",
            }
        else:
            fallback = {
                "verdict": "APPROVE",
                "score": 90,
                "summary": f"Synthetic mock approval round {round_no}",
                "issues": [],
            }
        return RunnerResult(
            text=json.dumps(fallback, ensure_ascii=False),
            model=role_config.model,
            duration_ms=5,
            token_usage={"prompt_tokens": 50, "completion_tokens": 30, "total_tokens": 80},
        )


class OpenAICompatibleRunner:
    """Optional HTTP JSON runner for OpenAI-compatible chat-completions endpoints."""

    async def execute(
        self,
        role_config: RoleConfig,
        system_prompt: str,
        user_prompt: str,
        *,
        role: str,
        round_no: int,
        context: dict[str, Any] | None = None,
        attachments: list[dict[str, Any]] | None = None,
        secret_store: SecretStore | None = None,
    ) -> RunnerResult:
        del role, round_no, context, attachments
        try:
            import httpx
        except ImportError as exc:
            raise RunnerError(
                "httpx is required for the 'openai_compatible' runner; install with "
                "pip install 'trust-bounded-collaboration[kernel]'."
            ) from exc

        base_url = role_config.base_url.strip().rstrip("/")
        if not base_url:
            raise RunnerError("openai_compatible runner requires a non-empty base_url.")
        api_key = ""
        if role_config.secret_ref and secret_store is not None:
            api_key = secret_store.get(role_config.secret_ref) or ""
        elif role_config.api_key_env:
            api_key = os.environ.get(role_config.api_key_env, "").strip()
        elif role_config.api_key:
            api_key = role_config.api_key.strip()

        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        body: dict[str, Any] = {
            "model": role_config.model,
            "temperature": role_config.temperature,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        url = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
        started = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=role_config.timeout_seconds, follow_redirects=False) as client:
                resp = await client.post(url, headers=headers, json=body)
                resp.raise_for_status()
                data = resp.json()
        except Exception as exc:
            raise RunnerError(redact_secret_text(f"HTTP runner request failed: {exc}")) from None
        elapsed_ms = int((time.monotonic() - started) * 1000)
        try:
            content = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise RunnerError("Unexpected chat-completions response shape.") from exc
        if not isinstance(content, str):
            raise RunnerError("Expected string content in model response.")
        usage = normalize_token_usage(data.get("usage"))
        return RunnerResult(
            text=content,
            model=str(data.get("model") or role_config.model),
            duration_ms=elapsed_ms,
            token_usage=usage,
        )


_RUNNERS: dict[str, AgentRunner] = {
    "mock": MockRunner(),
    "openai_compatible": OpenAICompatibleRunner(),
}


def register_runner(name: str, runner: AgentRunner) -> None:
    key = name.strip().lower()
    if not key:
        raise ValueError("Runner name must not be empty.")
    _RUNNERS[key] = runner


def get_runner(name: str) -> AgentRunner:
    key = name.strip().lower()
    runner = _RUNNERS.get(key)
    if runner is None:
        raise RunnerError(f"Unknown runner {name!r}; registered: {sorted(_RUNNERS)}")
    return runner
