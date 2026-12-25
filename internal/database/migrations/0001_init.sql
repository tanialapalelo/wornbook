CREATE TABLE users (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE items (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       text NOT NULL,
    type       text NOT NULL CHECK (type IN ('atasan', 'bawahan', 'terusan', 'luaran', 'sepatu')),
    color      text NOT NULL DEFAULT '',
    occasions  text[] NOT NULL DEFAULT '{}' CHECK (occasions <@ ARRAY['kantor', 'santai', 'kondangan']),
    fit        text NOT NULL CHECK (fit IN ('muat', 'sempit', 'longgar')),
    sample     boolean NOT NULL DEFAULT false,
    width      integer NOT NULL,
    height     integer NOT NULL,
    image      bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, user_id)
);
CREATE INDEX items_user ON items (user_id);

-- One planned outfit per weekday (0 = Monday). The composite key makes it
-- impossible to plan another user's clothes, whatever the code above does.
CREATE TABLE outfit_items (
    user_id bigint NOT NULL,
    day     smallint NOT NULL CHECK (day BETWEEN 0 AND 4),
    item_id bigint NOT NULL,
    PRIMARY KEY (user_id, day, item_id),
    FOREIGN KEY (item_id, user_id) REFERENCES items (id, user_id) ON DELETE CASCADE
);
CREATE INDEX outfit_items_item ON outfit_items (item_id, user_id);

-- The photo used for "coba di saya", at most one per user.
CREATE TABLE body_photos (
    user_id bigint PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    id      bigint GENERATED ALWAYS AS IDENTITY,
    image   bytea NOT NULL
);

-- Generated pictures. They hang off the body photo, so removing or replacing
-- it removes every picture made from it.
CREATE TABLE tryons (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES body_photos (user_id) ON DELETE CASCADE,
    outfit     text NOT NULL,
    image      bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, outfit)
);

-- Paid AI calls per user per day, for the daily caps.
CREATE TABLE ai_usage (
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day     date NOT NULL,
    kind    text NOT NULL CHECK (kind IN ('tag', 'tryon')),
    calls   integer NOT NULL,
    PRIMARY KEY (user_id, day, kind)
);
CREATE INDEX ai_usage_day ON ai_usage (day, kind);
