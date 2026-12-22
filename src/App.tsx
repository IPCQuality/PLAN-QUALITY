import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  buildCanonicalMasterAiLearning,
  mergeAiLearningEntries,
  setLearnedPairs,
} from './engine/brain';
import {
  ADMIN_EMAIL,
  auth,
  isAdminUser,
  isGoogleAuthUser,
  mapFirebaseAuthError,
  registerWithEmail,
  resetPasswordByEmail,
  signInWithEmail,
  signInWithGoogle,
  signOutGoogle,
} from './lib/firebase';
import {
  clearUserFirestoreCache,
  ensureEmailAccessRequest,
  ensureGoogleAccessRecord,
  ensureUserProfileAndMigrate,
  getAccessRequestStatus,
  getAccessRequestStatusCounts,
  listAccessRequestsPage,
  loadOrSeedMasterAiLearning,
  loadOrSeedMasterManpowerCore,
  loadOrSeedMasterManpowerNonCore,
  loadOrSeedMasterMap,
  loadTopUserAiLearning,
  loadUserWorkspaceBundle,
  mergeManpowerRosterLists,
  reviewAccessRequest,
  sanitizeCustomMapNodes,
  saveMasterMap,
  savePlanningAndLearnBatch,
  saveUserCustomManpowerRoster,
  saveUserWorkspace,
} from './services/firestoreService';
import {
  AccessRequestRecord,
  AccessRequestStatus,
  ActivePlanning,
  AiLearningEntry,
  CqiNode,
  LabelNode,
  MachineNode,
  ManpowerPerson,
  ManpowerRosterStrings,
  MasterAiLearningEntry,
  UserRole,
  WorkspaceState,
} from './types/planning';
import { AppLogo } from './components/AppLogo';
import { GoogleLoginGate } from './components/GoogleLoginGate';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LiveMapView, AppUserSummary, FullMapData, MapLineBox } from './components/LiveMapView';
import {
  ConfigWorkspaceView,
  MasterManpowerData,
} from './components/ConfigWorkspaceView';

function parseRawMapJson(raw: Record<string, unknown>): FullMapData {
  const normalizeNode = <T extends { position?: { row: number; col: number }; row?: number; col?: number }>(
    n: T
  ): T => {
    if (n && n.position) {
      return {
        ...n,
        row: n.position.row,
        col: n.position.col,
      };
    }
    return n;
  };

  let rawMachines: MachineNode[] = Array.isArray(raw.machines) ? [...(raw.machines as MachineNode[])] : [];
  const groupKeys = [
    'machines line a',
    'machine line a',
    'machines line b',
    'machine line b',
    'machines line c',
    'machine line c',
    'machines ww',
    'machine ww',
    'machines ot',
    'machine ot',
  ];
  groupKeys.forEach((key) => {
    if (Array.isArray(raw[key])) {
      rawMachines = rawMachines.concat(raw[key] as MachineNode[]);
    }
  });

  const seenMacIds = new Set<string>();
  const machines = rawMachines
    .filter((m) => {
      if (!m || !m.id) return false;
      if (seenMacIds.has(m.id)) return false;
      seenMacIds.add(m.id);
      return true;
    })
    .map(normalizeNode);

  let rawCqis: CqiNode[] = Array.isArray(raw.cqis) ? [...(raw.cqis as CqiNode[])] : [];
  const cqiGroupKeys = [
    'cqi line a',
    'cqis line a',
    'cqi line b',
    'cqis line b',
    'cqi line c',
    'cqis line c',
    'cqi line ot',
    'cqis line ot',
    'cqi line ww',
    'cqis line ww',
  ];
  cqiGroupKeys.forEach((key) => {
    if (Array.isArray(raw[key])) {
      rawCqis = rawCqis.concat(raw[key] as CqiNode[]);
    }
  });

  const seenCqiIds = new Set<string>();
  const cqis = rawCqis
    .filter((c) => {
      if (!c || !c.id) return false;
      if (seenCqiIds.has(c.id)) return false;
      seenCqiIds.add(c.id);
      return true;
    })
    .map(normalizeNode);

  const labels = (Array.isArray(raw.labels) ? (raw.labels as LabelNode[]) : []).map((l) => ({ ...l }));
  const lines = (Array.isArray(raw.lines) ? (raw.lines as MapLineBox[]) : []).map((ln) => ({ ...ln }));

  return { machines, cqis, labels, lines };
}

function buildDefaultManpowerFromJson(raw: {
  core?: ManpowerPerson[];
  nonCore?: ManpowerPerson[];
  noncore?: ManpowerPerson[];
  longShift?: ManpowerPerson[];
}): { master: MasterManpowerData; roster: ManpowerRosterStrings; milStd: string; supportFg: string } {
  const coreArr = Array.isArray(raw.core) ? raw.core : [];
  const nonCoreArr = Array.isArray(raw.nonCore)
    ? raw.nonCore
    : Array.isArray(raw.noncore)
    ? raw.noncore
    : [];
  const lsArr = Array.isArray(raw.longShift) ? raw.longShift : [];

  const otNames = ['Farhan'];
  const wwNames = ['Jiddan'];
  const specialSet = new Set(['farhan', 'jiddan']);

  const coreNames = coreArr
    .map((c) => (c.name || '').trim())
    .filter((n) => n && !specialSet.has(n.toLowerCase()));

  let defaultMilStd = 'Yadi';
  const milItem = nonCoreArr.find((i) => String(i.job_priority || '').toLowerCase().includes('milstd'));
  if (milItem?.name) defaultMilStd = milItem.name.trim();

  let defaultSupportFg = 'Priyya';
  const fgItem = nonCoreArr.find((i) => String(i.job_priority || '').toLowerCase().includes('supportfg'));
  if (fgItem?.name) defaultSupportFg = fgItem.name.trim();

  const qcList: string[] = [];
  const regularNonCore: string[] = [];

  nonCoreArr.forEach((item) => {
    const nm = (item.name || '').trim();
    if (!nm) return;
    const jp = String(item.job_priority || '').toLowerCase();
    const isQc = jp.includes('qc-passed') || jp.includes('qcpassed');
    const isMil = jp.includes('milstd');
    const isFg = jp.includes('supportfg');

    if (isQc && nm.toLowerCase() !== defaultMilStd.toLowerCase() && qcList.length < 5) {
      qcList.push(nm);
    }
    if (!isQc && !isMil && !isFg) {
      regularNonCore.push(nm);
    }
  });

  return {
    master: { core: coreArr, nonCore: nonCoreArr, longShift: lsArr },
    roster: {
      core: coreNames,
      ot: otNames,
      ww: wwNames,
      nonCore: regularNonCore,
      qcPassed: qcList,
    },
    milStd: defaultMilStd,
    supportFg: defaultSupportFg,
  };
}

function isCompletelyEmptyManpowerWorkspace(
  ws: WorkspaceState,
  customRoster: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] }
): boolean {
  if ((customRoster.core?.length || 0) > 0 || (customRoster.nonCore?.length || 0) > 0) {
    return false;
  }
  const hasAnyActive =
    (ws.manpower?.core?.length || 0) > 0 ||
    (ws.manpower?.ot?.length || 0) > 0 ||
    (ws.manpower?.ww?.length || 0) > 0 ||
    (ws.manpower?.nonCore?.length || 0) > 0 ||
    (ws.manpower?.qcPassed?.length || 0) > 0 ||
    Number(ws.nclsCount || 0) > 0 ||
    Boolean(ws.milStd?.trim()) ||
    Boolean(ws.supportFg?.trim());
  return !hasAnyActive;
}

function applyWorkspaceToMapData(base: FullMapData, ws: WorkspaceState): FullMapData {
  const custom = (ws.customMapNodes || {}) as {
    machines?: FullMapData['machines'];
    cqis?: FullMapData['cqis'];
    labels?: LabelNode[];
    lines?: MapLineBox[];
  };

  const baseMachines = Array.isArray(custom.machines) && custom.machines.length > 0 ? custom.machines : base.machines;
  const baseCqis = Array.isArray(custom.cqis) && custom.cqis.length > 0 ? custom.cqis : base.cqis;
  const labels = Array.isArray(custom.labels) && custom.labels.length > 0 ? custom.labels : base.labels;
  const lines = Array.isArray(custom.lines) && custom.lines.length > 0 ? custom.lines : base.lines;

  const mStatus = ws.machinesStatus || {};
  const cStatus = ws.cqisStatus || {};

  const machines = baseMachines.map((m) => {
    const st = mStatus[m.id] || m.status || 'OFF';
    return {
      ...m,
      status: st === 'ON' ? 'RUNNING' : st,
    };
  });

  const cqis = baseCqis.map((c) => {
    const st = cStatus[c.id] || c.status || 'OFF';
    return {
      ...c,
      status: st === 'ON' ? 'READY' : st,
    };
  });

  return { machines, cqis, labels, lines };
}

function hasMapStructureChanged(a: FullMapData, b: FullMapData): boolean {
  if (
    a.machines.length !== b.machines.length ||
    a.cqis.length !== b.cqis.length ||
    a.labels.length !== b.labels.length ||
    a.lines.length !== b.lines.length
  ) {
    return true;
  }

  for (let i = 0; i < a.machines.length; i++) {
    const ma = a.machines[i];
    const mb = b.machines[i];
    if (
      ma.id !== mb.id ||
      ma.name !== mb.name ||
      (ma.cluster || '') !== (mb.cluster || '') ||
      Number(ma.row ?? ma.position?.row ?? 0) !== Number(mb.row ?? mb.position?.row ?? 0) ||
      Number(ma.col ?? ma.position?.col ?? 0) !== Number(mb.col ?? mb.position?.col ?? 0)
    ) {
      return true;
    }
  }

  for (let i = 0; i < a.cqis.length; i++) {
    const ca = a.cqis[i];
    const cb = b.cqis[i];
    if (
      ca.id !== cb.id ||
      ca.name !== cb.name ||
      Number(ca.row ?? ca.position?.row ?? 0) !== Number(cb.row ?? cb.position?.row ?? 0) ||
      Number(ca.col ?? ca.position?.col ?? 0) !== Number(cb.col ?? cb.position?.col ?? 0)
    ) {
      return true;
    }
  }

  for (let i = 0; i < a.labels.length; i++) {
    const la = a.labels[i];
    const lb = b.labels[i];
    if (la.id !== lb.id || la.name !== lb.name || la.row !== lb.row || la.col !== lb.col) {
      return true;
    }
  }

  for (let i = 0; i < a.lines.length; i++) {
    const lna = a.lines[i];
    const lnb = b.lines[i];
    if (
      lna.id !== lnb.id ||
      lna.name !== lnb.name ||
      lna.row !== lnb.row ||
      lna.col !== lnb.col ||
      lna.width !== lnb.width ||
      lna.height !== lnb.height
    ) {
      return true;
    }
  }

  return false;
}

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [view, setView] = useState<'map' | 'config'>('map');

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const attr = document.documentElement.getAttribute('data-theme');
    return attr === 'dark' ? 'dark' : 'light';
  });

  const [baseMapData, setBaseMapData] = useState<FullMapData>({
    machines: [],
    cqis: [],
    labels: [],
    lines: [],
  });
  const [mapData, setMapData] = useState<FullMapData>({
    machines: [],
    cqis: [],
    labels: [],
    lines: [],
  });
  const [baseMasterManpower, setBaseMasterManpower] = useState<MasterManpowerData>({
    core: [],
    nonCore: [],
    longShift: [],
  });
  const [personalManpower, setPersonalManpower] = useState<{
    core: ManpowerPerson[];
    nonCore: ManpowerPerson[];
  }>({
    core: [],
    nonCore: [],
  });
  const masterManpower = useMemo<MasterManpowerData>(
    () => ({
      core: mergeManpowerRosterLists(baseMasterManpower.core, personalManpower.core),
      nonCore: mergeManpowerRosterLists(baseMasterManpower.nonCore, personalManpower.nonCore),
      longShift: baseMasterManpower.longShift,
    }),
    [baseMasterManpower, personalManpower]
  );

  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [activePlanning, setActivePlanning] = useState<ActivePlanning | null>(null);
  const [masterAiEntries, setMasterAiEntries] = useState<MasterAiLearningEntry[]>([]);
  const [userAiEntries, setUserAiEntries] = useState<AiLearningEntry[]>([]);
  const [aiEntries, setAiEntries] = useState<AiLearningEntry[]>([]);

  const saveTimerRef = useRef<number | null>(null);
  const latestWorkspaceRef = useRef<WorkspaceState | null>(null);
  const pendingDisplayNameRef = useRef<string | null>(null);

  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const [accessStatus, setAccessStatus] = useState<
    'idle' | 'checking' | 'pending' | 'approved' | 'rejected'
  >('idle');
  const [accessRequestRecord, setAccessRequestRecord] =
    useState<AccessRequestRecord | null>(null);
  const [accessCheckLoading, setAccessCheckLoading] = useState(false);

  // Lazy & cursor-paginated Admin Verification Queue state
  const [accessRequests, setAccessRequests] = useState<AccessRequestRecord[]>([]);
  const [accessRequestsTab, setAccessRequestsTab] = useState<AccessRequestStatus>('pending');
  const [accessRequestsCounts, setAccessRequestsCounts] = useState<
    Record<AccessRequestStatus, number>
  >({ pending: 0, approved: 0, rejected: 0 });
  const [accessRequestsCursor, setAccessRequestsCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [accessRequestsHasMore, setAccessRequestsHasMore] = useState(false);
  const [accessRequestsLoading, setAccessRequestsLoading] = useState(false);
  const [accessRequestsLoadingMore, setAccessRequestsLoadingMore] = useState(false);
  const [accessRequestsError, setAccessRequestsError] = useState<string | null>(null);
  const accessQueueReqIdRef = useRef(0);
  const [accessReviewBusyId, setAccessReviewBusyId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('Pengawas');

  const [isGuestMode, setIsGuestMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('plan_liquid_guest_active') === '1';
    } catch {
      return false;
    }
  });

  const GUEST_USER_SUMMARY = useMemo<AppUserSummary>(
    () => ({
      uid: 'guest-local',
      displayName: 'Mode Tamu (Lokal)',
      email: 'lokal@tanpa-login',
      emailVerified: false,
      photoURL: null,
      providerData: [],
    }),
    []
  );

  const isAdmin = !isGuestMode && isAdminUser(user);

  const persistGuestWorkspace = useCallback(
    (
      nextWs: WorkspaceState,
      nextPersonal?: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] }
    ) => {
      try {
        const rawPrev = localStorage.getItem('plan_liquid_guest_workspace_v2');
        const parsedPrev = rawPrev ? JSON.parse(rawPrev) : {};
        localStorage.setItem(
          'plan_liquid_guest_workspace_v2',
          JSON.stringify({
            workspace: nextWs,
            personalManpower: nextPersonal ?? parsedPrev.personalManpower ?? { core: [], nonCore: [] },
          })
        );
      } catch {
        // Ignore storage errors
      }
    },
    []
  );

  const handleClearAuthFeedback = useCallback(() => {
    setLoginError(null);
    setLoginNotice(null);
  }, []);

  const handleBypassLogin = useCallback(() => {
    setLoginError(null);
    setLoginNotice(null);
    try {
      sessionStorage.setItem('plan_liquid_guest_active', '1');
    } catch {
      // Ignore storage errors
    }
    setIsGuestMode(true);
    setAccessStatus('approved');
    setAccessRequestRecord(null);
    setUserRole('Tamu');
    setWorkspaceReady(false);
  }, []);

  const handleSignOut = useCallback(async () => {
    if (isGuestMode) {
      try {
        sessionStorage.removeItem('plan_liquid_guest_active');
      } catch {
        // Ignore storage errors
      }
      setIsGuestMode(false);
      setWorkspace(null);
      latestWorkspaceRef.current = null;
      setActivePlanning(null);
      setUserAiEntries([]);
      setAiEntries([]);
      setWorkspaceReady(false);
      setAccessStatus('idle');
      setUserRole('Pengawas');
      setBaseMasterManpower({ core: [], nonCore: [], longShift: [] });
      setPersonalManpower({ core: [], nonCore: [] });
      setView('map');
      return;
    }
    await signOutGoogle();
  }, [isGuestMode]);

  const handleGoogleLogin = useCallback(async () => {
    setLoginLoading(true);
    setLoginError(null);
    setLoginNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLoginError(mapFirebaseAuthError(err));
    } finally {
      setLoginLoading(false);
    }
  }, []);

  const handleEmailLogin = useCallback(async (email: string, password: string) => {
    setLoginLoading(true);
    setLoginError(null);
    setLoginNotice(null);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setLoginError(mapFirebaseAuthError(err));
    } finally {
      setLoginLoading(false);
    }
  }, []);

  const handleEmailRegister = useCallback(
    async (name: string, email: string, password: string) => {
      setLoginLoading(true);
      setLoginError(null);
      setLoginNotice(null);
      pendingDisplayNameRef.current = name;
      try {
        await registerWithEmail(email, password, name);
      } catch (err) {
        pendingDisplayNameRef.current = null;
        setLoginError(mapFirebaseAuthError(err));
      } finally {
        setLoginLoading(false);
      }
    },
    []
  );

  const handleResetPassword = useCallback(async (email: string) => {
    setLoginLoading(true);
    setLoginError(null);
    setLoginNotice(null);
    try {
      await resetPasswordByEmail(email);
      setLoginNotice(
        'Tautan pengaturan ulang kata sandi telah dikirim. Periksa kotak masuk atau folder spam email Anda.'
      );
    } catch (err) {
      setLoginError(mapFirebaseAuthError(err));
    } finally {
      setLoginLoading(false);
    }
  }, []);

  const handleRefreshAccessStatus = useCallback(async () => {
    if (!user) return;
    setAccessCheckLoading(true);
    setLoginError(null);
    try {
      const record = isGoogleAuthUser(user)
        ? await ensureGoogleAccessRecord(user)
        : (await getAccessRequestStatus(user.uid)) ||
          (await ensureEmailAccessRequest(user, pendingDisplayNameRef.current || undefined));
      setAccessRequestRecord(record);
      setAccessStatus(record.status);
    } catch (err) {
      setLoginError(mapFirebaseAuthError(err));
    } finally {
      setAccessCheckLoading(false);
    }
  }, [user]);

  const loadAdminAccessQueue = useCallback(
    async (tab: AccessRequestStatus = 'pending', refreshCounts = true) => {
      if (!user || !isAdminUser(user)) return;
      const reqId = ++accessQueueReqIdRef.current;
      setAccessRequestsTab(tab);
      setAccessRequestsLoading(true);
      setAccessRequestsError(null);
      try {
        const [page, counts] = await Promise.all([
          listAccessRequestsPage(tab, { pageSize: 15 }),
          refreshCounts ? getAccessRequestStatusCounts() : Promise.resolve(null),
        ]);
        if (reqId !== accessQueueReqIdRef.current) return;
        setAccessRequests(page.items);
        setAccessRequestsCursor(page.nextCursor);
        setAccessRequestsHasMore(page.hasMore);
        if (counts) {
          setAccessRequestsCounts(counts);
        }
      } catch (err) {
        if (reqId !== accessQueueReqIdRef.current) return;
        console.error('Failed loading access verification queue:', err);
        setAccessRequests([]);
        setAccessRequestsCursor(null);
        setAccessRequestsHasMore(false);
        setAccessRequestsError('Gagal memuat daftar akun. Tekan "Muat Ulang" untuk mencoba lagi.');
      } finally {
        if (reqId === accessQueueReqIdRef.current) {
          setAccessRequestsLoading(false);
        }
      }
    },
    [user]
  );

  const loadMoreAdminAccessRequests = useCallback(async () => {
    if (!user || !isAdminUser(user) || !accessRequestsHasMore || !accessRequestsCursor) return;
    setAccessRequestsLoadingMore(true);
    try {
      const page = await listAccessRequestsPage(accessRequestsTab, {
        pageSize: 15,
        cursor: accessRequestsCursor,
      });
      setAccessRequests((prev) => {
        const seen = new Set(prev.map((item) => item.userId));
        const appended = page.items.filter((item) => !seen.has(item.userId));
        return [...prev, ...appended];
      });
      setAccessRequestsCursor(page.nextCursor);
      setAccessRequestsHasMore(page.hasMore);
    } catch (err) {
      console.error('Failed loading more access requests:', err);
    } finally {
      setAccessRequestsLoadingMore(false);
    }
  }, [user, accessRequestsTab, accessRequestsHasMore, accessRequestsCursor]);

  const handleReviewAccessRequest = useCallback(
    async (targetUserId: string, nextStatus: 'approved' | 'rejected') => {
      if (!user || !isAdminUser(user)) return;
      setAccessReviewBusyId(targetUserId);
      try {
        const prevItem = accessRequests.find((item) => item.userId === targetUserId);
        const prevStatus = prevItem?.status;
        await reviewAccessRequest(targetUserId, nextStatus, user.email || ADMIN_EMAIL);

        setAccessRequests((prev) => prev.filter((item) => item.userId !== targetUserId));
        if (prevStatus && prevStatus !== nextStatus) {
          setAccessRequestsCounts((prev) => ({
            ...prev,
            [prevStatus]: Math.max(0, (prev[prevStatus] || 0) - 1),
            [nextStatus]: (prev[nextStatus] || 0) + 1,
          }));
        }
      } catch (err) {
        console.error('Failed reviewing access request:', err);
      } finally {
        setAccessReviewBusyId(null);
      }
    },
    [user, accessRequests]
  );

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('mapliquid_theme', next);
        localStorage.setItem('theme', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const scheduleWorkspaceSave = useCallback((nextWs: WorkspaceState, uid: string) => {
    latestWorkspaceRef.current = nextWs;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      if (latestWorkspaceRef.current) {
        saveUserWorkspace(uid, latestWorkspaceRef.current).catch((err) => {
          console.error('Failed saving workspace:', err);
        });
      }
    }, 1000);
  }, []);

  // Flush workspace save on unmount
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  // Auth State Subscription
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        try {
          sessionStorage.removeItem('plan_liquid_guest_active');
        } catch {
          // Ignore storage errors
        }
        setIsGuestMode(false);
        if (isAdminUser(firebaseUser)) {
          setAccessStatus('approved');
          setAccessRequestRecord(null);
          setUserRole('Admin');
        } else {
          setAccessStatus('checking');
          setUserRole('Pengawas');
        }
        return;
      }

      const activeGuest = (() => {
        try {
          return sessionStorage.getItem('plan_liquid_guest_active') === '1';
        } catch {
          return false;
        }
      })();
      if (activeGuest) {
        setIsGuestMode(true);
        setAccessStatus('approved');
        setUserRole('Tamu');
        return;
      }

      clearUserFirestoreCache();
      setWorkspace(null);
      latestWorkspaceRef.current = null;
      setActivePlanning(null);
      setUserAiEntries([]);
      setAiEntries([]);
      setWorkspaceReady(false);
      setAccessStatus('idle');
      setAccessRequestRecord(null);
      setAccessRequests([]);
      setAccessRequestsCursor(null);
      setAccessRequestsHasMore(false);
      setAccessRequestsError(null);
      setAccessRequestsLoading(false);
      setAccessRequestsCounts({ pending: 0, approved: 0, rejected: 0 });
      setUserRole('Pengawas');
      setBaseMasterManpower({ core: [], nonCore: [], longShift: [] });
      setPersonalManpower({ core: [], nonCore: [] });
      pendingDisplayNameRef.current = null;
    });
    return () => unsub();
  }, []);

  // Check access status for non-admin accounts (Google + Email/Password) before opening workspace
  useEffect(() => {
    if (!user) return;
    if (isAdminUser(user)) {
      setAccessStatus('approved');
      return;
    }

    let cancelled = false;
    const verifyUserAccess = async () => {
      setAccessStatus('checking');
      try {
        if (isGoogleAuthUser(user)) {
          const record = await ensureGoogleAccessRecord(user);
          if (cancelled) return;
          setAccessRequestRecord(record);
          setAccessStatus(record.status);
          return;
        }
        const record = await ensureEmailAccessRequest(
          user,
          pendingDisplayNameRef.current || undefined
        );
        pendingDisplayNameRef.current = null;
        if (cancelled) return;
        setAccessRequestRecord(record);
        setAccessStatus(record.status);
      } catch (err) {
        console.error('Failed verifying account access request:', err);
        if (!cancelled) {
          setAccessStatus('pending');
          setLoginError('Gagal memeriksa status verifikasi. Tekan "Periksa Status Verifikasi" untuk mencoba lagi.');
        }
      }
    };

    void verifyUserAccess();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Local-only bootstrap for Bypass / Guest mode (never calls Firestore)
  useEffect(() => {
    if (!isGuestMode || user) return;
    let cancelled = false;

    const bootstrapGuestData = async () => {
      setWorkspaceReady(false);
      try {
        const baseUrl = import.meta.env.BASE_URL || './';
        const mapRes = await fetch(`${baseUrl}data/map.json`);
        const rawMap = mapRes.ok ? await mapRes.json() : {};

        const seedMap = parseRawMapJson(rawMap);
        const emptyMasterManpower: MasterManpowerData = {
          core: [],
          nonCore: [],
          longShift: [],
        };
        const emptyRoster: ManpowerRosterStrings = {
          core: [],
          ot: [],
          ww: [],
          nonCore: [],
          qcPassed: [],
        };
        const canonicalAi = buildCanonicalMasterAiLearning(seedMap.machines, seedMap.cqis);

        let savedGuestWs: WorkspaceState | null = null;
        let savedGuestPersonal: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] } = {
          core: [],
          nonCore: [],
        };
        try {
          const rawSaved = localStorage.getItem('plan_liquid_guest_workspace_v2');
          if (rawSaved) {
            const parsed = JSON.parse(rawSaved);
            if (parsed?.workspace && typeof parsed.workspace === 'object') {
              savedGuestWs = parsed.workspace as WorkspaceState;
            }
            if (parsed?.personalManpower && typeof parsed.personalManpower === 'object') {
              savedGuestPersonal = {
                core: Array.isArray(parsed.personalManpower.core) ? parsed.personalManpower.core : [],
                nonCore: Array.isArray(parsed.personalManpower.nonCore) ? parsed.personalManpower.nonCore : [],
              };
            }
          }
        } catch {
          // Ignore malformed localStorage cache
        }

        if (cancelled) return;

        const baseWs: WorkspaceState = {
          userId: 'guest-local',
          machinesStatus: {},
          cqisStatus: {},
          customMapNodes: {},
          manpower: emptyRoster,
          nclsCount: 0,
          milStd: '',
          supportFg: '',
          selectedDate: new Date().toISOString().slice(0, 10),
          selectedShift: 1,
          hasActivePlanning: false,
          activePlanning: {},
          masterSpreadsheetId: '',
          masterSpreadsheetUrl: '',
          masterSpreadsheetTitle: '',
        };

        const normalizedWs: WorkspaceState = savedGuestWs
          ? {
              ...baseWs,
              ...savedGuestWs,
              userId: 'guest-local',
              manpower: {
                core: Array.isArray(savedGuestWs.manpower?.core)
                  ? savedGuestWs.manpower.core
                  : [],
                ot: Array.isArray(savedGuestWs.manpower?.ot)
                  ? savedGuestWs.manpower.ot
                  : [],
                ww: Array.isArray(savedGuestWs.manpower?.ww)
                  ? savedGuestWs.manpower.ww
                  : [],
                nonCore: Array.isArray(savedGuestWs.manpower?.nonCore)
                  ? savedGuestWs.manpower.nonCore
                  : [],
                qcPassed: Array.isArray(savedGuestWs.manpower?.qcPassed)
                  ? savedGuestWs.manpower.qcPassed
                  : [],
              },
            }
          : baseWs;

        setBaseMapData(seedMap);
        setBaseMasterManpower(emptyMasterManpower);
        setPersonalManpower(savedGuestPersonal);
        setMapData(applyWorkspaceToMapData(seedMap, normalizedWs));
        setWorkspace(normalizedWs);
        latestWorkspaceRef.current = normalizedWs;

        if (
          normalizedWs.hasActivePlanning &&
          normalizedWs.activePlanning &&
          Array.isArray((normalizedWs.activePlanning as unknown as ActivePlanning).slots)
        ) {
          setActivePlanning(normalizedWs.activePlanning as unknown as ActivePlanning);
        } else {
          setActivePlanning(null);
        }

        const mergedAi = mergeAiLearningEntries(canonicalAi, []);
        setMasterAiEntries(canonicalAi);
        setUserAiEntries([]);
        setAiEntries(mergedAi);
        setLearnedPairs(mergedAi);
        setWorkspaceReady(true);
      } catch (err) {
        console.error('Guest bootstrap error:', err);
        if (!cancelled) {
          setWorkspaceReady(true);
        }
      }
    };

    void bootstrapGuestData();
    return () => {
      cancelled = true;
    };
  }, [isGuestMode, user]);

  // Initialize user profile, read-only canonical master_data (admin seeds if needed),
  // batched workspace + manpower bundle, and paginated top AI learning entries
  useEffect(() => {
    if (!user || accessStatus !== 'approved') return;
    let cancelled = false;

    const bootstrapUserData = async () => {
      setWorkspaceReady(false);
      try {
        const adminAccount = isAdminUser(user);
        const baseUrl = import.meta.env.BASE_URL || './';
        const [mapRes, mpRes] = await Promise.all([
          fetch(`${baseUrl}data/map.json`),
          fetch(`${baseUrl}data/manpower.json`),
        ]);
        const rawMap = mapRes.ok ? await mapRes.json() : {};
        const rawMp = mpRes.ok ? await mpRes.json() : {};

        const seedMap = parseRawMapJson(rawMap);
        const seedMpDefaults = buildDefaultManpowerFromJson(rawMp);

        const [sharedMap, sharedCore, sharedNonCore] = await Promise.all([
          loadOrSeedMasterMap(user.uid, seedMap, adminAccount),
          loadOrSeedMasterManpowerCore(user.uid, seedMpDefaults.master.core, adminAccount),
          loadOrSeedMasterManpowerNonCore(
            user.uid,
            seedMpDefaults.master.nonCore,
            seedMpDefaults.master.longShift,
            adminAccount
          ),
        ]);
        const sharedManpower: MasterManpowerData = {
          core: sharedCore,
          nonCore: sharedNonCore.nonCore,
          longShift: sharedNonCore.longShift,
        };
        const mpDefaults = buildDefaultManpowerFromJson(sharedManpower);

        if (cancelled) return;
        setBaseMapData(sharedMap);
        setBaseMasterManpower(mpDefaults.master);

        const { profile } = await ensureUserProfileAndMigrate(user);
        if (!cancelled && profile?.role) {
          setUserRole(profile.role);
        }

        const initialRoster = mpDefaults.roster;
        const initialMilStd = mpDefaults.milStd;
        const initialSupportFg = mpDefaults.supportFg;
        const initialNclsCount = 6;

        // Avoid reading 60 planning history docs on startup; only load workspace bundle & top AI learning pages
        const [sharedAiMaster, { workspace: loadedWs, customRoster }, validUserAi] = await Promise.all([
          loadOrSeedMasterAiLearning(user.uid, sharedMap.machines, sharedMap.cqis, adminAccount),
          loadUserWorkspaceBundle(
            user.uid,
            initialRoster,
            initialMilStd,
            initialSupportFg,
            initialNclsCount
          ),
          loadTopUserAiLearning(user.uid, 200),
        ]);

        if (!cancelled) {
          setPersonalManpower(customRoster);
        }

        const mergedAi = mergeAiLearningEntries(sharedAiMaster, validUserAi);

        if (cancelled) return;

        const shouldHydrateDefault = isCompletelyEmptyManpowerWorkspace(loadedWs, customRoster);

        let normalizedWs: WorkspaceState;
        if (shouldHydrateDefault) {
          normalizedWs = {
            ...loadedWs,
            nclsCount: initialNclsCount,
            milStd: initialMilStd,
            supportFg: initialSupportFg,
            manpower: {
              core: [...initialRoster.core],
              ot: [...initialRoster.ot],
              ww: [...initialRoster.ww],
              nonCore: [...initialRoster.nonCore],
              qcPassed: [...initialRoster.qcPassed],
            },
          };
          void saveUserWorkspace(user.uid, normalizedWs).catch((err) => {
            console.error('Failed hydrating default manpower workspace:', err);
          });
        } else {
          const loadedOt = Array.isArray(loadedWs.manpower?.ot)
            ? loadedWs.manpower.ot
            : initialRoster.ot;
          const loadedWw = Array.isArray(loadedWs.manpower?.ww)
            ? loadedWs.manpower.ww
            : initialRoster.ww;
          const specFilter = new Set([
            ...loadedOt.map((n) => n.trim().toLowerCase()),
            ...loadedWw.map((n) => n.trim().toLowerCase()),
          ]);
          const rawCore = Array.isArray(loadedWs.manpower?.core)
            ? loadedWs.manpower.core
            : initialRoster.core;
          const dedupedCore = Array.from(
            new Set(rawCore.map((n) => n.trim()).filter((n) => n && !specFilter.has(n.toLowerCase())))
          );
          const maxInitialCore = Math.max(0, 15 - loadedOt.length - loadedWw.length);
          const finalCore = dedupedCore.slice(0, maxInitialCore);

          normalizedWs = {
            ...loadedWs,
            nclsCount:
              loadedWs.nclsCount !== undefined ? loadedWs.nclsCount : initialNclsCount,
            milStd: loadedWs.milStd !== undefined ? loadedWs.milStd : initialMilStd,
            supportFg: loadedWs.supportFg !== undefined ? loadedWs.supportFg : initialSupportFg,
            manpower: {
              core: finalCore,
              ot: loadedOt,
              ww: loadedWw,
              nonCore: Array.isArray(loadedWs.manpower?.nonCore)
                ? loadedWs.manpower.nonCore
                : initialRoster.nonCore,
              qcPassed: Array.isArray(loadedWs.manpower?.qcPassed)
                ? loadedWs.manpower.qcPassed
                : initialRoster.qcPassed,
            },
          };
        }

        const hydratedMap = applyWorkspaceToMapData(sharedMap, normalizedWs);
        setMapData(hydratedMap);
        setWorkspace(normalizedWs);
        latestWorkspaceRef.current = normalizedWs;

        if (
          normalizedWs.hasActivePlanning &&
          normalizedWs.activePlanning &&
          Array.isArray((normalizedWs.activePlanning as unknown as ActivePlanning).slots)
        ) {
          setActivePlanning(normalizedWs.activePlanning as unknown as ActivePlanning);
        } else {
          setActivePlanning(null);
        }

        setMasterAiEntries(sharedAiMaster);
        setUserAiEntries(validUserAi);
        setAiEntries(mergedAi);
        setLearnedPairs(mergedAi);
        setWorkspaceReady(true);
      } catch (err) {
        console.error('Bootstrap error:', err);
        if (!cancelled) {
          setWorkspaceReady(true);
        }
      }
    };

    void bootstrapUserData();
    return () => {
      cancelled = true;
    };
  }, [user, accessStatus]);

  // Update map data: Admin updates shared canonical master_data/map; Pengawas isolates layout edits in workspace.customMapNodes
  const handleUpdateMapData = useCallback(
    (nextMap: FullMapData, clearedPlan: boolean) => {
      setMapData(nextMap);
      if (!user && !isGuestMode) return;

      const userIsAdmin = !isGuestMode && isAdminUser(user);
      const structureChanged = hasMapStructureChanged(nextMap, baseMapData);
      let nextCustomNodesPatch: Record<string, unknown> | undefined;

      if (structureChanged) {
        const cleanLayout: FullMapData = {
          machines: nextMap.machines.map((m) => ({ ...m, status: 'OFF' })),
          cqis: nextMap.cqis.map((c) => ({ ...c, status: 'OFF' })),
          labels: nextMap.labels,
          lines: nextMap.lines,
        };
        if (userIsAdmin && user) {
          setBaseMapData(cleanLayout);
          nextCustomNodesPatch = {};
          void saveMasterMap(user.uid, cleanLayout).catch((err) => {
            console.error('Failed saving canonical master map:', err);
          });
        } else {
          nextCustomNodesPatch = sanitizeCustomMapNodes(cleanLayout as unknown as Record<string, unknown>);
        }
      }

      const machinesStatus: Record<string, 'ON' | 'OFF'> = {};
      nextMap.machines.forEach((m) => {
        if (m.status === 'RUNNING' || m.status === 'ON') {
          machinesStatus[m.id] = 'RUNNING' as 'ON';
        }
      });

      const cqisStatus: Record<string, 'ON' | 'OFF'> = {};
      nextMap.cqis.forEach((c) => {
        if (c.status === 'READY' || c.status === 'ON') {
          cqisStatus[c.id] = 'READY' as 'ON';
        }
      });

      if (clearedPlan) {
        setActivePlanning(null);
      }

      setWorkspace((prev) => {
        const baseWs = prev || latestWorkspaceRef.current;
        if (!baseWs) return prev;
        const nextPlan = clearedPlan ? null : activePlanning;
        const nextWs: WorkspaceState = {
          ...baseWs,
          machinesStatus,
          cqisStatus,
          customMapNodes:
            nextCustomNodesPatch !== undefined ? nextCustomNodesPatch : baseWs.customMapNodes || {},
          hasActivePlanning: Boolean(nextPlan && nextPlan.slots.length > 0),
          activePlanning: nextPlan ? (nextPlan as unknown as Record<string, unknown>) : {},
        };
        if (isGuestMode || !user) {
          latestWorkspaceRef.current = nextWs;
          persistGuestWorkspace(nextWs);
        } else {
          scheduleWorkspaceSave(nextWs, user.uid);
        }
        return nextWs;
      });
    },
    [user, isGuestMode, baseMapData, activePlanning, scheduleWorkspaceSave, persistGuestWorkspace]
  );

  // Persist custom manpower additions strictly inside the active user's account (or localStorage in guest mode)
  const handleAddPersonalManpower = useCallback(
    (type: 'core' | 'nonCore', person: ManpowerPerson) => {
      if (!user && !isGuestMode) return;
      const cleanName = person.name.trim();
      if (!cleanName) return;
      setPersonalManpower((prev) => {
        const list = [...(prev[type] || [])];
        const idx = list.findIndex(
          (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
        );
        const nextList =
          idx >= 0
            ? list.map((item, i) => (i === idx ? { ...person, name: cleanName } : item))
            : [...list, { ...person, name: cleanName }];
        const nextPersonal = {
          ...prev,
          [type]: nextList,
        };
        if (isGuestMode || !user) {
          if (latestWorkspaceRef.current) {
            persistGuestWorkspace(latestWorkspaceRef.current, nextPersonal);
          }
        } else {
          void saveUserCustomManpowerRoster(user.uid, nextPersonal).catch((err) => {
            console.error('Failed saving personal manpower roster:', err);
          });
        }
        return nextPersonal;
      });
    },
    [user, isGuestMode, persistGuestWorkspace]
  );

  const handleRemovePersonalManpower = useCallback(
    (type: 'core' | 'nonCore', personName: string) => {
      if (!user && !isGuestMode) return;
      const cleanLower = personName.trim().toLowerCase();
      if (!cleanLower) return;
      setPersonalManpower((prev) => {
        const nextList = (prev[type] || []).filter(
          (p) => p.name.trim().toLowerCase() !== cleanLower
        );
        const nextPersonal = {
          ...prev,
          [type]: nextList,
        };
        if (isGuestMode || !user) {
          if (latestWorkspaceRef.current) {
            persistGuestWorkspace(latestWorkspaceRef.current, nextPersonal);
          }
        } else {
          void saveUserCustomManpowerRoster(user.uid, nextPersonal).catch((err) => {
            console.error('Failed removing personal manpower roster:', err);
          });
        }
        return nextPersonal;
      });
    },
    [user, isGuestMode, persistGuestWorkspace]
  );

  const handleUpdateManpowerState = useCallback(
    (patch: {
      manpower?: ManpowerRosterStrings;
      nclsCount?: number;
      milStd?: string;
      supportFg?: string;
      selectedDate?: string;
      selectedShift?: number;
    }) => {
      if (!user && !isGuestMode) return;
      setWorkspace((prev) => {
        const baseWs = prev || latestWorkspaceRef.current;
        if (!baseWs) return prev;
        const nextWs: WorkspaceState = {
          ...baseWs,
          manpower: patch.manpower ?? baseWs.manpower,
          nclsCount: patch.nclsCount !== undefined ? patch.nclsCount : baseWs.nclsCount,
          milStd: patch.milStd !== undefined ? patch.milStd : baseWs.milStd,
          supportFg: patch.supportFg !== undefined ? patch.supportFg : baseWs.supportFg,
          selectedDate: patch.selectedDate ?? baseWs.selectedDate,
          selectedShift: patch.selectedShift ?? baseWs.selectedShift,
        };
        if (isGuestMode || !user) {
          latestWorkspaceRef.current = nextWs;
          persistGuestWorkspace(nextWs);
        } else {
          scheduleWorkspaceSave(nextWs, user.uid);
        }
        return nextWs;
      });
    },
    [user, isGuestMode, scheduleWorkspaceSave, persistGuestWorkspace]
  );

  const handleUpdateActivePlanning = useCallback(
    (nextPlan: ActivePlanning | null) => {
      setActivePlanning(nextPlan);
      if (!user && !isGuestMode) return;
      setWorkspace((prev) => {
        const baseWs = prev || latestWorkspaceRef.current;
        if (!baseWs) return prev;
        const nextWs: WorkspaceState = {
          ...baseWs,
          selectedDate: nextPlan?.date || baseWs.selectedDate,
          selectedShift: nextPlan?.shift || baseWs.selectedShift,
          hasActivePlanning: Boolean(nextPlan && nextPlan.slots.length > 0),
          activePlanning: nextPlan ? (nextPlan as unknown as Record<string, unknown>) : {},
        };
        if (isGuestMode || !user) {
          latestWorkspaceRef.current = nextWs;
          persistGuestWorkspace(nextWs);
        } else {
          scheduleWorkspaceSave(nextWs, user.uid);
        }
        return nextWs;
      });
    },
    [user, isGuestMode, scheduleWorkspaceSave, persistGuestWorkspace]
  );

  const handleEnableCqiOnMap = useCallback(
    (cqi: CqiNode) => {
      const nextCqis = mapData.cqis.map((c) =>
        c.id === cqi.id ? { ...c, status: 'READY' } : c
      );
      handleUpdateMapData({ ...mapData, cqis: nextCqis }, false);
    },
    [mapData, handleUpdateMapData]
  );

  const handleValidateAndSavePlan = useCallback(
    async (plan: ActivePlanning, textOutput: string) => {
      if (isGuestMode || !user) {
        if (latestWorkspaceRef.current) {
          persistGuestWorkspace(latestWorkspaceRef.current);
        }
        return;
      }
      const runningMacs = mapData.machines.filter((m) => m.status === 'RUNNING');
      try {
        const { nextUserAiEntries } = await savePlanningAndLearnBatch(
          user.uid,
          plan,
          runningMacs,
          textOutput,
          userAiEntries,
          baseMapData.machines
        );

        setUserAiEntries(nextUserAiEntries);
        const mergedAi = mergeAiLearningEntries(masterAiEntries, nextUserAiEntries);
        setAiEntries(mergedAi);
        setLearnedPairs(mergedAi);
      } catch (err) {
        console.error('Failed saving planning:', err);
      }
    },
    [user, isGuestMode, mapData.machines, userAiEntries, baseMapData.machines, masterAiEntries, persistGuestWorkspace]
  );

  // Loading gate
  if (!authReady && !isGuestMode) {
    return (
      <div className="auth-gate-screen">
        <div className="auth-gate-card">
          <div className="auth-loading-logo-wrap">
            <AppLogo size={64} />
          </div>
          <div className="auth-gate-brand">PLAN LIQUID 3</div>
          <p className="auth-gate-subtitle">Memverifikasi sesi akun Anda...</p>
          <div className="auth-loading-spinner-row" role="status" aria-live="polite">
            <span className="auth-loading-spinner" aria-hidden="true" />
            <span>Memuat...</span>
          </div>
        </div>
      </div>
    );
  }

  // Login / Register Gate
  if (!user && !isGuestMode) {
    return (
      <GoogleLoginGate
        loading={loginLoading}
        error={loginError}
        notice={loginNotice}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onClearFeedback={handleClearAuthFeedback}
        onLogin={() => void handleGoogleLogin()}
        onBypassLogin={handleBypassLogin}
        onLoginEmail={handleEmailLogin}
        onRegisterEmail={handleEmailRegister}
        onResetPassword={handleResetPassword}
      />
    );
  }

  // Mandatory Admin Verification Gate for Email/Password users
  if (!isGuestMode && accessStatus !== 'approved') {
    const gateStatus: 'checking' | 'pending' | 'rejected' =
      accessStatus === 'rejected'
        ? 'rejected'
        : accessStatus === 'pending'
        ? 'pending'
        : 'checking';
    return (
      <GoogleLoginGate
        loading={loginLoading}
        error={loginError}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onLogin={() => void handleGoogleLogin()}
        onBypassLogin={handleBypassLogin}
        verificationView={{
          status: gateStatus,
          email: accessRequestRecord?.email || user?.email || '',
          displayName: accessRequestRecord?.displayName || user?.displayName || 'Operator',
          role: accessRequestRecord?.role || 'Pengawas',
          note: accessRequestRecord?.note || '',
          checking: accessCheckLoading,
          onRefresh: () => void handleRefreshAccessStatus(),
          onSignOut: () => void handleSignOut(),
        }}
      />
    );
  }

  if (!workspaceReady || !workspace) {
    return (
      <div className="auth-gate-screen">
        <div className="auth-gate-card">
          <div className="auth-loading-logo-wrap">
            <AppLogo size={64} />
          </div>
          <div className="auth-gate-brand">PLAN LIQUID 3</div>
          <p className="auth-gate-subtitle">
            {isGuestMode
              ? 'Menyiapkan data default lokal (Mode Tamu)...'
              : 'Menyiapkan database plan-quality & data planning Anda...'}
          </p>
          <div className="auth-loading-spinner-row" role="status" aria-live="polite">
            <span className="auth-loading-spinner" aria-hidden="true" />
            <span>Memuat workspace...</span>
          </div>
        </div>
      </div>
    );
  }

  const activeDisplayUser: AppUserSummary = user || GUEST_USER_SUMMARY;

  return (
    <>
      {view === 'map' ? (
        <LiveMapView
          user={activeDisplayUser}
          userRole={isGuestMode ? 'Tamu' : userRole}
          theme={theme}
          mapData={mapData}
          activePlanning={activePlanning}
          isAdmin={isAdmin}
          accessRequests={accessRequests}
          accessRequestsCounts={accessRequestsCounts}
          accessRequestsHasMore={accessRequestsHasMore}
          accessRequestsLoading={accessRequestsLoading}
          accessRequestsLoadingMore={accessRequestsLoadingMore}
          accessRequestsError={accessRequestsError}
          accessReviewBusyId={accessReviewBusyId}
          onLoadAccessRequests={loadAdminAccessQueue}
          onLoadMoreAccessRequests={loadMoreAdminAccessRequests}
          onReviewAccessRequest={(targetId, nextStatus) =>
            void handleReviewAccessRequest(targetId, nextStatus)
          }
          onUpdateMapData={handleUpdateMapData}
          onGoToConfig={() => setView('config')}
          onToggleTheme={handleToggleTheme}
          onSignOut={() => void handleSignOut()}
        />
      ) : (
        <ConfigWorkspaceView
          mapData={mapData}
          masterManpower={masterManpower}
          personalManpower={personalManpower}
          manpower={workspace.manpower}
          nclsCount={workspace.nclsCount}
          milStd={workspace.milStd}
          supportFg={workspace.supportFg}
          selectedDate={workspace.selectedDate}
          selectedShift={workspace.selectedShift}
          activePlanning={activePlanning}
          aiLearningEntries={aiEntries}
          onUpdateManpowerState={handleUpdateManpowerState}
          onAddMasterManpower={handleAddPersonalManpower}
          onRemovePersonalManpower={handleRemovePersonalManpower}
          onUpdateActivePlanning={handleUpdateActivePlanning}
          onEnableCqiOnMap={handleEnableCqiOnMap}
          onValidateAndSavePlan={handleValidateAndSavePlan}
          onGoToMap={() => setView('map')}
        />
      )}
      <OfflineIndicator />
    </>
  );
};

export default App;
