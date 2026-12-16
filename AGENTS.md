# Organization Tool Service Instructions

Keep this a small independently deployed Node 24.15 TypeScript service. Use one task branch and worktree per selected task and never deploy from a shared checkout.

## Product Boundaries

1. erik-api owns organizations, membership policy, invitation delivery, role enforcement, organization scoping and final-administrator protection. Call its existing routes; do not duplicate those rules or add a database here.
2. Actor and organization come only from the claimed invocation. They are never tool arguments, headers supplied by capability code or inferred from member data.
3. Return only the bounded projection defined in [`README.md`](README.md). Never return stable account IDs, account-existence signals, alias relationships, invitation request or flow IDs, delivery internals, completion details or memberships in other organizations.
4. A direct user request is sufficient for mutations. Tool descriptions must continue to state that mutation tools are for direct requests; do not add a model-supplied confirmation flag.
5. Use the invocation ID as the delegated mutation request ID. Never retry a mutation after an unknown outcome unless an authoritative safe read proves completion.

## Shared Foundation

1. Keep the runtime and deployment packages pinned to reviewed full Git commits.
2. Use `DelegatedErikApiClient` for every Erik API call. Manifest route grants are ceilings; erik-api must recheck current product authorization.
3. Preserve the template's strict invocation parsing, atomic claim, deadline and cancellation handling, bounded envelopes, exact handler map, build provenance, descriptors and guarded deployment.
4. Provisioning, DNS, target markers, private settings and registry installation are live platform actions outside this repository.

## Verification

Run the frozen install, `pnpm verify`, `pnpm secret-scan` and `git diff --check`. Tests must cover administrator success, ordinary-member refusal, foreign and unknown row refusal, result projection, invalid arguments before dispatch and uncertain mutation outcomes. Deliberately weaken current-role, organization-scope and safe-projection protections and confirm focused tests fail before handover.
