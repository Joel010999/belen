# INFORME DE REMEDIACIÓN Y VERIFICACIÓN TÉCNICA
## Fase 2 — Bloque 2: Inventario, Precios y Auditoría del Sistema
**Proyecto:** SILCAR Industrial Management System  
**Esquema de Base de Datos Verificado:** `silcar_qa_audit` (PostgreSQL en Railway)  
**Estado:** ✅ APROBADO (37/37 Pruebas Unitarias e Integradas Superadas)  
**Fecha:** 19 de Noviembre de 2026  

---

## 1. Resumen Ejecutivo

En cumplimiento de las directivas de calidad, seguridad y arquitectura para la **Fase 2, Bloque 2**, se procedió a la remediación integral de los 10 defectos críticos del subsistema de Inventario, Precios, Rentabilidad y Auditoría:

1. **BUG-A1-05 (MEDIO):** Recálculo automático de metros totales en órdenes al eliminar filas de productos secundarios.
2. **A4-F09 (MEDIO):** Corrección de divergencia de KPIs entre backend y frontend; segregación física de unidades heterogéneas (Mtrs de Producto vs Kg de Insumos) y habilitación de navegación directa en órdenes recientes.
3. **A4-F10 (MEDIO):** Erradicación de la reversión falsy (`|| 100` a `?? 100`) permitiendo fijar `minStock = 0` sin alertas falsas.
4. **A4-F03 (ALTO):** Cotización manual oficial de USD persistente y blindada contra sobrescrituras silenciosas de llamadas externas al BCRA, con validación estricta de formato numérico y soporte UI para fijar tasa manual.
5. **A4-F04 (ALTO):** Incorporación de la columna `Precio (USD)` en la exportación CSV de artículos (`/api/export/products`).
6. **A4-F06 (ALTO):** Corrección del filtro por categorías en `/stock` agrupando tipos reales (`TINTA`, `ADHESIVO`, `SOLVENTE`, `RETICULANTE` bajo *Insumos* y sustratos bajo *Materia Prima*).
7. **A4-F07 (ALTO):** Trazabilidad de identidad en auditoría mediante `AsyncLocalStorage` (`auditContext.ts`), eliminando la atribución anónima a "Sistema" y erradicando la confusión entre `operatorId` y `userId`.
8. **A4-F12 (MEDIO):** Exportación CSV de auditoría (`/api/audit/export`) con marcas temporales en horario local argentino 24 horas (`DD/MM/AAAA HH:mm:ss` en `America/Argentina/Buenos_Aires`).
9. **A4-F14 (MEDIO):** Reversión visual controlada en el input de precios de stock ante respuestas HTTP 400 y blindaje del parser numérico backend contra sufijos alfanuméricos (`42.5abc`).
10. **A4-F15 (MEDIO):** Tratamiento matemático formal de órdenes con consumo real imprevisto y base planificada en cero (`plannedKg = 0`), evitando desvíos contradictorios del `0.00%` y señalizando `"Sin plan"`.

---

## 2. Matriz de Cobertura y Resultados de Pruebas

| Identificador | Severidad | Módulo Afectado | Archivos Modificados | Resultado |
| :--- | :--- | :--- | :--- | :---: |
| **BUG-A1-05** | MEDIO | Creación / Edición de Órdenes | `frontend/src/pages/OrderForm.tsx` | ✅ PASS |
| **A4-F09** | MEDIO | Dashboard Principal | `backend/src/services/orderService.ts`, `frontend/src/pages/Dashboard.tsx` | ✅ PASS |
| **A4-F10** | MEDIO | Stock Operativo / Dashboard | `backend/src/services/orderService.ts`, `frontend/src/pages/StockView.tsx`, `frontend/src/pages/Dashboard.tsx` | ✅ PASS |
| **A4-F03** | ALTO | Cotización USD / BCRA | `backend/src/services/exchangeRateService.ts`, `backend/src/index.ts`, `frontend/src/components/OrderConsumptions.tsx` | ✅ PASS |
| **A4-F04** | ALTO | Transferencia / Exportación | `backend/src/services/exportService.ts` | ✅ PASS |
| **A4-F06** | ALTO | Stock Operativo (Filtros) | `frontend/src/pages/StockView.tsx` | ✅ PASS |
| **A4-F07** | ALTO | Auditoría del Sistema | `backend/src/lib/auditContext.ts`, `backend/src/lib/prisma.ts`, `backend/src/middleware/authMiddleware.ts` | ✅ PASS |
| **A4-F12** | MEDIO | Auditoría (Exportación CSV) | `backend/src/index.ts`, `backend/src/services/orderService.ts` | ✅ PASS |
| **A4-F14** | MEDIO | Stock Operativo (Precios) | `backend/src/index.ts`, `frontend/src/pages/StockView.tsx` | ✅ PASS |
| **A4-F15** | MEDIO | Rentabilidad y Costos | `backend/src/services/orderService.ts`, `frontend/src/pages/CostDashboard.tsx` | ✅ PASS |

---

## 3. Evidencias de Persistencia y Aislamiento

- **Esquema de Base de Datos:** Todas las verificaciones y pruebas de persistencia se ejecutaron exclusivamente en el esquema `silcar_qa_audit`.
- **Esquema Productivo:** `silcar` se mantuvo 100% aislado, sin alteraciones de DDL ni de DML.
- **Compilaciones de Verificación:**
  - `backend`: `tsc` y `prisma generate` exitosos (código de salida 0).
  - `frontend`: Vite React build exitoso (código de salida 0).
- **Regresión Fase 1 y Bloque 1:** Ejecutada y aprobada con 13/13 pruebas exitosas.
- **Suite de Pruebas del Bloque 2:** 37/37 pruebas exitosas registradas en `auditoria-qa/fase-2/bloque-2-inventario-auditoria/resultados-tests.json`.
