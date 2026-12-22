import React, { useState } from 'react';
import { ADMIN_EMAIL } from '../lib/firebase';
import { AppLogo } from './AppLogo';
import { PWAInstallButton } from './PWAInstallButton';

export interface VerificationViewState {
  status: 'checking' | 'pending' | 'rejected';
  email: string;
  displayName: string;
  role?: string;
  note?: string;
  checking: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
}

interface GoogleLoginGateProps {
  loading: boolean;
  error: string | null;
  notice?: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onClearFeedback?: () => void;
  onLogin: () => void;
  onBypassLogin?: () => void;
  onLoginEmail?: (email: string, password: string) => Promise<void>;
  onRegisterEmail?: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword?: (email: string) => Promise<void>;
  verificationView?: VerificationViewState | null;
}

type AuthTabMode = 'login' | 'register' | 'forgot';

export const GoogleLoginGate: React.FC<GoogleLoginGateProps> = ({
  loading,
  error,
  notice,
  theme,
  onToggleTheme,
  onClearFeedback,
  onLogin,
  onBypassLogin,
  onLoginEmail,
  onRegisterEmail,
  onResetPassword,
  verificationView,
}) => {
  const [mode, setMode] = useState<AuthTabMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const activeError = localError || error;

  const switchMode = (next: AuthTabMode) => {
    setMode(next);
    setLocalError(null);
    onClearFeedback?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearFeedback?.();

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Masukkan alamat email yang valid.');
      return;
    }

    if (mode === 'forgot') {
      if (!onResetPassword) return;
      await onResetPassword(trimmedEmail);
      return;
    }

    if (password.length < 6) {
      setLocalError('Kata sandi minimal 6 karakter.');
      return;
    }

    if (mode === 'register') {
      const trimmedName = name.trim();
      if (trimmedName.length < 2) {
        setLocalError('Masukkan nama lengkap Anda (minimal 2 karakter).');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
      if (!onRegisterEmail) return;
      await onRegisterEmail(trimmedName, trimmedEmail, password);
      return;
    }

    if (!onLoginEmail) return;
    await onLoginEmail(trimmedEmail, password);
  };

  const renderThemeToggle = () => (
    <button
      type="button"
      className="auth-theme-toggle-btn"
      onClick={onToggleTheme}
      title={theme === 'dark' ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
      aria-label={theme === 'dark' ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
    >
      {theme === 'dark' ? (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="5" />
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </svg>
      ) : (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );

  if (verificationView) {
    const isRejected = verificationView.status === 'rejected';
    const isChecking = verificationView.status === 'checking';

    return (
      <div className="auth-gate-screen">
        <div className="auth-verification-card">
          <div className="auth-verification-top">
            <div className="auth-brand-lockup">
              <AppLogo size={36} />
              <span className="auth-brand-name">PLAN LIQUID 3</span>
            </div>
            {renderThemeToggle()}
          </div>

          <div
            className={`auth-verify-icon-wrap ${
              isRejected ? 'is-rejected' : isChecking ? 'is-checking' : 'is-pending'
            }`}
            aria-hidden="true"
          >
            {isRejected ? (
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
            ) : (
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <polyline points="12 8 12 12 15 14" />
              </svg>
            )}
          </div>

          <h1 className="auth-verify-title">
            {isChecking
              ? 'Memeriksa Status Akses...'
              : isRejected
              ? 'Permintaan Akses Ditolak'
              : 'Menunggu Verifikasi Admin'}
          </h1>

          <p className="auth-verify-desc">
            {isChecking
              ? 'Menghubungkan ke server untuk memeriksa persetujuan akun Anda.'
              : isRejected
              ? `Akun Anda belum disetujui atau aksesnya sedang dicabut untuk workspace produksi. Hubungi admin (${ADMIN_EMAIL}) apabila Anda membutuhkan peninjauan ulang.`
              : `Akun Anda telah terdaftar dalam antrean persetujuan. Admin (${ADMIN_EMAIL}) harus menyetujui akun Anda terlebih dahulu sebelum dapat membuka map dan planning.`}
          </p>

          <div className="auth-verify-account-box">
            <div className="auth-verify-row">
              <span className="auth-verify-label">Nama</span>
              <span className="auth-verify-value">{verificationView.displayName || 'Operator'}</span>
            </div>
            <div className="auth-verify-row">
              <span className="auth-verify-label">Email</span>
              <span className="auth-verify-value">{verificationView.email}</span>
            </div>
            <div className="auth-verify-row">
              <span className="auth-verify-label">Role</span>
              <span className="auth-verify-value">{verificationView.role || 'Pengawas'}</span>
            </div>
            <div className="auth-verify-row">
              <span className="auth-verify-label">Status</span>
              <span className={`auth-verify-status-text ${verificationView.status}`}>
                {isChecking
                  ? 'Memeriksa...'
                  : isRejected
                  ? 'Belum Disetujui'
                  : 'Menunggu Persetujuan'}
              </span>
            </div>
            {verificationView.note && (
              <div className="auth-verify-note">
                Catatan Admin: {verificationView.note}
              </div>
            )}
          </div>

          {error && <div className="auth-error-banner">{error}</div>}

          <div className="auth-verify-actions">
            <button
              type="button"
              className="auth-primary-btn"
              onClick={verificationView.onRefresh}
              disabled={verificationView.checking || isChecking}
            >
              {verificationView.checking ? 'Memeriksa Status...' : 'Periksa Status Verifikasi'}
            </button>
            <button
              type="button"
              className="auth-secondary-btn"
              onClick={verificationView.onSignOut}
              disabled={verificationView.checking}
            >
              Keluar / Ganti Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-gate-screen">
      <div className="auth-split-shell">
        {/* Left Brand & Workflow Showcase Panel */}
        <aside className="auth-showcase-panel">
          <div className="auth-showcase-top">
            <div className="auth-brand-lockup is-light-on-dark">
              <AppLogo size={42} />
              <div>
                <div className="auth-brand-name">PLAN LIQUID 3</div>
                <div className="auth-brand-caption">Production Quality &amp; CQI Allocation</div>
              </div>
            </div>
          </div>

          <div className="auth-showcase-body">
            <h1 className="auth-showcase-headline">
              Kendali layout mesin, CQI, dan alokasi shift dalam satu workspace terpadu.
            </h1>
            <p className="auth-showcase-lead">
              Kelola status mesin per line, jalankan pembagian BrainAI yang presisi, dan ekspor hasil planning langsung ke file Excel (.xlsx).
            </p>

            <div className="auth-feature-list">
              <div className="auth-feature-item">
                <div className="auth-feature-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                    <line x1="9" y1="3" x2="9" y2="18" />
                    <line x1="15" y1="6" x2="15" y2="21" />
                  </svg>
                </div>
                <div>
                  <div className="auth-feature-title">Peta Produksi Interaktif</div>
                  <div className="auth-feature-desc">
                    Pantau dan ubah status mesin serta CQI lintas Line A, B, C, OT, dan WW secara langsung.
                  </div>
                </div>
              </div>

              <div className="auth-feature-item">
                <div className="auth-feature-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 2v4" />
                    <path d="M12 18v4" />
                    <path d="M4.93 4.93l2.83 2.83" />
                    <path d="M16.24 16.24l2.83 2.83" />
                    <path d="M2 12h4" />
                    <path d="M18 12h4" />
                  </svg>
                </div>
                <div>
                  <div className="auth-feature-title">Pembagian Otomatis BrainAI</div>
                  <div className="auth-feature-desc">
                    Meminimalkan pemecahan workstation serta memprioritaskan kedekatan CQI di setiap line.
                  </div>
                </div>
              </div>

              <div className="auth-feature-item">
                <div className="auth-feature-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <polyline points="9 12 11 14 15 10" />
                  </svg>
                </div>
                <div>
                  <div className="auth-feature-title">Keamanan &amp; Persetujuan Admin</div>
                  <div className="auth-feature-desc">
                    Semua akun baru (Email maupun Google) diverifikasi oleh admin ({ADMIN_EMAIL}) sebelum mengakses data master.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="auth-showcase-footer">
            Terhubung dengan Firestore Plan-Quality &amp; Google Workspace
          </div>
        </aside>

        {/* Right Form Panel */}
        <main className="auth-form-panel">
          <div className="auth-form-topbar">
            <div className="auth-mobile-brand">
              <AppLogo size={34} />
              <span>PLAN LIQUID 3</span>
            </div>
            {renderThemeToggle()}
          </div>

          <div className="auth-form-header">
            <h2 className="auth-form-title">
              {mode === 'login'
                ? 'Masuk ke Workspace'
                : mode === 'register'
                ? 'Daftar Akun Email'
                : 'Atur Ulang Kata Sandi'}
            </h2>
            <p className="auth-form-subtitle">
              {mode === 'login'
                ? 'Gunakan akun Email & Kata Sandi terverifikasi atau akun Google Anda.'
                : mode === 'register'
                ? 'Setelah mendaftar, tunggu persetujuan admin untuk mengaktifkan akses.'
                : 'Kami akan mengirim tautan pengaturan ulang kata sandi ke email Anda.'}
            </p>
          </div>

          {mode !== 'forgot' && (
            <div className="auth-mode-tabs" role="tablist" aria-label="Metode Akses">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`auth-mode-tab ${mode === 'login' ? 'active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={`auth-mode-tab ${mode === 'register' ? 'active' : ''}`}
                onClick={() => switchMode('register')}
              >
                Daftar Akun
              </button>
            </div>
          )}

          <form className="auth-form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
            {mode === 'register' && (
              <div className="auth-field">
                <label htmlFor="authFullName">Nama Lengkap</label>
                <input
                  id="authFullName"
                  type="text"
                  autoComplete="name"
                  placeholder="Contoh: Budi Santoso"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="authEmail">Alamat Email</label>
              <input
                id="authEmail"
                type="email"
                autoComplete="email"
                placeholder="nama@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                required
              />
            </div>

            {mode !== 'forgot' && (
              <div className="auth-field">
                <div className="auth-field-label-row">
                  <label htmlFor="authPassword">Kata Sandi</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      className="auth-text-link"
                      onClick={() => switchMode('forgot')}
                      disabled={loading}
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="auth-password-wrap">
                  <input
                    id="authPassword"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder="Minimal 6 karakter"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loading}
                    required
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    tabIndex={-1}
                  >
                    {showPassword ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div className="auth-field">
                <label htmlFor="authConfirmPassword">Konfirmasi Kata Sandi</label>
                <input
                  id="authConfirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Ulangi kata sandi"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>
            )}

            {activeError && <div className="auth-error-banner">{activeError}</div>}
            {notice && !activeError && <div className="auth-notice-banner">{notice}</div>}

            <button
              type="submit"
              className="auth-primary-btn"
              disabled={loading}
            >
              {loading
                ? 'Memproses...'
                : mode === 'login'
                ? 'Masuk dengan Email'
                : mode === 'register'
                ? 'Daftar & Ajukan Verifikasi'
                : 'Kirim Tautan Reset'}
            </button>
          </form>

          {mode === 'forgot' ? (
            <button
              type="button"
              className="auth-secondary-btn"
              onClick={() => switchMode('login')}
              disabled={loading}
              style={{ marginTop: 10 }}
            >
              Kembali ke Halaman Masuk
            </button>
          ) : (
            <>
              <div className="auth-divider">
                <span>atau lanjutkan dengan</span>
              </div>

              <button
                type="button"
                className="auth-google-btn"
                onClick={onLogin}
                disabled={loading}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                  style={{ width: 18, height: 18, flexShrink: 0, display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{loading ? 'Menghubungkan akun...' : 'Masuk dengan Google'}</span>
              </button>

              {onBypassLogin && (
                <>
                  <button
                    type="button"
                    className="auth-bypass-btn"
                    onClick={onBypassLogin}
                    disabled={loading}
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                      <polyline points="10 17 15 12 10 7" />
                      <line x1="15" y1="12" x2="3" y2="12" />
                    </svg>
                    <span>Mode Tamu</span>
                  </button>
                  <p className="auth-bypass-hint">
                    Akses lokal tanpa login dengan daftar manpower kosong.
                  </p>
                </>
              )}

              <PWAInstallButton variant="button" />
            </>
          )}
        </main>
      </div>
    </div>
  );
};
