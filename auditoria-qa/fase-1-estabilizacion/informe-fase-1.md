# SILCAR — INFORME DE FASE 1: ESTABILIZACIÓN, SEGURIDAD E INTEGRIDAD DE DATOS (CONSOLIDADO FINAL)

**Fecha de Ejecución:** 18 de Noviembre de 2026  
**Entorno de Trabajo:** Desarrollo Aislado (`silcar_qa_audit` en PostgreSQL Railway)  
**Rama:** `main`  
**Estado:** ✅ **100% COMPLETADO (41/41 PRUEBAS APROBADAS)**  

---

## 1. RESUMEN EJECUTIVO

A partir de los hallazgos confirmados durante la Auditoría Integral QA realizada el 18/11/2026 y la posterior revisión independiente del commit inicial de estabilización, se implementó de forma exhaustiva la **Fase 1 de Estabilización**, enfocada en erradicar los defectos críticos y altos de seguridad, control de acceso (RBAC), aislamiento entre puestos de máquina, protección contra pérdida de métricas industriales, integridad transaccional de stock y consistencia total de roles.

Todas las intervenciones se desarrollaron, reprodujeron y validaron rigurosamente en el esquema aislado `silcar_qa_audit`, sin alterar el esquema de producción `"silcar"` ni afectar datos operativos de la empresa.

### Métricas de Verificación de Fase 1
- **Pruebas Automatizadas de Fase 1 Ejecutadas:** 41
- **Pruebas Aprobadas:** 41 (100%)
- **Pruebas Fallidas:** 0 (0%)
- **TypeScript Typecheck Backend:** 0 errores
- **TypeScript Typecheck Frontend:** 0 errores
- **Build de Producción Vite:** Compilado exitosamente (dist generado en 1.28s)
- **Evidencias Visuales Playwright:** 10 capturas de pantalla registradas

---

## 2. DETALLE DE DEFECTOS Y CORRECCIONES IMPLEMENTADAS

### 2.1. Normalización y Operatividad del Rol ENCARGADO_PLANTA (Prioridad Crítica)
- **Causa Raíz:** En `backend/src/services/orderService.ts`, la función `normalizeRole()` evaluaba `normalized.includes('PLANTA')` dentro del bloque de mapeo a `MACHINE`. Debido a esto, un usuario con rol `ENCARGADO_PLANTA` era convertido indebidamente en `MACHINE`. Como los supervisores de planta no tienen una máquina física asignada (`machineId: null`), `validateMachineStageAuthorization` rechazaba sus operaciones con `HTTP 403 Forbidden` (`"el usuario de planta no tiene una máquina asignada"`).
- **Corrección Implementada:**
  - En `backend/src/services/orderService.ts`: Se refactorizó `normalizeRole()` para evaluar explícitamente `ENCARGADO_PLANTA` antes de cualquier chequeo de máquina u operario:
    ```typescript
    if (normalized === 'ENCARGADO_PLANTA' || normalized === 'ENCARGADO' || normalized.includes('ENCARGADO')) {
      return 'ENCARGADO_PLANTA';
    }
    ```
  - En `validateMachineStageAuthorization`: Se garantizó que tanto `ADMIN` como `ENCARGADO_PLANTA` omitan la restricción por máquina y puedan operar en cualquier etapa industrial activa (`IMPRESION`, `LAMINACION`, `REFILADO`, `CONFECCION`, etc.).
  - **Preservación de Restricciones para MACHINE:** Las terminales físicas con rol `MACHINE` continúan estrictamente obligadas a contar con `actor.machineId` y a operar exclusivamente sobre su máquina y etapa asignada.
- **Resultado de Verificación:** 
  - `ENCARGADO_PLANTA` registra checklists en Impresión (`HTTP 201`).
  - `ENCARGADO_PLANTA` registra checklists en Laminación multietapa (`HTTP 201`).
  - `ENCARGADO_PLANTA` registra controles de calidad (`HTTP 201`).
  - `ENCARGADO_PLANTA` registra tiempos operativos (`HTTP 201`).
  - `ENCARGADO_PLANTA` registra consumos de producción (`HTTP 200`).

### 2.2. Unificación del Criterio de Edición VENDEDOR vs ADMIN y Códigos HTTP
- **Causa Raíz:** Existían discrepancias entre las rutas de backend, los controladores y la interfaz de usuario:
  - En `backend/src/routes/orderRoutes.ts`, `POST /` (crear orden) y `PUT /:id` (editar orden) permitían el rol `VENDEDOR`.
  - En `backend/src/index.ts`, `PUT /api/clients/:id/technical-sheet` permitía `VENDEDOR`.
  - En `frontend/src/App.tsx`, las rutas `/ordenes/nueva` y `/ordenes/editar/:id` permitían `VENDEDOR`.
  - En los controladores (`orderController.ts`), los bloques `catch` respondían genéricamente con `res.status(400)` descartando el status `403` emitido por las verificaciones de autorización del servicio.
- **Corrección Implementada:**
  - En `backend/src/routes/orderRoutes.ts`: Se restringieron `POST /` y `PUT /:id` a `requireRoles('ADMIN')`.
  - En `backend/src/index.ts`: Se restringió `PUT /api/clients/:id/technical-sheet` a `requireRoles('ADMIN')`.
  - En `backend/src/controllers/orderController.ts`: Se actualizaron los bloques `catch` en `createOrder`, `updateOrder`, `createProcess`, `finalizeOrder`, `deleteOrder` y `changeStatus` para propagar `error.status || error.statusCode || 400`, devolviendo `HTTP 403 Forbidden` ante fallas de autorización.
  - En `frontend/src/App.tsx`: Se protegieron `/ordenes/nueva` y `/ordenes/editar/:id` con `allowedRoles={['ADMIN']}`.
  - En `frontend/src/pages/OrderDetail.tsx`: Se condicionaron los botones de acción de etapas (`canEditPlant = user?.role === 'ADMIN' || user?.role === 'MACHINE' || user?.role === 'ENCARGADO_PLANTA'`), ocultándolos para usuarios con rol `VENDEDOR`.
- **Resultado de Verificación:** Vendedor recibe `HTTP 403 Forbidden` al intentar crear o editar órdenes y al modificar fichas técnicas. Admin edita y crea normalmente con `HTTP 200/201`.

### 2.3. Aislamiento Cross-Stage e IDOR de Rol MACHINE (A3-F02)
- **Causa Raíz:** `GET /api/orders/:id` no validaba asignación de órdenes para terminales `MACHINE`, y los endpoints de checklist y tiempos no comprobaban coincidencia de tipo de máquina.
- **Corrección Implementada:** Validación rigurosa de pertenencia de orden y correspondencia estricta entre el tipo de máquina del operario y la etapa industrial a registrar.
- **Resultado de Verificación:**
  - Máquina 2 recibe `HTTP 403` al intentar consultar órdenes no asignadas.
  - Impresora 1 recibe `HTTP 403` al intentar cargar checklists, controles o tiempos en Laminación.
  - Impresora 1 opera exitosamente (`HTTP 201`) sobre su etapa autorizada (Impresión).

### 2.4. Sanitización Integral de PasswordHash en Auditoría (BUG-A6-01) y Procedimiento SQL
- **Causa Raíz:** Argumentos sin filtrar en hooks de Prisma persistían hashes `scrypt:...` en el campo `details` de `SystemAuditLog`, exponiéndose vía web y exportación CSV.
- **Corrección Implementada:**
  - Módulo `backend/src/utils/sanitizeUtils.ts` que redacta recursivamente passwords, tokens y patrones regex `scrypt:...` sustituyéndolos por `"[REDACTADO]"`.
  - Sanitización en tiempo real en Prisma middleware y en endpoints de auditoría (`GET /api/audit` y `GET /api/audit/export`).
  - **Procedimiento SQL Documentado para Producción:** Se elaboró el script `auditoria-qa/fase-1-estabilizacion/procedimiento-saneamiento-produccion.sql`. El procedimiento utiliza `REGEXP_REPLACE` con expresiones regulares POSIX a nivel de base de datos, testeado exitosamente en `silcar_qa_audit`: redactó 14 registros históricos preservando intactos nombres de usuario, correos, roles, fechas y notas operativas.
- **Resultado de Verificación:** 0 hashes expuestos en base de datos, API y CSV.

### 2.5. Bloqueo de Edición en Órdenes Finalizadas y Flujo de Reapertura (BUG-A1-02)
- **Causa Raíz:** Se permitía editar datos y cargar consumos/tiempos en órdenes con estado `'Finalizadas'` o `'Entregadas'`.
- **Corrección Implementada:** Bloqueo sistemático en todos los endpoints de modificación si la orden está finalizada, exigiendo reapertura formal por parte de un Administrador (`POST /api/orders/:id/reopen` con motivo obligatorio).
- **Resultado de Verificación:** Todos los endpoints de edición responden `HTTP 400` en órdenes finalizadas. Vendedor recibe `HTTP 403` al intentar reabrir. Admin puede reabrir con motivo válido (motivo menor a 3 caracteres rechazado con `400`).

### 2.6. Persistencia de Métricas de Producción (BUG-A1-01 / BUG-A2-01)
- **Causa Raíz:** Desalineación entre los objetos individuales enviados por el frontend (`printingData`, `metricEntries`) y la propiedad agrupada `processData.specificData` esperada por el backend.
- **Corrección Implementada:** Normalización bidireccional automática en `orderService.createProcess` y agrupamiento explícito en `ProductionProcess.tsx`.
- **Resultado de Verificación:** Metros procesados, bobinas y scrap persistidos en `ProductionMetricEntry` y `ProcessPrinting` (verificado: 777 metros registrados correctamente en BD).

### 2.7. Concurrencia y Row-Level Lock Multi-Esquema (BUG-A6-02)
- **Causa Raíz:** Consulta SQL cruda con esquema estático `"silcar"."ProductionOrder"` que fallaba en entornos multi-esquema.
- **Corrección Implementada:** Consulta dinámica `SELECT id FROM "ProductionOrder" WHERE id = ${orderId} FOR UPDATE` delegando la resolución de esquema a la conexión transaccional activa de PostgreSQL.
- **Resultado de Verificación:** Locks concurrentes ejecutados en paralelo sin errores SQL.

### 2.8. Validación de Valores Negativos y Gestión Segura de Stock (A4-F05, BUG-A6-05, A4-F08, A4-F01)
- **Causa Raíz:** Inexistencia de validación de cantidades positivas y reseteo prematuro de inventario previo a validar archivos CSV.
- **Corrección Implementada:** Validación `plannedQty > 0`, `minStock >= 0`, `price >= 0`. Reescritura atómica de importación de stock con validación en memoria y transacción segura `prisma.$transaction`.
- **Resultado de Verificación:** Archivos vacíos o con números negativos rechazados con `400` sin modificar inventario. CSVs válidos procesados atómicamente.

---

## 3. RESUMEN COMPLETO DE PRUEBAS AUTOMATIZADAS (41/41)

| ID | Grupo de Prueba | Caso de Prueba | Código Esperado / Estado | Resultado |
|:---|:---|:---|:---:|:---:|
| T01 | Vendedor RBAC | Vendedor intenta registrar consumos | 403 Forbidden | ✅ APROBADO |
| T02 | Vendedor RBAC | Vendedor intenta registrar checklists | 403 Forbidden | ✅ APROBADO |
| T03 | Vendedor RBAC | Vendedor intenta registrar tiempos | 403 Forbidden | ✅ APROBADO |
| T04 | Vendedor RBAC | Vendedor intenta registrar avances | 403 Forbidden | ✅ APROBADO |
| T05 | Vendedor RBAC | Vendedor intenta cambiar etapa | 403 Forbidden | ✅ APROBADO |
| T06 | Machine IDOR | Máquina 2 consulta orden no asignada | 403 Forbidden | ✅ APROBADO |
| T07 | Cross-Stage | Impresora 1 intenta checklist en Laminación | 403 Forbidden | ✅ APROBADO |
| T08 | Cross-Stage | Impresora 1 intenta calidad en Laminación | 403 Forbidden | ✅ APROBADO |
| T09 | Cross-Stage | Impresora 1 intenta tiempos en Laminación | 403 Forbidden | ✅ APROBADO |
| T10 | Machine Auth | Impresora 1 registra checklist en Impresión | 201 Created | ✅ APROBADO |
| T11 | Auditoría | `GET /api/audit` libre de hashes y passwords | 0 expuestos | ✅ APROBADO |
| T12 | Auditoría | `GET /api/audit/export` CSV sin hashes scrypt | Limpio (false) | ✅ APROBADO |
| T13 | Validaciones | `POST /orders` rechaza plannedQty negativo | 400 Bad Request | ✅ APROBADO |
| T14 | Validaciones | `POST /orders` rechaza plannedQty cero | 400 Bad Request | ✅ APROBADO |
| T15 | Validaciones | `PUT /stock/config` rechaza minStock negativo | 400 Bad Request | ✅ APROBADO |
| T16 | Validaciones | `PUT /stock/config` valida supplyId inexistente | 404 Not Found | ✅ APROBADO |
| T17 | Validaciones | `PUT /stock/price` rechaza precio negativo | 400 Bad Request | ✅ APROBADO |
| T18 | Órdenes Cerradas | `PUT /orders/:id` bloquea orden finalizada | 400 Bad Request | ✅ APROBADO |
| T19 | Órdenes Cerradas | `POST /checklists` bloquea orden finalizada | 400 Bad Request | ✅ APROBADO |
| T20 | Órdenes Cerradas | `POST /quality-controls` bloquea orden finalizada | 400 Bad Request | ✅ APROBADO |
| T21 | Órdenes Cerradas | `POST /time-logs` bloquea orden finalizada | 400 Bad Request | ✅ APROBADO |
| T22 | Órdenes Cerradas | `POST /consumptions` bloquea orden finalizada | 400 Bad Request | ✅ APROBADO |
| T23 | Métricas Prod. | `POST /orders/processes` guarda payload estructurado | 201 Created | ✅ APROBADO |
| T24 | Métricas Prod. | `ProductionMetricEntry` almacena tramos de producción | 1 entrada | ✅ APROBADO |
| T25 | Métricas Prod. | `ProcessPrinting` almacena metros reales procesados | 777 metros | ✅ APROBADO |
| T26 | Concurrencia | Row-level locks simultáneos sin esquema hardcodeado | 200 / 200 OK | ✅ APROBADO |
| T27 | Import Stock | CSV vacío rechazado sin borrar inventario | 400 Bad Request | ✅ APROBADO |
| T28 | Import Stock | CSV con stock negativo rechazado sin alterar inventario | 400 Bad Request | ✅ APROBADO |
| T29 | Import Stock | `userId` no numérico gestionado sin error no capturado | 400 Bad Request | ✅ APROBADO |
| T30 | Import Stock | CSV válido importado atómicamente | 200 OK | ✅ APROBADO |
| T31 | Encargado Planta | Checklist en Impresión sin machineId asignado | 201 Created | ✅ APROBADO |
| T32 | Encargado Planta | Checklist en Laminación (operatividad multietapa) | 201 Created | ✅ APROBADO |
| T33 | Encargado Planta | Control de calidad registrado por encargado | 201 Created | ✅ APROBADO |
| T34 | Encargado Planta | Tiempos de producción registrados por encargado | 201 Created | ✅ APROBADO |
| T35 | Encargado Planta | Consumos de insumos registrados por encargado | 200 OK | ✅ APROBADO |
| T36 | Criterio Vendedor | VENDEDOR no puede crear órdenes (`POST /orders`) | 403 Forbidden | ✅ APROBADO |
| T37 | Criterio Vendedor | VENDEDOR no puede editar órdenes (`PUT /orders/:id`) | 403 Forbidden | ✅ APROBADO |
| T38 | Criterio Vendedor | VENDEDOR no puede editar ficha técnica de cliente | 403 Forbidden | ✅ APROBADO |
| T39 | Acceso Admin | ADMIN puede editar orden activa normalmente | 200 OK | ✅ APROBADO |
| T40 | Reapertura | VENDEDOR no puede reabrir órdenes finalizadas | 403 Forbidden | ✅ APROBADO |
| T41 | Reapertura | ADMIN reapertura exige motivo de al menos 3 caracteres | 400 Bad Request | ✅ APROBADO |

---

## 4. EVIDENCIAS VISUALES PLAYWRIGHT (10 CAPTURAS)

Las capturas de pantalla de verificación se encuentran resguardadas en `auditoria-qa/fase-1-estabilizacion/capturas/`:

1. [evidencia-01-audit-log-sanitizado.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-01-audit-log-sanitizado.png):  
   Tabla de Auditoría del Sistema donde se confirma que ningún log expone hashes de contraseña ni información sensible.
2. [evidencia-02-stock-minimo-validacion.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-02-stock-minimo-validacion.png):  
   Módulo de Gestión de Stock con controles de stock mínimo protegidos con valores no negativos y edición de precios validada.
3. [evidencia-03-orden-finalizada-bloqueada.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-03-orden-finalizada-bloqueada.png):  
   Detalle de orden de trabajo finalizada con protecciones visuales y bloqueos de edición activos.
4. [evidencia-04-produccion-metricas-persistidas.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-04-produccion-metricas-persistidas.png):  
   Módulo de Producción en Planta con visualización de metros operados y persistencia confirmada.
5. [evidencia-05-vendedor-sin-acceso-planta.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-05-vendedor-sin-acceso-planta.png):  
   Sesión de usuario Vendedor donde se demuestra el aislamiento total respecto a la ejecución directa de etapas de planta.
6. [evidencia-06-vendedor-ordenes-solo-lectura.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-06-vendedor-ordenes-solo-lectura.png):  
   Listado de órdenes visto por el Vendedor en modo solo lectura, sin botón "Nueva Orden" ni botones de edición.
7. [evidencia-07-vendedor-bloqueado-nueva-orden.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-07-vendedor-bloqueado-nueva-orden.png):  
   Intento de acceso directo del Vendedor a `/ordenes/nueva`, interceptado por el router protegido y redirigido.
8. [evidencia-08-encargado-planta-acceso-planta.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-08-encargado-planta-acceso-planta.png):  
   Sesión del Encargado de Planta con acceso operativo y badge de identificación adecuado.
9. [evidencia-09-encargado-planta-detalle-orden.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-09-encargado-planta-detalle-orden.png):  
   Detalle de orden activa consultado por el Encargado de Planta con habilitación para interactuar en etapas industriales.
10. [evidencia-10-maquina-impresora1-terminal.png](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/capturas/evidencia-10-maquina-impresora1-terminal.png):  
    Terminal de máquina (Impresora 1) restringida estrictamente a su proceso industrial y órdenes asignadas.

---

## 5. PROCEDIMIENTO SEGURO DE SANEAMIENTO HISTÓRICO PARA PRODUCCIÓN

El script SQL preparado y probado en `silcar_qa_audit` se encuentra disponible en:  
[procedimiento-saneamiento-produccion.sql](file:///c:/Renderbyte/Silcar/auditoria-qa/fase-1-estabilizacion/procedimiento-saneamiento-produccion.sql)

### Instrucciones de Aplicación en el Esquema Productivo `"silcar"`:
1. Conectarse a PostgreSQL en Railway con permisos de administrador.
2. Iniciar una transacción explícita: `BEGIN;`
3. Ejecutar la actualización con redacción por regex:
   ```sql
   UPDATE "silcar"."SystemAuditLog"
   SET details = REGEXP_REPLACE(
       details,
       'scrypt:[a-zA-Z0-9$+/=:\._-]+',
       '[REDACTADO]',
       'g'
   )
   WHERE details LIKE '%scrypt:%';
   ```
4. Verificar la cantidad de filas actualizadas y comprobar que no queden coincidencias:
   ```sql
   SELECT COUNT(*) FROM "silcar"."SystemAuditLog" WHERE details LIKE '%scrypt:%';
   -- Debe retornar 0
   ```
5. Confirmar la transacción: `COMMIT;` (o `ROLLBACK;` ante cualquier anomalía).
Este procedimiento es atómico, idempotente y garantiza que no se pierde ninguna información operativa, auditoría de usuarios ni metadatos de las transacciones.

---

## 6. CONCLUSIÓN

La Fase 1 de Estabilización ha sido completada satisfactoriamente con rigor absoluto:
- **Zero Regressions:** Las 30 pruebas originales más las 11 nuevas pruebas específicas (total: 41) pasaron al 100%.
- **Rol ENCARGADO_PLANTA completamente restaurado y operativo** en todas las etapas industriales sin depender de identificadores de máquina.
- **Rol VENDEDOR unificado** a solo lectura en órdenes y sin privilegios de edición o creación ni en backend ni en frontend.
- **Restricciones de MACHINE preservadas íntegramente** tanto contra IDOR como en aislamiento cross-stage.
- **Entorno Productivo Protegido:** Todos los trabajos se realizaron exclusivamente en `silcar_qa_audit`, sin push ni despliegues prematuros.
