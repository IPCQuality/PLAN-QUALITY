import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  mergeAiLearningEntries,
  setLearnedPairs,
} from './engine/brain';
import {
  clearAllLocalAppData,
  loadLocalAiWeights,
  loadLocalCustomManpower,
  loadLocalMasterAiRules,
  loadOrSeedLocalManpower,
  loadOrSeedLocalMap,
  loadOrSeedLocalWorkspace,
  mergeManpowerRosterLists,
  saveLocalCustomManpower,
  saveLocalMap,
  saveLocalPlanAndLearn,
  saveLocalWorkspace,
} from './services/localStorageService';
import {
  ActivePlanning,
  AiLearningEntry,
  CqiNode,
  LabelNode,
  MachineNode,
  ManpowerPerson,
  ManpowerRosterStrings,
  MasterAiLearningEntry,
  WorkspaceState,
} from './types/planning';
import { AppLogo } from './components/AppLogo';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LiveMapView, FullMapData, MapLineBox } from './components/LiveMapView';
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

function applyWorkspaceToMapData(base: FullMapData, ws: WorkspaceState): FullMapData {
  const mStatus = ws.machinesStatus || {};
  const cStatus = ws.cqisStatus || {};

  const machines = base.machines.map((m) => {
    const st = mStatus[m.id] || m.status || 'OFF';
    return {
      ...m,
      status: st === 'ON' ? 'RUNNING' : st,
    };
  });

  const cqis = base.cqis.map((c) => {
    const st = cStatus[c.id] || c.status || 'OFF';
    return {
      ...c,
      status: st === 'ON' ? 'READY' : st,
    };
  });

  return { machines, cqis, labels: base.labels, lines: base.lines };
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
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [view, setView] = useState<'map' | 'config'>('map');
  const [storageNotice, setStorageNotice] = useState<string | null>(null);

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
  const [localAiWeights, setLocalAiWeights] = useState<AiLearningEntry[]>([]);
  const [aiEntries, setAiEntries] = useState<AiLearningEntry[]>([]);
  const [resetSeed, setResetSeed] = useState(0);

  const latestWorkspaceRef = useRef<WorkspaceState | null>(null);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('planliquid_theme', next);
        localStorage.setItem('mapliquid_theme', next);
        localStorage.setItem('theme', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const persistWorkspace = useCallback((nextWs: WorkspaceState) => {
    latestWorkspaceRef.current = nextWs;
    const ok = saveLocalWorkspace(nextWs);
    if (!ok) {
      setStorageNotice('Penyimpanan browser penuh. Hapus data lama jika perubahan tidak tersimpan.');
    }
  }, []);

  // Bootstrap all map, manpower, active planning, and AI learning weights from localStorage (seeded from ./data/*.json)
  useEffect(() => {
    let cancelled = false;

    const bootstrapLocalApp = async () => {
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
        const seedMp = buildDefaultManpowerFromJson(rawMp);

        const localMap = loadOrSeedLocalMap(seedMap);
        const localMasterMp = loadOrSeedLocalManpower(seedMp.master);
        const localCustomMp = loadLocalCustomManpower();
        const mpDefaults = buildDefaultManpowerFromJson(localMasterMp);

        const initialNclsCount = 6;
        const loadedWs = loadOrSeedLocalWorkspace(
          mpDefaults.roster,
          mpDefaults.milStd,
          mpDefaults.supportFg,
          initialNclsCount
        );

        const loadedOt = Array.isArray(loadedWs.manpower?.ot)
          ? loadedWs.manpower.ot
          : mpDefaults.roster.ot;
        const loadedWw = Array.isArray(loadedWs.manpower?.ww)
          ? loadedWs.manpower.ww
          : mpDefaults.roster.ww;
        const specFilter = new Set([
          ...loadedOt.map((n) => n.trim().toLowerCase()),
          ...loadedWw.map((n) => n.trim().toLowerCase()),
        ]);
        const rawCore = Array.isArray(loadedWs.manpower?.core)
          ? loadedWs.manpower.core
          : mpDefaults.roster.core;
        const dedupedCore = Array.from(
          new Set(rawCore.map((n) => n.trim()).filter((n) => n && !specFilter.has(n.toLowerCase())))
        );
        const maxInitialCore = Math.max(0, 15 - loadedOt.length - loadedWw.length);
        const finalCore = dedupedCore.slice(0, maxInitialCore);

        const normalizedWs: WorkspaceState = {
          ...loadedWs,
          manpower: {
            core: finalCore,
            ot: loadedOt,
            ww: loadedWw,
            nonCore: Array.isArray(loadedWs.manpower?.nonCore)
              ? loadedWs.manpower.nonCore
              : mpDefaults.roster.nonCore,
            qcPassed: Array.isArray(loadedWs.manpower?.qcPassed)
              ? loadedWs.manpower.qcPassed
              : mpDefaults.roster.qcPassed,
          },
        };

        const canonicalAi = loadLocalMasterAiRules(localMap.machines, localMap.cqis);
        const savedWeights = loadLocalAiWeights();
        const mergedAi = mergeAiLearningEntries(canonicalAi, savedWeights);

        if (cancelled) return;

        setBaseMapData(localMap);
        setBaseMasterManpower(mpDefaults.master);
        setPersonalManpower(localCustomMp);
        setMapData(applyWorkspaceToMapData(localMap, normalizedWs));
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

        setMasterAiEntries(canonicalAi);
        setLocalAiWeights(savedWeights);
        setAiEntries(mergedAi);
        setLearnedPairs(mergedAi);
        setWorkspaceReady(true);
      } catch (err) {
        console.error('Bootstrap lokal gagal:', err);
        if (!cancelled) {
          setStorageNotice('Sebagian data default gagal dimuat. Coba muat ulang halaman.');
          setWorkspaceReady(true);
        }
      }
    };

    void bootstrapLocalApp();
    return () => {
      cancelled = true;
    };
  }, [resetSeed]);

  // Update map statuses & save any layout structure edits locally
  const handleUpdateMapData = useCallback(
    (nextMap: FullMapData, clearedPlan: boolean) => {
      setMapData(nextMap);

      if (hasMapStructureChanged(nextMap, baseMapData)) {
        const cleanLayout: FullMapData = {
          machines: nextMap.machines.map((m) => ({ ...m, status: 'OFF' })),
          cqis: nextMap.cqis.map((c) => ({ ...c, status: 'OFF' })),
          labels: nextMap.labels,
          lines: nextMap.lines,
        };
        setBaseMapData(cleanLayout);
        saveLocalMap(cleanLayout);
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
        persistWorkspace(nextWs);
        return nextWs;
      });
    },
    [baseMapData, activePlanning, persistWorkspace]
  );

  // Add/update custom Manpower Core or Non-Core directly in browser localStorage
  const handleAddPersonalManpower = useCallback(
    (type: 'core' | 'nonCore', person: ManpowerPerson) => {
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
        if (!saveLocalCustomManpower(nextPersonal)) {
          setStorageNotice('Gagal menyimpan daftar manpower ke penyimpanan browser.');
        }
        return nextPersonal;
      });
    },
    []
  );

  // Remove custom Manpower Core or Non-Core directly from browser localStorage
  const handleRemovePersonalManpower = useCallback(
    (type: 'core' | 'nonCore', personName: string) => {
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
        if (!saveLocalCustomManpower(nextPersonal)) {
          setStorageNotice('Gagal memperbarui daftar manpower di penyimpanan browser.');
        }
        return nextPersonal;
      });
    },
    []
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
        persistWorkspace(nextWs);
        return nextWs;
      });
    },
    [persistWorkspace]
  );

  const handleUpdateActivePlanning = useCallback(
    (nextPlan: ActivePlanning | null) => {
      setActivePlanning(nextPlan);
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
        persistWorkspace(nextWs);
        return nextWs;
      });
    },
    [persistWorkspace]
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
      const runningMacs = mapData.machines.filter((m) => m.status === 'RUNNING');
      const { nextWeights, savedOk } = saveLocalPlanAndLearn(
        plan,
        runningMacs,
        textOutput,
        localAiWeights
      );

      if (!savedOk) {
        setStorageNotice('Gagal menyimpan histori planning ke penyimpanan browser.');
      }

      setLocalAiWeights(nextWeights);
      const mergedAi = mergeAiLearningEntries(masterAiEntries, nextWeights);
      setAiEntries(mergedAi);
      setLearnedPairs(mergedAi);
    },
    [mapData.machines, localAiWeights, masterAiEntries]
  );

  const handleResetLocalData = useCallback(() => {
    clearAllLocalAppData();
    setActivePlanning(null);
    setView('map');
    setResetSeed((n) => n + 1);
  }, []);

  if (!workspaceReady || !workspace) {
    return (
      <div className="auth-gate-screen">
        <div className="auth-gate-card">
          <div className="auth-loading-logo-wrap">
            <AppLogo size={64} />
          </div>
          <div className="auth-gate-brand">PLAN LIQUID 3</div>
          <p className="auth-gate-subtitle">
            Menyiapkan data lokal denah, manpower &amp; planning...
          </p>
          <div className="auth-loading-spinner-row" role="status" aria-live="polite">
            <span className="auth-loading-spinner" aria-hidden="true" />
            <span>Memuat...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {view === 'map' ? (
        <LiveMapView
          theme={theme}
          mapData={mapData}
          activePlanning={activePlanning}
          onUpdateMapData={handleUpdateMapData}
          onGoToConfig={() => setView('config')}
          onToggleTheme={handleToggleTheme}
          onResetLocalData={handleResetLocalData}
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
      {storageNotice && (
        <div className="sync-error-toast" role="alert">
          <span>{storageNotice}</span>
          <button
            type="button"
            className="sync-error-close"
            onClick={() => setStorageNotice(null)}
            aria-label="Tutup peringatan"
          >
            ×
          </button>
        </div>
      )}
      <OfflineIndicator />
    </>
  );
};

export default App;
