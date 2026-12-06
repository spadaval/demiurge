---
schema: atelier.review
schema_version: 3
round: 1
commit: 603870d9a08121d07a611cb6e0044e7ba219a74c
reviewers:
- thread:delegated-task:command%3Amcp%3A8fe34df6-e390-498e-b6b2-75661ff27665%3Adelegate-task%3A1d9d3bb2-abab-4448-829f-de89b0ca44f0
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-06T17:20:29.824481332Z
---

## Summary

Complexity: medium. This is one document, but it sets the contract for several independent workspace, Talk and generation implementations.

Value: high. The mission needs this contract to retire the One Page Rule without losing Night Edition's craft rules.

Risk of merging: low. It changes no running code or stored data, and a document correction is cheap to undo.

I reviewed `git diff master...603870d9a08121d07a611cb6e0044e7ba219a74c`, read the complete amended `DESIGN.md`, and compared it with the mission's settled shaping brief, `design.md`, Outcome, dependent items and plan-review responses. I also checked the World ontology settlement, existing sheet CSS and Talk scopes where the amendment depends on them. Only `DESIGN.md` and this item's record changed. The required layout, sidebar, Talk, inline Generate/Prompt, Layers, Settings and zero-noise sections are present, and the named craft rules are retained. The pane-width-only gloss reservation correctly follows the revised mission contract rather than the superseded reclaim-on-toggle proposal. The overall value warrants the change; there is no smaller change that establishes the requested contract.

I ran `cd app && bun run check`: type checking and Biome passed, and all 1,789 tests passed with zero failures. `git diff --check master...603870d9a08121d07a611cb6e0044e7ba219a74c` passed. This is a specification review, not proof of the future UI: no app implementation changed, so I did not run a browser or report the future split-pane and inline-control geometry as measured. Updating the layer measurement harness remains assigned to the downstream implementation items.

## Finding 1: Important: Merge saved pane groups when their minimum widths no longer fit
Recommendation: fix now

`DESIGN.md:282` requires every pane to remain at least 420px wide, while lines 284 and 295 preserve the split layout and restore it above 860px. The only automatic merge rule is the viewport threshold at line 295. These instructions leave an ordinary resize or reload unable to fit the saved layout. For example, three panes fit in a 1920px viewport with the 300px sidebar, but at 1440px the main area is 1140px and three minimum panes plus their dividers require 1262px. The window is still well above 860px. Likewise, the unconditional minimum would make a single pane wider than a 390px phone.

Accepted fix, verifiable from the `DESIGN.md` diff alone: state that the 420px minimum constrains multi-pane layouts and user splits, while a single pane can shrink to the available viewport. When the main area cannot fit all saved panes plus dividers at that minimum, temporarily merge their tabs into one group using the existing narrow-layout ordering and active-tab rule, preserve the saved split arrangement, and restore it only when the main area can fit every saved pane. Keep the mandatory single-pane fallback at `≤860px`. This resolves the conflict for window resizing, sidebar expansion and reload without changing the item's Goal, Done when or Scope.

## Finding 2: Useful: Give rightmost panes a destination for side-opening actions
Recommendation: defer

`DESIGN.md:309` and `DESIGN.md:449` direct references and Talk into the pane to the right, but only describe creating that destination when there is exactly one pane. In an existing two-pane layout, clicking Talk in the rightmost pane has no right-hand destination; a further split may also be disallowed by the minimum width. Before wiring these actions, define a shared destination rule for this case, including a same-pane fallback when another pane cannot fit. The core split-pane and Talk requirements are otherwise established, so this detail need not hold up the design amendment.

## Finding 3: Useful: Keep generic Speakers indicators neutral under the Paired Tint Rule
Recommendation: defer

`DESIGN.md:347` gives the collapsed Layers button a `say-0` dot for the Speakers layer, without a speaker's name. Lines 227, 241 and 243 reserve speaker tints for particular speakers and require a name alongside each tint. A collapsed label of "Layers · 1" cannot supply that name. The old Layer Toggles specification already used `say-0` as a generic underline, so this is a carried inconsistency rather than a reason to block the amendment; the new dot repeats it. A neutral indicator for the Speakers layer, with named colored swatches confined to the popover's speaker list and margin cues, would make the components agree with the rules the item preserves.
