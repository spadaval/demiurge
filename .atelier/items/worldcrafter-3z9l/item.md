---
schema: atelier.item
schema_version: 3
id: worldcrafter-3z9l
title: Give each person an account of their own, with sign-in only on the cloud parts
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- ece3efc3-731f-47d9-b1eb-142faf87a1c6
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T01:04:15.731Z
---

## Goal

What is stored on the server should belong to a person, and nobody should need to sign in to write. Sumeet wants to share the app later, and asked for an account system on Cloudflare Access ("Okay. Implement this account system."), after agreeing two things: sign-in covers only the cloud parts, and a person is an ID of our own and not an email address. As planned until now, Access would have closed the whole site, and a world belonged to an email address.

## Ready for review

- [x] A world belongs to an ID the server makes. When a person's address changes, one row changes and they keep their worlds, and whoever gets the old address can't see them.
- [x] Several first requests at once from one address make one person.
- [x] The app and the demo load without signing in. Everything under `/api/` still refuses a request without a valid Access token.
- [x] Settings, Account shows who is signed in, signs in and comes back to the same page, and signs out. It saves first.
- [x] `/api/sign-in` goes back only to a page of this site.
- [x] Settings looks and works as before on a site without accounts, which today is every site. The demo never asks the server.
- [x] `docs/rebuild/sync.md` says how to set up Access for this, and warns that everyone let in can use the inference proxy's keys.
- [x] `bun run check`, `check:settings`, `check:undo` and `bun run shots` pass.

## Scope

- In: `app/migrations/`, `app/src/worker/`, `app/src/account/` (new), Settings, and the docs.
- Out: anything in the Cloudflare account. No database is bound and Access isn't set up, so this changes nothing on the live site. That is `worldcrafter-zcsu`, with Sumeet.
- Out: provider settings and keys in the account, and signing up without being on the list.

## Report

- `migrations/0001_worlds.sql` has a changed comment and no changed statement. It has never been applied to a database.
- `worlds.owner` holds the person's ID. The sync protocol and its client are as they were.
- A site without accounts answers `/api/account` with 503 or 404, and Settings then shows no Account. Being offline looks the same until the site has once said that it has accounts.
- Signing out uses Access's own address, which ends the session on every device. Access has no way to end only one.
- Checked: `bun run check` (5,274 tests), `check:settings`, `check:undo` and 127 shots at 1440x900. One CSS margin changed after them, looked at by hand at 390px.
- Tried in headless Chrome against the Worker's code with a stand-in for Access: signed out, in, back on the same page, out, and a Worker that isn't set up. Not tried against the real Access.
