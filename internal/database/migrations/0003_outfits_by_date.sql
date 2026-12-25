-- Outfits belong to a date instead of a weekday, so nothing is overwritten by
-- the next week. When a garment is deleted its row stays, with only the name.
CREATE TABLE outfit_pieces (
    id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day     date NOT NULL,
    item_id bigint,
    name    text, -- filled in when the garment is deleted
    UNIQUE (user_id, day, item_id),
    FOREIGN KEY (item_id, user_id) REFERENCES items (id, user_id) ON DELETE SET NULL (item_id)
);
CREATE INDEX outfit_pieces_item ON outfit_pieces (item_id, user_id);

-- The one plan there was is for this week; in the weekend for the next.
INSERT INTO outfit_pieces (user_id, day, item_id)
SELECT user_id, date_trunc('week', current_date + 2)::date + day, item_id FROM outfit_items;
DROP TABLE outfit_items;
