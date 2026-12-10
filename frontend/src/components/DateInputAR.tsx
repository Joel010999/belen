import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  getTodayLocalISO,
  isoToDisplayDateAR,
  parseDisplayDateARToISO,
} from '../utils/dateTime';

const MONTHS_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const WEEKDAYS_ES = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

interface DateInputARProps {
  name?: string;
  value: string; // YYYY-MM-DD or ''
  onChange: (isoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
}

const getInitialViewMonth = (isoValue: string) => {
  const refIso = isoValue || getTodayLocalISO();
  const [y, m] = refIso.split('-').map(Number);
  if (y && m) return { year: y, month: m - 1 };
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
};

export const DateInputAR: React.FC<DateInputARProps> = ({
  name,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = 'DD/MM/AAAA',
  title,
  className = 'input',
  style,
  ariaLabel,
}) => {
  const [displayText, setDisplayText] = useState<string>(() => isoToDisplayDateAR(value));
  const [open, setOpen] = useState(false);
  const [popupPos, setPopupPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 272 });
  const [view, setView] = useState(() => getInitialViewMonth(value));
  const containerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const updatePopupPosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const width = Math.min(272, Math.max(240, window.innerWidth - 16));
    const estimatedHeight = popupRef.current?.offsetHeight || 312;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    let top = rect.bottom + 6;
    if (spaceBelow < estimatedHeight + 12 && spaceAbove > spaceBelow) {
      top = Math.max(8, rect.top - estimatedHeight - 6);
    } else if (top + estimatedHeight > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - estimatedHeight - 8);
    }
    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, rect.right - width);
    }
    if (left < 8) left = 8;
    setPopupPos({ top, left, width });
  }, []);

  useEffect(() => {
    setDisplayText(isoToDisplayDateAR(value));
    if (value) {
      setView(getInitialViewMonth(value));
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    updatePopupPosition();
    const rafId = window.requestAnimationFrame(updatePopupPosition);
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popupRef.current || !popupRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', updatePopupPosition);
    window.addEventListener('scroll', updatePopupPosition, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', updatePopupPosition);
      window.removeEventListener('scroll', updatePopupPosition, true);
    };
  }, [open, updatePopupPosition]);

  const syncValidity = (text: string) => {
    if (!inputRef.current) return;
    if (!text.trim()) {
      inputRef.current.setCustomValidity('');
      return;
    }
    const parsed = parseDisplayDateARToISO(text);
    inputRef.current.setCustomValidity(parsed ? '' : 'Ingrese una fecha válida en formato DD/MM/AAAA');
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }

    setDisplayText(formatted);
    syncValidity(formatted);

    if (!formatted) {
      onChange('');
      return;
    }

    if (formatted.length === 10) {
      const parsedIso = parseDisplayDateARToISO(formatted);
      if (parsedIso) {
        onChange(parsedIso);
        setView(getInitialViewMonth(parsedIso));
      }
    }
  };

  const handleBlur = () => {
    if (!displayText.trim()) {
      if (value) onChange('');
      syncValidity('');
      return;
    }
    const parsed = parseDisplayDateARToISO(displayText);
    if (parsed) {
      setDisplayText(isoToDisplayDateAR(parsed));
      if (parsed !== value) onChange(parsed);
      syncValidity(isoToDisplayDateAR(parsed));
    } else {
      syncValidity(displayText);
    }
  };

  const selectDate = (year: number, monthIndex: number, day: number) => {
    const iso = `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const display = isoToDisplayDateAR(iso);
    setDisplayText(display);
    syncValidity(display);
    onChange(iso);
    setOpen(false);
  };

  const prevMonth = () => {
    setView((prev) =>
      prev.month === 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: prev.month - 1 }
    );
  };

  const nextMonth = () => {
    setView((prev) =>
      prev.month === 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: prev.month + 1 }
    );
  };

  // Build Monday-first calendar grid
  const firstDayJs = new Date(Date.UTC(view.year, view.month, 1)).getUTCDay(); // 0=Sun..6=Sat
  const startOffset = (firstDayJs + 6) % 7; // 0=Mon..6=Sun
  const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
  const todayIso = getTodayLocalISO();

  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <input
        ref={inputRef}
        type="text"
        name={name}
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        value={displayText}
        onChange={handleTextChange}
        onBlur={handleBlur}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        title={title || 'Formato DD/MM/AAAA'}
        aria-label={ariaLabel || title || name || 'Fecha (DD/MM/AAAA)'}
        className={className}
        style={{ paddingRight: '2.6rem', ...style }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!open) {
            setView(getInitialViewMonth(value));
            updatePopupPosition();
          }
          setOpen((prev) => !prev);
        }}
        title="Abrir calendario"
        aria-label="Abrir calendario"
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
        <Calendar size={16} />
      </button>

      {open && !disabled && typeof document !== 'undefined' && createPortal(
        <div
          ref={popupRef}
          role="dialog"
          aria-label="Selector de fecha"
          style={{
            position: 'fixed',
            top: `${popupPos.top}px`,
            left: `${popupPos.left}px`,
            zIndex: 2200,
            width: `${popupPos.width}px`,
            maxWidth: 'calc(100vw - 16px)',
            backgroundColor: '#0f172a',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '0.75rem',
            boxShadow: '0 20px 42px rgba(0, 0, 0, 0.65)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem', gap: '0.35rem' }}>
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Mes anterior"
              style={{ background: 'rgba(255,255,255,0.06)', color: 'var(--text-main)', padding: '0.3rem', borderRadius: '6px', display: 'inline-flex' }}
            >
              <ChevronLeft size={16} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-main)' }}>
              <span>{MONTHS_ES[view.month]}</span>
              <input
                type="number"
                aria-label="Año"
                value={view.year}
                onChange={(e) => {
                  const y = parseInt(e.target.value, 10);
                  if (Number.isInteger(y) && y >= 1900 && y <= 2100) {
                    setView((prev) => ({ ...prev, year: y }));
                  }
                }}
                style={{
                  width: '66px',
                  padding: '0.15rem 0.3rem',
                  fontSize: '0.82rem',
                  textAlign: 'center',
                  backgroundColor: 'rgba(30, 41, 59, 0.9)',
                  border: '1px solid var(--border)',
                  borderRadius: '6px',
                  color: 'var(--text-main)',
                }}
              />
            </div>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Mes siguiente"
              style={{ background: 'rgba(255,255,255,0.06)', color: 'var(--text-main)', padding: '0.3rem', borderRadius: '6px', display: 'inline-flex' }}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px', textAlign: 'center', marginBottom: '0.35rem' }}>
            {WEEKDAYS_ES.map((wd) => (
              <span key={wd} style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', padding: '0.2rem 0' }}>
                {wd}
              </span>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '3px' }}>
            {cells.map((day, idx) => {
              if (day === null) return <span key={`empty-${idx}`} />;
              const cellIso = `${String(view.year).padStart(4, '0')}-${String(view.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const isSelected = cellIso === value;
              const isToday = cellIso === todayIso;
              return (
                <button
                  key={cellIso}
                  type="button"
                  onClick={() => selectDate(view.year, view.month, day)}
                  style={{
                    padding: '0.4rem 0',
                    fontSize: '0.8rem',
                    fontWeight: isSelected || isToday ? 800 : 500,
                    borderRadius: '6px',
                    backgroundColor: isSelected
                      ? 'var(--primary)'
                      : isToday
                        ? 'rgba(56, 189, 248, 0.16)'
                        : 'transparent',
                    color: isSelected ? '#ffffff' : isToday ? 'var(--accent)' : 'var(--text-main)',
                    border: isToday && !isSelected ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent',
                  }}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.65rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border)' }}>
            <button
              type="button"
              onClick={() => {
                const today = getTodayLocalISO();
                const [y, m, d] = today.split('-').map(Number);
                selectDate(y, m - 1, d);
              }}
              style={{ background: 'none', color: 'var(--accent)', fontSize: '0.78rem', fontWeight: 700, padding: '0.2rem 0.4rem' }}
            >
              Hoy
            </button>
            {!required && (
              <button
                type="button"
                onClick={() => {
                  setDisplayText('');
                  syncValidity('');
                  onChange('');
                  setOpen(false);
                }}
                style={{ background: 'none', color: 'var(--text-muted)', fontSize: '0.78rem', fontWeight: 600, padding: '0.2rem 0.4rem' }}
              >
                Limpiar
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
