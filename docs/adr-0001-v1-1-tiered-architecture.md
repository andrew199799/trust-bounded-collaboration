# ADR-0001: TBC 1.1.0 Four-Tier Architecture and Clean-Room Extension Boundaries

- **Status:** Accepted (Human-authorized architectural boundary update for `1.1.0`)
- **Base Contract:** `tbc` `1.0.0` (frozen four-function zero-dependency evaluation core)

## Context

TBC `1.0.0` established a minimal, zero-dependency, non-executing evaluation primitive (`load_request`, `action_digest`, `evaluate`, `dumps_receipt`, `InputError`). Real Human-AI engineering collaboration also repeatedly encounters four operational gaps above single-action evaluation:

1. Teams need a **zero-code methodology** to structure goals, protected surfaces, independent evidence, and Human consequence boundaries before writing any integration code.
2. Application hosts need an **embeddable build -> independent review -> rework -> Human acceptance -> idempotent publish loop** without running a separate microservice or surrendering host auth, database, or policy ownership.
3. Reviewers need **explicit visibility** into revision changes, actual media inspection scope (`media_inspected` vs `metadata_only`), unverified items, and uncertain external write receipts prior to approval.
4. None of these additions may bloat or break the frozen zero-dependency `tbc` evaluation primitive.

## Decision

TBC `1.1.0` introduces a **strictly layered four-tier architecture** within the same distribution, preserving full backward compatibility with `1.0.0`:

| Tier | Package / Path | Extras | Maturity | Runtime Dependencies |
| --- | --- | --- | --- | --- |
| **L0: Method** | `method/` | None | `stable` | Zero code / zero runtime |
| **L1: Core** | `tbc` | Base install | `stable` (`1.0` frozen contract) | Python standard library only (zero third-party deps) |
| **L2: Kernel** | `tbc_kernel` | `[kernel]` | `experimental` | `pydantic>=2.9,<3` (optional `httpx>=0.28,<1` for live HTTP LLM runners) |
| **L3: Workbench** | `tbc_workbench` | `[workbench]` | `experimental` | `[kernel]` + `fastapi>=0.115,<1` + `uvicorn>=0.32,<1` |

### Hard Architectural Invariants

1. **One-way dependency graph:** `tbc_workbench -> tbc_kernel -> tbc`. `tbc` MUST NEVER import `tbc_kernel`, `tbc_workbench`, or any third-party package. `tbc_kernel` MUST NEVER import `tbc_workbench` or web frameworks.
2. **Core contract preservation:** All `tbc` `1.0.0` schemas (`tbc.request.v1`, `tbc.context.v1`, `tbc.receipt.v1`), reason codes, golden digests, CLI (`tbc demo repository --json`), and zero-dependency guarantees remain unchanged.
3. **L2 -> L1 bridge:** Before `tbc_kernel` invokes a host `DomainPack.publish()` hook on Human acceptance, it evaluates the bound publish action through `tbc.evaluate()` and records the resulting deterministic `tbc.receipt.v1` JSON (`dumps_receipt`) alongside the decision ledger.
4. **Cognitive independence & Human authority:** Builder and Reviewer identities must be distinct (`builder_role_id != reviewer_role_id`, optionally enforcing distinct model endpoints). Reviewer inputs isolate candidate artifacts inside a SHA-256 nonce untrusted-data envelope with deterministic engine facts. AI approval transitions only to `AWAITING_ACCEPTANCE`, never directly to `PUBLISHED`.
5. **Fail-closed concurrency, evidence & publish semantics:**
   - Acceptance amendments are versioned (`acceptance_version`) and delivered independently to both Builder and Reviewer; updating acceptance invalidates prior `AWAITING_ACCEPTANCE`.
   - Human publish decisions (`ACCEPT_AND_PUBLISH`) require explicit exact-artifact optimistic-concurrency binding (`target_artifact_id`, `target_artifact_sha256`, `expected_acceptance_version`, and optional `expected_latest_artifact_id` / `expected_status`), failing closed with `DecisionConflictError` (HTTP 409) and zero host writes on omission or mismatch.
   - Attachments are content-addressed and immutable; attaching media after review mints a new artifact revision with a new frozen bundle SHA-256, invalidating earlier approvals.
   - External publishing persists a durable `publish_intents` row with a stable `publish_key` before invoking host hooks; any non-definitive exception or crash marks the intent `UNCERTAIN` and pauses in `NEEDS_HUMAN` for receipt reconciliation (`reconcile_publish_receipt`), preventing silent duplicate writes.
   - The local SHA-256 decision hash chain detects field tampering, middle-row deletion, and reordering; detecting tail truncation (removing the latest rows) requires an external checkpoint or anchor outside the local SQLite database.
6. **Zero vendored third-party frontend code:** `tbc_workbench` serves a self-contained, strict-CSP static UI built with standard HTML/CSS/ES modules, requiring no Node.js runtime or third-party JS vendoring.
7. **Honest maturity claims:** L2 and L3 remain explicitly labeled `experimental` until cross-project empirical evidence validates live-LLM quality and cost trade-offs.

## Consequences

- Base `pip install trust-bounded-collaboration` remains lightweight, offline, and zero-dependency.
- Adopters choose the smallest useful tier without platform lock-in.
- Existing 127 conformance and legacy regression tests remain green alongside new kernel, workbench, and clean-install distribution tests.
