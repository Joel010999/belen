-- ====================================================================
-- SILCAR — MIGRACIÓN ADITIVA: TINTAS EN PRODUCCIÓN + KG EN REFILADORA Y CONFECCIÓN
-- Operación 100% aditiva y no destructiva (compatible con registros históricos).
-- Ejecutar con search_path apuntando al esquema objetivo (silcar_qa_audit en QA;
-- silcar en producción únicamente tras autorización expresa).
-- NO modifica migration_lock.toml ni ningún otro esquema.
-- ====================================================================

-- 1. Tabla independiente de tintas utilizadas por etapa productiva
CREATE TABLE IF NOT EXISTS "ProcessInkUsage" (
    "id" SERIAL NOT NULL,
    "processId" INTEGER NOT NULL,
    "brand" TEXT NOT NULL,
    "inkType" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'kg',
    "lotNumber" TEXT,
    "observations" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessInkUsage_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.conname = 'ProcessInkUsage_processId_fkey'
      AND n.nspname = current_schema()
  ) THEN
    ALTER TABLE "ProcessInkUsage"
      ADD CONSTRAINT "ProcessInkUsage_processId_fkey"
      FOREIGN KEY ("processId") REFERENCES "ProductionProcess"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "ProcessInkUsage_processId_idx" ON "ProcessInkUsage"("processId");

-- 2. Campo KG de producción en Refiladora (nullable para compatibilidad histórica)
ALTER TABLE "ProcessRefilado"
  ADD COLUMN IF NOT EXISTS "producedKg" DOUBLE PRECISION;

-- 3. Campo KG de producción en Confección (nullable para compatibilidad histórica)
ALTER TABLE "ProcessConfeccion"
  ADD COLUMN IF NOT EXISTS "producedKg" DOUBLE PRECISION;
