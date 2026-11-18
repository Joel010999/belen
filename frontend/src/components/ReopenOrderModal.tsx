import React, { useEffect, useState } from 'react';
import { RotateCcw, AlertCircle, RefreshCw, X } from 'lucide-react';

interface ReopenOrderModalProps {
  open: boolean;
  orderNumber: string;
  loading?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

export const ReopenOrderModal: React.FC<ReopenOrderModalProps> = ({
  open,
  orderNumber,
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
  }, [open, orderNumber]);

  if (!open) return null;

  const trimmed = reason.trim();
  const canSubmit = trimmed.length >= 3 && !loading;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trimmed.length < 3) {
      setValidationError('Debe ingresar un motivo de reapertura (mínimo 3 caracteres).');
      return;
    }
    setValidationError(null);
    onConfirm(trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reopen-order-modal-title"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(2, 6, 23, 0.82)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1300,
        padding: '1rem',
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="card"
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: 'var(--bg-card, #1e293b)',
          border: '1px solid var(--border)',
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
                border: '1px solid rgba(245, 158, 11, 0.4)',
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
              <h3 id="reopen-order-modal-title" style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>
                Reabrir orden #{orderNumber}
              </h3>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                Acción exclusiva de Administración con registro en auditoría.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Cerrar ventana"
            style={{ background: 'none', color: 'var(--text-muted)', padding: '0.25rem' }}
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
            fontSize: '0.88rem',
            color: 'var(--text-muted)',
            lineHeight: 1.5,
          }}
        >
          Al confirmar, la orden volverá al estado operativo <strong style={{ color: 'var(--text-main)' }}>En proceso</strong> y se habilitará nuevamente la carga de producción, tiempos, checklist, calidad y consumos.
          <br />
          <strong style={{ color: '#86efac' }}>Todos los registros ya cargados se conservarán intactos.</strong>
        </div>

        <div>
          <label htmlFor="reopen-reason-input" className="label" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Motivo de reapertura *</span>
            <span style={{ fontWeight: 500, textTransform: 'none', color: 'var(--text-muted)' }}>Obligatorio</span>
          </label>
          <textarea
            id="reopen-reason-input"
            name="reopenReason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (validationError && e.target.value.trim().length >= 3) {
                setValidationError(null);
              }
            }}
            placeholder="Ej: La orden fue finalizada por error antes de registrar los últimos metros producidos y los controles finales."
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
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.7rem 0.9rem',
              borderRadius: '8px',
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#fca5a5',
              fontSize: '0.85rem',
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{validationError || error}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.25rem' }}>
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
            <span>{loading ? 'Reabriendo...' : 'Confirmar reapertura'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
