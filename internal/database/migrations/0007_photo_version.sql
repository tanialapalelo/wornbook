-- Counts up when a photo is replaced: browsers keep a photo by its address for good.
ALTER TABLE items ADD COLUMN photo integer NOT NULL DEFAULT 0;
