---
schema: atelier.review
schema_version: 3
round: 1
commit: 91293db5575b53dbc054c8980264ce2b2f1d57ce
reviewers:
- thread:delegated-task:command%3Amcp%3Aa7e27132-540d-4add-8839-eaa47dc9dad7%3Adelegate-task%3Afb43281e-078d-411a-bf5f-ad1cd4d3bc75
model: null
verdict: approve
created_at: 2026-12-21T10:24:28.181Z
---

## Summary

Reviewed the full diff `master...91293db5575b53dbc054c8980264ce2b2f1d57ce` across `app/src/app/` (`rail.tsx`, `shell.tsx`, `topics.tsx`, `inspector.tsx`, `router.tsx`, `tab-routes.ts`, `talk.ts`, `world-home-page.tsx`, `styles.css`, and the updated app/style tests), `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/talk-pages.md`, and `.atelier/items/worldcrafter-owhi/item.md`, plus surrounding callers in `app/src/app/anchored-talk.tsx`, `app/src/app/scratchpad.tsx`, `app/src/app/work-guards.ts`, `app/src/app/view-icons.tsx`, `app/src/talk/inbox.ts`, and `slate-react`'s focus/selection restoration path.

Verified locally:
- `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` passed `tsc --noEmit`, `biome check` (407 files), and all 3,163 tests across 143 files (0 failures).
- `git diff --check master...91293db5575b53dbc054c8980264ce2b2f1d57ce` and `atelier check` passed.
- Verified with `git grep` that no "village pump" copy remains in app code or docs, no callers remain for the removed `AppTalk.refreshNext`, and `bible.state` already supplies `activeStory` to `TalkPage` and `DiscussionLists`.
- Verified `slate-react`'s selection restoration checks `ReactEditor.isFocused(editor)` and that `outgoing.blur()` clears `IS_FOCUSED` before `workspace.commands.showTab(urlTab)` hands a shared editor to another pane.
- Ran a happy-dom reproduction against `SidebarFoot`, `createAppRouter`, and `preventDeparture`: confirmed empty auto-anchored Discussions drafts do not trigger `preventDeparture`, clicking `.foot-count` from `/talk?about=scene:any` navigates to `/talk`, and exposed Finding 1 on `.foot-count`'s `aria-current` state.

Could not check: real Chromium rendered layout and wrapping at 320/860/1400px, native Chromium Slate selection restoration and hash Back navigation (noted in the report as owned by the parent), physical touch targets, or live LLM providers.

### Size

- **Complexity:** medium — consolidates World Talk, Open topics, Closed topics, and World inbox into `TalkPage` while keeping legacy route/tab identities, adds `composerTab` and pane-gated autofocus in `topics.tsx`, and releases outgoing `contenteditable` focus before URL-driven tab switches in `shell.tsx`.
- **Value:** high — directly satisfies the mission outcome by unifying conversations under Discussions while keeping retained contradictions independent in Continuity and preserving legacy links, saved tabs, and split-pane Back navigation.
- **Risk of merging it:** low — navigation, label, and focus changes sit over existing identities and storage contracts; regressions would be visible and cheap to undo.

The value is well worth the complexity and risk, every Done when line holds, and the change is ready to merge; the one finding below is minor accessibility/keyboard polish that can be deferred.

## Finding 1: Useful: Sidebar count link marks Discussions current on subject Talk pages and duplicates the /talk tab stop

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 1adaa6a and verified in 2-l409. The Discussions link now includes its count and owns the single keyboard stop. Chromium confirmed one current link on Discussions and none on scene and Scratchpad pages.

In `app/src/app/rail.tsx:854-874`, the main `Discussions` link guards its current-page state with `search={{}}`, `activeOptions={{ exact: true }}`, and explicit `activeProps`/`inactiveProps`, whereas the adjacent `.foot-count` link was retargeted from `/inbox` to `/talk` without those guards:

```tsx
          <Link
            to="/talk"
            search={{}}
            activeOptions={{ exact: true }}
            className="foot-row"
            activeProps={{ "aria-current": current ? "page" : undefined }}
            inactiveProps={{ "aria-current": current ? "page" : undefined }}
          >
            <MessagesSquare size={17} aria-hidden="true" />
            Discussions
          </Link>
          {waiting > 0 && (
            <Link
              to="/talk"
              className="foot-count"
              aria-label={`Discussions, ${waiting} raised by model`}
            >
              · {waiting}
            </Link>
          )}
```

Reproduced in a happy-dom probe with one open model-raised topic (`waiting = 1`):
- On `/talk?about=scene:any`, `.foot-row` has `aria-current: null`, while `.foot-count` (`aria-label="Discussions, 1 raised by model"`) gets `aria-current="page"` from TanStack Router's default active matching, falsely announcing Discussions as the current page on every scene, chapter, article, record, or Scratchpad Talk page.
- On `/talk`, both `.foot-row` and `.foot-count` receive `aria-current="page"`, and keyboard users hit two consecutive Tab stops pointing to `/talk` (whereas on `/inbox`, `/topics`, and `/topics/closed`, only `.foot-row` has `aria-current="page"`).

Clicking `.foot-count` still navigates to `/talk` and visual styling is unaffected (`.foot-count` is not styled by `[aria-current="page"]`). In a follow-up cleanup, either fold the count into the single `Discussions` link (matching `Lenses` / `.inspect-count`) or pass `search={{}}`, `activeOptions={{ exact: true }}`, and `activeProps={{ "aria-current": undefined }}` on `.foot-count`.
