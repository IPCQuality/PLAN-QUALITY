import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'button' | 'menu';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'button' }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isWindows, isInIframe, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuide(true);
  };

  const buttonLabel = isIOS
    ? 'Instal di iPhone / iPad'
    : 'Instal Aplikasi';

  return (
    <>
      {variant === 'menu' ? (
        <button type="button" className="sheet-menu-btn" onClick={handleClick}>
          <span className="sheet-menu-left">
            <span className="sheet-menu-title">Instal Aplikasi</span>
            <span className="sheet-menu-desc">
              {isInstallable
                ? 'Pasang langsung di perangkat ini'
                : isIOS
                ? 'Tambahkan ke Layar Utama iPhone / iPad'
                : 'Pasang di Windows, Android, atau iOS'}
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
          <span>{buttonLabel}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="pwa-ios-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Panduan instalasi aplikasi"
          onClick={() => setShowGuide(false)}
        >
          <div className="pwa-ios-dialog" onClick={(e) => e.stopPropagation()}>
            <h3 className="pwa-ios-title">
              {isIOS
                ? 'Instal di iPhone / iPad'
                : isAndroid
                ? 'Instal di Android (Chrome)'
                : isWindows
                ? 'Instal di Windows (Chrome / Edge)'
                : 'Cara Instal Aplikasi'}
            </h3>
            <p className="pwa-ios-desc">
              {isIOS ? (
                <>
                  1. Ketuk tombol <strong>Bagikan (Share)</strong> di toolbar Safari.
                  <br />
                  2. Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama</strong>.
                </>
              ) : isAndroid ? (
                <>
                  1. Buka tautan aplikasi langsung di <strong>Google Chrome</strong> (bukan di dalam preview).
                  <br />
                  2. Ketuk menu <strong>⋮</strong> di pojok kanan atas.
                  <br />
                  3. Pilih <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.
                </>
              ) : (
                <>
                  1. Buka tautan aplikasi langsung di <strong>Chrome</strong> atau <strong>Microsoft Edge</strong> (bukan di dalam preview).
                  <br />
                  2. Klik ikon <strong>Instal (komputer/tanda +)</strong> di sisi kanan address bar.
                  <br />
                  3. Atau buka menu browser (<strong>⋮</strong> / <strong>⋯</strong>) → <strong>Apps</strong> → <strong>Instal PLAN LIQUID 3</strong>.
                </>
              )}
              {isInIframe && (
                <>
                  <br />
                  <br />
                  <em>Catatan: instalasi tidak bisa dijalankan di dalam iframe preview — buka URL aplikasi langsung di tab browser.</em>
                </>
              )}
            </p>
            <button
              type="button"
              className="pwa-ios-close-btn"
              onClick={() => setShowGuide(false)}
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
};
