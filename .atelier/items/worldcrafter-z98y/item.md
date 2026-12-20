---
schema: atelier.item
schema_version: 3
id: worldcrafter-z98y
title: Start a character or article on its sheet in the chosen folder
status: building
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-m0mw
- worldcrafter-3oqu
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A5f44300c-3e55-4692-8fd3-a5e209f212e7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:50:39.775Z
---

## Goal

Let a writer start a character or Wiki article with one action and type immediately in its title.

## Done when

- [ ] Replace the Cast character form and sidebar article form at all entry points, including World home and folder collections. Keep each existing kind reachable. Carry explicit kind, parent or root and inherited defaults. Verify repeated names and a moved or missing folder.
- [ ] Open one kept article sheet with its title selected. Keep a usable untitled record if the writer moves away. Test Enter, immediate typing, drawer closing, no focus theft after navigating away and split panes. Ordinary navigation must not select the title.
- [ ] Edit and clear the summary on the article sheet and verify its folder card. Preserve notes, authored aliases, tags, status, merge redirects and hidden links. Check a rejected save across tab changes.
- [ ] Verify no duplicate identity or orphaned prose under double activation, storage failure, stale reads, retry and reload. Reuse the held-refresh checks from worldcrafter-m0mw. Respect reader restrictions.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Use the Wiki commands, current article editor and title ownership. Keep unrelated event, question and contradiction forms. No automatic kind conversion or proposed AI edits.
