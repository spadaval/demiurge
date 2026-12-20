---
schema: atelier.review
schema_version: 3
round: 2
commit: 9370ac03750bfa35970c85fdc0a433caf7f43275
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A8d542857-b516-40f8-ba72-7b5c08f6bb9b
model: null
verdict: approve
created_at: 2026-12-20T05:40:24.540Z
---

## Summary

Reviewed round-2 changes (`0730c28..9370ac03750bfa35970c85fdc0a433caf7f43275`, commit `c67d8f5878c760aee8bf28302892622fbb9f5a62`) and re-checked the full diff against `master` (`master...9370ac03750bfa35970c85fdc0a433caf7f43275`):

- Verified `createTabHistory()` in `app/src/app/router.tsx` against `@tanstack/history@1.162.5` (`createBrowserHistory`, `createHashHistory`, `parseHref`) and confirmed `app/package.json` / `app/bun.lock` pin the exact lockfile version without introducing duplicates. Confirmed `parseLocation` parses only `window.location.hash.slice(1) || "/"` without appending `window.location.search`, while `createHref` preserves `${window.location.pathname}${window.location.search}#${href}`. Checked all other `location.*`, `importUrl`, `requestCheckout`, and `offline-worker.js` URL sites for query/hash interactions.
- Verified `app/src/app/router.test.ts` covers `/world?at=actor%3Amara`, `/talk?about=scene%3Aarrival`, `/settings?section=file`, and `/doc/arrival` across initial load, `push("/overview")` preserving `?world=default`, and `popstate` Back traversal.
- Verified `resolveWorld` in `app/src/app/world-startup.ts` now pipes `registry.defaultIntent()` through `checkAvailability`, rejecting a concurrently removed `default` row before pinning the URL or acquiring the writer lock, with regression coverage in `app/src/app/world-startup.test.ts`.
- Verified `docs/rebuild/world-registry.md`, `DESIGN.md`, `PRODUCT.md`, and `app/src/storage/fixtures/README.md` accurately describe the storage contract, fragment routing, and `worldcrafter-58ir` boundary, with no private paths or thread links in public docs.
- Ran `cd app && bun run check` (`tsc --noEmit`, `biome check` over 336 files, and all 2,214 tests across 117 files passed), `atelier check`, `git diff --check`, and `git bundle verify app/src/storage/fixtures/lighthouse.bundle`.
- Could not test in a live browser against native IndexedDB, Web Locks, or browser address-bar navigation; verification relied on `fake-indexeddb`, `happy-dom`, and inspection of `@tanstack/history`.

No new findings. Round 1's blocking finding is fixed, and the deferred concurrent-removal edge case was also resolved cleanly.

## Finding 1: Important: Pinning `?world=` in `window.location.search` corrupts hash-route search parameters and persists broken tabs
Recommendation: fix now
Was: 1-6c6y.1
Response: fixed in c67d8f5878c760aee8bf28302892622fbb9f5a62
Now: fixed
