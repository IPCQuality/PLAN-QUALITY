import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BrainAI,
  formatIndonesianDate,
  resolveCanonicalPerson,
  rule,
} from '../engine/brain';
import {
  ActivePlanning,
  AiLearningEntry,
  CqiNode,
  MachineNode,
  ManpowerPerson,
  ManpowerRosterStrings,
  PlanSlot,
} from '../types/planning';
import { formatPlanSheetName } from '../utils/excelExport';
import { syncModalScrollLockFromDom } from '../utils/scrollLock';
import { FullMapData } from './LiveMapView';

export interface MasterManpowerData {
  core: ManpowerPerson[];
  nonCore: ManpowerPerson[];
  longShift: ManpowerPerson[];
}

interface ConfigWorkspaceViewProps {
  mapData: FullMapData;
  masterManpower: MasterManpowerData;
  personalManpower?: { core: ManpowerPerson[]; nonCore: ManpowerPerson[] };
  manpower: ManpowerRosterStrings;
  nclsCount: number;
  milStd: string;
  supportFg: string;
  selectedDate: string;
  selectedShift: number;
  activePlanning: ActivePlanning | null;
  aiLearningEntries?: AiLearningEntry[];
  onUpdateManpowerState: (patch: {
    manpower?: ManpowerRosterStrings;
    nclsCount?: number;
    milStd?: string;
    supportFg?: string;
    selectedDate?: string;
    selectedShift?: number;
  }) => void;
  onAddMasterManpower?: (type: 'core' | 'nonCore', person: ManpowerPerson) => void;
  onRemovePersonalManpower?: (type: 'core' | 'nonCore', personName: string) => void;
  onUpdateActivePlanning: (next: ActivePlanning | null) => void;
  onEnableCqiOnMap: (cqi: CqiNode) => void;
  onValidateAndSavePlan: (
    plan: ActivePlanning,
    textOutput: string
  ) => Promise<void>;
  onGoToMap: () => void;
}

interface RichPersonItem {
  id: string;
  name: string;
  cqi_priority: string;
  job_priority: string;
}

interface DragPayload {
  type: 'machine' | 'workstation' | 'person';
  slotIdx: number;
  machineId?: string;
  wsKey?: string;
  machineCount?: number;
  personType?: 'coreNames' | 'nonCore' | 'longshift';
  personName?: string;
  personIdx?: number;
}

interface PlanSnapshot {
  slots: PlanSlot[];
  unassignedMachines: MachineNode[];
}

function itemHasJobPriority(item: ManpowerPerson | RichPersonItem, target: string): boolean {
  if (!item || !item.job_priority) return false;
  const raw = String(item.job_priority).toLowerCase();
  const cleanTarget = target.toLowerCase().replace(/[^a-z0-9]/g, '');
  const tokens = raw
    .split(/[,;|/ ]+/)
    .map((t) => t.trim().toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  return tokens.some((t) => {
    if (cleanTarget === 'qcpassed') return t === 'qc' || t === 'qcpassed' || t === 'qcpass';
    if (cleanTarget === 'milstd') return t === 'mil' || t === 'milstd' || t === 'milstandard';
    if (cleanTarget === 'supportfg') return t === 'support' || t === 'supportfg' || t === 'fg';
    return t === cleanTarget;
  });
}

function resolveRichPerson(
  name: string,
  role: 'core' | 'nonCore',
  idx: number,
  master: MasterManpowerData,
  customMetaMap: Record<string, RichPersonItem>
): RichPersonItem {
  const clean = name.trim();
  const lower = clean.toLowerCase();
  if (customMetaMap[lower]) return { ...customMetaMap[lower], name: clean };

  const allMaster = [...(master.core || []), ...(master.nonCore || [])];
  const masterFound = allMaster.find(
    (m) => (m.name || '').trim().toLowerCase() === lower
  );
  if (masterFound) {
    return {
      id: masterFound.id || (role === 'core' ? `C${idx + 1}` : `NC${idx + 1}`),
      name: masterFound.name || clean,
      cqi_priority: masterFound.cqi_priority || '',
      job_priority: masterFound.job_priority || '',
    };
  }

  const canon = resolveCanonicalPerson(clean);
  if (canon) {
    return {
      id: canon.id,
      name: canon.name,
      cqi_priority: canon.cqi_priority || '',
      job_priority: canon.job_priority || '',
    };
  }

  return {
    id: `${role === 'core' ? 'C' : 'NC'}${idx + 1}`,
    name: clean,
    cqi_priority: '',
    job_priority: '',
  };
}

function parseSortableId(idStr: string, fallbackName: string) {
  const cleanId = (idStr || '').trim();
  if (!cleanId) return { prefix: 'ZZZ', num: 999999, raw: fallbackName.toLowerCase() };
  const match = cleanId.match(/^([A-Za-z]+)(\d+)$/);
  if (match) {
    return {
      prefix: match[1].toUpperCase(),
      num: parseInt(match[2], 10),
      raw: cleanId,
    };
  }
  return {
    prefix: cleanId.replace(/\d+/g, '').toUpperCase() || 'ID',
    num: parseInt(cleanId.replace(/\D+/g, '') || '9999', 10),
    raw: cleanId,
  };
}

function groupMachinesByWs(machines: MachineNode[]): Record<string, MachineNode[]> {
  const map: Record<string, MachineNode[]> = {};
  (machines || []).forEach((m) => {
    const ws = (rule.getWorkstationKey(m) || 'UMUM').toUpperCase();
    if (!map[ws]) map[ws] = [];
    map[ws].push(m);
  });
  return map;
}

function cloneSlots(slots: PlanSlot[]): PlanSlot[] {
  return JSON.parse(JSON.stringify(slots || []));
}

function cloneMachines(machines: MachineNode[]): MachineNode[] {
  return JSON.parse(JSON.stringify(machines || []));
}

function isRunningMachine(m: MachineNode): boolean {
  return String(m.status || '').toUpperCase() === 'RUNNING';
}

function isReadyCqi(c: CqiNode): boolean {
  return String(c.status || '').toUpperCase() === 'READY';
}

export const ConfigWorkspaceView: React.FC<ConfigWorkspaceViewProps> = ({
  mapData,
  masterManpower,
  personalManpower,
  manpower,
  nclsCount,
  milStd,
  supportFg,
  selectedDate,
  selectedShift,
  activePlanning,
  onUpdateManpowerState,
  onAddMasterManpower,
  onRemovePersonalManpower,
  onUpdateActivePlanning,
  onEnableCqiOnMap,
  onValidateAndSavePlan,
  onGoToMap,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [customMetaMap, setCustomMetaMap] = useState<Record<string, RichPersonItem>>({});

  // Board / Drag / Undo-Redo states
  const [undoStack, setUndoStack] = useState<PlanSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<PlanSnapshot[]>([]);
  const [draggedItem, setDraggedItem] = useState<DragPayload | null>(null);
  const [selectedMoveItem, setSelectedMoveItem] = useState<DragPayload | null>(null);
  const [dragOverCardIdx, setDragOverCardIdx] = useState<number | null>(null);
  const [dragOverZoneKey, setDragOverZoneKey] = useState<string | null>(null);
  const [swapTargetKey, setSwapTargetKey] = useState<string | null>(null);
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);
  const [activeMpTab, setActiveMpTab] = useState<'core_otww' | 'noncore' | 'special'>('core_otww');
  const [highlightedCqiNum, setHighlightedCqiNum] = useState<number | null>(null);

  // Modals
  const [addMpModalOpen, setAddMpModalOpen] = useState(false);
  const [addMpType, setAddMpType] = useState<'core' | 'nonCore'>('core');
  const [addMpError, setAddMpError] = useState('');
  const [addMpNotice, setAddMpNotice] = useState('');
  const [mpInputId, setMpInputId] = useState('');
  const [mpInputName, setMpInputName] = useState('');
  const [mpInputCqiPrio, setMpInputCqiPrio] = useState('');
  const [mpInputJobPrio, setMpInputJobPrio] = useState('');
  const [masterSearch, setMasterSearch] = useState('');

  const [overflowModalOpen, setOverflowModalOpen] = useState(false);
  const [emptyCoreWarningOpen, setEmptyCoreWarningOpen] = useState(false);
  const [unassignedWarningOpen, setUnassignedWarningOpen] = useState(false);
  const [planResetModalOpen, setPlanResetModalOpen] = useState(false);
  const [pendingResetAction, setPendingResetAction] = useState<(() => void) | null>(null);

  const [addCqiModalOpen, setAddCqiModalOpen] = useState(false);
  const [selectedAddCqiId, setSelectedAddCqiId] = useState('');

  // Step 3 Output Text (editable by operator before Validate/WA)
  const [textOutput, setTextOutput] = useState('');
  const [textDirty, setTextDirty] = useState(false);
  const [savingValidation, setSavingValidation] = useState(false);
  const [validationSaved, setValidationSaved] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [excelExportModalOpen, setExcelExportModalOpen] = useState(false);
  const [excelExportFeedback, setExcelExportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const appendExcelInputRef = useRef<HTMLInputElement | null>(null);

  const runningMachines = useMemo(
    () => mapData.machines.filter(isRunningMachine),
    [mapData.machines]
  );
  const readyCqis = useMemo(
    () => mapData.cqis.filter(isReadyCqi),
    [mapData.cqis]
  );

  // Rich resolved lists
  const coreItems = useMemo(
    () =>
      (manpower.core || []).map((n, i) =>
        resolveRichPerson(n, 'core', i, masterManpower, customMetaMap)
      ),
    [manpower.core, masterManpower, customMetaMap]
  );
  const otItems = useMemo(
    () =>
      (manpower.ot || []).map((n, i) =>
        resolveRichPerson(n, 'core', i, masterManpower, customMetaMap)
      ),
    [manpower.ot, masterManpower, customMetaMap]
  );
  const wwItems = useMemo(
    () =>
      (manpower.ww || []).map((n, i) =>
        resolveRichPerson(n, 'core', i, masterManpower, customMetaMap)
      ),
    [manpower.ww, masterManpower, customMetaMap]
  );
  const nonCoreItems = useMemo(
    () =>
      (manpower.nonCore || []).map((n, i) =>
        resolveRichPerson(n, 'nonCore', i, masterManpower, customMetaMap)
      ),
    [manpower.nonCore, masterManpower, customMetaMap]
  );

  const manpowerCapacityReport = useMemo(() => {
    return BrainAI.calculateManpowerCapacity(runningMachines, readyCqis, {
      coreNames: manpower.core,
      otNames: manpower.ot,
      wwNames: manpower.ww,
      nonCoreNames: manpower.nonCore,
      longshift: nclsCount,
    });
  }, [
    runningMachines,
    readyCqis,
    manpower.core,
    manpower.ot,
    manpower.ww,
    manpower.nonCore,
    nclsCount,
  ]);

  // Assigned names helper (include Core, OT, WW, Non-Core, QC, Mil-Std, Support FG)
  const getAssignedNamesSet = useCallback(
    (exclude?: { milStd?: boolean; supportFg?: boolean; excludeQcIdx?: number }) => {
      const set = new Set<string>();
      (manpower.core || []).forEach((n) => n.trim() && set.add(n.trim().toLowerCase()));
      (manpower.ot || []).forEach((n) => n.trim() && set.add(n.trim().toLowerCase()));
      (manpower.ww || []).forEach((n) => n.trim() && set.add(n.trim().toLowerCase()));
      (manpower.nonCore || []).forEach((n) => n.trim() && set.add(n.trim().toLowerCase()));
      (manpower.qcPassed || []).forEach((n, idx) => {
        if (exclude?.excludeQcIdx !== undefined && exclude.excludeQcIdx === idx) return;
        if (n.trim()) set.add(n.trim().toLowerCase());
      });
      if (!exclude?.milStd && milStd.trim()) set.add(milStd.trim().toLowerCase());
      if (!exclude?.supportFg && supportFg.trim()) set.add(supportFg.trim().toLowerCase());
      return set;
    },
    [
      manpower.core,
      manpower.ot,
      manpower.ww,
      manpower.nonCore,
      manpower.qcPassed,
      milStd,
      supportFg,
    ]
  );

  // Candidates for QC Passed, Mil-Std, Support FG (strictly derived from active user's manpower)
  const qcCandidates = useMemo(() => {
    const map = new Map<string, RichPersonItem>();
    const scanTagged = (item: ManpowerPerson | RichPersonItem) => {
      const name = String(item.name || '').trim();
      if (!name) return;
      if (itemHasJobPriority(item, 'qc-passed') && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), {
          id: item.id || '',
          name,
          cqi_priority: item.cqi_priority || '',
          job_priority: item.job_priority || 'qc-passed',
        });
      }
    };
    (masterManpower.nonCore || []).forEach(scanTagged);
    (masterManpower.core || []).forEach(scanTagged);
    nonCoreItems.forEach(scanTagged);
    coreItems.forEach(scanTagged);
    if (map.size === 0) {
      const scanFallback = (item: ManpowerPerson | RichPersonItem) => {
        const name = String(item.name || '').trim();
        if (!name || map.has(name.toLowerCase())) return;
        map.set(name.toLowerCase(), {
          id: item.id || '',
          name,
          cqi_priority: item.cqi_priority || '',
          job_priority: item.job_priority || '',
        });
      };
      (masterManpower.nonCore || []).forEach(scanFallback);
      nonCoreItems.forEach(scanFallback);
    }
    return Array.from(map.values());
  }, [masterManpower, nonCoreItems, coreItems]);

  const milStdCandidates = useMemo(() => {
    const map = new Map<string, RichPersonItem>();
    const scan = (item: ManpowerPerson | RichPersonItem) => {
      const name = String(item.name || '').trim();
      if (!name) return;
      if (!map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), {
          id: item.id || '',
          name,
          cqi_priority: item.cqi_priority || '',
          job_priority: item.job_priority || '',
        });
      }
    };
    (masterManpower.nonCore || []).filter((i) => itemHasJobPriority(i, 'milstd')).forEach(scan);
    nonCoreItems.filter((i) => itemHasJobPriority(i, 'milstd')).forEach(scan);
    (masterManpower.nonCore || []).forEach(scan);
    nonCoreItems.forEach(scan);
    return Array.from(map.values());
  }, [masterManpower, nonCoreItems]);

  const supportFgCandidates = useMemo(() => {
    const map = new Map<string, RichPersonItem>();
    const scanTagged = (item: ManpowerPerson | RichPersonItem) => {
      const name = String(item.name || '').trim();
      if (!name) return;
      if (itemHasJobPriority(item, 'supportfg') && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), {
          id: item.id || '',
          name,
          cqi_priority: item.cqi_priority || '',
          job_priority: item.job_priority || 'supportfg',
        });
      }
    };
    (masterManpower.nonCore || []).forEach(scanTagged);
    nonCoreItems.forEach(scanTagged);
    if (map.size === 0) {
      const scanFallback = (item: ManpowerPerson | RichPersonItem) => {
        const name = String(item.name || '').trim();
        if (!name || map.has(name.toLowerCase())) return;
        map.set(name.toLowerCase(), {
          id: item.id || '',
          name,
          cqi_priority: item.cqi_priority || '',
          job_priority: item.job_priority || '',
        });
      };
      (masterManpower.nonCore || []).forEach(scanFallback);
      nonCoreItems.forEach(scanFallback);
    }
    return Array.from(map.values());
  }, [masterManpower, nonCoreItems]);

  // Helper: sync manpower/special assignments to existing activePlanning in real-time (fixes Shift 2 desync)
  const syncManpowerWithPlan = useCallback(
    (
      nextMp: ManpowerRosterStrings,
      nextLs: number,
      nextMil: string,
      nextFg: string,
      nextDate = selectedDate,
      nextShift = selectedShift,
      reallocateSlots = false
    ) => {
      onUpdateManpowerState({
        manpower: nextMp,
        nclsCount: nextLs,
        milStd: nextMil,
        supportFg: nextFg,
        selectedDate: nextDate,
        selectedShift: nextShift,
      });

      if (!activePlanning || !activePlanning.slots || activePlanning.slots.length === 0) {
        return;
      }

      const clonedSlots = cloneSlots(activePlanning.slots);
      if (reallocateSlots) {
        clonedSlots.forEach((s) => {
          s.coreNames = [];
          s.core = 0;
          s.nonCore = [];
          s.longshift = [];
          s.supportPersonnel = [];
        });
        rule.assignManpower(clonedSlots, {
          coreNames: nextMp.core,
          otNames: nextMp.ot,
          wwNames: nextMp.ww,
          nonCoreNames: nextMp.nonCore,
          longshift: nextLs,
        });
      }

      const updatedPlan: ActivePlanning = {
        ...activePlanning,
        slots: clonedSlots,
        qcPassed: nextMp.qcPassed.map((q) => q.trim()).filter(Boolean),
        milStd: nextMil,
        supportFg: nextFg,
        nclsCount: nextLs,
        date: nextDate,
        shift: nextShift,
        timestamp: Date.now(),
      };
      onUpdateActivePlanning(updatedPlan);
      setTextDirty(false);
    },
    [
      activePlanning,
      onUpdateActivePlanning,
      onUpdateManpowerState,
      selectedDate,
      selectedShift,
    ]
  );

  // Recompute text output whenever activePlanning / date / shift / special fields change
  useEffect(() => {
    if (!activePlanning || !activePlanning.slots || activePlanning.slots.length === 0) {
      return;
    }
    if (!textDirty) {
      const formatted = BrainAI.formatText(activePlanning.slots, {
        date: selectedDate,
        shift: selectedShift,
        qcPassed: manpower.qcPassed,
        milStd,
        supportFg,
        allRunning: runningMachines,
      });
      setTextOutput(formatted);
    }
  }, [
    activePlanning,
    selectedDate,
    selectedShift,
    manpower.qcPassed,
    milStd,
    supportFg,
    runningMachines,
    textDirty,
  ]);

  // Compute remaining / unassigned manpower in current plan
  const unassignedManpower = useMemo(() => {
    if (!activePlanning || !activePlanning.slots) {
      return { core: [] as string[], nonCore: [] as string[], longshift: [] as string[] };
    }
    const usedCore = new Set<string>();
    const usedNonCore = new Set<string>();
    let usedLsCount = 0;

    activePlanning.slots.forEach((s) => {
      (s.coreNames || []).forEach((n) => n && usedCore.add(n.trim().toLowerCase()));
      (s.nonCore || []).forEach((n) => {
        if (n && !rule.isLongshiftToken(n)) usedNonCore.add(n.trim().toLowerCase());
      });
      usedLsCount += (s.longshift || []).length;
    });

    const corePool = [...(manpower.core || []), ...(manpower.ot || []), ...(manpower.ww || [])].filter(Boolean);
    const sisaCore = corePool.filter((c) => !usedCore.has(c.trim().toLowerCase()));
    const sisaNonCore = (manpower.nonCore || []).filter(
      (nc) => nc.trim() && !usedNonCore.has(nc.trim().toLowerCase())
    );
    const sisaLsCount = Math.max(0, nclsCount - usedLsCount);
    const sisaLongshift = Array.from({ length: sisaLsCount }, () => '(LS)');
    return { core: sisaCore, nonCore: sisaNonCore, longshift: sisaLongshift };
  }, [activePlanning, manpower, nclsCount]);

  const unassignedMachines = activePlanning?.unassignedMachines || [];
  const totalSisaMp =
    unassignedManpower.core.length +
    unassignedManpower.nonCore.length +
    unassignedManpower.longshift.length;

  const totalActiveCore =
    (manpower.core || []).length +
    (manpower.ot || []).length +
    (manpower.ww || []).length;
  const remainingCoreSlots = Math.max(0, 15 - totalActiveCore);
  const isCoreFull = remainingCoreSlots === 0;

  // =============================================
  // Step 1 Manpower Actions
  // =============================================
  const handleShiftList = (type: 'core' | 'nonCore' | 'qcPassed', direction: -1 | 1) => {
    const arr = [...(manpower[type] || [])];
    if (arr.length <= 1) return;
    if (direction === -1) {
      const first = arr.shift()!;
      arr.push(first);
    } else {
      const last = arr.pop()!;
      arr.unshift(last);
    }
    const nextMp = { ...manpower, [type]: arr };
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, type !== 'qcPassed');
  };

  // Auto-normalize manpower core to prevent duplication with OT/WW and cap total at max 15
  useEffect(() => {
    const otList = (manpower.ot || []).map((n) => n.trim()).filter(Boolean);
    const wwList = (manpower.ww || []).map((n) => n.trim()).filter(Boolean);
    const specSet = new Set([...otList.map((s) => s.toLowerCase()), ...wwList.map((s) => s.toLowerCase())]);
    const coreList = (manpower.core || []).map((n) => n.trim()).filter(Boolean);

    const hasDuplicateInCore = coreList.some((n) => specSet.has(n.toLowerCase())) ||
      new Set(coreList.map((n) => n.toLowerCase())).size !== coreList.length;
    const maxAllowedCore = Math.max(0, 15 - otList.length - wwList.length);
    const isOverCap = coreList.length > maxAllowedCore;

    if (hasDuplicateInCore || isOverCap) {
      const deduped = Array.from(new Set(coreList.filter((n) => !specSet.has(n.toLowerCase()))));
      const finalCore = deduped.slice(0, maxAllowedCore);
      const nextMp: ManpowerRosterStrings = {
        ...manpower,
        core: finalCore,
      };
      syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, false);
    }
  }, [
    manpower,
    syncManpowerWithPlan,
    nclsCount,
    milStd,
    supportFg,
    selectedDate,
    selectedShift,
  ]);

  const handleSortListById = (type: 'core' | 'nonCore' | 'qcPassed') => {
    const arr = [...(manpower[type] || [])];
    if (arr.length <= 1) return;
    const role: 'core' | 'nonCore' = type === 'core' ? 'core' : 'nonCore';

    let cleanArr = arr;
    if (type === 'core') {
      const specSet = new Set([
        ...(manpower.ot || []).map((n) => n.trim().toLowerCase()),
        ...(manpower.ww || []).map((n) => n.trim().toLowerCase()),
      ]);
      cleanArr = Array.from(new Set(arr.filter((n) => !specSet.has(n.trim().toLowerCase()))));
      const maxCore = Math.max(0, 15 - (manpower.ot?.length || 0) - (manpower.ww?.length || 0));
      if (cleanArr.length > maxCore) {
        cleanArr = cleanArr.slice(0, maxCore);
      }
    }

    cleanArr.sort((a, b) => {
      const rA = resolveRichPerson(a, role, 0, masterManpower, customMetaMap);
      const rB = resolveRichPerson(b, role, 0, masterManpower, customMetaMap);
      const pA = parseSortableId(rA.id, a);
      const pB = parseSortableId(rB.id, b);
      if (pA.prefix !== pB.prefix) return pA.prefix.localeCompare(pB.prefix);
      if (pA.num !== pB.num) return pA.num - pB.num;
      return pA.raw.localeCompare(pB.raw);
    });
    const nextMp = { ...manpower, [type]: cleanArr };
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, type !== 'qcPassed');
  };

  const handleRemoveManpowerItem = (type: 'core' | 'ot' | 'ww' | 'nonCore', index: number) => {
    const nextMp = { ...manpower };
    const list = [...(nextMp[type] || [])];
    const [removed] = list.splice(index, 1);
    nextMp[type] = list;

    if ((type === 'ot' || type === 'ww') && removed) {
      const lowerRemoved = removed.trim().toLowerCase();
      const alreadyInCore = nextMp.core.some((c) => c.trim().toLowerCase() === lowerRemoved);
      const totalSpec = (nextMp.ot || []).length + (nextMp.ww || []).length;
      const maxCore = Math.max(0, 15 - totalSpec);

      if (!alreadyInCore && nextMp.core.length < maxCore) {
        let nextCore = [...nextMp.core, removed];
        nextCore = Array.from(new Set(nextCore));
        nextCore.sort((a, b) => {
          const rA = resolveRichPerson(a, 'core', 0, masterManpower, customMetaMap);
          const rB = resolveRichPerson(b, 'core', 0, masterManpower, customMetaMap);
          const pA = parseSortableId(rA.id, a);
          const pB = parseSortableId(rB.id, b);
          if (pA.prefix !== pB.prefix) return pA.prefix.localeCompare(pB.prefix);
          if (pA.num !== pB.num) return pA.num - pB.num;
          return pA.raw.localeCompare(pB.raw);
        });
        nextMp.core = nextCore;
      }
    }
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, true);
  };

  const handleRollingOtWw = (type: 'ot' | 'ww') => {
    const otherType = type === 'ot' ? 'ww' : 'ot';
    const currentSpecArr = (manpower[type] || []).map((n) => n.trim()).filter(Boolean);
    const otherSpecArr = (manpower[otherType] || []).map((n) => n.trim()).filter(Boolean);
    const currentSpecPerson = currentSpecArr[0] || '';
    const otherSpecSet = new Set(otherSpecArr.map((n) => n.toLowerCase()));

    // Exclude OT and WW personnel from core candidates to guarantee no duplication
    const cleanCore = (manpower.core || [])
      .map((n) => n.trim())
      .filter(
        (n) => n.length > 0 && !otherSpecSet.has(n.toLowerCase()) && n.toLowerCase() !== currentSpecPerson.toLowerCase()
      );

    const isEligible = (name: string) => {
      const lower = name.trim().toLowerCase();
      const rich = resolveRichPerson(name, 'core', 0, masterManpower, customMetaMap);
      const id = rich.id.toLowerCase();
      const cqiPrio = rich.cqi_priority.toLowerCase();
      if (type === 'ot') {
        return id === 'c14' || id === 'c7' || lower.includes('farhan') || lower.includes('dini') || cqiPrio === 'ot' || cqiPrio === '19';
      }
      return id === 'c9' || id === 'c8' || lower.includes('jiddan') || lower.includes('jidan') || lower.includes('mia') || cqiPrio === 'ww' || cqiPrio === '24';
    };

    const eligibleInCore = cleanCore.filter(isEligible);
    const isOccupied = currentSpecPerson.length > 0;

    if (!isOccupied && eligibleInCore.length === 0) {
      return;
    }

    if (isOccupied && eligibleInCore.length === 0) {
      return;
    }

    let targetCoreIdx = -1;
    const lowerCurrent = currentSpecPerson.toLowerCase();

    if (type === 'ot') {
      const wantFarhan = !lowerCurrent || lowerCurrent.includes('dini');
      const primaryKey = wantFarhan ? 'farhan' : 'dini';
      const secondaryKey = wantFarhan ? 'dini' : 'farhan';
      targetCoreIdx = cleanCore.findIndex((n) => n.toLowerCase().includes(primaryKey));
      if (targetCoreIdx === -1) targetCoreIdx = cleanCore.findIndex((n) => n.toLowerCase().includes(secondaryKey));
      if (targetCoreIdx === -1) targetCoreIdx = cleanCore.findIndex(isEligible);
    } else {
      const wantJiddan = !lowerCurrent || lowerCurrent.includes('mia');
      const primaryKey = wantJiddan ? 'jiddan' : 'mia';
      const secondaryKey = wantJiddan ? 'mia' : 'jiddan';
      targetCoreIdx = cleanCore.findIndex((n) => n.toLowerCase().includes(primaryKey));
      if (targetCoreIdx === -1) targetCoreIdx = cleanCore.findIndex((n) => n.toLowerCase().includes(secondaryKey));
      if (targetCoreIdx === -1) targetCoreIdx = cleanCore.findIndex(isEligible);
    }

    if (targetCoreIdx === -1) {
      return;
    }

    const candidateFromCore = cleanCore[targetCoreIdx];
    let nextCore: string[] = [];
    const nextSpec: string[] = [candidateFromCore];

    if (isOccupied) {
      // SWAP: candidateFromCore takes special role, currentSpecPerson takes candidate's place in Core
      nextCore = [...cleanCore];
      nextCore[targetCoreIdx] = currentSpecPerson;
    } else {
      // Assign empty: candidateFromCore moves from Core to special role
      nextCore = cleanCore.filter((_, idx) => idx !== targetCoreIdx);
    }

    // Filter out anyone currently in OT or WW to prevent any duplication
    const newSpecSet = new Set([
      ...nextSpec.map((s) => s.toLowerCase()),
      ...otherSpecArr.map((s) => s.toLowerCase()),
    ]);
    nextCore = Array.from(new Set(nextCore.filter((n) => n && !newSpecSet.has(n.toLowerCase()))));

    // Cap total Core + OT + WW at max 15 (if all attend, total is 15)
    const maxCoreCount = Math.max(0, 15 - nextSpec.length - otherSpecArr.length);
    if (nextCore.length > maxCoreCount) {
      nextCore = nextCore.slice(0, maxCoreCount);
    }

    nextCore.sort((a, b) => {
      const rA = resolveRichPerson(a, 'core', 0, masterManpower, customMetaMap);
      const rB = resolveRichPerson(b, 'core', 0, masterManpower, customMetaMap);
      const pA = parseSortableId(rA.id, a);
      const pB = parseSortableId(rB.id, b);
      if (pA.prefix !== pB.prefix) return pA.prefix.localeCompare(pB.prefix);
      if (pA.num !== pB.num) return pA.num - pB.num;
      return pA.raw.localeCompare(pB.raw);
    });

    const nextMp: ManpowerRosterStrings = {
      ...manpower,
      core: nextCore,
      [type]: nextSpec,
      [otherType]: otherSpecArr,
    };
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, true);
  };

  // Add Manpower Modal helpers
  const getNextDynamicId = useCallback(
    (type: 'core' | 'nonCore') => {
      const prefix = type === 'nonCore' ? 'NC' : 'C';
      const names =
        type === 'core'
          ? [...(manpower.core || []), ...(manpower.ot || []), ...(manpower.ww || [])]
          : [...(manpower.nonCore || []), ...(manpower.qcPassed || [])];
      const masterList =
        type === 'core' ? masterManpower.core || [] : masterManpower.nonCore || [];

      let maxNum = 0;
      masterList.forEach((m) => {
        const match = String(m.id || '').match(new RegExp(`^${prefix}(\\d+)$`, 'i'));
        if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
      });
      names.forEach((n, idx) => {
        const rich = resolveRichPerson(n, type, idx, masterManpower, customMetaMap);
        const match = rich.id.match(new RegExp(`^${prefix}(\\d+)$`, 'i'));
        if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
      });
      return `${prefix}${maxNum + 1}`;
    },
    [manpower, masterManpower, customMetaMap]
  );

  const unusedMasterList = useMemo(() => {
    // When Core + OT + WW already reaches 15, no rolling/extra Core person should be offered
    if (addMpType === 'core' && isCoreFull) {
      return [];
    }
    const list = addMpType === 'core' ? masterManpower.core || [] : masterManpower.nonCore || [];
    const activeNames = getAssignedNamesSet();
    let unused = list.filter((item) => item.name && !activeNames.has(item.name.trim().toLowerCase()));
    if (masterSearch.trim()) {
      const q = masterSearch.trim().toLowerCase();
      unused = unused.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.id || '').toLowerCase().includes(q)
      );
    }
    return unused;
  }, [addMpType, isCoreFull, masterManpower, getAssignedNamesSet, masterSearch]);

  const personalMpList = useMemo(
    () => (addMpType === 'core' ? personalManpower?.core || [] : personalManpower?.nonCore || []),
    [personalManpower, addMpType]
  );

  const personalNamesSet = useMemo(
    () =>
      new Set(
        personalMpList.map((item) => (item.name || '').trim().toLowerCase()).filter(Boolean)
      ),
    [personalMpList]
  );

  const openAddManpowerModal = (type: 'core' | 'nonCore') => {
    setAddMpType(type);
    setAddMpError('');
    setAddMpNotice('');
    setMpInputId(getNextDynamicId(type));
    setMpInputName('');
    setMpInputCqiPrio('');
    setMpInputJobPrio('');
    setMasterSearch('');
    setAddMpModalOpen(true);
  };

  const handleSubmitAddManpower = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = mpInputName.trim();
    if (!cleanName) {
      setAddMpNotice('');
      setAddMpError('Mohon masukkan nama personil terlebih dahulu.');
      return;
    }
    const assigned = getAssignedNamesSet();
    if (assigned.has(cleanName.toLowerCase())) {
      setAddMpNotice('');
      setAddMpError(`${cleanName} sudah terdaftar aktif pada shift ini.`);
      return;
    }
    setAddMpError('');
    const resolvedId = mpInputId.trim() || getNextDynamicId(addMpType);
    const rich: RichPersonItem = {
      id: resolvedId,
      name: cleanName,
      cqi_priority: mpInputCqiPrio.trim(),
      job_priority: mpInputJobPrio.trim(),
    };
    setCustomMetaMap((prev) => ({ ...prev, [cleanName.toLowerCase()]: rich }));
    // Always persist to the active Pengawas/user account so their custom manpower list is saved
    onAddMasterManpower?.(addMpType, rich);

    if (addMpType === 'core' && isCoreFull) {
      const prefix = 'C';
      const idMatch = resolvedId.match(/^C(\d+)$/i);
      const nextNum = idMatch ? parseInt(idMatch[1], 10) + 1 : null;
      setMpInputName('');
      setMpInputCqiPrio('');
      setMpInputJobPrio('');
      setMpInputId(nextNum ? `${prefix}${nextNum}` : getNextDynamicId('core'));
      setAddMpNotice(
        `${cleanName} tersimpan di daftar manpower akun Anda (slot Core shift aktif penuh 15/15).`
      );
      return;
    }

    setAddMpNotice('');
    const existingList = [...(manpower[addMpType] || [])];
    if (!existingList.some((x) => x.trim().toLowerCase() === cleanName.toLowerCase())) {
      existingList.push(cleanName);
    }
    const nextMp = { ...manpower, [addMpType]: existingList };
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, true);
    setAddMpModalOpen(false);
  };

  const handleRestoreAllMaster = () => {
    if (addMpType === 'core' && isCoreFull) {
      setAddMpError('Manpower Core sudah penuh (15/15 termasuk OT & WW).');
      return;
    }
    if (unusedMasterList.length === 0) return;
    const existingList = [...(manpower[addMpType] || [])];
    const assignedSet = getAssignedNamesSet();
    let added = 0;
    for (const item of unusedMasterList) {
      if (addMpType === 'core' && added >= remainingCoreSlots) break;
      const cleanName = item.name.trim();
      if (cleanName && !assignedSet.has(cleanName.toLowerCase())) {
        existingList.push(cleanName);
        assignedSet.add(cleanName.toLowerCase());
        added++;
      }
    }
    if (added > 0) {
      const nextMp = { ...manpower, [addMpType]: existingList };
      syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, true);
      setAddMpModalOpen(false);
    }
  };

  // Tugas Khusus handlers (QC Passed, Mil-Std, Support FG)
  const handleAddQcItem = () => {
    if (manpower.qcPassed.length >= 5) {
      return;
    }
    const assigned = getAssignedNamesSet();
    const available = qcCandidates.find((c) => !assigned.has(c.name.toLowerCase()));
    const nextQc = [...manpower.qcPassed, available ? available.name : ''];
    const nextMp = { ...manpower, qcPassed: nextQc };
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, false);
  };

  const handleChangeQcItem = (idx: number, val: string) => {
    const clean = val.trim();
    const nextQc = [...manpower.qcPassed];
    nextQc[idx] = clean;

    // If person selected for QC was in Mil-Std or Support FG, clear conflict
    let nextMil = milStd;
    if (clean && nextMil && clean.toLowerCase() === nextMil.toLowerCase()) {
      nextMil = '';
    }
    const nextMp = { ...manpower, qcPassed: nextQc };
    syncManpowerWithPlan(nextMp, nclsCount, nextMil, supportFg, selectedDate, selectedShift, false);
  };

  const handleDeleteQcItem = (idx: number) => {
    const nextQc = [...manpower.qcPassed];
    nextQc.splice(idx, 1);
    const nextMp = { ...manpower, qcPassed: nextQc };
    syncManpowerWithPlan(nextMp, nclsCount, milStd, supportFg, selectedDate, selectedShift, false);
  };

  const handleMilStdChange = (val: string) => {
    // IMPORTANT: Keep empty string ("") verbatim! Never fallback to "Yadi"
    const nextMil = val.trim();
    let nextQc = [...manpower.qcPassed];
    if (nextMil) {
      nextQc = nextQc.filter((q) => q.trim().toLowerCase() !== nextMil.toLowerCase());
    }
    const nextMp = { ...manpower, qcPassed: nextQc };
    syncManpowerWithPlan(nextMp, nclsCount, nextMil, supportFg, selectedDate, selectedShift, false);
  };

  const handleSupportFgChange = (val: string) => {
    const nextFg = val.trim();
    syncManpowerWithPlan(manpower, nclsCount, milStd, nextFg, selectedDate, selectedShift, false);
  };

  // =============================================
  // Plan Execution & Step Transitions
  // =============================================
  const executePlan = useCallback(() => {
    if (runningMachines.length === 0) {
      return false;
    }

    if (manpowerCapacityReport.totalCore === 0) {
      setEmptyCoreWarningOpen(true);
      return false;
    }

    const generated = BrainAI.generatePlan(runningMachines, readyCqis, {
      coreNames: manpower.core,
      otNames: manpower.ot,
      wwNames: manpower.ww,
      nonCoreNames: manpower.nonCore,
      longshift: nclsCount,
      shift: selectedShift,
    });

    const newPlan: ActivePlanning = {
      slots: generated.slots,
      unassignedMachines: generated.unassignedMachines,
      date: selectedDate,
      shift: selectedShift,
      mode: 'standard',
      qcPassed: manpower.qcPassed.map((q) => q.trim()).filter(Boolean),
      milStd,
      supportFg,
      nclsCount,
      timestamp: Date.now(),
    };

    setUndoStack([]);
    setRedoStack([]);
    setTextDirty(false);
    setSelectedMoveItem(null);
    onUpdateActivePlanning(newPlan);

    if (generated.unassignedMachines.length > 0) {
      setOverflowModalOpen(true);
    }
    return true;
  }, [
    runningMachines,
    readyCqis,
    manpower,
    nclsCount,
    selectedDate,
    selectedShift,
    milStd,
    supportFg,
    manpowerCapacityReport.totalCore,
    onUpdateActivePlanning,
  ]);

  const handleStep1Next = () => {
    if (manpowerCapacityReport.totalCore === 0) {
      setEmptyCoreWarningOpen(true);
      return;
    }
    if (activePlanning?.slots && activePlanning.slots.length > 0) {
      syncManpowerWithPlan(manpower, nclsCount, milStd, supportFg, selectedDate, selectedShift, true);
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (executePlan()) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleStep2Next = () => {
    if (!activePlanning || activePlanning.slots.length === 0) {
      return;
    }
    if (unassignedMachines.length > 0) {
      setUnassignedWarningOpen(true);
      return;
    }
    setTextDirty(false);
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goToStep = (targetStep: 1 | 2 | 3) => {
    if (targetStep > 1 && (!activePlanning || activePlanning.slots.length === 0)) {
      if (targetStep === 2) {
        handleStep1Next();
      }
      return;
    }
    if (targetStep === 3) {
      setTextDirty(false);
    }
    setStep(targetStep);
    setSelectedMoveItem(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // =============================================
  // Undo / Redo & Plan Mutation
  // =============================================
  const pushUndoSnapshot = useCallback(
    (plan: ActivePlanning) => {
      setUndoStack((prev) => [
        ...prev.slice(-29),
        {
          slots: cloneSlots(plan.slots),
          unassignedMachines: cloneMachines(plan.unassignedMachines),
        },
      ]);
      setRedoStack([]);
    },
    []
  );

  const commitPlanMutation = useCallback(
    (nextSlots: PlanSlot[], nextUnassigned: MachineNode[]) => {
      if (!activePlanning) return;
      // Deduplicate machines across slots & unassigned
      const seen = new Set<string>();
      const cleanSlots = nextSlots.map((slot) => {
        const uniqueMacs: MachineNode[] = [];
        (slot.machines || []).forEach((m) => {
          const key = String(m.id || m.name || '').trim().toUpperCase();
          if (key && !seen.has(key)) {
            seen.add(key);
            uniqueMacs.push(m);
          }
        });
        return {
          ...slot,
          machines: uniqueMacs,
          totalMachines: uniqueMacs.length,
        };
      });
      const cleanUnassigned: MachineNode[] = [];
      (nextUnassigned || []).forEach((m) => {
        const key = String(m.id || m.name || '').trim().toUpperCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          cleanUnassigned.push(m);
        }
      });

      setTextDirty(false);
      onUpdateActivePlanning({
        ...activePlanning,
        slots: cleanSlots,
        unassignedMachines: cleanUnassigned,
        timestamp: Date.now(),
      });
    },
    [activePlanning, onUpdateActivePlanning]
  );

  const handleUndo = useCallback(() => {
    if (!activePlanning || undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setRedoStack((r) => [
      ...r,
      {
        slots: cloneSlots(activePlanning.slots),
        unassignedMachines: cloneMachines(activePlanning.unassignedMachines),
      },
    ]);
    setUndoStack((u) => u.slice(0, -1));
    setSelectedMoveItem(null);
    commitPlanMutation(prevSnap.slots, prevSnap.unassignedMachines);
  }, [activePlanning, undoStack, commitPlanMutation]);

  const handleRedo = useCallback(() => {
    if (!activePlanning || redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    setUndoStack((u) => [
      ...u,
      {
        slots: cloneSlots(activePlanning.slots),
        unassignedMachines: cloneMachines(activePlanning.unassignedMachines),
      },
    ]);
    setRedoStack((r) => r.slice(0, -1));
    setSelectedMoveItem(null);
    commitPlanMutation(nextSnap.slots, nextSnap.unassignedMachines);
  }, [activePlanning, redoStack, commitPlanMutation]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (step !== 2) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, handleUndo, handleRedo]);

  const handleResetBoardClick = () => {
    if (activePlanning?.slots && activePlanning.slots.length > 0) {
      setPendingResetAction(() => () => {
        executePlan();
      });
      setPlanResetModalOpen(true);
    } else {
      executePlan();
    }
  };

  // =============================================
  // Force Fit Unassigned (Overflow Resolution)
  // =============================================
  const handlePaksaMasukCqi = () => {
    if (!activePlanning) return;
    pushUndoSnapshot(activePlanning);
    const nextSlots = cloneSlots(activePlanning.slots);
    const remaining: MachineNode[] = [];

    unassignedMachines.forEach((m) => {
      const candidates = nextSlots
        .filter((s) => {
          const num = rule.getCqiNumber(s);
          const cap = rule.getClusterCapacityRule(s);
          if (num === 19) return rule.isOtMachine(m) && s.machines.length < 2;
          return s.machines.length < cap.absoluteMax && rule.canAddMachineToSlotCluster(m, s);
        })
        .sort((a, b) => a.machines.length - b.machines.length);

      if (candidates.length > 0) {
        candidates[0].machines.push(m);
      } else {
        // Fallback: any slot < 8 except 19 & 24
        const anySlot = nextSlots
          .filter((s) => rule.getCqiNumber(s) !== 19 && rule.getCqiNumber(s) !== 24 && s.machines.length < 8)
          .sort((a, b) => a.machines.length - b.machines.length);
        if (anySlot.length > 0) anySlot[0].machines.push(m);
        else remaining.push(m);
      }
    });

    rule.assignManpower(
      nextSlots.map((s) => ({ ...s, coreNames: [], nonCore: [], longshift: [], core: 0 })),
      {
        coreNames: manpower.core,
        otNames: manpower.ot,
        wwNames: manpower.ww,
        nonCoreNames: manpower.nonCore,
        longshift: nclsCount,
      }
    );

    commitPlanMutation(nextSlots, remaining);
    setOverflowModalOpen(false);
  };

  // =============================================
  // Add / Remove CQI Slot Card
  // =============================================
  const { unusedReadyCqis, unusedOffCqis } = useMemo(() => {
    const usedNums = new Set<number>();
    const usedIds = new Set<string>();
    (activePlanning?.slots || []).forEach((s) => {
      const num = rule.getCqiNumber(s);
      if (num > 0) usedNums.add(num);
      if (s.cqi?.id) usedIds.add(s.cqi.id.toUpperCase());
      if (s.id) usedIds.add(s.id.toUpperCase());
    });
    const isUnused = (c: CqiNode) => {
      const num = rule.getCqiNumber(c);
      if (num > 0 && usedNums.has(num)) return false;
      if (c.id && usedIds.has(c.id.toUpperCase())) return false;
      return true;
    };
    const sortFn = (a: CqiNode, b: CqiNode) => rule.getCqiNumber(a) - rule.getCqiNumber(b);
    return {
      unusedReadyCqis: readyCqis.filter(isUnused).sort(sortFn),
      unusedOffCqis: mapData.cqis.filter((c) => !isReadyCqi(c) && isUnused(c)).sort(sortFn),
    };
  }, [activePlanning, readyCqis, mapData.cqis]);

  const openAddCqiModal = () => {
    if (!activePlanning || activePlanning.slots.length === 0) {
      return;
    }
    const first = unusedReadyCqis[0] || unusedOffCqis[0];
    setSelectedAddCqiId(first ? first.id : '');
    setAddCqiModalOpen(true);
  };

  const confirmAddCqiSlot = () => {
    if (!activePlanning || !selectedAddCqiId) return;
    const found =
      unusedReadyCqis.find((c) => c.id === selectedAddCqiId) ||
      unusedOffCqis.find((c) => c.id === selectedAddCqiId);
    if (!found) return;

    if (!isReadyCqi(found)) {
      onEnableCqiOnMap(found);
    }

    pushUndoSnapshot(activePlanning);
    const cqiNum = rule.getCqiNumber(found);
    const newSlot: PlanSlot = {
      id: found.id || `CQI-${cqiNum}`,
      name: found.name || `CQI ${cqiNum}`,
      cqiNum,
      cqi: { ...found, status: 'READY' },
      row: found.row ?? found.position?.row ?? 5,
      col: found.col ?? found.position?.col ?? 10,
      line: rule.getCqiPrimaryLine(found),
      machines: [],
      core: 0,
      coreNames: [],
      nonCore: [],
      longshift: [],
      supportPersonnel: [],
      workstations: [],
    };
    const nextSlots = [...cloneSlots(activePlanning.slots), newSlot].sort(
      (a, b) => rule.getCqiNumber(a) - rule.getCqiNumber(b)
    );
    commitPlanMutation(nextSlots, cloneMachines(activePlanning.unassignedMachines));
    setAddCqiModalOpen(false);
    setHighlightedCqiNum(cqiNum);
    setTimeout(() => setHighlightedCqiNum(null), 1800);
  };

  const handleRemoveCqiSlot = (slotIdx: number) => {
    if (!activePlanning || !activePlanning.slots[slotIdx]) return;
    pushUndoSnapshot(activePlanning);
    const nextSlots = cloneSlots(activePlanning.slots);
    const [removed] = nextSlots.splice(slotIdx, 1);
    const nextUnassigned = [
      ...cloneMachines(activePlanning.unassignedMachines),
      ...(removed.machines || []),
    ];
    commitPlanMutation(nextSlots, nextUnassigned);
  };

  const handleRemoveMachineToDock = (slotIdx: number, machineId: string) => {
    if (!activePlanning || !activePlanning.slots[slotIdx]) return;
    pushUndoSnapshot(activePlanning);
    const nextSlots = cloneSlots(activePlanning.slots);
    const nextUnassigned = cloneMachines(activePlanning.unassignedMachines);
    const mIdx = nextSlots[slotIdx].machines.findIndex(
      (m) => (m.id || m.name) === machineId
    );
    if (mIdx !== -1) {
      const [mac] = nextSlots[slotIdx].machines.splice(mIdx, 1);
      nextUnassigned.push(mac);
      commitPlanMutation(nextSlots, nextUnassigned);
    }
  };

  // =============================================
  // Drag and Drop Handlers (Machines, WS, Core, Support, Dual-Column)
  // =============================================
  const clearAllDragMarkers = () => {
    setDraggedItem(null);
    setDragOverCardIdx(null);
    setDragOverZoneKey(null);
    setSwapTargetKey(null);
  };

  const isSameMovePayload = (a: DragPayload | null, b: DragPayload): boolean => {
    if (!a || a.type !== b.type || a.slotIdx !== b.slotIdx) return false;
    if (a.type === 'machine') return a.machineId === b.machineId;
    if (a.type === 'workstation') return a.wsKey === b.wsKey;
    return (
      a.personType === b.personType &&
      a.personName === b.personName &&
      a.personIdx === b.personIdx
    );
  };

  const toggleSelectMoveItem = (payload: DragPayload) => {
    setSelectedMoveItem((prev) => (isSameMovePayload(prev, payload) ? null : payload));
  };

  const getSelectedMoveLabel = (p: DragPayload | null): string => {
    if (!p) return '';
    if (p.type === 'machine') return p.machineId || 'Mesin';
    if (p.type === 'workstation') return `LINE ${p.wsKey || ''} (${p.machineCount || 0})`;
    return p.personName || 'Personil';
  };

  const handleDropToCore = (targetSlotIdx: number, payload: DragPayload) => {
    if (!activePlanning) return;
    if (payload.type !== 'person') return;
    const isSrcNonCoreOrLs =
      payload.personType !== 'coreNames' || rule.isLongshiftToken(payload.personName);
    if (isSrcNonCoreOrLs) {
      return;
    }

    const pName = payload.personName || '';
    const srcIdx = payload.slotIdx;
    pushUndoSnapshot(activePlanning);
    const nextSlots = cloneSlots(activePlanning.slots);

    if (srcIdx >= 0 && nextSlots[srcIdx]) {
      nextSlots[srcIdx].coreNames = (nextSlots[srcIdx].coreNames || []).filter(
        (n) => n !== pName
      );
      nextSlots[srcIdx].core = nextSlots[srcIdx].coreNames.length;
    }

    if (targetSlotIdx >= 0 && nextSlots[targetSlotIdx]) {
      if (!nextSlots[targetSlotIdx].coreNames.includes(pName)) {
        nextSlots[targetSlotIdx].coreNames.push(pName);
      }
      nextSlots[targetSlotIdx].core = nextSlots[targetSlotIdx].coreNames.length;
    }

    commitPlanMutation(nextSlots, cloneMachines(activePlanning.unassignedMachines));
  };

  const handleDropToSupport = (
    targetSlotIdx: number,
    colIdx: number,
    payload: DragPayload
  ) => {
    if (!activePlanning || payload.type !== 'person') return;
    if (payload.personType === 'coreNames' && !rule.isLongshiftToken(payload.personName)) {
      handleDropToCore(targetSlotIdx, payload);
      return;
    }

    const pName = payload.personName || '';
    const srcIdx = payload.slotIdx;
    const isLs = rule.isLongshiftToken(pName);
    const nextSlots = cloneSlots(activePlanning.slots);

    const removeSupportFromSlot = (slot: PlanSlot, name: string) => {
      const list = [...rule.getSlotSupportPersonnel(slot)];
      const idx = list.indexOf(name);
      if (idx !== -1) list.splice(idx, 1);
      rule.setSlotSupportPersonnel(slot, list);
    };

    if (targetSlotIdx === -1) {
      if (srcIdx >= 0 && nextSlots[srcIdx]) {
        pushUndoSnapshot(activePlanning);
        removeSupportFromSlot(nextSlots[srcIdx], pName);
        commitPlanMutation(nextSlots, cloneMachines(activePlanning.unassignedMachines));
      }
      return;
    }

    const tgtSlot = nextSlots[targetSlotIdx];
    if (!tgtSlot) return;
    const macCount = (tgtSlot.machines || []).length;
    if (macCount === 0) {
      return;
    }

    const currentSupport = [...rule.getSlotSupportPersonnel(tgtSlot)];
    if (srcIdx === targetSlotIdx) {
      const curIdx = currentSupport.indexOf(pName);
      if (curIdx !== -1 && colIdx >= 0 && colIdx !== curIdx && colIdx < currentSupport.length) {
        pushUndoSnapshot(activePlanning);
        const tmp = currentSupport[curIdx];
        currentSupport[curIdx] = currentSupport[colIdx];
        currentSupport[colIdx] = tmp;
        rule.setSlotSupportPersonnel(tgtSlot, currentSupport);
        commitPlanMutation(nextSlots, cloneMachines(activePlanning.unassignedMachines));
      }
      return;
    }

    const capRule = rule.getClusterCapacityRule(tgtSlot);
    const shortage = rule.getCqiShortage(tgtSlot);
    const hasShortage = Boolean(shortage && shortage.missingSupport > 0);
    const maxAllowed = macCount > capRule.max1Nc ? 2 : 1;

    if (!hasShortage && currentSupport.length >= maxAllowed) {
      const hasLsPlaceholder = currentSupport.some((p) => rule.isLongshiftToken(p));
      if (isLs || !hasLsPlaceholder) {
        return;
      }
    }

    if (!isLs && currentSupport.includes(pName)) {
      return;
    }

    pushUndoSnapshot(activePlanning);
    if (srcIdx >= 0 && nextSlots[srcIdx]) {
      removeSupportFromSlot(nextSlots[srcIdx], pName);
    }

    const lsIdx = currentSupport.findIndex((p) => rule.isLongshiftToken(p));
    if (isLs) {
      if (colIdx >= 0 && colIdx < currentSupport.length) currentSupport[colIdx] = '(LS)';
      else currentSupport.push('(LS)');
    } else if (colIdx >= 0 && colIdx < currentSupport.length) {
      currentSupport[colIdx] = pName;
    } else if (lsIdx !== -1 && (currentSupport.length >= maxAllowed || hasShortage)) {
      currentSupport[lsIdx] = pName;
    } else {
      currentSupport.push(pName);
    }

    rule.setSlotSupportPersonnel(tgtSlot, currentSupport);
    commitPlanMutation(nextSlots, cloneMachines(activePlanning.unassignedMachines));
  };

  const handlePersonPillSwap = (
    targetSlotIdx: number,
    targetType: 'coreNames' | 'nonCore' | 'longshift',
    targetName: string,
    targetIdx: number,
    payload: DragPayload
  ) => {
    if (!activePlanning || payload.type !== 'person') return;
    if (payload.slotIdx === targetSlotIdx && payload.personName === targetName) return;

    const srcIsCore = payload.personType === 'coreNames' && !rule.isLongshiftToken(payload.personName);
    const tgtIsCore = targetType === 'coreNames' && !rule.isLongshiftToken(targetName);

    if (srcIsCore !== tgtIsCore) {
      return;
    }

    pushUndoSnapshot(activePlanning);
    const nextSlots = cloneSlots(activePlanning.slots);
    const srcSlotIdx = payload.slotIdx;
    const srcName = payload.personName || '';
    const srcIdx = payload.personIdx ?? 0;

    if (srcIsCore) {
      if (srcSlotIdx >= 0 && nextSlots[srcSlotIdx]) {
        nextSlots[srcSlotIdx].coreNames = nextSlots[srcSlotIdx].coreNames.filter((n) => n !== srcName);
        if (targetSlotIdx >= 0) nextSlots[srcSlotIdx].coreNames.push(targetName);
        nextSlots[srcSlotIdx].core = nextSlots[srcSlotIdx].coreNames.length;
      }
      if (targetSlotIdx >= 0 && nextSlots[targetSlotIdx]) {
        nextSlots[targetSlotIdx].coreNames = nextSlots[targetSlotIdx].coreNames.filter((n) => n !== targetName);
        nextSlots[targetSlotIdx].coreNames.push(srcName);
        nextSlots[targetSlotIdx].core = nextSlots[targetSlotIdx].coreNames.length;
      }
    } else {
      if (srcSlotIdx >= 0 && targetSlotIdx >= 0) {
        if (srcSlotIdx === targetSlotIdx) {
          const list = [...rule.getSlotSupportPersonnel(nextSlots[srcSlotIdx])];
          const i1 = list.indexOf(srcName) !== -1 ? list.indexOf(srcName) : srcIdx;
          const i2 = list.indexOf(targetName) !== -1 ? list.indexOf(targetName) : targetIdx;
          if (i1 < list.length && i2 < list.length) {
            const tmp = list[i1];
            list[i1] = list[i2];
            list[i2] = tmp;
            rule.setSlotSupportPersonnel(nextSlots[srcSlotIdx], list);
          }
        } else {
          const l1 = [...rule.getSlotSupportPersonnel(nextSlots[srcSlotIdx])];
          const l2 = [...rule.getSlotSupportPersonnel(nextSlots[targetSlotIdx])];
          const i1 = l1.indexOf(srcName) !== -1 ? l1.indexOf(srcName) : srcIdx;
          const i2 = l2.indexOf(targetName) !== -1 ? l2.indexOf(targetName) : targetIdx;
          if (i1 < l1.length && i2 < l2.length) {
            l1[i1] = targetName;
            l2[i2] = srcName;
            rule.setSlotSupportPersonnel(nextSlots[srcSlotIdx], l1);
            rule.setSlotSupportPersonnel(nextSlots[targetSlotIdx], l2);
          }
        }
      } else if (srcSlotIdx === -1 && targetSlotIdx >= 0) {
        const l2 = [...rule.getSlotSupportPersonnel(nextSlots[targetSlotIdx])];
        const i2 = l2.indexOf(targetName) !== -1 ? l2.indexOf(targetName) : targetIdx;
        if (i2 < l2.length) l2[i2] = srcName;
        rule.setSlotSupportPersonnel(nextSlots[targetSlotIdx], l2);
      } else if (srcSlotIdx >= 0 && targetSlotIdx === -1) {
        const l1 = [...rule.getSlotSupportPersonnel(nextSlots[srcSlotIdx])];
        const i1 = l1.indexOf(srcName) !== -1 ? l1.indexOf(srcName) : srcIdx;
        if (i1 < l1.length) l1[i1] = targetName;
        rule.setSlotSupportPersonnel(nextSlots[srcSlotIdx], l1);
      }
    }

    commitPlanMutation(nextSlots, cloneMachines(activePlanning.unassignedMachines));
  };

  const handleDropToBoard = (targetSlotIdx: number, targetColIdx: number, payload: DragPayload) => {
    if (!activePlanning) return;
    if (payload.type === 'person') {
      if (payload.personType === 'coreNames' && !rule.isLongshiftToken(payload.personName)) {
        handleDropToCore(targetSlotIdx, payload);
      } else {
        handleDropToSupport(targetSlotIdx, targetColIdx, payload);
      }
      return;
    }

    const nextSlots = cloneSlots(activePlanning.slots);
    const nextUnassigned = cloneMachines(activePlanning.unassignedMachines);

    if (targetSlotIdx === -1) {
      if (payload.slotIdx === -1) return;
      pushUndoSnapshot(activePlanning);
      if (payload.type === 'machine' && payload.machineId) {
        handleRemoveMachineToDock(payload.slotIdx, payload.machineId);
        return;
      }
      if (payload.type === 'workstation' && payload.wsKey && nextSlots[payload.slotIdx]) {
        const srcList = nextSlots[payload.slotIdx].machines || [];
        const moved = srcList.filter((m) => (rule.getWorkstationKey(m) || 'UMUM') === payload.wsKey);
        nextSlots[payload.slotIdx].machines = srcList.filter(
          (m) => (rule.getWorkstationKey(m) || 'UMUM') !== payload.wsKey
        );
        nextUnassigned.push(...moved);
        commitPlanMutation(nextSlots, nextUnassigned);
      }
      return;
    }

    const tgtSlot = nextSlots[targetSlotIdx];
    if (!tgtSlot) return;

    if (payload.type === 'machine' && payload.machineId) {
      if (payload.slotIdx === targetSlotIdx) {
        if (targetColIdx >= 0) {
          pushUndoSnapshot(activePlanning);
          tgtSlot.machineColAssignments = {
            ...(tgtSlot.machineColAssignments || {}),
            [payload.machineId]: targetColIdx,
          };
          commitPlanMutation(nextSlots, nextUnassigned);
        }
        return;
      }

      pushUndoSnapshot(activePlanning);
      let movedMac: MachineNode | null = null;
      if (payload.slotIdx >= 0 && nextSlots[payload.slotIdx]) {
        const idx = nextSlots[payload.slotIdx].machines.findIndex(
          (m) => (m.id || m.name) === payload.machineId
        );
        if (idx !== -1) [movedMac] = nextSlots[payload.slotIdx].machines.splice(idx, 1);
      } else if (payload.slotIdx === -1) {
        const idx = nextUnassigned.findIndex((m) => (m.id || m.name) === payload.machineId);
        if (idx !== -1) [movedMac] = nextUnassigned.splice(idx, 1);
      }

      if (movedMac) {
        tgtSlot.machines.push(movedMac);
        if (targetColIdx >= 0) {
          tgtSlot.machineColAssignments = {
            ...(tgtSlot.machineColAssignments || {}),
            [movedMac.id || movedMac.name]: targetColIdx,
          };
        }
        commitPlanMutation(nextSlots, nextUnassigned);
      }
      return;
    }

    if (payload.type === 'workstation' && payload.wsKey) {
      if (payload.slotIdx === targetSlotIdx) {
        if (targetColIdx >= 0) {
          pushUndoSnapshot(activePlanning);
          tgtSlot.machineColAssignments = { ...(tgtSlot.machineColAssignments || {}) };
          tgtSlot.machines.forEach((m) => {
            if ((rule.getWorkstationKey(m) || 'UMUM') === payload.wsKey) {
              tgtSlot.machineColAssignments![m.id || m.name] = targetColIdx;
            }
          });
          commitPlanMutation(nextSlots, nextUnassigned);
        }
        return;
      }

      pushUndoSnapshot(activePlanning);
      let movedList: MachineNode[] = [];
      if (payload.slotIdx >= 0 && nextSlots[payload.slotIdx]) {
        const src = nextSlots[payload.slotIdx].machines;
        movedList = src.filter((m) => (rule.getWorkstationKey(m) || 'UMUM') === payload.wsKey);
        nextSlots[payload.slotIdx].machines = src.filter(
          (m) => (rule.getWorkstationKey(m) || 'UMUM') !== payload.wsKey
        );
      } else if (payload.slotIdx === -1) {
        movedList = nextUnassigned.filter(
          (m) => (rule.getWorkstationKey(m) || 'UMUM') === payload.wsKey
        );
        const keep = nextUnassigned.filter(
          (m) => (rule.getWorkstationKey(m) || 'UMUM') !== payload.wsKey
        );
        nextUnassigned.length = 0;
        nextUnassigned.push(...keep);
      }

      if (movedList.length > 0) {
        tgtSlot.machines.push(...movedList);
        if (targetColIdx >= 0) {
          tgtSlot.machineColAssignments = { ...(tgtSlot.machineColAssignments || {}) };
          movedList.forEach((m) => {
            tgtSlot.machineColAssignments![m.id || m.name] = targetColIdx;
          });
        }
        commitPlanMutation(nextSlots, nextUnassigned);
      }
    }
  };

  // =============================================
  // Step 3 Output Actions (Validate & Save, WA, Excel .xlsx)
  // =============================================
  const handleValidateAndCopy = async () => {
    if (!activePlanning || activePlanning.slots.length === 0) {
      return;
    }

    const currentPlanWithDate: ActivePlanning = {
      ...activePlanning,
      date: selectedDate,
      shift: selectedShift,
      qcPassed: manpower.qcPassed.map((q) => q.trim()).filter(Boolean),
      milStd,
      supportFg,
      nclsCount,
    };

    try {
      await navigator.clipboard.writeText(textOutput);
    } catch {
      // Clipboard might be restricted inside iframe
    }

    setSavingValidation(true);
    try {
      await onValidateAndSavePlan(currentPlanWithDate, textOutput);
      setValidationSaved(true);
      window.setTimeout(() => setValidationSaved(false), 2600);
    } finally {
      setSavingValidation(false);
    }
  };

  const handleOpenExportExcelModal = () => {
    if (!activePlanning) return;
    setExcelExportFeedback(null);
    setExcelExportModalOpen(true);
  };

  const handleExportExcel = async (existingFile?: File | null) => {
    if (!activePlanning || exportingExcel) return;
    setExportingExcel(true);
    setExcelExportFeedback(null);
    try {
      const { exportPlanningExcel } = await import('../utils/excelExport');
      const result = await exportPlanningExcel(
        {
          ...activePlanning,
          date: selectedDate,
          shift: selectedShift,
          qcPassed: manpower.qcPassed.filter(Boolean),
          milStd,
          supportFg,
        },
        runningMachines,
        { existingFile: existingFile || undefined }
      );
      setExcelExportFeedback({
        type: 'success',
        message: result.appendedToExisting
          ? `Berhasil menambahkan sheet "${result.sheetName}" ke "${result.fileName}" (Total ${result.totalSheets} sheet).`
          : `Berhasil membuat "${result.fileName}" dengan 1 sheet "${result.sheetName}".`,
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Gagal membaca atau membuat file Excel (.xlsx). Pastikan file yang dipilih valid.';
      setExcelExportFeedback({
        type: 'error',
        message: msg,
      });
    } finally {
      setExportingExcel(false);
    }
  };

  const handleAppendExcelFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    void handleExportExcel(file);
  };

  const handleShareWhatsApp = () => {
    const encoded = encodeURIComponent(textOutput || '');
    const a = document.createElement('a');
    a.href = `https://wa.me/?text=${encoded}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const handleDateQuick = (mode: 'today' | 'tomorrow') => {
    const d = new Date();
    if (mode === 'tomorrow') d.setDate(d.getDate() + 1);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    syncManpowerWithPlan(manpower, nclsCount, milStd, supportFg, iso, selectedShift, false);
  };

  const handleShiftSwitch = (shiftNum: number) => {
    syncManpowerWithPlan(manpower, nclsCount, milStd, supportFg, selectedDate, shiftNum, false);
  };

  const isAnyModalOpen =
    overflowModalOpen ||
    emptyCoreWarningOpen ||
    addMpModalOpen ||
    planResetModalOpen ||
    unassignedWarningOpen ||
    addCqiModalOpen ||
    excelExportModalOpen;

  useEffect(() => {
    syncModalScrollLockFromDom();
    const rafId = window.requestAnimationFrame(syncModalScrollLockFromDom);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.requestAnimationFrame(syncModalScrollLockFromDom);
    };
  }, [isAnyModalOpen]);

  return (
    <div className="view-config">
      <header className="topbar">
        <div className="topbar-action-left" id="topbarLeft">
          {step === 1 && (
            <button
              type="button"
              className="btn btn-map-danger"
              id="headerBtnMap"
              onClick={onGoToMap}
              title="Kembali ke Live Map"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                <line x1="9" y1="3" x2="9" y2="18" />
                <line x1="15" y1="6" x2="15" y2="21" />
              </svg>
              <span>Live Map</span>
            </button>
          )}
          {step > 1 && (
            <button
              type="button"
              className="btn btn-secondary"
              id="headerBtnBack"
              onClick={() => goToStep(step === 3 ? 2 : 1)}
              title="Kembali ke tahap sebelumnya"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
              <span>Kembali</span>
            </button>
          )}
        </div>

        <div className="brand brand-center">PLAN LIQUID 3</div>

        <div className="topbar-action-right">
          {step === 1 && (
            <button
              type="button"
              id="headerBtnNext1"
              className="btn btn-primary"
              onClick={handleStep1Next}
              title="Lanjut ke Dashboard Alokasi"
            >
              <span>
                <span className="btn-text-full">Lanjut ke </span>Dashboard
              </span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          )}
          {step === 2 && (
            <button
              type="button"
              id="headerBtnNext2"
              className="btn btn-primary"
              onClick={handleStep2Next}
              title="Lanjut ke Output Planning Final"
            >
              <span>
                <span className="btn-text-full">Lanjut ke </span>Output
              </span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              className="btn btn-ok"
              disabled={savingValidation}
              onClick={handleValidateAndCopy}
              title="Validasi, Simpan ke Firebase & Salin Hasil Planning"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>
                {savingValidation
                  ? 'Menyimpan...'
                  : validationSaved
                  ? 'Tersimpan & Tersalin'
                  : 'Validasi '}
                {!savingValidation && !validationSaved && (
                  <span className="btn-text-full">&amp; Salin</span>
                )}
              </span>
            </button>
          )}
        </div>
      </header>

      <div className="container">
        {/* STEP 1: KONFIGURASI MANPOWER */}
        {step === 1 && (
          <div id="stepSection1" className="step-content">
            {/* Mobile Category Tabs (Core & OT/WW, NC & LS, Khusus) */}
            <div className="mp-category-tabs-mobile" role="tablist" aria-label="Kategori Manpower">
              <button
                type="button"
                className={`mp-cat-tab-btn ${activeMpTab === 'core_otww' ? 'active' : ''}`}
                onClick={() => setActiveMpTab('core_otww')}
              >
                Core &amp; OT/WW ({coreItems.length + otItems.length + wwItems.length})
              </button>
              <button
                type="button"
                className={`mp-cat-tab-btn ${activeMpTab === 'noncore' ? 'active' : ''}`}
                onClick={() => setActiveMpTab('noncore')}
              >
                NC &amp; LS ({nonCoreItems.length + nclsCount})
              </button>
              <button
                type="button"
                className={`mp-cat-tab-btn ${activeMpTab === 'special' ? 'active' : ''}`}
                onClick={() => setActiveMpTab('special')}
              >
                Khusus ({manpower.qcPassed.filter(Boolean).length})
              </button>
            </div>

            <div className="mp-cols-wrapper">
              <div className="cols-4-grid">
                {/* Kolom 1: Core Manpower */}
                <div
                  className={`mp-col-block ${activeMpTab === 'core_otww' ? 'mobile-active' : ''}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}
                >
                  <div className="config-box">
                    <div className="box-header">
                      <h3>Core Manpower</h3>
                      <div className="rolling-group">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleSortListById('core')}
                          title="Reset urutan sesuai nomor ID (C1, C2, C3...)"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                            <path d="M21 3v5h-5" />
                            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                            <path d="M8 16H3v5" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleShiftList('core', -1)}
                          title="Geser ke atas"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="18 15 12 9 6 15" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleShiftList('core', 1)}
                          title="Geser ke bawah"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                      <span className="count-badge">{coreItems.length}</span>
                    </div>
                    <div className="list-container">
                      {coreItems.map((item, idx) => (
                        <div className="list-item" key={`core-${item.id}-${idx}`}>
                          <span className="num">{String(idx + 1).padStart(2, '0')}</span>
                          <input
                            type="text"
                            value={item.name}
                            readOnly
                            style={{ cursor: 'default', userSelect: 'none' }}
                          />
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="mp-id-badge core" style={{ fontSize: 10, padding: '1px 5px' }}>
                              {item.id}
                            </span>
                            <button
                              type="button"
                              className="icon-btn del"
                              onClick={() => handleRemoveManpowerItem('core', idx)}
                              aria-label="Hapus personil"
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 6h18" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="add-btn"
                      onClick={() => openAddManpowerModal('core')}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      <span>Tambah Core</span>
                    </button>
                  </div>
                </div>

                {/* Kolom 2: Manpower OT & WW */}
                <div
                  className={`mp-col-block ${activeMpTab === 'core_otww' ? 'mobile-active' : ''}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}
                >
                  <div className="config-box">
                    <div className="box-header">
                      <h3>Manpower OT</h3>
                      <span className="count-badge">{otItems.length}</span>
                    </div>
                    <div className="list-container">
                      {otItems.map((item, idx) => (
                        <div className="list-item" key={`ot-${item.id}-${idx}`}>
                          <span className="num">{String(idx + 1).padStart(2, '0')}</span>
                          <input type="text" value={item.name} readOnly style={{ cursor: 'default' }} />
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="mp-id-badge ot" style={{ fontSize: 10, padding: '1px 5px' }}>
                              {item.id}
                            </span>
                            <button
                              type="button"
                              className="icon-btn del"
                              onClick={() => handleRemoveManpowerItem('ot', idx)}
                              title="Kembalikan manpower ke kolom Core"
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 6h18" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="add-btn"
                      onClick={() => handleRollingOtWw('ot')}
                    >
                      {otItems.length > 0 ? (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                            <path d="M3 3v5h5" />
                            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                            <path d="M16 16h5v5" />
                          </svg>
                          <span>Rolling OT</span>
                        </>
                      ) : (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          <span>Tambah OT</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="config-box">
                    <div className="box-header">
                      <h3>Manpower WW</h3>
                      <span className="count-badge">{wwItems.length}</span>
                    </div>
                    <div className="list-container">
                      {wwItems.map((item, idx) => (
                        <div className="list-item" key={`ww-${item.id}-${idx}`}>
                          <span className="num">{String(idx + 1).padStart(2, '0')}</span>
                          <input type="text" value={item.name} readOnly style={{ cursor: 'default' }} />
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="mp-id-badge ww" style={{ fontSize: 10, padding: '1px 5px' }}>
                              {item.id}
                            </span>
                            <button
                              type="button"
                              className="icon-btn del"
                              onClick={() => handleRemoveManpowerItem('ww', idx)}
                              title="Kembalikan manpower ke kolom Core"
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 6h18" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="add-btn"
                      onClick={() => handleRollingOtWw('ww')}
                    >
                      {wwItems.length > 0 ? (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                            <path d="M3 3v5h5" />
                            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                            <path d="M16 16h5v5" />
                          </svg>
                          <span>Rolling WW</span>
                        </>
                      ) : (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          <span>Tambah WW</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Kolom 3: Non-Core & Longshift */}
                <div
                  className={`mp-col-block ${activeMpTab === 'noncore' ? 'mobile-active' : ''}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}
                >
                  <div className="config-box">
                    <div className="box-header">
                      <h3>Non-Core Manpower</h3>
                      <div className="rolling-group">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleSortListById('nonCore')}
                          title="Reset urutan sesuai nomor ID"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                            <path d="M21 3v5h-5" />
                            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                            <path d="M8 16H3v5" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleShiftList('nonCore', -1)}
                          title="Geser ke atas"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="18 15 12 9 6 15" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleShiftList('nonCore', 1)}
                          title="Geser ke bawah"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                      <span className="count-badge">{nonCoreItems.length}</span>
                    </div>
                    <div className="list-container">
                      {nonCoreItems.map((item, idx) => (
                        <div className="list-item" key={`nc-${idx}`}>
                          <span className="num">{String(idx + 1).padStart(2, '0')}</span>
                          <input
                            type="text"
                            value={item.name}
                            placeholder="Nama manpower..."
                            onChange={(e) => {
                              const nextNc = [...manpower.nonCore];
                              nextNc[idx] = e.target.value;
                              syncManpowerWithPlan(
                                { ...manpower, nonCore: nextNc },
                                nclsCount,
                                milStd,
                                supportFg,
                                selectedDate,
                                selectedShift,
                                true
                              );
                            }}
                          />
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="mp-id-badge noncore" style={{ fontSize: 10, padding: '1px 5px' }}>
                              {item.id}
                            </span>
                            <button
                              type="button"
                              className="icon-btn del"
                              onClick={() => handleRemoveManpowerItem('nonCore', idx)}
                              aria-label="Hapus personil"
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 6h18" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="add-btn"
                      onClick={() => openAddManpowerModal('nonCore')}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      <span>Tambah Non-Core</span>
                    </button>
                  </div>

                  <div className="config-box">
                    <div className="box-header">
                      <h3>Longshift (LS)</h3>
                      <span className="count-badge">{nclsCount}</span>
                    </div>
                    <div className="sub-fields-group">
                      <div className="field-group">
                        <label>Jumlah Longshift</label>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={nclsCount}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(50, parseInt(e.target.value || '0', 10) || 0));
                            syncManpowerWithPlan(
                              manpower,
                              val,
                              milStd,
                              supportFg,
                              selectedDate,
                              selectedShift,
                              true
                            );
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Kolom 4: TUGAS KHUSUS */}
                <div
                  className={`mp-col-block ${activeMpTab === 'special' ? 'mobile-active' : ''}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}
                >
                  <div className="config-box">
                    <div className="box-header">
                      <h3>Tugas Khusus</h3>
                      <div className="rolling-group">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleSortListById('qcPassed')}
                          title="Reset urutan"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                            <path d="M21 3v5h-5" />
                            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                            <path d="M8 16H3v5" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleShiftList('qcPassed', -1)}
                          title="Geser ke atas"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="18 15 12 9 6 15" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleShiftList('qcPassed', 1)}
                          title="Geser ke bawah"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                      <span className="count-badge">
                        {manpower.qcPassed.filter((q) => q.trim() !== '').length}/5
                      </span>
                    </div>

                    <div className="sub-fields-group">
                      <div className="field-group">
                        <label>QC Passed</label>
                        <div className="list-container">
                          {manpower.qcPassed.map((qName, idx) => {
                            const assigned = getAssignedNamesSet({ excludeQcIdx: idx });
                            const hasMatch = qcCandidates.some(
                              (c) => c.name.toLowerCase() === qName.trim().toLowerCase()
                            );
                            return (
                              <div className="list-item" key={`qc-${idx}`}>
                                <span className="num">{String(idx + 1).padStart(2, '0')}</span>
                                <select
                                  className="qc-select"
                                  value={qName}
                                  onChange={(e) => handleChangeQcItem(idx, e.target.value)}
                                >
                                  <option value="">-- Pilih Personil QC Passed --</option>
                                  {qcCandidates.map((cand) => {
                                    const isSel = qName.trim().toLowerCase() === cand.name.toLowerCase();
                                    if (!isSel && assigned.has(cand.name.toLowerCase())) return null;
                                    return (
                                      <option key={cand.name} value={cand.name}>
                                        {cand.name}
                                      </option>
                                    );
                                  })}
                                  {qName && !hasMatch && <option value={qName}>{qName}</option>}
                                </select>
                                <button
                                  type="button"
                                  className="icon-btn del"
                                  onClick={() => handleDeleteQcItem(idx)}
                                  title="Hapus slot QC Passed ini"
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M3 6h18" />
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                  </svg>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                        {manpower.qcPassed.length < 5 && (
                          <button type="button" className="add-btn" onClick={handleAddQcItem}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <line x1="12" y1="5" x2="12" y2="19" />
                              <line x1="5" y1="12" x2="19" y2="12" />
                            </svg>
                            <span>Tambah QC Passed</span>
                          </button>
                        )}
                      </div>

                      <div className="field-group">
                        <label>
                          Mil-Std <span className="field-optional-hint">(Opsional)</span>
                        </label>
                        <select
                          id="milStdSelect"
                          className="config-select"
                          title="Pilih personil Mil-Std atau kosongkan jika tidak ada di shift ini"
                          value={milStd}
                          onChange={(e) => handleMilStdChange(e.target.value)}
                        >
                          <option value="">-- Tidak Ada / Kosong --</option>
                          {milStdCandidates.map((cand) => {
                            const isSel = milStd.trim().toLowerCase() === cand.name.toLowerCase();
                            const assigned = getAssignedNamesSet({ milStd: true });
                            if (!isSel && assigned.has(cand.name.toLowerCase())) return null;
                            return (
                              <option key={cand.name} value={cand.name}>
                                {cand.name}
                              </option>
                            );
                          })}
                          {milStd &&
                            !milStdCandidates.some(
                              (c) => c.name.toLowerCase() === milStd.trim().toLowerCase()
                            ) && <option value={milStd}>{milStd}</option>}
                        </select>
                      </div>

                      <div className="field-group">
                        <label>
                          Support FG <span className="field-optional-hint">(Opsional)</span>
                        </label>
                        <select
                          id="supportFgSelect"
                          className="config-select"
                          title="Pilih personil Support FG atau kosongkan jika tidak ada di shift ini"
                          value={supportFg}
                          onChange={(e) => handleSupportFgChange(e.target.value)}
                        >
                          <option value="">-- Tidak Ada / Kosong --</option>
                          {supportFgCandidates.map((cand) => {
                            const isSel = supportFg.trim().toLowerCase() === cand.name.toLowerCase();
                            const assigned = getAssignedNamesSet({ supportFg: true });
                            if (!isSel && assigned.has(cand.name.toLowerCase())) return null;
                            return (
                              <option key={cand.name} value={cand.name}>
                                {cand.name}
                              </option>
                            );
                          })}
                          {supportFg &&
                            !supportFgCandidates.some(
                              (c) => c.name.toLowerCase() === supportFg.trim().toLowerCase()
                            ) && <option value={supportFg}>{supportFg}</option>}
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: PAPAN ALOKASI INTERAKTIF */}
        {step === 2 && (
          <div id="stepSection2" className="step-content">
            <section className="card" id="planBoardSection">
              <div className="card-head dashboard-subheader-box">
                <div className="dash-sub-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary btn-dash-top"
                    onClick={openAddCqiModal}
                    title="Tambahkan meja CQI baru"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <line x1="12" y1="8" x2="12" y2="16" />
                      <line x1="8" y1="12" x2="16" y2="12" />
                    </svg>
                    <span>CQI</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-reset-plan btn-dash-top"
                    onClick={handleResetBoardClick}
                    title="Susun ulang alokasi otomatis"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                      <path d="M3 3v5h5" />
                    </svg>
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <div className="dashboard-board-layout">
                {/* STICKY UNASSIGNED POOL DOCK */}
                <div
                  className={`unassigned-sticky-dock ${
                    unassignedMachines.length === 0 && totalSisaMp === 0
                      ? 'is-empty'
                      : isDockCollapsed
                      ? 'is-collapsed'
                      : ''
                  }`}
                >
                  <div
                    className={`dock-container ${
                      unassignedMachines.length === 0 && totalSisaMp === 0 ? 'empty-state' : ''
                    } ${dragOverCardIdx === -1 ? 'drag-over' : ''} ${
                      selectedMoveItem && selectedMoveItem.slotIdx >= 0 ? 'tap-target-active' : ''
                    }`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverCardIdx(-1);
                    }}
                    onDragLeave={() => {
                      if (dragOverCardIdx === -1) setDragOverCardIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedItem) handleDropToBoard(-1, -1, draggedItem);
                      clearAllDragMarkers();
                    }}
                    onClick={() => {
                      if (selectedMoveItem && selectedMoveItem.slotIdx >= 0) {
                        handleDropToBoard(-1, -1, selectedMoveItem);
                        setSelectedMoveItem(null);
                      }
                    }}
                  >
                    {unassignedMachines.length === 0 && totalSisaMp === 0 ? (
                      <div className="dock-header all-good">
                        <div className="dock-header-top">
                          <div className="dock-title-left">
                            <span className="dock-check-badge">✓</span>
                            <span className="dock-title dock-title-success">PENYIMPANAN SEMENTARA</span>
                          </div>
                        </div>
                        <div className="dock-header-bottom">
                          <span className="dock-subtitle">
                            {selectedMoveItem && selectedMoveItem.slotIdx >= 0
                              ? 'Ketuk area ini untuk memindahkan ke transit'
                              : 'Semua mesin dan personil telah teralokasi ke meja CQI'}
                          </span>
                        </div>
                        <div className="dock-header-divider" />
                        <div className="dock-header-badges-row">
                          <span className="dock-count-badge empty">OPTIMAL</span>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div
                          className="dock-header"
                          onClick={(e) => {
                            if (selectedMoveItem && selectedMoveItem.slotIdx >= 0) return;
                            e.stopPropagation();
                            if (window.innerWidth < 1024) setIsDockCollapsed((v) => !v);
                          }}
                        >
                          <div className="dock-header-top">
                            <div className="dock-title-left">
                              <span className="dock-badge-pulse" aria-hidden="true" />
                              <span className="dock-title">PENYIMPANAN SEMENTARA</span>
                            </div>
                            <button
                              type="button"
                              className="dock-toggle-btn mobile-only-toggle"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsDockCollapsed((v) => !v);
                              }}
                            >
                              <span className="dock-toggle-label">
                                {isDockCollapsed ? 'Buka' : 'Ciutkan'}
                              </span>
                            </button>
                          </div>
                          <div className="dock-header-bottom">
                            <span className="dock-subtitle">
                              {selectedMoveItem && selectedMoveItem.slotIdx >= 0
                                ? 'Ketuk area ini untuk memindahkan item terpilih ke transit'
                                : 'Area transit sementara mesin atau manpower'}
                            </span>
                          </div>
                          <div className="dock-header-divider" />
                          <div className="dock-header-badges-row">
                            <div className="dock-badges">
                              {unassignedMachines.length > 0 && (
                                <span className="dock-count-badge mac">
                                  {unassignedMachines.length} Mesin
                                </span>
                              )}
                              {totalSisaMp > 0 && (
                                <span className="dock-count-badge mp">{totalSisaMp} Manpower</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="dock-body">
                          {totalSisaMp > 0 && (
                            <div className="dock-mp-section">
                              <div className="dock-section-label">Manpower Tersedia (Sisa):</div>
                              <div className="dock-mp-pills">
                                {unassignedManpower.core.map((c, idx) => {
                                  const payload: DragPayload = {
                                    type: 'person',
                                    slotIdx: -1,
                                    personType: 'coreNames',
                                    personName: c,
                                    personIdx: idx,
                                  };
                                  const isSel = isSameMovePayload(selectedMoveItem, payload);
                                  return (
                                    <span
                                      key={`sisa-c-${c}-${idx}`}
                                      className={`person-pill core ${isSel ? 'tap-selected' : ''}`}
                                      draggable
                                      onDragStart={() => setDraggedItem(payload)}
                                      onDragEnd={clearAllDragMarkers}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleSelectMoveItem(payload);
                                      }}
                                    >
                                      <span className="person-id-mono">{c}</span>{' '}
                                      <small className="person-role-tag">(Core)</small>
                                    </span>
                                  );
                                })}
                                {unassignedManpower.nonCore.map((nc, idx) => {
                                  const payload: DragPayload = {
                                    type: 'person',
                                    slotIdx: -1,
                                    personType: 'nonCore',
                                    personName: nc,
                                    personIdx: idx,
                                  };
                                  const isSel = isSameMovePayload(selectedMoveItem, payload);
                                  return (
                                    <span
                                      key={`sisa-nc-${nc}-${idx}`}
                                      className={`person-pill noncore ${isSel ? 'tap-selected' : ''}`}
                                      draggable
                                      onDragStart={() => setDraggedItem(payload)}
                                      onDragEnd={clearAllDragMarkers}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleSelectMoveItem(payload);
                                      }}
                                    >
                                      <span className="person-id-mono">{nc}</span>{' '}
                                      <small className="person-role-tag">(NC)</small>
                                    </span>
                                  );
                                })}
                                {unassignedManpower.longshift.map((ls, idx) => {
                                  const payload: DragPayload = {
                                    type: 'person',
                                    slotIdx: -1,
                                    personType: 'longshift',
                                    personName: ls,
                                    personIdx: idx,
                                  };
                                  const isSel = isSameMovePayload(selectedMoveItem, payload);
                                  return (
                                    <span
                                      key={`sisa-ls-${idx}`}
                                      className={`person-pill noncore ls-pill ${isSel ? 'tap-selected' : ''}`}
                                      draggable
                                      onDragStart={() => setDraggedItem(payload)}
                                      onDragEnd={clearAllDragMarkers}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleSelectMoveItem(payload);
                                      }}
                                    >
                                      <span className="person-id-mono">{ls}</span>{' '}
                                      <small className="person-role-tag">(LS)</small>
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {unassignedMachines.length > 0 && (
                            <div className="dock-mac-section">
                              <div className="dock-section-label">Mesin Belum Teralokasi:</div>
                              <div className="dock-ws-grid">
                                {Object.entries(groupMachinesByWs(unassignedMachines))
                                  .sort(([a], [b]) => a.localeCompare(b))
                                  .map(([wsKey, macs]) => {
                                    const wsPayload: DragPayload = {
                                      type: 'workstation',
                                      slotIdx: -1,
                                      wsKey,
                                      machineCount: macs.length,
                                    };
                                    const isWsSel = isSameMovePayload(selectedMoveItem, wsPayload);
                                    return (
                                      <div key={`dock-ws-${wsKey}`} className="dock-ws-box">
                                        <div
                                          className={`dock-ws-header ${isWsSel ? 'tap-selected' : ''}`}
                                          draggable
                                          onDragStart={() => setDraggedItem(wsPayload)}
                                          onDragEnd={clearAllDragMarkers}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleSelectMoveItem(wsPayload);
                                          }}
                                        >
                                          <span className="dock-ws-title">LINE {wsKey}</span>
                                          <span className="dock-ws-count">{macs.length}</span>
                                        </div>
                                        <div className="dock-ws-machines">
                                          {macs.map((m) => {
                                            const label = m.name || m.id;
                                            const macPayload: DragPayload = {
                                              type: 'machine',
                                              slotIdx: -1,
                                              machineId: m.id || label,
                                            };
                                            const isMacSel = isSameMovePayload(selectedMoveItem, macPayload);
                                            return (
                                              <span
                                                key={m.id || label}
                                                className={`machine-pill unassigned-pill ${
                                                  isMacSel ? 'tap-selected' : ''
                                                }`}
                                                draggable
                                                onDragStart={(e) => {
                                                  e.stopPropagation();
                                                  setDraggedItem(macPayload);
                                                }}
                                                onDragEnd={clearAllDragMarkers}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  toggleSelectMoveItem(macPayload);
                                                }}
                                              >
                                                <span className="machine-id-mono">{label}</span>
                                              </span>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })}
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* GRID KARTU CQI */}
                <div id="interactivePlanBoard" className="plan-board-grid">
                  {(activePlanning?.slots || []).map((slot, slotIdx) => {
                    const cqiNum = rule.getCqiNumber(slot);
                    const cqiName = slot.cqi?.name || slot.name || `CQI ${cqiNum}`;
                    const lineName = slot.line || rule.getCqiPrimaryLine(slot.cqi);
                    const macCount = slot.machines.length;
                    const capRule = rule.getClusterCapacityRule(slot);
                    const runningTierCap =
                      runningMachines.length >= 80 ? 8 : runningMachines.length >= 60 ? 6 : 4;
                    const maxCapacity =
                      cqiNum === 19
                        ? 2
                        : runningMachines.length >= 80
                        ? 8
                        : runningMachines.length >= 60
                        ? 6
                        : Math.max(runningTierCap, macCount > 4 ? 6 : 4);

                    let capStatus = 'normal';
                    let capBadgeText = '';
                    let capBadgeClass = '';
                    if (macCount === 0) {
                      capStatus = 'empty';
                      capBadgeText = `0/${maxCapacity} Kosong`;
                      capBadgeClass = 'cap-empty';
                    } else if (macCount > maxCapacity) {
                      capStatus = 'overload';
                      capBadgeText = `${macCount}/${maxCapacity} Overload!`;
                      capBadgeClass = 'cap-overload';
                    } else if (
                      macCount > capRule.max1Nc &&
                      slot.nonCore.length + slot.longshift.length < 2
                    ) {
                      capBadgeText = `${macCount}/${maxCapacity} (Butuh 2 NC)`;
                      capBadgeClass = 'cap-warning';
                    } else if (
                      macCount > capRule.maxCoreOnly &&
                      slot.nonCore.length + slot.longshift.length === 0
                    ) {
                      capBadgeText = `${macCount}/${maxCapacity} (Butuh NC)`;
                      capBadgeClass = 'cap-warning';
                    }

                    const shortage = rule.getCqiShortage(slot);
                    const hasShortage = Boolean(shortage);
                    const isShortageCore = Boolean(shortage?.missingCore);
                    const isShortageLs = Boolean(shortage && shortage.missingSupport > 0);

                    const supportList = rule.getSlotSupportPersonnel(slot);
                    const ncPersonnel = supportList.map((nc, ncIdx) => ({
                      name: nc,
                      type: rule.isLongshiftToken(nc) ? ('longshift' as const) : ('nonCore' as const),
                      idx: ncIdx,
                      isLs: rule.isLongshiftToken(nc),
                    }));

                    const reqSupport = shortage
                      ? shortage.reqSupport
                      : macCount > capRule.max1Nc
                      ? 2
                      : macCount > capRule.maxCoreOnly
                      ? 1
                      : 0;
                    const isMultiPerson =
                      ncPersonnel.length >= 2 || (reqSupport >= 2 && macCount > capRule.max1Nc);

                    const buckets = isMultiPerson
                      ? rule.partitionMachinesBySupport(
                          slot.machines,
                          Math.max(2, ncPersonnel.length),
                          slot.machineColAssignments || null
                        )
                      : [slot.machines];

                    const renderCol = (
                      person: (typeof ncPersonnel)[number] | null,
                      macList: MachineNode[],
                      isSingle: boolean,
                      colIdx: number
                    ) => {
                      const wsGroups = groupMachinesByWs(macList);
                      const wsKeys = Object.keys(wsGroups).sort();
                      const zoneSupportKey = `s-${slotIdx}-sup-${colIdx}`;
                      const zoneMacKey = `s-${slotIdx}-mac-${colIdx}`;

                      return (
                        <div key={`col-${colIdx}`} className={`slot-col ${isSingle ? 'slot-col-single' : ''}`}>
                          <div className="slot-col-header">
                            <div
                              className={`slot-col-person-wrapper ${
                                dragOverZoneKey === zoneSupportKey ? 'drop-target-active' : ''
                              }`}
                              onDragOver={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setDragOverZoneKey(zoneSupportKey);
                              }}
                              onDragLeave={() => setDragOverZoneKey(null)}
                              onDrop={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (draggedItem) {
                                  handleDropToSupport(slotIdx, isSingle ? -1 : colIdx, draggedItem);
                                }
                                clearAllDragMarkers();
                              }}
                              onClick={(e) => {
                                if (
                                  selectedMoveItem &&
                                  selectedMoveItem.type === 'person' &&
                                  (selectedMoveItem.personType !== 'coreNames' ||
                                    rule.isLongshiftToken(selectedMoveItem.personName))
                                ) {
                                  e.stopPropagation();
                                  handleDropToSupport(slotIdx, isSingle ? -1 : colIdx, selectedMoveItem);
                                  setSelectedMoveItem(null);
                                }
                              }}
                            >
                              {person ? (
                                (() => {
                                  const pPayload: DragPayload = {
                                    type: 'person',
                                    slotIdx,
                                    personType: person.type,
                                    personName: person.name,
                                    personIdx: person.idx,
                                  };
                                  const isPersonSel = isSameMovePayload(selectedMoveItem, pPayload);
                                  return (
                                    <span
                                      className={`person-pill noncore ${person.isLs ? 'ls-pill' : ''} ${
                                        swapTargetKey === `p-${slotIdx}-${person.idx}-${person.name}`
                                          ? 'person-swap-target'
                                          : ''
                                      } ${isPersonSel ? 'tap-selected' : ''}`}
                                      draggable
                                      onDragStart={(e) => {
                                        e.stopPropagation();
                                        setDraggedItem(pPayload);
                                      }}
                                      onDragOver={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setSwapTargetKey(`p-${slotIdx}-${person.idx}-${person.name}`);
                                      }}
                                      onDragLeave={() => setSwapTargetKey(null)}
                                      onDrop={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (draggedItem) {
                                          handlePersonPillSwap(
                                            slotIdx,
                                            person.type,
                                            person.name,
                                            person.idx,
                                            draggedItem
                                          );
                                        }
                                        clearAllDragMarkers();
                                      }}
                                      onDragEnd={clearAllDragMarkers}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (
                                          selectedMoveItem &&
                                          !isPersonSel &&
                                          selectedMoveItem.type === 'person' &&
                                          (selectedMoveItem.personType !== 'coreNames' ||
                                            rule.isLongshiftToken(selectedMoveItem.personName))
                                        ) {
                                          handlePersonPillSwap(
                                            slotIdx,
                                            person.type,
                                            person.name,
                                            person.idx,
                                            selectedMoveItem
                                          );
                                          setSelectedMoveItem(null);
                                        } else {
                                          toggleSelectMoveItem(pPayload);
                                        }
                                      }}
                                    >
                                      <span className="person-id-mono">{person.name}</span>
                                    </span>
                                  );
                                })()
                              ) : isShortageLs ? (
                                <span className="person-missing-badge ls drop-zone-badge">
                                  Butuh {shortage?.missingSupport || 1} NC/LS
                                </span>
                              ) : (
                                <span className="slot-col-no-person">(Tanpa Non-Core / LS)</span>
                              )}
                            </div>
                            <span className="slot-col-count-badge">{macList.length} Mesin</span>
                          </div>

                          <div
                            className={`slot-col-body ${
                              dragOverZoneKey === zoneMacKey ? 'drop-target-active' : ''
                            }`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverZoneKey(zoneMacKey);
                            }}
                            onDragLeave={() => setDragOverZoneKey(null)}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (draggedItem) {
                                handleDropToBoard(slotIdx, isSingle ? -1 : colIdx, draggedItem);
                              }
                              clearAllDragMarkers();
                            }}
                            onClick={(e) => {
                              if (
                                selectedMoveItem &&
                                (selectedMoveItem.type === 'machine' ||
                                  selectedMoveItem.type === 'workstation') &&
                                selectedMoveItem.slotIdx !== slotIdx
                              ) {
                                e.stopPropagation();
                                handleDropToBoard(slotIdx, isSingle ? -1 : colIdx, selectedMoveItem);
                                setSelectedMoveItem(null);
                              }
                            }}
                          >
                            {wsKeys.length > 0 ? (
                              wsKeys.map((wsKey) => {
                                const wsPayload: DragPayload = {
                                  type: 'workstation',
                                  slotIdx,
                                  wsKey,
                                  machineCount: wsGroups[wsKey].length,
                                };
                                const isWsSel = isSameMovePayload(selectedMoveItem, wsPayload);
                                return (
                                  <div key={wsKey} className="ws-block">
                                    <div
                                      className={`ws-block-header ${isWsSel ? 'tap-selected' : ''}`}
                                      draggable
                                      onDragStart={(e) => {
                                        e.stopPropagation();
                                        setDraggedItem(wsPayload);
                                      }}
                                      onDragEnd={clearAllDragMarkers}
                                      onClick={(e) => {
                                        if (
                                          selectedMoveItem &&
                                          selectedMoveItem.slotIdx !== slotIdx &&
                                          (selectedMoveItem.type === 'machine' ||
                                            selectedMoveItem.type === 'workstation')
                                        ) {
                                          return;
                                        }
                                        e.stopPropagation();
                                        toggleSelectMoveItem(wsPayload);
                                      }}
                                    >
                                      <span className="ws-block-title">LINE {wsKey}</span>
                                      <span className="ws-block-count">{wsGroups[wsKey].length}</span>
                                    </div>
                                    <div className="ws-machines-grid">
                                      {wsGroups[wsKey].map((m) => {
                                        const label = m.name || m.id;
                                        const mId = m.id || label;
                                        const macPayload: DragPayload = {
                                          type: 'machine',
                                          slotIdx,
                                          machineId: mId,
                                        };
                                        const isMacSel = isSameMovePayload(selectedMoveItem, macPayload);
                                        return (
                                          <span
                                            key={mId}
                                            className={`machine-pill ${isMacSel ? 'tap-selected' : ''}`}
                                            draggable
                                            onDragStart={(e) => {
                                              e.stopPropagation();
                                              setDraggedItem(macPayload);
                                            }}
                                            onDragEnd={clearAllDragMarkers}
                                            onClick={(e) => {
                                              if (
                                                selectedMoveItem &&
                                                selectedMoveItem.slotIdx !== slotIdx &&
                                                (selectedMoveItem.type === 'machine' ||
                                                  selectedMoveItem.type === 'workstation')
                                              ) {
                                                return;
                                              }
                                              e.stopPropagation();
                                              toggleSelectMoveItem(macPayload);
                                            }}
                                          >
                                            <span className="machine-id-mono">{label}</span>
                                            <button
                                              type="button"
                                              className="machine-remove-btn"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (isMacSel) setSelectedMoveItem(null);
                                                handleRemoveMachineToDock(slotIdx, mId);
                                              }}
                                              title="Pindahkan ke penyimpanan sementara"
                                            >
                                              ×
                                            </button>
                                          </span>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="slot-col-empty-hint">Tidak ada mesin</div>
                            )}
                          </div>
                        </div>
                      );
                    };

                    const isCardTapTarget =
                      selectedMoveItem && selectedMoveItem.slotIdx !== slotIdx;

                    return (
                      <div
                        key={slot.id || cqiName}
                        id={`slotCard-${slotIdx}`}
                        className={`slot-card cap-status-${capStatus} ${
                          hasShortage ? 'has-mp-shortage' : ''
                        } ${isShortageCore ? 'shortage-core' : ''} ${
                          isShortageLs ? 'shortage-ls' : ''
                        } ${dragOverCardIdx === slotIdx ? 'drag-over' : ''} ${
                          isCardTapTarget ? 'tap-target-active' : ''
                        } ${highlightedCqiNum === cqiNum ? 'slot-highlight-pulse' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverCardIdx(slotIdx);
                        }}
                        onDragLeave={() => {
                          if (dragOverCardIdx === slotIdx) setDragOverCardIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedItem) handleDropToBoard(slotIdx, -1, draggedItem);
                          clearAllDragMarkers();
                        }}
                        onClick={() => {
                          if (selectedMoveItem && selectedMoveItem.slotIdx !== slotIdx) {
                            handleDropToBoard(slotIdx, -1, selectedMoveItem);
                            setSelectedMoveItem(null);
                          }
                        }}
                      >
                        <div className="slot-card-header">
                          <div className="slot-cqi-title">
                            <span className="cqi-id-mono">{cqiName}</span>
                            <span className="slot-badge-line">{lineName}</span>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            {isShortageCore && (
                              <span className="slot-shortage-badge core">Kurang Core</span>
                            )}
                            {isShortageLs && (
                              <span className="slot-shortage-badge ls">
                                Kurang {shortage?.missingSupport} (NC/LS)
                              </span>
                            )}
                            {capBadgeText && (
                              <span className={`slot-capacity-badge ${capBadgeClass}`}>
                                {capBadgeText}
                              </span>
                            )}
                            {macCount === 0 && (
                              <button
                                type="button"
                                className="btn-slot-remove"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveCqiSlot(slotIdx);
                                }}
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="slot-cap-meter-row" title={`Beban saat ini ${macCount} dari batas ${maxCapacity} mesin`}>
                          <div className="slot-cap-track">
                            <div
                              className={`slot-cap-fill cap-${capStatus} ${
                                capBadgeClass === 'cap-warning' ? 'cap-padat' : ''
                              }`}
                              style={{ width: `${Math.min(100, Math.round((macCount / maxCapacity) * 100))}%` }}
                            />
                          </div>
                          <span className="slot-cap-label">
                            {macCount}/{maxCapacity} Mesin ·{' '}
                            {macCount === 0
                              ? 'Kosong'
                              : macCount > maxCapacity
                              ? 'Overload'
                              : capBadgeClass === 'cap-warning'
                              ? 'Butuh NC'
                              : 'Optimal'}
                          </span>
                        </div>

                        <div
                          className={`slot-core-box ${
                            dragOverZoneKey === `s-${slotIdx}-core` ? 'drop-target-active' : ''
                          }`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverZoneKey(`s-${slotIdx}-core`);
                          }}
                          onDragLeave={() => setDragOverZoneKey(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (draggedItem) handleDropToCore(slotIdx, draggedItem);
                            clearAllDragMarkers();
                          }}
                          onClick={(e) => {
                            if (
                              selectedMoveItem &&
                              selectedMoveItem.type === 'person' &&
                              selectedMoveItem.personType === 'coreNames' &&
                              !rule.isLongshiftToken(selectedMoveItem.personName)
                            ) {
                              e.stopPropagation();
                              handleDropToCore(slotIdx, selectedMoveItem);
                              setSelectedMoveItem(null);
                            }
                          }}
                        >
                          <span className="slot-core-label">Core :</span>
                          {slot.coreNames.length > 0 ? (
                            slot.coreNames.map((c, cIdx) => {
                              const cPayload: DragPayload = {
                                type: 'person',
                                slotIdx,
                                personType: 'coreNames',
                                personName: c,
                                personIdx: cIdx,
                              };
                              const isCoreSel = isSameMovePayload(selectedMoveItem, cPayload);
                              return (
                                <span
                                  key={`core-${c}-${cIdx}`}
                                  className={`person-pill core ${
                                    swapTargetKey === `core-${slotIdx}-${c}` ? 'person-swap-target' : ''
                                  } ${isCoreSel ? 'tap-selected' : ''}`}
                                  draggable
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    setDraggedItem(cPayload);
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setSwapTargetKey(`core-${slotIdx}-${c}`);
                                  }}
                                  onDragLeave={() => setSwapTargetKey(null)}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (draggedItem) {
                                      handlePersonPillSwap(slotIdx, 'coreNames', c, cIdx, draggedItem);
                                    }
                                    clearAllDragMarkers();
                                  }}
                                  onDragEnd={clearAllDragMarkers}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (
                                      selectedMoveItem &&
                                      !isCoreSel &&
                                      selectedMoveItem.type === 'person' &&
                                      selectedMoveItem.personType === 'coreNames' &&
                                      !rule.isLongshiftToken(selectedMoveItem.personName)
                                    ) {
                                      handlePersonPillSwap(slotIdx, 'coreNames', c, cIdx, selectedMoveItem);
                                      setSelectedMoveItem(null);
                                    } else {
                                      toggleSelectMoveItem(cPayload);
                                    }
                                  }}
                                >
                                  <span className="person-id-mono">{c}</span>
                                </span>
                              );
                            })
                          ) : (
                            <span className="person-missing-badge core">Butuh 1 Core</span>
                          )}
                        </div>

                        {ncPersonnel.length > 2 && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              flexWrap: 'wrap',
                              padding: '4px 8px',
                              background: '#fffbeb',
                              border: '1px dashed #fde68a',
                              borderRadius: 6,
                            }}
                          >
                            <span style={{ fontSize: 10, color: '#b45309', fontWeight: 700 }}>
                              Asisten Tambahan:
                            </span>
                            {ncPersonnel.slice(2).map((p) => {
                              const pExtraPayload: DragPayload = {
                                type: 'person',
                                slotIdx,
                                personType: p.type,
                                personName: p.name,
                                personIdx: p.idx,
                              };
                              const isExtraSel = isSameMovePayload(selectedMoveItem, pExtraPayload);
                              return (
                                <span
                                  key={`extra-${p.name}-${p.idx}`}
                                  className={`person-pill noncore ${p.isLs ? 'ls-pill' : ''} ${
                                    isExtraSel ? 'tap-selected' : ''
                                  }`}
                                  draggable
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    setDraggedItem(pExtraPayload);
                                  }}
                                  onDragEnd={clearAllDragMarkers}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSelectMoveItem(pExtraPayload);
                                  }}
                                >
                                  <span className="person-id-mono">{p.name}</span>
                                </span>
                              );
                            })}
                          </div>
                        )}

                        <div className="slot-machines-container">
                          {isMultiPerson ? (
                            <div className="slot-columns-split">
                              {renderCol(ncPersonnel[0] || null, buckets[0] || [], false, 0)}
                              {renderCol(ncPersonnel[1] || null, buckets[1] || [], false, 1)}
                            </div>
                          ) : (
                            <div className="slot-single-col">
                              {renderCol(ncPersonnel[0] || null, slot.machines, true, 0)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {selectedMoveItem && (
              <div className="tap-move-floating-bar" role="status" aria-live="polite">
                <div className="tap-move-bar-info">
                  <span className="tap-move-dot" aria-hidden="true" />
                  <span className="tap-move-label">
                    Dipilih: <strong>{getSelectedMoveLabel(selectedMoveItem)}</strong> · Ketuk CQI tujuan
                  </span>
                </div>
                <div className="tap-move-bar-actions">
                  {selectedMoveItem.slotIdx >= 0 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        handleDropToBoard(-1, -1, selectedMoveItem);
                        setSelectedMoveItem(null);
                      }}
                    >
                      Ke Transit
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => setSelectedMoveItem(null)}
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: OUTPUT PLANNING FINAL */}
        {step === 3 && (
          <div id="stepSection3" className="step-content">
            <section className="card full-screen-output-card">
              <div className="output-controls-symmetrical">
                <div className="output-ctrl-col">
                  <div className="output-ctrl-header">
                    <span className="output-ctrl-label">Tanggal Planning</span>
                    <div className="output-date-quick-chips">
                      <button
                        type="button"
                        className="btn-quick-chip"
                        onClick={() => handleDateQuick('today')}
                      >
                        Hari Ini
                      </button>
                      <button
                        type="button"
                        className="btn-quick-chip"
                        onClick={() => handleDateQuick('tomorrow')}
                      >
                        Besok
                      </button>
                    </div>
                  </div>
                  <div className="output-ctrl-body">
                    <input
                      type="date"
                      id="planningDatePicker"
                      className="output-date-native-input"
                      value={selectedDate}
                      onChange={(e) => {
                        syncManpowerWithPlan(
                          manpower,
                          nclsCount,
                          milStd,
                          supportFg,
                          e.target.value,
                          selectedShift,
                          false
                        );
                      }}
                    />
                    <span className="output-date-text-badge">
                      {formatIndonesianDate(selectedDate)}
                    </span>
                  </div>
                </div>

                <div className="output-ctrl-col">
                  <div className="output-ctrl-header">
                    <span className="output-ctrl-label">Shift Kerja</span>
                    <span className="output-shift-badge">Shift {selectedShift}</span>
                  </div>
                  <div className="output-ctrl-body">
                    <div className="output-shift-segmented">
                      {[1, 2, 3].map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={`btn-shift-segment ${selectedShift === s ? 'active' : ''}`}
                          onClick={() => handleShiftSwitch(s)}
                        >
                          Shift {s}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <textarea
                id="textOutput"
                className="text-output-fullscreen"
                spellCheck={false}
                value={textOutput}
                onChange={(e) => {
                  setTextDirty(true);
                  setTextOutput(e.target.value);
                }}
              />
            </section>
          </div>
        )}
      </div>

      {(step === 2 || step === 3) && (
        <footer
          className={`bottombar config-action-bottombar ${
            step === 2 ? 'is-dashboard-bar' : 'is-output-bar'
          }`}
        >
          {step === 2 && (
            <div
              className="bottombar-actions-row bottombar-actions-row--2"
              role="toolbar"
              aria-label="Aksi Undo dan Redo"
            >
              <button
                type="button"
                className="bottombar-action-btn"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Batalkan perubahan"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 14 4 9l5-5" />
                  <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" />
                </svg>
                <span>Undo</span>
              </button>
              <button
                type="button"
                className="bottombar-action-btn"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Ulangi perubahan"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 14 5-5-5-5" />
                  <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13" />
                </svg>
                <span>Redo</span>
              </button>
            </div>
          )}

          {step === 3 && (
            <div
              className="bottombar-actions-row bottombar-actions-row--2"
              role="toolbar"
              aria-label="Aksi Ekspor Output"
            >
              <button
                type="button"
                className="bottombar-action-btn is-wa"
                onClick={handleShareWhatsApp}
                title="Kirim ke WhatsApp"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
                <span className="action-label-full">Kirim ke WhatsApp</span>
                <span className="action-label-short">WhatsApp</span>
              </button>

              <button
                type="button"
                className="bottombar-action-btn is-open-sheet"
                title="Ekspor file Excel (.xlsx) baru atau lanjutkan file sebelumnya"
                disabled={exportingExcel}
                onClick={handleOpenExportExcelModal}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="8" y1="13" x2="16" y2="13" />
                  <line x1="8" y1="17" x2="16" y2="17" />
                </svg>
                <span className="action-label-full">
                  {exportingExcel ? 'Membuat Excel (.xlsx)...' : 'Ekspor Excel (.xlsx)'}
                </span>
                <span className="action-label-short">
                  {exportingExcel ? 'Membuat...' : 'Excel (.xlsx)'}
                </span>
              </button>
            </div>
          )}
        </footer>
      )}

      {/* OVERFLOW BOTTOM SHEET */}
      {overflowModalOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setOverflowModalOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Kapasitas Maksimal CQI Terlampaui</h3>
                  <p className="sheet-subtitle">
                    {unassignedMachines.length} mesin running belum tercover
                  </p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setOverflowModalOpen(false)}
                  aria-label="Tutup"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="sheet-warn-box">
                Kapasitas riil berdasarkan manpower ({manpowerCapacityReport.totalCore} Core, {manpowerCapacityReport.totalSupport} Support) adalah {manpowerCapacityReport.maxMachineCapacity} mesin. Terdapat {unassignedMachines.length} mesin yang belum teralokasi agar slot tidak kekurangan pendamping (NC/LS). Mesin ini tersimpan di Penyimpanan Sementara.
                {manpowerCapacityReport.recommendedAdditionalSupport > 0 && (
                  <div style={{ marginTop: 6, fontWeight: 600 }}>
                    💡 Rekomendasi: Tambahkan +{manpowerCapacityReport.recommendedAdditionalSupport} Support (Non-Core / Longshift) atau Core Manpower tambahan untuk menampung seluruh mesin.
                  </div>
                )}
              </div>

              <div className="overflow-machines-grid">
                {unassignedMachines.map((m) => (
                  <div key={m.id || m.name} className="uncovered-machine-pill">
                    <span className="m-name">{m.name || m.id}</span>
                    <span className="m-detail">WS: {rule.getWorkstationKey(m)}</span>
                  </div>
                ))}
              </div>

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setOverflowModalOpen(false)}
                >
                  Lanjutkan Manual
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-primary"
                  onClick={handlePaksaMasukCqi}
                >
                  Paksa Masuk CQI
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ZERO CORE WARNING BOTTOM SHEET */}
      {emptyCoreWarningOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setEmptyCoreWarningOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title" style={{ color: '#dc2626' }}>Core Manpower Masih Kosong</h3>
                  <p className="sheet-subtitle">
                    Kapasitas riil saat ini 0 mesin (diperlukan minimal 1 Core Manpower)
                  </p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setEmptyCoreWarningOpen(false)}
                  aria-label="Tutup"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="sheet-warn-box" style={{ background: '#fef2f2', borderColor: '#fca5a5', color: '#991b1b' }}>
                BrainAI tidak dapat membagikan {runningMachines.length} mesin running karena setiap slot CQI wajib dipimpin oleh Core Manpower (kapasitas dasar 4 mesin/Core, atau 2 mesin untuk OT CQI 19). Silakan tambahkan Core Manpower terlebih dahulu.
              </div>

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setEmptyCoreWarningOpen(false)}
                >
                  Tutup
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-primary"
                  onClick={() => {
                    setEmptyCoreWarningOpen(false);
                    setAddMpType('core');
                    setAddMpModalOpen(true);
                  }}
                >
                  + Tambah Core Manpower
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD MANPOWER BOTTOM SHEET (Edge-to-Edge Slide-Up, No Core Full Banner) */}
      {addMpModalOpen && (
        <div
          className="app-sheet-overlay app-sheet-overlay--flush"
          role="dialog"
          aria-modal="true"
          onClick={() => setAddMpModalOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">
                    {addMpType === 'core' ? 'Tambah Core Manpower' : 'Tambah Non-Core Manpower'}
                  </h3>
                  <p className="sheet-subtitle">
                    ID Terdaftar: {mpInputId}
                  </p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setAddMpModalOpen(false)}
                  aria-label="Tutup form"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              {/* Segmented Core / Non-Core Selector */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  className={`mode-tab-btn ${addMpType === 'core' ? 'active' : ''}`}
                  onClick={() => {
                    setAddMpType('core');
                    setAddMpError('');
                    setAddMpNotice('');
                    setMpInputId(getNextDynamicId('core'));
                  }}
                >
                  Core Manpower
                </button>
                <button
                  type="button"
                  className={`mode-tab-btn ${addMpType === 'nonCore' ? 'active' : ''}`}
                  onClick={() => {
                    setAddMpType('nonCore');
                    setAddMpError('');
                    setAddMpNotice('');
                    setMpInputId(getNextDynamicId('nonCore'));
                  }}
                >
                  Non-Core Manpower
                </button>
              </div>

              {addMpError && (
                <div className="sheet-inline-error">{addMpError}</div>
              )}

              {addMpNotice && (
                <div className="sheet-inline-notice">{addMpNotice}</div>
              )}

              {/* Quick Select from Unused Master & Personal Personnel */}
              {unusedMasterList.length > 0 && (
                <div className="sheet-quick-box">
                  <div className="sheet-quick-head">
                    <span className="sheet-quick-label">
                      Pilih Cepat dari Daftar ({unusedMasterList.length})
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleRestoreAllMaster}
                      style={{ padding: '4px 10px', fontSize: 11, minHeight: 28 }}
                    >
                      Pulihkan Semua
                    </button>
                  </div>
                  <div className="sheet-quick-scroll">
                    {unusedMasterList.map((item) => {
                      const isPersonal = personalNamesSet.has(
                        (item.name || '').trim().toLowerCase()
                      );
                      if (isPersonal) {
                        return (
                          <div
                            key={`personal-${item.id || item.name}`}
                            className="sheet-quick-chip-wrap"
                          >
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: '6px 10px', fontSize: 12, flexShrink: 0, fontWeight: 600, minHeight: 36, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                              onClick={() => {
                                setMpInputId(item.id || '');
                                setMpInputName(item.name);
                                setMpInputCqiPrio(item.cqi_priority || '');
                                setMpInputJobPrio(item.job_priority || '');
                                setAddMpError('');
                                setAddMpNotice('');
                              }}
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <line x1="12" y1="5" x2="12" y2="19" />
                                <line x1="5" y1="12" x2="19" y2="12" />
                              </svg>
                              <span>{item.name}</span>
                              <span style={{ opacity: 0.65 }}>({item.id})</span>
                            </button>
                            {onRemovePersonalManpower && (
                              <button
                                type="button"
                                className="sheet-quick-del-btn"
                                title={`Hapus ${item.name} dari daftar akun Anda`}
                                aria-label={`Hapus ${item.name} dari daftar akun Anda`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemovePersonalManpower(addMpType, item.name);
                                }}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <line x1="18" y1="6" x2="6" y2="18" />
                                  <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                              </button>
                            )}
                          </div>
                        );
                      }
                      return (
                        <button
                          key={item.id || item.name}
                          type="button"
                          className="btn"
                          style={{ padding: '6px 10px', fontSize: 12, flexShrink: 0, fontWeight: 600, minHeight: 36, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={() => {
                            setMpInputId(item.id || '');
                            setMpInputName(item.name);
                            setMpInputCqiPrio(item.cqi_priority || '');
                            setMpInputJobPrio(item.job_priority || '');
                            setAddMpError('');
                            setAddMpNotice('');
                          }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          <span>{item.name}</span>
                          <span style={{ opacity: 0.6 }}>({item.id})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Personal Manpower Saved in User Account (shown if any personal items exist and Core is full or currently active) */}
              {personalMpList.length > 0 &&
                (unusedMasterList.length === 0 ||
                  personalMpList.some(
                    (p) =>
                      !unusedMasterList.some(
                        (u) => u.name.trim().toLowerCase() === p.name.trim().toLowerCase()
                      )
                  )) && (
                  <div className="sheet-quick-box">
                    <div className="sheet-quick-head">
                      <span className="sheet-quick-label">
                        Manpower Tersimpan di Akun Anda ({personalMpList.length})
                      </span>
                    </div>
                    <div className="sheet-quick-scroll">
                      {personalMpList.map((item) => (
                        <div
                          key={`saved-${item.id || item.name}`}
                          className="sheet-quick-chip-wrap"
                        >
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '6px 10px', fontSize: 12, flexShrink: 0, fontWeight: 600, minHeight: 36, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            onClick={() => {
                              setMpInputId(item.id || '');
                              setMpInputName(item.name);
                              setMpInputCqiPrio(item.cqi_priority || '');
                              setMpInputJobPrio(item.job_priority || '');
                              setAddMpError('');
                              setAddMpNotice('');
                            }}
                          >
                            <span>{item.name}</span>
                            <span style={{ opacity: 0.65 }}>({item.id})</span>
                          </button>
                          {onRemovePersonalManpower && (
                            <button
                              type="button"
                              className="sheet-quick-del-btn"
                              title={`Hapus ${item.name} dari daftar akun Anda`}
                              aria-label={`Hapus ${item.name} dari daftar akun Anda`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemovePersonalManpower(addMpType, item.name);
                              }}
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {/* Simple Form */}
              <form onSubmit={handleSubmitAddManpower} className="sheet-form-stack">
                <div className="sheet-field">
                  <label>Nama Manpower</label>
                  <input
                    type="text"
                    required
                    className="sheet-input"
                    placeholder="Masukkan nama personel..."
                    value={mpInputName}
                    onChange={(e) => {
                      setMpInputName(e.target.value);
                      if (addMpError) setAddMpError('');
                      if (addMpNotice) setAddMpNotice('');
                    }}
                  />
                </div>

                <div className="sheet-grid-2">
                  <div className="sheet-field">
                    <label>ID Personel</label>
                    <input
                      type="text"
                      required
                      className="sheet-input"
                      value={mpInputId}
                      onChange={(e) => setMpInputId(e.target.value)}
                    />
                  </div>
                  <div className="sheet-field">
                    <label>CQI Prioritas</label>
                    <input
                      type="text"
                      className="sheet-input"
                      placeholder="Opsional (19 / 24)"
                      value={mpInputCqiPrio}
                      onChange={(e) => setMpInputCqiPrio(e.target.value)}
                    />
                  </div>
                </div>

                <div className="sheet-actions-row">
                  <button
                    type="button"
                    className="sheet-btn sheet-btn-secondary"
                    onClick={() => setAddMpModalOpen(false)}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="sheet-btn sheet-btn-primary"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Simpan &amp; Tambahkan</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* RESET PLAN WARNING BOTTOM SHEET */}
      {planResetModalOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 2550 }}
          onClick={() => setPlanResetModalOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Peringatan Reset Planning</h3>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setPlanResetModalOpen(false)}
                  aria-label="Tutup peringatan"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
              <p className="sheet-body-text">
                Mengatur ulang papan akan menimpa susunan manual saat ini. Lanjutkan?
              </p>
              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setPlanResetModalOpen(false)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-danger"
                  onClick={() => {
                    const act = pendingResetAction;
                    setPlanResetModalOpen(false);
                    setPendingResetAction(null);
                    if (act) act();
                  }}
                >
                  Ya, Lanjutkan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* UNASSIGNED MACHINES WARNING BOTTOM SHEET */}
      {unassignedWarningOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 2550 }}
          onClick={() => setUnassignedWarningOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Mesin Belum Teralokasi</h3>
                  <p className="sheet-subtitle">
                    {unassignedMachines.length} mesin running belum masuk meja CQI
                  </p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setUnassignedWarningOpen(false)}
                  aria-label="Tutup"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="sheet-info-box" style={{ maxHeight: 160, overflowY: 'auto' }}>
                {unassignedMachines.map((m) => (
                  <div key={m.id || m.name} style={{ fontSize: 13 }}>
                    <strong>{m.name || m.id}</strong> · LINE {rule.getWorkstationKey(m)}
                  </div>
                ))}
              </div>

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setUnassignedWarningOpen(false)}
                >
                  Kembali ke Dashboard
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-warning"
                  onClick={() => {
                    setUnassignedWarningOpen(false);
                    setTextDirty(false);
                    setStep(3);
                  }}
                >
                  Tetap Lanjutkan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD CQI SLOT BOTTOM SHEET */}
      {addCqiModalOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 2520 }}
          onClick={() => setAddCqiModalOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Tambah Kartu CQI Kosong</h3>
                  <p className="sheet-subtitle">
                    {unusedReadyCqis.length} meja READY tersedia
                  </p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setAddCqiModalOpen(false)}
                  aria-label="Tutup"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="sheet-form-stack">
                <div className="sheet-field">
                  <label>Pilih Meja CQI</label>
                  <select
                    className="sheet-input"
                    value={selectedAddCqiId}
                    onChange={(e) => setSelectedAddCqiId(e.target.value)}
                  >
                    {unusedReadyCqis.length > 0 && (
                      <optgroup label="--- DAFTAR CQI AKTIF / READY ---">
                        {unusedReadyCqis.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({rule.getCqiPrimaryLine(c)}) - READY
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {unusedOffCqis.length > 0 && (
                      <optgroup label="--- CQI CADANGAN / OFF (AKTIFKAN) ---">
                        {unusedOffCqis.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({rule.getCqiPrimaryLine(c)}) - [Aktifkan CQI]
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setAddCqiModalOpen(false)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-primary"
                  disabled={!selectedAddCqiId}
                  onClick={confirmAddCqiSlot}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Tambahkan ke Dashboard</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EXPORT EXCEL (.xlsx) BOTTOM SHEET */}
      {excelExportModalOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 2530 }}
          onClick={() => !exportingExcel && setExcelExportModalOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Ekspor Excel (.xlsx)</h3>
                  <p className="sheet-subtitle">
                    Buat file baru (1 sheet {formatPlanSheetName(selectedDate)}) atau lanjutkan file pertama
                  </p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  disabled={exportingExcel}
                  onClick={() => setExcelExportModalOpen(false)}
                  aria-label="Tutup"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="sheet-info-box">
                <div className="sheet-info-row">
                  <span className="sheet-info-label">Nama Sheet</span>
                  <span className="sheet-info-value">{formatPlanSheetName(selectedDate)}</span>
                </div>
                <div className="sheet-info-row">
                  <span className="sheet-info-label">Tanggal &amp; Shift</span>
                  <span className="sheet-info-value">
                    {formatIndonesianDate(selectedDate)} · Shift {selectedShift}
                  </span>
                </div>
                <div className="sheet-info-row">
                  <span className="sheet-info-label">Format</span>
                  <span className="sheet-info-value">
                    NO, CQI, LINE, CORE, NON-CORE / (LS), MESIN TERALOKASI
                  </span>
                </div>
              </div>

              <p className="sheet-body-text">
                Pilih <strong>Lanjutkan File Sebelumnya</strong> lalu pilih file Excel (.xlsx) pertama
                Anda untuk menambahkan perencanaan ini sebagai sheet baru ({formatPlanSheetName(selectedDate)}) di dalam file yang sama.
              </p>

              {excelExportFeedback && (
                <div
                  className="sheet-info-box"
                  style={{
                    borderColor: excelExportFeedback.type === 'success' ? '#10b981' : '#ef4444',
                    backgroundColor:
                      excelExportFeedback.type === 'success'
                        ? 'rgba(16, 185, 129, 0.1)'
                        : 'rgba(239, 68, 68, 0.1)',
                    color: excelExportFeedback.type === 'success' ? '#047857' : '#b91c1c',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {excelExportFeedback.message}
                </div>
              )}

              <input
                ref={appendExcelInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                style={{ display: 'none' }}
                onChange={handleAppendExcelFileChange}
              />

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-primary"
                  disabled={exportingExcel}
                  onClick={() => void handleExportExcel(null)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="12" y1="18" x2="12" y2="12" />
                    <line x1="9" y1="15" x2="15" y2="15" />
                  </svg>
                  <span>{exportingExcel ? 'Memproses...' : 'Buat File Baru'}</span>
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-teal"
                  disabled={exportingExcel}
                  onClick={() => appendExcelInputRef.current?.click()}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  <span>{exportingExcel ? 'Memproses...' : 'Lanjutkan File Sebelumnya'}</span>
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  disabled={exportingExcel}
                  onClick={() => setExcelExportModalOpen(false)}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
