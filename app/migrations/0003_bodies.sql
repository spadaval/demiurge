-- Stored requests and agent sessions (docs/rebuild/sync.md, "Requests and
-- sessions"). Their bodies are in the bucket bound as REQUESTS, and this is the
-- list of them. `src/worker/bodies.ts` is the only code that writes here.

CREATE TABLE bodies (
  world TEXT NOT NULL,
  collection TEXT NOT NULL,
  key TEXT NOT NULL,
  -- Who sent it. A device writes only under its own ID, so no two ever write
  -- the same body.
  device TEXT NOT NULL,
  -- Compressed, in bytes.
  size INTEGER NOT NULL,
  -- The world's newest push when it was sent. The entry that names the body is
  -- in that push or an earlier one.
  rev INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (world, collection, key, device)
) WITHOUT ROWID;

-- What a device is called, to say where a body is that hasn't been sent.
CREATE TABLE devices (
  world TEXT NOT NULL,
  device TEXT NOT NULL,
  -- Its browser and system, such as "Chrome on Android".
  name TEXT NOT NULL,
  PRIMARY KEY (world, device)
) WITHOUT ROWID;
