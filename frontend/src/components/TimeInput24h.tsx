import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { isValidTime24h } from '../utils/dateTime';

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_STEP_5 = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

interface TimeInput24hProps {
  name?: string;
  value: string; // HH:mm (24h) or ''
  onChange: (time24: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
}

export const TimeInput24h: React.FC<TimeInput24hProps> = ({
  name,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = 'HH:mm',
  title,
  className = 'input',
  style,
  ariaLabel,
}) => {
  const [text, setText] = useState<string>(value || '');
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(value || '');
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const syncValidity = (val: string) => {
    if (!inputRef.current) return;
    if (!val.trim()) {
      inputRef.current.setCustomValidity('');
      return;
    }
    inputRef.current.setCustomValidity(
      isValidTime24h(val) ? '' : 'Ingrese una hora válida en formato 24 h (00:00 a 23:59)'
    );
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
    let formatted = digits;
    if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}:${digits.slice(2)}`;
    }
    setText(formatted);
    syncValidity(formatted);

    if (!formatted) {
      onChange('');
      return;
    }

    if (formatted.length === 5 && isValidTime24h(formatted)) {
      onChange(formatted);
    } else if (value) {
      // Clear committed time until valid 5-char HH:mm is entered so duration doesn't stay stale
      onChange('');
    }
  };

  const handleBlur = () => {
    const trimmed = text.trim();
    if (!trimmed) {
      syncValidity('');
      if (value) onChange('');
      return;
    }
    // Support quick typing like "8:30" or "9" -> normalize to "08:30" / "09:00"
    const colonMatch = trimmed.match(/^(\d{1,2}):(\d{1,2})$/);
    if (colonMatch) {
      const h = parseInt(colonMatch[1], 10);
      const m = parseInt(colonMatch[2], 10);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        const normalized = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        setText(normalized);
        syncValidity(normalized);
        onChange(normalized);
        return;
      }
    }
    syncValidity(trimmed);
  };

  const [selectedHour, selectedMinute] = isValidTime24h(value)
    ? value.split(':')
    : ['08', '00'];

  const handleSelectHour = (hour: string) => {
    const minute = isValidTime24h(value) ? value.split(':')[1] : '00';
    const next = `${hour}:${minute}`;
    setText(next);
    syncValidity(next);
    onChange(next);
  };

  const handleSelectMinute = (minute: string) => {
    const hour = isValidTime24h(value) ? value.split(':')[0] : selectedHour;
    const next = `${hour}:${minute}`;
    setText(next);
    syncValidity(next);
    onChange(next);
    setOpen(false);
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <input
        ref={inputRef}
        type="text"
        name={name}
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        title={title || 'Formato 24 horas (HH:mm, ej: 13:45)'}
        aria-label={ariaLabel || title || name || 'Hora en formato 24 horas (HH:mm)'}
        className={className}
        style={{ paddingRight: '2.6rem', ...style }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!open && containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            setAlignRight(rect.left + 224 > window.innerWidth);
          }
          setOpen((prev) => !prev);
        }}
        title="Seleccionar hora (24 h)"
        aria-label="Seleccionar hora en formato 24 horas"
        style={{
          position: 'absolute',
          right: '0.45rem',
          top: '50%',
          transform: 'translateY(-50%)',
          background: 'none',
          border: 'none',
          color: 'var(--text-muted)',
          padding: '0.35rem',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}
      >
        <Clock size={16} />
      </button>

      {open && !disabled && (
        <div
          role="dialog"
          aria-label="Selector de hora 24 horas"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: alignRight ? 'auto' : 0,
            right: alignRight ? 0 : 'auto',
            zIndex: 1200,
            width: '216px',
            maxWidth: 'min(216px, 85vw)',
            backgroundColor: '#0f172a',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '0.65rem',
            boxShadow: '0 16px 32px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            <span>Formato 24 h</span>
            <span style={{ color: 'var(--accent)' }}>{isValidTime24h(value) ? value : '--:--'}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textAlign: 'center', marginBottom: '0.25rem' }}>
                Hora
              </div>
              <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px', paddingRight: '2px' }}>
                {HOURS_24.map((h) => {
                  const active = isValidTime24h(value) && selectedHour === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => handleSelectHour(h)}
                      style={{
                        padding: '0.32rem 0',
                        borderRadius: '6px',
                        fontSize: '0.82rem',
                        fontWeight: active ? 800 : 500,
                        backgroundColor: active ? 'var(--primary)' : 'rgba(255,255,255,0.03)',
                        color: active ? '#ffffff' : 'var(--text-main)',
                      }}
                    >
                      {h}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700, textAlign: 'center', marginBottom: '0.25rem' }}>
                Min
              </div>
              <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px', paddingRight: '2px' }}>
                {MINUTES_STEP_5.map((m) => {
                  const active = isValidTime24h(value) && selectedMinute === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSelectMinute(m)}
                      style={{
                        padding: '0.32rem 0',
                        borderRadius: '6px',
                        fontSize: '0.82rem',
                        fontWeight: active ? 800 : 500,
                        backgroundColor: active ? 'var(--primary)' : 'rgba(255,255,255,0.03)',
                        color: active ? '#ffffff' : 'var(--text-main)',
                      }}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
