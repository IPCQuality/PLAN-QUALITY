import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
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
  ensureEmailAccessRequest,
  ensureUserProfileAndMigrate,
  filterValidUserAiEntries,
  filterValidUserPlanningsForAi,
  getAccessRequestStatus,
  listAccessRequestsForAdmin,
  listUserPlannings,
  loadAiLearning,
  loadOrSeedMasterAiLearning,
  loadOrSeedMasterManpowerCore,
  loadOrSeedMasterManpowerNonCore,
  loadOrSeedMasterMap,
  loadUserWorkspace,
  rebuildAiLearningFromPlannings,
  reviewAccessRequest,
  saveMasterManpowerCore,
  saveMasterManpowerNonCore,
  saveMasterMap,
  saveUserPlanning,
  saveUserWorkspace,
} from './services/firestoreService';
import { syncPlanningToSingleMasterSheet } from './services/sheetsService';
import {
  AccessRequestRecord,
  ActivePlanning,
  AiLearningEntry,
  CqiNode,
  LabelNode,
  MachineNode,
  ManpowerPerson,
  ManpowerRosterStrings,
  MasterAiLearningEntry,
  PlanningRecord,
  UserRole,
  WorkspaceState,
} from './types/planning';
import { AppLogo } from './components/AppLogo';
import { GoogleLoginGate } from './components/GoogleLoginGate';
import { LiveMapView, FullMapData, MapLineBox } from './components/LiveMapView';
import {
  ConfigWorkspaceView,
  MasterManpowerData,
} from './components/ConfigWorkspaceView';
import { SheetsConfirmModal } from './components/SheetsConfirmModal';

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
  const [masterManpower, setMasterManpower] = useState<MasterManpowerData>({
    core: [],
    nonCore: [],
    longShift: [],
  });

  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [activePlanning, setActivePlanning] = useState<ActivePlanning | null>(null);
  const [masterAiEntries, setMasterAiEntries] = useState<MasterAiLearningEntry[]>([]);
  const [aiEntries, setAiEntries] = useState<AiLearningEntry[]>([]);

  const [historyItems, setHistoryItems] = useState<PlanningRecord[]>([]);

  const [sheetsModalPlan, setSheetsModalPlan] = useState<ActivePlanning | null>(null);
  const [sheetsSyncing, setSheetsSyncing] = useState(false);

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

  const [accessRequests, setAccessRequests] = useState<AccessRequestRecord[]>([]);
  const [accessRequestsLoading, setAccessRequestsLoading] = useState(false);
  const [accessReviewBusyId, setAccessReviewBusyId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('Pengawas');

  const isAdmin = isAdminUser(user);

  const handleClearAuthFeedback = useCallback(() => {
    setLoginError(null);
    setLoginNotice(null);
  }, []);

  const handleGoogleLogin = useCallback(async () => {
    setLoginLoading(true);
    setLoginError(null);
    setLoginNotice(null);
    try {
      await signInWithGoogle(true);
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
      const record =
        (await getAccessRequestStatus(user.uid)) ||
        (await ensureEmailAccessRequest(user, pendingDisplayNameRef.current || undefined));
      setAccessRequestRecord(record);
      setAccessStatus(record.status);
    } catch (err) {
      setLoginError(mapFirebaseAuthError(err));
    } finally {
      setAccessCheckLoading(false);
    }
  }, [user]);

  const loadAdminAccessQueue = useCallback(async () => {
    if (!user || !isAdminUser(user)) return;
    setAccessRequestsLoading(true);
    try {
      const list = await listAccessRequestsForAdmin();
      setAccessRequests(list);
    } catch (err) {
      console.error('Failed loading access verification queue:', err);
    } finally {
      setAccessRequestsLoading(false);
    }
  }, [user]);

  const handleReviewAccessRequest = useCallback(
    async (targetUserId: string, status: 'approved' | 'rejected') => {
      if (!user || !isAdminUser(user)) return;
      setAccessReviewBusyId(targetUserId);
      try {
        await reviewAccessRequest(targetUserId, status, user.email || ADMIN_EMAIL);
        setAccessRequests((prev) =>
          prev.map((item) =>
            item.userId === targetUserId
              ? { ...item, status, reviewedBy: user.email || ADMIN_EMAIL }
              : item
          )
        );
      } catch (err) {
        console.error('Failed reviewing access request:', err);
      } finally {
        setAccessReviewBusyId(null);
      }
    },
    [user]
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
      if (!firebaseUser) {
        setWorkspace(null);
        latestWorkspaceRef.current = null;
        setActivePlanning(null);
        setHistoryItems([]);
        setAiEntries([]);
        setWorkspaceReady(false);
        setAccessStatus('idle');
        setAccessRequestRecord(null);
        setAccessRequests([]);
        setUserRole('Pengawas');
        pendingDisplayNameRef.current = null;
      } else if (isAdminUser(firebaseUser) || isGoogleAuthUser(firebaseUser)) {
        setAccessStatus('approved');
        setAccessRequestRecord(null);
        setUserRole(isAdminUser(firebaseUser) ? 'Admin' : 'Pengawas');
      } else {
        setAccessStatus('checking');
        setUserRole('Pengawas');
      }
    });
    return () => unsub();
  }, []);

  // Check admin approval status for Email/Password users before opening workspace
  useEffect(() => {
    if (!user) return;
    if (isAdminUser(user) || isGoogleAuthUser(user)) {
      setAccessStatus('approved');
      return;
    }

    let cancelled = false;
    const verifyEmailUser = async () => {
      setAccessStatus('checking');
      try {
        const record = await ensureEmailAccessRequest(
          user,
          pendingDisplayNameRef.current || undefined
        );
        pendingDisplayNameRef.current = null;
        if (cancelled) return;
        setAccessRequestRecord(record);
        setAccessStatus(record.status);
      } catch (err) {
        console.error('Failed verifying email access request:', err);
        if (!cancelled) {
          setAccessStatus('pending');
          setLoginError('Gagal memeriksa status verifikasi. Tekan "Periksa Status Verifikasi" untuk mencoba lagi.');
        }
      }
    };

    void verifyEmailUser();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Load Admin Verification Queue whenever suryadi.k94@gmail.com signs in
  useEffect(() => {
    if (!user || !isAdminUser(user) || accessStatus !== 'approved') {
      setAccessRequests([]);
      return;
    }
    void loadAdminAccessQueue();
  }, [user, accessStatus, loadAdminAccessQueue]);

  // Initialize user profile, shared master_data (map & manpower), local history migration, workspace & AI learning
  useEffect(() => {
    if (!user || accessStatus !== 'approved') return;
    let cancelled = false;

    const bootstrapUserData = async () => {
      setWorkspaceReady(false);
      try {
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
          loadOrSeedMasterMap(user.uid, seedMap),
          loadOrSeedMasterManpowerCore(user.uid, seedMpDefaults.master.core),
          loadOrSeedMasterManpowerNonCore(
            user.uid,
            seedMpDefaults.master.nonCore,
            seedMpDefaults.master.longShift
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
        setMasterManpower(mpDefaults.master);

        const { profile } = await ensureUserProfileAndMigrate(user);
        if (!cancelled && profile?.role) {
          setUserRole(profile.role);
        }

        const [sharedAiMaster, loadedWs, loadedPlannings, rawUserAi] = await Promise.all([
          loadOrSeedMasterAiLearning(user.uid, sharedMap.machines, sharedMap.cqis),
          loadUserWorkspace(
            user.uid,
            mpDefaults.roster,
            mpDefaults.milStd,
            mpDefaults.supportFg
          ),
          listUserPlannings(user.uid),
          loadAiLearning(user.uid),
        ]);

        const validUserPlannings = filterValidUserPlanningsForAi(loadedPlannings);
        const validUserAi = filterValidUserAiEntries(rawUserAi, validUserPlannings);
        const mergedAi = mergeAiLearningEntries(sharedAiMaster, validUserAi);

        if (cancelled) return;

        const loadedOt = loadedWs.manpower?.ot?.length ? loadedWs.manpower.ot : mpDefaults.roster.ot;
        const loadedWw = loadedWs.manpower?.ww?.length ? loadedWs.manpower.ww : mpDefaults.roster.ww;
        const specFilter = new Set([
          ...loadedOt.map((n) => n.trim().toLowerCase()),
          ...loadedWw.map((n) => n.trim().toLowerCase()),
        ]);
        const rawCore = loadedWs.manpower?.core?.length ? loadedWs.manpower.core : mpDefaults.roster.core;
        const dedupedCore = Array.from(
          new Set(rawCore.map((n) => n.trim()).filter((n) => n && !specFilter.has(n.toLowerCase())))
        );
        const maxInitialCore = Math.max(0, 15 - loadedOt.length - loadedWw.length);
        const finalCore = dedupedCore.slice(0, maxInitialCore);

        const normalizedWs: WorkspaceState = {
          ...loadedWs,
          milStd: loadedWs.milStd !== undefined ? loadedWs.milStd : mpDefaults.milStd,
          supportFg: loadedWs.supportFg !== undefined ? loadedWs.supportFg : mpDefaults.supportFg,
          manpower: {
            core: finalCore.length ? finalCore : mpDefaults.roster.core,
            ot: loadedOt,
            ww: loadedWw,
            nonCore: loadedWs.manpower?.nonCore?.length
              ? loadedWs.manpower.nonCore
              : mpDefaults.roster.nonCore,
            qcPassed: loadedWs.manpower?.qcPassed || mpDefaults.roster.qcPassed,
          },
        };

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
        setAiEntries(mergedAi);
        setLearnedPairs(mergedAi);
        setHistoryItems(loadedPlannings);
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

  // Update map data & sync shared master map if topology changed + personal live statuses in workspace
  const handleUpdateMapData = useCallback(
    (nextMap: FullMapData, clearedPlan: boolean) => {
      setMapData(nextMap);
      if (!user) return;

      const structureChanged = hasMapStructureChanged(nextMap, baseMapData);
      if (structureChanged) {
        const cleanMaster: FullMapData = {
          machines: nextMap.machines.map((m) => ({ ...m, status: 'OFF' })),
          cqis: nextMap.cqis.map((c) => ({ ...c, status: 'OFF' })),
          labels: nextMap.labels,
          lines: nextMap.lines,
        };
        setBaseMapData(cleanMaster);
        void saveMasterMap(user.uid, cleanMaster).catch((err) => {
          console.error('Failed saving shared master map:', err);
        });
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
          customMapNodes: {},
          hasActivePlanning: Boolean(nextPlan && nextPlan.slots.length > 0),
          activePlanning: nextPlan ? (nextPlan as unknown as Record<string, unknown>) : {},
        };
        scheduleWorkspaceSave(nextWs, user.uid);
        return nextWs;
      });
    },
    [user, baseMapData, activePlanning, scheduleWorkspaceSave]
  );

  // Persist permanent manpower additions to separated master_data/manpower_core or manpower_non_core
  const handleAddMasterManpower = useCallback(
    (type: 'core' | 'nonCore', person: ManpowerPerson) => {
      if (!user) return;
      setMasterManpower((prev) => {
        const list = [...(prev[type] || [])];
        const exists = list.some(
          (p) => p.name.trim().toLowerCase() === person.name.trim().toLowerCase()
        );
        if (exists) return prev;
        const nextList = [...list, person];
        const nextMaster: MasterManpowerData = {
          ...prev,
          [type]: nextList,
        };
        if (type === 'core') {
          void saveMasterManpowerCore(user.uid, nextList).catch((err) => {
            console.error('Failed saving shared master core manpower:', err);
          });
        } else {
          void saveMasterManpowerNonCore(user.uid, nextList, prev.longShift || []).catch((err) => {
            console.error('Failed saving shared master non-core manpower:', err);
          });
        }
        return nextMaster;
      });
    },
    [user]
  );

  // Atomic functional update prevents synchronous calls from overwriting each other
  const handleUpdateManpowerState = useCallback(
    (patch: {
      manpower?: ManpowerRosterStrings;
      nclsCount?: number;
      milStd?: string;
      supportFg?: string;
      selectedDate?: string;
      selectedShift?: number;
    }) => {
      if (!user) return;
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
        scheduleWorkspaceSave(nextWs, user.uid);
        return nextWs;
      });
    },
    [user, scheduleWorkspaceSave]
  );

  const handleUpdateActivePlanning = useCallback(
    (nextPlan: ActivePlanning | null) => {
      setActivePlanning(nextPlan);
      if (!user) return;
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
        scheduleWorkspaceSave(nextWs, user.uid);
        return nextWs;
      });
    },
    [user, scheduleWorkspaceSave]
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
      if (!user) return;
      const runningMacs = mapData.machines.filter((m) => m.status === 'RUNNING');
      try {
        const savedRecord = await saveUserPlanning(user.uid, plan, runningMacs, textOutput);
        const nextHistory = [
          savedRecord,
          ...historyItems.filter((p) => p.id !== savedRecord.id),
        ].sort((a, b) => {
          const cmp = b.date.localeCompare(a.date);
          return cmp !== 0 ? cmp : Number(b.shift || 1) - Number(a.shift || 1);
        });

        setHistoryItems(nextHistory);

        // Rebuild user's shift- & recency-aware AI entries and merge with canonical master baseline
        const rebuiltUserAi = await rebuildAiLearningFromPlannings(
          user.uid,
          nextHistory,
          baseMapData.machines
        );
        const mergedAi = mergeAiLearningEntries(masterAiEntries, rebuiltUserAi);
        setAiEntries(mergedAi);
        setLearnedPairs(mergedAi);
      } catch (err) {
        console.error('Failed saving planning:', err);
      }
    },
    [user, mapData.machines, historyItems, baseMapData.machines, masterAiEntries]
  );

  const handleConfirmSheetsSync = useCallback(async () => {
    if (!user || !sheetsModalPlan) return;
    const baseWs = latestWorkspaceRef.current || workspace;
    if (!baseWs) return;
    setSheetsSyncing(true);
    try {
      const runningMacs = mapData.machines.filter((m) => m.status === 'RUNNING');
      const result = await syncPlanningToSingleMasterSheet(
        sheetsModalPlan,
        runningMacs,
        baseWs.masterSpreadsheetId
      );

      let latestWsSnapshot: WorkspaceState | null = null;
      setWorkspace((prev) => {
        const cur = prev || latestWorkspaceRef.current || baseWs;
        const nextWs: WorkspaceState = {
          ...cur,
          masterSpreadsheetId: result.spreadsheetId,
          masterSpreadsheetUrl: result.spreadsheetUrl,
          masterSpreadsheetTitle: result.spreadsheetTitle,
        };
        latestWsSnapshot = nextWs;
        latestWorkspaceRef.current = nextWs;
        return nextWs;
      });
      if (latestWsSnapshot) {
        await saveUserWorkspace(user.uid, latestWsSnapshot);
      }

      await saveUserPlanning(
        user.uid,
        sheetsModalPlan,
        runningMacs,
        '',
        result.syncedAt
      ).catch(() => {});

      setSheetsModalPlan(null);
    } catch (err) {
      console.error('Gagal sinkronisasi Google Sheets:', err);
    } finally {
      setSheetsSyncing(false);
    }
  }, [user, workspace, sheetsModalPlan, mapData.machines]);

  // Loading gate
  if (!authReady) {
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
  if (!user) {
    return (
      <GoogleLoginGate
        loading={loginLoading}
        error={loginError}
        notice={loginNotice}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onClearFeedback={handleClearAuthFeedback}
        onLogin={() => void handleGoogleLogin()}
        onLoginEmail={handleEmailLogin}
        onRegisterEmail={handleEmailRegister}
        onResetPassword={handleResetPassword}
      />
    );
  }

  // Mandatory Admin Verification Gate for Email/Password users
  if (accessStatus !== 'approved') {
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
        verificationView={{
          status: gateStatus,
          email: accessRequestRecord?.email || user.email || '',
          displayName: accessRequestRecord?.displayName || user.displayName || 'Operator',
          role: accessRequestRecord?.role || 'Pengawas',
          note: accessRequestRecord?.note || '',
          checking: accessCheckLoading,
          onRefresh: () => void handleRefreshAccessStatus(),
          onSignOut: () => void signOutGoogle(),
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
            Menyiapkan database plan-quality &amp; data planning Anda...
          </p>
          <div className="auth-loading-spinner-row" role="status" aria-live="polite">
            <span className="auth-loading-spinner" aria-hidden="true" />
            <span>Memuat workspace...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {view === 'map' ? (
        <LiveMapView
          user={user}
          userRole={userRole}
          theme={theme}
          mapData={mapData}
          activePlanning={activePlanning}
          isAdmin={isAdmin}
          accessRequests={accessRequests}
          accessRequestsLoading={accessRequestsLoading}
          accessReviewBusyId={accessReviewBusyId}
          onRefreshAccessRequests={() => void loadAdminAccessQueue()}
          onReviewAccessRequest={(targetId, nextStatus) =>
            void handleReviewAccessRequest(targetId, nextStatus)
          }
          onUpdateMapData={handleUpdateMapData}
          onGoToConfig={() => setView('config')}
          onToggleTheme={handleToggleTheme}
          onSignOut={() => void signOutGoogle()}
        />
      ) : (
        <ConfigWorkspaceView
          mapData={mapData}
          masterManpower={masterManpower}
          manpower={workspace.manpower}
          nclsCount={workspace.nclsCount}
          milStd={workspace.milStd}
          supportFg={workspace.supportFg}
          selectedDate={workspace.selectedDate}
          selectedShift={workspace.selectedShift}
          activePlanning={activePlanning}
          masterSpreadsheetId={workspace.masterSpreadsheetId}
          masterSpreadsheetUrl={workspace.masterSpreadsheetUrl}
          masterSpreadsheetTitle={workspace.masterSpreadsheetTitle}
          aiLearningEntries={aiEntries}
          onUpdateManpowerState={handleUpdateManpowerState}
          onAddMasterManpower={handleAddMasterManpower}
          onUpdateActivePlanning={handleUpdateActivePlanning}
          onEnableCqiOnMap={handleEnableCqiOnMap}
          onValidateAndSavePlan={handleValidateAndSavePlan}
          onOpenSheetsConfirm={(plan) => setSheetsModalPlan(plan)}
          onGoToMap={() => setView('map')}
        />
      )}

      <SheetsConfirmModal
        open={Boolean(sheetsModalPlan)}
        syncing={sheetsSyncing}
        date={sheetsModalPlan?.date || workspace.selectedDate}
        shift={sheetsModalPlan?.shift || workspace.selectedShift}
        slotCount={sheetsModalPlan?.slots?.length || 0}
        machineCount={
          sheetsModalPlan?.slots?.reduce((acc, s) => acc + (s.machines?.length || 0), 0) || 0
        }
        masterSpreadsheetId={workspace.masterSpreadsheetId}
        masterSpreadsheetUrl={workspace.masterSpreadsheetUrl}
        masterSpreadsheetTitle={workspace.masterSpreadsheetTitle}
        onCancel={() => {
          if (!sheetsSyncing) setSheetsModalPlan(null);
        }}
        onConfirm={() => void handleConfirmSheetsSync()}
      />
    </>
  );
};

export default App;
