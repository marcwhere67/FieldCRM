-- Internal photos attached to quotes (crew/office reference, never shown to client).
-- Stored as a JSONB array of {path, name, uploaded_at} objects.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS internal_photos jsonb DEFAULT '[]'::jsonb;
