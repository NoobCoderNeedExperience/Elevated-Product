import {
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import * as React from 'react';
import { mapFirebaseAuthErrorVi } from '@/services/api/errors';
import { getFirebaseAuthInstance } from '@/services/auth/firebase';
import { useAppRuntime } from './app-runtime-context';
import { AuthContext, type AuthUser } from './auth-context';

const MOCK_AUTH_SESSION_KEY = 'elevated_dev_mock_auth_user';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { config, queryClient, setTokenProvider } = useAppRuntime();
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [isInitializing, setIsInitializing] = React.useState(true);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const firebaseUserRef = React.useRef<User | null>(null);

  const handleAuthFailure = React.useCallback(() => {
    firebaseUserRef.current = null;
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  React.useEffect(() => {
    if (config.mode === 'mock') {
      setTokenProvider(async () => 'mock-dev-token', handleAuthFailure);
      const saved =
        typeof window !== 'undefined'
          ? window.sessionStorage.getItem(MOCK_AUTH_SESSION_KEY)
          : null;
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as AuthUser;
          setUser(parsed);
        } catch {
          window.sessionStorage.removeItem(MOCK_AUTH_SESSION_KEY);
        }
      }
      setIsInitializing(false);
      return;
    }

    const auth = getFirebaseAuthInstance(config);
    if (!auth) {
      setAuthError(
        'Chưa cấu hình Firebase Web SDK (VITE_FIREBASE_API_KEY / PROJECT_ID / AUTH_DOMAIN).',
      );
      setIsInitializing(false);
      return;
    }

    setTokenProvider(async (forceRefresh = false) => {
      const current = auth.currentUser ?? firebaseUserRef.current;
      if (!current) return null;
      try {
        return await current.getIdToken(forceRefresh);
      } catch {
        return null;
      }
    }, handleAuthFailure);

    const unsubscribe = onIdTokenChanged(auth, (fbUser) => {
      firebaseUserRef.current = fbUser;
      if (fbUser) {
        setUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
          isMockUser: false,
        });
      } else {
        setUser(null);
        queryClient.clear();
      }
      setIsInitializing(false);
    });

    return () => unsubscribe();
  }, [config, handleAuthFailure, queryClient, setTokenProvider]);

  const signInWithEmail = React.useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        const msg = 'Vui lòng nhập đầy đủ email và mật khẩu.';
        setAuthError(msg);
        throw new Error(msg);
      }

      if (config.mode === 'mock') {
        const mockUser: AuthUser = {
          uid: 'mock-operator-01',
          email: trimmedEmail,
          displayName: 'Kỹ thuật viên mô phỏng',
          isMockUser: true,
        };
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(MOCK_AUTH_SESSION_KEY, JSON.stringify(mockUser));
        }
        setUser(mockUser);
        return;
      }

      const auth = getFirebaseAuthInstance(config);
      if (!auth) {
        const msg = 'Không thể khởi tạo Firebase Authentication. Kiểm tra cấu hình môi trường.';
        setAuthError(msg);
        throw new Error(msg);
      }

      try {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      } catch (err) {
        const code = (err as { code?: string }).code ?? '';
        const msg = mapFirebaseAuthErrorVi(code);
        setAuthError(msg);
        throw new Error(msg);
      }
    },
    [config],
  );

  const signInWithGoogle = React.useCallback(async () => {
    setAuthError(null);
    if (!config.enableGoogleSignIn || config.mode === 'mock') {
      const msg = 'Đăng nhập Google chưa được bật cho môi trường này.';
      setAuthError(msg);
      throw new Error(msg);
    }
    const auth = getFirebaseAuthInstance(config);
    if (!auth) {
      const msg = 'Firebase Authentication chưa được cấu hình.';
      setAuthError(msg);
      throw new Error(msg);
    }
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      const msg = mapFirebaseAuthErrorVi(code);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [config]);

  const logout = React.useCallback(async () => {
    setAuthError(null);
    if (config.mode === 'mock') {
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(MOCK_AUTH_SESSION_KEY);
      }
      setUser(null);
      queryClient.clear();
      return;
    }

    const auth = getFirebaseAuthInstance(config);
    if (auth) {
      await signOut(auth);
    }
    firebaseUserRef.current = null;
    setUser(null);
    queryClient.clear();
  }, [config, queryClient]);

  const clearAuthError = React.useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isInitializing,
        authError,
        signInWithEmail,
        signInWithGoogle,
        logout,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
