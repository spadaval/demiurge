---
schema: atelier.review
schema_version: 3
round: 2
commit: 3a408373b04f4421ad34e66aaded54e712bf7ba5
reviewers:
- thread:delegated-task:command%3Amcp%3A68cc7f42-c3b4-48b6-baba-c45818e02100%3Adelegate-task%3A8cef6250-4dca-4013-9d46-aacf4afe6d8a
model: gemini-4-neon
verdict: approve
created_at: 2026-12-28T13:55:02.636Z
---

## Summary

All three round 1 findings are fixed at their shared cause (`useProseMoves` in `app/src/app/prose-moves.ts`, `.prose { align-self: start }`, Fold `.gloss-column` spacing below `.beats-add`, and treating an unwritten beat's own empty paragraph as its line). Every check and visual inspection passed with no blocking defects.

### What was checked and how

- Read round 2 commits (`498375b3`, `86f2a145`, `c529a895`) and audited `prose-moves.ts`, `beats.tsx`, `beats.css`, `beat-folding.ts`, `beat-links.tsx`, `document.css`, `gloss.tsx`, `agent-mark-view.tsx`, `agent-marks.css`, `anchored-talk.tsx`, `generation-ui.tsx`, `passages-controller.ts`, `passage-plugin.ts`, `shell.tsx`, and `DESIGN.md`. Confirmed `app/src/content/schema.ts` is untouched and the `origin/master` merge conflict in `AGENTS.md` kept both `check:beats` and the `worldcrafter-dgiq` rules note cleanly.
- Ran `cd app && bun run check`: `tsc --noEmit`, `biome check` (880 files), and `bun test` (6828 pass, 1 skip, 0 fail).
- Ran `cd app && bun run build`, then ran the built browser checks one at a time in headless Chrome: `bun run check:beats` (PASS), `bun run check:arrows` (PASS), `bun run check:undo` (PASS), `bun run check:regenerate` (PASS), and `bun run check:first-prose` (PASS).
- Captured 46 screenshots via `bun run shots` covering 23 scene and beat pages on both 4K (`3840x2160`) and Galaxy Z Fold 7 (`875x915` with touch), including all five new pages (`beats-end`, `beat-start`, `beat-mark`, `beat-mark-above-folded`, `beat-mark-folded`). Visually inspected the new pages and key scene/beat states on both screens with zero overflow, clipping, or covered controls.
- Ran two custom headless Chrome probes against `app/dist/` to stress-test every overlay in the Report's table across layout changes that `check:beats` does not cover:
  - **`+ Beat here` (`BeatHere`, `beats.tsx`):** hovered `p-ardelia` (which also carries a speaker cue and an agent mark), moved the pointer off `.prose`, and verified `diffTop === 0` with zero overlap against `.prose`, `.cue`, or `.agent-mark` across folding/unfolding Beat 1 above, opening and growing Beat 2's header multiline, resizing (`3840`, `1400`, `1120`, hidden at `1000`, back to `1400`), opening/closing Co-author, toggling Notes/Speakers, and scrolling. Confirmed it hides immediately when Beat 2 folds or when switching to Beats or Text.
  - **`SelectionToolbar` (`anchored-talk.tsx`):** selected words in `p-ardelia` on both `3840x2160` and `875x915` (touch) and verified it stayed exactly `8px` below (or `8px` above when pushed near the bottom edge on the Fold with Co-author open) across folding/unfolding Beat 1 above, opening Beat 2's header, adding 4 link pills to Beat 1 until they wrapped, triggering a beat sync notice (`beat-matched`/`beat-stale`), switching `Both -> Text -> Both`, opening/closing Co-author, resizing (`3840`, `1200`, `875`, `450`, and Fold keyboard `875x540`), and scrolling. Confirmed it disappears cleanly when switching to Beats or folding Beat 2.
  - **`InlineGenerate`, `AgentMarks`, `Gloss`, and `+ Add a beat`:** verified `InlineGenerate` tracks `p-lamps` (`diff: 0`, `12px` above Beat 2's header) across resize and Fold keyboard (`875x540`), and sits cleanly below an unwritten beat's ghost without touching the next beat's header. Verified `AgentMarks` stays at `diffTop: 0, diffLeft: 0` across `3840`, `1000`, `960`, `959`, and `875` with zero horizontal scroll, and `MarkCard` stays `4px` below `p-ardelia` when Beat 1 folds and closes when Beat 2 folds. Verified all SVG `.leader` lines in `Gloss` stay aligned with their `.gloss-note` headings across folding, unfolding, and `Both -> Text -> Both`. Verified folding all four written beats on the Fold with Notes on leaves `+ Add a beat` cleanly between the last unwritten ghost and the first note with zero overlap.

### Judgment on the 32px shift on the second-to-last unwritten beat

Typing the first letter into the second-to-last unwritten beat removes `"Draft 2 unwritten beats"` above the first beat, shrinking `.sheet-head` by `32px`. Measured in Chrome on both screens:
- On the Fold (`875x915`) when scrolled down to the beat (`scrollTop = 741`), browser scroll anchoring reduces `scrollTop` by `32px` (`741 -> 709`) in the same frame, so the caret line moves by `1px` (`465 -> 466`). The writer sees no jump.
- On 4K (`3840x2160`) at `scrollTop = 0`, where the entire scene fits in the viewport and `scrollTop` cannot go below `0`, the prose column shifts up `32px` (about one line height). Because the beat header, caret, and typed character move together while `"Draft 2 unwritten beats"` is visibly vanishing at the top of the same viewport, the writer does not lose their place. This happens at most once per scene and does not block the merge.

### What could not be checked

- Real Galaxy Z Fold 7 hardware and Android IME keyboard behavior beyond Chrome touch emulation and `875x540` viewport resizing.
- Live LLM network calls for drafting and beat matching beyond the canned/mocked demo model.

## Finding 1: Important: On the Fold with Notes on, `+ Add a beat` overlaps the first gloss note
Recommendation: fix now
Was: 1-b18s.1
Response: fixed in 498375b3044425caf575c658a15fb3df4bb08f3d
Now: fixed

Verified in `beats-end.png` on both 4K and Fold, in `check:beats`, and in Chrome with all four written beats folded on Fold (`+ Add a beat` at `790..834`, first visible note at `850`). On 4K, `.prose { align-self: start }` also fixed the deferred round 1 Finding 4 so `+ Add a beat` stays directly below the last beat even when the gloss column is taller than the prose.

## Finding 2: Important: Clicking an unwritten beat to type places the blinking caret over the beat header
Recommendation: fix now
Was: 1-b18s.2
Response: fixed in c529a895277aa78e7583ec459f09041665ea5661
Now: fixed

Verified in `beat-start.png` on both 4K and Fold, in `check:beats` (first, middle, and last unwritten beats started from the foot of the viewport), and in Chrome probes. `lineOf` places the beat header above the empty paragraph and `.beat-ghost` directly on it, and `scrollIntoView({ block: "nearest" })` keeps the line inside the Fold viewport.

## Finding 3: Important: Agent edit marks drift off their paragraph and stay visible when beats fold
Recommendation: fix now
Was: 1-b18s.3
Response: fixed in 498375b3044425caf575c658a15fb3df4bb08f3d
Now: fixed

Verified in `beat-mark.png`, `beat-mark-above-folded.png`, and `beat-mark-folded.png` on both 4K and Fold, in `check:beats`, and in Chrome probes across folding/unfolding, header growth, pill wrapping, notices, view switches, Co-author toggling, `MarkCard` open, and widths `3840`, `1000`, `960`, `959`, and `875`.
