"""Pydantic data models for the experimental TBC Kernel (L2)."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

TaskStatus = Literal[
    "DRAFT",
    "RUNNING",
    "AWAITING_ACCEPTANCE",
    "NEEDS_HUMAN",
    "PUBLISHING",
    "PUBLISHED",
    "FAILED",
    "CANCELLED",
]

ReviewVerdict = Literal["APPROVE", "REQUEST_CHANGES", "ESCALATE_HUMAN"]
IssueSeverity = Literal["blocker", "major", "minor"]
ReworkReason = Literal["defect", "requirement_change", "preference", "unknown"]
AttachmentRole = Literal["meaning_bearing", "supplemental_unreviewed"]
DecisionType = Literal[
    "ACCEPT_AND_PUBLISH",
    "REJECT_REWORK",
    "EXTEND_ROUNDS",
    "RETRY_FAILED",
    "CANCEL",
]
PublishIntentStatus = Literal[
    "PENDING",
    "UNCERTAIN",
    "COMMITTED",
    "ABORTED",
    "FAILED_DEFINITIVE",
]


def _strip_non_empty(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("must not be empty or whitespace")
    return cleaned


class RoleConfig(BaseModel):
    """Configuration for a Builder or independent Reviewer role."""

    model_config = ConfigDict(extra="forbid")

    role_id: str = Field(min_length=1, max_length=128)
    display_name: str = Field(default="", max_length=128)
    runner: str = Field(default="mock", min_length=1, max_length=64)
    model: str = Field(default="mock-model", min_length=1, max_length=128)
    system_prompt: str = Field(default="")
    base_url: str = Field(default="")
    api_key: str | None = Field(default=None)
    api_key_env: str = Field(default="")
    secret_ref: str = Field(default="")
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    timeout_seconds: float = Field(default=60.0, gt=0.0, le=600.0)
    extra: dict[str, Any] = Field(default_factory=dict)

    @field_validator("role_id", "runner", "model")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)


class ReviewIssue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item: str = Field(min_length=1)
    severity: IssueSeverity
    problem: str = Field(min_length=1)
    suggestion: str = Field(default="")


class ReviewOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    verdict: ReviewVerdict
    score: int = Field(ge=0, le=100)
    summary: str = Field(min_length=1)
    issues: list[ReviewIssue] = Field(default_factory=list)


class MissionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=256)
    goal: str = Field(min_length=1)
    acceptance: str = Field(default="")
    pack_id: str = Field(default="general", min_length=1, max_length=64)
    max_rounds: int = Field(default=3, ge=1, le=20)
    builder_config: RoleConfig | None = None
    reviewer_config: RoleConfig | None = None
    publish_target: str = Field(default="")
    require_media_inspection: bool = False
    auto_start: bool = False

    @field_validator("title", "goal", "pack_id")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=256)
    instructions: str = Field(min_length=1)
    max_rounds: int | None = Field(default=None, ge=1, le=20)
    auto_start: bool = False

    @field_validator("title", "instructions")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)


class AcceptanceUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    actor: str = Field(min_length=1, max_length=128)
    amendment: str = Field(min_length=1)
    note: str = Field(default="")
    expected_status: TaskStatus | None = None
    expected_acceptance_version: int | None = Field(default=None, ge=0)
    expected_latest_artifact_id: str | None = None

    @field_validator("actor", "amendment")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)


class DecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision_type: DecisionType
    actor: str = Field(min_length=1, max_length=128)
    note: str = Field(default="")
    feedback: str = Field(default="")
    acceptance_amendment: str = Field(default="")
    rework_reason: ReworkReason = "unknown"
    override: bool = False
    extra_rounds: int = Field(default=1, ge=1, le=10)
    target_artifact_id: str | None = None
    target_artifact_sha256: str | None = None
    expected_latest_artifact_id: str | None = None
    expected_status: TaskStatus | None = None
    expected_acceptance_version: int | None = Field(default=None, ge=0)

    @field_validator("actor")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)


class PublishReconcileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    actor: str = Field(min_length=1, max_length=128)
    note: str = Field(default="")
    retry_if_unconfirmed: bool = False

    @field_validator("actor")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)


class PublishAbortRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    actor: str = Field(min_length=1, max_length=128)
    note: str = Field(min_length=1)

    @field_validator("actor", "note")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        return _strip_non_empty(value)
