---
schema: atelier.item
schema_version: 3
id: worldcrafter-uiqt
title: Explain which writing and world details reached the model
status: in_review
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa0608bed-e308-4bfc-9cef-9014d6774b97%3Adelegate-task%3A28ac2c29-2691-4ad8-bb7e-f4b2be6a57d7
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:59:46.945Z
---

## Goal

Let a writer diagnose an unexpected result from the request itself. Today a link to a scene looks like a manual pin, and Write & revise exposes a raw request body.

## Ready for review

- [x] In Prompt and every Write & revise preset, inspect a saved breakdown without sending again. Explain automatic links, manual pins, the actual matched name or alias and overlaps. Distinguish omitted cards, excluded sections, tight budgets, a shortened prose window and missing data. Include the full task and beat direction even when the writer instruction is null. Show which material actually went out.
- [x] Compare captured chat and completion payloads, order and budget choices with unchanged inputs before and after the change. Test mixed reasons, aliases, old requests with ambiguous pins, malformed additions, a fresh scene, the legacy path, JSON and Git round trips and prior readers. Do not reinterpret a past request using today's world.
- [x] Keep Prompt editing, retargeting, section controls and revision history. Label an earlier breakdown when text was edited. Write & revise offers a read-only explanation without a second Send. Check both surfaces by keyboard and at narrow widths. Update PRODUCT.md and DESIGN.md.
- [x] After a failed send or empty response, keep the assembled request available for inspection. Distinguish a failure before sending from a received response. Do not claim delivery or produce another request just to explain an attempt.
- [x] Run `bun run check` in app.

## Scope

The context builder, request storage, shared viewer and writing tools. Keep all model inputs and the existing distinction between manual section choices and card selection. No new data sources or policy changes.

## Report

Prompt and every Write & revise preset now explain the stored assembly and expose its exact messages or completion text. New version 3 cards carry optional validated manual-pin and scene-link evidence without changing the existing reason vocabulary. Overlapping reasons and the saved matched alias remain visible; older ambiguous pins use neutral wording. Task and beat direction use `instruction.text`, including null writer instructions. Card text, section text, exclusions, budget omissions, window limits and missing recorded evidence are readable through native disclosures. Edited requests label the breakdown as the original assembly.

Write & revise uses the shared viewer read-only, with no Send, editing or section controls. Failed and empty attempts retain their assembled record in the existing workspace slot across tab closure. Fetch boundaries distinguish a refusal before sending, unconfirmed delivery and a received response. Inspection neither gathers context nor sends or stores another request. Existing source checks, retained drafts, model retargeting, revision chains, retry behavior, Scratchpad exclusion and Trash withholding remain in place. Prompt buttons and shared disclosures have 44px minimum targets at widths up to 900px or on coarse pointers; rows wrap and opened request text remains in the document's normal scroll.

Validation:

- Thirty assemblies compared byte for byte against the builder at `42d59df15d10`, excluding only the new display field, then pinned as regression hashes. All thirty assembled successfully. The matrix covers chat and completion, three budgets, manual-only pins, automatic links, overlapping mentions and aliases, exclusions, fresh scenes, legacy data, full tasks and all three window limits. Requests, selection order, budget decisions and input text are unchanged.
- The pre-change version 3 reader loaded every successful comparison request without losing any established data. Temporary baseline modules were removed. The request format remains version 3.
- JSON export/import and Git checkpoint restore preserve exact requests, optional evidence and revision ancestry. Malformed and contradictory optional data is refused; absent old data is preserved without guessing from the current world.
- The focused tests cover all ten presets with chat and completion, full beat directions with writer null, actual captured fetch bodies, keyboard focus, inspection without another send or assembly, and failure/empty/network/pre-send cancellation recovery in memory and IndexedDB. Existing Prompt controls and section reassembly tests pass with the native disclosure selector.
- Full `bun run check` passed with the requested TMPDIR and NODE_OPTIONS: TypeScript, Biome (427 files), and 3,881 tests across 153 files, with zero failures. `atelier check` and `git diff --check` pass.

Limits and handoff: Per the delegating lead's instructions, I ran no browser integration, server, build, independent review, deployment, external service, merge or push. The lead owns the Chromium rerun at 320/860/1400px, keyboard interaction and 44px target measurements against its baseline, plus independent review and integration. Attempt access follows the existing in-memory workspace lifetime and ends at discard/reload; stored request records are not deleted. Live providers, physical touch devices and other browsers were not exercised.

Next reviewer task: Run `atelier review worldcrafter-uiqt` in a fresh thread, read mission `worldcrafter-b62u` decisions §3, reproduce the saved-request and failure claims, compare the captured request/budget invariants, and check the lead's browser results for both surfaces before recording the verdict. The implementer has not reviewed or approved its own change.

### Round 2

Changing a bible section could lose a writer's edits or cause Enter to send a request. In Chromium on the first submission, rebuilding after Pin moved focus away from Leave out in six of six trials. In the three taller windows, Enter sent the request. Both chat and completion edits disappeared when made before a section change or while a write was held.

Prompt now focuses on opening only. The section control stays focused during a rebuild and refuses duplicate activations. After editing, the writer can send or discard the edit before changing sections. While the request rebuilds, the fields pause. A mounted edit also guards replacement requests before and after asynchronous reads. Check the focus and edited-request tests in `generate.app.test.tsx`, including invalid parameter JSON, direct calls, discard and the held write.

Both round 1 observations led to changes. Discard attempt measured 38px high. Narrow desktop panes also missed the larger controls. The sizing rules now include narrow panes and any coarse pointer. A stored revision already had a separate test with a breakdown. It now asserts the original-assembly label explicitly, and the pre-Send test names what it actually checks.

- TypeScript, Biome and 3,883 tests across 153 files passed. Existing React act warnings remain tracked by worldcrafter-d93c.
- Chromium at 320, 860 and 1,400px kept Leave out focused and activated the intended section with Enter at both tested heights. All six edits before Pin survived. All six held rebuilds prevented editing. No request was sent in those trials. Six deliberate sends each saved a revision whose original breakdown remained readable after reload.
- Across all ten presets in both formats, 78 success, failure, empty or interrupted requests allowed keyboard inspection without another send or stored request. The 72 comparable outbound bodies matched the baseline. Another 64 assembly fixtures checked saved reasons, aliases, old-reader wording and unchanged input and budget decisions.
- Discard attempt measured 44px high in all three coarse-pointer widths and in a 560px fine-pointer split pane. Prompt buttons and disclosure rows met the same minimum with no horizontal overflow. These were local checks with intercepted responses. Physical devices, other browsers, assistive technology and live providers remain unverified.

### Round 3

The lead took over after reproducing lost edits and unintended sends during the first integration trials. The second review found one remaining false signal. When Leave out changed the request body, React briefly compared the previous draft with the replacement. Chromium retained focus at 320, 860 and 1,400px, but the focused control was disabled and enabled once at each width. The regression test also recorded an edit guard acquired and released without typing.

RequestViewer now resets its draft when its source record changes, before committing the controls. The same test records no guard for a rebuild and one hold and release for a real edit followed by Discard edits. In all three Chromium widths, Enter removed People in it and restored it with no disabled attribute mutation, blur or send. The 42 focused tests passed. A separate held-read check preserved typing made after a replacement request began, then allowed the replacement after discard.

TypeScript, Biome and all 3,884 tests passed. The 64 assembly cases, 78 request inspections, 72 baseline payload matches and all six trials each of edit protection, held writes, revision history and keyboard activation passed again. The split measurement initially targeted the left mirror during editor handoff. Waiting for the editor in the focused pane instead confirmed the same 44px targets as round 2. The same local verification limits apply.
