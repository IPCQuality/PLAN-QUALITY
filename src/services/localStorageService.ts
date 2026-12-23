import { buildCanonicalMasterAiLearning, rule } from '../engine/brain';
import {
  ActivePlanning,
  AiLearningEntry,
  CqiNode,
  LabelNode,
  MachineNode,
  ManpowerPerson,
  ManpowerRosterStrings,
  MasterAiLearningEntry,
  MasterMapLineBox,
  PlanningRecord,
  WorkspaceState,
} from '../types/planning';

// ============================================================================
// LocalStorage Keys (100% browser-local persistence, zero Firebase dependency)
// ============================================================================
const STORAGE_KEYS = {
  map: 'planliquid_map_v1',
  manpower: 'planliquid_manpower_v1',
  customManpower: 'planliquid_custom_manpower_v1',
  workspace: 'planliquid_workspace_v1',
  plans: 'planliquid_plans_v1',
  aiWeights: 'planliquid_ai_weights_v1',
} as const;

const MAX_SAVED_PLANS = 60;
const MAX_AI_WEIGHTS = 500;
const LOCAL_USER_ID = 'local-user';

export interface LocalMapData {
  machines: (MachineNode & { qtytimbang?: number })[];
  cqis: (CqiNode & { priority?: string[] })[];
  labels: LabelNode[];
  lines: MasterMapLineBox[];
}

export interface LocalMasterManpower {
  core: ManpowerPerson[];
  nonCore: ManpowerPerson[];
  longShift: ManpowerPerson[];
}

export interface LocalCustomManpower {
  core: ManpowerPerson[];
  nonCore: ManpowerPerson[];
}

// ============================================================================
// Safe JSON Read / Write Helpers
// ============================================================================
function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error(`[LocalStorage] Gagal menyimpan ${key}:`, err);
    return false;
  }
}

export function clearAllLocalAppData(): void {
  try {
    Object.values(STORAGE_KEYS).forEach((key) => {
      localStorage.removeItem(key);
    });
  } catch {
    // Ignore storage errors
  }
}

// ============================================================================
// Normalization & Merging Helpers
// ============================================================================
export function mergeManpowerRosterLists(
  baseList: ManpowerPerson[],
  customList: ManpowerPerson[]
): ManpowerPerson[] {
  const map = new Map<string, ManpowerPerson>();
  (baseList || []).forEach((person) => {
    const name = String(person?.name || '').trim();
    if (!name) return;
    map.set(name.toLowerCase(), { ...person, name });
  });
  (customList || []).forEach((person) => {
    const name = String(person?.name || '').trim();
    if (!name) return;
    map.set(name.toLowerCase(), { ...person, name });
  });
  return Array.from(map.values());
}

export function sanitizeMachineForLocal(
  m: MachineNode & { qtytimbang?: number }
): MachineNode & { qtytimbang?: number } {
  const row = Number(m.row ?? m.position?.row ?? 0);
  const col = Number(m.col ?? m.position?.col ?? 0);
  return {
    id: String(m.id || '').trim(),
    name: String(m.name || '').trim(),
    line: String(m.line || '').trim(),
    cluster: String(m.cluster || '').trim(),
    ws: String(m.ws || m.workstation || '').trim(),
    status: m.status === 'RUNNING' || m.status === 'ON' ? 'RUNNING' : 'OFF',
    row,
    col,
    ...(m.qtytimbang !== undefined ? { qtytimbang: Number(m.qtytimbang) } : {}),
  };
}

export function sanitizeCqiForLocal(
  c: CqiNode & { priority?: string[] }
): CqiNode & { priority?: string[] } {
  const row = Number(c.row ?? c.position?.row ?? 0);
  const col = Number(c.col ?? c.position?.col ?? 0);
  return {
    id: String(c.id || '').trim(),
    name: String(c.name || '').trim(),
    line: String(c.line || '').trim(),
    status: c.status === 'READY' || c.status === 'ON' ? 'READY' : 'OFF',
    row,
    col,
    ...(Array.isArray(c.priority) ? { priority: c.priority.map(String) } : {}),
  };
}

export function sanitizeLabelForLocal(l: LabelNode): LabelNode {
  return {
    id: String(l.id || '').trim(),
    name: String(l.name || '').trim(),
    row: Number(l.row ?? 0),
    col: Number(l.col ?? 0),
    ...(l.colSpan !== undefined ? { colSpan: Number(l.colSpan) } : {}),
    ...(l.rowSpan !== undefined ? { rowSpan: Number(l.rowSpan) } : {}),
    ...(l.type ? { type: String(l.type) } : {}),
  };
}

export function sanitizeLineBoxForLocal(ln: MasterMapLineBox): MasterMapLineBox {
  return {
    id: String(ln.id || '').trim(),
    name: String(ln.name || '').trim(),
    row: Number(ln.row ?? 0),
    col: Number(ln.col ?? 0),
    width: Number(ln.width ?? 1),
    height: Number(ln.height ?? 1),
    ...(ln.borderColor ? { borderColor: String(ln.borderColor) } : {}),
    ...(ln.textColor ? { textColor: String(ln.textColor) } : {}),
  };
}

export function sanitizeCleanLayout(layout: LocalMapData): LocalMapData {
  return {
    machines: (layout.machines || [])
      .filter((m) => m && m.id)
      .map((m) => ({ ...sanitizeMachineForLocal(m), status: 'OFF' })),
    cqis: (layout.cqis || [])
      .filter((c) => c && c.id)
      .map((c) => ({ ...sanitizeCqiForLocal(c), status: 'OFF' })),
    labels: (layout.labels || []).filter((l) => l && l.id).map(sanitizeLabelForLocal),
    lines: (layout.lines || []).filter((ln) => ln && ln.id).map(sanitizeLineBoxForLocal),
  };
}

// ============================================================================
// Map Storage
// ============================================================================
export function loadOrSeedLocalMap(seedMap: LocalMapData): LocalMapData {
  const saved = readJson<LocalMapData>(STORAGE_KEYS.map);
  if (
    saved &&
    Array.isArray(saved.machines) &&
    saved.machines.length > 0 &&
    Array.isArray(saved.cqis) &&
    saved.cqis.length > 0
  ) {
    return {
      machines: saved.machines.map(sanitizeMachineForLocal),
      cqis: saved.cqis.map(sanitizeCqiForLocal),
      labels: Array.isArray(saved.labels) ? saved.labels.map(sanitizeLabelForLocal) : [],
      lines: Array.isArray(saved.lines) ? saved.lines.map(sanitizeLineBoxForLocal) : [],
    };
  }
  const cleanSeed = sanitizeCleanLayout(seedMap);
  writeJson(STORAGE_KEYS.map, cleanSeed);
  return cleanSeed;
}

export function saveLocalMap(layout: LocalMapData): boolean {
  return writeJson(STORAGE_KEYS.map, sanitizeCleanLayout(layout));
}

// ============================================================================
// Master & Custom Manpower Storage
// ============================================================================
export function loadOrSeedLocalManpower(seed: LocalMasterManpower): LocalMasterManpower {
  const saved = readJson<LocalMasterManpower>(STORAGE_KEYS.manpower);
  if (
    saved &&
    Array.isArray(saved.core) &&
    Array.isArray(saved.nonCore) &&
    Array.isArray(saved.longShift) &&
    (saved.core.length > 0 || saved.nonCore.length > 0)
  ) {
    return {
      core: saved.core,
      nonCore: saved.nonCore,
      longShift: saved.longShift,
    };
  }
  const cleanSeed: LocalMasterManpower = {
    core: Array.isArray(seed.core) ? seed.core : [],
    nonCore: Array.isArray(seed.nonCore) ? seed.nonCore : [],
    longShift: Array.isArray(seed.longShift) ? seed.longShift : [],
  };
  writeJson(STORAGE_KEYS.manpower, cleanSeed);
  return cleanSeed;
}

export function saveLocalManpower(next: LocalMasterManpower): boolean {
  return writeJson(STORAGE_KEYS.manpower, next);
}

export function loadLocalCustomManpower(): LocalCustomManpower {
  const saved = readJson<LocalCustomManpower>(STORAGE_KEYS.customManpower);
  return {
    core: Array.isArray(saved?.core) ? saved.core : [],
    nonCore: Array.isArray(saved?.nonCore) ? saved.nonCore : [],
  };
}

export function saveLocalCustomManpower(next: LocalCustomManpower): boolean {
  return writeJson(STORAGE_KEYS.customManpower, {
    core: Array.isArray(next.core) ? next.core : [],
    nonCore: Array.isArray(next.nonCore) ? next.nonCore : [],
  });
}

// ============================================================================
// Active Workspace State Storage
// ============================================================================
export function buildDefaultLocalWorkspace(
  defaultRoster: ManpowerRosterStrings,
  defaultMilStd: string,
  defaultSupportFg: string,
  defaultNclsCount = 6
): WorkspaceState {
  return {
    userId: LOCAL_USER_ID,
    machinesStatus: {},
    cqisStatus: {},
    customMapNodes: {},
    manpower: {
      core: [...defaultRoster.core],
      ot: [...defaultRoster.ot],
      ww: [...defaultRoster.ww],
      nonCore: [...defaultRoster.nonCore],
      qcPassed: [...defaultRoster.qcPassed],
    },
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

export function loadOrSeedLocalWorkspace(
  defaultRoster: ManpowerRosterStrings,
  defaultMilStd: string,
  defaultSupportFg: string,
  defaultNclsCount = 6
): WorkspaceState {
  const fallback = buildDefaultLocalWorkspace(
    defaultRoster,
    defaultMilStd,
    defaultSupportFg,
    defaultNclsCount
  );
  const saved = readJson<Partial<WorkspaceState>>(STORAGE_KEYS.workspace);
  if (!saved || typeof saved !== 'object') {
    writeJson(STORAGE_KEYS.workspace, fallback);
    return fallback;
  }

  return {
    ...fallback,
    ...saved,
    userId: LOCAL_USER_ID,
    machinesStatus:
      saved.machinesStatus && typeof saved.machinesStatus === 'object'
        ? (saved.machinesStatus as Record<string, 'ON' | 'OFF'>)
        : {},
    cqisStatus:
      saved.cqisStatus && typeof saved.cqisStatus === 'object'
        ? (saved.cqisStatus as Record<string, 'ON' | 'OFF'>)
        : {},
    customMapNodes:
      saved.customMapNodes && typeof saved.customMapNodes === 'object'
        ? (saved.customMapNodes as Record<string, unknown>)
        : {},
    manpower: {
      core: Array.isArray(saved.manpower?.core) ? saved.manpower.core : fallback.manpower.core,
      ot: Array.isArray(saved.manpower?.ot) ? saved.manpower.ot : fallback.manpower.ot,
      ww: Array.isArray(saved.manpower?.ww) ? saved.manpower.ww : fallback.manpower.ww,
      nonCore: Array.isArray(saved.manpower?.nonCore)
        ? saved.manpower.nonCore
        : fallback.manpower.nonCore,
      qcPassed: Array.isArray(saved.manpower?.qcPassed)
        ? saved.manpower.qcPassed
        : fallback.manpower.qcPassed,
    },
    nclsCount:
      typeof saved.nclsCount === 'number' && Number.isFinite(saved.nclsCount)
        ? saved.nclsCount
        : defaultNclsCount,
    milStd: typeof saved.milStd === 'string' ? saved.milStd : defaultMilStd,
    supportFg: typeof saved.supportFg === 'string' ? saved.supportFg : defaultSupportFg,
    selectedDate:
      typeof saved.selectedDate === 'string' && saved.selectedDate
        ? saved.selectedDate
        : fallback.selectedDate,
    selectedShift:
      typeof saved.selectedShift === 'number' && [1, 2, 3].includes(saved.selectedShift)
        ? saved.selectedShift
        : 1,
    hasActivePlanning: Boolean(saved.hasActivePlanning),
    activePlanning:
      saved.activePlanning && typeof saved.activePlanning === 'object'
        ? (saved.activePlanning as Record<string, unknown>)
        : {},
  };
}

export function saveLocalWorkspace(ws: WorkspaceState): boolean {
  return writeJson(STORAGE_KEYS.workspace, {
    ...ws,
    userId: LOCAL_USER_ID,
    updatedAt: new Date().toISOString(),
  });
}

// ============================================================================
// Planning History & AI Learning Weights Storage
// ============================================================================
export function loadLocalMasterAiRules(
  machines: MachineNode[],
  cqis: CqiNode[]
): MasterAiLearningEntry[] {
  return buildCanonicalMasterAiLearning(machines, cqis);
}

export function loadLocalAiWeights(): AiLearningEntry[] {
  const saved = readJson<AiLearningEntry[]>(STORAGE_KEYS.aiWeights);
  return Array.isArray(saved) ? saved : [];
}

export function loadLocalPlans(): PlanningRecord[] {
  const saved = readJson<PlanningRecord[]>(STORAGE_KEYS.plans);
  return Array.isArray(saved) ? saved : [];
}

function buildPlanId(date: string, shift: number): string {
  const cleanDate = String(date || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  const cleanShift = [1, 2, 3].includes(Number(shift)) ? Number(shift) : 1;
  return `${cleanDate}_s${cleanShift}`;
}

export function saveLocalPlanAndLearn(
  plan: ActivePlanning,
  runningMachines: MachineNode[],
  textOutput: string,
  prevWeights: AiLearningEntry[]
): { nextWeights: AiLearningEntry[]; savedOk: boolean } {
  const planId = buildPlanId(plan.date, plan.shift);
  const nowIso = new Date().toISOString();

  // Save compact planning snapshot (capped to last MAX_SAVED_PLANS)
  const totalCore = plan.slots.reduce((sum, s) => sum + (s.coreNames?.length || s.core || 0), 0);
  const totalNonCore = plan.slots.reduce((sum, s) => sum + (s.nonCore?.length || 0), 0);
  const totalLongshift = plan.slots.reduce((sum, s) => sum + (s.longshift?.length || 0), 0);

  const record: PlanningRecord = {
    id: planId,
    userId: LOCAL_USER_ID,
    fileName: `plan_${planId}.json`,
    date: plan.date,
    shift: plan.shift,
    mode: plan.mode || 'auto',
    totalCqi: plan.slots.length,
    totalMachinesRunning: runningMachines.length,
    totalCore,
    totalNonCore,
    totalLongshift,
    specialAssignments: {
      qcPassed: (plan.qcPassed || []).join(', '),
      milStd: plan.milStd || '',
      supportFg: plan.supportFg || '',
    },
    slots: plan.slots.map((slot, idx) => ({
      no: idx + 1,
      cqi: slot.name,
      cqiNum: slot.cqiNum,
      cqi_line: slot.line || '',
      core: [...(slot.coreNames || [])],
      non_core: [...(slot.nonCore || [])],
      longshift: [...(slot.longshift || [])],
      total_manpower:
        (slot.coreNames?.length || 0) +
        (slot.nonCore?.length || 0) +
        (slot.longshift?.length || 0),
      total_machines: slot.machines?.length || 0,
      machines: (slot.machines || []).map((m) => m.name),
      machineIds: (slot.machines || []).map((m) => m.id),
      machines_formatted: (slot.machines || []).map((m) => m.name).join(', '),
      machineColAssignments: slot.machineColAssignments || {},
    })),
    unassignedMachines: (plan.unassignedMachines || []).map((m) => ({
      id: m.id,
      name: m.name,
      line: m.line || '',
      cluster: m.cluster || '',
      ws: m.ws || m.workstation || '',
    })),
    textOutput: String(textOutput || '').slice(0, 20000),
    syncedToSheetAt: nowIso,
    updatedAt: nowIso,
  };

  const prevPlans = loadLocalPlans().filter((p) => p.id !== planId);
  const nextPlans = [record, ...prevPlans].slice(0, MAX_SAVED_PLANS);
  const plansSaved = writeJson(STORAGE_KEYS.plans, nextPlans);

  // Update learned machine-CQI weights per shift
  const weightMap = new Map<string, AiLearningEntry>();
  (prevWeights || []).forEach((w) => {
    if (w && w.id) weightMap.set(w.id, { ...w });
  });

  const shift = [1, 2, 3].includes(Number(plan.shift)) ? Number(plan.shift) : 1;
  plan.slots.forEach((slot) => {
    const cqiNum = Number(slot.cqiNum || rule.getCqiNumber(slot.name) || 0);
    if (!cqiNum) return;
    (slot.machines || []).forEach((mac) => {
      const macId = String(mac.id || '').trim();
      if (!macId) return;
      const weightId = `s${shift}_${macId}_cqi${cqiNum}`;
      const existing = weightMap.get(weightId);
      weightMap.set(weightId, {
        id: weightId,
        userId: LOCAL_USER_ID,
        shift,
        lastDate: plan.date,
        machineId: macId,
        machineName: String(mac.name || macId),
        cqiNum,
        cqiName: String(slot.name || `CQI ${cqiNum}`),
        weight: Math.min(50, (existing?.weight || 0) + 1),
        updatedAt: nowIso,
      });
    });
  });

  const nextWeights = Array.from(weightMap.values())
    .sort((a, b) => (b.weight || 0) - (a.weight || 0))
    .slice(0, MAX_AI_WEIGHTS);
  const weightsSaved = writeJson(STORAGE_KEYS.aiWeights, nextWeights);

  return {
    nextWeights,
    savedOk: plansSaved && weightsSaved,
  };
}
