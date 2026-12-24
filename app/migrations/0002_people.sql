-- Whose the synced worlds are (docs/rebuild/sync.md, "Accounts").
-- `src/worker/people.ts` is the only code that writes here.

-- One person. The ID is made by the server and never changes; everything that
-- belongs to somebody names it, as `worlds.owner` does.
CREATE TABLE people (
  person TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL
);

-- Which person an email address signs in as. Someone whose address changes has
-- this row changed, and keeps everything.
CREATE TABLE sign_ins (
  -- In lower case, from the Cloudflare Access token.
  email TEXT PRIMARY KEY NOT NULL,
  person TEXT NOT NULL REFERENCES people (person)
);
CREATE INDEX sign_ins_by_person ON sign_ins (person);
