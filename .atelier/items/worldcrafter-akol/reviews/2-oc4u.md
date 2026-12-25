---
schema: atelier.review
schema_version: 3
round: 2
commit: 33bdb88c75045f1087547d433d909f1b40dfd0e5
reviewers:
- thread:delegated-task:command%3Amcp%3Ac2542955-2a0f-47da-a2d0-232baaefbb47%3Adelegate-task%3A7e10b4c7-bae8-46b7-96cd-8787890bf060
model: null
verdict: approve
created_at: 2026-12-25T01:13:16.225Z
---

## Summary

The round 1 bug is fixed, and I found nothing new that should hold the merge.

**What I checked**
- Read the whole diff again, with most care for `bd0a3881`. The form keeps its request for the caret until its first field really has it. Opening the panel draws `Citations` again, so the second try comes once the field can be seen.
- `bun run build` and the full `bun run check` pass (5,730 tests).
- All nine article and links shots pass at 3840x2160 and at 768x852 with `--touch`. I looked at `article-cite` on the large window, and at `links-cite-again` and `article-link-scene` on the small one.
- The new shot `links-cite-again` catches the bug: run against a build of round 1's commit, it fails with "the caret stayed in the prose".
- Sent typed text through headless Chrome after each of these, on the demo world. It went into the citation form every time, and the prose did not change:
  - On a scene, at 1440x900: Cite, close the panel, select other words, Cite. I tried it with an empty form, with a title already typed, closing with Escape, and with Check scene opened in place of closing. The first two also pass at 768x852. On round 1's build those two still change the prose.
  - On a scene, Cite again while the panel is open.
  - On a scene, moving to "Page or quote" after the second Cite. The caret stays there and is not pulled back.
  - On an article, at 1440x900 and 768x852: Cite twice keeps the first unsaved citation, and leaving for the home page and pressing its way back returns to the title field with the text kept.

**What I did not check**
- A real touch device, or a read-only tab in a browser. The tests cover the read-only article.
- Linking and unlinking scenes by hand again. That code has not changed since round 1, which tried it, and its tests pass.

## Finding 1: Critical: On a scene, Cite with the Links panel closed leaves the caret in the prose, so typing replaces the selected words
Recommendation: fix now
Was: 1-utgy.1
Response: fixed in bd0a38819b1db6d4e411e28d203a007d633b764a
Now: fixed
