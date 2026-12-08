import { AlertCircle, FlaskConical } from 'lucide-react';
import * as React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { useAuth } from '@/app/providers/auth-context';
import { MockModeBanner } from '@/components/feedback/ConnectionBanner';
import { Button } from '@/components/ui/Button';

export function LoginPage() {
  const { config } = useAppRuntime();
  const { user, isInitializing, authError, signInWithEmail, signInWithGoogle, clearAuthError } =
    useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const fromPath =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';

  const [email, setEmail] = React.useState(
    config.mode === 'mock' ? 'operator@elevated.local' : '',
  );
  const [password, setPassword] = React.useState(config.mode === 'mock' ? 'demo-pass' : '');
  const [submitting, setSubmitting] = React.useState(false);

  if (!isInitializing && user) {
    return <Navigate to={fromPath} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await signInWithEmail(email, password);
      navigate(fromPath, { replace: true });
    } catch {
      // authError is set in AuthContext
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
      navigate(fromPath, { replace: true });
    } catch {
      // authError is set in AuthContext
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      {config.mode === 'mock' && <MockModeBanner />}

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-white p-7 sm:p-8">
          <div className="flex items-center gap-2.5">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-[var(--brand-primary)]"
            >
              <path
                d="M12 2.5C12 2.5 5.5 10.2 5.5 14.5C5.5 18.09 8.41 21 12 21C15.59 21 18.5 18.09 18.5 14.5C18.5 10.2 12 2.5 12 2.5Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M8.5 14.8C9.6 14.1 10.8 14.1 12 14.8C13.2 15.5 14.4 15.5 15.5 14.8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-heading text-lg font-bold text-[var(--text-primary)]">
              Elevated
            </span>
          </div>

          <h1 className="mt-5 font-heading text-2xl font-bold text-[var(--text-primary)]">
            Đăng nhập hệ thống quan sát bể cá
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Theo dõi nhiệt độ, độ pH và điều khiển cho cá ăn từ xa.
          </p>

          {config.mode === 'mock' && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                Đang chạy ở chế độ mô phỏng phát triển. Bạn có thể đăng nhập bằng tài khoản thử
                nghiệm được điền sẵn.
              </span>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  clearAuthError();
                  setEmail(e.target.value);
                }}
                className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-white px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                placeholder="ten@example.com"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Mật khẩu
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  clearAuthError();
                  setPassword(e.target.value);
                }}
                className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-white px-3 py-2 text-sm text-[var(--text-primary)]"
                placeholder="••••••••"
              />
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
              {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </Button>
          </form>

          {config.enableGoogleSignIn && config.mode !== 'mock' && (
            <div className="mt-4">
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={handleGoogle}
                disabled={submitting}
              >
                Đăng nhập với Google
              </Button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
