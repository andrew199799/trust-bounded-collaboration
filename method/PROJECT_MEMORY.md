# Project Memory (Current-State Router Template)

> Keep this file short and current. It is a navigation index—not a chronological changelog.
> Canonical files, tests, Git history, and explicit Human decisions remain authoritative.

Last reviewed: `<YYYY-MM-DD>`

## 1. Current Snapshot

- **Project:** `<name and one-sentence purpose>`
- **Canonical branch / release baseline:** `<e.g. main / v1.0.0>`
- **Active focus:** `<current milestone or Issue link>`
- **Key invariants:** `<3-5 non-negotiable architectural or product rules>`

## 2. Accepted Decisions Index

| Decision / Area | Status | Canonical Owner |
| --- | --- | --- |
| `<e.g. Architecture boundary>` | Accepted | `<docs/adr-0001.md>` |
| `<e.g. Governance profile>` | Active | `<GOVERNANCE_PROFILE.md>` |

## 3. Task Router

| If working on... | Start by reading... |
| --- | --- |
| `<Core logic>` | `<src/... and tests/...>` |
| `<Public API / schemas>` | `<docs/... and contract tests>` |
| `<Release / packaging>` | `<pyproject.toml, CI workflow, CHANGELOG.md>` |

## 4. Dynamic State Rule

Do **not** cache volatile state here (latest `main` SHA, open PR counts, CI status, live deployment state). Query Git, CI, or the target system directly when needed.

## 5. Open Questions

- `<Explicit unresolved design or empirical question>`

## 6. Update Gate

Update this file only when durable truth changes: project scope, accepted decisions, invariant boundaries, canonical entry points, or material open questions.
