---
schema: atelier.review
schema_version: 3
round: 1
commit: 04705bbcc7a6fece4799e000384f7f4f1b597e91
reviewers:
- thread:delegated-task:command%3Amcp%3Aa0608bed-e308-4bfc-9cef-9014d6774b97%3Adelegate-task%3Abeaaad71-88ca-44b0-aeea-1380ff6f4c8d
model: null
verdict: approve
created_at: 2026-12-21T16:22:18.278Z
---

## Summary

Reviewed the full diff `master...04705bbcc7a6fece4799e000384f7f4f1b597e91` (16 files) against the item brief, `.atelier/missions/worldcrafter-b62u/mission.md`, `.atelier/missions/worldcrafter-b62u/decisions.md` (§3), `PRODUCT.md`, and `DESIGN.md`.

What was checked and how:
- **Context builder and payload/budget invariants (`app/src/context/builder.ts`, `app/src/context/request-explanation-fixture.ts`, `app/src/context/request-explanation-captures.json`, `app/src/context/request-explanation.test.ts`):** Verified the only builder change is attaching optional display evidence `selection: { manualPin, sceneLink }` before deduplication, leaving all model inputs, card/section ordering, windowing, and budget math unchanged. Independently reproduced the baseline comparison against `42d59df15d10:app/src/context/builder.ts` across all 30 fixture cases (`chat`/`completion` × `700`/`1300`/`5000` × `mixed`/`manual`/`legacy`/`task`/`fresh`): all 30 matched byte-for-byte after stripping `selection`, every SHA-256 matched `request-explanation-captures.json`, and the matrix exercised all three window limits (`budget`, `document`, `preferred`), 32 budget-dropped cards, 24 excluded sections, and 12 budget-dropped sections.
- **Request storage and backward compatibility (`app/src/context/requests.ts`, `app/src/context/request-explanation.test.ts`):** Verified `REQUEST_RECORD_VERSION` remains `3`, `parseCard` validates `selection` types and rejects contradictions against `reasons.includes("pinned")` in both directions (independently verified reverse contradictions where `reasons` omits `"pinned"` and `manualPin` or `sceneLink` is `true`), and absent `selection` on older records is preserved as `undefined` without consulting today's world. Independently ran `42d59df15d10:app/src/context/requests.ts` against all 30 newly saved requests; every record loaded without losing any established data. Verified JSON export/import and Git checkpoint/restore round-trip tests.
- **Shared context viewer (`app/src/generate/context-viewer.tsx`, `app/src/generate/slip-parts.tsx`, `app/src/generate/ui.test.tsx`, `app/src/app/generation-ui.tsx`, `app/src/app/generate.app.test.tsx`):** Verified Prompt and Write & revise share `ContextViewer`, with `readOnly: true` enforcing `onSend?: never` and suppressing `<form>`, `Send`, editing, reload guard, and bible section controls. Verified `Breakdown` exposes `instruction.text` (including beat briefs when `instruction.writer` is `null`), `window.text` and truncation limits, `Selection and budget order` matching `builder.ts`'s actual priority sequence, distinct labels for manual pins, automatic scene links, overlapping reasons, saved matched aliases, older ambiguous pins, missing matched names, missing bible sections, cleared sections, section exclusions vs budget cuts, edited/revision breakdown warnings, and unavailable breakdowns. Verified Prompt retains editing, retargeting, section pinning/exclusion, revision history, and failure/empty slip recovery (`keepSlip`).
- **Write & revise inspection and failed/empty attempt retention (`app/src/app/generation.ts`, `app/src/app/writing-work.ts`, `app/src/app/writing-tools.tsx`, `app/src/app/writing-work.test.tsx`, `app/src/app/document-work.ts`):** Verified all 10 presets render read-only `ContextViewer` inside native `<details>` disclosures with no extra fetch, assembly, or stored request. Verified `tryText`'s fetch wrapper cleanly separates `not_sent` (refusal/cancellation/guard/`checkRequest` failure before `fetch`), `unconfirmed` (`fetch` called but threw/aborted before a response), and `response` (HTTP error, stream error, or empty text). Verified attempts persist in the existing `documentWork` slot across tab closure, surface in World home via `pending`, and follow Trash withholding/invalidation rules.
- **Styles, docs, and checks (`app/src/app/styles.css`, `PRODUCT.md`, `DESIGN.md`):** Verified `.context-viewer` and `.context-viewer-bible li` wrapping, normal-flow `.context-viewer-sent`, 44px narrow/coarse disclosure and Prompt button rules, and accurate `PRODUCT.md` and `DESIGN.md` updates. Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, `biome check` on 427 files, and `bun test`: 3,881 pass, 0 fail across 153 files), `atelier check`, and `git diff --check master...04705bbcc7a6fece4799e000384f7f4f1b597e91`; all passed.

What could not be checked here:
- Live Chromium rendering at 320px, 860px, and 1,400px viewports, real 44px hit-target bounding boxes, and physical keyboard traversal across Prompt and Write & revise (DOM tests run under happy-dom; per the item report and mission plan, the mission lead owns the Chromium rerun and visual/keyboard checks).

### Size

- **Complexity:** medium — touches context assembly metadata, v3 request parsing, shared `ContextViewer`, Write & revise delivery tracking/attempt retention, and responsive CSS across existing owners without adding a new persistence format or subsystem.
- **Value:** high — directly delivers mission `worldcrafter-b62u`'s requirement that writers can inspect why cards/sections entered a request and diagnose failed or empty attempts in both writing surfaces.
- **Risk of merging it:** low — model payloads, budget decisions, and v3 reader compatibility are verified unchanged byte-for-byte, inspection is side-effect-free, and any UI or wording adjustment is cheap to change.

The scope fits the outcome cleanly; no shrink or rejection is warranted.

## Finding 1: Useful: Narrow-width touch target query uses `pointer: coarse` and viewport width instead of `any-pointer: coarse` and pane container width

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 36a6805c and verified in 2-hv0t. Discard attempt and the request controls met the 44px target at 320, 860 and 1,400px with touch and in a 560px desktop pane.

In `app/src/app/styles.css` (line 6035), the 44px target rules for `.request-slip button`, `.context-viewer button`, `.context-viewer summary`, and `.writing-body > article > details > summary` sit under `@media (max-width: 900px), (pointer: coarse)`. Elsewhere in `styles.css` (lines 872, 5514, 5945–5965, 5999–6014), touch/narrow rules use `@media (any-pointer: coarse)` and `@container pane (max-width: 860px)` so hybrid touch+trackpad devices and narrow split panes on wide (>900px) desktop viewports also get 44px targets. Additionally, the new `Discard attempt` button (`app/src/app/writing-tools.tsx`, line 412) inherits the existing ~37px `.writing-body .button` height rather than 44px at narrow widths. Narrow viewports (320px, 860px) and touch-only devices already match the current rule and `.context-viewer` wrapping is unconditional, so this does not block merge, but aligning with `any-pointer: coarse` / `@container pane` (and checking `Discard attempt` during the lead's Chromium pass) would keep touch sizing consistent across split panes and hybrid devices.

## Finding 2: Useful: Stored-revision breakdown label test only asserts local pre-Send edits

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 36a6805c and verified in 2-hv0t. The stored revision test asserts the original assembly label separately from the unsent edit test. Six Chromium trials reopened revisions after reload.

In `app/src/generate/ui.test.tsx` (lines 400–408), the test `"editing labels the original assembly before Send and stored revisions keep that label"` only renders an `AssembledRecord` and types into its user message textarea; it never renders a `RevisionRecord` with a `breakdown` prop to directly exercise the `record.origin === "revision"` branch in `app/src/generate/context-viewer.tsx` (line 154). The implementation (`edited || record.origin === "revision"`) is straightforward and visibly correct, so this does not block merge, but adding a second render assertion with a `RevisionRecord` and `breakdown={assembled.breakdown}` would make the test match its title.
