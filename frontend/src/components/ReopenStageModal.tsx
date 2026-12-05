import React, { useEffect, useState } from 'react';
import { RotateCcw, AlertCircle, RefreshCw, X, ShieldAlert } from 'lucide-react';

interface ReopenStageModalProps {
  open: boolean;
  orderNumber: string;
  stageLabel: string;
  loading?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

export const ReopenStageModal: React.FC<ReopenStageModalProps> = ({
  open,
  orderNumber,
  stageLabel,
  loading = false,
  error = null,
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setValidationError(null);
    }
  }, [open, orderNumber, stageLabel]);

  if (!open) return null;

  const trimmed = reason.trim();
  const canSubmit = trimmed.length >= 3 && !loading;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trimmed.length < 3) {
      setValidationError('Debe ingresar un motivo obligatorio para reabrir la etapa (mínimo 3 caracteres).');
      return;
    }
    setValidationError(null);
    onConfirm(trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reopen-stage-modal-title"
      data-testid="reopen-stage-modal"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(2, 6, 23, 0.82)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1350,
        padding: '1rem',
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="card"
        style={{
          width: '100%',
          maxWidth: '540px',
          backgroundColor: 'var(--bg-card, #1e293b)',
          border: '1px solid rgba(245, 158, 11, 0.45)',
          borderRadius: '14px',
          padding: '1.5rem',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.55)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#fbbf24',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <RotateCcw size={22} />
            </div>
            <div>
              <h3 id="reopen-stage-modal-title" style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>
                Reabrir etapa: {stageLabel}
              </h3>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                Orden #{orderNumber} — Acción exclusiva de Administración con auditoría.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Cerrar ventana"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', padding: '0.25rem', cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        <div
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '0.9rem 1rem',
            fontSize: '0.86rem',
            color: 'var(--text-muted)',
            lineHeight: 1.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
            <ShieldAlert size={16} color="#fbbf24" style={{ marginTop: '0.15rem', flexShrink: 0 }} />
            <div>
              Se reabrirá <strong style={{ color: 'var(--text-main)' }}>únicamente la etapa {stageLabel}</strong> para corregir sus registros (bobinas, tintas, métricas y KG) sin modificar otras etapas ni reabrir la orden completa.
              <br />
              <strong style={{ color: '#86efac' }}>Todos los registros previos se conservarán intactos y la operación quedará auditada.</strong>
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="reopen-stage-reason-input" className="label" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Motivo de reapertura de etapa *</span>
            <span style={{ fontWeight: 500, textTransform: 'none', color: 'var(--text-muted)' }}>Obligatorio</span>
          </label>
          <textarea
            id="reopen-stage-reason-input"
            data-testid="reopen-stage-reason-input"
            name="reopenStageReason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (validationError && e.target.value.trim().length >= 3) {
                setValidationError(null);
              }
            }}
            placeholder="Ej: El operario cargó mal el peso de la bobina 2 y faltó registrar una tinta utilizada."
            className="input"
            rows={3}
            required
            disabled={loading}
            autoFocus
            style={{ minHeight: '92px', resize: 'vertical' }}
          />
        </div>

        {(validationError || error) && (
          <div
            data-testid="reopen-stage-error"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.5rem',
              padding: '0.75rem 0.9rem',
              borderRadius: '8px',
              backgroundColor: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: '#fca5a5',
              fontSize: '0.85rem',
              lineHeight: 1.45,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
            <span>{validationError || error}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="btn btn-secondary"
            style={{ padding: '0.7rem 1.25rem', fontWeight: 700 }}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            data-testid="confirm-reopen-stage-btn"
            className="btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.7rem 1.35rem',
              fontWeight: 800,
              backgroundColor: '#f59e0b',
              color: '#0f172a',
              opacity: canSubmit ? 1 : 0.5,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
            }}
          >
            {loading ? <RefreshCw size={16} className="animate-spin" /> : <RotateCcw size={16} />}
            <span>{loading ? 'Reabriendo etapa...' : 'Confirmar reapertura de etapa'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
