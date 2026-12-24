-- Every synced world, in one database (docs/rebuild/sync.md). `src/worker/worlds.ts`
-- is the only code that writes here.

CREATE TABLE worlds (
  -- Made by the server. A device's own ID for the world never gets here.
  world TEXT PRIMARY KEY NOT NULL,
  -- The person who made it, from `people`. Never an email address.
  owner TEXT NOT NULL,
  -- Made by the device, so that asking twice makes one world.
  token TEXT NOT NULL,
  name TEXT NOT NULL,
  -- The newest push; 0 before the first.
  rev INTEGER NOT NULL,
  -- The revision the first upload ended at; null until it has. No device but
  -- the uploading one is told of the world before that.
  finished INTEGER,
  created_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL,
  UNIQUE (owner, token)
);

-- The log's order: revision `rev` is one device's entries `first` to `last`.
CREATE TABLE pushes (
  world TEXT NOT NULL,
  -- NOT NULL is what refuses a push: see `push` in src/worker/worlds.ts.
  rev INTEGER NOT NULL,
  device TEXT NOT NULL,
  first INTEGER NOT NULL,
  last INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (world, rev)
);
CREATE UNIQUE INDEX pushes_by_device ON pushes (world, device, last);

-- What a push brought, compressed. The server never opens it. Longer than one
-- row can be, it is split: join `body` in the order of `part`.
CREATE TABLE bundles (
  world TEXT NOT NULL,
  rev INTEGER NOT NULL,
  part INTEGER NOT NULL,
  size INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (world, rev, part)
);

-- The world as the newest push left it: each record's plain JSON, split in the
-- same way when it is too long for one row. A deleted record keeps what it last
-- said, so whoever reads the world has to leave out the rows marked `deleted`.
CREATE TABLE records (
  world TEXT NOT NULL,
  version TEXT NOT NULL,
  collection TEXT NOT NULL,
  key TEXT NOT NULL,
  part INTEGER NOT NULL,
  -- The push that last wrote the record.
  rev INTEGER NOT NULL,
  -- 1 when the record is deleted, on each of its rows.
  deleted INTEGER NOT NULL,
  size INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (world, version, collection, key, part)
);
