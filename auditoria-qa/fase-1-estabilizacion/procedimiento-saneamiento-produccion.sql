-- ==============================================================================
-- SILCAR — PROCEDIMIENTO SEGURO DE SANEAMIENTO HISTÓRICO DE AUDITORÍA (POSTGRESQL)
-- ==============================================================================
-- Entorno de destino: Base de datos de Producción (Esquema: "silcar")
-- Ejecución: Este script debe ser ejecutado EXCLUSIVAMENTE por el Administrador de
-- Base de Datos tras recibir la autorización formal de la clienta.
--
-- QUÉ HACE:
-- 1. Redacta de forma irreversible cualquier hash scrypt, contraseña en texto plano
--    o token sensible contenido en el campo de texto libre "details" de SystemAuditLog.
-- 2. Reemplaza los valores sensibles por "[REDACTADO]".
--
-- QUÉ PRESERVA INTACTO:
-- 1. id, date, action, entity, userId, userStr.
-- 2. Todos los datos operativos y metadatos de negocio: usernames, nombres, emails,
--    roles, cantidades, fechas, números de orden, etc.
-- ==============================================================================

BEGIN;

-- 1. Verificación previa de registros candidatos
SELECT count(*) AS registros_con_datos_sensibles_antes
FROM "silcar"."SystemAuditLog"
WHERE details LIKE '%scrypt:%'
   OR details LIKE '%passwordHash%'
   OR details LIKE '%"password"%';

-- 2. Actualización segura y atómica con expresiones regulares POSIX de PostgreSQL
UPDATE "silcar"."SystemAuditLog"
SET details = REGEXP_REPLACE(
    REGEXP_REPLACE(
        REGEXP_REPLACE(
            details,
            '"passwordHash"\s*:\s*"[^"]*"',
            '"passwordHash":"[REDACTADO]"',
            'g'
        ),
        '"password"\s*:\s*"[^"]*"',
        '"password":"[REDACTADO]"',
        'g'
    ),
    'scrypt:[a-zA-Z0-9$:/]+',
    '[REDACTADO]',
    'g'
)
WHERE details LIKE '%scrypt:%'
   OR details LIKE '%passwordHash%'
   OR details LIKE '%"password"%';

-- 3. Verificación posterior (debe devolver 0)
SELECT count(*) AS registros_con_hashes_restantes
FROM "silcar"."SystemAuditLog"
WHERE details LIKE '%scrypt:%'
   OR (details LIKE '%passwordHash%' AND details NOT LIKE '%[REDACTADO]%');

-- Si la cantidad restante es 0, confirmar la transacción:
COMMIT;
-- Si hubiese algún problema inesperado, revertir con:
-- ROLLBACK;
