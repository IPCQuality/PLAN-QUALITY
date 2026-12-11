import React, { useMemo, useState } from 'react';
import { formatIndonesianDate } from '../engine/brain';
import { PlanningRecord } from '../types/planning';

interface HistoryModalProps {
  open: boolean;
  loading: boolean;
  items: PlanningRecord[];
  onClose: () => void;
  onLoadPlanning: (record: PlanningRecord) => void;
  onDeletePlanning: (record: PlanningRecord) => Promise<void>;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  open,
  loading,
  items,
  onClose,
  onLoadPlanning,
  onDeletePlanning,
}) => {
  const [shiftFilter, setShiftFilter] = useState<'all' | '1' | '2' | '3'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewItem, setPreviewItem] = useState<PlanningRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlanningRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (shiftFilter !== 'all' && String(item.shift) !== shiftFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const dateFmt = formatIndonesianDate(item.date).toLowerCase();
        const matchSlot = (item.slots || []).some(
          (s) =>
            s.cqi.toLowerCase().includes(q) ||
            (s.core || []).some((c) => c.toLowerCase().includes(q)) ||
            (s.machines_formatted || '').toLowerCase().includes(q)
        );
        return (
          item.date.toLowerCase().includes(q) ||
          dateFmt.includes(q) ||
          item.fileName.toLowerCase().includes(q) ||
          matchSlot
        );
      }
      return true;
    });
  }, [items, shiftFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      all: items.length,
      s1: items.filter((i) => Number(i.shift) === 1).length,
      s2: items.filter((i) => Number(i.shift) === 2).length,
      s3: items.filter((i) => Number(i.shift) === 3).length,
    };
  }, [items]);

  if (!open) return null;

  return (
    <>
      <div
        className="history-modal-overlay active"
        id="historyModalOverlay"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="history-modal-card">
          <div className="history-modal-header">
            <div className="history-title-group">
              <div className="history-title-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              </div>
              <div>
                <h2 className="history-modal-title">Riwayat Perencanaan Shift</h2>
                <p className="history-modal-subtitle">
                  Data riwayat planning tersimpan pribadi per akun Google pada database plan-quality
                </p>
              </div>
            </div>
            <button
              type="button"
              className="history-close-btn"
              onClick={onClose}
              aria-label="Tutup Riwayat"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          <div className="history-toolbar">
            <div className="history-shift-tabs">
              <button
                type="button"
                className={`history-tab ${shiftFilter === 'all' ? 'active' : ''}`}
                onClick={() => setShiftFilter('all')}
              >
                Semua ({counts.all})
              </button>
              <button
                type="button"
                className={`history-tab ${shiftFilter === '1' ? 'active' : ''}`}
                onClick={() => setShiftFilter('1')}
              >
                Shift 1 ({counts.s1})
              </button>
              <button
                type="button"
                className={`history-tab ${shiftFilter === '2' ? 'active' : ''}`}
                onClick={() => setShiftFilter('2')}
              >
                Shift 2 ({counts.s2})
              </button>
              <button
                type="button"
                className={`history-tab ${shiftFilter === '3' ? 'active' : ''}`}
                onClick={() => setShiftFilter('3')}
              >
                Shift 3 ({counts.s3})
              </button>
            </div>
            <div className="history-search-box">
              <input
                type="text"
                className="history-search-input"
                placeholder="Cari tanggal, operator, mesin..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="history-list-container">
            {loading ? (
              <div className="history-empty-state">
                <p>Memuat riwayat planning dari Firebase...</p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="history-empty-state">
                <p>Belum ada riwayat planning untuk filter ini.</p>
              </div>
            ) : (
              <div className="history-grid">
                {filtered.map((item) => (
                  <div key={item.id} className="history-item-card">
                    <div className="history-card-top">
                      <div>
                        <div className="history-date-title">{formatIndonesianDate(item.date)}</div>
                        <div className="history-filename">{item.fileName}</div>
                      </div>
                      <span className={`history-shift-badge shift-${item.shift}`}>
                        Shift {item.shift}
                      </span>
                    </div>

                    <div className="history-stats-row">
                      <div className="history-stat-pill">
                        <span>{item.totalCqi} CQI</span>
                      </div>
                      <div className="history-stat-pill">
                        <span>{item.totalMachinesRunning} Mesin</span>
                      </div>
                      <div className="history-stat-pill">
                        <span>{item.totalCore} Core</span>
                      </div>
                      <div className="history-stat-pill">
                        <span>{item.totalNonCore + item.totalLongshift} NC/LS</span>
                      </div>
                    </div>

                    <div className="history-card-actions">
                      <button
                        type="button"
                        className="history-btn history-btn-preview"
                        onClick={() => setPreviewItem(item)}
                      >
                        Lihat Detail
                      </button>
                      <button
                        type="button"
                        className="history-btn history-btn-load"
                        onClick={() => onLoadPlanning(item)}
                      >
                        Muat ke Map
                      </button>
                      <button
                        type="button"
                        className="history-btn history-btn-delete"
                        onClick={() => setDeleteTarget(item)}
                        title="Hapus Riwayat"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Preview Modal */}
      {previewItem && (
        <div
          className="history-preview-overlay active"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
        >
          <div className="history-preview-card">
            <div className="history-preview-header">
              <div>
                <h3 style={{ margin: 0 }}>
                  {formatIndonesianDate(previewItem.date)} — Shift {previewItem.shift}
                </h3>
                <span style={{ fontSize: '0.8rem', opacity: 0.75 }}>{previewItem.fileName}</span>
              </div>
              <button
                type="button"
                className="history-close-btn"
                onClick={() => setPreviewItem(null)}
                aria-label="Tutup pratinjau"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="history-preview-body">
              <table className="history-preview-table">
                <thead>
                  <tr>
                    <th>No</th>
                    <th>CQI</th>
                    <th>Core</th>
                    <th>NC / LS</th>
                    <th>Mesin</th>
                  </tr>
                </thead>
                <tbody>
                  {(previewItem.slots || []).map((s, idx) => (
                    <tr key={`${s.cqi}-${idx}`}>
                      <td>{s.no || idx + 1}</td>
                      <td><strong>{s.cqi}</strong></td>
                      <td>{(s.core || []).join(', ') || '-'}</td>
                      <td>{[...(s.non_core || []), ...(s.longshift || [])].join(', ') || '-'}</td>
                      <td>{s.machines_formatted || (s.machines || []).join(', ') || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 12, fontSize: '0.82rem', lineHeight: 1.6 }}>
                <div><strong>QC Passed:</strong> {previewItem.specialAssignments?.qcPassed || '-'}</div>
                <div><strong>Mil-Std:</strong> {previewItem.specialAssignments?.milStd || '-'}</div>
                <div><strong>Support FG:</strong> {previewItem.specialAssignments?.supportFg || '-'}</div>
              </div>
            </div>
            <div className="history-preview-footer">
              <button
                type="button"
                className="history-btn history-btn-preview"
                onClick={() => setPreviewItem(null)}
              >
                Tutup
              </button>
              <button
                type="button"
                className="history-btn history-btn-load"
                onClick={() => {
                  const chosen = previewItem;
                  setPreviewItem(null);
                  onLoadPlanning(chosen);
                }}
              >
                Muat ke Map &amp; Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div
          className="history-confirm-overlay active"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div className="history-confirm-card">
            <h3 style={{ margin: '0 0 8px' }}>Hapus Riwayat Planning?</h3>
            <p style={{ margin: '0 0 18px', fontSize: '0.86rem', opacity: 0.85 }}>
              Data {formatIndonesianDate(deleteTarget.date)} (Shift {deleteTarget.shift}) akan dihapus dari akun Anda.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="history-btn history-btn-preview"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="history-btn history-btn-delete"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await onDeletePlanning(deleteTarget);
                    setDeleteTarget(null);
                  } finally {
                    setDeleting(false);
                  }
                }}
              >
                {deleting ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
