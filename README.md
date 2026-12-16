# Erik Organization Tool Service

Independently deployed first-party tools for listing and administering membership in the current Erik organization. The service uses the server-derived actor and organization from a claimed invocation and calls Erik's existing membership API through short-lived delegated authority.

## Tools

1. `list_organization_members` lists bounded member-row and invitation details.
2. `invite_organization_member` invites an email address as a member or administrator.
3. `resend_member_invitation` starts a fresh invitation delivery.
4. `change_member_role` changes one member row's role.
5. `remove_organization_member` removes one member row.

Mutation tools are for direct user requests. The model cannot select an actor or organization. erik-api remains authoritative for current membership, administrator status, organization scope, invitation behavior and the final-administrator rule.

Model-visible member rows contain only an opaque row ID, organization-visible email, optional name, row role, safe invitation status and optional expiry. They do not contain stable account IDs, account-existence signals, alias relationships, invitation control data or other organizations.

## Architecture

[`src/manifest.ts`](src/manifest.ts) defines the five model-facing contracts and their exact existing API route grants. [`src/organizations.ts`](src/organizations.ts) validates arguments, uses only [`src/erik-api.ts`](src/erik-api.ts) for delegated calls and reduces every API response to the agreed safe projection. The generic HTTP, claim, registration and bounded-result implementation remains inherited from the accepted tool-service template.

The service pins exact reviewed commits of `tool-service-runtime` and `tool-service-deployment`. It has no database, browser session, connector credential, global Erik API key or organization-selection argument.

## Development

Use Node 24.15.0 and pnpm 10.17.1:

```sh
n exec 24.15.0 pnpm install --frozen-lockfile
n exec 24.15.0 pnpm verify
n exec 24.15.0 pnpm secret-scan
git diff --check
```

Copy [`.env.example`](.env.example) to an ignored `.env` for local work. The local descriptor pairs this service with a local Erik API.

## Deployment

[`environments/dev.json`](environments/dev.json) and [`environments/production.json`](environments/production.json) remain blocked until each target, route, settings and operator registry entry are provisioned and the reviewed manifest revision is confirmed. Provisioning is not performed by this repository.

After Development provisioning, deployment uses only the guarded repository command from a clean task branch:

```sh
n exec 24.15.0 pnpm deploy:dev
```

Production uses only clean accepted `main` equal to `origin/main` through the configured Velumi GitHub source. Never upload a local artifact or use the Development CLI for Production.
