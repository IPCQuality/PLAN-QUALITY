import React, { useEffect } from 'react';
import { formatIndonesianDate } from '../engine/brain';
import { syncModalScrollLockFromDom } from '../utils/scrollLock';

interface SheetsConfirmModalProps {
  open: boolean;
  syncing: boolean;
  date: string;
  shift: number;
  slotCount: number;
  machineCount: number;
  masterSpreadsheetId: string;
  masterSpreadsheetUrl: string;
  masterSpreadsheetTitle: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const SheetsConfirmModal: React.FC<SheetsConfirmModalProps> = ({
  open,
  syncing,
  date,
  shift,
  slotCount,
  machineCount,
  masterSpreadsheetId,
  masterSpreadsheetUrl,
  masterSpreadsheetTitle,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    syncModalScrollLockFromDom();
    const rafId = window.requestAnimationFrame(syncModalScrollLockFromDom);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.requestAnimationFrame(syncModalScrollLockFromDom);
    };
  }, [open]);

  if (!open) return null;

  const hasExisting = Boolean(masterSpreadsheetId);

  return (
    <div
      className="app-sheet-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheetsModalTitle"
      onClick={() => {
        if (!syncing) onCancel();
      }}
    >
      <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-drag-handle" />
        <div className="sheet-inner-container">
          <div className="sheet-header-row">
            <div>
              <h3 id="sheetsModalTitle" className="sheet-title">
                Sync Google Sheets
              </h3>
              <p className="sheet-subtitle">
                {formatIndonesianDate(date)} · Shift {shift}
              </p>
            </div>
            <button
              type="button"
              className="sheet-close-btn"
              onClick={onCancel}
              disabled={syncing}
              aria-label="Tutup modal"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          <div className="sheet-info-box">
            <div className="sheet-info-row">
              <span className="sheet-info-label">Target</span>
              <span className="sheet-info-value">
                {hasExisting
                  ? masterSpreadsheetTitle || 'Master Planning Quality'
                  : 'File Master Baru di Drive'}
              </span>
            </div>
            <div className="sheet-info-row">
              <span className="sheet-info-label">Alokasi</span>
              <span className="sheet-info-value">
                {slotCount} Meja CQI · {machineCount} Mesin
              </span>
            </div>
            {masterSpreadsheetUrl && (
              <div className="sheet-info-link-wrap">
                <a
                  href={masterSpreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sheet-info-link"
                >
                  <span>Buka Spreadsheet Saat Ini</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
              </div>
            )}
          </div>

          <div className="sheet-actions-row">
            <button
              type="button"
              className="sheet-btn sheet-btn-secondary"
              onClick={onCancel}
              disabled={syncing}
            >
              Batal
            </button>
            <button
              type="button"
              className="sheet-btn sheet-btn-teal"
              onClick={onConfirm}
              disabled={syncing}
            >
              {syncing ? 'Menyinkronkan...' : hasExisting ? 'Update Sheets' : 'Sync Sekarang'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
