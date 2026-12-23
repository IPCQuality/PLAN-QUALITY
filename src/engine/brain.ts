import {
  AiLearningEntry,
  MachineNode,
  CqiNode,
  MasterAiLearningEntry,
  PlanSlot,
} from '../types/planning';

export interface CanonicalPerson {
  id: string;
  name: string;
  role: 'core' | 'nonCore';
  cqi_priority?: string;
  job_priority?: string;
}

export const CANONICAL_MANPOWER: Record<string, CanonicalPerson> = {
  angel: { id: 'C1', name: 'Angel', role: 'core' },
  allyssa: { id: 'C2', name: 'Allyssa', role: 'core' },
  amanda: { id: 'C3', name: 'Amanda', role: 'core' },
  fira: { id: 'C4', name: 'Fira', role: 'core' },
  chalista: { id: 'C5', name: 'Chalista', role: 'core' },
  dwi: { id: 'C6', name: 'Dwi', role: 'core' },
  dini: { id: 'C7', name: 'Dini', role: 'core', cqi_priority: 'ot' },
  mia: { id: 'C8', name: 'Mia', role: 'core', cqi_priority: 'ww' },
  jiddan: { id: 'C9', name: 'Jiddan', role: 'core', cqi_priority: 'ww' },
  ninda: { id: 'C10', name: 'Ninda', role: 'core' },
  nurul: { id: 'C11', name: 'Nurul', role: 'core' },
  thazkia: { id: 'C12', name: 'Thazkia', role: 'core' },
  riri: { id: 'C13', name: 'Riri', role: 'core' },
  farhan: { id: 'C14', name: 'Farhan', role: 'core', cqi_priority: 'ot' },
  gita: { id: 'C15', name: 'Gita', role: 'core' },
  dinda: { id: 'NC1', name: 'Dinda', role: 'nonCore' },
  litha: { id: 'NC2', name: 'Litha', role: 'nonCore' },
  siska: { id: 'NC3', name: 'Siska', role: 'nonCore' },
  wulan: { id: 'NC4', name: 'Wulan', role: 'nonCore' },
  allen: { id: 'NC5', name: 'Allen', role: 'nonCore' },
  syifa: { id: 'NC7', name: 'Syifa', role: 'nonCore' },
  'm. udin': { id: 'NC8', name: 'M. Udin', role: 'nonCore', job_priority: 'qc-passed' },
  alief: { id: 'NC9', name: 'Alief', role: 'nonCore', job_priority: 'qc-passed' },
  jalu: { id: 'NC10', name: 'Jalu', role: 'nonCore', job_priority: 'qc-passed' },
  andi: { id: 'NC11', name: 'Andi', role: 'nonCore', job_priority: 'qc-passed' },
  yaya: { id: 'NC12', name: 'Yaya', role: 'nonCore', job_priority: 'qc-passed' },
  yadi: { id: 'NC13', name: 'Yadi', role: 'nonCore', job_priority: 'milstd,qc-passed' },
  kirana: { id: 'NC14', name: 'Kirana', role: 'nonCore' },
  priyya: { id: 'NC15', name: 'Priyya', role: 'nonCore', job_priority: 'supportfg' },
};

export function resolveCanonicalPerson(name: string): CanonicalPerson | null {
  const clean = String(name || '').trim().toLowerCase();
  return CANONICAL_MANPOWER[clean] || null;
}

export function formatIndonesianDate(input?: string | Date): string {
  let dateObj = new Date();
  if (typeof input === 'string' && input.trim()) {
    const parts = input.trim().split(/[-/.]/);
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      } else if (parts[2].length === 4) {
        dateObj = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
      }
    } else {
      const parsed = new Date(input);
      if (!isNaN(parsed.getTime())) dateObj = parsed;
    }
  } else if (input instanceof Date && !isNaN(input.getTime())) {
    dateObj = input;
  }

  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];

  return `${days[dateObj.getDay()]}, ${dateObj.getDate()} ${months[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
}

export interface LearnedPair {
  machineId: string;
  machineName: string;
  cqiNum: number;
  cqiName: string;
  shift?: number;
  lastDate?: string;
  weight: number;
}

let learnedPairsCache: LearnedPair[] = [];

export function setLearnedPairs(entries: Array<AiLearningEntry | LearnedPair | MasterAiLearningEntry>): void {
  learnedPairsCache = (entries || []).map((e) => ({
    machineId: String(e.machineId || ''),
    machineName: String(e.machineName || ''),
    cqiNum: Number(e.cqiNum || 0),
    cqiName: String(e.cqiName || ''),
    shift: 'shift' in e && e.shift !== undefined ? Number(e.shift) : 0,
    lastDate: 'lastDate' in e && e.lastDate ? String(e.lastDate) : '',
    weight: Math.max(1, Number(e.weight || 1)),
  }));
}

const CANONICAL_WS_TO_CQI: Record<string, number> = {
  '0A': 1,
  '1A': 1,
  '2A': 2,
  '3A': 3,
  '4A': 4,
  '5A': 5,
  '6A': 6,
  '7A': 7,
  '8A': 8,
  '9A': 9,
  '10A': 10,
  OT: 19,
  '1B': 11,
  '2B': 13,
  '3B': 21,
  '5B': 14,
  '7B': 15,
  '9B': 16,
  '10B': 25,
  '4B': 22,
  '8B': 22,
  '0B': 23,
  '6B': 23,
  '11B': 17,
  '1C': 12,
  '3C': 18,
  '4C': 17,
  '5C': 20,
  '6C': 20,
  '7C': 20,
  WW: 24,
};

const CANONICAL_MACHINE_OVERRIDES: Record<string, number> = {
  'M-2C-1': 12,
  'APK 19': 12,
  'M-2C-2': 18,
  'APK 26': 18,
};

export function buildCanonicalMasterAiLearning(
  machines: MachineNode[],
  cqis: CqiNode[] = []
): MasterAiLearningEntry[] {
  const cqiNameByNum = new Map<number, string>();
  const cqiObjByNum = new Map<number, CqiNode>();
  (cqis || []).forEach((c) => {
    const num = rule.getCqiNumber(c);
    if (num > 0) {
      cqiNameByNum.set(num, c.name || `CQI ${num}`);
      cqiObjByNum.set(num, c);
    }
  });
  for (let i = 1; i <= 25; i++) {
    if (!cqiNameByNum.has(i)) cqiNameByNum.set(i, `CQI ${i}`);
  }

  const slotCounts = new Map<number, number>();
  const slotClusterRep = new Map<number, MachineNode[]>();
  const entries: MasterAiLearningEntry[] = [];
  const deferred: MachineNode[] = [];

  const getPrimaryMax = (cqiNum: number) => (cqiNum === 19 ? 2 : 4);

  const canFitCluster = (m: MachineNode, cqiNum: number): boolean => {
    const cObj = cqiObjByNum.get(cqiNum) || { id: `CQI-${cqiNum}`, name: `CQI ${cqiNum}`, status: 'ON' };
    const fakeSlot: PlanSlot = {
      id: cObj.id || `CQI-${cqiNum}`,
      name: cqiNameByNum.get(cqiNum) || `CQI ${cqiNum}`,
      cqiNum,
      cqi: cObj,
      row: geo.getCoords(cObj).row,
      col: geo.getCoords(cObj).col,
      line: rule.getCqiPrimaryLine(cObj),
      machines: slotClusterRep.get(cqiNum) || [],
      core: 1,
      coreNames: [],
      nonCore: [],
      longshift: [],
      workstations: [],
    };
    return rule.canAddMachineToSlotCluster(m, fakeSlot);
  };

  (machines || []).forEach((m) => {
    if (!m || (!m.id && !m.name)) return;
    const mId = String(m.id || m.name);
    const mName = String(m.name || m.id);
    const ws = rule.getWorkstationKey(m);

    const preferredCqi =
      CANONICAL_MACHINE_OVERRIDES[mId.toUpperCase()] ??
      CANONICAL_MACHINE_OVERRIDES[mName.toUpperCase()] ??
      CANONICAL_WS_TO_CQI[ws];

    if (
      preferredCqi &&
      (slotCounts.get(preferredCqi) || 0) < getPrimaryMax(preferredCqi) &&
      canFitCluster(m, preferredCqi)
    ) {
      slotCounts.set(preferredCqi, (slotCounts.get(preferredCqi) || 0) + 1);
      slotClusterRep.set(preferredCqi, [...(slotClusterRep.get(preferredCqi) || []), m]);
      entries.push({
        machineId: mId,
        machineName: mName,
        ws,
        cqiNum: preferredCqi,
        cqiName: cqiNameByNum.get(preferredCqi) || `CQI ${preferredCqi}`,
        shift: 0,
        weight: 5,
      });
    } else {
      deferred.push(m);
    }
  });

  // Deferred machines (overflow beyond 4-machine primary allocation, e.g. 8C/9C/10C)
  deferred.forEach((m) => {
    const mId = String(m.id || m.name);
    const mName = String(m.name || m.id);
    const ws = rule.getWorkstationKey(m);

    const mLine = rule.isOtMachine(m)
      ? 'LINE OT'
      : rule.isWwMachine(m)
      ? 'LINE WW'
      : rule.isMachineLineA(m)
      ? 'LINE A'
      : rule.isMachineLineB(m)
      ? 'LINE B'
      : 'LINE C';

    const candidateNums = Array.from(cqiNameByNum.keys()).filter((cNum) => canFitCluster(m, cNum));
    candidateNums.sort((a, b) => {
      const cntA = slotCounts.get(a) || 0;
      const cntB = slotCounts.get(b) || 0;
      const under6A = cntA < (a === 19 ? 2 : 6) ? 0 : 1;
      const under6B = cntB < (b === 19 ? 2 : 6) ? 0 : 1;
      if (under6A !== under6B) return under6A - under6B;

      const sameLineA = rule.getCqiPrimaryLine(cqiObjByNum.get(a) || a) === mLine ? 0 : 1;
      const sameLineB = rule.getCqiPrimaryLine(cqiObjByNum.get(b) || b) === mLine ? 0 : 1;
      if (sameLineA !== sameLineB) return sameLineA - sameLineB;

      const distA = geo.getDistance(m, cqiObjByNum.get(a) || a);
      const distB = geo.getDistance(m, cqiObjByNum.get(b) || b);
      if (Math.abs(distA - distB) > 0.5) return distA - distB;

      return cntA - cntB;
    });

    const chosen = candidateNums[0];
    if (chosen) {
      const curCount = slotCounts.get(chosen) || 0;
      const weight = curCount < getPrimaryMax(chosen) ? 5 : 2;
      slotCounts.set(chosen, curCount + 1);
      slotClusterRep.set(chosen, [...(slotClusterRep.get(chosen) || []), m]);
      entries.push({
        machineId: mId,
        machineName: mName,
        ws,
        cqiNum: chosen,
        cqiName: cqiNameByNum.get(chosen) || `CQI ${chosen}`,
        shift: 0,
        weight,
      });
    }
  });

  return entries.slice(0, 240);
}

export function mergeAiLearningEntries(
  masterEntries: MasterAiLearningEntry[],
  userEntries: AiLearningEntry[]
): AiLearningEntry[] {
  const baseline: AiLearningEntry[] = (masterEntries || []).map((m) => ({
    id: `master_${m.machineId}__cqi${m.cqiNum}`,
    userId: 'master',
    shift: m.shift ?? 0,
    lastDate: '',
    machineId: m.machineId,
    machineName: m.machineName,
    cqiNum: m.cqiNum,
    cqiName: m.cqiName,
    weight: m.weight || 5,
  }));
  return [...baseline, ...(userEntries || [])];
}

export interface MachinePart {
  ws: string;
  count: number;
  text: string;
  machines: MachineNode[];
}

export interface CapacityRule {
  maxCoreOnly: number;
  max1Nc: number;
  max2Nc: number;
  absoluteMax: number;
  name: string;
}

export interface ShortageEntry {
  slotIndex: number;
  cqiNum: number;
  cqiName: string;
  cqiId: string;
  missingCore: boolean;
  missingSupport: number;
  reqSupport: number;
  currentSupport: number;
  machineCount: number;
  reasons: string[];
}

export const CQI_COLOR_PALETTE: Record<number, string> = {
  1: '#2563EB',
  2: '#059669',
  3: '#D97706',
  4: '#7C3AED',
  5: '#DC2626',
  6: '#0891B2',
  7: '#4F46E5',
  8: '#D946EF',
  9: '#65A30D',
  10: '#CA8A04',
  11: '#0D9488',
  12: '#9333EA',
  13: '#EA580C',
  14: '#16A34A',
  15: '#0284C7',
  16: '#C026D3',
  17: '#B45309',
  18: '#4338CA',
  19: '#059669',
  20: '#E11D48',
  21: '#2563EB',
  22: '#7E22CE',
  23: '#0F766E',
  24: '#C2410C',
  25: '#1D4ED8',
};

export interface ManpowerCapacityReport {
  totalCore: number;
  coreCount: number;
  otCount: number;
  wwCount: number;
  nonCoreCount: number;
  longshiftCount: number;
  totalSupport: number;
  openOtSlot: boolean;
  openWwSlot: boolean;
  targetCqiCount: number;
  numRegularSlots: number;
  slotsWith0Support: number;
  slotsWith1Support: number;
  slotsWith2Support: number;
  maxMachineCapacity: number;
  runningMachinesCount: number;
  capacityDeficit: number;
  recommendedAdditionalSupport: number;
  summaryText: string;
}

export const rule = {
  calculateManpowerCapacity(
    runningMachines: MachineNode[] = [],
    readyCqis: CqiNode[] = [],
    config: {
      coreNames?: string[];
      otNames?: string[];
      wwNames?: string[];
      nonCoreNames?: string[];
      longshift?: number;
    } = {}
  ): ManpowerCapacityReport {
    const runningMachinesList = (runningMachines || []).filter((m) => {
      const st = String(m.status || '').toUpperCase();
      return st !== 'OFF' && st !== 'INACTIVE' && st !== 'DOWN' && m.running !== false;
    });
    const runningMachinesCount = runningMachinesList.length;

    const readyCqisList = (readyCqis || []).filter((c) => {
      const st = String(c.status || '').toUpperCase();
      return st !== 'OFF' && st !== 'INACTIVE' && st !== 'DOWN';
    });
    const readyCqiNums = new Set(
      readyCqisList.map((c) => this.getCqiNumber(c)).filter((n) => n > 0)
    );

    const otNamesList = (config.otNames || []).map((n) => n.trim()).filter(Boolean);
    const wwNamesList = (config.wwNames || []).map((n) => n.trim()).filter(Boolean);
    const specialAssignedNames = new Set([
      ...otNamesList.map((n) => n.toLowerCase()),
      ...wwNamesList.map((n) => n.toLowerCase()),
    ]);
    const pureCoreList = (config.coreNames || [])
      .map((n) => n.trim())
      .filter((n) => n && !specialAssignedNames.has(n.toLowerCase()));

    const coreCount = pureCoreList.length;
    const otCount = otNamesList.length;
    const wwCount = wwNamesList.length;
    const totalCore = coreCount + otCount + wwCount;
    const nonCoreCount = (config.nonCoreNames || []).map((n) => n.trim()).filter(Boolean).length;
    const longshiftCount = Math.max(0, Number(config.longshift || 0));
    const totalSupport = nonCoreCount + longshiftCount;

    const hasOtMachine = runningMachinesList.some((m) => this.isOtMachine(m));
    const hasReadyOtCqi = readyCqiNums.has(19);
    const openOtSlot = otCount > 0 && hasOtMachine && hasReadyOtCqi;

    const hasWwMachine = runningMachinesList.some((m) => this.isWwMachine(m));
    const hasReadyWwCqi = readyCqiNums.has(24);
    const openWwSlot = wwCount > 0 && hasWwMachine && hasReadyWwCqi;

    if (totalCore === 0 || readyCqiNums.size === 0) {
      return {
        totalCore: 0,
        coreCount: 0,
        otCount,
        wwCount,
        nonCoreCount,
        longshiftCount,
        totalSupport,
        openOtSlot: false,
        openWwSlot: false,
        targetCqiCount: 0,
        numRegularSlots: 0,
        slotsWith0Support: 0,
        slotsWith1Support: 0,
        slotsWith2Support: 0,
        maxMachineCapacity: 0,
        runningMachinesCount,
        capacityDeficit: runningMachinesCount,
        recommendedAdditionalSupport: 0,
        summaryText: 'Belum ada personil Core yang terdaftar (Kapasitas riil: 0 mesin).',
      };
    }

    const targetCqiCount = Math.min(readyCqiNums.size, totalCore);
    const numRegularSlots = openOtSlot ? Math.max(0, targetCqiCount - 1) : targetCqiCount;

    // CQI 19 is capped at 2 machines and cannot take support
    const otCapacity = openOtSlot ? 2 : 0;

    // Base regular slot capacity: 4 machines per slot (1 Core only)
    // 1 support boosts a slot to 6 machines (+2)
    // 2 support boosts a slot to 8 machines (+4)
    // Max 2 support per slot (standard 8-machine ceiling)
    const slotsWith1Support = Math.min(numRegularSlots, totalSupport);
    const remSupport = Math.max(0, totalSupport - slotsWith1Support);
    const slotsWith2Support = Math.min(slotsWith1Support, remSupport);
    const slotsWith1Only = slotsWith1Support - slotsWith2Support;
    const slotsWith0Support = Math.max(0, numRegularSlots - slotsWith1Support);

    const regularCapacity = slotsWith0Support * 4 + slotsWith1Only * 6 + slotsWith2Support * 8;
    const maxMachineCapacity = otCapacity + regularCapacity;
    const capacityDeficit = Math.max(0, runningMachinesCount - maxMachineCapacity);

    // Additional support personnel (NC/LS) needed to cover deficit
    const absoluteMaxCapacity = otCapacity + numRegularSlots * 8;
    const recommendedAdditionalSupport =
      capacityDeficit > 0 && maxMachineCapacity < absoluteMaxCapacity
        ? Math.ceil(Math.min(capacityDeficit, absoluteMaxCapacity - maxMachineCapacity) / 2)
        : 0;

    const summaryText = `Kapasitas riil: ${maxMachineCapacity} mesin dari ${totalCore} Core (${
      openOtSlot ? '1 OT, ' : ''
    }${numRegularSlots} Reguler) & ${totalSupport} Support (${
      slotsWith2Support > 0 ? `${slotsWith2Support} slot @8 mac, ` : ''
    }${slotsWith1Only > 0 ? `${slotsWith1Only} slot @6 mac, ` : ''}${slotsWith0Support} slot @4 mac).`;

    return {
      totalCore,
      coreCount,
      otCount,
      wwCount,
      nonCoreCount,
      longshiftCount,
      totalSupport,
      openOtSlot,
      openWwSlot,
      targetCqiCount,
      numRegularSlots,
      slotsWith0Support,
      slotsWith1Support,
      slotsWith2Support,
      maxMachineCapacity,
      runningMachinesCount,
      capacityDeficit,
      recommendedAdditionalSupport,
      summaryText,
    };
  },

  getCqiNumber(node: unknown): number {
    if (!node) return 0;
    if (typeof node === 'number') return node;
    const obj = node as { cqiNum?: number; name?: string; id?: string; cqi?: string | { name?: string; id?: string } };
    if (typeof obj.cqiNum === 'number' && obj.cqiNum > 0) return obj.cqiNum;
    const str =
      typeof node === 'string'
        ? node
        : obj.name ||
          obj.id ||
          (typeof obj.cqi === 'string' ? obj.cqi : obj.cqi?.name || obj.cqi?.id) ||
          '';
    const match = str.match(/\d+/);
    return match ? parseInt(match[0], 10) : 0;
  },

  getCqiPrimaryLine(cObj: unknown): string {
    if (cObj && typeof cObj === 'object' && 'line' in cObj) {
      const rawLine = String((cObj as { line?: string }).line || '').trim().toUpperCase();
      if (rawLine === 'LINE A' || rawLine === 'A') return 'LINE A';
      if (rawLine === 'LINE B' || rawLine === 'B') return 'LINE B';
      if (rawLine === 'LINE C' || rawLine === 'C') return 'LINE C';
      if (rawLine === 'LINE OT' || rawLine === 'OT') return 'LINE OT';
      if (rawLine === 'LINE WW' || rawLine === 'WW') return 'LINE WW';
    }
    const num = this.getCqiNumber(cObj);
    if (num >= 1 && num <= 10) return 'LINE A';
    if (num === 19) return 'LINE OT';
    if (num === 24) return 'LINE WW';
    if (num === 12 || num === 18 || num === 20) return 'LINE C';
    return 'LINE B';
  },

  isOtMachine(m: MachineNode | null | undefined): boolean {
    if (!m) return false;
    const line = String(m.line || '').toUpperCase();
    const name = String(m.name || m.id || '').toUpperCase();
    return line === 'OT' || name === 'M2' || name === 'M3';
  },

  isWwMachine(m: MachineNode | null | undefined): boolean {
    if (!m) return false;
    const line = String(m.line || '').toUpperCase();
    const cluster = String(m.cluster || '').toUpperCase();
    return line === 'WW' || cluster === 'WW';
  },

  isMachineLineA(m: MachineNode | null | undefined): boolean {
    if (!m) return false;
    const line = String(m.line || '').toUpperCase();
    return line === 'LINE A' || line === 'A';
  },

  isMachineLineB(m: MachineNode | null | undefined): boolean {
    if (!m) return false;
    const line = String(m.line || '').toUpperCase();
    return line === 'LINE B' || line === 'B';
  },

  isMachineLineC(m: MachineNode | null | undefined): boolean {
    if (!m) return false;
    const line = String(m.line || '').toUpperCase();
    return line === 'LINE C' || line === 'C';
  },

  getMachineClusterGroup(m: MachineNode | null | undefined): string {
    if (!m) return 'UNKNOWN';
    if (this.isOtMachine(m)) return 'OT';
    if (this.isWwMachine(m)) return 'WW';

    const c = String(m.cluster || '').toUpperCase();
    if (c.includes('SOSOFT') || c.includes('SO SOFT')) return 'SOSOFT';
    if (c.includes('SKL')) return 'SKLSCT';
    if (c.includes('12L') || c.includes('JUMBO')) return '12LJUMBO';
    if (c.includes('BOTOL') || c.includes('BTL') || c.includes('BOTTLE')) return 'BOTOL';
    if (c.includes('POUCH') || c.includes('APK') || c.includes('STAND') || c.includes('REF')) return 'POUCH';

    if (this.isMachineLineA(m)) return 'SOSOFT';
    if (this.isMachineLineB(m)) return '12LJUMBO';
    if (this.isMachineLineC(m)) return 'POUCH';
    return 'POUCH';
  },

  getClusterGroupCategory(clusterGroup: string): string {
    if (['SOSOFT', 'SKLSCT', '12LJUMBO'].includes(clusterGroup)) return 'GROUP_1';
    if (['POUCH', 'BOTOL'].includes(clusterGroup)) return 'GROUP_2';
    if (clusterGroup === 'WW') return 'WW';
    if (clusterGroup === 'OT') return 'OT';
    return 'UNKNOWN';
  },

  getWorkstationKey(m: MachineNode | string | null | undefined): string {
    if (!m) return '';
    if (typeof m === 'string') {
      const match = m.match(/M-(\d+[A-C]|WW|OT)-/i) || m.match(/(\d+[A-C]|WW|OT)/i);
      return match ? match[1].toUpperCase() : '';
    }
    if (m.workstation) return String(m.workstation).toUpperCase();
    if (m.ws) return String(m.ws).toUpperCase();
    const id = String(m.id || '');
    const idMatch = id.match(/M-(\d+[A-C]|WW|OT)-/i) || id.match(/(\d+[A-C]|WW|OT)/i);
    if (idMatch) return idMatch[1].toUpperCase();
    const name = String(m.name || '');
    const nameMatch = name.match(/(\d+[A-C]|WW|OT)/i);
    if (nameMatch) return nameMatch[1].toUpperCase();
    return '';
  },

  isClusterMixingAllowed(clusterA: string, clusterB: string): boolean {
    if (clusterA === clusterB) return true;
    const catA = this.getClusterGroupCategory(clusterA);
    const catB = this.getClusterGroupCategory(clusterB);
    if (catA === 'GROUP_1' && catB === 'GROUP_1') return true;
    if (catA === 'GROUP_2' && catB === 'GROUP_2') return true;
    return false;
  },

  canAddMachineToSlotCluster(m: MachineNode, slot: PlanSlot): boolean {
    if (!m || !slot) return false;
    const cqiNum = this.getCqiNumber(slot);

    if (cqiNum === 19) return this.isOtMachine(m);
    if (this.isOtMachine(m) && cqiNum !== 19) return false;

    if (cqiNum === 24) return this.isWwMachine(m);
    if (this.isWwMachine(m) && cqiNum !== 24) return false;

    const mGroup = this.getMachineClusterGroup(m);

    if (mGroup === 'BOTOL' && this.isMachineLineB(m)) {
      const slotLine = slot.line || this.getCqiPrimaryLine(slot);
      if (slotLine !== 'LINE B') return false;
    }

    const mCat = this.getClusterGroupCategory(mGroup);
    if (mCat === 'GROUP_2') {
      const slotLine = slot.line || this.getCqiPrimaryLine(slot);
      if (slotLine === 'LINE A') return false;
    }

    const existingMachines = slot.machines || [];
    if (existingMachines.length === 0) return true;

    for (const em of existingMachines) {
      const eg = this.getMachineClusterGroup(em);
      if (!this.isClusterMixingAllowed(mGroup, eg)) return false;
    }
    return true;
  },

  getClusterCapacityRule(slotOrMachines: PlanSlot | MachineNode[]): CapacityRule {
    const machines = Array.isArray(slotOrMachines)
      ? slotOrMachines
      : slotOrMachines?.machines || [];

    if (machines.length === 0) {
      return { maxCoreOnly: 4, max1Nc: 6, max2Nc: 8, absoluteMax: 8, name: 'DEFAULT' };
    }

    const clusters = new Set(machines.map((m) => this.getMachineClusterGroup(m)));
    const hasPouch = clusters.has('POUCH');
    const hasBotol = clusters.has('BOTOL');
    const hasSosoft = clusters.has('SOSOFT');
    const hasSkl = clusters.has('SKLSCT');
    const has12L = clusters.has('12LJUMBO');
    const hasWw = clusters.has('WW');

    if (hasWw) {
      return { maxCoreOnly: 4, max1Nc: 6, max2Nc: 8, absoluteMax: 8, name: 'WW_CQI24' };
    }
    if (hasPouch || hasBotol) {
      return { maxCoreOnly: 4, max1Nc: 6, max2Nc: 8, absoluteMax: 8, name: 'GROUP_2_POUCH_BOTOL' };
    }
    const isCombo = (hasSosoft && (hasSkl || has12L)) || (hasSkl && has12L);
    if (hasSosoft || isCombo) {
      return { maxCoreOnly: 4, max1Nc: 6, max2Nc: 8, absoluteMax: 8, name: 'GROUP_1_SOSOFT_OR_COMBO' };
    }
    return { maxCoreOnly: 4, max1Nc: 6, max2Nc: 8, absoluteMax: 8, name: 'GROUP_1_SKL_12L_PURE' };
  },

  isLongshiftToken(val: unknown): boolean {
    if (!val) return false;
    const obj = val as { name?: string; id?: string };
    const s = String(typeof val === 'object' ? obj.name || obj.id || '' : val).trim();
    if (s === '(LS)' || s === 'LS' || s === '(............)') return true;
    return /^\(?ls\)?$/i.test(s) || /^longshift$/i.test(s);
  },

  getSlotSupportPersonnel(slot: PlanSlot | null | undefined): string[] {
    if (!slot) return [];
    if (Array.isArray(slot.supportPersonnel) && slot.supportPersonnel.length > 0) {
      return slot.supportPersonnel;
    }
    const nc = slot.nonCore || [];
    const ls = slot.longshift || [];
    return nc.concat(ls);
  },

  setSlotSupportPersonnel(slot: PlanSlot, list: string[]): void {
    if (!slot) return;
    const cleanList = Array.isArray(list) ? list.filter(Boolean) : [];
    slot.supportPersonnel = [...cleanList];
    slot.nonCore = cleanList.filter((p) => !this.isLongshiftToken(p));
    slot.longshift = cleanList.filter((p) => this.isLongshiftToken(p));
  },

  getSlotMachineParts(machines: MachineNode[] = [], mapDataOrRunning: MachineNode[] | Record<string, unknown> | null = null): MachinePart[] {
    if (!Array.isArray(machines) || machines.length === 0) return [];

    const standardCapacity: Record<string, number> = {
      '0A': 1, '1A': 3, '2A': 4, '3A': 3, '4A': 4, '5A': 4, '6A': 4, '7A': 4, '8A': 4, '9A': 4, '10A': 4,
      '0B': 2, '1B': 4, '2B': 4, '3B': 4, '4B': 2, '5B': 4, '6B': 2, '7B': 4, '8B': 2, '9B': 4, '10B': 3, '11B': 1,
      '1C': 3, '2C': 2, '3C': 3, '4C': 3, '5C': 2, '6C': 2, '7C': 2, '8C': 2, '9C': 1, '10C': 2,
      OT: 2, WW: 2,
    };

    const runningPerWs: Record<string, number> = {};
    if (Array.isArray(mapDataOrRunning)) {
      mapDataOrRunning.forEach((m) => {
        const ws = this.getWorkstationKey(m);
        runningPerWs[ws] = (runningPerWs[ws] || 0) + 1;
      });
    } else if (mapDataOrRunning && typeof mapDataOrRunning === 'object') {
      const all: MachineNode[] = [];
      Object.keys(mapDataOrRunning).forEach((k) => {
        const arr = mapDataOrRunning[k];
        if (k.toLowerCase().includes('machine') && Array.isArray(arr)) {
          all.push(...(arr as MachineNode[]));
        }
      });
      all.forEach((m) => {
        const ws = this.getWorkstationKey(m);
        runningPerWs[ws] = (runningPerWs[ws] || 0) + 1;
      });
    }

    const wsGroups = new Map<string, MachineNode[]>();
    machines.forEach((m) => {
      const ws = this.getWorkstationKey(m);
      if (!wsGroups.has(ws)) wsGroups.set(ws, []);
      wsGroups.get(ws)!.push(m);
    });

    const parts: MachinePart[] = [];
    wsGroups.forEach((mList, ws) => {
      const totalCapacity = runningPerWs[ws] || standardCapacity[ws] || 0;
      if (totalCapacity > 1 && mList.length === totalCapacity) {
        parts.push({ ws, count: mList.length, text: `${ws} (${mList.length})`, machines: mList });
      } else {
        const macNames = mList.map((m) => m.name || m.id).join(', ');
        parts.push({ ws, count: mList.length, text: macNames, machines: mList });
      }
    });
    return parts;
  },

  formatSlotMachines(machines: MachineNode[] = [], mapDataOrRunning: MachineNode[] | Record<string, unknown> | null = null): string {
    const parts = this.getSlotMachineParts(machines, mapDataOrRunning);
    if (!parts || parts.length === 0) return '-';
    return parts.map((p) => p.text).join(', ');
  },

  partitionMachinesBySupport(
    machines: MachineNode[] = [],
    numPeople = 2,
    explicitAssignments: Record<string, number> | null = null
  ): MachineNode[][] {
    if (!Array.isArray(machines) || machines.length === 0) {
      return Array.from({ length: numPeople }, () => []);
    }
    if (numPeople <= 1) {
      return [machines];
    }

    if (explicitAssignments && typeof explicitAssignments === 'object') {
      const buckets: MachineNode[][] = Array.from({ length: numPeople }, () => []);
      const unassigned: MachineNode[] = [];
      machines.forEach((m) => {
        const id = m.id || m.name;
        const targetCol = explicitAssignments[id];
        if (typeof targetCol === 'number' && targetCol >= 0 && targetCol < numPeople) {
          buckets[targetCol].push(m);
        } else {
          unassigned.push(m);
        }
      });
      if (unassigned.length === 0) return buckets;
      unassigned.forEach((m) => {
        let minIdx = 0;
        for (let i = 1; i < numPeople; i++) {
          if (buckets[i].length < buckets[minIdx].length) minIdx = i;
        }
        buckets[minIdx].push(m);
      });
      return buckets;
    }

    const wsMap: Record<string, MachineNode[]> = {};
    machines.forEach((m) => {
      const ws = this.getWorkstationKey(m) || 'UMUM';
      if (!wsMap[ws]) wsMap[ws] = [];
      wsMap[ws].push(m);
    });

    const wsKeys = Object.keys(wsMap);
    if (wsKeys.length === 1) {
      const sorted = [...machines].sort((a, b) =>
        (a.name || a.id || '').localeCompare(b.name || b.id || '', undefined, { numeric: true })
      );
      const buckets: MachineNode[][] = Array.from({ length: numPeople }, () => []);
      const base = Math.floor(sorted.length / numPeople);
      let rem = sorted.length % numPeople;
      let cur = 0;
      for (let i = 0; i < numPeople; i++) {
        const count = base + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
        buckets[i] = sorted.slice(cur, cur + count);
        cur += count;
      }
      return buckets;
    }

    const wsList = wsKeys
      .map((k) => ({ key: k, machines: wsMap[k] }))
      .sort((a, b) => b.machines.length - a.machines.length || a.key.localeCompare(b.key));

    const buckets: MachineNode[][] = Array.from({ length: numPeople }, () => []);
    const bucketCounts = Array(numPeople).fill(0);

    if (numPeople === 2) {
      const target = Math.round(machines.length / 2);
      const n = wsList.length;

      const bucketSpread = (items: MachineNode[]): number => {
        if (items.length <= 1) return 0;
        let sumR = 0;
        let sumC = 0;
        const pts = items.map((m) => {
          const p = geo.getCoords(m);
          sumR += p.row;
          sumC += p.col;
          return p;
        });
        const meanR = sumR / pts.length;
        const meanC = sumC / pts.length;
        let spread = 0;
        for (const p of pts) {
          spread += Math.hypot(p.row - meanR, p.col - meanC);
        }
        return spread;
      };

      const setBucket0 = new Set<number>();
      if (n <= 12) {
        let bestSubset: number[] = [];
        let bestDiff = Infinity;
        let bestSpread = Infinity;
        const totalCombinations = 1 << n;

        for (let mask = 0; mask < totalCombinations; mask++) {
          let sum = 0;
          const current: number[] = [];
          for (let i = 0; i < n; i++) {
            if (mask & (1 << i)) {
              sum += wsList[i].machines.length;
              current.push(i);
            }
          }
          const diff = Math.abs(sum - target);
          if (diff > bestDiff) continue;

          // Break equal-count ties by minimizing physical walking spread inside each zone
          const m0: MachineNode[] = [];
          const m1: MachineNode[] = [];
          for (let i = 0; i < n; i++) {
            if (mask & (1 << i)) m0.push(...wsList[i].machines);
            else m1.push(...wsList[i].machines);
          }
          const spread = bucketSpread(m0) + bucketSpread(m1);
          if (diff < bestDiff || spread + 0.01 < bestSpread) {
            bestDiff = diff;
            bestSpread = spread;
            bestSubset = current;
          }
        }
        bestSubset.forEach((idx) => setBucket0.add(idx));
      } else {
        // Safe fallback for >12 distinct workstations: spatial-sorted balanced split
        const wsWithCentroid = wsList
          .map((item, idx) => {
            let sumC = 0;
            item.machines.forEach((m) => {
              sumC += geo.getCoords(m).col;
            });
            return { idx, len: item.machines.length, avgCol: sumC / Math.max(1, item.machines.length) };
          })
          .sort((a, b) => a.avgCol - b.avgCol);
        let running = 0;
        for (const item of wsWithCentroid) {
          if (running < target || setBucket0.size === 0) {
            setBucket0.add(item.idx);
            running += item.len;
          }
        }
      }

      wsList.forEach((wsItem, idx) => {
        if (setBucket0.has(idx)) {
          buckets[0].push(...wsItem.machines);
        } else {
          buckets[1].push(...wsItem.machines);
        }
      });

      const sortFn = (a: MachineNode, b: MachineNode) => {
        const wsA = this.getWorkstationKey(a) || '';
        const wsB = this.getWorkstationKey(b) || '';
        if (wsA !== wsB) return wsA.localeCompare(wsB);
        return (a.name || a.id || '').localeCompare(b.name || b.id || '', undefined, { numeric: true });
      };
      buckets[0].sort(sortFn);
      buckets[1].sort(sortFn);
      return buckets;
    }

    wsList.forEach((wsItem) => {
      let minIdx = 0;
      for (let i = 1; i < numPeople; i++) {
        if (bucketCounts[i] < bucketCounts[minIdx]) minIdx = i;
      }
      buckets[minIdx].push(...wsItem.machines);
      bucketCounts[minIdx] += wsItem.machines.length;
    });

    return buckets;
  },

  assignManpower(
    activeSlots: PlanSlot[],
    config: {
      coreNames?: string[];
      otNames?: string[];
      wwNames?: string[];
      nonCoreNames?: string[];
      longshift?: number;
    } = {}
  ): void {
    const coreListRaw = Array.isArray(config.coreNames) ? [...config.coreNames] : [];
    const otList = Array.isArray(config.otNames) ? [...config.otNames] : [];
    const wwList = Array.isArray(config.wwNames) ? [...config.wwNames] : [];
    const nonCoreList = Array.isArray(config.nonCoreNames) ? [...config.nonCoreNames] : [];

    const specialAssignedNames = new Set<string>();
    [...otList, ...wwList].forEach((n) => {
      if (n) specialAssignedNames.add(String(n).trim().toLowerCase());
    });

    const coreList = coreListRaw.filter((n) => n && !specialAssignedNames.has(String(n).trim().toLowerCase()));
    let lsAvailable = typeof config.longshift === 'number' ? config.longshift : 0;
    const assignedCoreNames = new Set<string>();

    const slot19 = activeSlots.find((s) => this.getCqiNumber(s) === 19);
    if (slot19) {
      let chosen19: string | undefined;
      if (otList.length > 0) {
        chosen19 = otList[0];
      } else {
        chosen19 =
          coreList.find((n) => {
            const canon = resolveCanonicalPerson(n);
            return canon?.cqi_priority === 'ot';
          }) ||
          coreList.find((n) => n.toUpperCase().includes('DINI')) ||
          coreList.find((n) => n.toUpperCase().includes('FARHAN'));
      }
      if (chosen19) {
        slot19.core = 1;
        slot19.coreNames = [chosen19];
        assignedCoreNames.add(chosen19);
      }
    }

    const slot24 = activeSlots.find((s) => this.getCqiNumber(s) === 24);
    if (slot24) {
      let chosen24: string | undefined;
      if (wwList.length > 0) {
        chosen24 = wwList[0];
      } else {
        chosen24 =
          coreList.find((n) => {
            const canon = resolveCanonicalPerson(n);
            return canon?.cqi_priority === 'ww';
          }) ||
          coreList.find((n) => n.toUpperCase().includes('MIA')) ||
          coreList.find((n) => n.toUpperCase().includes('JIDDAN'));
      }
      if (chosen24) {
        slot24.core = 1;
        slot24.coreNames = [chosen24];
        assignedCoreNames.add(chosen24);
      }
    }

    const sortedSlots = [...activeSlots].sort((a, b) => this.getCqiNumber(a) - this.getCqiNumber(b));
    sortedSlots.forEach((s) => {
      if (s.coreNames && s.coreNames.length > 0) return;
      const availableCore = coreList.find((n) => n && !assignedCoreNames.has(n));
      if (availableCore) {
        s.core = 1;
        s.coreNames = [availableCore];
        assignedCoreNames.add(availableCore);
      } else {
        const availableOtWw = [...otList, ...wwList].find((n) => n && !assignedCoreNames.has(n));
        if (availableOtWw) {
          s.core = 1;
          s.coreNames = [availableOtWw];
          assignedCoreNames.add(availableOtWw);
        } else {
          s.core = 1;
          s.coreNames = [`Core ${this.getCqiNumber(s)}`];
        }
      }
    });

    coreList.forEach((name) => {
      if (!name || assignedCoreNames.has(name)) return;
      const targetSlot =
        sortedSlots.find(
          (s) => this.getCqiNumber(s) !== 19 && this.getCqiNumber(s) !== 24 && !(s.coreNames || []).includes(name)
        ) || sortedSlots.find((s) => !(s.coreNames || []).includes(name));
      if (targetSlot) {
        targetSlot.coreNames = targetSlot.coreNames || [];
        targetSlot.coreNames.push(name);
        targetSlot.core = targetSlot.coreNames.length;
        assignedCoreNames.add(name);
      }
    });

    activeSlots.forEach((s) => {
      s.nonCore = s.nonCore || [];
      s.longshift = s.longshift || [];
    });

    const giveRealNonCoreFirst = (slot: PlanSlot) => {
      if (this.getCqiNumber(slot) === 19) return false;
      if (nonCoreList.length > 0) {
        const nc = nonCoreList.shift()!;
        slot.nonCore.push(nc);
        return true;
      }
      return false;
    };

    const giveLongshiftFallback = (slot: PlanSlot) => {
      if (this.getCqiNumber(slot) === 19) return false;
      if (lsAvailable > 0) {
        slot.longshift.push('(LS)');
        lsAvailable--;
        return true;
      }
      return false;
    };

    const getOverloadScore = (s: PlanSlot) => (s.machines || []).length - this.getClusterCapacityRule(s).maxCoreOnly;
    const getComplexityScore = (s: PlanSlot) => {
      const macs = s.machines || [];
      const wsCount = new Set(macs.map((m) => this.getWorkstationKey(m)).filter(Boolean)).size;
      if (macs.length <= 1) return wsCount;
      let sumR = 0;
      let sumC = 0;
      const pts = macs.map((m) => {
        const p = geo.getCoords(m);
        sumR += p.row;
        sumC += p.col;
        return p;
      });
      const mR = sumR / pts.length;
      const mC = sumC / pts.length;
      const avgSpread = pts.reduce((acc, p) => acc + Math.hypot(p.row - mR, p.col - mC), 0) / pts.length;
      return wsCount * 2 + avgSpread;
    };

    const slotsByUrgency = [...sortedSlots]
      .filter((s) => this.getCqiNumber(s) !== 19)
      .sort((a, b) => {
        const oA = getOverloadScore(a);
        const oB = getOverloadScore(b);
        if (oB !== oA) return oB - oA;
        if ((b.machines || []).length !== (a.machines || []).length) {
          return (b.machines || []).length - (a.machines || []).length;
        }
        return getComplexityScore(b) - getComplexityScore(a);
      });

    slotsByUrgency.forEach((s) => {
      const cap = this.getClusterCapacityRule(s);
      if ((s.machines || []).length > cap.maxCoreOnly && s.nonCore.length + s.longshift.length === 0) {
        giveRealNonCoreFirst(s);
      }
    });
    slotsByUrgency.forEach((s) => {
      const cap = this.getClusterCapacityRule(s);
      if ((s.machines || []).length > cap.max1Nc && s.nonCore.length + s.longshift.length < 2) {
        giveRealNonCoreFirst(s);
      }
    });
    slotsByUrgency.forEach((s) => {
      const cap = this.getClusterCapacityRule(s);
      if ((s.machines || []).length > cap.maxCoreOnly && s.nonCore.length + s.longshift.length === 0) {
        giveLongshiftFallback(s);
      }
    });
    slotsByUrgency.forEach((s) => {
      const cap = this.getClusterCapacityRule(s);
      if ((s.machines || []).length > cap.max1Nc && s.nonCore.length + s.longshift.length < 2) {
        giveLongshiftFallback(s);
      }
    });

    activeSlots.forEach((s) => {
      s.supportPersonnel = [...s.nonCore, ...s.longshift];
    });
  },

  validate(
    slots: PlanSlot[] = [],
    _runningMachines: MachineNode[] = [],
    config: {
      coreNames?: string[];
      otNames?: string[];
      wwNames?: string[];
    } | null = null
  ) {
    const violations: string[] = [];
    const info: string[] = [];

    if (!Array.isArray(slots) || slots.length === 0) {
      return {
        valid: false,
        violations: ['Belum ada slot CQI teralokasi.'],
        info,
        shortages: [] as ShortageEntry[],
        shortageCqiMap: {} as Record<string, ShortageEntry>,
        totalLsShortage: 0,
        totalCoreShortage: 0,
      };
    }

    const coreCnt = (config?.coreNames || []).filter((n) => n.trim().length > 0).length;
    const otCnt = (config?.otNames || []).filter((n) => n.trim().length > 0).length;
    const wwCnt = (config?.wwNames || []).filter((n) => n.trim().length > 0).length;
    const targetCoreCount = coreCnt + otCnt + wwCnt;

    if (targetCoreCount > 0 && slots.length !== targetCoreCount) {
      violations.push(
        `Jumlah meja CQI aktif (${slots.length} CQI) belum sesuai dengan jumlah total personil Core + OT + WW (${targetCoreCount} MP). Disarankan 1 meja CQI diawaki oleh 1 personil.`
      );
    }

    const seenCoreNames = new Map<string, number>();
    slots.forEach((s) => {
      const cqiNum = this.getCqiNumber(s);
      const coreNames = Array.isArray(s.coreNames) ? s.coreNames.filter((n) => n && n.trim() !== '') : [];
      const coreCount = typeof s.core === 'number' ? s.core : coreNames.length;

      if (coreCount === 0 && coreNames.length === 0) {
        violations.push(`Meja CQI ${cqiNum} belum memiliki personil Core aktif. Mohon tugaskan 1 personil Core untuk meja ini.`);
      } else if (coreNames.length > 1 || coreCount > 1) {
        violations.push(
          `Meja CQI ${cqiNum} terisi lebih dari 1 personil Core (${coreNames.join(', ')}). Satu meja CQI diisi tepat 1 personil Core.`
        );
      }

      coreNames.forEach((cName) => {
        const trimmed = cName.trim();
        if (seenCoreNames.has(trimmed)) {
          violations.push(
            `Personil Core "${trimmed}" terdaftar ganda di CQI ${seenCoreNames.get(trimmed)} dan CQI ${cqiNum}. Mohon pastikan setiap personil hanya mengawaki 1 meja.`
          );
        } else {
          seenCoreNames.set(trimmed, cqiNum);
        }
      });
    });

    const slot19 = slots.find((s) => this.getCqiNumber(s) === 19);
    if (slot19) {
      const nonOt = (slot19.machines || []).filter((m) => !this.isOtMachine(m));
      if (nonOt.length > 0) {
        violations.push(
          `Meja CQI 19 khusus untuk mesin OT. Mesin berikut disarankan dipindahkan: ${nonOt.map((m) => m.name || m.id).join(', ')}.`
        );
      }
      if ((slot19.machines || []).length > 2) {
        violations.push(
          `Meja CQI 19 melebihi kapasitas standar mesin OT (maksimal 2 mesin, saat ini terisi ${slot19.machines.length} mesin).`
        );
      }
      if ((slot19.nonCore || []).length > 0 || (slot19.longshift || []).length > 0) {
        violations.push('Meja CQI 19 khusus diawaki 1 personil Core tanpa bantuan Non-Core atau Longshift.');
      }
    }

    const slot24 = slots.find((s) => this.getCqiNumber(s) === 24);
    if (slot24) {
      const invalidIn24 = (slot24.machines || []).filter((m) => !this.isWwMachine(m));
      if (invalidIn24.length > 0) {
        violations.push(
          `Meja CQI 24 khusus untuk mesin WW. Mesin berikut disarankan dipindahkan: ${invalidIn24.map((m) => m.name || m.id).join(', ')}.`
        );
      }
    }

    const shortages: ShortageEntry[] = [];
    const shortageCqiMap: Record<string, ShortageEntry> = {};
    let totalLsShortage = 0;
    let totalCoreShortage = 0;

    slots.forEach((s, idx) => {
      const cqiNum = this.getCqiNumber(s);
      const cqiName = s.cqi?.name || s.name || `CQI ${cqiNum}`;
      const cqiId = s.cqi?.id || s.id || `CQI-${cqiNum}`;
      const coreNames = Array.isArray(s.coreNames) ? s.coreNames.filter((n) => n && n.trim() !== '') : [];
      const coreCount = typeof s.core === 'number' ? s.core : coreNames.length;

      if (coreCount === 0 && coreNames.length === 0) {
        totalCoreShortage += 1;
        const entry: ShortageEntry = {
          slotIndex: idx,
          cqiNum,
          cqiName,
          cqiId,
          missingCore: true,
          missingSupport: 0,
          reqSupport: 0,
          currentSupport: 0,
          machineCount: (s.machines || []).length,
          reasons: ['Belum memiliki personil Core aktif'],
        };
        shortages.push(entry);
        shortageCqiMap[cqiId] = entry;
        shortageCqiMap[cqiName] = entry;
        shortageCqiMap[String(cqiNum)] = entry;
      }
    });

    slots.forEach((s, idx) => {
      const machines = s.machines || [];
      if (machines.length === 0) return;

      const cqiNum = this.getCqiNumber(s);
      const cqiName = s.cqi?.name || s.name || `CQI ${cqiNum}`;
      const cqiId = s.cqi?.id || s.id || `CQI-${cqiNum}`;
      const capRule = this.getClusterCapacityRule(s);
      const supportCount = (s.nonCore || []).length + (s.longshift || []).length;

      let reqSupport = 0;
      if (machines.length <= capRule.maxCoreOnly) reqSupport = 0;
      else if (machines.length <= capRule.max1Nc) reqSupport = 1;
      else if (machines.length <= capRule.max2Nc) reqSupport = 2;
      else reqSupport = 2 + Math.ceil((machines.length - capRule.max2Nc) / 2);

      const shortage = reqSupport - supportCount;
      if (shortage > 0) {
        totalLsShortage += shortage;
        let existingEntry = shortageCqiMap[cqiId];
        if (!existingEntry) {
          existingEntry = {
            slotIndex: idx,
            cqiNum,
            cqiName,
            cqiId,
            missingCore: false,
            missingSupport: shortage,
            reqSupport,
            currentSupport: supportCount,
            machineCount: machines.length,
            reasons: [
              `Kekurangan ${shortage} (NC/LS) untuk mengcover ${machines.length} mesin (tersedia ${supportCount} dari butuh ${reqSupport})`,
            ],
          };
          shortages.push(existingEntry);
          shortageCqiMap[cqiId] = existingEntry;
          shortageCqiMap[cqiName] = existingEntry;
          shortageCqiMap[String(cqiNum)] = existingEntry;
        } else {
          existingEntry.missingSupport = shortage;
          existingEntry.reqSupport = reqSupport;
          existingEntry.currentSupport = supportCount;
          existingEntry.reasons.push(
            `Kekurangan ${shortage} (NC/LS) untuk mengcover ${machines.length} mesin (tersedia ${supportCount} dari butuh ${reqSupport})`
          );
        }
      }
    });

    if (totalLsShortage > 0) {
      violations.push(`Kurang ${totalLsShortage} (NC/LS)`);
    }

    return {
      valid: violations.length === 0,
      violations,
      info,
      shortages,
      shortageCqiMap,
      totalLsShortage,
      totalCoreShortage,
    };
  },

  getCqiShortage(slot: PlanSlot) {
    if (!slot) return null;
    const machines = slot.machines || [];
    const coreNames = Array.isArray(slot.coreNames) ? slot.coreNames.filter((n) => n && n.trim() !== '') : [];
    const coreCount = typeof slot.core === 'number' ? slot.core : coreNames.length;
    const missingCore = coreCount === 0 && coreNames.length === 0;

    const capRule = this.getClusterCapacityRule(slot);
    const supportCount = (slot.nonCore || []).length + (slot.longshift || []).length;
    let reqSupport = 0;
    if (machines.length > 0) {
      if (machines.length <= capRule.maxCoreOnly) reqSupport = 0;
      else if (machines.length <= capRule.max1Nc) reqSupport = 1;
      else if (machines.length <= capRule.max2Nc) reqSupport = 2;
      else reqSupport = 2 + Math.ceil((machines.length - capRule.max2Nc) / 2);
    }
    const missingSupport = Math.max(0, reqSupport - supportCount);
    if (missingCore || missingSupport > 0) {
      return {
        missingCore,
        missingSupport,
        reqSupport,
        currentSupport: supportCount,
        machineCount: machines.length,
        totalShortage: (missingCore ? 1 : 0) + missingSupport,
      };
    }
    return null;
  },

  formatText(
    slots: PlanSlot[] = [],
    config: {
      date?: string;
      shift?: number;
      qcPassed?: string[];
      milStd?: string;
      supportFg?: string;
      allRunning?: MachineNode[];
    } = {}
  ): string {
    if (!Array.isArray(slots) || slots.length === 0) {
      return '=== TDK ADA PLAN TERSEDIA ===';
    }

    const dateStr = formatIndonesianDate(config.date);
    const shiftVal = config.shift || 1;

    let out = `*PLANNING LIQUID 3*\n`;
    out += `Tanggal : ${dateStr}\n`;
    out += `Shift   : ${shiftVal}\n\n`;

    const sortedSlots = [...slots].sort((a, b) => this.getCqiNumber(a) - this.getCqiNumber(b));
    const allRunning = config.allRunning || slots.flatMap((s) => s.machines || []);

    sortedSlots.forEach((s, idx) => {
      const cqiNum = this.getCqiNumber(s);
      const coreStr = (s.coreNames || []).join(', ') || '-';
      const ncArr = this.getSlotSupportPersonnel(s);

      out += `${idx + 1}. *CQI ${cqiNum}*\n`;
      out += `   - Core  : ${coreStr}\n`;

      if (ncArr.length === 0) {
        const parts = this.getSlotMachineParts(s.machines || [], allRunning);
        out += `   - Mesin : ${parts.map((p) => p.text).join(', ') || '-'}\n\n`;
      } else if (ncArr.length === 1) {
        const ncLabel = this.isLongshiftToken(ncArr[0]) ? '(LS)' : ncArr[0];
        const parts = this.getSlotMachineParts(s.machines || [], allRunning);
        out += `   - ${ncLabel} : ${parts.map((p) => p.text).join(', ') || '-'}\n\n`;
      } else {
        const buckets = this.partitionMachinesBySupport(s.machines || [], ncArr.length, s.machineColAssignments || null);
        ncArr.forEach((nc, pIdx) => {
          const personMacs = buckets[pIdx] || [];
          const personLabel = this.isLongshiftToken(nc) ? '(LS)' : nc;
          const personParts = this.getSlotMachineParts(personMacs, allRunning);
          out += `   - ${personLabel} : ${personParts.map((p) => p.text).join(', ') || '-'}\n`;
        });
        out += `\n`;
      }
    });

    out += `- QC Passed  :\n`;
    const qcList = Array.isArray(config.qcPassed) ? config.qcPassed.map((q) => String(q).trim()).filter(Boolean) : [];
    if (qcList.length > 0) {
      qcList.forEach((name, i) => {
        out += `${i + 1}. ${name.replace(/^\d+[.)\-:]\s*/, '').trim()}\n`;
      });
    } else {
      out += `-\n`;
    }

    // Preserve explicit empty value ("") when cleared by user on Shift 2/3!
    const milStd = config.milStd !== undefined ? (config.milStd.trim() || '-') : 'Yadi';
    const supportFg = config.supportFg !== undefined ? (config.supportFg.trim() || '-') : 'Priyya';

    out += `- Mil-Std    : ${milStd}\n`;
    out += `- Support FG : ${supportFg}`;
    return out;
  },

  getLearnedCqiForMachine(m: MachineNode | null | undefined, targetShift?: number): number | null {
    const best = this.getLearnedMatchForMachine(m, targetShift);
    return best ? best.cqiNum : null;
  },

  getLearnedMatchForMachine(
    m: MachineNode | null | undefined,
    targetShift?: number
  ): { cqiNum: number; weight: number } | null {
    if (!m || learnedPairsCache.length === 0) return null;
    const mId = String(m.id || '').toUpperCase();
    const mName = String(m.name || '').toUpperCase();

    const matches = learnedPairsCache.filter((p) => {
      const pId = p.machineId.toUpperCase();
      const pName = p.machineName.toUpperCase();
      return (mId && (pId === mId || pName === mId)) || (mName && (pName === mName || pId === mName));
    });

    if (matches.length === 0) return null;

    // Blended scoring: same-shift history gets a 2.2x boost + recency bonus,
    // while canonical baseline (shift 0) keeps a gentle 0.45x anchor to avoid noisy overfitting.
    const nowMs = Date.now();
    const hasShiftTarget = Boolean(targetShift && targetShift > 0);
    const scores: Record<number, number> = {};
    const rawWeights: Record<number, number> = {};

    matches.forEach((p) => {
      const num = p.cqiNum || this.getCqiNumber(p.cqiName);
      if (num <= 0) return;

      const baseW = Math.max(1, p.weight || 1);
      const pShift = Number(p.shift || 0);

      let shiftFactor = 1.0;
      if (hasShiftTarget) {
        if (pShift === Number(targetShift)) shiftFactor = 2.2;
        else if (pShift === 0) shiftFactor = 0.65;
        else shiftFactor = 0.45;
      }

      let recencyFactor = 1.0;
      if (p.lastDate) {
        const parsedMs = Date.parse(p.lastDate);
        if (!Number.isNaN(parsedMs)) {
          const ageDays = Math.max(0, (nowMs - parsedMs) / 86_400_000);
          recencyFactor = 1.0 + 0.35 * Math.exp(-ageDays / 21);
        }
      }

      scores[num] = (scores[num] || 0) + baseW * shiftFactor * recencyFactor;
      rawWeights[num] = (rawWeights[num] || 0) + baseW;
    });

    let bestNum: number | null = null;
    let bestScore = 0;
    for (const [numStr, sc] of Object.entries(scores)) {
      if (sc > bestScore) {
        bestScore = sc;
        bestNum = parseInt(numStr, 10);
      }
    }
    return bestNum ? { cqiNum: bestNum, weight: Math.round(rawWeights[bestNum] || bestScore) } : null;
  },

  calculateHeatmapState(slots: PlanSlot[] = []) {
    const cqiColorMap: Record<string | number, string> = {};
    const machineColorMap: Record<string, string> = {};
    const INACTIVE_COLOR = '#9CA3AF';

    for (let i = 1; i <= 25; i++) {
      const color = CQI_COLOR_PALETTE[i] || '#3B82F6';
      cqiColorMap[i] = color;
      cqiColorMap[`CQI ${i}`] = color;
      cqiColorMap[`CQI-${i}`] = color;
      cqiColorMap[`cqi-${i}`] = color;
    }

    slots.forEach((s) => {
      const num = this.getCqiNumber(s);
      const machineCount = (s.machines || []).length;
      const cqiId = s.id || s.cqi?.id || `CQI-${num}`;
      const color = machineCount > 0 ? CQI_COLOR_PALETTE[num] || '#3B82F6' : INACTIVE_COLOR;

      if (num) {
        cqiColorMap[num] = color;
        cqiColorMap[`CQI ${num}`] = color;
        cqiColorMap[`CQI-${num}`] = color;
        cqiColorMap[`cqi-${num}`] = color;
      }
      if (cqiId) cqiColorMap[cqiId] = color;

      (s.machines || []).forEach((m) => {
        const mKey = m.id || m.name;
        if (mKey) machineColorMap[mKey] = color;
      });
    });

    return { cqiColorMap, machineColorMap, cqiColorPalette: CQI_COLOR_PALETTE };
  },
};

export const geo = {
  getCoords(node: unknown): { row: number; col: number } {
    if (!node) return { row: 0, col: 0 };
    const obj = node as { row?: number; col?: number; position?: { row?: number; col?: number } };
    const r = obj.row !== undefined ? Number(obj.row) : obj.position?.row !== undefined ? Number(obj.position.row) : 0;
    const c = obj.col !== undefined ? Number(obj.col) : obj.position?.col !== undefined ? Number(obj.position.col) : 0;
    if (r > 0 && c > 0) return { row: r, col: c };

    const cNum = typeof node === 'number' ? node : rule.getCqiNumber(node);
    const standardCqiCoords: Record<number, { row: number; col: number }> = {
      1: { row: 5, col: 4 }, 2: { row: 5, col: 7 }, 3: { row: 5, col: 10 },
      4: { row: 5, col: 13 }, 5: { row: 5, col: 16 }, 6: { row: 5, col: 19 },
      7: { row: 5, col: 22 }, 8: { row: 5, col: 25 }, 9: { row: 5, col: 28 },
      10: { row: 5, col: 31 }, 11: { row: 14, col: 4 }, 12: { row: 14, col: 31 },
      13: { row: 14, col: 7 }, 14: { row: 14, col: 16 }, 15: { row: 14, col: 22 },
      16: { row: 14, col: 25 }, 17: { row: 14, col: 28 }, 18: { row: 15, col: 36 },
      19: { row: 5, col: 35 }, 20: { row: 15, col: 44 }, 21: { row: 14, col: 10 },
      22: { row: 14, col: 13 }, 23: { row: 14, col: 19 }, 24: { row: 8, col: 34 },
      25: { row: 13, col: 21 },
    };
    return standardCqiCoords[cNum] || { row: 10, col: 15 };
  },

  getDistance(m: unknown, cqi: unknown): number {
    const pM = this.getCoords(m);
    const pC = this.getCoords(cqi);
    if (pM.row <= 0 || pC.row <= 0) return 999;
    return Math.hypot(pM.row - pC.row, pM.col - pC.col);
  },
};

export interface PlanQualityReport {
  score: number;
  assignedCount: number;
  unassignedCount: number;
  slotCount: number;
  avgDistance: number;
  maxDistance: number;
  splitWorkstations: number;
  nonContiguousSlots: number;
  totalOrderGaps: number;
  crossLineCount: number;
  loadMin: number;
  loadMax: number;
  loadStdDev: number;
}

const LINE_WS_ORDER_MAP: Record<string, number> = {
  '0A': 0, '1A': 1, '2A': 2, '3A': 3, '4A': 4, '5A': 5, '6A': 6, '7A': 7, '8A': 8, '9A': 9, '10A': 10,
  '0B': 0, '1B': 1, '2B': 2, '3B': 3, '4B': 4, '5B': 5, '6B': 6, '7B': 7, '8B': 8, '9B': 9, '10B': 10, '11B': 11,
  '1C': 1, '2C': 2, '3C': 3, '4C': 4, '5C': 5, '6C': 6, '7C': 7, '8C': 8, '9C': 9, '10C': 10,
};

const FACTORY_NATURAL_TOPOLOGY: Record<string, number> = {
  '0A': 1, '1A': 1, '2A': 2, '3A': 3, '4A': 4, '5A': 5, '6A': 6, '7A': 7, '8A': 8, '9A': 9, '10A': 10,
  '1B': 11, '2B': 13, '3B': 21, '5B': 14, '7B': 15, '9B': 16, '10B': 25,
  '4B': 22, '8B': 22, '0B': 23, '6B': 23, '11B': 17,
  '1C': 12, '2C': 12, '3C': 18, '4C': 17, '5C': 20, '6C': 20, '7C': 20, '8C': 18, '9C': 18, '10C': 20, '0C': 18,
  WW: 24, OT: 19,
};

const LINE_SORT_PRIORITY: Record<string, number> = {
  'LINE A': 1, 'LINE B': 2, 'LINE C': 3, 'LINE WW': 4, 'LINE OT': 5,
};

function getMachineLineKeyFast(m: MachineNode): 'LINE A' | 'LINE B' | 'LINE C' | 'LINE OT' | 'LINE WW' {
  if (rule.isOtMachine(m)) return 'LINE OT';
  if (rule.isWwMachine(m)) return 'LINE WW';
  if (rule.isMachineLineA(m)) return 'LINE A';
  if (rule.isMachineLineB(m)) return 'LINE B';
  return 'LINE C';
}

export const BrainAI = {
  ...rule,
  rule,
  geo,

  evaluatePlan(slots: PlanSlot[] = [], unassignedMachines: MachineNode[] = []): PlanQualityReport {
    const regSlots = (slots || []).filter((s) => s.cqiNum !== 19 && s.cqiNum !== 24);
    let totalDist = 0;
    let maxDistance = 0;
    let assignedCount = 0;
    let crossLineCount = 0;
    let nonContiguousSlots = 0;
    let totalOrderGaps = 0;
    const wsToSlots = new Map<string, Set<number>>();

    for (const s of slots || []) {
      const slotWss = new Set<string>();
      for (const m of s.machines || []) {
        const d = geo.getDistance(m, s);
        totalDist += d;
        if (d > maxDistance) maxDistance = d;
        assignedCount++;
        if (s.cqiNum !== 19 && s.cqiNum !== 24 && getMachineLineKeyFast(m) !== s.line) {
          crossLineCount++;
        }
        const ws = rule.getWorkstationKey(m);
        if (ws) {
          slotWss.add(ws);
          let set = wsToSlots.get(ws);
          if (!set) {
            set = new Set<number>();
            wsToSlots.set(ws, set);
          }
          set.add(s.cqiNum);
        }
      }
      const orders = Array.from(slotWss)
        .map((w) => LINE_WS_ORDER_MAP[w])
        .filter((o) => o !== undefined)
        .sort((a, b) => a - b);
      if (orders.length >= 2) {
        const gap = orders[orders.length - 1] - orders[0] - (orders.length - 1);
        if (gap > 0) {
          nonContiguousSlots++;
          totalOrderGaps += gap;
        }
      }
    }

    let splitWorkstations = 0;
    wsToSlots.forEach((set) => {
      if (set.size > 1) splitWorkstations++;
    });

    const loads = regSlots.map((s) => (s.machines || []).length);
    const mean = loads.length ? loads.reduce((a, b) => a + b, 0) / loads.length : 0;
    const loadStdDev = loads.length
      ? Math.sqrt(loads.reduce((a, b) => a + (b - mean) ** 2, 0) / loads.length)
      : 0;
    const loadMin = loads.length ? Math.min(...loads) : 0;
    const loadMax = loads.length ? Math.max(...loads) : 0;
    const avgDistance = assignedCount > 0 ? totalDist / assignedCount : 0;
    const unassignedCount = (unassignedMachines || []).length;

    const penalty =
      avgDistance * 3.2 +
      Math.max(0, maxDistance - 6) * 1.4 +
      splitWorkstations * 6 +
      totalOrderGaps * 2.2 +
      crossLineCount * 2.0 +
      loadStdDev * 4.0 +
      unassignedCount * 1.5;
    const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));

    return {
      score,
      assignedCount,
      unassignedCount,
      slotCount: (slots || []).length,
      avgDistance: Number(avgDistance.toFixed(2)),
      maxDistance: Number(maxDistance.toFixed(2)),
      splitWorkstations,
      nonContiguousSlots,
      totalOrderGaps,
      crossLineCount,
      loadMin,
      loadMax,
      loadStdDev: Number(loadStdDev.toFixed(2)),
    };
  },

  generatePlan(
    machines: MachineNode[],
    cqis: CqiNode[],
    config: {
      coreNames?: string[];
      otNames?: string[];
      wwNames?: string[];
      nonCoreNames?: string[];
      longshift?: number;
      shift?: number;
    } = {}
  ): { slots: PlanSlot[]; unassignedMachines: MachineNode[] } {
    const runningMachines = (machines || []).filter((m) => {
      const st = String(m.status || '').toUpperCase();
      return st !== 'OFF' && st !== 'INACTIVE' && st !== 'DOWN' && m.running !== false;
    });
    if (runningMachines.length === 0) return { slots: [], unassignedMachines: [] };

    const readyCqis = (cqis || []).filter((c) => {
      const st = String(c.status || '').toUpperCase();
      return st !== 'OFF' && st !== 'INACTIVE' && st !== 'DOWN';
    });
    if (readyCqis.length === 0) return { slots: [], unassignedMachines: runningMachines };

    // Fast precomputed caches for machines and CQIs (cuts runtime drastically)
    const readyCqiMap = new Map<number, CqiNode>();
    const cqiCoordsCache = new Map<number, { row: number; col: number }>();
    const cqiLineCache = new Map<number, string>();
    readyCqis.forEach((c) => {
      const num = rule.getCqiNumber(c);
      if (num > 0) {
        readyCqiMap.set(num, c);
        cqiCoordsCache.set(num, geo.getCoords(c));
        cqiLineCache.set(num, rule.getCqiPrimaryLine(c));
      }
    });

    const mKey = (m: MachineNode) => m.id || m.name;
    const mCoordsCache = new Map<string, { row: number; col: number }>();
    const mWsCache = new Map<string, string>();
    const mLineCache = new Map<string, 'LINE A' | 'LINE B' | 'LINE C' | 'LINE OT' | 'LINE WW'>();
    const mClusterCache = new Map<string, string>();
    const mCatCache = new Map<string, string>();
    const mLearnedCache = new Map<string, { cqiNum: number; weight: number } | null>();

    for (const m of runningMachines) {
      const k = mKey(m);
      mCoordsCache.set(k, geo.getCoords(m));
      mWsCache.set(k, rule.getWorkstationKey(m));
      mLineCache.set(k, getMachineLineKeyFast(m));
      const cg = rule.getMachineClusterGroup(m);
      mClusterCache.set(k, cg);
      mCatCache.set(k, rule.getClusterGroupCategory(cg));
      mLearnedCache.set(k, rule.getLearnedMatchForMachine(m, config.shift));
    }

    const getMCoords = (m: MachineNode) => mCoordsCache.get(mKey(m)) || geo.getCoords(m);
    const getMWs = (m: MachineNode) => mWsCache.get(mKey(m)) || '';
    const getMLine = (m: MachineNode) => mLineCache.get(mKey(m)) || getMachineLineKeyFast(m);
    const getMCluster = (m: MachineNode) => mClusterCache.get(mKey(m)) || rule.getMachineClusterGroup(m);
    const getMCat = (m: MachineNode) => mCatCache.get(mKey(m)) || rule.getClusterGroupCategory(getMCluster(m));
    const getCCoords = (cNum: number) => cqiCoordsCache.get(cNum) || geo.getCoords(readyCqiMap.get(cNum) || cNum);
    const getCLine = (cNum: number) => cqiLineCache.get(cNum) || rule.getCqiPrimaryLine(readyCqiMap.get(cNum) || cNum);

    const distMC = (m: MachineNode, cNum: number): number => {
      const pm = getMCoords(m);
      const pc = getCCoords(cNum);
      if (pm.row <= 0 || pc.row <= 0) return 999;
      return Math.hypot(pm.row - pc.row, pm.col - pc.col);
    };

    const distPts = (a: { row: number; col: number }, b: { row: number; col: number }): number => {
      if (a.row <= 0 || b.row <= 0) return 999;
      return Math.hypot(a.row - b.row, a.col - b.col);
    };

    const getCentroid = (macs: MachineNode[]): { row: number; col: number } => {
      if (macs.length === 0) return { row: 0, col: 0 };
      let sumR = 0;
      let sumC = 0;
      for (const m of macs) {
        const p = getMCoords(m);
        sumR += p.row;
        sumC += p.col;
      }
      return { row: sumR / macs.length, col: sumC / macs.length };
    };

    const getWsOrderGap = (wsA: string, wsB: string): number => {
      const idxA = LINE_WS_ORDER_MAP[wsA];
      const idxB = LINE_WS_ORDER_MAP[wsB];
      if (idxA !== undefined && idxB !== undefined) return Math.abs(idxA - idxB);
      return 4;
    };

    const isCompatibleWithMachines = (m: MachineNode, existing: MachineNode[], cqiNum: number): boolean => {
      if (cqiNum === 19) return rule.isOtMachine(m);
      if (rule.isOtMachine(m)) return false;
      if (cqiNum === 24) return rule.isWwMachine(m);
      if (rule.isWwMachine(m)) return false;

      const mGroup = getMCluster(m);
      const mCat = getMCat(m);
      const cLine = getCLine(cqiNum);

      if (mGroup === 'BOTOL' && rule.isMachineLineB(m) && cLine !== 'LINE B') return false;
      if (mCat === 'GROUP_2' && cLine === 'LINE A') return false;

      for (let i = 0; i < existing.length; i++) {
        if (!rule.isClusterMixingAllowed(mGroup, getMCluster(existing[i]))) return false;
      }
      return true;
    };

    const isBundleCompatibleWithCqi = (macs: MachineNode[], cqiNum: number): boolean => {
      const acc: MachineNode[] = [];
      for (const m of macs) {
        if (!isCompatibleWithMachines(m, acc, cqiNum)) return false;
        acc.push(m);
      }
      return true;
    };

    const getLocalLearnedBonus = (m: MachineNode, cqiNum: number, sameLineOnly = true): number => {
      const mLine = getMLine(m);
      const cLine = getCLine(cqiNum);
      if (sameLineOnly && mLine !== cLine) return 0;
      const dist = distMC(m, cqiNum);
      // Only let learned history act as a local preference between nearby CQIs (never across the floor)
      if (dist > 6.5) return 0;

      const learned = mLearnedCache.get(mKey(m));
      if (learned && learned.cqiNum === cqiNum) {
        return Math.min(1.8, 0.35 + Math.log1p(learned.weight) * 0.55);
      }
      const mId = String(m.id || '').toUpperCase();
      const mName = String(m.name || m.id || '').toUpperCase();
      const ws = getMWs(m);
      const natural =
        CANONICAL_MACHINE_OVERRIDES[mId] ?? CANONICAL_MACHINE_OVERRIDES[mName] ?? FACTORY_NATURAL_TOPOLOGY[ws];
      return natural === cqiNum ? 0.55 : 0;
    };

    const createSlot = (cqiNum: number): PlanSlot => {
      const cObj = readyCqiMap.get(cqiNum) || { id: `CQI-${cqiNum}`, name: `CQI ${cqiNum}`, status: 'ON' };
      const coords = getCCoords(cqiNum);
      return {
        cqi: cObj,
        cqiNum,
        id: cObj.id || `CQI-${cqiNum}`,
        name: cObj.name || `CQI ${cqiNum}`,
        row: coords.row,
        col: coords.col,
        line: getCLine(cqiNum),
        machines: [],
        core: 1,
        coreNames: [],
        nonCore: [],
        longshift: [],
        workstations: [],
      };
    };

    const refreshWorkstations = (slot: PlanSlot) => {
      const wsSet = new Set<string>();
      for (const m of slot.machines) {
        const ws = getMWs(m);
        if (ws) wsSet.add(ws);
      }
      slot.workstations = Array.from(wsSet).sort(
        (a, b) => (LINE_WS_ORDER_MAP[a] ?? 99) - (LINE_WS_ORDER_MAP[b] ?? 99)
      );
    };

    const assignedMachineIds = new Set<string>();
    const activeSlotsMap = new Map<number, PlanSlot>();
    const getOrCreateSlot = (cNum: number): PlanSlot => {
      if (!activeSlotsMap.has(cNum)) activeSlotsMap.set(cNum, createSlot(cNum));
      return activeSlotsMap.get(cNum)!;
    };
    const assignMachineToSlot = (m: MachineNode, slot: PlanSlot) => {
      slot.machines.push(m);
      const ws = getMWs(m);
      if (ws && !slot.workstations.includes(ws)) slot.workstations.push(ws);
      assignedMachineIds.add(mKey(m));
    };

    // 0. Pre-computation: Calculate real manpower capacity before distributing machines
    const capReport = this.calculateManpowerCapacity(runningMachines, readyCqis, config);
    if (capReport.totalCore === 0) {
      return { slots: [], unassignedMachines: runningMachines };
    }

    const otNum = capReport.otCount;
    const wwNum = capReport.wwCount;
    const targetCqiCount = capReport.targetCqiCount;
    const allowedSlotsAt6 = capReport.slotsWith1Support;
    const allowedSlotsAt8 = capReport.slotsWith2Support;

    // Check whether the current set of regular slots complies with global (allowedSlotsAt6, allowedSlotsAt8) support budget
    const isCapacityBudgetValid = (slotsList: PlanSlot[]): boolean => {
      let over4 = 0;
      let over6 = 0;
      for (const s of slotsList) {
        const len = s.machines.length;
        if (s.cqiNum === 19) {
          if (len > 2) return false;
          continue;
        }
        if (len > 8) return false;
        if (len > 6) {
          over6++;
          over4++;
        } else if (len > 4) {
          over4++;
        }
      }
      return over4 <= allowedSlotsAt6 && over6 <= allowedSlotsAt8;
    };

    const canSlotAcceptCount = (slot: PlanSlot, addCount: number, maxTier: 4 | 6 | 8, slotsList: PlanSlot[]): boolean => {
      if (slot.cqiNum === 19) return slot.machines.length + addCount <= 2;
      if (slot.cqiNum === 24) return slot.machines.length + addCount <= 4;
      const targetLen = slot.machines.length + addCount;
      if (targetLen > maxTier) return false;
      if (targetLen <= 4) return true;
      let over4Other = 0;
      let over6Other = 0;
      for (const s of slotsList) {
        if (s === slot || s.cqiNum === 19 || s.cqiNum === 24) continue;
        if (s.machines.length > 6) {
          over6Other++;
          over4Other++;
        } else if (s.machines.length > 4) {
          over4Other++;
        }
      }
      if (targetLen > 6) {
        return over4Other + 1 <= allowedSlotsAt6 && over6Other + 1 <= allowedSlotsAt8;
      }
      return over4Other + 1 <= allowedSlotsAt6;
    };

    // 1. Allocate special OT (CQI 19) & WW (CQI 24) first
    if (otNum > 0 && readyCqiMap.has(19)) getOrCreateSlot(19);
    if (wwNum > 0 && readyCqiMap.has(24)) getOrCreateSlot(24);
    runningMachines.forEach((m) => {
      if (rule.isOtMachine(m) && readyCqiMap.has(19)) {
        const s19 = getOrCreateSlot(19);
        if (s19.machines.length < 2) assignMachineToSlot(m, s19);
      } else if (rule.isWwMachine(m) && readyCqiMap.has(24)) {
        const s24 = getOrCreateSlot(24);
        if (s24.machines.length < 4) assignMachineToSlot(m, s24);
      }
    });

    const regularLines = ['LINE A', 'LINE B', 'LINE C'] as const;
    type RegularLine = (typeof regularLines)[number];

    // 2. Compute quota per line using real G1/G2 cluster deficits (never starving a group!)
    const lineData = new Map<
      RegularLine,
      {
        machines: MachineNode[];
        g1: MachineNode[];
        g2: MachineNode[];
        readyCqis: number[];
        quota: number;
      }
    >();

    regularLines.forEach((ln) => {
      const macs = runningMachines.filter(
        (m) => !assignedMachineIds.has(mKey(m)) && getMLine(m) === ln
      );
      const g1 = macs.filter((m) => getMCat(m) === 'GROUP_1');
      const g2 = macs.filter((m) => getMCat(m) !== 'GROUP_1');
      const rCqis = Array.from(readyCqiMap.keys()).filter(
        (n) => !activeSlotsMap.has(n) && getCLine(n) === ln
      );
      lineData.set(ln, { machines: macs, g1, g2, readyCqis: rCqis, quota: 0 });
    });

    let remainingQuota = Math.max(0, targetCqiCount - activeSlotsMap.size);

    // 2a. Guarantee every active line gets at least 1 slot, then 1 per cluster category present
    const activeLinesSorted = [...regularLines]
      .filter((ln) => (lineData.get(ln)?.machines.length || 0) > 0 && (lineData.get(ln)?.readyCqis.length || 0) > 0)
      .sort((a, b) => lineData.get(b)!.machines.length - lineData.get(a)!.machines.length);

    activeLinesSorted.forEach((ln) => {
      if (remainingQuota <= 0) return;
      const d = lineData.get(ln)!;
      if (d.quota < d.readyCqis.length) {
        d.quota += 1;
        remainingQuota -= 1;
      }
    });
    activeLinesSorted.forEach((ln) => {
      if (remainingQuota <= 0) return;
      const d = lineData.get(ln)!;
      if (d.g1.length > 0 && d.g2.length > 0 && d.quota < 2 && d.quota < d.readyCqis.length) {
        d.quota += 1;
        remainingQuota -= 1;
      }
    });

    // 2b. Distribute remaining quota by EXACT marginal capacity gain (G1/G2 ceil at 4, accounting for global support slots)
    const getBestLineGroupSplit = (d: { g1: MachineNode[]; g2: MachineNode[]; quota: number }) => {
      if (d.quota <= 0) return { q1: 0, q2: 0 };
      let q1 = d.g1.length > 0 ? 1 : 0;
      let q2 = d.g2.length > 0 ? 1 : 0;
      if (q1 + q2 > d.quota) {
        q1 = d.g1.length >= d.g2.length ? d.quota : 0;
        q2 = d.quota - q1;
        return { q1, q2 };
      }
      let extra = d.quota - (q1 + q2);
      while (extra > 0) {
        const g1Def = d.g1.length - q1 * 4;
        const g2Def = d.g2.length - q2 * 4;
        // Prioritize whichever group still has machines exceeding primary 4-cap, then higher avg load
        if (d.g1.length > 0 && d.g2.length > 0) {
          if (g1Def > 0 && g2Def <= 0) q1++;
          else if (g2Def > 0 && g1Def <= 0) q2++;
          else if (d.g1.length / q1 >= d.g2.length / q2) q1++;
          else q2++;
        } else if (d.g1.length > 0) {
          q1++;
        } else {
          q2++;
        }
        extra--;
      }
      return { q1, q2 };
    };

    const getLineUnservedAt4 = (d: { g1: MachineNode[]; g2: MachineNode[]; quota: number }) => {
      const { q1, q2 } = getBestLineGroupSplit(d);
      return Math.max(0, d.g1.length - q1 * 4) + Math.max(0, d.g2.length - q2 * 4);
    };

    while (remainingQuota > 0) {
      let bestLine: RegularLine | null = null;
      let bestUrgency = -Infinity;

      regularLines.forEach((ln) => {
        const d = lineData.get(ln)!;
        if (d.machines.length === 0 || d.quota >= d.readyCqis.length) return;
        const curUnserved = getLineUnservedAt4(d);
        const nextUnserved = getLineUnservedAt4({ ...d, quota: d.quota + 1 });
        const marginalRelief = curUnserved - nextUnserved; // 0..4 machines covered by adding 1 Core!
        const avgPerSlot = d.machines.length / Math.max(1, d.quota);
        const urgency =
          (curUnserved > 0 ? 500 : 0) +
          marginalRelief * 120 +
          avgPerSlot * 10 +
          (d.machines.length / Math.max(1, d.readyCqis.length));
        if (urgency > bestUrgency) {
          bestUrgency = urgency;
          bestLine = ln;
        }
      });

      if (!bestLine) break;
      lineData.get(bestLine)!.quota += 1;
      remainingQuota -= 1;
    }

    // Helper: group unassigned machines into atomic workstation units
    const buildWorkstationUnits = (macList: MachineNode[]) => {
      const unitMap = new Map<string, { key: string; ws: string; machines: MachineNode[] }>();
      for (const m of macList) {
        if (assignedMachineIds.has(mKey(m))) continue;
        const ws = getMWs(m) || mKey(m);
        const cat = getMCat(m);
        const uKey = `${ws}__${cat}`;
        let u = unitMap.get(uKey);
        if (!u) {
          u = { key: uKey, ws, machines: [] };
          unitMap.set(uKey, u);
        }
        u.machines.push(m);
      }
      return Array.from(unitMap.values());
    };

    const assignWholeWorkstations = (
      candidateMachines: MachineNode[],
      candidateSlots: PlanSlot[],
      maxTier: 4 | 6 | 8,
      seedEmptyOnly: boolean,
      sameLineBonus: boolean
    ) => {
      let progressed = true;
      while (progressed) {
        progressed = false;
        const units = buildWorkstationUnits(candidateMachines);
        if (units.length === 0) break;

        const allSlotsNow = Array.from(activeSlotsMap.values());
        let bestUnit: { ws: string; machines: MachineNode[] } | null = null;
        let bestSlot: PlanSlot | null = null;
        let bestScore = Infinity;

        for (const u of units) {
          const uCentroid = getCentroid(u.machines);
          for (const s of candidateSlots) {
            if (seedEmptyOnly && s.machines.length > 0) continue;
            if (!canSlotAcceptCount(s, u.machines.length, maxTier, allSlotsNow)) continue;

            // Cluster compatibility check for every machine in this WS unit
            const tempMacs = [...s.machines];
            let allCompat = true;
            for (const m of u.machines) {
              if (!isCompatibleWithMachines(m, tempMacs, s.cqiNum)) {
                allCompat = false;
                break;
              }
              tempMacs.push(m);
            }
            if (!allCompat) continue;

            let sumDist = 0;
            let sumBonus = 0;
            let crossLinePen = 0;
            for (const m of u.machines) {
              sumDist += distMC(m, s.cqiNum);
              sumBonus += getLocalLearnedBonus(m, s.cqiNum, sameLineBonus);
              if (!sameLineBonus && getMLine(m) !== s.line) crossLinePen += 8;
            }
            const avgDist = sumDist / u.machines.length;
            const avgBonus = sumBonus / u.machines.length;
            const avgCross = crossLinePen / u.machines.length;

            const alreadyHasWs = s.machines.some((em) => getMWs(em) === u.ws);
            const wsCohesionBonus = alreadyHasWs ? 4.5 : 0;

            let neighborPenalty = 0;
            if (s.machines.length > 0 && !alreadyHasWs) {
              const sCentroid = getCentroid(s.machines);
              const interWsDist = distPts(uCentroid, sCentroid);
              let minOrderGap = 99;
              for (const em of s.machines) {
                const ew = getMWs(em);
                if (ew) {
                  const g = getWsOrderGap(u.ws, ew);
                  if (g < minOrderGap) minOrderGap = g;
                }
              }
              if (minOrderGap < 99) {
                neighborPenalty = interWsDist * 1.45 + Math.max(0, minOrderGap - 1) * 2.5;
              } else {
                neighborPenalty = interWsDist * 1.45;
              }
            }

            const sizeBias = s.machines.length === 0 ? -u.machines.length * 1.15 : -u.machines.length * 0.45;
            const loadTie = s.machines.length * 0.08;
            const score = avgDist + avgCross + neighborPenalty - avgBonus - wsCohesionBonus + sizeBias + loadTie;
            if (score < bestScore) {
              bestScore = score;
              bestUnit = u;
              bestSlot = s;
            }
          }
        }

        if (bestUnit && bestSlot) {
          for (const m of bestUnit.machines) assignMachineToSlot(m, bestSlot);
          progressed = true;
        }
      }
    };

    const assignNearestPairs = (
      candidateMachines: MachineNode[],
      candidateSlots: PlanSlot[],
      maxTier: 4 | 6 | 8,
      sameLineBonus: boolean
    ) => {
      let progressed = true;
      while (progressed) {
        progressed = false;
        const allSlotsNow = Array.from(activeSlotsMap.values());
        let bestMachine: MachineNode | null = null;
        let bestSlot: PlanSlot | null = null;
        let bestScore = Infinity;

        const openSlots = candidateSlots.filter((s) => canSlotAcceptCount(s, 1, maxTier, allSlotsNow));
        if (openSlots.length === 0) break;

        for (const m of candidateMachines) {
          if (assignedMachineIds.has(mKey(m))) continue;
          const mWs = getMWs(m);
          const mLine = getMLine(m);
          for (const s of openSlots) {
            if (!isCompatibleWithMachines(m, s.machines, s.cqiNum)) continue;
            const dist = distMC(m, s.cqiNum);
            const bonus = getLocalLearnedBonus(m, s.cqiNum, sameLineBonus);
            const crossPen = !sameLineBonus && mLine !== s.line ? 8 : 0;
            const sameWsBonus = mWs && s.machines.some((em) => getMWs(em) === mWs) ? 4.2 : 0;

            let neighborPenalty = 0;
            if (s.machines.length > 0 && sameWsBonus === 0 && mWs) {
              const sCentroid = getCentroid(s.machines);
              let minOrderGap = 99;
              for (const em of s.machines) {
                const ew = getMWs(em);
                if (ew) {
                  const g = getWsOrderGap(mWs, ew);
                  if (g < minOrderGap) minOrderGap = g;
                }
              }
              neighborPenalty =
                distPts(getMCoords(m), sCentroid) * 0.95 +
                (minOrderGap < 99 ? Math.max(0, minOrderGap - 1) * 1.8 : 0);
            }

            const score = dist + crossPen + neighborPenalty - bonus - sameWsBonus + s.machines.length * 0.08;
            if (score < bestScore) {
              bestScore = score;
              bestMachine = m;
              bestSlot = s;
            }
          }
        }

        if (bestMachine && bestSlot) {
          assignMachineToSlot(bestMachine, bestSlot);
          progressed = true;
        }
      }
    };

    // 3A. Pick optimal medoid CQIs per line (balanced across G1 & G2)
    regularLines.forEach((ln) => {
      const d = lineData.get(ln)!;
      if (d.machines.length === 0 || d.quota <= 0 || d.readyCqis.length === 0) return;

      let chosenLineCqis: number[] = [];
      if (d.quota >= d.readyCqis.length) {
        chosenLineCqis = [...d.readyCqis];
      } else {
        const { q1: qG1, q2: qG2 } = getBestLineGroupSplit(d);
        const unusedLinePool = new Set(d.readyCqis);
        const pickedG1: number[] = [];
        const pickedG2: number[] = [];
        const coverTarget = 4;

        const scoreGroupCandidate = (groupMachines: MachineNode[], picked: number[], cNum: number): number => {
          if (groupMachines.length === 0) return -Infinity;
          const curBestDists = groupMachines.map((m) =>
            picked.length === 0 ? 30 : Math.min(...picked.map((p) => distMC(m, p)))
          );
          const gains = groupMachines
            .map((m, idx) => {
              const newD = distMC(m, cNum) - getLocalLearnedBonus(m, cNum, true);
              return Math.max(0, curBestDists[idx] - newD);
            })
            .sort((a, b) => b - a);
          const coverCount = Math.min(coverTarget, gains.length);
          let sumGain = 0;
          for (let i = 0; i < coverCount; i++) sumGain += gains[i];
          for (let i = coverCount; i < gains.length; i++) sumGain += gains[i] * 0.2;
          return sumGain;
        };

        while (pickedG1.length < qG1 || pickedG2.length < qG2) {
          if (unusedLinePool.size === 0) break;
          let bestPick: { group: 'G1' | 'G2'; cNum: number; score: number } | null = null;
          unusedLinePool.forEach((cNum) => {
            if (pickedG1.length < qG1) {
              const sc = scoreGroupCandidate(d.g1, pickedG1, cNum);
              if (!bestPick || sc > bestPick.score) bestPick = { group: 'G1', cNum, score: sc };
            }
            if (pickedG2.length < qG2) {
              const sc = scoreGroupCandidate(d.g2, pickedG2, cNum);
              if (!bestPick || sc > bestPick.score) bestPick = { group: 'G2', cNum, score: sc };
            }
          });
          if (!bestPick) break;
          const chosen = bestPick as { group: 'G1' | 'G2'; cNum: number; score: number };
          unusedLinePool.delete(chosen.cNum);
          if (chosen.group === 'G1') pickedG1.push(chosen.cNum);
          else pickedG2.push(chosen.cNum);
        }

        chosenLineCqis = [...pickedG1, ...pickedG2];
      }

      chosenLineCqis.forEach((cNum) => getOrCreateSlot(cNum));
    });

    // 3B. CRITICAL: Pack ALL regular lines up to primary cap (4) FIRST so no single line steals global support budget!
    regularLines.forEach((ln) => {
      const d = lineData.get(ln)!;
      const lineSlots = Array.from(activeSlotsMap.values()).filter((s) => s.line === ln);
      if (lineSlots.length === 0 || d.machines.length === 0) return;
      // Seed each empty CQI with 1 nearest whole WS first
      assignWholeWorkstations(d.machines, lineSlots, 4, true, true);
      // Pack remaining whole WS up to 4
      assignWholeWorkstations(d.machines, lineSlots, 4, false, true);
    });

    // Fill leftover same-line machines up to 4 (cohesive WS-first)
    regularLines.forEach((ln) => {
      const d = lineData.get(ln)!;
      const lineSlots = Array.from(activeSlotsMap.values()).filter((s) => s.line === ln);
      if (lineSlots.length === 0 || d.machines.length === 0) return;
      assignNearestPairs(d.machines, lineSlots, 4, true);
    });

    // 3C. GLOBAL Support-Expanded Same-Line Packing (<= 6, then <= 8):
    // Compete ALL regular lines fairly by distance & WS cohesion (no LINE A -> B -> C starvation bias!)
    const assignGlobalSameLineTier = (tier: 6 | 8) => {
      const allRegularSlots = Array.from(activeSlotsMap.values()).filter((s) => s.cqiNum !== 19 && s.cqiNum !== 24);
      // Pass 1: Whole workstations onto same-line slots with lowest score
      let progressed = true;
      while (progressed) {
        progressed = false;
        const allSlotsNow = Array.from(activeSlotsMap.values());
        let bestUnit: { ws: string; machines: MachineNode[] } | null = null;
        let bestSlot: PlanSlot | null = null;
        let bestScore = Infinity;

        for (const ln of regularLines) {
          const lineMacs = runningMachines.filter((m) => !assignedMachineIds.has(mKey(m)) && getMLine(m) === ln);
          if (lineMacs.length === 0) continue;
          const lineSlots = allRegularSlots.filter((s) => s.line === ln);
          if (lineSlots.length === 0) continue;

          const units = buildWorkstationUnits(lineMacs);
          for (const u of units) {
            const uCentroid = getCentroid(u.machines);
            for (const s of lineSlots) {
              if (!canSlotAcceptCount(s, u.machines.length, tier, allSlotsNow)) continue;
              const tempMacs = [...s.machines];
              let ok = true;
              for (const m of u.machines) {
                if (!isCompatibleWithMachines(m, tempMacs, s.cqiNum)) {
                  ok = false;
                  break;
                }
                tempMacs.push(m);
              }
              if (!ok) continue;

              let sumDist = 0;
              let sumBonus = 0;
              for (const m of u.machines) {
                const d = distMC(m, s.cqiNum);
                sumDist += d + d * d * 0.035;
                sumBonus += getLocalLearnedBonus(m, s.cqiNum, true);
              }
              const avgDist = sumDist / u.machines.length;
              const avgBonus = sumBonus / u.machines.length;
              const alreadyHasWs = s.machines.some((em) => getMWs(em) === u.ws);
              const wsCohesion = alreadyHasWs ? 5.0 : 0;

              let neighborPen = 0;
              if (s.machines.length > 0 && !alreadyHasWs) {
                const sCent = getCentroid(s.machines);
                let minGap = 99;
                for (const em of s.machines) {
                  const ew = getMWs(em);
                  if (ew) {
                    const g = getWsOrderGap(u.ws, ew);
                    if (g < minGap) minGap = g;
                  }
                }
                neighborPen =
                  distPts(uCentroid, sCent) * 1.45 +
                  (minGap < 99 ? Math.max(0, minGap - 1) * 2.5 : 0);
              }

              const sc = avgDist + neighborPen - avgBonus - wsCohesion - u.machines.length * 0.4 + s.machines.length * 0.08;
              if (sc < bestScore) {
                bestScore = sc;
                bestUnit = u;
                bestSlot = s;
              }
            }
          }
        }

        if (bestUnit && bestSlot) {
          for (const m of bestUnit.machines) assignMachineToSlot(m, bestSlot);
          progressed = true;
        }
      }

      // Pass 2: Remaining single same-line machines globally competing by distance & same-WS cohesion
      progressed = true;
      while (progressed) {
        progressed = false;
        const allSlotsNow = Array.from(activeSlotsMap.values());
        let bestMachine: MachineNode | null = null;
        let bestSlot: PlanSlot | null = null;
        let bestScore = Infinity;

        for (const m of runningMachines) {
          if (assignedMachineIds.has(mKey(m))) continue;
          const mLine = getMLine(m);
          if (mLine === 'LINE OT' || mLine === 'LINE WW') continue;
          const mWs = getMWs(m);
          for (const s of allRegularSlots) {
            if (s.line !== mLine) continue;
            if (!canSlotAcceptCount(s, 1, tier, allSlotsNow)) continue;
            if (!isCompatibleWithMachines(m, s.machines, s.cqiNum)) continue;

            const d = distMC(m, s.cqiNum);
            const effD = d + d * d * 0.035;
            const bonus = getLocalLearnedBonus(m, s.cqiNum, true);
            const sameWs = mWs && s.machines.some((em) => getMWs(em) === mWs) ? 5.2 : 0;
            let neighborPen = 0;
            if (s.machines.length > 0 && sameWs === 0 && mWs) {
              const sCent = getCentroid(s.machines);
              let minGap = 99;
              for (const em of s.machines) {
                const ew = getMWs(em);
                if (ew) {
                  const g = getWsOrderGap(mWs, ew);
                  if (g < minGap) minGap = g;
                }
              }
              neighborPen =
                distPts(getMCoords(m), sCent) * 0.95 +
                (minGap < 99 ? Math.max(0, minGap - 1) * 1.9 : 0);
            }
            const sc = effD + neighborPen - bonus - sameWs + s.machines.length * 0.08;
            if (sc < bestScore) {
              bestScore = sc;
              bestMachine = m;
              bestSlot = s;
            }
          }
        }

        if (bestMachine && bestSlot) {
          assignMachineToSlot(bestMachine, bestSlot);
          progressed = true;
        }
      }
    };

    if (allowedSlotsAt6 > 0) assignGlobalSameLineTier(6);
    if (allowedSlotsAt8 > 0) assignGlobalSameLineTier(8);

    // 4. Open unused CQIs if machines STILL remain unassigned OR extra Core quota can split heavy/multi-WS slots
    if (activeSlotsMap.size < targetCqiCount) {
      const unused = Array.from(readyCqiMap.keys()).filter((n) => !activeSlotsMap.has(n));
      while (activeSlotsMap.size < targetCqiCount && unused.length > 0) {
        const unassignedNow = runningMachines.filter((m) => !assignedMachineIds.has(mKey(m)));
        if (unassignedNow.length > 0) {
          let bestIdx = -1;
          let bestScore = Infinity;
          unused.forEach((cNum, idx) => {
            if (cNum === 19 || cNum === 24) return;
            const cLine = getCLine(cNum);
            for (const m of unassignedNow) {
              if (!isCompatibleWithMachines(m, [], cNum)) continue;
              const sameLinePen = getMLine(m) === cLine ? 0 : 12;
              const sc = distMC(m, cNum) + sameLinePen;
              if (sc < bestScore) {
                bestScore = sc;
                bestIdx = idx;
              }
            }
          });
          if (bestIdx < 0) break;
          const nextNum = unused.splice(bestIdx, 1)[0];
          const slot = getOrCreateSlot(nextNum);
          assignWholeWorkstations(unassignedNow, [slot], 4, false, false);
          assignNearestPairs(unassignedNow, [slot], 4, false);
          if (allowedSlotsAt6 > 0 && unassignedNow.some((m) => !assignedMachineIds.has(mKey(m)))) {
            assignWholeWorkstations(unassignedNow, [slot], 6, false, false);
            assignNearestPairs(unassignedNow, [slot], 6, false);
          }
          if (allowedSlotsAt8 > 0 && unassignedNow.some((m) => !assignedMachineIds.has(mKey(m)))) {
            assignWholeWorkstations(unassignedNow, [slot], 8, false, false);
            assignNearestPairs(unassignedNow, [slot], 8, false);
          }
        } else {
          // Extra Core quota: split multi-WS or overloaded slots onto same-line unused CQIs
          let bestSplit: {
            sourceSlot: PlanSlot;
            unusedIdx: number;
            cNum: number;
            score: number;
            movedMachines: MachineNode[];
          } | null = null;

          const splittableSlots = Array.from(activeSlotsMap.values()).filter(
            (s) => s.cqiNum !== 19 && s.cqiNum !== 24 && s.machines.length > 2
          );

          for (const s of splittableSlots) {
            const wsGroups = new Map<string, MachineNode[]>();
            for (const m of s.machines) {
              const ws = getMWs(m) || mKey(m);
              if (!wsGroups.has(ws)) wsGroups.set(ws, []);
              wsGroups.get(ws)!.push(m);
            }
            if (wsGroups.size <= 1 && s.machines.length <= 4) continue;

            for (let uIdx = 0; uIdx < unused.length; uIdx++) {
              const cNum = unused[uIdx];
              if (cNum === 19 || cNum === 24) continue;
              if (s.line !== getCLine(cNum)) continue;

              let movedCandidate: MachineNode[] = [];
              if (wsGroups.size >= 2) {
                const rankedWs = Array.from(wsGroups.entries())
                  .map(([ws, macs]) => ({
                    ws,
                    macs,
                    allCompat: isBundleCompatibleWithCqi(macs, cNum),
                    avgDist: macs.reduce((sum, m) => sum + distMC(m, cNum), 0) / macs.length,
                  }))
                  .filter((w) => w.allCompat)
                  .sort((a, b) => a.avgDist - b.avgDist);

                const maxMoveTarget = Math.max(1, Math.floor(s.machines.length / 2));
                for (const candidateWs of rankedWs) {
                  if (s.machines.length - (movedCandidate.length + candidateWs.macs.length) < 1) continue;
                  if (movedCandidate.length === 0 || movedCandidate.length + candidateWs.macs.length <= maxMoveTarget + 1) {
                    movedCandidate = movedCandidate.concat(candidateWs.macs);
                    if (movedCandidate.length >= maxMoveTarget) break;
                  }
                }
              } else {
                const splitCount = Math.floor(s.machines.length / 2);
                movedCandidate = [...s.machines]
                  .filter((m) => isCompatibleWithMachines(m, [], cNum))
                  .sort((a, b) => distMC(a, cNum) - distMC(b, cNum))
                  .slice(0, splitCount);
              }

              if (movedCandidate.length === 0) continue;
              const avgDist = movedCandidate.reduce((sum, m) => sum + distMC(m, cNum), 0) / movedCandidate.length;
              const wholeWsBonus = wsGroups.size >= 2 ? -25 : 0;
              const heavyPriority = s.machines.length > 4 ? -30 : 0;
              const sc = wholeWsBonus + heavyPriority + avgDist - s.machines.length * 0.5;
              if (!bestSplit || sc < bestSplit.score) {
                bestSplit = { sourceSlot: s, unusedIdx: uIdx, cNum, score: sc, movedMachines: movedCandidate };
              }
            }
          }

          if (!bestSplit) break;
          unused.splice(bestSplit.unusedIdx, 1);
          const newSlot = getOrCreateSlot(bestSplit.cNum);
          const movedSet = new Set(bestSplit.movedMachines);
          bestSplit.sourceSlot.machines = bestSplit.sourceSlot.machines.filter((m) => !movedSet.has(m));
          newSlot.machines.push(...bestSplit.movedMachines);
          refreshWorkstations(bestSplit.sourceSlot);
          refreshWorkstations(newSlot);
        }
      }
    }

    // 5. Cross-line overflow: whole WS first, then nearest cohesive pairs across tiers 4 -> 6 -> 8
    const allActiveSlots = Array.from(activeSlotsMap.values());
    const remainingPool = runningMachines.filter((m) => !assignedMachineIds.has(mKey(m)));
    if (remainingPool.length > 0) {
      assignWholeWorkstations(remainingPool, allActiveSlots, 4, false, false);
      assignNearestPairs(remainingPool, allActiveSlots, 4, false);
      if (allowedSlotsAt6 > 0 && remainingPool.some((m) => !assignedMachineIds.has(mKey(m)))) {
        assignWholeWorkstations(remainingPool, allActiveSlots, 6, false, false);
        assignNearestPairs(remainingPool, allActiveSlots, 6, false);
      }
      if (allowedSlotsAt8 > 0 && remainingPool.some((m) => !assignedMachineIds.has(mKey(m)))) {
        assignWholeWorkstations(remainingPool, allActiveSlots, 8, false, false);
        assignNearestPairs(remainingPool, allActiveSlots, 8, false);
      }
    }

    // 6. SMART UNASSIGNED RECOVERY (1-hop ejection chain for tricky G1/G2 bottlenecks!)
    const tryEjectionChainRecovery = () => {
      const regularSlots = Array.from(activeSlotsMap.values()).filter((s) => s.cqiNum !== 19 && s.cqiNum !== 24);
      let recovered = true;
      let guard = 0;
      while (recovered && guard < 25) {
        recovered = false;
        guard++;
        const unassigned = runningMachines.filter((m) => !assignedMachineIds.has(mKey(m)));
        if (unassigned.length === 0) break;

        // First try direct insert into any open compatible slot
        for (const m of unassigned) {
          let bestSlot: PlanSlot | null = null;
          let bestDist = Infinity;
          for (const s of regularSlots) {
            if (!canSlotAcceptCount(s, 1, 8, Array.from(activeSlotsMap.values()))) continue;
            if (!isCompatibleWithMachines(m, s.machines, s.cqiNum)) continue;
            const d = distMC(m, s.cqiNum) + (getMLine(m) !== s.line ? 8 : 0);
            if (d < bestDist) {
              bestDist = d;
              bestSlot = s;
            }
          }
          if (bestSlot) {
            assignMachineToSlot(m, bestSlot);
            refreshWorkstations(bestSlot);
            recovered = true;
            break;
          }
        }
        if (recovered) continue;

        // 1-hop ejection: move a compatible machine X from full slot A to open slot B, then put unassigned M into A!
        const allSlotsList = Array.from(activeSlotsMap.values());
        for (const m of unassigned) {
          let done = false;
          for (const slotA of regularSlots) {
            if (slotA.machines.length === 0) continue;
            for (let idx = slotA.machines.length - 1; idx >= 0; idx--) {
              const x = slotA.machines[idx];
              const aRest = slotA.machines.filter((_, i) => i !== idx);
              if (!isCompatibleWithMachines(m, aRest, slotA.cqiNum)) continue;

              let bestB: PlanSlot | null = null;
              let bestBDist = Infinity;
              for (const slotB of regularSlots) {
                if (slotB === slotA) continue;
                if (!canSlotAcceptCount(slotB, 1, 8, allSlotsList)) continue;
                if (!isCompatibleWithMachines(x, slotB.machines, slotB.cqiNum)) continue;
                const d = distMC(x, slotB.cqiNum) + (getMLine(x) !== slotB.line ? 8 : 0);
                if (d < bestBDist) {
                  bestBDist = d;
                  bestB = slotB;
                }
              }
              if (bestB) {
                slotA.machines.splice(idx, 1, m);
                bestB.machines.push(x);
                assignedMachineIds.add(mKey(m));
                refreshWorkstations(slotA);
                refreshWorkstations(bestB);
                recovered = true;
                done = true;
                break;
              }
            }
            if (done) break;
          }
          if (done) break;
        }
      }
    };
    tryEjectionChainRecovery();

    // 7. GLOBAL MULTI-PASS DETERMINISTIC OPTIMIZER (runs after ALL allocation & recovery passes!)
    const slotObjective = (s: PlanSlot): number => {
      const macs = s.machines;
      if (macs.length === 0) return 0;
      let distSum = 0;
      let learnedBonus = 0;
      let crossPen = 0;
      const wsSet = new Set<string>();
      for (const m of macs) {
        const d = distMC(m, s.cqiNum);
        // Mild quadratic penalty cuts extreme walking outliers (like maxDist=20 -> closer tables!)
        distSum += d + d * d * 0.04;
        learnedBonus += getLocalLearnedBonus(m, s.cqiNum, true);
        if (getMLine(m) !== s.line) crossPen += 9.5;
        const ws = getMWs(m);
        if (ws) wsSet.add(ws);
      }

      let wsSpanPen = 0;
      if (wsSet.size >= 2) {
        const orders = Array.from(wsSet)
          .map((w) => LINE_WS_ORDER_MAP[w])
          .filter((o) => o !== undefined);
        if (orders.length >= 2) {
          const span = Math.max(...orders) - Math.min(...orders);
          wsSpanPen += Math.max(0, span - (wsSet.size - 1)) * 4.2;
        }
        const cent = getCentroid(macs);
        let spread = 0;
        for (const m of macs) spread += distPts(getMCoords(m), cent);
        wsSpanPen += spread * 0.75;
      }

      return distSum + crossPen + wsSpanPen - learnedBonus;
    };

    const sharedWsPenalty = (s1: PlanSlot, s2: PlanSlot): number => {
      const ws1 = new Set<string>();
      for (const m of s1.machines) {
        const w = getMWs(m);
        if (w) ws1.add(w);
      }
      let shared = 0;
      const seen = new Set<string>();
      for (const m of s2.machines) {
        const w = getMWs(m);
        if (w && ws1.has(w) && !seen.has(w)) {
          seen.add(w);
          shared++;
        }
      }
      // Strong penalty keeps whole workstations intact inside a single CQI whenever physically possible
      return shared * 18.0;
    };

    const loadBalancePenalty = (lenA: number, lenB: number): number => {
      const diff = Math.abs(lenA - lenB);
      return diff <= 1 ? 0 : (diff - 1) * 1.4;
    };

    const regularActiveSlots = () =>
      Array.from(activeSlotsMap.values()).filter((s) => s.cqiNum !== 19 && s.cqiNum !== 24 && s.machines.length > 0);

    const runSlotTableSwapsAndRelocations = () => {
      // Whole-Slot CQI Table Swap (eliminates crossovers like CQI 3<->4, CQI 12<->20, CQI 14<->21!)
      let improved = true;
      let guard = 0;
      while (improved && guard < 15) {
        improved = false;
        guard++;
        const slots = regularActiveSlots();
        for (let i = 0; i < slots.length; i++) {
          for (let j = i + 1; j < slots.length; j++) {
            const s1 = slots[i];
            const s2 = slots[j];
            if (!isBundleCompatibleWithCqi(s2.machines, s1.cqiNum)) continue;
            if (!isBundleCompatibleWithCqi(s1.machines, s2.cqiNum)) continue;

            const curScore = slotObjective(s1) + slotObjective(s2);
            const tmp1 = s1.machines;
            const tmp2 = s2.machines;
            s1.machines = tmp2;
            s2.machines = tmp1;
            const newScore = slotObjective(s1) + slotObjective(s2);

            if (newScore + 0.15 < curScore) {
              refreshWorkstations(s1);
              refreshWorkstations(s2);
              improved = true;
            } else {
              s1.machines = tmp1;
              s2.machines = tmp2;
            }
          }
        }
      }

      // Relocate an active regular slot onto a closer UNUSED same-line ready CQI
      improved = true;
      guard = 0;
      while (improved && guard < 10) {
        improved = false;
        guard++;
        const slots = regularActiveSlots();
        const unusedReady = Array.from(readyCqiMap.keys()).filter(
          (n) => n !== 19 && n !== 24 && !activeSlotsMap.has(n)
        );
        for (const s of slots) {
          const curScore = slotObjective(s);
          let bestCNum: number | null = null;
          let bestNewScore = curScore;

          for (const cNum of unusedReady) {
            if (getCLine(cNum) !== s.line) continue;
            if (!isBundleCompatibleWithCqi(s.machines, cNum)) continue;
            const probe: PlanSlot = {
              ...s,
              cqiNum: cNum,
              id: `CQI-${cNum}`,
              name: readyCqiMap.get(cNum)?.name || `CQI ${cNum}`,
              row: getCCoords(cNum).row,
              col: getCCoords(cNum).col,
              line: getCLine(cNum),
            };
            const newScore = slotObjective(probe);
            if (newScore + 0.25 < bestNewScore) {
              bestNewScore = newScore;
              bestCNum = cNum;
            }
          }

          if (bestCNum !== null) {
            const oldNum = s.cqiNum;
            const newSlot = createSlot(bestCNum);
            newSlot.machines = s.machines;
            refreshWorkstations(newSlot);
            activeSlotsMap.delete(oldNum);
            activeSlotsMap.set(bestCNum, newSlot);
            improved = true;
            break;
          }
        }
      }
    };

    // Pass 7A: Initial table swaps & relocations
    runSlotTableSwapsAndRelocations();

    // Pass 7B: Whole-Workstation Relocate & Swap between active regular slots
    {
      let improved = true;
      let guard = 0;
      while (improved && guard < 20) {
        improved = false;
        guard++;
        const slots = regularActiveSlots();

        // 7B-1: Relocate whole WS from s1 -> s2
        for (let i = 0; i < slots.length && !improved; i++) {
          for (let j = 0; j < slots.length && !improved; j++) {
            if (i === j) continue;
            const s1 = slots[i];
            const s2 = slots[j];
            if (s1.machines.length <= 1) continue;

            const wsKeys = Array.from(new Set(s1.machines.map((m) => getMWs(m)).filter(Boolean)));
            for (const w of wsKeys) {
              const wMacs = s1.machines.filter((m) => getMWs(m) === w);
              const s1Rest = s1.machines.filter((m) => getMWs(m) !== w);
              if (s1Rest.length === 0) continue;

              const tempDest = [...s2.machines];
              let ok = true;
              for (const m of wMacs) {
                if (!isCompatibleWithMachines(m, tempDest, s2.cqiNum)) {
                  ok = false;
                  break;
                }
                tempDest.push(m);
              }
              if (!ok) continue;

              const curTotal =
                slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2) + loadBalancePenalty(s1.machines.length, s2.machines.length);

              const old1 = s1.machines;
              const old2 = s2.machines;
              s1.machines = s1Rest;
              s2.machines = tempDest;
              if (!isCapacityBudgetValid(Array.from(activeSlotsMap.values()))) {
                s1.machines = old1;
                s2.machines = old2;
                continue;
              }

              const newTotal =
                slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2) + loadBalancePenalty(s1.machines.length, s2.machines.length);
              if (newTotal + 0.15 < curTotal) {
                refreshWorkstations(s1);
                refreshWorkstations(s2);
                improved = true;
                break;
              } else {
                s1.machines = old1;
                s2.machines = old2;
              }
            }
          }
        }

        // 7B-2: Swap whole WS between s1 <-> s2
        for (let i = 0; i < slots.length && !improved; i++) {
          for (let j = i + 1; j < slots.length && !improved; j++) {
            const s1 = slots[i];
            const s2 = slots[j];
            const ws1Keys = Array.from(new Set(s1.machines.map((m) => getMWs(m)).filter(Boolean)));
            const ws2Keys = Array.from(new Set(s2.machines.map((m) => getMWs(m)).filter(Boolean)));

            for (const w1 of ws1Keys) {
              const w1Macs = s1.machines.filter((m) => getMWs(m) === w1);
              const s1Rest = s1.machines.filter((m) => getMWs(m) !== w1);
              for (const w2 of ws2Keys) {
                if (w1 === w2) continue;
                const w2Macs = s2.machines.filter((m) => getMWs(m) === w2);
                const s2Rest = s2.machines.filter((m) => getMWs(m) !== w2);

                const newS1Macs = [...s1Rest, ...w2Macs];
                const newS2Macs = [...s2Rest, ...w1Macs];
                if (!isBundleCompatibleWithCqi(newS1Macs, s1.cqiNum) || !isBundleCompatibleWithCqi(newS2Macs, s2.cqiNum)) {
                  continue;
                }

                const curTotal =
                  slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2) + loadBalancePenalty(s1.machines.length, s2.machines.length);
                const old1 = s1.machines;
                const old2 = s2.machines;
                s1.machines = newS1Macs;
                s2.machines = newS2Macs;
                if (!isCapacityBudgetValid(Array.from(activeSlotsMap.values()))) {
                  s1.machines = old1;
                  s2.machines = old2;
                  continue;
                }
                const newTotal =
                  slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2) + loadBalancePenalty(s1.machines.length, s2.machines.length);
                if (newTotal + 0.15 < curTotal) {
                  refreshWorkstations(s1);
                  refreshWorkstations(s2);
                  improved = true;
                  break;
                } else {
                  s1.machines = old1;
                  s2.machines = old2;
                }
              }
              if (improved) break;
            }
          }
        }
      }
    }

    // Pass 7C: Single-Machine Relocate & 2-Opt Swap (properly updates curScore, protects whole WS cohesion)
    {
      let improved = true;
      let guard = 0;
      while (improved && guard < 20) {
        improved = false;
        guard++;
        const slots = regularActiveSlots();

        // 7C-1: Single-machine relocate
        for (let i = 0; i < slots.length && !improved; i++) {
          for (let j = 0; j < slots.length && !improved; j++) {
            if (i === j) continue;
            const s1 = slots[i];
            const s2 = slots[j];
            if (s1.machines.length <= 1) continue;

            for (let a = 0; a < s1.machines.length; a++) {
              const m = s1.machines[a];
              if (!isCompatibleWithMachines(m, s2.machines, s2.cqiNum)) continue;

              const curTotal =
                slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2) + loadBalancePenalty(s1.machines.length, s2.machines.length);
              const old1 = s1.machines;
              const old2 = s2.machines;
              s1.machines = old1.filter((_, idx) => idx !== a);
              s2.machines = [...old2, m];

              if (!isCapacityBudgetValid(Array.from(activeSlotsMap.values()))) {
                s1.machines = old1;
                s2.machines = old2;
                continue;
              }
              const newTotal =
                slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2) + loadBalancePenalty(s1.machines.length, s2.machines.length);
              if (newTotal + 0.1 < curTotal) {
                refreshWorkstations(s1);
                refreshWorkstations(s2);
                improved = true;
                break;
              } else {
                s1.machines = old1;
                s2.machines = old2;
              }
            }
          }
        }

        // 7C-2: Single-machine 2-opt swap (with proper curScore update!)
        for (let i = 0; i < slots.length; i++) {
          for (let j = i + 1; j < slots.length; j++) {
            const s1 = slots[i];
            const s2 = slots[j];
            let curScore = slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2);

            for (let a = 0; a < s1.machines.length; a++) {
              for (let b = 0; b < s2.machines.length; b++) {
                const m1 = s1.machines[a];
                const m2 = s2.machines[b];
                const s1Rest = s1.machines.filter((_, idx) => idx !== a);
                const s2Rest = s2.machines.filter((_, idx) => idx !== b);
                if (
                  !isCompatibleWithMachines(m2, s1Rest, s1.cqiNum) ||
                  !isCompatibleWithMachines(m1, s2Rest, s2.cqiNum)
                ) {
                  continue;
                }

                const old1 = s1.machines;
                const old2 = s2.machines;
                s1.machines = [...s1Rest, m2];
                s2.machines = [...s2Rest, m1];
                const newScore = slotObjective(s1) + slotObjective(s2) + sharedWsPenalty(s1, s2);
                if (newScore + 0.1 < curScore) {
                  curScore = newScore;
                  refreshWorkstations(s1);
                  refreshWorkstations(s2);
                  improved = true;
                } else {
                  s1.machines = old1;
                  s2.machines = old2;
                }
              }
            }
          }
        }
      }
    }

    // Pass 7D: Final table swap & relocation pass after WS/machine refinements settle
    runSlotTableSwapsAndRelocations();

    // 8. SMART Safety Hard-Cap: eject the FARTHEST / least-cohesive machines first & try re-inserting before unassigning
    const regularSlotsSorted = Array.from(activeSlotsMap.values())
      .filter((s) => s.cqiNum !== 19 && s.cqiNum !== 24)
      .sort((a, b) => b.machines.length - a.machines.length);

    const ejectedPool: MachineNode[] = [];
    regularSlotsSorted.forEach((s, idx) => {
      const cap = idx < allowedSlotsAt8 ? 8 : idx < allowedSlotsAt6 ? 6 : 4;
      if (s.machines.length > cap) {
        const wsCounts = new Map<string, number>();
        for (const m of s.machines) {
          const w = getMWs(m);
          if (w) wsCounts.set(w, (wsCounts.get(w) || 0) + 1);
        }
        // Keep cohesive & closest machines; eject farthest / singleton WS machines first
        const ranked = [...s.machines].sort((a, b) => {
          const scoreA = distMC(a, s.cqiNum) + (getMLine(a) !== s.line ? 10 : 0) - ((wsCounts.get(getMWs(a)) || 0) > 1 ? 1.5 : 0);
          const scoreB = distMC(b, s.cqiNum) + (getMLine(b) !== s.line ? 10 : 0) - ((wsCounts.get(getMWs(b)) || 0) > 1 ? 1.5 : 0);
          return scoreA - scoreB;
        });
        s.machines = ranked.slice(0, cap);
        const overflow = ranked.slice(cap);
        overflow.forEach((m) => {
          assignedMachineIds.delete(mKey(m));
          ejectedPool.push(m);
        });
        refreshWorkstations(s);
      }
    });

    const s19 = activeSlotsMap.get(19);
    if (s19 && s19.machines.length > 2) {
      const overflow = s19.machines.splice(2);
      overflow.forEach((m) => {
        assignedMachineIds.delete(mKey(m));
        ejectedPool.push(m);
      });
      refreshWorkstations(s19);
    }

    if (ejectedPool.length > 0) {
      tryEjectionChainRecovery();
    }

    const unassignedMachines = runningMachines.filter((m) => !assignedMachineIds.has(mKey(m)));
    const activePlan = Array.from(activeSlotsMap.values()).filter((s) => {
      if (s.machines.length > 0) return true;
      if (s.cqiNum === 19 && otNum > 0) return true;
      if (s.cqiNum === 24 && wwNum > 0) return true;
      return false;
    });

    rule.assignManpower(activePlan, config);
    activePlan.forEach((s) => refreshWorkstations(s));
    activePlan.sort((a, b) => {
      const pA = LINE_SORT_PRIORITY[a.line] || 9;
      const pB = LINE_SORT_PRIORITY[b.line] || 9;
      return pA !== pB ? pA - pB : a.cqiNum - b.cqiNum;
    });

    return { slots: activePlan, unassignedMachines };
  },
};
