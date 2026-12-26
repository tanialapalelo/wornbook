-- In the wash: owned, but not offered.
ALTER TABLE items ADD COLUMN washing boolean NOT NULL DEFAULT false;

-- Outfits to wear again. The composite keys keep every piece the user's own.
CREATE TABLE favourites (
    id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    UNIQUE (id, user_id)
);
CREATE INDEX favourites_user ON favourites (user_id);
CREATE TABLE favourite_pieces (
    favourite_id bigint NOT NULL,
    user_id      bigint NOT NULL,
    item_id      bigint NOT NULL,
    PRIMARY KEY (favourite_id, item_id),
    FOREIGN KEY (favourite_id, user_id) REFERENCES favourites (id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (item_id, user_id) REFERENCES items (id, user_id) ON DELETE CASCADE
);
CREATE INDEX favourite_pieces_item ON favourite_pieces (item_id, user_id);

-- What was written about a day, and its photo.
CREATE TABLE day_notes (
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day     date NOT NULL,
    note    text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
    photo   bytea,
    PRIMARY KEY (user_id, day)
);

-- Where the weather is for, about a kilometre precise. No place, no weather.
ALTER TABLE users
    ADD COLUMN place     text NOT NULL DEFAULT '',
    ADD COLUMN latitude  double precision NOT NULL DEFAULT 0,
    ADD COLUMN longitude double precision NOT NULL DEFAULT 0;
