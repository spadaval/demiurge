---
schema: atelier.item
schema_version: 3
id: worldcrafter-q2z9
title: Migrate ?demo seed and docs (PRODUCT.md, story-model.md) to the unified World/Story model
status: building
mission: worldcrafter-ux8o
labels:
- docs
- demo
priority: medium
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
- worldcrafter-v21q
- worldcrafter-okua
implementers:
- thread:delegated-task:command%3Amcp%3Aeae8fa7f-1645-4a6b-9aee-0a7f334d7bc8%3Adelegate-task%3A678423ef-35f4-45d6-b2ef-da659473b913
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.457174648Z
---

## Goal

Bring `?demo` (`app/src/demo/ninefold.ts`) and the product/model documentation (`PRODUCT.md`, `docs/rebuild/story-model.md`) onto the unified World Wiki + Story model so `?demo` exercises the exact same real-world code paths (starter folders, Wiki articles + Infoboxes, unified `Story.scenes` without legacy `runOutlineCommand` / `worldEntries`).

Owed to the Outcome: zero divergence between `?demo` and real worlds, and accurate docs reflecting the Diegetic (World) vs. Narrative (Story) split.

## Done when

- [ ] `app/src/demo/ninefold.ts` seeds starter folders, Wiki articles, and unified bible scenes without calling legacy `runOutlineCommand` or creating legacy `worldEntries`.
- [ ] `PRODUCT.md` and `docs/rebuild/story-model.md` document the World (Diegetic Wiki + Infobox) vs. Story (Narrative telling) boundary and retire the undecided note at `PRODUCT.md:68`.
- [ ] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Once `worldcrafter-okua` and `worldcrafter-v21q` have landed, nothing in the app should read the legacy `worldIndex` service (`app/src/app/services.ts`, `app/src/app/hooks.tsx`). Remove it here if so; keep the storage readers the migration uses.

## Scope

In: `app/src/demo/ninefold.ts`, `PRODUCT.md`, `docs/rebuild/story-model.md`, and demo tests. Out: deleting unused legacy storage migration readers (kept for backward-compatible loading of old backups).
