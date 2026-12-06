---
schema: atelier.review
schema_version: 3
round: 2
commit: 450c618af91c270fa7e0f2f901e2f4d0eef1a921
reviewers:
- thread:delegated-task:command%3Amcp%3A735cae7a-8f2b-4d6c-b816-4a6349249afe%3Adelegate-task%3Afe6861c8-6445-4b35-b615-314557b37fc3
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-06T19:35:29.507799136Z
---

## Summary

Reviewed the changes from `2ba6e4113695b669f16f9e9867a113b4a0f90005` through `450c618af91c270fa7e0f2f901e2f4d0eef1a921` and both carried findings. Traced alias loading through `createAppServices`, the connected world store, `entryNames`, and the gloss's mention input. The bible remains authoritative for live articles and their names; aliases are added only for the document an article links. The temporary legacy read and its eventual replacement are documented. The PRODUCT.md correction distinguishes world-entry migration from the retained outline and timeline readers. Both findings are fixed, and the follow-up introduces no new blocking problem. The earlier round's sizing, unaffected acceptance criteria, and deferred Kesh-label finding stand.

Ran `cd app && bun run check`: typecheck and Biome passed; 1,926 tests passed, zero failed, including the new migrated-alias regression. Also ran an in-memory service-level check: attached a legacy person named `Ardelia Vane` with alias `Ardelia`, opened it through `createAppServices`, and verified that the migrated article marks both names with its original document ID. `git diff --check` passed. No source files were changed. I did not inspect browser rendering, push, or deploy.

## Finding 1: Important: Preserve existing aliases when switching mentions to Wiki records
Recommendation: fix now
Was: 1-0lnp.1
Response: fixed in 8ebe132ae56e1a5fd74a0d6100c1eb05cc38cdd0
Now: fixed

`loadLegacyAliases` reads the existing stored aliases, and the app passes them to `entryNames` for the migrated article's linked document. The regression and service-level check both preserve the expected short-name and full-name spans.

## Finding 2: Important: PRODUCT.md claims an outline migration that does not exist
Recommendation: fix now
Was: 1-0lnp.2
Response: fixed in 8ebe132ae56e1a5fd74a0d6100c1eb05cc38cdd0
Now: fixed

PRODUCT.md now says that world entries migrate once, while the legacy outline and timeline are not migrated and remain inputs to chronology and generation for older worlds. This matches the implemented readers and migration.
