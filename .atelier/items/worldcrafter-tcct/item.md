---
schema: atelier.item
schema_version: 3
id: worldcrafter-tcct
title: Discuss only the chosen Scratchpad text and keep excerpts separate
status: changes_requested
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-cpz8
- worldcrafter-6fs0
implementers:
- thread:delegated-task:command%3Amcp%3Afc475c91-a0ad-4189-8f40-d58a38a82c1c%3Adelegate-task%3A44db7375-d2c0-451a-b6e2-009dcd1710dc
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:31:53.346Z
---

## Goal

Start an anchored discussion from the Scratchpad with a deliberate choice of a passage or the full page. Resume the same thread without exposing more of the pad. An old link alone grants no access to the source.

## Done when

- [x] Reuse the input preview and excerpt capture from worldcrafter-cpz8 with the scope handling from worldcrafter-6fs0. Keep replies tied to the original excerpt. Show the history they send. A different excerpt starts a separate thread.
- [x] Test a selection after a whole-page discussion, edits during a reply, lost focus, Stop, retry, reload and two panes. Inspect requests, logs and profile defaults for text outside the chosen excerpt. Do not expose Scratchpad prose to any other scope.
- [x] Check saved tabs, old sessions, scope validation, import, Versions, read-only access and keyboard and touch controls. Update PRODUCT.md, DESIGN.md and docs/rebuild/talk-pages.md.
- [x] Extend the new scope readers and v6 format checks to Scratchpad topics and sessions. Verify old files, mixed histories and the explicit excerpt after reload.
- [x] Run `bun run check` in app.

## Scope

Scratchpad discussion launch, scope, excerpt and request history. Reuse the existing provider and proposal policy. No new authority to edit the story.

## Report

Scratchpad discussions now send only the writer's captured choice. Discuss selection and Discuss whole page reuse Process's exact range capture and shared full-text preview, then open a first-question composer beside the pad. Saved Scratchpad discussions lists existing topics without manufacturing a disclosure from a URL or document ID. A different excerpt starts a fresh session; unfinished questions and request edits keep their first choice across panes until sent or discarded.

The v2 topic and live session store `{ kind: "scratchpad", choice, excerpt }`. Context assembly uses that saved text directly and never opens the pad. Replies, Stop, retry, reload, JSON import and Versions restoration retain the original excerpt after later writing. History accompanying sends shows the saved provider messages, including replies and tool results. The existing Context slip, inline rename after first send, ordinary mutation/approval policy, Process review contract and two-place workspace remain in use.

Topic/session readers, pending/run packet readers and device/Worker sync validation reject implicit, empty, unsupported-version or mismatched excerpt scopes. Scratchpad scopes require v6 World files. Earlier JSON files and v1 scopes remain readable, and Git reads mixed v3–v6 histories, including v5 Trash, while rejecting downgraded manifests hiding the new records. PRODUCT.md, DESIGN.md and docs/rebuild/talk-pages.md describe the behavior and update requirement for syncing devices.

Validation:

- `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in app passed: typecheck, Biome and 3,146 tests across 143 files, zero failures. The suite still prints React act warnings; none were suppressed. The focused tests below print no such warnings.
- Final preview whitespace and grid-column styles passed Biome, then `bun test src/talk/scratchpad.test.ts src/storage/discussion-version.test.ts src/app/scratchpad.app.test.tsx` passed 75 tests, 1,002 assertions.
- On memory and IndexedDB, injected failures before and after the question, run, response step and reply attachment commits, on first and later sends. Reopen never sends; retry leaves one question and answer per turn. Stop discards a late response and retries the original excerpt after continued typing.
- Inspected simulated requests, saved session/step logs and profile prompt defaults. A selection after a whole-page discussion excludes the earlier page and answer; later pad edits never enter its requests or saved history. Ordinary tool results appear in the history preview and ordinary mutation policy still applies. World context excludes the pad.
- App tests at 320, 860 and 1,600px cover toolbar blur, exact selection preview, configured model, shared draft protection, Ctrl+Enter, rename during a held response, saved topic tabs, reload, follow-up history and read-only capture controls. Native capture buttons and history disclosures keep 44px targets; no new pointer-only control was added. Versions and world departure continue guarding unsent questions and running replies.
- JSON round trips preserve the explicit excerpt; sync validation rejects invalid scopes; mixed Git histories retain older formats and reject lower manifests hiding new records. An actual IndexedDB Versions checkout restores the earlier excerpt and conversation, and a follow-up still excludes unchosen and later pad text.
- `git diff --check` and `atelier check` passed before staging. The staged scope is this item, its implementation/tests and the three required product documents.

Limits: these are simulated-provider and happy-dom trials. Chromium layout/focus and physical touch trials, independent review and merge belong to the parent agent. No dev server, watch, build, live provider/service change, deployment, delegation, review, merge or push was performed. Local tests do not establish remote delivery, cross-device sync convergence or behavior of an older device receiving new scopes; every syncing device needs the updated app.

### Round 1 follow-up

A saved discussion now shows its conversation even when the device has no model configured. The first question shows empty history. The topic view reads history and the session model with the saved turn state, so closing Context or clearing submitted request edits cannot cancel a history refresh. A second reply updates the disclosure immediately. Both adapters refuse to display or attach a reply from a session bound to another excerpt.

Preparing a Scratchpad question skips the editor save check because its text was captured at launch. A failed editor save still blocks live World context. The tests cover typing, opening Context, first and later sends, a reader without a profile, and the actual messages displayed after a follow-up.

In Chromium, a Process response took focus from Discuss selection because both groups shared a styling class. Process now checks focus inside its own section. At 320, 860 and 1,400px, completing a held request left focus on Discuss selection, saved the review and opened no panel.

The split-pane Back check for worldcrafter-owhi has a reproducible baseline on both master and this branch. Split the pad, visit a stored topic in the focused pane, return to the pad there, type and press browser Back. When the other pane takes over the editor, restoring the selection focuses that pane and replaces the topic URL with the pad URL. Blurring before Back avoids the change. Carry this into the navigation work.

The revised app passed TypeScript, Biome and all 3,152 tests across 143 files, including 70 focused tests. All 30 local Chromium cases passed across the three widths with a simulated provider. After a whole-page thread, the cross-paragraph selection excluded its neighbors and the previous conversation from the new request, saved records and follow-up history. Stop, edit, reload and retry preserved the outgoing messages. A profile default carried only the edited instruction into the next topic. A read-only tab without a profile showed the saved history. The v6 copy kept its own reply and left the original count unchanged. Older version labels on that file were refused. Old links created no discussion. Physical touch, Safari, live providers, deployed service workers and cross-device sync remain unverified.

### Responses

- 1-ub4p.1: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
- 1-ub4p.2: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
- 1-ub4p.3: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
