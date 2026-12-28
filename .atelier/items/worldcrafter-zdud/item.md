---
schema: atelier.item
schema_version: 3
id: worldcrafter-zdud
title: Wire typed beats and reliesOn into worldStateAt, sceneCheck, contradictions, trace, and Co-author tools
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-10u4
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:45.825Z
---

## Goal

Connect first-class typed `Beat` records and `Scene.reliesOn` into the full story-state, epistemic, contradiction, tracing, drafting, and Co-author layers so beats actively drive the executable spec rather than sitting beside it as inert text.

See [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1 and 4.

Owes mission criterion 3:
- Introduce `effectiveSceneLinks(story, scene)` rolling up each scene's direct links and its ordered beats' typed links (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`), and consume it across `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `queries.ts`, and `layers/bible.ts`.
- Extend `app/src/story/contradictions.ts` to detect:
  - Intra-scene beat order inversions (chronology inversion across ordered beats' `depicts`, or `paysOff`/`reliesOn` appearing in a beat before the beat that first `plants`/`reveals` it).
  - Unmet `Scene.reliesOn` / `Beat.reliesOn` prerequisites (neither established prior in telling order nor holding at opening in story time).
- Upgrade `app/src/story/trace.ts` so changes to any record linked to a beat produce surgical suspects naming that beat (and its anchored prose blocks when available) ahead of heuristic keyword matches.
- Update `beat-drafting.ts`, `beat-telling.tsx`, and `writing-work.ts` to read/write `storyRecords` beats (including typed links in beat drafting briefs so drafting respects beat-level `reveals`/`withholds`/`pressures` without breaking bidirectional prose-to-beat sync).
- Expose `beats`, `Event.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` in Co-author `write`, `read`, `search`, and `check` (using `compactWriteSchema()` compact signatures so prompt + tool schema stays `<= 16,500` chars).

## Ready for review

- [ ] `effectiveSceneLinks` rolls beat-level typed links in beat order into `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `queries.ts`, and `layers/bible.ts`, with tests proving beat-level `reveals`/`withholds`/`depicts`/`plants`/`paysOff` affect reader order, dramatic irony, and spoiler hiding identically to scene-level links.
- [ ] `storyContradictions` catches intra-scene beat chronology/reveal inversions and unmet `reliesOn` prerequisites on both scenes and beats, without flagging plain-text beats that declare no typed links.
- [ ] `trace` reports exact affected beats (and anchored paragraphs when document blocks/anchors are provided) when a linked record changes.
- [ ] `beat-drafting.ts` and `beat-telling.tsx` work seamlessly over `storyRecords` beats, passing typed beat commitments into beat drafting prompts while preserving existing prose-to-beat sync and undo behavior.
- [ ] Co-author `write`, `read`, `search`, and `check` handle `beats`, `Event.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory`; `asWritten` round-trip tests pass; and total prompt + tool schema overhead stays `<= 16,500` chars.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Engine roll-up (`learning`, `scene-check`, `world-state`, `scene-evidence`, `layers/bible`), `contradictions`, `trace`, `beat-drafting`/`beat-telling`, and Co-author tools (`write-schema`, `write`, `reading`, `as-written`, `co-author-tools`).
Out: Inline Notion-style Plate editor UI (`worldcrafter-vrfy`), `StoryRule` (`worldcrafter-dgiq`), pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation (`worldcrafter-cwqk`).
