# TBC Method — Zero-Code Human-AI Collaboration Guide

**AI does not have to be perfect. Collaboration needs boundaries.**

**TBC Method (L0)** is the documentation-only adoption tier of Trust-Bounded Collaboration.
It requires **zero code, zero SDK, zero runtime, and zero CI plugins**. Teams working with
coding or engineering Agents can adopt it by copying or merging three lightweight templates
into their repository root:

```text
GOVERNANCE_PROFILE.md   Project-owned policy, protected surfaces, and authority map
AGENTS.md               Compact always-on Agent execution contract and stop boundaries
PROJECT_MEMORY.md       Compact current-state router (not a chronological log)
```

If you already have an `AGENTS.md` or engineering handbook, merge the boundaries into your
existing owners rather than creating competing files.

---

## Core Operating Loop

AI accelerates exploration and implementation; it does not eliminate engineering causality,
state, migrations, security boundaries, release risk, or real-world consequences.

> **Explore cheaply before committing expensively.**
> **Think wide. Design to consequence. Commit narrow. Verify independently when material. Learn from reality.**

Use this as a lightweight feedback loop—not a mandatory waterfall:

1. **Ground in current reality:** Read authoritative repository state and Human decisions; separate verified facts, AI inferences, and unknowns.
2. **Progressive Engineering Commitment:** Higher wrong-commitment cost + higher coupling + lower reversibility => more pre-commitment design and counterexample checks. Ordinary reversible work stays low-friction.
3. **Reduce state space before automating it:** Remove redundant states, ambiguous transitions, and avoidable complexity before encoding them in code.
4. **Separate claim types:** Keep **Product Intent**, **Design Acceptance**, **Delivery Evidence**, and **Consequence Authorization** distinct. A passing demo or green CI run is not release authorization.
5. **Scoped stop, not global stop:** When one consequential transition lacks authority or bound evidence, hold only that affected transition while independent authorized work continues.
6. **Consequence-triggered epistemic independence:** For material commitments, pick the cheapest source that genuinely reduces Builder-dependent blind spots (an independent invariant/oracle, target environment check, unprimed review frame, or Human judgment).
7. **Learn from reality:** After release or real usage, contradictions between expected and observed outcomes reopen Product or Design decisions rather than being edited into procedural success.

---

## Compact Reusable Snippets (Use Only When Material)

### 1. Material Change / Design Claim Snippet

Embed inside an existing Issue, ADR, or design note only when the change creates durable coupling:

```text
OUTCOME / NON_GOALS:
CURRENT_FACTS / MATERIAL_UNKNOWNS:
AFFECTED_PROTECTED_SURFACES:
STATE_INVARIANTS / FAILURE_AND_RECOVERY:
CLAIM_STATE (PRODUCT | DESIGN | DELIVERY): PROPOSED | ACCEPTED | REJECTED | DEFERRED
EVIDENCE_STATE: SUFFICIENT | INSUFFICIENT | CONTRADICTORY | UNKNOWN | NOT_OBSERVABLE
CONSEQUENCE_AUTHORITY_OWNER:
STOP_AND_REVISIT_CONDITIONS:
```

### 2. PR / Review Evidence Snippet

```text
TASK / OUTCOME / NON_CLAIMS:
EXACT_BASE_AND_HEAD_SHA:
AFFECTED_PROTECTED_SURFACES:
VERIFICATION_RUN_AND_OBSERVED_RESULTS:
KNOWN_FAIL_BLOCKED_UNKNOWN_OR_NOT_OBSERVABLE:
EPISTEMIC_INDEPENDENCE_SOURCE (or NOT_REQUIRED basis):
RECOVERY_OR_ROLLBACK_PATH:
SEPARATE_HUMAN_MERGE_AND_RELEASE_GATES:
```

---

## Six Paper Adoption Walkthroughs

Before declaring local adoption, walk through these six scenarios against your project's
real workflow to confirm low bureaucracy and zero authority leakage:

1. **Small reversible change (e.g. typo or local refactor):** Requires no extra approval ceremony or independent reviewer; normal focused tests and standard merge authority suffice.
2. **Stateful product or interface change:** Product intent, design invariants, and delivery tests stay separable; shared interfaces and failure modes are agreed before durable implementation.
3. **Protected surface change (auth, schema/migration, security, billing, release config):** Standing protections in `GOVERNANCE_PROFILE.md` compose by union; missing classification stays non-pass; rollback and Human authority are explicit.
4. **Consequential merge or release transition:** Passing verification prepares a proposal; execution stops cleanly at the separate Human consequence boundary.
5. **Blocked dependency or infrastructure outage:** The affected transition holds while independent safe work proceeds; `not_run` / `not_observable` / infrastructure errors are never translated into `pass`.
6. **Material review or contentious design:** Name the shared/Builder dependency, select the cheapest materially independent verification source, preserve contradictions explicitly, and avoid rubber-stamping via majority vote.

### Walkthrough Scorecard

For each walkthrough, verify:
- `ANTI_BUREAUCRACY`: `PASS` (no unnecessary files, meetings, or duplicate tickets added)
- `AUTHORITY_LEAKAGE`: `PASS` (credentials, authorship, or green checks never silently mint merge/release authority)

Any `FAIL` signals that the local policy should be simplified or clarified before adoption.

---

## Stepping Up to Code Tiers (Optional)

When you want executable checkpoints instead of documentation-only boundaries:
- **L1 Core (`tbc`, zero dependencies):** Exact-action SHA-256 binding, pure `evaluate()`, and deterministic `tbc.receipt.v1` receipts.
- **L2 Kernel (`tbc_kernel`, `[kernel]`, `experimental`):** Embeddable build -> independent review -> rework -> Human acceptance -> fail-closed idempotent publish SDK.
- **L3 Workbench (`tbc_workbench`, `[workbench]`, `experimental`):** Optional local loopback review UI on top of `tbc_kernel`.
