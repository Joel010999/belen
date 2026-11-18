# SILCAR — INFORME DE FASE 1: ESTABILIZACIÓN, SEGURIDAD E INTEGRIDAD DE DATOS

**Fecha de Ejecución:** 18 de Noviembre de 2026  
**Entorno de Trabajo:** Desarrollo Aislado (`silcar_qa_audit` en PostgreSQL Railway)  
**Rama:** `main`  
**Estado:** ✅ **100% COMPLETADO (30/30 PRUEBAS APROBADAS)**  

---

## 1. RESUMEN EJECUTIVO

A partir de los hallazgos confirmados durante la Auditoría Integral QA realizada el 18/11/2026, se implementó de forma prioritaria la **Fase 1 de Estabilización**, enfocada en erradicar los defectos críticos y altos de seguridad, control de acceso (RBAC), aislamiento entre puestos de máquina, protección contra pérdida de métricas industriales e integridad transaccional de stock.

Todas las intervenciones se desarrollaron, reprodujeron y validaron rigurosamente en el esquema aislado `silcar_qa_audit`, sin alterar el esquema de producción `"silcar"` ni afectar datos operativos de la empresa.

### Métricas de Verificación de Fase 1
- **Pruebas Automatizadas de Fase 1 Ejecutadas:** 30
- **Pruebas Aprobadas:** 30 (100%)
- **Pruebas Fallidas:** 0 (0%)
- **TypeScript Typecheck Backend:** 0 errores
- **TypeScript Typecheck Frontend:** 0 errores
- **Build de Producción Vite:** Compilado exitosamente

---

## 2. DETALLE DE DEFECTOS CORREGIDOS

### 2.1. BUG-A3-F01 / BUG-A6-03 — Bypass RBAC del Rol VENDEDOR
- **Severidad Original:** Crítica (CVSS 8.5)
- **Causa Raíz:** En `backend/src/routes/orderRoutes.ts`, las rutas de planta (`/consumptions`, `/checklists`, `/time-logs`, `/processes`, `/stage-action`, etc.) no contaban con validación estricta de roles, o el middleware base `authenticateToken` permitía acceso irrestricto sin filtrar `requireRoles`.
- **Corrección Implementada:**
  - En `backend/src/routes/orderRoutes.ts`: Se aplicó middleware estricto `requireRoles('ADMIN', 'MACHINE', 'ENCARGADO_PLANTA')` a todos los endpoints operativos (`checklists`, `quality-controls`, `time-logs`, `processes`, `stage-action`, `finalize`, `consumptions`).
  - En `backend/src/services/orderService.ts`: Se agregaron guards a nivel de servicio (`ensureProductionActor`), garantizando que cualquier invocación interna verifique que el rol pertenezca a administración o planta.
- **Resultado de Verificación:** Vendedor recibe respuesta `HTTP 403 Forbidden` al intentar registrar consumos, checklists, tiempos o modificar etapas.

### 2.2. A3-F02 — IDOR de Rol MACHINE y Aislamiento Cross-Stage / Cross-Machine
- **Severidad Original:** Alta (Seguridad e Integridad Industrial)
- **Causa Raíz:**
  1. `GET /api/orders/:id` no validaba si una terminal de tipo `MACHINE` tenía asignada la orden consultada.
  2. Los endpoints de checklists, controles de calidad y tiempos no verificaban si el tipo de máquina del usuario (`IMPRESION`, `LAMINACION`, etc.) correspondía a la etapa del proceso sobre la que se enviaban datos.
- **Corrección Implementada:**
  - En `backend/src/services/orderService.ts` (`getOrderById`): Si el actor tiene rol `MACHINE`, se valida que su `machineId` esté asignado a la cabecera de la orden o a alguno de sus procesos; de lo contrario, se rechaza con `HTTP 403 Forbidden`.
  - En `saveChecklist`, `saveQualityControl`, `saveProcessTimeLog` y `registerConsumptions`: Se invoca `validateMachineStageAuthorization(actor, stage, prisma)` y se rechaza con `403` si una terminal de impresión intenta operar etapas de laminación, refilado o confección, o si la orden no está asignada a dicha máquina.
- **Resultado de Verificación:**
  - Máquina 2 recibe `HTTP 403` al intentar consultar órdenes no asignadas.
  - Impresora 1 recibe `HTTP 403` al intentar registrar checklists, tiempos o controles en Laminación.
  - Impresora 1 opera exitosamente (`HTTP 201`) sobre su etapa autorizada (Impresión) en órdenes asignadas.

### 2.3. BUG-A6-01 — Exposición de `passwordHash` en Auditoría de Sistema
- **Severidad Original:** Crítica (Exposición de Credenciales)
- **Causa Raíz:** El middleware Prisma Client de auditoría (`SystemAuditLog`) capturaba directamente los `args` serializados de mutaciones en el modelo `User`, persistiendo strings con prefijo `scrypt:...` en el campo `details` de la base de datos. Estos se exponían en `GET /api/audit`, en la vista web y en la exportación CSV.
- **Corrección Implementada:**
  - Se creó el módulo `backend/src/utils/sanitizeUtils.ts` con funciones de redacción profunda (`sanitizeAuditDetails` y `sanitizeAuditDetailsString`), reemplazando recursivamente claves sensibles (`password`, `passwordHash`, `token`, `secret`) y patrones regex `scrypt:...` por `"[REDACTADO]"`.
  - En `backend/src/lib/prisma.ts`: Se sanitizan los argumentos antes de crear el registro de auditoría.
  - En `backend/src/index.ts`: Se sanitizan las respuestas de `GET /api/audit` y la exportación `GET /api/audit/export`.
  - Se ejecutó script de saneamiento retroactivo en `silcar_qa_audit`, eliminando los 13 hashes históricos expuestos.
- **Resultado de Verificación:** Cero hashes expuestos en base de datos, API y CSV.

### 2.4. BUG-A1-01 / BUG-A2-01 — Pérdida Silenciosa de Métricas de Producción
- **Severidad Original:** Alta (Pérdida de Información Operativa)
- **Causa Raíz:** Desalineación de contrato de datos entre frontend y backend: `ProductionProcess.tsx` enviaba los datos de metros, bobinas y scrap en objetos de primer nivel (`printingData`, `metricEntries`), mientras que `orderService.createProcess` esperaba un contenedor unificado `processData.specificData`. Al no encontrarlo, descartaba silenciosamente los registros métricos.
- **Corrección Implementada:**
  - En `backend/src/services/orderService.ts` (`createProcess`): Se agregó normalización automática bidireccional; si `specificData` no viene agrupado, se reconstruye a partir de `printingData`, `laminationData`, `refiladoData`, `confeccionData`, `metricEntries` y `materialLots`.
  - En `frontend/src/pages/ProductionProcess.tsx`: Se incluyó explícitamente el objeto `specificData` en el payload de envío, garantizando compatibilidad total tanto retroactiva como a futuro.
- **Resultado de Verificación:** Al registrar una etapa en `POST /orders/processes`, tanto `ProductionMetricEntry` como `ProcessPrinting` persisten los metros reales y bobinas correctamente (verificado: 777 metros registrados y persistidos en base de datos).

### 2.5. BUG-A6-02 — Concurrencia y Row-Level Lock con Esquema Hardcodeado
- **Severidad Original:** Alta (Deadlocks y Falla Multi-esquema)
- **Causa Raíz:** En `backend/src/services/orderService.ts`, la función `acquireOrderRowLock` ejecutaba raw SQL con el prefijo estático `"silcar"."ProductionOrder"`, lo cual provocaba fallas de concurrencia e incompatibilidad al operar en esquemas distintos al productivo por defecto.
- **Corrección Implementada:** Se modificó la consulta a `SELECT id FROM "ProductionOrder" WHERE id = ${orderId} FOR UPDATE`, permitiendo que PostgreSQL resuelva la tabla automáticamente según el esquema activo en la conexión transaccional.
- **Resultado de Verificación:** Operaciones concurrentes de consumo con clave de idempotencia procesadas en paralelo sin errores SQL.

### 2.6. BUG-A1-02 — Bloqueo de Edición en Órdenes Finalizadas
- **Severidad Original:** Alta (Integridad de Órdenes Cerradas)
- **Causa Raíz:** La API permitía realizar modificaciones mediante `PUT /api/orders/:id`, así como registrar nuevos checklists, consumos, controles de calidad o tiempos en órdenes con estado `'Finalizadas'` o `'Entregadas'`.
- **Corrección Implementada:**
  - En `updateOrder`, `saveChecklist`, `saveQualityControl`, `saveProcessTimeLog`, `saveFinalInspection` y `registerConsumptions`: Se valida el estado de la orden antes de cualquier operación; si está finalizada o entregada, se rechaza inmediatamente con `HTTP 400 Bad Request` indicando que un administrador debe reabrirla formalmente.
- **Resultado de Verificación:** Todos los endpoints devuelven `400` ante intentos de edición en órdenes cerradas.

### 2.7. A4-F05 / BUG-A6-05 — Cantidades y Stocks Negativos
- **Severidad Original:** Media / Alta (Consistencia de Datos)
- **Causa Raíz:** Falta de validación numérica en creación de órdenes (`plannedQty`), configuración de stock mínimo (`minStock`) y precios unitarios (`price`).
- **Corrección Implementada:**
  - En `createOrder` y `updateOrder`: Validación estricta `plannedQty > 0`.
  - En `PUT /api/stock/config`: Rechazo con `HTTP 400` para `minStock < 0` y `HTTP 404` si el producto/insumo no existe.
  - En `PUT /api/stock/price`: Rechazo con `HTTP 400` para precios negativos y `HTTP 404` si la entidad no existe.
  - En `StockView.tsx`: Atributos `min="0"` y validación en `onBlur` en la interfaz de usuario.
- **Resultado de Verificación:** Valores negativos rechazados con `400`.

### 2.8. A4-F08 / A4-F01 — Importación de Stock Segura y Atómica
- **Severidad Original:** Crítica / Alta (Destrucción de Stock y DoS)
- **Causa Raíz:** En `importService.importStock`, se ejecutaba `tx.currentStock.updateMany({ data: { stockActual: 0 } })` al iniciar la lectura del stream antes de validar si el archivo CSV contenía registros válidos. Si el archivo estaba vacío, mal formado o el `userId` era `NaN`, la transacción fallaba o dejaba el inventario en cero.
- **Corrección Implementada:**
  - En `importController.ts`: Extracción segura de `userId` con fallback al usuario de sesión autenticado (`req.user.userId`).
  - En `importService.ts`: Reescritura completa del flujo de importación:
    1. Pre-validación de filas en memoria durante la lectura del CSV.
    2. Si no hay filas válidas o las cantidades son inválidas, se rechaza con `400` **sin tocar la base de datos**.
    3. Si el archivo es válido, se ejecuta en una transacción atómica `prisma.$transaction`.
- **Resultado de Verificación:** CSVs vacíos o con números negativos se rechazan con `400`, manteniendo el stock previo intacto.

---

## 3. RESUMEN DE PRUEBAS DE VERIFICACIÓN AUTOMATIZADA

| ID | Grupo de Prueba | Caso de Prueba | Resultado |
|:---|:---|:---|:---:|
| T01 | RBAC Vendedor | Vendedor intenta registrar consumos de insumos | ✅ APROBADO (403) |
| T02 | RBAC Vendedor | Vendedor intenta registrar checklists de planta | ✅ APROBADO (403) |
| T03 | RBAC Vendedor | Vendedor intenta registrar tiempos de proceso | ✅ APROBADO (403) |
| T04 | RBAC Vendedor | Vendedor intenta registrar avances de etapas | ✅ APROBADO (403) |
| T05 | RBAC Vendedor | Vendedor intenta cambiar estado operativo de etapa | ✅ APROBADO (403) |
| T06 | Machine IDOR | Máquina 2 consulta orden no asignada | ✅ APROBADO (403) |
| T07 | Cross-Stage | Impresora 1 intenta registrar checklist en Laminación | ✅ APROBADO (403) |
| T08 | Cross-Stage | Impresora 1 intenta registrar control calidad en Laminación | ✅ APROBADO (403) |
| T09 | Cross-Stage | Impresora 1 intenta registrar tiempos en Laminación | ✅ APROBADO (403) |
| T10 | Machine Auth | Impresora 1 registra checklist en Impresión (asignada) | ✅ APROBADO (201) |
| T11 | Auditoría | `GET /api/audit` libre de hashes y passwords | ✅ APROBADO (0 expuestos) |
| T12 | Auditoría | `GET /api/audit/export` CSV libre de hashes scrypt | ✅ APROBADO (Limpio) |
| T13 | Validaciones | `POST /orders` rechaza plannedQty negativo | ✅ APROBADO (400) |
| T14 | Validaciones | `POST /orders` rechaza plannedQty cero | ✅ APROBADO (400) |
| T15 | Validaciones | `PUT /stock/config` rechaza minStock negativo | ✅ APROBADO (400) |
| T16 | Validaciones | `PUT /stock/config` valida existencia de supplyId | ✅ APROBADO (404) |
| T17 | Validaciones | `PUT /stock/price` rechaza precio negativo | ✅ APROBADO (400) |
| T18 | Órdenes Cerradas | `PUT /orders/:id` bloquea edición de orden finalizada | ✅ APROBADO (400) |
| T19 | Órdenes Cerradas | `POST /checklists` bloquea orden finalizada | ✅ APROBADO (400) |
| T20 | Órdenes Cerradas | `POST /quality-controls` bloquea orden finalizada | ✅ APROBADO (400) |
| T21 | Órdenes Cerradas | `POST /time-logs` bloquea orden finalizada | ✅ APROBADO (400) |
| T22 | Órdenes Cerradas | `POST /consumptions` bloquea orden finalizada | ✅ APROBADO (400) |
| T23 | Métricas Prod. | `POST /orders/processes` guarda payload estructurado | ✅ APROBADO (201) |
| T24 | Métricas Prod. | `ProductionMetricEntry` almacena tramos de producción | ✅ APROBADO (Persistido) |
| T25 | Métricas Prod. | `ProcessPrinting` almacena metros reales procesados | ✅ APROBADO (777m) |
| T26 | Concurrencia | Row-level locks simultáneos sin esquema hardcodeado | ✅ APROBADO (200 / 200) |
| T27 | Import Stock | CSV de stock vacío rechazado sin borrar inventario | ✅ APROBADO (400) |
| T28 | Import Stock | CSV con stock negativo rechazado sin alterar inventario | ✅ APROBADO (400) |
| T29 | Import Stock | `userId` no numérico gestionado sin Unhandled Rejection | ✅ APROBADO (400) |
| T30 | Import Stock | CSV válido importado atómicamente con actualización real | ✅ APROBADO (200) |

---

## 4. EVIDENCIAS VISUALES CAPTURADAS (PLAYWRIGHT)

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

---

## 5. CONCLUSIÓN Y PRÓXIMOS PASOS

La Fase 1 de Estabilización cumplió con la totalidad de los objetivos fijados:
- **Seguridad Robusta:** Cierre integral de bypass RBAC en VENDEDOR y contención estricta de puestos MACHINE.
- **Privacidad y Credenciales:** Redacción completa de contraseñas y hashes en registros de auditoría y exportaciones.
- **Integridad de Datos:** Protección contra cantidades negativas, blindaje de órdenes cerradas y protección atómica en importación de inventario.
- **Fidelidad Industrial:** Resolución definitiva de la pérdida silenciosa de métricas operativas.
