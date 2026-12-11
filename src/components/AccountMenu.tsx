import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { isAdminUser } from '../lib/firebase';
import { UserRole } from '../types/planning';

interface AccountMenuProps {
  user: User;
  role?: UserRole;
  onSignOut: () => void;
}

export const AccountMenu: React.FC<AccountMenuProps> = ({ user, role, onSignOut }) => {
  const [open, setOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const photoUrl =
    user.photoURL ||
    user.providerData?.find((p) => Boolean(p?.photoURL))?.photoURL ||
    '';

  useEffect(() => {
    setAvatarLoadError(false);
  }, [photoUrl]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const firstName = (user.displayName || user.email || 'Akun').split(' ')[0];
  const initial = (user.displayName || user.email || 'U')[0].toUpperCase();

  return (
    <div className="account-pill-wrap" ref={wrapRef}>
      <button
        type="button"
        className="account-avatar-btn"
        onClick={() => setOpen((v) => !v)}
        title={user.email || user.displayName || 'Akun Google'}
      >
        {photoUrl && !avatarLoadError ? (
          <img
            src={photoUrl}
            alt={user.displayName || 'Google Avatar'}
            className="account-avatar-img"
            referrerPolicy="no-referrer"
            onError={() => setAvatarLoadError(true)}
          />
        ) : (
          <span className="account-avatar-fallback">{initial}</span>
        )}
        <span className="account-avatar-name">{firstName}</span>
      </button>

      {open && (
        <div className="account-dropdown">
          <div className="account-dropdown-info">
            <div className="account-dropdown-name">{user.displayName || 'Operator'}</div>
            <div className="account-dropdown-email">{user.email}</div>
            <div className="account-dropdown-role">
              Role: {role || (isAdminUser(user) ? 'Admin' : 'Pengawas')}
            </div>
          </div>
          <button
            type="button"
            className="account-dropdown-btn"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
          >
            <span>Keluar Akun Google</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
};
