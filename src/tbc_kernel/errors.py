"""Exception hierarchy for the TBC embeddable kernel."""
from __future__ import annotations


class KernelError(Exception):
    """Base error for TBC kernel operations."""


class StateLockError(KernelError):
    """Raised when another active writer holds the SQLite state lock."""


class DecisionConflictError(KernelError):
    """Raised when a Human decision or task transition fails optimistic-concurrency checks."""


class AttachmentError(KernelError):
    """Raised when an attachment violates allowlist, size, or role constraints."""


class AttachmentIntegrityError(AttachmentError):
    """Raised when stored attachment bytes are missing or fail SHA-256 verification."""


class RunnerError(KernelError):
    """Raised when an external or mock model runner fails to return a usable response."""


class PublishUncertainError(KernelError):
    """Raised when host publication outcome is uncertain (timeout, crash, or lost receipt)."""


class PublishDefinitiveError(KernelError):
    """Raised by a host publish hook ONLY when external write definitively did not commit."""


class PublishDefinitiveValueError(PublishDefinitiveError, ValueError):
    """Definitive pre-write validation error satisfying both PublishDefinitiveError and ValueError."""
