-- Occasions are no longer three fixed words: everyone names their own.
ALTER TABLE items DROP CONSTRAINT items_occasions_check;
ALTER TABLE items ADD CONSTRAINT items_occasions_check CHECK (cardinality(occasions) <= 12);
