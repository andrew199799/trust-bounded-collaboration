# AI Agent Execution Contract (Template)

> Copy or merge into your repository root and customize `<...>` fields.
> An Agent's authority comes from the current Human-authorized task, never from technical credentials alone.

## 1. Before Changing Anything

- Read `PROJECT_MEMORY.md`, `GOVERNANCE_PROFILE.md`, and the current task specification or Issue.
- Verify the current Git branch, base SHA, and remote URLs (`git remote -v`) before editing or pushing.
- Work in an isolated branch or worktree; never share a mutable working tree across concurrent Agents.
- Separate **verified repository facts**, **AI proposals/inferences**, and **unknowns**. Never present unverified assumptions as observed truth.

## 2. Authority and Consequence Boundaries

- Normal Agent output is a **proposal** (local edits, commits on a task branch, or a Draft PR).
- Never push directly to protected main/release branches, force-push shared history, self-merge, self-tag, or trigger production releases without explicit current Human authorization.
- When a consequential transition lacks valid authority, clear requirements, or passing required evidence, **stop only the affected transition** and report the exact blocker; independent safe work may continue.

## 3. Verification and Honest Evidence

- Run the project's documented tests, linters, and `git diff --check` before requesting review.
- Report exact commands run and exact observed results. Never hide or relabel failures, skipped tests, timeouts, or unobservable checks as `PASS`.
- Keep changes small, scoped, and reversible; prefer reducing state space over adding complex workarounds.

## 4. Artifact and Secret Hygiene

- Assume every commit, PR, Issue comment, and CI log is visible to its full repository audience (public if open source).
- Never commit secrets, API keys, credentials, private URLs, raw sensitive logs, or unattributed third-party code.
- If a secret or sensitive disclosure is discovered, stop the affected publication step and alert a Human maintainer without echoing the secret value.
