# Agent OS architecture

Agent OS is organized as a small TypeScript monorepo so domain decisions remain
independent from delivery surfaces and third-party integrations.

## Monorepo boundaries

- `packages/core` owns platform-independent domain types, policies, and
  orchestration. It must not import UI frameworks, provider SDKs, or
  infrastructure implementations.
- `packages/adapters` is the integration boundary for persistence, model
  providers, tools, and other external systems. Adapters may depend on core
  contracts; core never depends on adapters.
- `apps/control-plane` is the Next.js operator interface. It composes core and
  adapters at the application boundary and owns HTTP and browser concerns.
- `apps/cli` is the terminal delivery surface. It owns argument parsing,
  presentation, and process exit behavior, not domain policy.
- `agentos` is reserved for repository-local Agent OS definitions and managed
  artifacts. Its formats are not established by this foundation scaffold.
- `docs/architecture` records decisions that apply across packages and apps.

The scoped artifact manifest, R2, MCP capability, quota, and retention design is
documented in [artifact-storage.md](./artifact-storage.md).

The GitHub App credential boundary, immutable Git Data publication sequence,
and crash recovery rules are documented in
[trusted-github-publisher.md](./trusted-github-publisher.md).

In-process run coordination, the Postgres outbox/checkpoint model, approval
wake semantics, budgets, and local operations are documented in
[durable-feature-workflow.md](./durable-feature-workflow.md). Trigger.dev was
removed on 2026-09-03.

Current owner journeys start with [local setup](./local-setup.md),
[project sources](./project-sources.md) and
[brief to alpha](./brief-to-alpha.md). [Supervision](./supervision.md) covers
review and [project memory](./project-memory.md) covers what later runs receive.

The bounded goal loop — its three-step cap, immutable criterion provenance,
signed command evidence, child ownership, and replay model — is documented in
[durable-goal-workflow.md](./durable-goal-workflow.md).

The self-hosted Kimi runtime provider — its agent loop and wire format, the
process sandbox and its stated isolation limits, trusted command
observation, and fail-closed model-profile routing/composition — is
documented in [kimi-runtime.md](./kimi-runtime.md).

Dependencies point inward: delivery apps and adapters can depend on core, while
core stays portable. Apps do not import one another, and provider-specific types
must not leak through public core APIs.

## Staged architecture

1. **Foundation:** establish strict tooling, empty package boundaries, delivery
   shells, continuous integration, and the threat model.
2. **Domain:** define core entities, policies, lifecycle transitions, and ports
   with tests before adding infrastructure.
3. **Integration:** implement adapters behind those ports, including explicit
   credential and failure handling.
4. **Delivery:** connect the CLI and control plane to stable use cases without
   duplicating policy in either interface.
5. **Operations:** add persistence migrations, observability, deployment,
   recovery, and security controls with end-to-end verification.

The repository now includes the foundation contracts plus the first durable
control-plane, provider, artifact, and delivery adapters, and the bounded goal
loop that delegates to the feature workflow. Later staged pipeline behavior
still composes through the inward-facing core contracts.
