# Changelog

## 1.1.0

Additive, backward-compatible tiered release built on top of the frozen L1 `1.0`
evaluation contract (`tbc` base install remains zero third-party runtime dependencies).
Tagging, GitHub Release and package publication remain separate Human-controlled steps.

- **L0 Method (`method/`, `stable`):** Zero-code project-root templates
  (`GOVERNANCE_PROFILE.md`, `AGENTS.md`, `PROJECT_MEMORY.md`), operating loop,
  reusable claim/review snippets, and six paper adoption walkthroughs.
- **L2 Embeddable Kernel (`tbc_kernel`, `[kernel]` extra, `experimental`):**
  Clean-room, web-framework-free Python SDK (`TBCKernel`, `DomainPack`, `GeneralPack`)
  implementing build -> independent review -> rework -> Human acceptance -> fail-closed
  idempotent publish, bridging every Human publish decision through L1 `tbc.evaluate()`
  to emit deterministic `tbc.receipt.v1` receipts.
  - Cross-platform single-writer `StateLock`, SQLite WAL storage, startup crash
    recovery, private-ACL `SecretStore` (zero plaintext in SQLite; credentials rejected
    in `RoleConfig.extra`), and tamper-evident SHA-256 decision hash chain (detects
    tampering and middle-row deletion/reordering; tail-truncation detection requires an
    external anchor).
  - Cognitive-independence enforcement, SHA-256 untrusted-data review envelope,
    fixed-vocabulary deterministic engine facts, context-budget no-truncation guard,
    and duplicate-SHA256 stagnation circuit-breaker.
  - Versioned `acceptance_amendments` + optimistic-concurrency locks (`409` on stale
    bindings), immutable content-addressed `AttachmentStore` with frozen bundle SHA-256,
    post-review attachment supersession, honest `review_scope` / `unverified_items`,
    durable `publish_intents` with `UNCERTAIN` pause & `reconcile_publish_receipt()`,
    and reason-categorized `calibration_summary()`.
  - Offline zero-key four-pillars demonstration (`examples/kernel_four_pillars_demo.py`).
  - Interactive New Year's Eve showcase (`examples/midnight_showrunner/`) demonstrating
    L1/L2/L3 TBC receipts, dual-AI review gates, zero-privilege SHA-256-pinned Worker
    plugin compilation, WebGL2 linear-HDR rendering, procedural Web Audio orchestra, and
    zero-server static deployment (`examples/midnight_showrunner/web/`).
- **L3 Optional Local Workbench (`tbc_workbench`, `[workbench]` extra, `experimental`):**
  Local loopback FastAPI + SSE + self-contained strict-CSP UI (zero vendored third-party
  JS) with per-launch Bearer token auth, IPv4/IPv6 loopback Host guard, HTTP role
  SSRF/CLI allowlist, and sandboxed authenticated attachment previews.
- **ADR-0001 (`docs/adr-0001-v1-1-tiered-architecture.md`):** Documents the one-way
  tiered boundary (`tbc_workbench -> tbc_kernel -> tbc`) and honest maturity labels.

## 1.0.0

Repository contract changes for `1.0.0` are listed below. Tagging, GitHub Release
and package publication are separate Human-controlled steps.

- Four-function Python API: request validation, exact action digest, pure scoped
  evaluation and deterministic unsigned receipt serialization.
- Independent Grant and Policy action binding; required evidence belongs to the
  bound Policy. A blocked action does not change an independent evaluation.
- Restricted UTF-8 JSON profile and domain-separated SHA-256 digests, with fixed
  golden tests and fail-closed malformed-input handling.
- Credential-free offline repository demo, approval-bound action, evidence-bound
  transition/release and scoped-blocker examples, plus a compact integration snippet.
- Current/legacy example routing and 127 contract/demo/legacy tests; shipped current
  examples run against a clean offline wheel installation.
- MIT distribution with a Human copyright notice, zero third-party runtime
  dependencies and exclusion of the historical `tbao` implementation.
- Wheel/sdist metadata assertions for Python `>=3.11,<3.15`; Python 3.11–3.14
  conformance, build and clean-install checks.
- Separate English/Chinese READMEs, a Human/Host correction loop and a compact
  capability map that keeps project policy and future extensions outside Core.
- Public security-reporting and community-conduct guidance.

Authentication, policy ownership, evidence verification, live repository
observation/enforcement, execution and persistence remain host responsibilities.
Merge, tagging, GitHub Release and package publication require separate Human decisions.
