---
schema: atelier.review
schema_version: 3
round: 1
commit: 33e955c8b94753aa6b5a6777f296eceba7469226
reviewers:
- thread:delegated-task:command%3Amcp%3Ae2cadc92-acbe-49de-8a6f-4eeec8d22dcf%3Adelegate-task%3A8a037293-eb70-4b22-94d2-daa72fe1c99d
model: null
verdict: approve
created_at: 2026-12-20T00:54:25.226Z
---

## Summary

- **Complexity:** low — one provider preset addition and three localized prompt-ordering changes with no new state or subsystem.
- **Value:** high — delivers one-key NanoGPT setup across all three roles and removes avoidable early prefix breaks in Writing, Brainstorm, and Bookkeeping.
- **Risk of merging it:** low — changes stay within preset fields, scene packet word-count formatting, mention-card rendering (with a budget fallback), and bookkeeping prompt layout, and are straightforward to revert.

The value outweighs the small cost; no shrinking is needed.

### What I checked
- Read the full diff (`git diff master...33e955c8b94753aa6b5a6777f296eceba7469226`) and inspected surrounding code in `app/src/app/provider-fields.tsx`, `app/src/app/model-settings.tsx`, `app/src/generate/profile.ts`, `app/src/generate/providers.ts`, `app/src/llm/client.ts`, `app/src/context/builder.ts`, `app/src/context/gather.ts`, `app/src/agent/context.ts`, `app/src/story/stored-prose.ts`, `app/src/agent/bookkeeping.ts`, `app/src/agent/bookkeeping-transport.ts`, `app/src/agent/runner.ts`, and `app/src/talk/talk.ts`.
- Verified the NanoGPT preset (`https://api.nano-gpt.com/api/v1`, `kind: "generic"`, `proxied: false`, model `deepseek/deepseek-v4.1-flash-1214-uncensored`, Auto routing with no `provider` body field), `required` key handling when direct vs. proxied, clearing the key on server change, role assignment, and per-role overrides.
- Traced `builder.ts` card selection and mention sorting to confirm recency still determines budget selection, `breakdown.cards` keeps priority order, pins and scene-linked articles remain ahead of mentions, raw completion still ends with the story window, and custom-measure overflow falls back to selection order with matching `budget.used`.
- Verified `storedProse` / `buildContextPacket` omit the saved word count only for scene packets with `prose: false` (Writing/Brainstorm), leaving planner/Talk packets and unreadable-document diagnostics intact.
- Ran `bun run check` from `app/`: `tsc --noEmit`, `biome check` (326 files), and `bun test` (2,159 pass, 0 fail across 113 files) all succeeded.
- Independently reproduced the bookkeeping prefix byte counts on the synthetic fixture (`1,669` bytes on prose append; `1,359` bytes when switching from a scene to an article), matching the report exactly.

### What I could not check
- Live NanoGPT API availability, model ID resolution, browser CORS headers, actual upstream prompt-cache hit rates, and billing/costs (out of scope per the item's mocked-HTTP / no-paid-requests rule).

No findings.
