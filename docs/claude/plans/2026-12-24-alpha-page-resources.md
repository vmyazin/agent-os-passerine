# Plan: Alpha page resources

Spec: [alpha page resources](../specs/2026-12-24-alpha-page-resources.md)

## File map

| Area             | Files                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| Rule             | `apps/control-plane/src/local-system/page-resources.ts` and its test                                 |
| Before a request | `alpha-source.ts`, `repository-brief.ts`, `runtime.ts` in `apps/control-plane/src/application`       |
| Verification     | `alpha-verification.ts` in the same folder, `apps/control-plane/src/local-system/review.ts`          |
| Project page     | `apps/control-plane/app/projects/[id]/page.tsx`, `alpha-plan.tsx` and `alpha-review.tsx` in `src/ui` |
| Browser trial    | `alpha-browser.mjs`, `alpha-existing.mjs` in `packages/adapters/scripts`                             |

Do not modify `scripts/preview-context.mjs`, `alpha-app.ts`, `feature-preview.ts`, delegation grants or publication.

## Steps

- [x] Write the rule with unit tests.
- [x] Call it before every agent request and at approval.
- [x] Show the notice on the project page.
- [x] Report the failed step from `verifyAlpha`.
- [x] Extend the browser trial with both kinds of page.
- [x] State the rule in the architecture documents.

## Verification

```sh
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test
LC_ALL=en_US.UTF-8 pnpm test:alpha
```
