---
schema: atelier.review
schema_version: 3
round: 1
commit: 9b4b58948929caad54b2be4e11f87e7dabc39b88
reviewers:
- thread:delegated-task:command%3Amcp%3Ac2542955-2a0f-47da-a2d0-232baaefbb47%3Adelegate-task%3A3d8701de-d931-4c3a-80fb-32741a00e97a
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-25T01:06:33.544Z
---

## Summary

**Size**
- Complexity: medium. Citations move into a part shared by two hosts, and an article's page gains a second reader of its open session.
- Value: high. It is the outcome Sumeet asked for, on a page in daily use.
- Risk of merging it: medium. Most failures would show, but the one below replaces the writer's prose with what they meant for a form.

The article side does what the item says. One Done when line does not hold: "A scene's Links panel is as it was."

**What I checked**
- Read the whole diff, and compared the new `citations.tsx` and `sources.tsx` with `sources.tsx` on `master`.
- `bun run build` and `bun run check:fast` (types, lint and all tests) pass.
- 19 shots (article, links, write, history and world pages) pass at 3840x2160 and at 768x852 with `--touch`. I looked at `article-cite` and `article-link-scene` at both sizes. The form is in view and the caret is in its first field.
- In headless Chrome on the demo's Ardelia article:
  - Selecting words shows Rewrite and Cite, 8px under them. The bar has only History, and Write appears as pending once its form holds text.
  - A second Cite while a citation is unsaved keeps the first and puts the caret back in it.
  - The unsaved citation is listed under Unfinished on the home page, and Return leads back to its title field with the text kept.
  - Linking a scene in a second role adds the role, and Unlink removes both.
- With a throwaway test: undoing the recorded changes brings back both roles after an unlink, and takes out both links. Each role is its own change in Versions, so an unlink of two roles takes two undos.
- Mentions are now worked out on every change to an article's text. That took about 5 ms with 200 articles and 3,000 words, so I raise nothing.
- Ran the same scene probe on a build of `master`, for the finding below.

I did not try a real touch device or a read-only tab in a browser. The new test covers the read-only page.

## Finding 1: Critical: On a scene, Cite with the Links panel closed leaves the caret in the prose, so typing replaces the selected words

Recommendation: fix now

This breaks "A scene's Links panel is as it was." It happens whenever a citation form was left open in a panel that has since been closed, whether or not anything was typed in it.

To reproduce, on the demo's first scene:
1. Select words and press Cite. The form opens with the caret in Source.
2. Press the panel's Close.
3. Select other words and press Cite. The panel opens, but focus stays in the prose with the words still selected.
4. Type a character.

In headless Chrome, typing "Q" at step 4 turned `"It knows what I did," Ardelia said.` into `"It Q said.` and left the Source field without it. On `master`, the same steps put the "Q" in Source. It fails the same way when the first citation has a title typed in it ("Tide" stayed "Tide", and the prose lost its words).

The cause is in the two effects in `app/src/app/citations.tsx`. `master` focused the field in a `requestAnimationFrame`, after the panel was shown. Now the first effect sets `toFocus`, and the second runs in the same pass. The form already exists, but its panel is still `hidden`, because `DocumentTools` opens it in its own effect, which runs after its child's. `focus()` on a hidden field does nothing, and `toFocus` has already been cleared, so nothing tries again.

Clear `toFocus` only once the field has the focus, or wait for the panel to be shown as `master` did. The tests pass because happy-dom lets a hidden field take focus, so cover this in a real browser: for example a shot like `links-cite` that cites, closes, cites again and throws unless the active element is the title field.
