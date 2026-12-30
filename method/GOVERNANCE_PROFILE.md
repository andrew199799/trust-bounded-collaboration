# Project Governance Profile

> Copy or merge this template into your repository root and replace every `<...>` placeholder.
> This file is project-owned policy; it does not transfer authority to any external framework.

## 1. Adoption Identity and Scope

```text
TBC_SOURCE_REPOSITORY=https://github.com/andrew199799/trust-bounded-collaboration
TBC_SOURCE_REF=<exact immutable commit SHA or release tag reviewed>
ADOPTION_SCOPE=<repositories, teams, lifecycle surfaces, and explicit exclusions>
PROJECT_OUTCOME_OWNER=<accountable Human role or team>
GOVERNANCE_PROFILE_OWNER=<accountable Human role or team>
```

## 2. Authority Separation

Keep these roles and states explicit even when one person holds several hats:

```text
CLAIM_OWNER != EVIDENCE_OWNER
PROPOSAL_AUTHOR != MERGE_OR_RELEASE_AUTHORITY
CREDENTIALS_OR_ACCESS != TASK_AUTHORIZATION
GREEN_TESTS != PRODUCTION_OR_USER_OUTCOME
```

```text
PROTECTED_HUMAN_DECISIONS=<product meaning, architecture commitments, security exceptions>
MERGE_AUTHORITY=<role or branch protection rule>
RELEASE_AUTHORITY=<role or process>
DESTRUCTIVE_ACTION_AUTHORITY=<schema drops, production writes, credential rotation, etc.>
```

## 3. Protected Surfaces Matrix

Maintain only the rows that exist in your project. When a change touches multiple rows,
apply the union of their requirements.

| Protected Surface | Trigger Condition | Design Check | Independence Source | Recovery Requirement | Final Authority |
| --- | --- | --- | --- | --- | --- |
| Persistent schema / migration | `<e.g. DDL or state format change>` | `<local policy>` | `<e.g. migration dry-run + peer review>` | `<rollback or forward-fix plan>` | `<owner>` |
| Public API / wire contract | `<e.g. exported schema or CLI>` | `<local policy>` | `<e.g. golden contract tests>` | `<versioning / deprecation>` | `<owner>` |
| Auth / privacy / secrets | `<e.g. authz, ACL, token handling>` | `<local policy>` | `<e.g. independent security review>` | `<revocation / rotation plan>` | `<owner>` |
| External side effects / billing | `<e.g. payments, emails, writes>` | `<local policy>` | `<e.g. idempotency + receipt check>` | `<reconciliation / refund>` | `<owner>` |
| Release / CI / deployment | `<e.g. workflows, tags, packaging>` | `<local policy>` | `<e.g. clean-install check>` | `<redeploy prior artifact>` | `<owner>` |

## 4. Epistemic Independence Policy

```text
ORDINARY_REVERSIBLE_WORK=no extra independent reviewer required
MATERIAL_COMMITMENTS=use the cheapest source that reduces Builder-dependent blind spots
CONTRADICTION_HANDLING=preserve disagreements explicitly; route to accountable owner (no voting)
NON_PASS_VOCABULARY=never rewrite fail, blocked, skipped, unknown, or not_observable as pass
```

## 5. Local Deviations and Upgrades

- Upgrading TBC does not automatically alter local policy.
- Record any intentional local deviation with its owner, rationale, compensating control, and revisit trigger:

```text
LOCAL_DEVIATIONS:
- <surface>: <deviation, owner, compensating control, revisit condition>
```
