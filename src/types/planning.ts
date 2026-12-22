export interface GridPos {
  row: number;
  col: number;
}

export interface MachineNode {
  id: string;
  name: string;
  line: string;
  status: 'ON' | 'OFF' | string;
  cluster?: string;
  ws?: string;
  workstation?: string;
  running?: boolean;
  position?: GridPos;
  row?: number;
  col?: number;
}

export interface CqiNode {
  id: string;
  name: string;
  line?: string;
  status: 'ON' | 'OFF' | string;
  ws?: string;
  position?: GridPos;
  row?: number;
  col?: number;
}

export interface LabelNode {
  id: string;
  name: string;
  row: number;
  col: number;
  colSpan?: number;
  rowSpan?: number;
  type?: 'title' | 'box' | string;
}

export interface LineBoxNode {
  id: string;
  name: string;
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface MapLayoutData {
  machines: MachineNode[];
  cqis: CqiNode[];
  labels: LabelNode[];
  lines: LineBoxNode[];
}

export interface ManpowerPerson {
  id?: string;
  name: string;
  cqi_priority?: string;
  job_priority?: string;
  status?: string;
}

export interface ManpowerRosterStrings {
  core: string[];
  ot: string[];
  ww: string[];
  nonCore: string[];
  qcPassed: string[];
}

export interface PlanSlot {
  id: string;
  name: string;
  cqiNum: number;
  cqi: CqiNode;
  row: number;
  col: number;
  line: string;
  machines: MachineNode[];
  core: number;
  coreNames: string[];
  nonCore: string[];
  longshift: string[];
  supportPersonnel?: string[];
  workstations: string[];
  machineColAssignments?: Record<string, number>;
  totalMachines?: number;
}

export interface SpecialAssignments {
  qcPassed: string[];
  milStd: string;
  supportFg: string;
}

export interface ActivePlanning {
  slots: PlanSlot[];
  unassignedMachines: MachineNode[];
  date: string;
  shift: number;
  mode: string;
  qcPassed: string[];
  milStd: string;
  supportFg: string;
  nclsCount: number;
  timestamp: number;
  isFromHistory?: boolean;
  historyFile?: string;
  machineIdsHash?: string;
  cqiIdsHash?: string;
}

export interface PlanningRecord {
  id: string;
  userId: string;
  fileName: string;
  date: string;
  shift: number;
  mode: string;
  totalCqi: number;
  totalMachinesRunning: number;
  totalCore: number;
  totalNonCore: number;
  totalLongshift: number;
  specialAssignments: {
    qcPassed: string;
    milStd: string;
    supportFg: string;
  };
  slots: Array<{
    no: number;
    cqi: string;
    cqiNum: number;
    cqi_line: string;
    core: string[];
    non_core: string[];
    longshift: string[];
    total_manpower: number;
    total_machines: number;
    machines: string[];
    machineIds: string[];
    machines_formatted: string;
    machineColAssignments: Record<string, number>;
  }>;
  unassignedMachines: Array<{
    id: string;
    name: string;
    line: string;
    cluster: string;
    ws: string;
  }>;
  textOutput: string;
  syncedToSheetAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiLearningEntry {
  id: string;
  userId: string;
  shift?: number;
  lastDate?: string;
  machineId: string;
  machineName: string;
  cqiNum: number;
  cqiName: string;
  weight: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterMapLineBox {
  id: string;
  name: string;
  row: number;
  col: number;
  width: number;
  height: number;
  borderColor?: string;
  textColor?: string;
}

export interface MasterMapDoc {
  masterId: 'map';
  machines: (MachineNode & { qtytimbang?: number })[];
  cqis: (CqiNode & { priority?: string[] })[];
  labels: LabelNode[];
  lines: MasterMapLineBox[];
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterManpowerDoc {
  masterId: 'manpower';
  core: ManpowerPerson[];
  nonCore: ManpowerPerson[];
  longShift: ManpowerPerson[];
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterManpowerCoreDoc {
  masterId: 'manpower_core';
  core: ManpowerPerson[];
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterManpowerNonCoreDoc {
  masterId: 'manpower_non_core';
  nonCore: ManpowerPerson[];
  longShift: ManpowerPerson[];
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterAiLearningEntry {
  machineId: string;
  machineName: string;
  ws?: string;
  cqiNum: number;
  cqiName: string;
  shift?: number;
  weight: number;
}

export interface MasterAiLearningDoc {
  masterId: 'ai_learning';
  priorityRule: string;
  maxCoreMachines: number;
  maxWithNonCore: number;
  entries: MasterAiLearningEntry[];
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserManpowerCoreDoc {
  userId: string;
  category: 'core';
  core: string[];
  ot: string[];
  ww: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserManpowerNonCoreDoc {
  userId: string;
  category: 'non_core';
  nonCore: string[];
  qcPassed: string[];
  nclsCount: number;
  milStd: string;
  supportFg: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserManpowerRosterDoc {
  userId: string;
  category: 'roster';
  core: ManpowerPerson[];
  nonCore: ManpowerPerson[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type UserRole = 'Admin' | 'Pengawas' | 'Tamu';

export interface UserProfile {
  userId: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  migratedLocalHistory: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceState {
  userId: string;
  machinesStatus: Record<string, 'ON' | 'OFF'>;
  cqisStatus: Record<string, 'ON' | 'OFF'>;
  customMapNodes: Record<string, unknown>;
  manpower: ManpowerRosterStrings;
  nclsCount: number;
  milStd: string;
  supportFg: string;
  selectedDate: string;
  selectedShift: number;
  hasActivePlanning: boolean;
  activePlanning: Record<string, unknown>;
  masterSpreadsheetId: string;
  masterSpreadsheetUrl: string;
  masterSpreadsheetTitle: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccessRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AccessRequestRecord {
  userId: string;
  email: string;
  displayName: string;
  provider: 'password' | 'google.com';
  role: 'Pengawas';
  status: AccessRequestStatus;
  reviewedBy: string;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

