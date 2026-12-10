import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown } from 'lucide-react';

interface Option {
  id: string | number;
  name: string;
  code?: string;
  [key: string]: any;
}

interface SearchableSelectProps {
  options: Option[];
  value: string | number;
  onChange: (id: string) => void;
  placeholder: string;
  label?: string;
  required?: boolean;
  name: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({ 
  options, 
  value, 
  onChange, 
  placeholder, 
  name,
  required 
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 240 });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find(o => String(o.id) === String(value));

  const updateMenuPosition = useCallback(() => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const width = Math.min(rect.width, window.innerWidth - 16);
    const estimatedHeight = Math.min(300, menuRef.current?.offsetHeight || 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow < estimatedHeight + 12 && rect.top > spaceBelow
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setMenuPos({ top, left, width });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [isOpen, updateMenuPosition]);

  const filteredOptions = options.filter(o => 
    o.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    (o.code && o.code.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <div 
        className="input" 
        onClick={() => setIsOpen(!isOpen)}
        style={{ 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center', 
          cursor: 'pointer',
          borderColor: isOpen ? 'var(--primary)' : 'var(--border)'
        }}
      >
        <span style={{ color: selectedOption ? 'inherit' : 'var(--text-muted)' }}>
          {selectedOption ? `${selectedOption.name} (${selectedOption.code})` : placeholder}
        </span>
        <ChevronDown size={18} style={{ opacity: 0.5, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </div>

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div ref={menuRef} className="card" style={{ 
          position: 'fixed', 
          top: `${menuPos.top}px`, 
          left: `${menuPos.left}px`, 
          width: `${menuPos.width}px`,
          zIndex: 2200, 
          padding: '0.5rem',
          boxShadow: '0 20px 42px rgba(0,0,0,0.65)',
          maxHeight: '300px',
          overflowY: 'auto'
        }}>
          <div style={{ position: 'relative', marginBottom: '0.5rem' }}>
            <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }} />
            <input 
              autoFocus
              type="text" 
              className="input" 
              placeholder="Escribe para buscar..." 
              style={{ padding: '0.4rem 0.5rem 0.4rem 2rem', fontSize: '0.85rem' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onClick={(e) => e.stopPropagation()}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {filteredOptions.length > 0 ? (
              filteredOptions.map(option => (
                <div 
                  key={option.id}
                  onClick={() => {
                    onChange(String(option.id));
                    setIsOpen(false);
                    setSearchTerm('');
                  }}
                  style={{ 
                    padding: '0.6rem 0.75rem', 
                    borderRadius: '4px', 
                    cursor: 'pointer',
                    fontSize: '0.875rem',
                    backgroundColor: String(value) === String(option.id) ? 'var(--primary)' : 'transparent',
                    color: String(value) === String(option.id) ? 'white' : 'inherit',
                  }}
                  onMouseEnter={(e) => {
                    if (String(value) !== String(option.id)) {
                      e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.05)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (String(value) !== String(option.id)) {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }
                  }}
                >
                  <p style={{ fontWeight: 700, margin: 0 }}>{option.name}</p>
                  <p style={{ fontSize: '0.75rem', opacity: 0.7, margin: 0 }}>Código: {option.code}</p>
                </div>
              ))
            ) : (
              <div style={{ padding: '1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                No se encontraron resultados
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
      {/* Hidden input for form requirement */}
      <input type="hidden" name={name} value={value} required={required} />
    </div>
  );
};
