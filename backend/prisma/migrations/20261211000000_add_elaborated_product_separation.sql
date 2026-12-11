-- Additive, idempotent migration for SILCAR:
-- Separates Producto Elaborado (what is manufactured/delivered, e.g. Discos, Mangas)
-- from Material/Substrate (Product catalog roll + materialType + lamina),
-- preserving 100% of historical ProductionOrder/OrderProduct/CurrentStock/StockMovement FKs.
-- Must be executed inside a transaction with SET LOCAL search_path TO "<target_schema>".

ALTER TABLE "ProductionOrder"
  ADD COLUMN IF NOT EXISTS "elaboratedProduct" TEXT;

ALTER TABLE "OrderProduct"
  ADD COLUMN IF NOT EXISTS "elaboratedProduct" TEXT;
