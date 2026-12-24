---
schema: atelier.review
schema_version: 3
round: 1
commit: 3f2a8384e414fc7a68dcaca4cd0b4bbe815d3779
reviewers:
- thread:delegated-task:command%3Amcp%3A0e7d2292-c160-43e7-8740-539cd44102ba%3Adelegate-task%3A2b2243cb-9fa0-4f86-bbf1-96b5b6b3eff1
- thread:delegated-task:command%3Amcp%3A0e7d2292-c160-43e7-8740-539cd44102ba%3Adelegate-task%3A9a372218-6e5c-4a1e-9a84-76df652c2c34
model: grok-4.6
verdict: approve
created_at: 2026-12-24T01:17:30.882Z
---

## Summary

Complexity: medium. A new person identity sits beside Access, the Worker, Settings and the schema, while the sync protocol stays the same.

Value: high. Sharing the app later needs stored worlds to belong to a person, and writing to stay open without a sign-in.

Risk of merging: medium. The change is identity and access, but it reaches no live data: Access is unset, no database is bound, and a site without accounts still hides Account. A failure shows as 403 or 503.

The value justifies the change. I independently reviewed `master...3f2a8384e414`: `people.ts` and `0002_people.sql`, Worker routing, Access `email` vs `worlds.owner`, `returnUrl` / `signInUrl` / `signOutUrl`, Settings Account, demo `noAccount`, transport comments, and `docs/rebuild/sync.md`.

A world is stored under a server-made person ID, not an email. Concurrent first requests from one address share one person (`sqliteD1` yields between batches, then one transaction). Changing the `sign_ins` row keeps the worlds; the old address is somebody else. Assets load with no token; everything under `/api/` still needs a valid Access JWT. `/api/sign-in` returns only a same-origin page outside `/api/`. Settings shows Account only after the site has said it has accounts; the demo never fetches. Sign-in and sign-out flush the workspace first.

Validation: `bun test` of `account.test.ts`, `people.test.ts`, `index.test.ts`, `access.test.ts`, `worlds.test.ts`, `settings.app.test.tsx` and `transport.test.ts` — 72 tests, 505 expects. Extra `returnUrl` cases (protocol-relative hosts, `javascript:`, CRLF, `..` into `/api/`, userinfo on another host) go home. I did not re-run `bun run check`, `check:settings`, `check:undo` or shots, and I did not try real Cloudflare Access. No fix-now findings.
