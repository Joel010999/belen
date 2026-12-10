-- Additive, idempotent migration for SILCAR:
-- Adds independent "Trabajo terminado en Refiladora" field on TechnicalSpec
-- (values: 'De pie' | 'De cabeza' | NULL) without coupling to Refiladora's own exit fields.
-- Must be executed inside a transaction with SET LOCAL search_path TO "<target_schema>".

ALTER TABLE "TechnicalSpec"
  ADD COLUMN IF NOT EXISTS "printingRefiladoFinished" TEXT;
