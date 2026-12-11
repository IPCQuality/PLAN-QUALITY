import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isAdminUser,
  OperationType,
} from '../lib/firebase';
import { buildCanonicalMasterAiLearning, rule } from '../engine/brain';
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
  MasterAiLearningDoc,
  MasterAiLearningEntry,
  MasterManpowerCoreDoc,
  MasterManpowerDoc,
  MasterManpowerNonCoreDoc,
  MasterMapDoc,
  MasterMapLineBox,
  PlanningRecord,
  UserManpowerCoreDoc,
  UserManpowerNonCoreDoc,
  UserManpowerRosterDoc,
  UserProfile,
  UserRole,
  WorkspaceState,
} from '../types/planning';

const LEGACY_SEED_PLAN_IDS = new Set([
  'planning-2026-09-15-shift1',
  'planning-2026-09-16-shift1',
  'planning-2026-09-17-shift1',
  'planning-2026-09-18-shift1',
  'planning-2026-09-19-shift1',
  'planning-2026-09-20-shift1',
  'planning-2026-09-21-shift1',
  'planning-2026-09-22-shift1',
  'planning-2026-09-23-shift1',
  'planning-2026-09-24-shift1',
  'planning-2026-09-25-shift1',
  'planning-2026-09-29-shift3',
  'planning-2026-10-01-shift3',
]);

const LEGACY_SEED_DATES = new Set([
  '2026-09-15',
  '2026-09-16',
  '2026-09-17',
  '2026-09-18',
  '2026-09-19',
  '2026-09-20',
  '2026-09-21',
  '2026-09-22',
  '2026-09-23',
  '2026-09-24',
  '2026-09-25',
  '2026-09-29',
  '2026-10-01',
]);

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\.json$/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned || `doc_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

function cleanStringArray(arr: unknown, maxItems = 60, maxLen = 100): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => clampStr(typeof x === 'object' && x ? (x as { name?: string }).name : x, maxLen).trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeMachineForMaster(m: MachineNode & { qtytimbang?: number }) {
  const row = Number(m.row ?? m.position?.row ?? 0);
  const col = Number(m.col ?? m.position?.col ?? 0);
  return {
    id: clampStr(m.id, 60),
    name: clampStr(m.name || m.id, 80),
    line: clampStr(m.line || 'LINE A', 30),
    status: 'OFF',
    cluster: clampStr(m.cluster || '', 40),
    ws: clampStr(m.ws || rule.getWorkstationKey(m) || '', 20),
    qtytimbang: Number(m.qtytimbang ?? 8),
    row,
    col,
    position: { row, col },
  };
}

function sanitizeCqiForMaster(c: CqiNode & { priority?: string[] }) {
  const row = Number(c.row ?? c.position?.row ?? 0);
  const col = Number(c.col ?? c.position?.col ?? 0);
  return {
    id: clampStr(c.id, 60),
    name: clampStr(c.name || c.id, 80),
    line: clampStr(c.line || rule.getCqiPrimaryLine(c) || '', 30),
    status: 'OFF',
    ws: clampStr(c.ws || '', 20),
    priority: cleanStringArray(c.priority || [], 20, 40),
    row,
    col,
    position: { row, col },
  };
}

function sanitizeLabelForMaster(l: LabelNode) {
  return {
    id: clampStr(l.id, 60),
    name: clampStr(l.name, 120),
    row: Number(l.row || 0),
    col: Number(l.col || 0),
    colSpan: Number(l.colSpan ?? 1),
    rowSpan: Number(l.rowSpan ?? 1),
    type: clampStr(l.type || 'box', 30),
  };
}

function sanitizeLineBoxForMaster(ln: MasterMapLineBox) {
  return {
    id: clampStr(ln.id, 60),
    name: clampStr(ln.name, 80),
    row: Number(ln.row || 0),
    col: Number(ln.col || 0),
    width: Number(ln.width || 4),
    height: Number(ln.height || 4),
    borderColor: clampStr(ln.borderColor || '#3b82f6', 30),
    textColor: clampStr(ln.textColor || '#60a5fa', 30),
  };
}

function sanitizePersonForMaster(p: ManpowerPerson): ManpowerPerson {
  return {
    id: clampStr(p.id || '', 40),
    name: clampStr(p.name || '', 100).trim(),
    cqi_priority: clampStr(p.cqi_priority || '', 40),
    job_priority: clampStr(p.job_priority || '', 60),
  };
}

function sanitizeMasterAiEntry(e: MasterAiLearningEntry): MasterAiLearningEntry {
  return {
    machineId: clampStr(e.machineId, 80),
    machineName: clampStr(e.machineName, 80),
    ws: clampStr(e.ws || '', 20),
    cqiNum: Math.min(100, Math.max(1, Number(e.cqiNum || 1))),
    cqiName: clampStr(e.cqiName || `CQI ${e.cqiNum}`, 40),
    shift: Number(e.shift ?? 0),
    weight: Math.min(1000, Math.max(1, Number(e.weight || 5))),
  };
}

async function readLegacyMasterManpower(): Promise<Partial<MasterManpowerDoc> | null> {
  try {
    const snap = await getDoc(doc(db, 'master_data', 'manpower'));
    if (snap.exists()) {
      return snap.data() as MasterManpowerDoc;
    }
  } catch {
    // Legacy doc absent or skipped cleanly
  }
  return null;
}

export async function loadOrSeedMasterMap(
  uid: string,
  seedMap: {
    machines: (MachineNode & { qtytimbang?: number })[];
    cqis: (CqiNode & { priority?: string[] })[];
    labels: LabelNode[];
    lines: MasterMapLineBox[];
  }
): Promise<{
  machines: (MachineNode & { qtytimbang?: number })[];
  cqis: (CqiNode & { priority?: string[] })[];
  labels: LabelNode[];
  lines: MasterMapLineBox[];
}> {
  const path = 'master_data/map';
  const ref = doc(db, 'master_data', 'map');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as MasterMapDoc;
      return {
        machines: Array.isArray(data.machines) && data.machines.length > 0 ? data.machines : seedMap.machines,
        cqis: Array.isArray(data.cqis) && data.cqis.length > 0 ? data.cqis : seedMap.cqis,
        labels: Array.isArray(data.labels) ? data.labels : seedMap.labels,
        lines: Array.isArray(data.lines) ? data.lines : seedMap.lines,
      };
    }

    const sanitizedPayload = {
      masterId: 'map' as const,
      machines: (seedMap.machines || []).slice(0, 250).map(sanitizeMachineForMaster),
      cqis: (seedMap.cqis || []).slice(0, 60).map(sanitizeCqiForMaster),
      labels: (seedMap.labels || []).slice(0, 100).map(sanitizeLabelForMaster),
      lines: (seedMap.lines || []).slice(0, 40).map(sanitizeLineBoxForMaster),
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, sanitizedPayload);
    return {
      machines: sanitizedPayload.machines,
      cqis: sanitizedPayload.cqis,
      labels: sanitizedPayload.labels,
      lines: sanitizedPayload.lines,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMasterMap(
  uid: string,
  nextMap: {
    machines: (MachineNode & { qtytimbang?: number })[];
    cqis: (CqiNode & { priority?: string[] })[];
    labels: LabelNode[];
    lines: MasterMapLineBox[];
  }
): Promise<void> {
  const path = 'master_data/map';
  const ref = doc(db, 'master_data', 'map');
  try {
    const snap = await getDoc(ref);
    const body = {
      masterId: 'map' as const,
      machines: (nextMap.machines || []).slice(0, 250).map(sanitizeMachineForMaster),
      cqis: (nextMap.cqis || []).slice(0, 60).map(sanitizeCqiForMaster),
      labels: (nextMap.labels || []).slice(0, 100).map(sanitizeLabelForMaster),
      lines: (nextMap.lines || []).slice(0, 40).map(sanitizeLineBoxForMaster),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { ...body, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, body);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadOrSeedMasterManpowerCore(
  uid: string,
  seedCore: ManpowerPerson[]
): Promise<ManpowerPerson[]> {
  const path = 'master_data/manpower_core';
  const ref = doc(db, 'master_data', 'manpower_core');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as MasterManpowerCoreDoc;
      return Array.isArray(data.core) && data.core.length > 0 ? data.core : seedCore;
    }

    // Preserve any existing additions from legacy combined master_data/manpower during split
    const legacy = await readLegacyMasterManpower();
    const initialCore =
      legacy && Array.isArray(legacy.core) && legacy.core.length > 0 ? legacy.core : seedCore;

    const sanitizedPayload = {
      masterId: 'manpower_core' as const,
      core: (initialCore || []).slice(0, 80).map(sanitizePersonForMaster),
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, sanitizedPayload);
    return sanitizedPayload.core;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadOrSeedMasterManpowerNonCore(
  uid: string,
  seedNonCore: ManpowerPerson[],
  seedLongShift: ManpowerPerson[]
): Promise<{ nonCore: ManpowerPerson[]; longShift: ManpowerPerson[] }> {
  const path = 'master_data/manpower_non_core';
  const ref = doc(db, 'master_data', 'manpower_non_core');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as MasterManpowerNonCoreDoc;
      return {
        nonCore: Array.isArray(data.nonCore) && data.nonCore.length > 0 ? data.nonCore : seedNonCore,
        longShift: Array.isArray(data.longShift) ? data.longShift : seedLongShift,
      };
    }

    // Preserve any existing additions from legacy combined master_data/manpower during split
    const legacy = await readLegacyMasterManpower();
    const initialNonCore =
      legacy && Array.isArray(legacy.nonCore) && legacy.nonCore.length > 0
        ? legacy.nonCore
        : seedNonCore;
    const initialLongShift =
      legacy && Array.isArray(legacy.longShift) ? legacy.longShift : seedLongShift;

    const sanitizedPayload = {
      masterId: 'manpower_non_core' as const,
      nonCore: (initialNonCore || []).slice(0, 80).map(sanitizePersonForMaster),
      longShift: (initialLongShift || []).slice(0, 80).map(sanitizePersonForMaster),
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, sanitizedPayload);
    return {
      nonCore: sanitizedPayload.nonCore,
      longShift: sanitizedPayload.longShift,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadOrSeedMasterAiLearning(
  uid: string,
  machines: MachineNode[],
  cqis: CqiNode[]
): Promise<MasterAiLearningEntry[]> {
  const path = 'master_data/ai_learning';
  const ref = doc(db, 'master_data', 'ai_learning');
  const canonical = buildCanonicalMasterAiLearning(machines, cqis).map(sanitizeMasterAiEntry);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as MasterAiLearningDoc;
      if (
        data.priorityRule === '1_CORE_4_MACHINES' &&
        data.maxCoreMachines === 4 &&
        Array.isArray(data.entries) &&
        data.entries.length > 0
      ) {
        return data.entries;
      }
      await updateDoc(ref, {
        priorityRule: '1_CORE_4_MACHINES',
        maxCoreMachines: 4,
        maxWithNonCore: 6,
        entries: canonical.slice(0, 250),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      return canonical;
    }

    await setDoc(ref, {
      masterId: 'ai_learning' as const,
      priorityRule: '1_CORE_4_MACHINES',
      maxCoreMachines: 4,
      maxWithNonCore: 6,
      entries: canonical.slice(0, 250),
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return canonical;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function buildPlanningDocId(date: string, shift: number): string {
  return sanitizeId(`planning-${date || 'unknown'}-shift${shift || 1}`);
}

export function serializeActivePlanningToRecord(
  uid: string,
  plan: ActivePlanning,
  runningMachines: MachineNode[],
  textOutput: string,
  syncedToSheetAt = ''
): Omit<PlanningRecord, 'id' | 'createdAt' | 'updatedAt'> {
  const slots = (plan.slots || []).slice(0, 35).map((s, idx) => {
    const coreArr = cleanStringArray(s.coreNames, 10, 80);
    const ncArr = cleanStringArray(s.nonCore, 15, 80);
    const lsArr = cleanStringArray(s.longshift, 15, 80);
    const machinesArr = (s.machines || []).slice(0, 30);
    const machinesStrList = machinesArr.map((m) => clampStr(m.name || m.id, 60));
    const machineIdsList = machinesArr.map((m) => clampStr(m.id || m.name, 60));
    const parts = rule.getSlotMachineParts(machinesArr, runningMachines);
    const formatted = parts.map((p) => p.text).join(', ') || '-';
    return {
      no: idx + 1,
      cqi: clampStr(s.name || `CQI ${s.cqiNum}`, 40),
      cqiNum: Number(s.cqiNum || rule.getCqiNumber(s)),
      cqi_line: clampStr(s.line || '-', 30),
      core: coreArr,
      non_core: ncArr,
      longshift: lsArr,
      total_manpower: coreArr.length + ncArr.length + lsArr.length,
      total_machines: machinesArr.length,
      machines: machinesStrList,
      machineIds: machineIdsList,
      machines_formatted: clampStr(formatted, 400),
      machineColAssignments: s.machineColAssignments || {},
    };
  });

  const unassignedMachines = (plan.unassignedMachines || []).slice(0, 150).map((m) => ({
    id: clampStr(m.id || m.name, 60),
    name: clampStr(m.name || m.id, 80),
    line: clampStr(m.line || '', 30),
    cluster: clampStr(m.cluster || '', 40),
    ws: clampStr(rule.getWorkstationKey(m) || m.ws || '', 20),
  }));

  const date = clampStr(plan.date || new Date().toISOString().slice(0, 10), 20);
  const shift = Math.min(3, Math.max(1, Number(plan.shift || 1)));

  return {
    userId: uid,
    fileName: clampStr(`planning-${date}-shift${shift}.json`, 150),
    date,
    shift,
    mode: clampStr(plan.mode || 'standard', 40),
    totalCqi: slots.length,
    totalMachinesRunning: slots.reduce((sum, s) => sum + s.total_machines, 0),
    totalCore: slots.reduce((sum, s) => sum + s.core.length, 0),
    totalNonCore: slots.reduce((sum, s) => sum + s.non_core.length, 0),
    totalLongshift: slots.reduce((sum, s) => sum + s.longshift.length, 0),
    specialAssignments: {
      qcPassed: clampStr((plan.qcPassed || []).join(', '), 300),
      milStd: clampStr(plan.milStd ?? '', 100),
      supportFg: clampStr(plan.supportFg ?? '', 100),
    },
    slots,
    unassignedMachines,
    textOutput: clampStr(textOutput, 20000),
    syncedToSheetAt: clampStr(syncedToSheetAt, 60),
  };
}

export async function ensureUserProfileAndMigrate(
  user: User
): Promise<{ profile: UserProfile }> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  let profile: UserProfile | null = null;
  const targetRole: UserRole = isAdminUser(user) ? 'Admin' : 'Pengawas';

  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      profile = data;
      const nextEmail = clampStr(user.email || data.email, 320);
      const nextName = clampStr(user.displayName || data.displayName || 'Operator', 160);
      const nextPhoto = clampStr(user.photoURL || data.photoURL || '', 500);
      const nextRole: UserRole = isAdminUser(user)
        ? 'Admin'
        : data.role === 'Pengawas'
        ? 'Pengawas'
        : 'Pengawas';
      const needsUpdate =
        nextEmail !== data.email ||
        nextName !== data.displayName ||
        nextPhoto !== data.photoURL ||
        data.role !== nextRole ||
        !data.migratedLocalHistory;

      if (needsUpdate) {
        const patch: Record<string, unknown> = {
          email: nextEmail,
          displayName: nextName,
          photoURL: nextPhoto,
          migratedLocalHistory: true,
          updatedAt: serverTimestamp(),
        };
        if (data.role !== nextRole) {
          patch.role = nextRole;
        }
        await updateDoc(doc(db, 'users', uid), patch);
        profile = {
          ...data,
          email: nextEmail,
          displayName: nextName,
          photoURL: nextPhoto,
          role: nextRole,
          migratedLocalHistory: true,
        };
      }
    } else {
      // Every new user receives role 'Pengawas' automatically (Admin only for verified admin email)
      const newProfile = {
        userId: uid,
        email: clampStr(user.email || '', 320),
        displayName: clampStr(user.displayName || 'Operator', 160),
        photoURL: clampStr(user.photoURL || '', 500),
        role: targetRole,
        migratedLocalHistory: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', uid), newProfile);
      profile = {
        userId: uid,
        email: newProfile.email,
        displayName: newProfile.displayName,
        photoURL: newProfile.photoURL,
        role: targetRole,
        migratedLocalHistory: true,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  return { profile: profile! };
}

export function buildDefaultWorkspaceState(
  uid: string,
  defaultManpower: ManpowerRosterStrings,
  defaultMilStd = '',
  defaultSupportFg = '',
  defaultNclsCount = 0
): WorkspaceState {
  return {
    userId: uid,
    machinesStatus: {},
    cqisStatus: {},
    customMapNodes: {},
    manpower: defaultManpower,
    nclsCount: defaultNclsCount,
    milStd: defaultMilStd,
    supportFg: defaultSupportFg,
    selectedDate: new Date().toISOString().slice(0, 10),
    selectedShift: 1,
    hasActivePlanning: false,
    activePlanning: {},
    masterSpreadsheetId: '',
    masterSpreadsheetUrl: '',
    masterSpreadsheetTitle: '',
  };
}

export async function saveUserManpowerCore(
  uid: string,
  data: { core: string[]; ot: string[]; ww: string[] }
): Promise<void> {
  const path = `users/${uid}/manpower/core`;
  const ref = doc(db, 'users', uid, 'manpower', 'core');
  try {
    const snap = await getDoc(ref);
    const payload = {
      userId: uid,
      category: 'core' as const,
      core: cleanStringArray(data.core, 60, 100),
      ot: cleanStringArray(data.ot, 60, 100),
      ww: cleanStringArray(data.ww, 60, 100),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const prev = snap.data() as UserManpowerCoreDoc;
      const unchanged =
        JSON.stringify(prev.core || []) === JSON.stringify(payload.core) &&
        JSON.stringify(prev.ot || []) === JSON.stringify(payload.ot) &&
        JSON.stringify(prev.ww || []) === JSON.stringify(payload.ww);
      if (unchanged) return;
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserManpowerNonCore(
  uid: string,
  data: {
    nonCore: string[];
    qcPassed: string[];
    nclsCount: number;
    milStd: string;
    supportFg: string;
  }
): Promise<void> {
  const path = `users/${uid}/manpower/non_core`;
  const ref = doc(db, 'users', uid, 'manpower', 'non_core');
  try {
    const snap = await getDoc(ref);
    const payload = {
      userId: uid,
      category: 'non_core' as const,
      nonCore: cleanStringArray(data.nonCore, 60, 100),
      qcPassed: cleanStringArray(data.qcPassed, 60, 100),
      nclsCount: Math.min(50, Math.max(0, Number(data.nclsCount || 0))),
      milStd: clampStr(data.milStd ?? '', 100),
      supportFg: clampStr(data.supportFg ?? '', 100),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const prev = snap.data() as UserManpowerNonCoreDoc;
      const unchanged =
        JSON.stringify(prev.nonCore || []) === JSON.stringify(payload.nonCore) &&
        JSON.stringify(prev.qcPassed || []) === JSON.stringify(payload.qcPassed) &&
        Number(prev.nclsCount ?? 0) === payload.nclsCount &&
        (prev.milStd ?? '') === payload.milStd &&
        (prev.supportFg ?? '') === payload.supportFg;
      if (unchanged) return;
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function mergeManpowerRosterLists(
  baseList: ManpowerPerson[],
  personalList: ManpowerPerson[]
): ManpowerPerson[] {
  const merged = new Map<string, ManpowerPerson>();
  (baseList || []).forEach((p) => {
    const key = String(p?.name || '').trim().toLowerCase();
    if (key) merged.set(key, p);
  });
  (personalList || []).forEach((p) => {
    const key = String(p?.name || '').trim().toLowerCase();
    if (key) merged.set(key, p);
  });
  return Array.from(merged.values());
}

export async function loadUserCustomManpowerRoster(
  uid: string
): Promise<{ core: ManpowerPerson[]; nonCore: ManpowerPerson[] }> {
  const path = `users/${uid}/manpower/roster`;
  const ref = doc(db, 'users', uid, 'manpower', 'roster');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserManpowerRosterDoc;
      return {
        core: Array.isArray(data.core)
          ? data.core.map(sanitizePersonForMaster).filter((p) => Boolean(p.name))
          : [],
        nonCore: Array.isArray(data.nonCore)
          ? data.nonCore.map(sanitizePersonForMaster).filter((p) => Boolean(p.name))
          : [],
      };
    }

    await setDoc(ref, {
      userId: uid,
      category: 'roster' as const,
      core: [],
      nonCore: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { core: [], nonCore: [] };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserCustomManpowerRoster(
  uid: string,
  data: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] }
): Promise<void> {
  const path = `users/${uid}/manpower/roster`;
  const ref = doc(db, 'users', uid, 'manpower', 'roster');
  try {
    const snap = await getDoc(ref);
    const payload = {
      userId: uid,
      category: 'roster' as const,
      core: (data.core || [])
        .map(sanitizePersonForMaster)
        .filter((p) => Boolean(p.name))
        .slice(0, 80),
      nonCore: (data.nonCore || [])
        .map(sanitizePersonForMaster)
        .filter((p) => Boolean(p.name))
        .slice(0, 80),
      updatedAt: serverTimestamp(),
    };

    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserWorkspace(
  uid: string,
  defaultManpower: ManpowerRosterStrings,
  defaultMilStd = '',
  defaultSupportFg = '',
  defaultNclsCount = 0
): Promise<WorkspaceState> {
  const path = `users/${uid}/workspace/main`;
  try {
    const [wsSnap, coreSnap, nonCoreSnap] = await Promise.all([
      getDoc(doc(db, 'users', uid, 'workspace', 'main')),
      getDoc(doc(db, 'users', uid, 'manpower', 'core')),
      getDoc(doc(db, 'users', uid, 'manpower', 'non_core')),
    ]);

    let wsData: WorkspaceState;
    if (wsSnap.exists()) {
      const data = wsSnap.data() as WorkspaceState;
      wsData = {
        ...buildDefaultWorkspaceState(
          uid,
          defaultManpower,
          defaultMilStd,
          defaultSupportFg,
          defaultNclsCount
        ),
        ...data,
        userId: uid,
      };
    } else {
      wsData = buildDefaultWorkspaceState(
        uid,
        defaultManpower,
        defaultMilStd,
        defaultSupportFg,
        defaultNclsCount
      );
      await setDoc(doc(db, 'users', uid, 'workspace', 'main'), {
        ...wsData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    let coreFields = {
      core: wsData.manpower?.core || defaultManpower.core,
      ot: wsData.manpower?.ot || defaultManpower.ot,
      ww: wsData.manpower?.ww || defaultManpower.ww,
    };
    if (coreSnap.exists()) {
      const cDoc = coreSnap.data() as UserManpowerCoreDoc;
      coreFields = {
        core: Array.isArray(cDoc.core) ? cDoc.core : coreFields.core,
        ot: Array.isArray(cDoc.ot) ? cDoc.ot : coreFields.ot,
        ww: Array.isArray(cDoc.ww) ? cDoc.ww : coreFields.ww,
      };
    } else {
      await setDoc(doc(db, 'users', uid, 'manpower', 'core'), {
        userId: uid,
        category: 'core' as const,
        core: cleanStringArray(coreFields.core, 60, 100),
        ot: cleanStringArray(coreFields.ot, 60, 100),
        ww: cleanStringArray(coreFields.ww, 60, 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    let nonCoreFields = {
      nonCore: wsData.manpower?.nonCore || defaultManpower.nonCore,
      qcPassed: wsData.manpower?.qcPassed || defaultManpower.qcPassed,
      nclsCount: wsData.nclsCount,
      milStd: wsData.milStd,
      supportFg: wsData.supportFg,
    };
    if (nonCoreSnap.exists()) {
      const ncDoc = nonCoreSnap.data() as UserManpowerNonCoreDoc;
      nonCoreFields = {
        nonCore: Array.isArray(ncDoc.nonCore) ? ncDoc.nonCore : nonCoreFields.nonCore,
        qcPassed: Array.isArray(ncDoc.qcPassed) ? ncDoc.qcPassed : nonCoreFields.qcPassed,
        nclsCount: ncDoc.nclsCount !== undefined ? Number(ncDoc.nclsCount) : nonCoreFields.nclsCount,
        milStd: ncDoc.milStd !== undefined ? ncDoc.milStd : nonCoreFields.milStd,
        supportFg: ncDoc.supportFg !== undefined ? ncDoc.supportFg : nonCoreFields.supportFg,
      };
    } else {
      await setDoc(doc(db, 'users', uid, 'manpower', 'non_core'), {
        userId: uid,
        category: 'non_core' as const,
        nonCore: cleanStringArray(nonCoreFields.nonCore, 60, 100),
        qcPassed: cleanStringArray(nonCoreFields.qcPassed, 60, 100),
        nclsCount: Math.min(50, Math.max(0, Number(nonCoreFields.nclsCount || 0))),
        milStd: clampStr(nonCoreFields.milStd ?? '', 100),
        supportFg: clampStr(nonCoreFields.supportFg ?? '', 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      ...wsData,
      manpower: {
        core: coreFields.core,
        ot: coreFields.ot,
        ww: coreFields.ww,
        nonCore: nonCoreFields.nonCore,
        qcPassed: nonCoreFields.qcPassed,
      },
      nclsCount: nonCoreFields.nclsCount,
      milStd: nonCoreFields.milStd,
      supportFg: nonCoreFields.supportFg,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserWorkspace(
  uid: string,
  workspace: WorkspaceState
): Promise<void> {
  const path = `users/${uid}/workspace/main`;
  const ref = doc(db, 'users', uid, 'workspace', 'main');
  try {
    const existingSnap = await getDoc(ref);
    const cleanedCore = cleanStringArray(workspace.manpower?.core, 60, 100);
    const cleanedOt = cleanStringArray(workspace.manpower?.ot, 60, 100);
    const cleanedWw = cleanStringArray(workspace.manpower?.ww, 60, 100);
    const cleanedNonCore = cleanStringArray(workspace.manpower?.nonCore, 60, 100);
    const cleanedQcPassed = cleanStringArray(workspace.manpower?.qcPassed, 60, 100);
    const cleanedNcls = Math.min(50, Math.max(0, Number(workspace.nclsCount || 0)));
    const cleanedMilStd = clampStr(workspace.milStd ?? '', 100);
    const cleanedSupportFg = clampStr(workspace.supportFg ?? '', 100);

    const payload = {
      userId: uid,
      machinesStatus: workspace.machinesStatus || {},
      cqisStatus: workspace.cqisStatus || {},
      customMapNodes: workspace.customMapNodes || {},
      manpower: {
        core: cleanedCore,
        ot: cleanedOt,
        ww: cleanedWw,
        nonCore: cleanedNonCore,
        qcPassed: cleanedQcPassed,
      },
      nclsCount: cleanedNcls,
      milStd: cleanedMilStd,
      supportFg: cleanedSupportFg,
      selectedDate: clampStr(workspace.selectedDate || new Date().toISOString().slice(0, 10), 20),
      selectedShift: Math.min(3, Math.max(1, Number(workspace.selectedShift || 1))),
      hasActivePlanning: Boolean(workspace.hasActivePlanning),
      activePlanning: workspace.activePlanning || {},
      masterSpreadsheetId: clampStr(workspace.masterSpreadsheetId || '', 200),
      masterSpreadsheetUrl: clampStr(workspace.masterSpreadsheetUrl || '', 500),
      masterSpreadsheetTitle: clampStr(workspace.masterSpreadsheetTitle || '', 200),
      updatedAt: serverTimestamp(),
    };

    await Promise.all([
      !existingSnap.exists()
        ? setDoc(ref, { ...payload, createdAt: serverTimestamp() })
        : updateDoc(ref, payload),
      saveUserManpowerCore(uid, { core: cleanedCore, ot: cleanedOt, ww: cleanedWw }),
      saveUserManpowerNonCore(uid, {
        nonCore: cleanedNonCore,
        qcPassed: cleanedQcPassed,
        nclsCount: cleanedNcls,
        milStd: cleanedMilStd,
        supportFg: cleanedSupportFg,
      }),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserPlannings(uid: string): Promise<PlanningRecord[]> {
  const path = `users/${uid}/plannings`;
  try {
    const q = query(
      collection(db, 'users', uid, 'plannings'),
      where('userId', '==', uid),
      orderBy('date', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<PlanningRecord, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function filterValidUserPlanningsForAi(plannings: PlanningRecord[]): PlanningRecord[] {
  return (plannings || []).filter((p) => {
    const docId = String(p.id || '').replace(/\.json$/i, '');
    return !LEGACY_SEED_PLAN_IDS.has(docId);
  });
}

export function filterValidUserAiEntries(
  entries: AiLearningEntry[],
  validUserPlannings: PlanningRecord[]
): AiLearningEntry[] {
  const activeDates = new Set(validUserPlannings.map((p) => String(p.date || '').trim()).filter(Boolean));
  return (entries || []).filter((e) => {
    const d = String(e.lastDate || '').trim();
    if (!d) return false;
    // Ignore stale legacy /history seed learning entries from 2026-09..2026-10-01 unless explicitly saved
    if (LEGACY_SEED_DATES.has(d) && !activeDates.has(d)) {
      return false;
    }
    return true;
  });
}

export async function saveUserPlanning(
  uid: string,
  plan: ActivePlanning,
  runningMachines: MachineNode[],
  textOutput: string,
  syncedToSheetAt = ''
): Promise<PlanningRecord> {
  const docId = buildPlanningDocId(plan.date, plan.shift);
  const path = `users/${uid}/plannings/${docId}`;
  const ref = doc(db, 'users', uid, 'plannings', docId);
  const body = serializeActivePlanningToRecord(uid, plan, runningMachines, textOutput, syncedToSheetAt);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...body,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...body,
        updatedAt: serverTimestamp(),
      });
    }
    return { ...body, id: docId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadAiLearning(uid: string): Promise<AiLearningEntry[]> {
  const path = `users/${uid}/ai_learning`;
  try {
    const q = query(
      collection(db, 'users', uid, 'ai_learning'),
      where('userId', '==', uid),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data() as Omit<AiLearningEntry, 'id'>;
      return {
        ...raw,
        shift: raw.shift !== undefined ? Number(raw.shift) : 0,
        lastDate: raw.lastDate ? String(raw.lastDate) : '',
        id: d.id,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function synthesizeAiLearningFromPlannings(
  uid: string,
  plannings: PlanningRecord[],
  masterMachines: MachineNode[] = []
): AiLearningEntry[] {
  const machineLookup = new Map<string, MachineNode>();
  masterMachines.forEach((m) => {
    if (m.id) machineLookup.set(String(m.id).toUpperCase(), m);
    if (m.name) machineLookup.set(String(m.name).toUpperCase(), m);
  });

  // Sort chronologically ascending so later dates earn higher recency boost
  const chronological = [...(plannings || [])].sort((a, b) => {
    const cmp = String(a.date || '').localeCompare(String(b.date || ''));
    if (cmp !== 0) return cmp;
    return Number(a.shift || 1) - Number(b.shift || 1);
  });

  const acc = new Map<string, AiLearningEntry>();
  const totalPlans = Math.max(1, chronological.length);

  chronological.forEach((record, pIdx) => {
    const shift = Math.min(3, Math.max(1, Number(record.shift || 1)));
    const date = clampStr(record.date || '', 20);
    // Recency bonus: latest planning records weigh more than older ones
    const recencyWeight = 1 + Math.round(((pIdx + 1) / totalPlans) * 3);

    (record.slots || []).forEach((s) => {
      const cqiNum = Number(s.cqiNum || rule.getCqiNumber(s.cqi));
      if (!cqiNum || cqiNum <= 0) return;
      const cqiName = clampStr(s.cqi || `CQI ${cqiNum}`, 100);
      const macNames = Array.isArray(s.machines) ? s.machines : [];
      const macIds = Array.isArray(s.machineIds) ? s.machineIds : [];
      const len = Math.max(macNames.length, macIds.length);

      for (let i = 0; i < len; i++) {
        const rawKey = String(macIds[i] || macNames[i] || '').trim();
        if (!rawKey) continue;
        const matched =
          machineLookup.get(rawKey.toUpperCase()) ||
          machineLookup.get(String(macNames[i] || '').toUpperCase());
        const machineId = clampStr(matched?.id || rawKey, 100);
        const machineName = clampStr(matched?.name || macNames[i] || rawKey, 100);
        const docId = sanitizeId(`s${shift}_${machineId}__cqi${cqiNum}`);
        const prev = acc.get(docId);
        if (prev) {
          prev.weight = Math.min(100000, prev.weight + recencyWeight);
          if (date > (prev.lastDate || '')) prev.lastDate = date;
          prev.cqiName = cqiName;
          prev.machineName = machineName;
        } else {
          acc.set(docId, {
            id: docId,
            userId: uid,
            shift,
            lastDate: date,
            machineId,
            machineName,
            cqiNum,
            cqiName,
            weight: recencyWeight,
          });
        }
      }
    });
  });

  return Array.from(acc.values())
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 220);
}

export async function rebuildAiLearningFromPlannings(
  uid: string,
  plannings: PlanningRecord[],
  masterMachines: MachineNode[] = []
): Promise<AiLearningEntry[]> {
  const path = `users/${uid}/ai_learning`;
  const validPlannings = filterValidUserPlanningsForAi(plannings);
  const desired = synthesizeAiLearningFromPlannings(uid, validPlannings, masterMachines);
  const desiredMap = new Map(desired.map((e) => [e.id, e]));

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'ai_learning'), where('userId', '==', uid), limit(300))
    );
    const existingIds = new Map<string, AiLearningEntry>();
    existingSnap.docs.forEach((d) => {
      const data = d.data() as Omit<AiLearningEntry, 'id'>;
      existingIds.set(d.id, { ...data, id: d.id });
    });

    let batch = writeBatch(db);
    let opCount = 0;

    const flushIfNeeded = async () => {
      if (opCount >= 420) {
        await batch.commit();
        batch = writeBatch(db);
        opCount = 0;
      }
    };

    for (const oldId of existingIds.keys()) {
      if (!desiredMap.has(oldId)) {
        const ref = doc(db, 'users', uid, 'ai_learning', oldId);
        batch.delete(ref);
        opCount++;
        await flushIfNeeded();
      }
    }

    for (const entry of desired) {
      const prev = existingIds.get(entry.id);
      const ref = doc(db, 'users', uid, 'ai_learning', entry.id);
      if (prev) {
        const unchanged =
          prev.weight === entry.weight &&
          Number(prev.shift ?? 0) === Number(entry.shift ?? 0) &&
          (prev.lastDate || '') === (entry.lastDate || '') &&
          prev.cqiName === entry.cqiName &&
          prev.machineName === entry.machineName;
        if (unchanged) continue;

        batch.update(ref, {
          shift: Number(entry.shift || 0),
          lastDate: clampStr(entry.lastDate || '', 20),
          machineName: entry.machineName,
          cqiName: entry.cqiName,
          weight: entry.weight,
          updatedAt: serverTimestamp(),
        });
        opCount++;
        await flushIfNeeded();
      } else {
        batch.set(ref, {
          userId: uid,
          shift: Number(entry.shift || 0),
          lastDate: clampStr(entry.lastDate || '', 20),
          machineId: entry.machineId,
          machineName: entry.machineName,
          cqiNum: entry.cqiNum,
          cqiName: entry.cqiName,
          weight: entry.weight,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount++;
        await flushIfNeeded();
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }

    return desired;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureEmailAccessRequest(
  user: User,
  fallbackDisplayName?: string
): Promise<AccessRequestRecord> {
  const uid = user.uid;
  const path = `access_requests/${uid}`;
  const ref = doc(db, 'access_requests', uid);
  const cleanEmail = clampStr((user.email || '').trim().toLowerCase(), 320);
  const emailPrefix = cleanEmail.split('@')[0] || 'Operator';
  const cleanName = clampStr(
    (fallbackDisplayName || user.displayName || emailPrefix).trim() || 'Operator',
    160
  );

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as AccessRequestRecord;
      const needsNamePatch =
        existing.status === 'pending' &&
        Boolean(fallbackDisplayName) &&
        cleanName !== existing.displayName;
      const needsRoleBackfill = existing.status === 'pending' && existing.role !== 'Pengawas';

      if (needsNamePatch || needsRoleBackfill) {
        const patch: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (needsNamePatch) patch.displayName = cleanName;
        if (needsRoleBackfill) patch.role = 'Pengawas';
        await updateDoc(ref, patch);
        return {
          ...existing,
          displayName: needsNamePatch ? cleanName : existing.displayName,
          role: 'Pengawas',
        };
      }
      return { ...existing, role: existing.role || 'Pengawas' };
    }

    const payload: Omit<AccessRequestRecord, 'createdAt' | 'updatedAt'> & {
      createdAt: unknown;
      updatedAt: unknown;
    } = {
      userId: uid,
      email: cleanEmail,
      displayName: cleanName,
      provider: 'password',
      role: 'Pengawas',
      status: 'pending',
      reviewedBy: '',
      note: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      userId: uid,
      email: cleanEmail,
      displayName: cleanName,
      provider: 'password',
      role: 'Pengawas',
      status: 'pending',
      reviewedBy: '',
      note: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getAccessRequestStatus(
  uid: string
): Promise<AccessRequestRecord | null> {
  const path = `access_requests/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'access_requests', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as AccessRequestRecord;
    return { ...data, role: data.role || 'Pengawas' };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAccessRequestsForAdmin(): Promise<AccessRequestRecord[]> {
  const path = 'access_requests';
  try {
    const q = query(
      collection(db, 'access_requests'),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as AccessRequestRecord;
      return { ...data, role: data.role || 'Pengawas' };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function reviewAccessRequest(
  targetUserId: string,
  status: Extract<AccessRequestStatus, 'approved' | 'rejected'>,
  reviewerEmail: string,
  note = ''
): Promise<void> {
  const path = `access_requests/${targetUserId}`;
  try {
    await updateDoc(doc(db, 'access_requests', targetUserId), {
      status,
      role: 'Pengawas',
      reviewedBy: clampStr(reviewerEmail.trim().toLowerCase(), 320),
      note: clampStr(note.trim(), 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

