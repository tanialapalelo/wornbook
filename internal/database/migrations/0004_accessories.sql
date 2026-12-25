-- Accessories are garments like the others: one of each kind in an outfit.
ALTER TABLE items DROP CONSTRAINT items_type_check;
ALTER TABLE items ADD CONSTRAINT items_type_check CHECK (type IN (
    'atasan', 'bawahan', 'terusan', 'luaran', 'sepatu',
    'tas', 'kerudung', 'perhiasan', 'topi', 'sabuk'));
