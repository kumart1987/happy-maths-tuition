import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getToken, setToken } from '../../lib/api';
import type { AuthUser, UserRole } from '../../types';

export interface ChildSummary {
  id: string;
  name: string;
  class_level: string;
  batch_id: string | null;
  batch_name?: string | null;
}

interface AuthCtx {
  user: AuthUser | null;
  childrenList: ChildSummary[];
  selectedChildId: string;
  setSelectedChildId: (id: string) => void;
  loading: boolean;
  login: (role: UserRole, mobile: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthCtx>({
  user: null,
  childrenList: [],
  selectedChildId: '',
  setSelectedChildId: () => {},
  loading: true,
  login: async () => {
    throw new Error('AuthProvider missing');
  },
  logout: () => {},
  refreshMe: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [childrenList, setChildrenList] = useState<ChildSummary[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setChildrenList([]);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{ user: AuthUser; children: ChildSummary[] }>('/auth/me');
      setUser(data.user);
      setChildrenList(data.children || []);
      if (data.children?.length && !data.children.some((c) => c.id === selectedChildId)) {
        setSelectedChildId(data.children[0].id);
      }
    } catch {
      setToken(null);
      setUser(null);
      setChildrenList([]);
    } finally {
      setLoading(false);
    }
  }, [selectedChildId]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = async (role: UserRole, mobile: string, password: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role, mobile, password }),
    });
    setToken(res.token);
    await refreshMe();
    return res.user;
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setChildrenList([]);
    setSelectedChildId('');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        childrenList,
        selectedChildId,
        setSelectedChildId,
        loading,
        login,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
