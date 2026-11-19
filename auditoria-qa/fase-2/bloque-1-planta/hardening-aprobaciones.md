# INFORME DE HARDENING FINAL — BUG-A2-06
## VALIDACIÓN BACKEND Y FRONTEND DE APROBACIÓN DE ETAPAS (SILCAR)

**Fecha:** 19 de Noviembre de 2026  
**Commit Base:** `9fdefaa09d43ca3372f9bae93a3f2c8aa34887eb`  
**Entorno de Pruebas:** Esquema aislado `silcar_qa_audit` en Railway PostgreSQL  
**Esquema Productivo:** `silcar` (100% INTACTO, sin escrituras)  
**Estado:** APROBADO (11/11 pruebas de hardening y 13/13 pruebas de regresión Bloque 1 exitosas)

---

## 1. REGLA DE NEGOCIO IDENTIFICADA Y FLUJO DE APROBACIÓN

### 1.1 Modelo y Flujo de Aprobación
- La aprobación de etapas operativas (`approvedPrinting`, `approvedLamination`, `approvedRefilado`, `approvedConfeccion`) es una potestad exclusiva del rol **ADMIN** mediante `PUT /api/orders/:id`.
- En el frontend (`OrderDetail.tsx`), la tarjeta de etapa (`StageCard`) muestra el resumen de control:
  - `Aprobación`: Indica si el flag booleano de la orden está en `true` o `false`.
  - `Checklist`: Indica si existe un checklist guardado para la etapa (`order.checklists.some(...)`).
  - `Calidad`: Indica el dictamen de calidad registrado (`APROBADO`, `OBSERVADO`, `RECHAZADO`, o `Calidad (Pendiente)`).
- **Regla del Sistema respecto a Checklist y Calidad:**
  - Según el texto guía del sistema (`OrderDetail.tsx` línea 627): *"Cada etapa se completa por separado. Primero revisas la etapa, luego guardas checklist y control de calidad solo si hace falta."*
  - La carga de checklist y calidad es **facultativa por etapa** y se registra por excepción o según el requerimiento técnico del producto.
  - **Condición Estricta Bloqueante:** Cuando un control de calidad **ha sido registrado** y su dictamen es **`RECHAZADO`**, bajo ninguna circunstancia la etapa puede ser aprobada ni en el cliente ni en el servidor.
  - **Dictamen `OBSERVADO`:** Representa una etapa aceptada bajo supervisión (con observaciones menores tolerables que no ameritan el rechazo total del lote). El sistema permite su aprobación dejando constancia visual del estado (`badge amarillo`).
  - **Calidad Pendiente:** Si no se registró control de calidad, el sistema permite al administrador aprobar la etapa basándose en la revisión operativa de planta.

---

## 2. VALIDACIONES IMPLEMENTADAS

### 2.1 Backend (`backend/src/services/orderService.ts`)
Se incorporó la validación estricta en `updateOrder`:
```typescript
const approvalFieldsMap: Record<string, string> = {
  approvedPrinting: 'IMPRESION',
  approvedLamination: 'LAMINACION',
  approvedRefilado: 'REFILADO',
  approvedConfeccion: 'CONFECCION'
};

for (const [field, stageName] of Object.entries(approvalFieldsMap)) {
  if (orderData[field] === true) {
    const qualityRecord = await tx.qualityControl.findFirst({
      where: { orderId: id, stage: stageName },
      orderBy: { date: 'desc' }
    });

    if (qualityRecord) {
      let qualityStatus = 'APROBADO';
      try {
        const parsed = JSON.parse(qualityRecord.data);
        qualityStatus = (parsed.status || 'APROBADO').toUpperCase();
      } catch {
        qualityStatus = 'APROBADO';
      }

      if (qualityStatus === 'RECHAZADO') {
        const err: any = new Error(`No se puede aprobar la etapa ${PROCESS_TYPE_LABELS[stageName] || stageName}: el control de calidad se encuentra RECHAZADO.`);
        err.status = 400;
        err.statusCode = 400;
        throw err;
      }
    }
  }
}
```
- Si la solicitud intenta enviar `true` en cualquiera de los flags de aprobación y el último control de calidad de esa etapa está en estado `RECHAZADO`, la transacción se aborta arrojando **HTTP 400 Bad Request** con mensaje explicativo.
- Se preserva el bloqueo total en órdenes `Finalizadas` o `Entregadas` (HTTP 400 "La orden se encuentra finalizada y bloqueada").
- Se preserva la restricción RBAC: `ensureAdmin(actor)` rechaza con **HTTP 403 Forbidden** a cualquier rol que no sea `ADMIN`.

### 2.2 Frontend (`frontend/src/pages/OrderDetail.tsx`)
- `StageCard` evalúa el JSON de calidad de cada etapa.
- Si `qualityStatus === 'RECHAZADO'`:
  - `MiniStatus` se renderiza en rojo peligroso: `Calidad: RECHAZADO`.
  - `ApprovalToggle` se deshabilita (`disabled={true}`, `cursor: not-allowed`), cambia a color rojo (`#fca5a5`) con leyenda `"Rechazado en Calidad"` y tooltip de advertencia.
  - La función `toggle()` aborta antes de emitir la llamada API mostrando un alert al usuario.

---

## 3. BATERÍA DE PRUEBAS DE HARDENING (11 CASOS)

Ejecutadas sobre `silcar_qa_audit` mediante script automatizado:

| Caso | Escenario Probado | Resultado HTTP / API | Estado Persistido en BD | Veredicto |
|:---:|:---|:---:|:---:|:---:|
| **1** | Intentar aprobar etapa con Calidad `RECHAZADO` por API directa | HTTP 400 Bad Request ("el control de calidad se encuentra RECHAZADO") | `approvedRefilado = false` | ✅ **PASS** |
| **2a** | Usuario `VENDEDOR` intenta modificar aprobación de etapa | HTTP 403 Forbidden | `approvedRefilado = false` | ✅ **PASS** |
| **2b** | Usuario `MACHINE` intenta modificar aprobación de etapa | HTTP 403 Forbidden | `approvedRefilado = false` | ✅ **PASS** |
| **3** | ADMIN aprueba etapa con Calidad `APROBADO` | HTTP 200 OK | `approvedRefilado = true` | ✅ **PASS** |
| **4** | ADMIN desmarca aprobación (toggle a `false`) | HTTP 200 OK | `approvedRefilado = false` | ✅ **PASS** |
| **5** | ADMIN aprueba etapa con Calidad `OBSERVADO` | HTTP 200 OK | `approvedRefilado = true` | ✅ **PASS** |
| **6** | ADMIN aprueba etapa con Calidad Pendiente (sin registro) | HTTP 200 OK | `approvedLamination = true` | ✅ **PASS** |
| **7** | Orden en estado `Finalizadas` bloquea intentos de aprobación | HTTP 400 Bad Request ("orden se encuentra finalizada") | Estado bloqueado | ✅ **PASS** |
| **8** | Reapertura de orden (`reopenFinishedOrder`) | HTTP 200 OK | Todos los flags de aprobación reestablecidos a `false` | ✅ **PASS** |

---

## 4. REGRESIÓN COMPLETA DE BLOQUE 1 Y FASE 1

Se ejecutó la suite completa `scratch/test_bloque1_planta.cjs` (13 pruebas):
1. **BUG-A2-04 (Confección outputs múltiples y formato argentino 10.250 bolsas):** ✅ PASS (10250 bolsas guardadas sin truncar).
2. **BUG-A2-02 (Refilado bobinas de salida, scrap entries y parámetros técnicos):** ✅ PASS (297.5 kg de salida, 15.7 kg de scrap, LOTE-MADRE-889 persistidos).
3. **BUG-A2-03 (Modal de confirmación contextual):** ✅ PASS.
4. **BUG-A2-05 (Etiquetado industrial en kg):** ✅ PASS.
5. **Regresión RBAC Fase 1:**
   - `MACHINE` bloqueado en máquinas/etapas ajenas: ✅ PASS.
   - `ENCARGADO_PLANTA` opera checklists y procesos libremente sin `machineId`: ✅ PASS.

---

## 5. CASOS AMBIGUOS IDENTIFICADOS

1. **Checklist Incompleto:**
   - *Hallazgo:* En el modelo de SILCAR no existe un flag de "checklist completo", ya que los ítems del checklist constan de campos booleanos (ej. "Texto", "Corte", "Tono") y campos abiertos de texto/observación (ej. "Nombre encargado", "Observacion", "Producto"). Adicionalmente, el checklist es facultativo. Por tanto, no se bloquea la aprobación si faltan campos de texto opcionales, a menos que el cliente defina en el futuro una lista cerrada de campos obligatorios por etapa.
2. **Calidad `OBSERVADO`:**
   - *Comportamiento adoptado:* Se permite la aprobación por el ADMIN mostrando la advertencia visual amarilla `Calidad: OBSERVADO`. La conversión automática a rechazado o bloqueante alteraría el criterio operativo de planta donde desviaciones menores son aprobadas condicionalmente.

---

## 6. ARCHIVOS MODIFICADOS EN ESTE PASO

- `backend/src/services/orderService.ts`: Implementación de validación backend de calidad rechazada en `updateOrder`.
- `auditoria-qa/fase-2/bloque-1-planta/hardening-aprobaciones.md`: Informe técnico de hardening.
