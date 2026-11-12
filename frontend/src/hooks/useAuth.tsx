import React, { createContext, useContext, useEffect, useState } from 'react';
import api from '../services/api';
import { normalizeRole, type AppRole } from '../utils/authRole';

interface User {
  id: number;
  username: string;
  name: string;
  role: AppRole;
  badgeColor?: string | null;
  token?: string;
  machine?: {
    id: number;
    code: string;
    name: string;
    type: string;
  };
}

interface AuthContextType {
  user: User | null;
  login: (userData: User) => void;
  logout: () => void;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const getSavedUser = (): User | null => {
  const savedUser = localStorage.getItem('silcar_user');
  if (!savedUser) return null;

  try {
    const parsedUser = JSON.parse(savedUser);
    const normalizedUser = { ...parsedUser, role: normalizeRole(parsedUser.role) };
    localStorage.setItem('silcar_user', JSON.stringify(normalizedUser));
    return normalizedUser;
  } catch {
    localStorage.removeItem('silcar_user');
    return null;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => getSavedUser());
  const [loading] = useState(false);

  useEffect(() => {
    if (!user?.token || user?.badgeColor) return;

    let cancelled = false;
    api.get('/auth/me')
      .then((res) => {
        if (cancelled || !res.data) return;
        setUser((prev) => {
          if (!prev) return prev;
          const updated: User = {
            ...prev,
            name: res.data.name ?? prev.name,
            role: normalizeRole(res.data.role ?? prev.role),
            badgeColor: res.data.badgeColor ?? prev.badgeColor,
            machine: res.data.machine ?? prev.machine,
          };
          localStorage.setItem('silcar_user', JSON.stringify(updated));
          return updated;
        });
      })
      .catch(() => {
        // Non-fatal: 401 is handled by api interceptor
      });

    return () => {
      cancelled = true;
    };
  }, [user?.token, user?.badgeColor]);

  const login = (userData: User) => {
    const normalizedUser = { ...userData, role: normalizeRole(userData.role) };
    setUser(normalizedUser);
    localStorage.setItem('silcar_user', JSON.stringify(normalizedUser));
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem('silcar_user');
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
