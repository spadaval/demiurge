---
schema: atelier.review
schema_version: 3
round: 1
commit: 585fb1f56097e46a3fea45aed84e4cd37e412686
reviewers:
- thread:delegated-task:command%3Amcp%3Ae2cadc92-acbe-49de-8a6f-4eeec8d22dcf%3Adelegate-task%3Afe7bc5cc-ad8e-453c-9269-84f7d4c57445
model: null
verdict: approve
created_at: 2026-12-20T01:49:09.463Z
---

## Summary

- **Complexity:** medium. Adds `extraModels` to the provider catalog (`app/src/generate/providers.ts`), a multi-model list with default-swapping in `ProviderFields`/`ProviderEditor`, and a new modal `ModelPicker` dialog component with CSS and tests.
- **Value:** high. Directly serves a common path — using one API key/connection across different models for Writing, Agent & Talk, and Brainstorm without duplicating credentials or typing raw override strings.
- **Risk of merging it:** low. Existing catalog and legacy migrations remain compatible (`includeOverrides` absorbs old role overrides, `resolveProfile` strips `extraModels` before requests), removals are guarded against active role references, and any UI regressions show visibly in Settings and are straightforward to revert.

The value is worth the change. The implementation stays within Scope (no model discovery calls, manual IDs and existing presets only), satisfies every Done when item, and keeps the data model minimal.

Reviewed the full diff (`git diff master...585fb1f56097e46a3fea45aed84e4cd37e412686`) across all 11 changed files plus surrounding context in `app/src/generate/profile.ts`, `app/src/app/settings.tsx`, and `app/src/app/styles.css`.

What I verified:
- **Catalog and migration (`app/src/generate/providers.ts`, `app/src/generate/profile.test.ts`):** `extraModels` is sanitized on load, `includeOverrides` folds remembered role overrides from pre-list catalogs into `extraModels` (including for server-default providers with `model: undefined`), `resolveProfile` omits `extraModels` so it never reaches requests, and `updateProvider` clears removed model IDs from remembered inactive/Off role entries while keeping their sampling settings.
- **Provider editor (`app/src/app/provider-fields.tsx`, `app/src/app/model-settings.tsx`):** Adding, editing, promoting (`Make default`), and removing extra model IDs work inside the read-only `<fieldset>`. Duplicate and blank IDs are rejected on save; removing or overwriting a model ID pinned by an active role is blocked with the role names listed; unsaved-change detection and reload guard track extra model edits.
- **Role picker & state (`app/src/app/model-picker.tsx`, `app/src/app/model-settings.tsx`):** Each role shows model and provider together, opens on its active provider (or All providers when Off) with search focused, supports Enter/ArrowUp/ArrowDown/Escape keyboard handling, keeps explicit model IDs pinned even when promoted to default while `Default` roles follow provider default changes, blocks saving a stale role draft whose model/provider disappeared, and preserves Off, read-only, Test connection, Save, and Discard behaviors.
- **Layout, docs, and checks (`app/src/app/styles.css`, `DESIGN.md`, `README.md`):** Verified CSS specificity for `.settings .model-search input[type="text"]` and `.model-menu[open]`, responsive stacking at `<= 540px` and `<= 525px`, and short-viewport height math (`calc(100dvh - 150px)`). Confirmed no stale `"Model override"` references remain in `app/src/` or docs. Ran `cd app && bun run check` (`tsc --noEmit`, Biome across 327 files, and 2,169 tests across 113 files — all passing) and `cd app && bun run build` (clean production build).

What I could not check directly:
- I did not open a live Chrome fixture to visually inspect the 320–1,080 px / 355 px-high layouts or live focus return; I checked the CSS, DOM, and keyboard handlers by reading the code and running the test suite.

## Finding 1: Useful: Switching to All providers clears an active search query

Recommendation: defer

In `app/src/app/model-picker.tsx` (`browse`, lines 79–83), clicking any rail button clears `query`:

```tsx
function browse(name: string) {
  setSource(name);
  setQuery("");
  search.current?.focus();
}
```

Because the picker opens filtered to the role's current provider with the search input focused, a writer with multiple providers who opens the picker, types the name of a model from another provider, sees `"No matching models."`, and clicks **All providers** to widen the search has their typed query cleared and must retype it. Keeping `query` when `name === ""` (or only clearing when choosing a specific provider) would avoid that friction without breaking provider browsing.
