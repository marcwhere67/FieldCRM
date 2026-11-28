-- ============================================================
-- Per-document service/billing address for quotes + invoices
-- ============================================================
-- Lets a quote or invoice use a different address than the client's default
-- (multiple properties / one-off addresses). `service_address` is a denormalised
-- jsonb snapshot ({label,line1,line2,suburb,state,postcode}); NULL = use the
-- client's default (contact) address. `property_id` links to a saved property
-- when the chosen address came from — or was saved as — one.
-- Non-destructive: all IF NOT EXISTS; no existing row changes.

-- quotes already has property_id (schema.sql); add the snapshot column.
ALTER TABLE quotes
  ADD COLUMN IF NOT EXISTS service_address jsonb;

-- invoices had neither a property link nor an address; add both.
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS property_id uuid REFERENCES properties(id),
  ADD COLUMN IF NOT EXISTS service_address jsonb;

-- ------------------------------------------------------------
-- ROLLBACK (only if you need to undo):
-- ALTER TABLE quotes   DROP COLUMN IF EXISTS service_address;
-- ALTER TABLE invoices DROP COLUMN IF EXISTS service_address;
-- ALTER TABLE invoices DROP COLUMN IF EXISTS property_id;
-- ------------------------------------------------------------
