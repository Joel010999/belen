-- ====================================================================
-- SILCAR — MIGRACIÓN: COLOR IDENTIFICADOR POR USUARIO
-- Esquema aislado: "silcar" (aditiva, no destructiva)
-- ====================================================================

ALTER TABLE "silcar"."User"
ADD COLUMN IF NOT EXISTS "badgeColor" TEXT;

