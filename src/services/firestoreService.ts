import { User } from 'firebase/auth';
import {
  collection,
  doc,
  DocumentData,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  QueryConstraint,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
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

// ============================================================================
// In-Memory Session Cache (Eliminates redundant pre-write getDoc reads & no-ops)
// ============================================================================
interface CachedUserWriteState {
  workspaceExists: boolean;
  coreExists: boolean;
  nonCoreExists: boolean;
  rosterExists: boolean;
  lastMapJson?: string;
  lastManpowerJson?: string;
  lastPlanningJson?: string;
  lastCoreJson?: string;
  lastNonCoreJson?: string;
  lastRosterJson?: string;
  savedPlanningIds: Set<string>;
}

const sessionWriteCache = new Map<string, CachedUserWriteState>();
let masterMapExistsCache: boolean | null = null;

function getOrCreateSessionCache(uid: string): CachedUserWriteState {
  let entry = sessionWriteCache.get(uid);
  if (!entry) {
    entry = {
      workspaceExists: false,
      coreExists: false,
      nonCoreExists: false,
      rosterExists: false,
      savedPlanningIds: new Set<string>(),
    };
    sessionWriteCache.set(uid, entry);
  }
  return entry;
}

export function clearUserFirestoreCache(uid?: string): void {
  if (uid) {
    sessionWriteCache.delete(uid);
  } else {
    sessionWriteCache.clear();
    masterMapExistsCache = null;
  }
}

function isMissingIndexError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code === 'failed-precondition' ||
    msg.includes('requires an index') ||
    msg.includes('failed-precondition')
  );
}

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

export function sanitizeMachineForMaster(m: MachineNode & { qtytimbang?: number }) {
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

export function sanitizeCqiForMaster(c: CqiNode & { priority?: string[] }) {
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

export function sanitizeLabelForMaster(l: LabelNode) {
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

export function sanitizeLineBoxForMaster(ln: MasterMapLineBox) {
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

export function sanitizeCustomMapNodes(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const typed = raw as {
    machines?: (MachineNode & { qtytimbang?: number })[];
    cqis?: (CqiNode & { priority?: string[] })[];
    labels?: LabelNode[];
    lines?: MasterMapLineBox[];
  };
  const next: Record<string, unknown> = {};
  if (Array.isArray(typed.machines) && typed.machines.length > 0) {
    next.machines = typed.machines.slice(0, 250).map(sanitizeMachineForMaster);
  }
  if (Array.isArray(typed.cqis) && typed.cqis.length > 0) {
    next.cqis = typed.cqis.slice(0, 60).map(sanitizeCqiForMaster);
  }
  if (Array.isArray(typed.labels) && typed.labels.length > 0) {
    next.labels = typed.labels.slice(0, 100).map(sanitizeLabelForMaster);
  }
  if (Array.isArray(typed.lines) && typed.lines.length > 0) {
    next.lines = typed.lines.slice(0, 40).map(sanitizeLineBoxForMaster);
  }
  return next;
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
    // Legacy doc absent or restricted to admin
  }
  return null;
}

// ============================================================================
// Shared Canonical Master Data (Read-Only for Pengawas, Writable Only by Admin)
// ============================================================================
export async function loadOrSeedMasterMap(
  uid: string,
  seedMap: {
    machines: (MachineNode & { qtytimbang?: number })[];
    cqis: (CqiNode & { priority?: string[] })[];
    labels: LabelNode[];
    lines: MasterMapLineBox[];
  },
  isAdmin = false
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
      masterMapExistsCache = true;
      const data = snap.data() as MasterMapDoc;
      return {
        machines: Array.isArray(data.machines) && data.machines.length > 0 ? data.machines : seedMap.machines,
        cqis: Array.isArray(data.cqis) && data.cqis.length > 0 ? data.cqis : seedMap.cqis,
        labels: Array.isArray(data.labels) ? data.labels : seedMap.labels,
        lines: Array.isArray(data.lines) ? data.lines : seedMap.lines,
      };
    }

    masterMapExistsCache = false;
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

    if (isAdmin) {
      await setDoc(ref, sanitizedPayload);
      masterMapExistsCache = true;
    }

    return {
      machines: sanitizedPayload.machines,
      cqis: sanitizedPayload.cqis,
      labels: sanitizedPayload.labels,
      lines: sanitizedPayload.lines,
    };
  } catch (error) {
    handleFirestoreError(error, isAdmin ? OperationType.WRITE : OperationType.GET, path);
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
    if (masterMapExistsCache === null) {
      const snap = await getDoc(ref);
      masterMapExistsCache = snap.exists();
    }
    const body = {
      masterId: 'map' as const,
      machines: (nextMap.machines || []).slice(0, 250).map(sanitizeMachineForMaster),
      cqis: (nextMap.cqis || []).slice(0, 60).map(sanitizeCqiForMaster),
      labels: (nextMap.labels || []).slice(0, 100).map(sanitizeLabelForMaster),
      lines: (nextMap.lines || []).slice(0, 40).map(sanitizeLineBoxForMaster),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (!masterMapExistsCache) {
      await setDoc(ref, { ...body, createdAt: serverTimestamp() });
      masterMapExistsCache = true;
    } else {
      await updateDoc(ref, body);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadOrSeedMasterManpowerCore(
  uid: string,
  seedCore: ManpowerPerson[],
  isAdmin = false
): Promise<ManpowerPerson[]> {
  const path = 'master_data/manpower_core';
  const ref = doc(db, 'master_data', 'manpower_core');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as MasterManpowerCoreDoc;
      return Array.isArray(data.core) && data.core.length > 0 ? data.core : seedCore;
    }

    if (!isAdmin) {
      return seedCore;
    }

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
    handleFirestoreError(error, isAdmin ? OperationType.WRITE : OperationType.GET, path);
  }
}

export async function loadOrSeedMasterManpowerNonCore(
  uid: string,
  seedNonCore: ManpowerPerson[],
  seedLongShift: ManpowerPerson[],
  isAdmin = false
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

    if (!isAdmin) {
      return { nonCore: seedNonCore, longShift: seedLongShift };
    }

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
    handleFirestoreError(error, isAdmin ? OperationType.WRITE : OperationType.GET, path);
  }
}

export async function loadOrSeedMasterAiLearning(
  uid: string,
  machines: MachineNode[],
  cqis: CqiNode[],
  isAdmin = false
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
      if (isAdmin) {
        await updateDoc(ref, {
          priorityRule: '1_CORE_4_MACHINES',
          maxCoreMachines: 4,
          maxWithNonCore: 6,
          entries: canonical.slice(0, 250),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
      return canonical;
    }

    if (isAdmin) {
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
    }
    return canonical;
  } catch (error) {
    handleFirestoreError(error, isAdmin ? OperationType.WRITE : OperationType.GET, path);
  }
}

// ============================================================================
// Planning Serialization
// ============================================================================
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

// ============================================================================
// Private Per-User Profile
// ============================================================================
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
      const nextRole: UserRole = isAdminUser(user) ? 'Admin' : 'Pengawas';
      const needsUpdate =
        nextEmail !== data.email ||
        nextName !== data.displayName ||
        nextPhoto !== data.photoURL ||
        (isAdminUser(user) && data.role !== nextRole) ||
        !data.migratedLocalHistory;

      if (needsUpdate) {
        const patch: Record<string, unknown> = {
          email: nextEmail,
          displayName: nextName,
          photoURL: nextPhoto,
          migratedLocalHistory: true,
          updatedAt: serverTimestamp(),
        };
        if (isAdminUser(user) && data.role !== nextRole) {
          patch.role = nextRole;
        }
        await updateDoc(doc(db, 'users', uid), patch);
        profile = {
          ...data,
          email: nextEmail,
          displayName: nextName,
          photoURL: nextPhoto,
          role: isAdminUser(user) ? nextRole : data.role,
          migratedLocalHistory: true,
        };
      }
    } else {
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

export async function saveUserCustomManpowerRoster(
  uid: string,
  data: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] }
): Promise<void> {
  const path = `users/${uid}/manpower/roster`;
  const ref = doc(db, 'users', uid, 'manpower', 'roster');
  const cache = getOrCreateSessionCache(uid);
  try {
    const cleanedCore = (data.core || [])
      .map(sanitizePersonForMaster)
      .filter((p) => Boolean(p.name))
      .slice(0, 80);
    const cleanedNonCore = (data.nonCore || [])
      .map(sanitizePersonForMaster)
      .filter((p) => Boolean(p.name))
      .slice(0, 80);

    const rosterSignature = JSON.stringify({ core: cleanedCore, nonCore: cleanedNonCore });
    if (cache.rosterExists && cache.lastRosterJson === rosterSignature) {
      return;
    }

    const payload = {
      userId: uid,
      category: 'roster' as const,
      core: cleanedCore,
      nonCore: cleanedNonCore,
      updatedAt: serverTimestamp(),
    };

    if (!cache.rosterExists) {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
      } else {
        await updateDoc(ref, {
          core: cleanedCore,
          nonCore: cleanedNonCore,
          updatedAt: serverTimestamp(),
        });
      }
      cache.rosterExists = true;
    } else {
      await updateDoc(ref, {
        core: cleanedCore,
        nonCore: cleanedNonCore,
        updatedAt: serverTimestamp(),
      });
    }
    cache.lastRosterJson = rosterSignature;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// Batched Workspace + Manpower Bootstrap & Dirty-Diff Batched Save
// ============================================================================
export async function loadUserWorkspaceBundle(
  uid: string,
  defaultManpower: ManpowerRosterStrings,
  defaultMilStd = '',
  defaultSupportFg = '',
  defaultNclsCount = 0
): Promise<{
  workspace: WorkspaceState;
  customRoster: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] };
}> {
  const path = `users/${uid}/workspace/main`;
  const cache = getOrCreateSessionCache(uid);
  try {
    const wsRef = doc(db, 'users', uid, 'workspace', 'main');
    const coreRef = doc(db, 'users', uid, 'manpower', 'core');
    const nonCoreRef = doc(db, 'users', uid, 'manpower', 'non_core');
    const rosterRef = doc(db, 'users', uid, 'manpower', 'roster');

    const [wsSnap, coreSnap, nonCoreSnap, rosterSnap] = await Promise.all([
      getDoc(wsRef),
      getDoc(coreRef),
      getDoc(nonCoreRef),
      getDoc(rosterRef),
    ]);

    const batch = writeBatch(db);
    let hasInitialBatchWrites = false;

    let wsData: WorkspaceState;
    if (wsSnap.exists()) {
      cache.workspaceExists = true;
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
      batch.set(wsRef, {
        ...wsData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.workspaceExists = true;
      hasInitialBatchWrites = true;
    }

    let coreFields = {
      core: cleanStringArray(wsData.manpower?.core || defaultManpower.core, 60, 100),
      ot: cleanStringArray(wsData.manpower?.ot || defaultManpower.ot, 60, 100),
      ww: cleanStringArray(wsData.manpower?.ww || defaultManpower.ww, 60, 100),
    };
    if (coreSnap.exists()) {
      cache.coreExists = true;
      const cDoc = coreSnap.data() as UserManpowerCoreDoc;
      coreFields = {
        core: Array.isArray(cDoc.core) ? cleanStringArray(cDoc.core, 60, 100) : coreFields.core,
        ot: Array.isArray(cDoc.ot) ? cleanStringArray(cDoc.ot, 60, 100) : coreFields.ot,
        ww: Array.isArray(cDoc.ww) ? cleanStringArray(cDoc.ww, 60, 100) : coreFields.ww,
      };
    } else {
      batch.set(coreRef, {
        userId: uid,
        category: 'core' as const,
        core: coreFields.core,
        ot: coreFields.ot,
        ww: coreFields.ww,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.coreExists = true;
      hasInitialBatchWrites = true;
    }

    let nonCoreFields = {
      nonCore: cleanStringArray(wsData.manpower?.nonCore || defaultManpower.nonCore, 60, 100),
      qcPassed: cleanStringArray(wsData.manpower?.qcPassed || defaultManpower.qcPassed, 60, 100),
      nclsCount: Math.min(50, Math.max(0, Number(wsData.nclsCount || 0))),
      milStd: clampStr(wsData.milStd ?? '', 100),
      supportFg: clampStr(wsData.supportFg ?? '', 100),
    };
    if (nonCoreSnap.exists()) {
      cache.nonCoreExists = true;
      const ncDoc = nonCoreSnap.data() as UserManpowerNonCoreDoc;
      nonCoreFields = {
        nonCore: Array.isArray(ncDoc.nonCore)
          ? cleanStringArray(ncDoc.nonCore, 60, 100)
          : nonCoreFields.nonCore,
        qcPassed: Array.isArray(ncDoc.qcPassed)
          ? cleanStringArray(ncDoc.qcPassed, 60, 100)
          : nonCoreFields.qcPassed,
        nclsCount:
          ncDoc.nclsCount !== undefined
            ? Math.min(50, Math.max(0, Number(ncDoc.nclsCount)))
            : nonCoreFields.nclsCount,
        milStd: ncDoc.milStd !== undefined ? clampStr(ncDoc.milStd, 100) : nonCoreFields.milStd,
        supportFg:
          ncDoc.supportFg !== undefined ? clampStr(ncDoc.supportFg, 100) : nonCoreFields.supportFg,
      };
    } else {
      batch.set(nonCoreRef, {
        userId: uid,
        category: 'non_core' as const,
        nonCore: nonCoreFields.nonCore,
        qcPassed: nonCoreFields.qcPassed,
        nclsCount: nonCoreFields.nclsCount,
        milStd: nonCoreFields.milStd,
        supportFg: nonCoreFields.supportFg,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.nonCoreExists = true;
      hasInitialBatchWrites = true;
    }

    let customRoster: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] } = {
      core: [],
      nonCore: [],
    };
    if (rosterSnap.exists()) {
      cache.rosterExists = true;
      const rDoc = rosterSnap.data() as UserManpowerRosterDoc;
      customRoster = {
        core: Array.isArray(rDoc.core)
          ? rDoc.core.map(sanitizePersonForMaster).filter((p) => Boolean(p.name))
          : [],
        nonCore: Array.isArray(rDoc.nonCore)
          ? rDoc.nonCore.map(sanitizePersonForMaster).filter((p) => Boolean(p.name))
          : [],
      };
    } else {
      batch.set(rosterRef, {
        userId: uid,
        category: 'roster' as const,
        core: [],
        nonCore: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.rosterExists = true;
      hasInitialBatchWrites = true;
    }

    if (hasInitialBatchWrites) {
      await batch.commit();
    }

    const hydratedWs: WorkspaceState = {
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

    cache.lastMapJson = JSON.stringify({
      machinesStatus: hydratedWs.machinesStatus || {},
      cqisStatus: hydratedWs.cqisStatus || {},
      customMapNodes: hydratedWs.customMapNodes || {},
    });
    cache.lastManpowerJson = JSON.stringify({
      manpower: hydratedWs.manpower,
      nclsCount: hydratedWs.nclsCount,
      milStd: hydratedWs.milStd,
      supportFg: hydratedWs.supportFg,
      selectedDate: hydratedWs.selectedDate,
      selectedShift: hydratedWs.selectedShift,
    });
    cache.lastPlanningJson = JSON.stringify({
      hasActivePlanning: Boolean(hydratedWs.hasActivePlanning),
      activePlanning: hydratedWs.activePlanning || {},
    });
    cache.lastCoreJson = JSON.stringify(coreFields);
    cache.lastNonCoreJson = JSON.stringify(nonCoreFields);
    cache.lastRosterJson = JSON.stringify(customRoster);

    return { workspace: hydratedWs, customRoster };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserWorkspace(
  uid: string,
  workspace: WorkspaceState
): Promise<void> {
  const path = `users/${uid}/workspace/main`;
  const wsRef = doc(db, 'users', uid, 'workspace', 'main');
  const coreRef = doc(db, 'users', uid, 'manpower', 'core');
  const nonCoreRef = doc(db, 'users', uid, 'manpower', 'non_core');
  const cache = getOrCreateSessionCache(uid);

  try {
    const cleanedCore = cleanStringArray(workspace.manpower?.core, 60, 100);
    const cleanedOt = cleanStringArray(workspace.manpower?.ot, 60, 100);
    const cleanedWw = cleanStringArray(workspace.manpower?.ww, 60, 100);
    const cleanedNonCore = cleanStringArray(workspace.manpower?.nonCore, 60, 100);
    const cleanedQcPassed = cleanStringArray(workspace.manpower?.qcPassed, 60, 100);
    const cleanedNcls = Math.min(50, Math.max(0, Number(workspace.nclsCount || 0)));
    const cleanedMilStd = clampStr(workspace.milStd ?? '', 100);
    const cleanedSupportFg = clampStr(workspace.supportFg ?? '', 100);
    const cleanedDate = clampStr(workspace.selectedDate || new Date().toISOString().slice(0, 10), 20);
    const cleanedShift = Math.min(3, Math.max(1, Number(workspace.selectedShift || 1)));
    const cleanedCustomNodes = sanitizeCustomMapNodes(workspace.customMapNodes);

    const mapSegment = {
      machinesStatus: workspace.machinesStatus || {},
      cqisStatus: workspace.cqisStatus || {},
      customMapNodes: cleanedCustomNodes,
    };
    const manpowerSegment = {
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
      selectedDate: cleanedDate,
      selectedShift: cleanedShift,
    };
    const planningSegment = {
      hasActivePlanning: Boolean(workspace.hasActivePlanning),
      activePlanning: workspace.activePlanning || {},
    };
    const coreSegment = {
      core: cleanedCore,
      ot: cleanedOt,
      ww: cleanedWw,
    };
    const nonCoreSegment = {
      nonCore: cleanedNonCore,
      qcPassed: cleanedQcPassed,
      nclsCount: cleanedNcls,
      milStd: cleanedMilStd,
      supportFg: cleanedSupportFg,
    };

    const nextMapJson = JSON.stringify(mapSegment);
    const nextManpowerJson = JSON.stringify(manpowerSegment);
    const nextPlanningJson = JSON.stringify(planningSegment);
    const nextCoreJson = JSON.stringify(coreSegment);
    const nextNonCoreJson = JSON.stringify(nonCoreSegment);

    const mapChanged = !cache.workspaceExists || cache.lastMapJson !== nextMapJson;
    const manpowerChanged = !cache.workspaceExists || cache.lastManpowerJson !== nextManpowerJson;
    const planningChanged = !cache.workspaceExists || cache.lastPlanningJson !== nextPlanningJson;
    const coreChanged = !cache.coreExists || cache.lastCoreJson !== nextCoreJson;
    const nonCoreChanged = !cache.nonCoreExists || cache.lastNonCoreJson !== nextNonCoreJson;

    if (!mapChanged && !manpowerChanged && !planningChanged && !coreChanged && !nonCoreChanged) {
      return;
    }

    const batch = writeBatch(db);
    let ops = 0;

    if (!cache.workspaceExists) {
      batch.set(wsRef, {
        userId: uid,
        ...mapSegment,
        ...manpowerSegment,
        ...planningSegment,
        masterSpreadsheetId: clampStr(workspace.masterSpreadsheetId || '', 200),
        masterSpreadsheetUrl: clampStr(workspace.masterSpreadsheetUrl || '', 500),
        masterSpreadsheetTitle: clampStr(workspace.masterSpreadsheetTitle || '', 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.workspaceExists = true;
      ops++;
    } else if (mapChanged || manpowerChanged || planningChanged) {
      // Action-scoped partial update matching firestore.rules affectedKeys() allowlists
      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (mapChanged && !manpowerChanged && !planningChanged) {
        Object.assign(patch, mapSegment);
      } else if (mapChanged && !manpowerChanged && planningChanged) {
        Object.assign(patch, mapSegment, planningSegment);
      } else if (manpowerChanged && !mapChanged && !planningChanged) {
        Object.assign(patch, manpowerSegment);
      } else if (planningChanged && !mapChanged && !manpowerChanged) {
        Object.assign(patch, planningSegment, {
          selectedDate: cleanedDate,
          selectedShift: cleanedShift,
        });
      } else {
        Object.assign(patch, mapSegment, manpowerSegment, planningSegment);
      }
      batch.update(wsRef, patch);
      ops++;
    }

    if (coreChanged) {
      if (!cache.coreExists) {
        batch.set(coreRef, {
          userId: uid,
          category: 'core' as const,
          ...coreSegment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        cache.coreExists = true;
      } else {
        batch.update(coreRef, {
          ...coreSegment,
          updatedAt: serverTimestamp(),
        });
      }
      ops++;
    }

    if (nonCoreChanged) {
      if (!cache.nonCoreExists) {
        batch.set(nonCoreRef, {
          userId: uid,
          category: 'non_core' as const,
          ...nonCoreSegment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        cache.nonCoreExists = true;
      } else {
        batch.update(nonCoreRef, {
          ...nonCoreSegment,
          updatedAt: serverTimestamp(),
        });
      }
      ops++;
    }

    if (ops > 0) {
      await batch.commit();
      cache.lastMapJson = nextMapJson;
      cache.lastManpowerJson = nextManpowerJson;
      cache.lastPlanningJson = nextPlanningJson;
      cache.lastCoreJson = nextCoreJson;
      cache.lastNonCoreJson = nextNonCoreJson;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// Paginated Planning History (Cursor-Based Pagination + Composite Index Support)
// ============================================================================
export interface PaginatedResult<T> {
  items: T[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function listUserPlanningsPage(
  uid: string,
  options: {
    pageSize?: number;
    shift?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  } = {}
): Promise<PaginatedResult<PlanningRecord>> {
  const path = `users/${uid}/plannings`;
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 15));
  try {
    const constraints: QueryConstraint[] = [where('userId', '==', uid)];
    if (options.shift && options.shift >= 1 && options.shift <= 3) {
      constraints.push(where('shift', '==', options.shift));
    }
    constraints.push(orderBy('date', 'desc'));
    constraints.push(orderBy(documentId(), 'desc'));
    if (options.cursor) {
      constraints.push(startAfter(options.cursor));
    }
    constraints.push(limit(pageSize + 1));

    const q = query(collection(db, 'users', uid, 'plannings'), ...constraints);
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;

    return {
      items: docs.map((d) => ({
        ...(d.data() as Omit<PlanningRecord, 'id'>),
        id: d.id,
      })),
      nextCursor: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    if (isMissingIndexError(error)) {
      console.warn('Composite index for plannings not yet deployed; falling back to simple query.', error);
      const fallbackQ = query(
        collection(db, 'users', uid, 'plannings'),
        where('userId', '==', uid),
        orderBy('date', 'desc'),
        limit(pageSize)
      );
      const snap = await getDocs(fallbackQ);
      return {
        items: snap.docs
          .map((d) => ({ ...(d.data() as Omit<PlanningRecord, 'id'>), id: d.id }))
          .filter((r) => !options.shift || Number(r.shift) === Number(options.shift)),
        nextCursor: null,
        hasMore: false,
      };
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function hasLegacySeedPlanningRecord(uid: string): Promise<boolean> {
  try {
    const legacyDates = Array.from(LEGACY_SEED_DATES).slice(0, 10);
    const q = query(
      collection(db, 'users', uid, 'plannings'),
      where('userId', '==', uid),
      where('date', 'in', legacyDates),
      limit(1)
    );
    const snap = await getDocs(q);
    return !snap.empty;
  } catch {
    return false;
  }
}

// ============================================================================
// Paginated AI Learning + Atomic Batched Incremental Update
// ============================================================================
export async function loadAiLearningPage(
  uid: string,
  options: {
    pageSize?: number;
    shift?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  } = {}
): Promise<PaginatedResult<AiLearningEntry>> {
  const path = `users/${uid}/ai_learning`;
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 100));
  try {
    const constraints: QueryConstraint[] = [where('userId', '==', uid)];
    if (options.shift && options.shift >= 1 && options.shift <= 3) {
      constraints.push(where('shift', '==', options.shift));
    }
    constraints.push(orderBy('weight', 'desc'));
    constraints.push(orderBy(documentId(), 'asc'));
    if (options.cursor) {
      constraints.push(startAfter(options.cursor));
    }
    constraints.push(limit(pageSize + 1));

    const q = query(collection(db, 'users', uid, 'ai_learning'), ...constraints);
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;

    return {
      items: docs.map((d) => {
        const raw = d.data() as Omit<AiLearningEntry, 'id'>;
        return {
          ...raw,
          shift: raw.shift !== undefined ? Number(raw.shift) : 0,
          lastDate: raw.lastDate ? String(raw.lastDate) : '',
          id: d.id,
        };
      }),
      nextCursor: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    if (isMissingIndexError(error)) {
      console.warn('Composite index for ai_learning not yet deployed; falling back to bounded query.', error);
      const fallbackQ = query(
        collection(db, 'users', uid, 'ai_learning'),
        where('userId', '==', uid),
        limit(pageSize)
      );
      const snap = await getDocs(fallbackQ);
      return {
        items: snap.docs
          .map((d) => {
            const raw = d.data() as Omit<AiLearningEntry, 'id'>;
            return {
              ...raw,
              shift: raw.shift !== undefined ? Number(raw.shift) : 0,
              lastDate: raw.lastDate ? String(raw.lastDate) : '',
              id: d.id,
            };
          })
          .sort((a, b) => Number(b.weight || 0) - Number(a.weight || 0)),
        nextCursor: null,
        hasMore: false,
      };
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadTopUserAiLearning(
  uid: string,
  maxEntries = 200
): Promise<AiLearningEntry[]> {
  const collected: AiLearningEntry[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  while (collected.length < maxEntries) {
    const remaining = maxEntries - collected.length;
    const page = await loadAiLearningPage(uid, {
      pageSize: Math.min(100, remaining),
      cursor,
    });
    collected.push(...page.items);
    if (!page.hasMore || !page.nextCursor) {
      break;
    }
    cursor = page.nextCursor;
  }

  const hasLegacyDatedEntries = collected.some((e) =>
    LEGACY_SEED_DATES.has(String(e.lastDate || '').trim())
  );
  if (!hasLegacyDatedEntries) {
    return collected;
  }

  const hasLegacyPlan = await hasLegacySeedPlanningRecord(uid);
  if (hasLegacyPlan) {
    return collected;
  }

  return collected.filter((e) => !LEGACY_SEED_DATES.has(String(e.lastDate || '').trim()));
}

/**
 * Atomically saves the validated planning record AND updates only the affected
 * machine-CQI affinity entries in users/{uid}/ai_learning in one writeBatch,
 * eliminating full-collection reads of 60 plannings + 300 ai_learning docs.
 */
export async function savePlanningAndLearnBatch(
  uid: string,
  plan: ActivePlanning,
  runningMachines: MachineNode[],
  textOutput: string,
  currentUserAiEntries: AiLearningEntry[],
  masterMachines: MachineNode[] = []
): Promise<{ savedRecord: PlanningRecord; nextUserAiEntries: AiLearningEntry[] }> {
  const docId = buildPlanningDocId(plan.date, plan.shift);
  const path = `users/${uid}/plannings/${docId}`;
  const planRef = doc(db, 'users', uid, 'plannings', docId);
  const body = serializeActivePlanningToRecord(uid, plan, runningMachines, textOutput, '');
  const cache = getOrCreateSessionCache(uid);

  const machineLookup = new Map<string, MachineNode>();
  masterMachines.forEach((m) => {
    if (m.id) machineLookup.set(String(m.id).toUpperCase(), m);
    if (m.name) machineLookup.set(String(m.name).toUpperCase(), m);
  });

  try {
    let planExists = cache.savedPlanningIds.has(docId);
    if (!planExists) {
      const snap = await getDoc(planRef);
      planExists = snap.exists();
      if (planExists) cache.savedPlanningIds.add(docId);
    }

    const batch = writeBatch(db);
    if (!planExists) {
      batch.set(planRef, {
        ...body,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.savedPlanningIds.add(docId);
    } else {
      batch.update(planRef, {
        ...body,
        updatedAt: serverTimestamp(),
      });
    }

    const existingMap = new Map<string, AiLearningEntry>(
      (currentUserAiEntries || []).map((e) => [e.id, { ...e }])
    );
    const shift = Math.min(3, Math.max(1, Number(plan.shift || 1)));
    const date = clampStr(plan.date || '', 20);
    const touchedIds = new Set<string>();

    (body.slots || []).forEach((s) => {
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
        const learningId = sanitizeId(`s${shift}_${machineId}__cqi${cqiNum}`);
        if (touchedIds.has(learningId)) continue;
        touchedIds.add(learningId);

        const prev = existingMap.get(learningId);
        const aiRef = doc(db, 'users', uid, 'ai_learning', learningId);
        const bumpWeight = 4;

        if (prev) {
          const nextWeight = Math.min(100000, Number(prev.weight || 0) + bumpWeight);
          const nextLastDate = date > (prev.lastDate || '') ? date : prev.lastDate || date;
          existingMap.set(learningId, {
            ...prev,
            shift,
            lastDate: nextLastDate,
            machineName,
            cqiName,
            weight: nextWeight,
          });
          batch.update(aiRef, {
            shift,
            lastDate: nextLastDate,
            machineName,
            cqiName,
            weight: nextWeight,
            updatedAt: serverTimestamp(),
          });
        } else {
          const nextEntry: AiLearningEntry = {
            id: learningId,
            userId: uid,
            shift,
            lastDate: date,
            machineId,
            machineName,
            cqiNum,
            cqiName,
            weight: bumpWeight,
          };
          existingMap.set(learningId, nextEntry);
          batch.set(aiRef, {
            userId: uid,
            shift,
            lastDate: date,
            machineId,
            machineName,
            cqiNum,
            cqiName,
            weight: bumpWeight,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    });

    // Keep user ai_learning collection bounded at <= 220 entries cleanly inside the same batch
    const sortedEntries = Array.from(existingMap.values()).sort(
      (a, b) => Number(b.weight || 0) - Number(a.weight || 0)
    );
    const keptEntries = sortedEntries.slice(0, 220);
    const overflowEntries = sortedEntries.slice(220);
    overflowEntries.forEach((extra) => {
      batch.delete(doc(db, 'users', uid, 'ai_learning', extra.id));
    });

    await batch.commit();

    return {
      savedRecord: { ...body, id: docId },
      nextUserAiEntries: keptEntries,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// Admin Access Requests (Status-Filtered Paginated Queries + Count Aggregations)
// ============================================================================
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

      if (needsNamePatch) {
        await updateDoc(ref, {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
        return {
          ...existing,
          displayName: cleanName,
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

export async function ensureGoogleAccessRecord(
  user: User
): Promise<AccessRequestRecord> {
  const uid = user.uid;
  const path = `access_requests/${uid}`;
  const ref = doc(db, 'access_requests', uid);
  const cleanEmail = clampStr((user.email || '').trim().toLowerCase(), 320);
  const emailPrefix = cleanEmail.split('@')[0] || 'Operator';
  const cleanName = clampStr(
    (user.displayName || emailPrefix).trim() || 'Operator',
    160
  );

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as AccessRequestRecord;
      if (existing.provider === 'google.com' && cleanName !== existing.displayName) {
        await updateDoc(ref, {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
        return {
          ...existing,
          displayName: cleanName,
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
      provider: 'google.com',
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
      provider: 'google.com',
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

export async function getAccessRequestStatusCounts(): Promise<
  Record<AccessRequestStatus, number>
> {
  const path = 'access_requests';
  try {
    const col = collection(db, 'access_requests');
    const [pendingSnap, approvedSnap, rejectedSnap] = await Promise.all([
      getCountFromServer(query(col, where('status', '==', 'pending'))),
      getCountFromServer(query(col, where('status', '==', 'approved'))),
      getCountFromServer(query(col, where('status', '==', 'rejected'))),
    ]);
    return {
      pending: pendingSnap.data().count,
      approved: approvedSnap.data().count,
      rejected: rejectedSnap.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAccessRequestsPage(
  status: AccessRequestStatus,
  options: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  } = {}
): Promise<PaginatedResult<AccessRequestRecord>> {
  const path = 'access_requests';
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 15));
  try {
    const constraints: QueryConstraint[] = [
      where('status', '==', status),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId(), 'desc'),
    ];
    if (options.cursor) {
      constraints.push(startAfter(options.cursor));
    }
    constraints.push(limit(pageSize + 1));

    const q = query(collection(db, 'access_requests'), ...constraints);
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;

    return {
      items: docs.map((d) => {
        const data = d.data() as AccessRequestRecord;
        return { ...data, role: data.role || 'Pengawas' };
      }),
      nextCursor: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    if (isMissingIndexError(error)) {
      console.warn('Composite index for access_requests not yet deployed; falling back to single-field orderBy.', error);
      const fallbackQ = query(
        collection(db, 'access_requests'),
        orderBy('updatedAt', 'desc'),
        limit(100)
      );
      const snap = await getDocs(fallbackQ);
      const filtered = snap.docs
        .map((d) => {
          const data = d.data() as AccessRequestRecord;
          return { ...data, role: data.role || 'Pengawas' };
        })
        .filter((r) => r.status === status)
        .slice(0, pageSize);
      return {
        items: filtered,
        nextCursor: null,
        hasMore: false,
      };
    }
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
      reviewedBy: clampStr(reviewerEmail.trim().toLowerCase(), 320),
      note: clampStr(note.trim(), 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
