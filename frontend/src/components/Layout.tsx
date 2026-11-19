import React, { useState } from 'react';
import { Sidebar } from './Sidebar';
import { User, Bell, LogOut, Menu } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { getContrastTextColor } from '../utils/userColor';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const badgeBackground = user?.badgeColor || 'var(--primary)';
  const badgeForeground = getContrastTextColor(user?.badgeColor);
  const roleLabel = user?.role === 'ADMIN'
    ? 'Administrador'
    : user?.role === 'ENCARGADO_PLANTA'
      ? 'Encargado de Planta'
      : user?.role === 'VENDEDOR'
        ? 'Vendedor'
        : 'Operario de Máquina';

  return (
    <div className="layout-wrapper" style={{ display: 'flex', minHeight: '100vh', width: '100%' }}>
      <Sidebar isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} />
      <div className="main-content-wrapper" style={{ flex: 1, minWidth: 0, width: '100%', marginLeft: 260, display: 'flex', flexDirection: 'column', transition: 'margin-left 0.3s' }}>
        <header className="header-wrapper" style={{ 
          minHeight: 64, 
          borderBottom: '1px solid var(--border)', 
          display: 'flex', 
          alignItems: 'center', 
          padding: '0.5rem 2rem', 
          justifyContent: 'space-between',
          gap: '0.75rem',
          backgroundColor: 'rgba(15, 23, 42, 0.8)',
          backdropFilter: 'blur(8px)',
          position: 'sticky',
          top: 0,
          zIndex: 90
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flexWrap: 'wrap' }}>
            <button 
              className="mobile-menu-btn" 
              onClick={() => setIsMobileMenuOpen(true)}
              style={{ background: 'none', color: 'var(--text-main)', display: 'none', padding: '0.5rem', flexShrink: 0 }}
            >
              <Menu size={24} />
            </button>
            <h2 className="header-title" style={{ fontSize: '1.1rem', fontWeight: 600, margin: 0 }}>Planta Industrial - Belén</h2>
            {user?.role === 'MACHINE' ? (
              <span
                className="header-user-badge"
                title={`Usuario: ${user.name}`}
                style={{
                  fontSize: '0.75rem',
                  backgroundColor: badgeBackground,
                  color: badgeForeground,
                  padding: '0.2rem 0.6rem',
                  borderRadius: '4px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                MÁQUINA: {user.machine?.code}
              </span>
            ) : user && (
              <span
                className="header-user-badge"
                title={`Usuario: ${user.name}`}
                style={{
                  fontSize: '0.75rem',
                  backgroundColor: badgeBackground,
                  color: badgeForeground,
                  padding: '0.2rem 0.6rem',
                  borderRadius: '4px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {roleLabel.toUpperCase()}
              </span>
            )}
          </div>
          <div className="mobile-header-actions" style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', color: 'var(--text-muted)', flexShrink: 0 }}>
            <span title="Sin notificaciones pendientes" style={{ display: 'flex', alignItems: 'center', opacity: 0.6 }}>
              <Bell size={20} />
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div className="mobile-hidden" style={{ textAlign: 'right' }}>
                <p style={{ fontSize: '0.75rem', margin: 0 }}>
                  {roleLabel}
                </p>
              </div>
              <div style={{ width: 32, height: 32, borderRadius: '50%', backgroundColor: badgeBackground, display: 'flex', alignItems: 'center', justifyContent: 'center', color: badgeForeground }}>
                 <User size={18} />
              </div>
              <button 
                onClick={logout}
                style={{ 
                  background: 'none', 
                  color: 'var(--text-muted)', 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '0.5rem',
                  fontSize: '0.75rem',
                  marginLeft: '0.5rem'
                }}
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>
        <main className="main-padding" style={{ padding: '2rem', flex: 1, overflowX: 'hidden' }}>
          {children}
        </main>
      </div>
    </div>
  );
};
