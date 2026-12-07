import * as React from 'react';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  isMockUser: boolean;
}

export interface AuthContextValue {
  user: AuthUser | null;
  isInitializing: boolean;
  authError: string | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

export const AuthContext = React.createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
