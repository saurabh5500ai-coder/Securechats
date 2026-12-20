-- Core schema. gen_random_uuid() is built in from PostgreSQL 13.

CREATE TABLE organisations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE media_objects (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid,
  kind           text NOT NULL CHECK (kind IN ('message', 'avatar', 'group_avatar')),
  storage_key    text NOT NULL UNIQUE,
  mime           text NOT NULL,
  size_bytes     bigint NOT NULL,
  original_name  text,
  duration_ms    integer,
  attached       boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          text NOT NULL,
  phone              text NOT NULL UNIQUE,
  designation        text,
  avatar_media_id    uuid REFERENCES media_objects(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  pin_hash           text NOT NULL,
  pin_is_temporary   boolean NOT NULL DEFAULT true,
  failed_attempts    integer NOT NULL DEFAULT 0,
  locked_until       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE media_objects
  ADD CONSTRAINT media_owner_fk FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE user_organisations (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id   uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, org_id)
);
CREATE INDEX user_organisations_org_idx ON user_organisations(org_id);

CREATE TABLE devices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  secret_hash   text NOT NULL,
  platform      text,
  push_token    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);
CREATE INDEX devices_user_idx ON devices(user_id);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id   uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  scope       text NOT NULL CHECK (scope IN ('full', 'pin_change')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE admin_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);

CREATE TABLE admin_state (
  id               integer PRIMARY KEY CHECK (id = 1),
  failed_attempts  integer NOT NULL DEFAULT 0,
  locked_until     timestamptz
);
INSERT INTO admin_state (id) VALUES (1);

CREATE TABLE conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type             text NOT NULL CHECK (type IN ('direct', 'group')),
  name             text,
  avatar_media_id  uuid REFERENCES media_objects(id) ON DELETE SET NULL,
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  expiry_mode      text NOT NULL DEFAULT '24h' CHECK (expiry_mode IN ('24h', 'seen', '1w', 'lifetime')),
  direct_key       text UNIQUE,
  disabled         boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE conversation_members (
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role             text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at        timestamptz NOT NULL DEFAULT now(),
  last_read_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user_idx ON conversation_members(user_id);

CREATE TABLE messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  type             text NOT NULL CHECK (type IN ('text', 'image', 'video', 'audio', 'file', 'system')),
  body             text,
  media_id         uuid REFERENCES media_objects(id) ON DELETE SET NULL,
  expiry_mode      text NOT NULL CHECK (expiry_mode IN ('24h', 'seen', '1w', 'lifetime')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz
);
CREATE INDEX messages_conversation_idx ON messages(conversation_id, created_at DESC);
CREATE INDEX messages_expires_idx ON messages(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX messages_media_idx ON messages(media_id) WHERE media_id IS NOT NULL;

-- Tracks who still has to see an "immediately after seen" message.
CREATE TABLE message_views (
  message_id  uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seen_at     timestamptz,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX message_views_user_idx ON message_views(user_id);

-- Security/audit log. Never contains message content, PINs or tokens.
CREATE TABLE audit_events (
  id        bigserial PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  actor     text NOT NULL,
  event     text NOT NULL,
  subject   text,
  meta      jsonb
);
CREATE INDEX audit_events_at_idx ON audit_events(at DESC);
