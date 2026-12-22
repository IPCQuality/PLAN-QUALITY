import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'button' | 'menu';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'button' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'menu' ? (
        <button type="button" className="sheet-menu-btn" onClick={handleClick}>
          <span className="sheet-menu-left">
            <span className="sheet-menu-title">Instal Aplikasi</span>
            <span className="sheet-menu-desc">
              {isIOS
                ? 'Tambahkan ke Layar Utama iPhone / iPad'
                : 'Pasang PLAN LIQUID 3 di perangkat ini'}
            </span>
          </span>
          <span className="sheet-menu-meta">Instal</span>
        </button>
      ) : (
        <button type="button" className="pwa-install-btn" onClick={handleClick}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          <span>{isIOS ? 'Instal di iPhone / iPad' : 'Instal Aplikasi'}</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="pwa-ios-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Panduan instalasi iOS"
          onClick={() => setShowIOSGuide(false)}
        >
          <div className="pwa-ios-dialog" onClick={(e) => e.stopPropagation()}>
            <h3 className="pwa-ios-title">Instal di iPhone / iPad</h3>
            <p className="pwa-ios-desc">
              1. Ketuk tombol <strong>Bagikan (Share)</strong> di toolbar Safari.
              <br />
              2. Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama</strong>.
            </p>
            <button
              type="button"
              className="pwa-ios-close-btn"
              onClick={() => setShowIOSGuide(false)}
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
};
