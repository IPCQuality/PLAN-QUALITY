import React from 'react';
import { AppLogo } from './AppLogo';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kesalahan pada aplikasi.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="auth-gate-screen">
          <div className="auth-gate-card">
            <div className="auth-loading-logo-wrap">
              <AppLogo size={52} />
            </div>
            <div className="auth-gate-brand">PLAN LIQUID 3</div>
            <p className="auth-gate-subtitle">
              Terjadi kendala saat memproses data aplikasi.
            </p>
            <div className="auth-error-banner">{this.state.message}</div>
            <div style={{ marginTop: 18 }}>
              <button
                type="button"
                className="auth-google-btn"
                onClick={() => window.location.reload()}
              >
                Muat Ulang Aplikasi
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
