-- Used when STORAGE_DRIVER=postgres (hosts with no persistent disk, e.g. Render free tier).
CREATE TABLE media_blobs (
  storage_key  text PRIMARY KEY,
  data         bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
