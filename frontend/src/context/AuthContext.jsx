import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { TOKEN_STORAGE_KEY, api, extractApiError, registerTokenProvider } from '../lib/api';

const AuthContext = createContext(null);

export function getRoleDestination(role) {
  switch (role) {
    case 'CONTRACTOR':
      return { label: 'Contractor Workspace', path: '/rfis', description: 'Raise & resubmit RFIs' };
    case 'ENGINEER':
      return {
        label: 'Engineer Inspection Queue',
        path: '/rfis?status=SUBMITTED',
        description: 'Schedule, inspect & approve RFIs',
      };
    case 'PROJECT_MANAGER':
      return {
        label: 'PM Progress Dashboard',
        path: '/dashboard',
        description: 'Track planned vs actual & stuck stretches',
      };
    case 'ADMIN':
      return {
        label: 'Admin Console',
        path: '/admin',
        description: 'Manage packages, layers & user roles',
      };
    default:
      return { label: 'Open Dashboard', path: '/dashboard', description: 'View project progress' };
  }
}

export function AuthStateProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '');
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    registerTokenProvider(() => token || localStorage.getItem(TOKEN_STORAGE_KEY));
  }, [token]);

  const refreshUser = useCallback(async () => {
    const activeToken = token || localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!activeToken) {
      setUser(null);
      setAuthError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setAuthError(null);
    try {
      const res = await api.get('/auth/me');
      setUser(res.data.user);
    } catch (err) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      setToken('');
      setUser(null);
      setAuthError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    const { token: nextToken, user: loggedInUser } = res.data;
    localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
    setToken(nextToken);
    setUser(loggedInUser);
    setAuthError(null);
    return loggedInUser;
  };

  const register = async ({ name, email, password }) => {
    const res = await api.post('/auth/register', { name, email, password });
    if (res.data?.token && res.data?.user) {
      localStorage.setItem(TOKEN_STORAGE_KEY, res.data.token);
      setToken(res.data.token);
      setUser(res.data.user);
      setAuthError(null);
    }
    return res.data;
  };

  const logout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken('');
    setUser(null);
    setAuthError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(user && token),
        loading,
        authError,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAppAuth() {
  return useContext(AuthContext);
}
