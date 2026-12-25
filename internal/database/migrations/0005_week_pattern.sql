-- What each weekday is usually for, Monday first. '' is anything, '-' is a day
-- that needs no outfit.
ALTER TABLE users ADD COLUMN usual_week text[] NOT NULL
    DEFAULT '{kantor,kantor,kantor,kantor,kantor,santai,santai}' CHECK (cardinality(usual_week) = 7);

-- What one date is for, when it was chosen for that date or saved with its
-- outfit. Every other date follows the usual week.
CREATE TABLE day_occasions (
    user_id  bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day      date NOT NULL,
    occasion text NOT NULL,
    PRIMARY KEY (user_id, day)
);

-- Until now every day opened with the office clothes. Saying so keeps saved
-- outfits as they are when the usual week changes.
INSERT INTO day_occasions (user_id, day, occasion) SELECT DISTINCT user_id, day, 'kantor' FROM outfit_pieces;
