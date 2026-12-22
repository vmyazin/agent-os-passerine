# Phase 2 completion

Status: Approved design

## Follow-up decision · 2026-12-22

The owner added a sixth priority. Extend the documentation review to README.md and verify its commands and stated capabilities against the implementation.

## Context

The supervision review reproduced a hidden approval after 50 unrelated runs and a depth pause that survived a fast-forward. The earlier browser exercise used two pre-existing revisions.

## Goals

1. Keep actionable approvals, questions and waiting milestones visible across projects independently of activity history.
2. Recover repeated feedback after a confirmed local merge. Preserve the reviewed source, configuration and authorization.
3. Demonstrate browser interaction, feedback, approval, delivery and both viewport comparisons against real local Git commits.
4. Switch synthetic subscription workers and prove the new worker receives a decision saved before the switch.
5. Restore CI and record the evidence and limitations in the roadmap.

6. Update the README for operators and contributors.

## Non-goals

No automatic merge, paid requests, live credentials, deployment, new planning system or arbitrary app previews.

## Scope and implementation boundary

Extend DomainRepository and its two adapters for open work. Keep inboxDigest responsible for projections and resolveChain responsible for validating published predecessors. Use trusted Git inspection only. Preserve configuration checks, immutable pins and depth limits on unpublished stacks. Keep synthetic clients and disposable storage in test tooling. Do not expose a production test route or change provider billing behavior.

## Acceptance

Exercise an older waiting project alongside 50 newer runs. Verify a blocked fourth change before a merge and successful recovery afterwards. From Home, request a change, approve it and compare the result on desktop and mobile. Prove memory arrives at the second worker. Run the quality and PostgreSQL gates and record results.
