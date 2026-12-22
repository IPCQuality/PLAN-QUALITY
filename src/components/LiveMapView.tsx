import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rule } from '../engine/brain';
import { ADMIN_EMAIL } from '../lib/firebase';
import {
  AccessRequestRecord,
  AccessRequestStatus,
  ActivePlanning,
  CqiNode,
  LabelNode,
  MachineNode,
  PlanSlot,
  UserRole,
} from '../types/planning';
import { syncModalScrollLockFromDom } from '../utils/scrollLock';
import { PWAInstallButton } from './PWAInstallButton';

export interface MapLineBox {
  id: string;
  name: string;
  row: number;
  col: number;
  width: number;
  height: number;
  borderColor?: string;
  textColor?: string;
}

export interface FullMapData {
  machines: (MachineNode & { qtytimbang?: number })[];
  cqis: (CqiNode & { priority?: string[] })[];
  labels: LabelNode[];
  lines: MapLineBox[];
}

export interface AppUserSummary {
  uid: string;
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
  photoURL: string | null;
  providerData: Array<{ providerId: string; photoURL?: string | null }>;
}

interface LiveMapViewProps {
  user: AppUserSummary;
  userRole?: UserRole;
  theme: 'light' | 'dark';
  mapData: FullMapData;
  activePlanning: ActivePlanning | null;
  isAdmin?: boolean;
  accessRequests?: AccessRequestRecord[];
  accessRequestsCounts?: Record<AccessRequestStatus, number>;
  accessRequestsHasMore?: boolean;
  accessRequestsLoading?: boolean;
  accessRequestsLoadingMore?: boolean;
  accessRequestsError?: string | null;
  accessReviewBusyId?: string | null;
  onLoadAccessRequests?: (tab: AccessRequestStatus, refreshCounts?: boolean) => void;
  onLoadMoreAccessRequests?: () => void;
  onReviewAccessRequest?: (userId: string, status: 'approved' | 'rejected') => void;
  onUpdateMapData: (next: FullMapData, clearedPlan: boolean) => void;
  onGoToConfig: () => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
}

interface Pt {
  row: number;
  col: number;
  isFrontAisle?: boolean;
  isDirectLane?: boolean;
}

function simplifyCollinear(pts: Pt[]): Pt[] {
  if (!pts || pts.length <= 1) return pts || [];
  const dedup: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const last = dedup[dedup.length - 1];
    const p = pts[i];
    if (Math.abs(last.row - p.row) > 0.01 || Math.abs(last.col - p.col) > 0.01) {
      dedup.push(p);
    }
  }
  if (dedup.length <= 2) return dedup;
  const res: Pt[] = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const prev = res[res.length - 1];
    const curr = dedup[i];
    const next = dedup[i + 1];
    const d1R = Math.sign(curr.row - prev.row);
    const d1C = Math.sign(curr.col - prev.col);
    const d2R = Math.sign(next.row - curr.row);
    const d2C = Math.sign(next.col - curr.col);
    if (d1R !== d2R || d1C !== d2C) {
      res.push(curr);
    }
  }
  res.push(dedup[dedup.length - 1]);
  return res;
}

function buildRoundedPath(pts: { x: number; y: number }[], radius = 10): string {
  if (!pts || pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const v1 = { x: curr.x - prev.x, y: curr.y - prev.y };
    const v2 = { x: next.x - curr.x, y: next.y - curr.y };
    const len1 = Math.hypot(v1.x, v1.y);
    const len2 = Math.hypot(v2.x, v2.y);
    if (len1 < 0.001 || len2 < 0.001) continue;
    const u1 = { x: v1.x / len1, y: v1.y / len1 };
    const u2 = { x: v2.x / len2, y: v2.y / len2 };
    if (u1.x * u2.x + u1.y * u2.y > 0.98) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      continue;
    }
    const r = Math.min(radius, len1 / 2, len2 / 2);
    const startTurn = { x: curr.x - u1.x * r, y: curr.y - u1.y * r };
    const endTurn = { x: curr.x + u2.x * r, y: curr.y + u2.y * r };
    d += ` L ${startTurn.x.toFixed(1)} ${startTurn.y.toFixed(1)}`;
    d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${endTurn.x.toFixed(1)} ${endTurn.y.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export const LiveMapView: React.FC<LiveMapViewProps> = ({
  user,
  userRole,
  theme,
  mapData,
  activePlanning,
  isAdmin = false,
  accessRequests = [],
  accessRequestsCounts = { pending: 0, approved: 0, rejected: 0 },
  accessRequestsHasMore = false,
  accessRequestsLoading = false,
  accessRequestsLoadingMore = false,
  accessRequestsError = null,
  accessReviewBusyId = null,
  onLoadAccessRequests,
  onLoadMoreAccessRequests,
  onReviewAccessRequest,
  onUpdateMapData,
  onGoToConfig,
  onToggleTheme,
  onSignOut,
}) => {
  const [sideOpen, setSideOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(
    Boolean(activePlanning?.slots && activePlanning.slots.length > 0)
  );
  const [zoom, setZoom] = useState<number>(0.75);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminQueueTab, setAdminQueueTab] = useState<AccessRequestStatus>('pending');
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [activeLineTab, setActiveLineTab] = useState<string>('LINE A');

  const isVerifiedAdmin = useMemo(
    () =>
      Boolean(
        isAdmin &&
          user?.emailVerified &&
          user.email?.trim().toLowerCase() === ADMIN_EMAIL
      ),
    [isAdmin, user]
  );

  const lastLoadedQueueKeyRef = useRef<string>('');

  // Lazy-load admin verification queue once per modal open / tab switch
  useEffect(() => {
    if (!settingsOpen || !isVerifiedAdmin) {
      lastLoadedQueueKeyRef.current = '';
      return;
    }
    const key = adminQueueTab;
    if (lastLoadedQueueKeyRef.current === key) return;
    const isInitialOpen = lastLoadedQueueKeyRef.current === '';
    lastLoadedQueueKeyRef.current = key;
    onLoadAccessRequests?.(adminQueueTab, isInitialOpen);
  }, [settingsOpen, isVerifiedAdmin, adminQueueTab, onLoadAccessRequests]);

  const userPhotoUrl = useMemo(
    () =>
      user?.photoURL ||
      user?.providerData?.find((p) => Boolean(p?.photoURL))?.photoURL ||
      '',
    [user]
  );

  const isGoogleLinked = useMemo(
    () => Boolean(user?.providerData?.some((p) => p.providerId === 'google.com')),
    [user]
  );

  useEffect(() => {
    setAvatarLoadError(false);
  }, [userPhotoUrl]);

  const pendingAccessCount = accessRequestsCounts.pending;
  const approvedAccessCount = accessRequestsCounts.approved;
  const rejectedAccessCount = accessRequestsCounts.rejected;
  const filteredAccessRequests = useMemo(
    () => accessRequests.filter((r) => r.status === adminQueueTab),
    [accessRequests, adminQueueTab]
  );

  const [hudCoords, setHudCoords] = useState('Grid: Siap');
  const [snapDragPos, setSnapDragPos] = useState<{ row: number; col: number } | null>(null);
  const [draggedNode, setDraggedNode] = useState<{ id: string; type: 'machine' | 'cqi' | 'label' | 'line' } | null>(null);

  const [pendingResetAction, setPendingResetAction] = useState<(() => void) | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; type: 'machine' | 'cqi' | 'label' | 'line'; name: string } | null>(null);

  // Node Editor Modal State
  const [nodeModalOpen, setNodeModalOpen] = useState(false);
  const [nodeFormError, setNodeFormError] = useState('');
  const [nodeModalType, setNodeModalType] = useState<'machine' | 'cqi' | 'label' | 'line'>('machine');
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formRow, setFormRow] = useState(1);
  const [formCol, setFormCol] = useState(1);
  const [formWidth, setFormWidth] = useState(4);
  const [formHeight, setFormHeight] = useState(4);
  const [formBorder, setFormBorder] = useState('#3b82f6');
  const [formText, setFormText] = useState('#60a5fa');
  const [formCluster, setFormCluster] = useState('');
  const [formQty, setFormQty] = useState(8);
  const [formPrio, setFormPrio] = useState('');

  // Resize line state
  const [resizeBadgeText, setResizeBadgeText] = useState('');
  const resizingRef = useRef<{
    lineId: string;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const mapViewportRef = useRef<HTMLDivElement>(null);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, sl: 0, st: 0 });
  const touchPinchRef = useRef({ dist: 0, zoom: 1, panning: false });
  const focusAnimRafRef = useRef<number | null>(null);
  const pendingFocusRef = useRef<{ groupTitle: string; targetZoom: number } | null>(null);

  const activeSlots: PlanSlot[] = useMemo(() => activePlanning?.slots || [], [activePlanning]);

  useEffect(() => {
    if (activeSlots.length > 0) {
      setShowHeatmap(true);
    } else {
      setShowHeatmap(false);
    }
  }, [activeSlots.length]);

  const { totalRows, totalCols } = useMemo(() => {
    let maxR = 20;
    let maxC = 55;
    const check = (r = 0, c = 0) => {
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
    };
    mapData.machines.forEach((n) => check(n.row ?? n.position?.row, n.col ?? n.position?.col));
    mapData.cqis.forEach((n) => check(n.row ?? n.position?.row, n.col ?? n.position?.col));
    mapData.labels.forEach((n) => check(n.row, n.col));
    mapData.lines.forEach((l) => check((l.row || 1) + (l.height || 1) - 1, (l.col || 1) + (l.width || 1) - 1));
    const buffer = editMode ? 10 : 2;
    return { totalRows: maxR + buffer, totalCols: maxC + buffer };
  }, [mapData, editMode]);

  const calculateAutoFillZoom = useCallback(() => {
    const gridW = 40 + totalCols * 78;
    const gridH = 28 + totalRows * 52;
    const vp = mapViewportRef.current;
    const vpW = vp && vp.clientWidth > 0 ? vp.clientWidth : window.innerWidth - 32;
    const vpH = vp && vp.clientHeight > 0 ? vp.clientHeight : window.innerHeight - 115;
    const mx = Math.max(160, vpW - 36) / (gridW + 30);
    const my = Math.max(160, vpH - 36) / (gridH + 30);
    const fillZoom = Math.max(mx, my);
    if (!isFinite(fillZoom) || fillZoom <= 0) return 0.75;
    return Math.max(0.35, Math.min(1.15, fillZoom));
  }, [totalCols, totalRows]);

  useEffect(() => {
    setZoom(calculateAutoFillZoom());
  }, [calculateAutoFillZoom]);

  const confirmPlanResetIfNeeded = useCallback(
    (cb: () => void) => {
      if (activeSlots.length === 0) {
        cb();
      } else {
        setPendingResetAction(() => cb);
      }
    },
    [activeSlots.length]
  );

  // Machine & CQI stats
  const runningCount = mapData.machines.filter((m) => m.status === 'RUNNING').length;
  const readyCount = mapData.cqis.filter((c) => c.status === 'READY').length;

  // Workstation groups in Side Panel
  const wsGroups = useMemo(() => {
    const baseGroups = [
      { title: 'LINE A', keys: ['0A', '1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A', '9A', '10A'] },
      { title: 'LINE B', keys: ['0B', '1B', '2B', '3B', '4B', '5B', '6B', '7B', '8B', '9B', '10B', '11B'] },
      { title: 'LINE C', keys: ['1C', '2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', '10C'] },
      { title: 'LAINNYA', keys: ['WW', 'OT'] },
    ];
    const known = new Set(baseGroups.flatMap((g) => g.keys));
    mapData.machines.forEach((m) => {
      const ws = (rule.getWorkstationKey(m) || '').toUpperCase();
      if (ws && !known.has(ws)) {
        baseGroups[3].keys.push(ws);
        known.add(ws);
      }
    });
    return baseGroups;
  }, [mapData.machines]);

  const getMachinesByWs = useCallback(
    (wsKey: string) =>
      mapData.machines.filter((m) => (rule.getWorkstationKey(m) || '').toUpperCase() === wsKey.toUpperCase()),
    [mapData.machines]
  );

  const cancelFocusAnimation = useCallback(() => {
    if (focusAnimRafRef.current !== null) {
      window.cancelAnimationFrame(focusAnimRafRef.current);
      focusAnimRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cancelFocusAnimation();
  }, [cancelFocusAnimation]);

  const animateScrollToGroup = useCallback(
    (groupTitle: string, targetZoom: number) => {
      const vp = mapViewportRef.current;
      if (!vp) return;

      cancelFocusAnimation();

      const group = wsGroups.find((g) => g.title === groupTitle);
      const groupMachines = group
        ? mapData.machines.filter((m) =>
            group.keys.includes((rule.getWorkstationKey(m) || '').toUpperCase())
          )
        : [];

      const normTitle = groupTitle.trim().toUpperCase();
      const matchingLines = mapData.lines.filter((ln) => {
        const lName = (ln.name || '').trim().toUpperCase();
        if (normTitle === 'LAINNYA') {
          return lName !== 'LINE A' && lName !== 'LINE B' && lName !== 'LINE C';
        }
        return lName === normTitle;
      });

      let minR = Infinity;
      let maxR = -Infinity;
      let minC = Infinity;
      let maxC = -Infinity;

      matchingLines.forEach((ln) => {
        const r = ln.row || 1;
        const c = ln.col || 1;
        const h = Math.max(1, ln.height || 1);
        const w = Math.max(1, ln.width || 1);
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r + h - 1);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c + w - 1);
      });

      groupMachines.forEach((m) => {
        const r = m.row ?? m.position?.row ?? 1;
        const c = m.col ?? m.position?.col ?? 1;
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
      });

      if (!isFinite(minR) || !isFinite(minC)) return;

      const wrapper = vp.querySelector('#gridWrapper') as HTMLElement | null;
      const cs = wrapper ? window.getComputedStyle(wrapper) : null;
      const padLeft = cs ? parseFloat(cs.paddingLeft) || 20 : 20;
      const padTop = cs ? parseFloat(cs.paddingTop) || 20 : 20;

      const boxLeft = 40 + (minC - 1) * 78;
      const boxRight = 40 + maxC * 78;
      const boxTop = 28 + (minR - 1) * 52;
      const boxBottom = 28 + maxR * 52;

      const centerGridX = (boxLeft + boxRight) / 2;
      const centerGridY = (boxTop + boxBottom) / 2;

      const currentGridW = 40 + totalCols * 78;
      const currentGridH = 28 + totalRows * 52;
      const contentW = (currentGridW + 40) * targetZoom;
      const contentH = (currentGridH + 40) * targetZoom;
      const maxLeft = Math.max(0, Math.max(vp.scrollWidth, contentW) - vp.clientWidth);
      const maxTop = Math.max(0, Math.max(vp.scrollHeight, contentH) - vp.clientHeight);

      const targetLeft = Math.max(
        0,
        Math.min(maxLeft, padLeft + centerGridX * targetZoom - vp.clientWidth / 2)
      );
      const targetTop = Math.max(
        0,
        Math.min(maxTop, padTop + centerGridY * targetZoom - vp.clientHeight / 2)
      );

      const startLeft = vp.scrollLeft;
      const startTop = vp.scrollTop;
      const deltaLeft = targetLeft - startLeft;
      const deltaTop = targetTop - startTop;

      if (Math.hypot(deltaLeft, deltaTop) < 1) {
        vp.scrollLeft = targetLeft;
        vp.scrollTop = targetTop;
        return;
      }

      const durationMs = 420;
      const startTime = performance.now();

      const stepFrame = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        vp.scrollLeft = startLeft + deltaLeft * eased;
        vp.scrollTop = startTop + deltaTop * eased;
        if (progress < 1) {
          focusAnimRafRef.current = window.requestAnimationFrame(stepFrame);
        } else {
          focusAnimRafRef.current = null;
        }
      };

      focusAnimRafRef.current = window.requestAnimationFrame(stepFrame);
    },
    [cancelFocusAnimation, mapData.lines, mapData.machines, totalCols, totalRows, wsGroups]
  );

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    if (Math.abs(zoom - pending.targetZoom) <= 0.01) {
      pendingFocusRef.current = null;
      animateScrollToGroup(pending.groupTitle, zoom);
    }
  }, [zoom, animateScrollToGroup]);

  const handleSelectLineTab = useCallback(
    (groupTitle: string) => {
      setActiveLineTab(groupTitle);
      const defaultZoom = calculateAutoFillZoom();
      if (Math.abs(zoom - defaultZoom) > 0.004) {
        pendingFocusRef.current = { groupTitle, targetZoom: defaultZoom };
        setZoom(defaultZoom);
      } else {
        animateScrollToGroup(groupTitle, zoom);
      }
    },
    [animateScrollToGroup, calculateAutoFillZoom, zoom]
  );

  const toggleWorkstation = (wsKey: string) => {
    confirmPlanResetIfNeeded(() => {
      const list = getMachinesByWs(wsKey);
      if (list.length === 0) return;
      const allRunning = list.every((m) => m.status === 'RUNNING');
      const nextStatus = allRunning ? 'OFF' : 'RUNNING';
      const ids = new Set(list.map((m) => m.id));
      const nextMachines = mapData.machines.map((m) => (ids.has(m.id) ? { ...m, status: nextStatus } : m));
      onUpdateMapData({ ...mapData, machines: nextMachines }, true);
    });
  };

  const toggleGroupWorkstations = (title: string) => {
    confirmPlanResetIfNeeded(() => {
      const grp = wsGroups.find((g) => g.title === title);
      if (!grp) return;
      const keySet = new Set(grp.keys.map((k) => k.toUpperCase()));
      const grpMachines = mapData.machines.filter((m) => keySet.has(rule.getWorkstationKey(m).toUpperCase()));
      if (grpMachines.length === 0) return;
      const allRunning = grpMachines.every((m) => m.status === 'RUNNING');
      const nextStatus = allRunning ? 'OFF' : 'RUNNING';
      const ids = new Set(grpMachines.map((m) => m.id));
      const nextMachines = mapData.machines.map((m) => (ids.has(m.id) ? { ...m, status: nextStatus } : m));
      onUpdateMapData({ ...mapData, machines: nextMachines }, true);
    });
  };

  const setAllMachinesStatus = (status: 'RUNNING' | 'OFF') => {
    confirmPlanResetIfNeeded(() => {
      const nextMachines = mapData.machines.map((m) => ({ ...m, status }));
      onUpdateMapData({ ...mapData, machines: nextMachines }, true);
    });
  };

  const setAllCqisStatus = (status: 'READY' | 'OFF') => {
    confirmPlanResetIfNeeded(() => {
      const nextCqis = mapData.cqis.map((c) => ({ ...c, status }));
      onUpdateMapData({ ...mapData, cqis: nextCqis }, true);
    });
  };

  const cycleNodeStatus = (nodeId: string, type: 'machine' | 'cqi') => {
    confirmPlanResetIfNeeded(() => {
      if (type === 'machine') {
        const nextMachines = mapData.machines.map((m) =>
          m.id === nodeId ? { ...m, status: m.status === 'RUNNING' ? 'OFF' : 'RUNNING' } : m
        );
        onUpdateMapData({ ...mapData, machines: nextMachines }, true);
      } else {
        const nextCqis = mapData.cqis.map((c) =>
          c.id === nodeId ? { ...c, status: c.status === 'READY' ? 'OFF' : 'READY' } : c
        );
        onUpdateMapData({ ...mapData, cqis: nextCqis }, true);
      }
    });
  };

  // Assignments & Heatmap State
  const heatmapInfo = useMemo(() => {
    const assignments = new Map<string, CqiNode>();
    const plannedCqiIds = new Set<string>();
    const cqiShortageMap = new Map<string, ReturnType<typeof rule.getCqiShortage>>();
    const heatmapState = activeSlots.length > 0 ? rule.calculateHeatmapState(activeSlots) : null;
    const cqiColorMap: Record<string, string> = heatmapState ? { ...heatmapState.cqiColorMap } : {};

    activeSlots.forEach((s) => {
      const shortage = rule.getCqiShortage(s);
      const cqiObj: CqiNode = s.cqi || { id: s.id || s.name, name: s.name, status: 'READY' };
      if (shortage) {
        if (cqiObj.id) cqiShortageMap.set(cqiObj.id.trim(), shortage);
        if (cqiObj.name) cqiShortageMap.set(cqiObj.name.trim(), shortage);
        const num = rule.getCqiNumber(s);
        if (num) {
          cqiShortageMap.set(`CQI ${num}`, shortage);
          cqiShortageMap.set(`CQI-${num}`, shortage);
        }
      }
      if (cqiObj.id) plannedCqiIds.add(cqiObj.id);
      if (cqiObj.name) plannedCqiIds.add(cqiObj.name);
      (s.machines || []).forEach((m) => {
        if (m.id) assignments.set(m.id.trim(), cqiObj);
        if (m.name) assignments.set(m.name.trim(), cqiObj);
      });
    });

    return { assignments, plannedCqiIds, cqiShortageMap, cqiColorMap };
  }, [activeSlots]);

  // SVG Heatmap Paths Calculation
  const heatmapSvgElements = useMemo(() => {
    if (!showHeatmap || heatmapInfo.assignments.size === 0 || editMode) return null;

    const getCoords = (n: { row?: number; col?: number; position?: { row: number; col: number } }): Pt => ({
      row: Number(n.row ?? n.position?.row ?? 0),
      col: Number(n.col ?? n.position?.col ?? 0),
    });

    const getCenter = (n: Pt) => ({
      x: 40 + (n.col - 1) * 78 + 39,
      y: 28 + (n.row - 1) * 52 + 26,
    });

    const cqiGroups = new Map<string, { cqi: CqiNode; machines: MachineNode[] }>();
    const processed = new Set<string>();

    heatmapInfo.assignments.forEach((cqiTgt, mKey) => {
      const mac = mapData.machines.find((x) => x.id.trim() === mKey || x.name.trim() === mKey);
      if (!mac || processed.has(mac.id || mac.name)) return;
      processed.add(mac.id || mac.name);
      const tgt = mapData.cqis.find(
        (x) =>
          x.id.trim() === String(cqiTgt.id || cqiTgt.name).trim() ||
          x.name.trim() === String(cqiTgt.name || cqiTgt.id).trim()
      );
      if (!tgt) return;
      const cKey = tgt.id || tgt.name;
      if (!cqiGroups.has(cKey)) cqiGroups.set(cKey, { cqi: tgt, machines: [] });
      cqiGroups.get(cKey)!.machines.push(mac);
    });

    const corridorA: Array<{ key: string; group: { cqi: CqiNode; machines: MachineNode[] } }> = [];
    const corridorBC: Array<{ key: string; group: { cqi: CqiNode; machines: MachineNode[] } }> = [];
    const directWwOt: Array<{ key: string; group: { cqi: CqiNode; machines: MachineNode[] } }> = [];

    const checkDirectWwOt = (tgt: CqiNode, macs: MachineNode[]) => {
      const tgtStr = String(tgt.id || tgt.name).toUpperCase();
      if (!tgtStr.includes('19') && !tgtStr.includes('OT') && !tgtStr.includes('24') && !tgtStr.includes('WW')) {
        return false;
      }
      return macs.every((m) => rule.isOtMachine(m) || rule.isWwMachine(m));
    };

    cqiGroups.forEach((group, key) => {
      if (group.machines.length === 0) return;
      if (checkDirectWwOt(group.cqi, group.machines)) {
        directWwOt.push({ key, group });
        return;
      }
      const num = rule.getCqiNumber(group.cqi);
      const isLineA =
        (num >= 1 && num <= 10) ||
        group.machines.some((m) => (m.ws || '').toUpperCase().endsWith('A') || rule.isMachineLineA(m));
      if (isLineA) corridorA.push({ key, group });
      else corridorBC.push({ key, group });
    });

    const sortGroups = (
      a: { key: string; group: { cqi: CqiNode; machines: MachineNode[] } },
      b: { key: string; group: { cqi: CqiNode; machines: MachineNode[] } }
    ) => {
      const nA = rule.getCqiNumber(a.group.cqi);
      const nB = rule.getCqiNumber(b.group.cqi);
      return nA !== nB ? nA - nB : (a.group.cqi.col ?? 0) - (b.group.cqi.col ?? 0);
    };

    corridorA.sort(sortGroups);
    corridorBC.sort(sortGroups);
    directWwOt.sort(sortGroups);

    const laneOffsetMap = new Map<string, number>();
    const LANE_SPACING = 4.5;
    [corridorA, corridorBC, directWwOt].forEach((list) => {
      list.forEach((item, idx) => {
        laneOffsetMap.set(item.key, list.length > 1 ? (idx - (list.length - 1) / 2) * LANE_SPACING : 0);
      });
    });

    const pathNodes: React.ReactNode[] = [];
    const circleNodes: React.ReactNode[] = [];

    cqiGroups.forEach((group, cqiKey) => {
      const tgt = group.cqi;
      const rawMachines = group.machines;
      if (rawMachines.length === 0) return;

      const pathColor = heatmapInfo.cqiColorMap[tgt.id] || heatmapInfo.cqiColorMap[tgt.name] || '#16a34a';
      const laneOffset = laneOffsetMap.get(cqiKey) || 0;
      const tgtCoords = getCoords(tgt);

      const num = rule.getCqiNumber(tgt);
      const isLineA =
        (num >= 1 && num <= 10) ||
        rawMachines.some((m) => (m.ws || '').toUpperCase().endsWith('A') || rule.isMachineLineA(m));
      const frontAisleRow = isLineA ? 9 : 11;

      const toPixel = (pt: Pt) => {
        const base = getCenter(pt);
        let px = base.x;
        let py = base.y;
        if (pt.isFrontAisle || pt.row === frontAisleRow) py += laneOffset;
        if (pt.isDirectLane) px += laneOffset * 0.75;
        return { x: px, y: py };
      };

      const routes: Pt[][] = [];
      if (checkDirectWwOt(tgt, rawMachines)) {
        const sorted = [...rawMachines].sort((a, b) => {
          const ca = getCoords(a);
          const cb = getCoords(b);
          return (
            Math.abs(cb.row - tgtCoords.row) +
            Math.abs(cb.col - tgtCoords.col) -
            (Math.abs(ca.row - tgtCoords.row) + Math.abs(ca.col - tgtCoords.col))
          );
        });
        const directPts = simplifyCollinear([
          ...sorted.map((m) => ({ ...getCoords(m), isDirectLane: true })),
          { ...tgtCoords, isDirectLane: true },
        ]);
        if (directPts.length >= 2) routes.push(directPts);
      } else {
        const wsMap = new Map<string, MachineNode[]>();
        rawMachines.forEach((m) => {
          const ws = rule.getWorkstationKey(m) || `COL_${getCoords(m).col}`;
          if (!wsMap.has(ws)) wsMap.set(ws, []);
          wsMap.get(ws)!.push(m);
        });
        const turnPoint: Pt = { row: frontAisleRow, col: tgtCoords.col, isFrontAisle: true };
        const offCol: Array<{ ws: string; mcs: MachineNode[]; col: number }> = [];
        const sameCol: Array<{ ws: string; mcs: MachineNode[]; col: number }> = [];
        wsMap.forEach((mcs, ws) => {
          const col = getCoords(mcs[0]).col;
          if (col === tgtCoords.col) sameCol.push({ ws, mcs, col });
          else offCol.push({ ws, mcs, col });
        });
        offCol.sort((a, b) => Math.abs(b.col - tgtCoords.col) - Math.abs(a.col - tgtCoords.col));

        if (offCol.length > 0) {
          offCol.forEach((wsGroup) => {
            const spine = [...wsGroup.mcs]
              .sort((a, b) => Math.abs(getCoords(b).row - frontAisleRow) - Math.abs(getCoords(a).row - frontAisleRow))
              .map(getCoords);
            const exitCol = spine[spine.length - 1].col;
            const exitPt: Pt = { row: frontAisleRow, col: exitCol, isFrontAisle: true };
            const route = simplifyCollinear([...spine, exitPt, turnPoint, tgtCoords]);
            if (route.length >= 2) routes.push(route);
          });
          [...offCol, ...sameCol].forEach(({ mcs }) => {
            const primaryCol = getCoords(mcs[0]).col;
            mcs.forEach((m) => {
              const mc = getCoords(m);
              if (mc.col !== primaryCol) {
                const lat = simplifyCollinear([
                  mc,
                  { row: frontAisleRow, col: mc.col, isFrontAisle: true },
                  turnPoint,
                  tgtCoords,
                ]);
                if (lat.length >= 2) routes.push(lat);
              }
            });
          });
        } else if (sameCol.length > 0) {
          const allMcs = sameCol.flatMap((w) => w.mcs).sort((a, b) => {
            const ca = getCoords(a);
            const cb = getCoords(b);
            return Math.abs(cb.row - tgtCoords.row) - Math.abs(ca.row - tgtCoords.row);
          });
          const direct = simplifyCollinear([...allMcs.map(getCoords), tgtCoords]);
          if (direct.length >= 2) routes.push(direct);
        }
      }

      routes.forEach((pts, rIdx) => {
        const dPath = buildRoundedPath(pts.map(toPixel), 10);
        if (dPath) {
          pathNodes.push(
            <path
              key={`${cqiKey}-p-${rIdx}`}
              d={dPath}
              fill="none"
              stroke={pathColor}
              strokeWidth={2.6}
              strokeLinejoin="round"
              strokeLinecap="round"
              className="heatmap-flow-line"
            />
          );
        }
      });

      rawMachines.forEach((mc) => {
        const c = getCenter(getCoords(mc));
        circleNodes.push(
          <circle
            key={`${cqiKey}-m-${mc.id}`}
            cx={c.x.toFixed(1)}
            cy={c.y.toFixed(1)}
            r={4.2}
            fill={pathColor}
            stroke="#ffffff"
            strokeWidth={1.5}
            className="heatmap-node-dot"
          />
        );
      });

      const tgtCenter = getCenter(tgtCoords);
      circleNodes.push(
        <circle
          key={`${cqiKey}-tgt`}
          cx={tgtCenter.x.toFixed(1)}
          cy={tgtCenter.y.toFixed(1)}
          r={5.5}
          fill="#ffffff"
          stroke={pathColor}
          strokeWidth={2.5}
          className="heatmap-node-dot"
        />
      );
    });

    return (
      <svg
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 8,
        }}
      >
        {pathNodes}
        {circleNodes}
      </svg>
    );
  }, [showHeatmap, heatmapInfo, editMode, mapData.machines, mapData.cqis]);

  // Edit Mode Node Drag & Drop
  const handleDropOnCell = (r: number, c: number) => {
    setSnapDragPos(null);
    if (!editMode || !draggedNode) return;
    const targetR = snapToGrid ? Math.max(1, Math.min(totalRows, r)) : r;
    const targetC = snapToGrid ? Math.max(1, Math.min(totalCols, c)) : c;

    if (draggedNode.type === 'machine') {
      onUpdateMapData(
        {
          ...mapData,
          machines: mapData.machines.map((m) =>
            m.id === draggedNode.id ? { ...m, row: targetR, col: targetC, position: { row: targetR, col: targetC } } : m
          ),
        },
        true
      );
    } else if (draggedNode.type === 'cqi') {
      onUpdateMapData(
        {
          ...mapData,
          cqis: mapData.cqis.map((cq) =>
            cq.id === draggedNode.id ? { ...cq, row: targetR, col: targetC, position: { row: targetR, col: targetC } } : cq
          ),
        },
        true
      );
    } else if (draggedNode.type === 'label') {
      onUpdateMapData(
        {
          ...mapData,
          labels: mapData.labels.map((lb) =>
            lb.id === draggedNode.id ? { ...lb, row: targetR, col: targetC } : lb
          ),
        },
        true
      );
    } else if (draggedNode.type === 'line') {
      onUpdateMapData(
        {
          ...mapData,
          lines: mapData.lines.map((ln) =>
            ln.id === draggedNode.id ? { ...ln, row: targetR, col: targetC } : ln
          ),
        },
        true
      );
    }
    setDraggedNode(null);
  };

  // Line Box Resize Mouse Handlers
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const rState = resizingRef.current;
      if (!rState) return;
      const dx = (e.clientX - rState.startX) / zoom;
      const dy = (e.clientY - rState.startY) / zoom;
      const newW = Math.max(1, rState.origW + Math.round(dx / 78));
      const newH = Math.max(1, rState.origH + Math.round(dy / 52));
      setResizeBadgeText(`${newW} Kolom × ${newH} Baris`);
      onUpdateMapData(
        {
          ...mapData,
          lines: mapData.lines.map((ln) => (ln.id === rState.lineId ? { ...ln, width: newW, height: newH } : ln)),
        },
        false
      );
    };
    const onUp = () => {
      if (resizingRef.current) {
        resizingRef.current = null;
        setResizeBadgeText('');
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [zoom, mapData, onUpdateMapData]);

  // Open Node Add / Edit Modal
  const openNodeModal = (
    type: 'machine' | 'cqi' | 'label' | 'line',
    existing?: Partial<FullMapData['machines'][number] & FullMapData['cqis'][number] & MapLineBox>
  ) => {
    setSettingsOpen(false);
    setNodeFormError('');
    setNodeModalType(type);
    if (existing && existing.id) {
      setEditingNodeId(existing.id);
      setFormName(existing.name || '');
      setFormRow(existing.row ?? existing.position?.row ?? 1);
      setFormCol(existing.col ?? existing.position?.col ?? 1);
      setFormWidth(existing.width ?? 4);
      setFormHeight(existing.height ?? 4);
      setFormBorder(existing.borderColor || '#3b82f6');
      setFormText(existing.textColor || '#60a5fa');
      setFormCluster(existing.cluster || '');
      setFormQty(existing.qtytimbang ?? 8);
      setFormPrio((existing.priority || []).join(','));
    } else {
      const vp = mapViewportRef.current;
      const centerR = vp ? Math.max(1, Math.floor((vp.scrollTop + vp.clientHeight / 2) / (52 * zoom))) : 5;
      const centerC = vp ? Math.max(1, Math.floor((vp.scrollLeft + vp.clientWidth / 2) / (78 * zoom))) : 5;
      setEditingNodeId(null);
      setFormName('');
      setFormRow(centerR);
      setFormCol(centerC);
      setFormWidth(4);
      setFormHeight(4);
      setFormBorder('#3b82f6');
      setFormText('#60a5fa');
      setFormCluster('');
      setFormQty(8);
      setFormPrio('');
    }
    setNodeModalOpen(true);
  };

  const submitNodeModal = () => {
    const cleanName = formName.trim();
    if (!cleanName) {
      setNodeFormError('Nama wajib diisi terlebih dahulu.');
      return;
    }
    setNodeFormError('');
    const r = Math.max(1, Number(formRow) || 1);
    const c = Math.max(1, Number(formCol) || 1);

    if (nodeModalType === 'line') {
      const id = editingNodeId || `L-${Date.now()}`;
      const newObj: MapLineBox = {
        id,
        name: cleanName,
        row: r,
        col: c,
        width: Math.max(1, Number(formWidth) || 4),
        height: Math.max(1, Number(formHeight) || 4),
        borderColor: formBorder || '#3b82f6',
        textColor: formText || '#60a5fa',
      };
      const lines = editingNodeId
        ? mapData.lines.map((l) => (l.id === editingNodeId ? newObj : l))
        : [...mapData.lines, newObj];
      onUpdateMapData({ ...mapData, lines }, true);
    } else if (nodeModalType === 'machine') {
      const id = editingNodeId || `M-${Date.now()}`;
      const exist = mapData.machines.find((m) => m.id === editingNodeId);
      const newObj = {
        ...(exist || { line: 'LINE A', status: 'OFF' }),
        id,
        name: cleanName,
        row: r,
        col: c,
        position: { row: r, col: c },
        cluster: formCluster,
        qtytimbang: Number(formQty) || 8,
      };
      const machines = editingNodeId
        ? mapData.machines.map((m) => (m.id === editingNodeId ? newObj : m))
        : [...mapData.machines, newObj];
      onUpdateMapData({ ...mapData, machines }, true);
    } else if (nodeModalType === 'cqi') {
      const id = editingNodeId || `C-${Date.now()}`;
      const exist = mapData.cqis.find((cq) => cq.id === editingNodeId);
      const newObj = {
        ...(exist || { status: 'OFF' }),
        id,
        name: cleanName,
        row: r,
        col: c,
        position: { row: r, col: c },
        priority: formPrio
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const cqis = editingNodeId
        ? mapData.cqis.map((cq) => (cq.id === editingNodeId ? newObj : cq))
        : [...mapData.cqis, newObj];
      onUpdateMapData({ ...mapData, cqis }, true);
    } else {
      const id = editingNodeId || `LB-${Date.now()}`;
      const newObj: LabelNode = { id, name: cleanName, row: r, col: c };
      const labels = editingNodeId
        ? mapData.labels.map((lb) => (lb.id === editingNodeId ? newObj : lb))
        : [...mapData.labels, newObj];
      onUpdateMapData({ ...mapData, labels }, true);
    }
    setNodeModalOpen(false);
  };

  const confirmDeleteNode = () => {
    if (!deleteTarget) return;
    const { id, type } = deleteTarget;
    if (type === 'machine') {
      onUpdateMapData({ ...mapData, machines: mapData.machines.filter((m) => m.id !== id) }, true);
    } else if (type === 'cqi') {
      onUpdateMapData({ ...mapData, cqis: mapData.cqis.filter((c) => c.id !== id) }, true);
    } else if (type === 'label') {
      onUpdateMapData({ ...mapData, labels: mapData.labels.filter((l) => l.id !== id) }, true);
    } else if (type === 'line') {
      onUpdateMapData({ ...mapData, lines: mapData.lines.filter((l) => l.id !== id) }, true);
    }
    setDeleteTarget(null);
  };

  const isAnyModalOpen = settingsOpen || nodeModalOpen || Boolean(pendingResetAction) || Boolean(deleteTarget);

  useEffect(() => {
    syncModalScrollLockFromDom();
    const rafId = window.requestAnimationFrame(syncModalScrollLockFromDom);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.requestAnimationFrame(syncModalScrollLockFromDom);
    };
  }, [isAnyModalOpen]);

  const exportMapJson = () => {
    const blob = new Blob([JSON.stringify(mapData, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'map.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setSettingsOpen(false);
  };

  // Precompute cell lookup for fast O(1) node rendering per cell
  const nodesByCell = useMemo(() => {
    const map = new Map<
      string,
      Array<{ node: FullMapData['machines'][number] | FullMapData['cqis'][number] | LabelNode; type: 'machine' | 'cqi' | 'label' }>
    >();
    const push = (row: number, col: number, node: FullMapData['machines'][number] | FullMapData['cqis'][number] | LabelNode, type: 'machine' | 'cqi' | 'label') => {
      const k = `${row}-${col}`;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push({ node, type });
    };
    mapData.machines.forEach((m) => push(m.row ?? m.position?.row ?? 0, m.col ?? m.position?.col ?? 0, m, 'machine'));
    mapData.cqis.forEach((c) => push(c.row ?? c.position?.row ?? 0, c.col ?? c.position?.col ?? 0, c, 'cqi'));
    mapData.labels.forEach((l) => push(l.row, l.col, l, 'label'));
    return map;
  }, [mapData]);

  const gridW = 40 + totalCols * 78;
  const gridH = 28 + totalRows * 52;

  return (
    <div className={`view-map ${editMode ? 'mode-edit' : 'mode-landing'}`}>
      <header>
        <div className="header-left">
          <button
            id="themeToggleBtn"
            type="button"
            className="btn btn-header-action btn-theme-toggle"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Beralih ke Tema Terang' : 'Beralih ke Tema Gelap'}
          >
            <span className="theme-icon header-action-svg">
              {theme === 'dark' ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </span>
            <span className="theme-text btn-text">{theme === 'dark' ? 'Terang' : 'Gelap'}</span>
          </button>
        </div>
        <div className="brand brand-center">PLAN LIQUID 3</div>
        <div className="controls">
          {!editMode && (
            <div className="header-primary-actions">
              <button
                id="menuHeatmapBtn"
                type="button"
                disabled={activeSlots.length === 0}
                className={`btn control-landing ${
                  activeSlots.length === 0
                    ? 'btn-heatmap-idle'
                    : showHeatmap
                    ? 'btn-success'
                    : 'btn-danger'
                }`}
                title="Tampilkan atau sembunyikan jalur alokasi CQI pada map"
                onClick={() => {
                  if (activeSlots.length === 0) return;
                  setShowHeatmap((v) => !v);
                }}
              >
                <svg
                  className="header-action-svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
                <span>{showHeatmap ? 'Heatmap On' : 'Heatmap Off'}</span>
              </button>
              <button
                id="goConfigBtn"
                type="button"
                disabled={runningCount === 0 || readyCount === 0}
                className="btn btn-primary control-landing"
                title={
                  runningCount === 0 || readyCount === 0
                    ? 'Aktifkan minimal 1 mesin RUNNING dan 1 CQI READY'
                    : 'Lanjut ke Konfigurasi Manpower'
                }
                onClick={() => {
                  if (runningCount === 0 || readyCount === 0) return;
                  onGoToConfig();
                }}
              >
                <span>NEXT</span>
                <svg
                  className="header-action-svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>
          )}

          <div className="header-action-group">
            <button
              id="settingsBtn"
              type="button"
              className={`btn btn-header-action btn-settings-header ${editMode ? 'btn-success' : ''}`}
              onClick={() => {
                if (editMode) {
                  setEditMode(false);
                  setSnapDragPos(null);
                } else {
                  setSettingsOpen(true);
                }
              }}
              title={editMode ? 'Selesai Edit Map' : 'Pengaturan'}
              aria-label={editMode ? 'Selesai Edit Map' : 'Pengaturan'}
            >
              <svg
                className="header-action-svg"
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              {!editMode && isVerifiedAdmin && pendingAccessCount > 0 && (
                <span
                  className="settings-pending-badge"
                  title={`${pendingAccessCount} akun menunggu verifikasi admin`}
                >
                  {pendingAccessCount > 99 ? '99+' : pendingAccessCount}
                </span>
              )}
            </button>

            {!editMode && (
              <button
                id="sidebarToggleBtn"
                type="button"
                className={`btn btn-header-action btn-menu-hamburger control-landing ${sideOpen ? 'active' : ''}`}
                onClick={() => setSideOpen((v) => !v)}
                title={sideOpen ? 'Tutup Kontrol Map' : 'Buka Kontrol Map'}
                aria-label="Menu Kontrol Map"
                aria-expanded={sideOpen}
              >
                <svg
                  className="header-action-svg"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="4" y1="6" x2="20" y2="6" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="18" x2="20" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="main-layout">
        {!editMode && sideOpen && (
          <div
            className="map-panel-backdrop mobile-only"
            aria-hidden="true"
            onClick={() => setSideOpen(false)}
          />
        )}

        <div
          className="map-viewport"
          id="mapViewport"
          ref={mapViewportRef}
          onMouseDown={(e) => {
            const tgt = e.target as HTMLElement;
            if (e.button !== 0 || editMode) return;
            if (tgt.closest('button, a, input, select, .node, .modal-card, .edit-mode-toolbar')) return;
            cancelFocusAnimation();
            isPanningRef.current = true;
            const vp = mapViewportRef.current;
            panStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              sl: vp?.scrollLeft || 0,
              st: vp?.scrollTop || 0,
            };
          }}
          onMouseMove={(e) => {
            if (!isPanningRef.current || !mapViewportRef.current) return;
            mapViewportRef.current.scrollLeft = panStartRef.current.sl - (e.clientX - panStartRef.current.x);
            mapViewportRef.current.scrollTop = panStartRef.current.st - (e.clientY - panStartRef.current.y);
          }}
          onMouseUp={() => {
            isPanningRef.current = false;
          }}
          onWheel={(e) => {
            cancelFocusAnimation();
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              setZoom((z) => Math.max(0.2, Math.min(2.5, z + (e.deltaY < 0 ? 0.08 : -0.08))));
            }
          }}
          onTouchStart={(e) => {
            cancelFocusAnimation();
            if (e.touches.length === 2) {
              touchPinchRef.current.panning = false;
              touchPinchRef.current.dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
              );
              touchPinchRef.current.zoom = zoom;
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && touchPinchRef.current.dist > 0) {
              const d = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
              );
              setZoom(Math.max(0.2, Math.min(2.5, touchPinchRef.current.zoom * (d / touchPinchRef.current.dist))));
            }
          }}
          onTouchEnd={(e) => {
            if (e.touches.length < 2) {
              touchPinchRef.current.panning = false;
              touchPinchRef.current.dist = 0;
            }
          }}
        >
          {editMode && (
            <div className="edit-mode-toolbar" id="editModeToolbar">
              <div className="edit-toolbar-left">
                <span className="edit-toolbar-title">
                  <span className="edit-dot" />
                  <span>Edit Mode</span>
                </span>
                <button
                  type="button"
                  className={`btn-snap-toggle ${snapToGrid ? 'active' : ''}`}
                  onClick={() => setSnapToGrid((v) => !v)}
                >
                  <span>{snapToGrid ? 'Snap: Aktif' : 'Snap: Bebas'}</span>
                </button>
                <div className="edit-hud-pill">
                  <span className="hud-val">{hudCoords}</span>
                </div>
              </div>
              <div className="edit-toolbar-center">
                <div className="edit-btn-group">
                  <button type="button" className="btn btn-edit-tool" onClick={() => openNodeModal('machine')}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    <span>Mesin</span>
                  </button>
                  <button type="button" className="btn btn-edit-tool" onClick={() => openNodeModal('cqi')}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    <span>CQI</span>
                  </button>
                  <button type="button" className="btn btn-edit-tool" onClick={() => openNodeModal('label')}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    <span>Label</span>
                  </button>
                  <button type="button" className="btn btn-edit-tool" onClick={() => openNodeModal('line')}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    <span>Batas Line</span>
                  </button>
                </div>
              </div>
              <div className="edit-toolbar-right">
                <button type="button" className="btn btn-success btn-edit-action" onClick={exportMapJson}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                  <span>Simpan</span>
                </button>
                <button
                  type="button"
                  className="btn btn-edit-done"
                  onClick={() => {
                    setEditMode(false);
                    setSnapDragPos(null);
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>Selesai</span>
                </button>
              </div>
            </div>
          )}

          <div
            className="grid-wrapper"
            id="gridWrapper"
            style={{
              width: (gridW + 40) * zoom,
              height: (gridH + 40) * zoom,
            }}
          >
            <div
              className="factory-grid"
              id="factoryGrid"
              style={{
                gridTemplateColumns: `40px repeat(${totalCols}, 78px)`,
                gridTemplateRows: `28px repeat(${totalRows}, 52px)`,
                transform: `scale(${zoom})`,
              }}
            >
              <div className="excel-header excel-corner" style={{ gridRow: 1, gridColumn: 1 }}>
                R\C
              </div>
              {Array.from({ length: totalCols }, (_, ci) => {
                const c = ci + 1;
                const activeH = snapDragPos?.col === c ? 'snap-header-active' : '';
                return (
                  <div
                    key={`hc-${c}`}
                    className={`excel-header ${activeH}`}
                    style={{ gridRow: 1, gridColumn: c + 1 }}
                  >
                    {c}
                  </div>
                );
              })}

              {Array.from({ length: totalRows }, (_, ri) => {
                const r = ri + 1;
                const activeHR = snapDragPos?.row === r ? 'snap-header-active' : '';
                return (
                  <React.Fragment key={`row-${r}`}>
                    <div className={`excel-header ${activeHR}`} style={{ gridRow: r + 1, gridColumn: 1 }}>
                      {r}
                    </div>
                    {Array.from({ length: totalCols }, (__, ci) => {
                      const c = ci + 1;
                      const cellNodes = nodesByCell.get(`${r}-${c}`) || [];
                      const snapCls =
                        snapDragPos?.row === r && snapDragPos?.col === c
                          ? 'snap-active-cell'
                          : snapDragPos?.row === r
                          ? 'snap-guide-row'
                          : snapDragPos?.col === c
                          ? 'snap-guide-col'
                          : '';
                      return (
                        <div
                          key={`cell-${r}-${c}`}
                          className={`grid-cell ${snapCls}`}
                          style={{ gridRow: r + 1, gridColumn: c + 1 }}
                          onMouseEnter={() => {
                            if (editMode) setHudCoords(`R${r} : C${c}`);
                          }}
                          onDragOver={(e) => {
                            if (editMode) {
                              e.preventDefault();
                              setSnapDragPos({ row: r, col: c });
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleDropOnCell(r, c);
                          }}
                        >
                          {cellNodes.map(({ node, type }) => {
                            if (type === 'machine') {
                              const m = node as MachineNode;
                              const planCqi =
                                heatmapInfo.assignments.get(m.id.trim()) ||
                                heatmapInfo.assignments.get(m.name.trim());
                              const nodeColor = planCqi
                                ? heatmapInfo.cqiColorMap[planCqi.id] ||
                                  heatmapInfo.cqiColorMap[planCqi.name] ||
                                  '#16a34a'
                                : undefined;
                              const isHeatmapStyled = Boolean(planCqi && showHeatmap && !editMode && nodeColor);
                              return (
                                <div
                                  key={m.id}
                                  id={m.id}
                                  className={`node node-machine ${m.status || ''} ${planCqi ? 'planned' : ''}`}
                                  style={
                                    isHeatmapStyled
                                      ? {
                                          backgroundColor: nodeColor,
                                          borderColor: nodeColor,
                                          color: '#ffffff',
                                          fontWeight: 700,
                                          boxShadow: `0 2px 8px ${nodeColor}80`,
                                        }
                                      : undefined
                                  }
                                  draggable={editMode}
                                  title={
                                    editMode
                                      ? `Klik untuk edit ${m.name} atau geser posisi`
                                      : `${m.name} (${m.status || 'OFF'})${planCqi ? ` · Teralokasi ke ${planCqi.name}` : ''} — Klik untuk ubah status RUNNING/OFF`
                                  }
                                  onDragStart={() => setDraggedNode({ id: m.id, type: 'machine' })}
                                  onDragEnd={() => {
                                    setDraggedNode(null);
                                    setSnapDragPos(null);
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (editMode) openNodeModal('machine', m);
                                    else cycleNodeStatus(m.id, 'machine');
                                  }}
                                >
                                  <span style={isHeatmapStyled ? { color: '#ffffff', fontWeight: 700 } : undefined}>
                                    {m.name}
                                  </span>
                                  {isHeatmapStyled && planCqi && (
                                    <span
                                      className="heatmap-badge"
                                      style={{ background: '#ffffff', color: nodeColor, fontWeight: 900 }}
                                    >
                                      {planCqi.name}
                                    </span>
                                  )}
                                  {editMode && (
                                    <div
                                      className="del-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDeleteTarget({ id: m.id, type: 'machine', name: m.name });
                                      }}
                                    >
                                      X
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            if (type === 'cqi') {
                              const cq = node as CqiNode;
                              const isPlanned =
                                heatmapInfo.plannedCqiIds.has(cq.id) || heatmapInfo.plannedCqiIds.has(cq.name);
                              const shortage =
                                heatmapInfo.cqiShortageMap.get(cq.id.trim()) ||
                                heatmapInfo.cqiShortageMap.get(cq.name.trim());
                              const nodeColor =
                                heatmapInfo.cqiColorMap[cq.id] || heatmapInfo.cqiColorMap[cq.name] || '#16a34a';
                              const isHeatmapStyled = isPlanned && showHeatmap && !editMode;
                              return (
                                <div
                                  key={cq.id}
                                  id={cq.id}
                                  className={`node node-cqi ${cq.status || ''} ${isPlanned ? 'planned-target' : ''} ${
                                    shortage ? 'cqi-shortage' : ''
                                  }`}
                                  style={
                                    isHeatmapStyled
                                      ? {
                                          backgroundColor: nodeColor,
                                          borderColor: shortage ? '#d97706' : nodeColor,
                                          color: '#ffffff',
                                          fontWeight: 800,
                                          boxShadow: shortage
                                            ? '0 0 0 2px #ffffff, 0 0 0 4px #f59e0b, 0 4px 14px rgba(245,158,11,0.5)'
                                            : `0 0 0 2px #ffffff, 0 4px 14px ${nodeColor}aa`,
                                        }
                                      : undefined
                                  }
                                  draggable={editMode}
                                  title={
                                    editMode
                                      ? `Klik untuk edit ${cq.name} atau geser posisi`
                                      : `${cq.name} (${cq.status || 'OFF'}) — Klik untuk ubah status READY/OFF`
                                  }
                                  onDragStart={() => setDraggedNode({ id: cq.id, type: 'cqi' })}
                                  onDragEnd={() => {
                                    setDraggedNode(null);
                                    setSnapDragPos(null);
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (editMode) openNodeModal('cqi', cq);
                                    else cycleNodeStatus(cq.id, 'cqi');
                                  }}
                                >
                                  <span style={isHeatmapStyled ? { color: '#ffffff', fontWeight: 800 } : undefined}>
                                    {cq.name}
                                  </span>
                                  {shortage && !editMode && (
                                    <span
                                      className="heatmap-badge"
                                      style={{
                                        background: '#fef3c7',
                                        color: '#b45309',
                                        border: '1px solid #f59e0b',
                                        fontWeight: 900,
                                      }}
                                    >
                                      {shortage.missingCore ? 'Kurang Core' : `-${shortage.missingSupport} LS`}
                                    </span>
                                  )}
                                  {editMode && (
                                    <div
                                      className="del-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDeleteTarget({ id: cq.id, type: 'cqi', name: cq.name });
                                      }}
                                    >
                                      X
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            const lb = node as LabelNode;
                            return (
                              <div
                                key={lb.id}
                                id={lb.id}
                                className="node node-label"
                                draggable={editMode}
                                onDragStart={() => setDraggedNode({ id: lb.id, type: 'label' })}
                                onDragEnd={() => {
                                  setDraggedNode(null);
                                  setSnapDragPos(null);
                                }}
                                onClick={(e) => {
                                  if (editMode) {
                                    e.stopPropagation();
                                    openNodeModal('label', lb);
                                  }
                                }}
                              >
                                <span>{lb.name}</span>
                                {editMode && (
                                  <div
                                    className="del-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDeleteTarget({ id: lb.id, type: 'label', name: lb.name });
                                    }}
                                  >
                                    X
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </React.Fragment>
                );
              })}

              {/* Line Boxes */}
              {mapData.lines.map((line) => {
                const row = Math.max(1, line.row || 1);
                const col = Math.max(1, line.col || 1);
                const w = Math.max(1, line.width || 1);
                const h = Math.max(1, line.height || 1);
                return (
                  <div
                    key={line.id}
                    className="line-box"
                    style={{
                      gridRow: `${row + 1} / span ${h}`,
                      gridColumn: `${col + 1} / span ${w}`,
                      borderColor: line.borderColor,
                    }}
                  >
                    <div
                      className="line-box-header"
                      style={{ color: line.textColor, borderColor: line.borderColor }}
                      draggable={editMode}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDraggedNode({ id: line.id, type: 'line' });
                      }}
                      onClick={(e) => {
                        if (editMode) {
                          e.stopPropagation();
                          openNodeModal('line', line);
                        }
                      }}
                    >
                      {line.name}
                    </div>
                    {editMode && (
                      <>
                        <div
                          className="del-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget({ id: line.id, type: 'line', name: line.name });
                          }}
                        >
                          ×
                        </div>
                        <div
                          className="resize-handle"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            resizingRef.current = {
                              lineId: line.id,
                              startX: e.clientX,
                              startY: e.clientY,
                              origW: w,
                              origH: h,
                            };
                          }}
                        />
                      </>
                    )}
                  </div>
                );
              })}

              {heatmapSvgElements}
            </div>
          </div>

          {snapDragPos && (
            <div className="snap-drag-badge active">
              <span>Snap:</span>
              <span className="snap-badge-coord">
                R{snapDragPos.row} : C{snapDragPos.col}
              </span>
            </div>
          )}
          {resizeBadgeText && <div className="line-resize-badge active">{resizeBadgeText}</div>}
        </div>

        {!editMode && (
          <div className={`side-panel control-landing ${sideOpen ? '' : 'closed'}`} id="sidePanel">
            <div className="panel-header">
              <h3>Kontrol Map</h3>
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => setSideOpen(false)}
                title="Tutup Kontrol Map"
                aria-label="Tutup Kontrol Map"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="panel-body">
              {/* Quick Global Switch Grid */}
              <div className="map-quick-grid">
                <div className="map-quick-col">
                  <div className="map-quick-head">
                    <span className="map-quick-label">Mesin</span>
                    <span className="map-quick-count">{runningCount}/{mapData.machines.length}</span>
                  </div>
                  <div className="map-quick-btns">
                    <button
                      type="button"
                      className="btn btn-sm btn-success"
                      onClick={() => setAllMachinesStatus('RUNNING')}
                    >
                      On
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setAllMachinesStatus('OFF')}
                    >
                      Off
                    </button>
                  </div>
                </div>

                <div className="map-quick-col">
                  <div className="map-quick-head">
                    <span className="map-quick-label">CQI</span>
                    <span className="map-quick-count">{readyCount}/{mapData.cqis.length}</span>
                  </div>
                  <div className="map-quick-btns">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => setAllCqisStatus('READY')}
                    >
                      Ready
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setAllCqisStatus('OFF')}
                    >
                      Off
                    </button>
                  </div>
                </div>
              </div>

              {/* Segmented Line Tabs */}
              <div className="map-line-tabs-wrapper">
                <div className="map-line-tabs" role="tablist" aria-label="Filter Line">
                  {wsGroups.map((g) => {
                    const hasMacs = g.keys.some((k) => getMachinesByWs(k).length > 0);
                    if (!hasMacs) return null;
                    const isActive = activeLineTab === g.title;
                    const label = g.title === 'LAINNYA' ? 'Lain' : g.title.replace('LINE ', '');
                    return (
                      <button
                        key={g.title}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`map-line-tab-btn ${isActive ? 'active' : ''}`}
                        onClick={() => handleSelectLineTab(g.title)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Workstations for the Active Line Tab only */}
              <div id="wsBtnContainer">
                {(() => {
                  const selectedGroup =
                    wsGroups.find((g) => g.title === activeLineTab) || wsGroups[0];
                  if (!selectedGroup) return null;
                  const availableKeys = selectedGroup.keys.filter(
                    (k) => getMachinesByWs(k).length > 0
                  );
                  return (
                    <div key={selectedGroup.title} className="ws-group">
                      <div className="ws-group-title">
                        <span>{selectedGroup.title}</span>
                        <button
                          type="button"
                          className="ws-group-toggle-btn"
                          onClick={() => toggleGroupWorkstations(selectedGroup.title)}
                          title={`Sakelar status untuk semua mesin di ${selectedGroup.title}`}
                        >
                          Semua
                        </button>
                      </div>
                      <div className="ws-grid">
                        {availableKeys.map((wsKey) => {
                          const list = getMachinesByWs(wsKey);
                          const runCnt = list.filter((m) => m.status === 'RUNNING').length;
                          const cls =
                            runCnt === list.length
                              ? 'ws-btn active-all'
                              : runCnt > 0
                              ? 'ws-btn active-partial'
                              : 'ws-btn';
                          return (
                            <button
                              key={wsKey}
                              type="button"
                              className={cls}
                              onClick={() => toggleWorkstation(wsKey)}
                            >
                              <span className="ws-btn-name">{wsKey}</span>
                              <span className="ws-btn-count">{runCnt}/{list.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        <div className="zoom-controls" aria-label="Kontrol Zoom Map">
          <button
            type="button"
            className="zoom-btn"
            onClick={() => setZoom((z) => Math.max(0.2, z - 0.1))}
            title="Perkecil Tampilan"
            aria-label="Perkecil Tampilan"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          <span className="zoom-badge">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="zoom-btn"
            onClick={() => setZoom((z) => Math.min(2.5, z + 0.1))}
            title="Perbesar Tampilan"
            aria-label="Perbesar Tampilan"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          <button
            type="button"
            className="zoom-btn"
            onClick={() => {
              setZoom(calculateAutoFillZoom());
              if (mapViewportRef.current) {
                mapViewportRef.current.scrollLeft = 0;
                mapViewportRef.current.scrollTop = 0;
              }
            }}
            title="Sesuaikan Layar"
            aria-label="Sesuaikan Layar"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Bottom Sheet Pengaturan Map & Profil Akun */}
      {settingsOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setSettingsOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Pengaturan &amp; Akun</h3>
                  <p className="sheet-subtitle">Akun aktif, tema tampilan, dan tata letak map</p>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Tutup pengaturan"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              {/* Profile Info & Logout Button */}
              {user && (
                <div className="settings-profile-card">
                  <div className="settings-profile-left">
                    <div className="settings-profile-avatar-wrap">
                      {userPhotoUrl && !avatarLoadError ? (
                        <img
                          src={userPhotoUrl}
                          alt={user.displayName || 'Google Avatar'}
                          className="settings-profile-img"
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarLoadError(true)}
                        />
                      ) : (
                        <div className="settings-profile-avatar-fallback">
                          {(user.displayName || user.email || 'U')[0].toUpperCase()}
                        </div>
                      )}
                      {isGoogleLinked && (
                        <span className="settings-google-badge" title="Terhubung dengan Akun Google" aria-hidden="true">
                          <svg width="11" height="11" viewBox="0 0 48 48">
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                          </svg>
                        </span>
                      )}
                    </div>
                    <div className="settings-profile-text">
                      <div className="settings-profile-name">{user.displayName || 'Operator'}</div>
                      <div className="settings-profile-email">{user.email}</div>
                      <div className="settings-profile-role">
                        Role: {userRole || (isVerifiedAdmin ? 'Admin' : 'Pengawas')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-logout-danger"
                    onClick={() => {
                      setSettingsOpen(false);
                      onSignOut();
                    }}
                    title="Keluar dari akun"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                      <polyline points="16 17 21 12 16 7" />
                      <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    <span>Keluar</span>
                  </button>
                </div>
              )}

              {/* Admin Verification Queue strictly for suryadi.k94@gmail.com */}
              {isVerifiedAdmin && (
                <div className="settings-admin-section">
                  <div className="settings-admin-head">
                    <div className="settings-admin-title">Verifikasi &amp; Daftar Akun</div>
                    <button
                      type="button"
                      className="settings-admin-refresh-btn"
                      onClick={() => {
                        lastLoadedQueueKeyRef.current = adminQueueTab;
                        onLoadAccessRequests?.(adminQueueTab, true);
                      }}
                      disabled={accessRequestsLoading}
                    >
                      {accessRequestsLoading ? 'Memuat...' : 'Muat Ulang'}
                    </button>
                  </div>

                  <div className="settings-admin-tabs" role="tablist" aria-label="Filter verifikasi akun">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={adminQueueTab === 'pending'}
                      className={`settings-admin-tab ${adminQueueTab === 'pending' ? 'active' : ''}`}
                      onClick={() => setAdminQueueTab('pending')}
                    >
                      Menunggu ({pendingAccessCount})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={adminQueueTab === 'approved'}
                      className={`settings-admin-tab ${adminQueueTab === 'approved' ? 'active' : ''}`}
                      onClick={() => setAdminQueueTab('approved')}
                    >
                      Disetujui ({approvedAccessCount})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={adminQueueTab === 'rejected'}
                      className={`settings-admin-tab ${adminQueueTab === 'rejected' ? 'active' : ''}`}
                      onClick={() => setAdminQueueTab('rejected')}
                    >
                      Ditolak ({rejectedAccessCount})
                    </button>
                  </div>

                  <div className="settings-admin-list">
                    {accessRequestsError ? (
                      <div className="settings-admin-empty" style={{ color: '#ef4444' }}>
                        {accessRequestsError}
                      </div>
                    ) : filteredAccessRequests.length === 0 ? (
                      <div className="settings-admin-empty">
                        {accessRequestsLoading
                          ? 'Memuat daftar akun...'
                          : adminQueueTab === 'pending'
                          ? 'Belum ada akun yang menunggu verifikasi.'
                          : adminQueueTab === 'approved'
                          ? 'Belum ada akun yang disetujui. Akun Google atau Email yang sudah masuk akan tampil di sini.'
                          : 'Belum ada akun yang ditolak atau dicabut.'}
                      </div>
                    ) : (
                      <>
                        {filteredAccessRequests.map((req) => {
                          const busy = accessReviewBusyId === req.userId;
                          const providerLabel = req.provider === 'google.com' ? 'Google' : 'Email';
                          return (
                            <div key={req.userId} className="settings-admin-row">
                              <div className="settings-admin-user">
                                <div className="settings-admin-user-name">
                                  {req.displayName || 'Operator'}
                                </div>
                                <div className="settings-admin-user-email">
                                  {req.email} · {providerLabel} · {req.role || 'Pengawas'}
                                </div>
                              </div>
                              <div className="settings-admin-actions">
                                {req.status !== 'approved' && (
                                  <button
                                    type="button"
                                    className="settings-admin-btn approve"
                                    disabled={busy}
                                    onClick={() => onReviewAccessRequest?.(req.userId, 'approved')}
                                  >
                                    {busy ? '...' : 'Setujui'}
                                  </button>
                                )}
                                {req.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    className="settings-admin-btn reject"
                                    disabled={busy}
                                    onClick={() => onReviewAccessRequest?.(req.userId, 'rejected')}
                                  >
                                    {busy ? '...' : req.status === 'approved' ? 'Cabut' : 'Tolak'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {accessRequestsHasMore && (
                          <button
                            type="button"
                            className="settings-admin-refresh-btn"
                            style={{ width: '100%', marginTop: '6px' }}
                            onClick={onLoadMoreAccessRequests}
                            disabled={accessRequestsLoadingMore}
                          >
                            {accessRequestsLoadingMore ? 'Memuat...' : 'Muat Lebih Banyak'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="sheet-menu-stack">
                <button
                  type="button"
                  className="sheet-menu-btn"
                  onClick={onToggleTheme}
                >
                  <span className="sheet-menu-left">
                    <span className="sheet-menu-title">Tema Tampilan</span>
                    <span className="sheet-menu-desc">Ubah mode warna terang atau gelap</span>
                  </span>
                  <span className="sheet-menu-meta">{theme === 'dark' ? 'Gelap' : 'Terang'}</span>
                </button>
                <PWAInstallButton variant="menu" />
                <button
                  type="button"
                  className="sheet-menu-btn"
                  onClick={() => {
                    setSettingsOpen(false);
                    setEditMode(true);
                  }}
                >
                  <span className="sheet-menu-left">
                    <span className="sheet-menu-title">Mode Edit Map</span>
                    <span className="sheet-menu-desc">Geser posisi mesin, CQI, dan batas line</span>
                  </span>
                  <span className="sheet-menu-meta">Buka</span>
                </button>
                <button
                  type="button"
                  className="sheet-menu-btn sheet-menu-btn-success"
                  onClick={exportMapJson}
                >
                  <span className="sheet-menu-left">
                    <span className="sheet-menu-title">Simpan &amp; Ekspor Map</span>
                    <span className="sheet-menu-desc">Unduh konfigurasi map terbaru (.json)</span>
                  </span>
                  <span className="sheet-menu-meta">Unduh</span>
                </button>
              </div>

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setSettingsOpen(false)}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet Add / Edit Node */}
      {nodeModalOpen && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setNodeModalOpen(false)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">
                    {editingNodeId ? `Edit ${nodeModalType.toUpperCase()}` : `Tambah ${nodeModalType.toUpperCase()}`}
                  </h3>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setNodeModalOpen(false)}
                  aria-label="Tutup form"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              {nodeFormError && (
                <div className="sheet-inline-error">{nodeFormError}</div>
              )}

              <div className="sheet-form-stack">
                <div className="sheet-field">
                  <label>Nama</label>
                  <input
                    type="text"
                    className="sheet-input"
                    value={formName}
                    onChange={(e) => {
                      setFormName(e.target.value);
                      if (nodeFormError) setNodeFormError('');
                    }}
                    placeholder="Nama..."
                  />
                </div>
                <div className="sheet-grid-2">
                  <div className="sheet-field">
                    <label>Row (Y)</label>
                    <input
                      type="number"
                      className="sheet-input"
                      value={formRow}
                      onChange={(e) => setFormRow(Number(e.target.value))}
                    />
                  </div>
                  <div className="sheet-field">
                    <label>Col (X)</label>
                    <input
                      type="number"
                      className="sheet-input"
                      value={formCol}
                      onChange={(e) => setFormCol(Number(e.target.value))}
                    />
                  </div>
                </div>
                {nodeModalType === 'line' && (
                  <>
                    <div className="sheet-grid-2">
                      <div className="sheet-field">
                        <label>Tinggi (Rows)</label>
                        <input
                          type="number"
                          className="sheet-input"
                          value={formHeight}
                          onChange={(e) => setFormHeight(Number(e.target.value))}
                        />
                      </div>
                      <div className="sheet-field">
                        <label>Lebar (Cols)</label>
                        <input
                          type="number"
                          className="sheet-input"
                          value={formWidth}
                          onChange={(e) => setFormWidth(Number(e.target.value))}
                        />
                      </div>
                    </div>
                    <div className="sheet-grid-2">
                      <div className="sheet-field">
                        <label>Warna Garis (Hex)</label>
                        <input
                          type="text"
                          className="sheet-input"
                          value={formBorder}
                          onChange={(e) => setFormBorder(e.target.value)}
                        />
                      </div>
                      <div className="sheet-field">
                        <label>Warna Teks (Hex)</label>
                        <input
                          type="text"
                          className="sheet-input"
                          value={formText}
                          onChange={(e) => setFormText(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                )}
                {nodeModalType === 'machine' && (
                  <div className="sheet-grid-2">
                    <div className="sheet-field">
                      <label>Cluster</label>
                      <input
                        type="text"
                        className="sheet-input"
                        value={formCluster}
                        onChange={(e) => setFormCluster(e.target.value)}
                      />
                    </div>
                    <div className="sheet-field">
                      <label>Qty Timbang</label>
                      <input
                        type="number"
                        className="sheet-input"
                        value={formQty}
                        onChange={(e) => setFormQty(Number(e.target.value))}
                      />
                    </div>
                  </div>
                )}
                {nodeModalType === 'cqi' && (
                  <div className="sheet-field">
                    <label>Prioritas Mesin (Pisahkan dg koma)</label>
                    <input
                      type="text"
                      className="sheet-input"
                      value={formPrio}
                      onChange={(e) => setFormPrio(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setNodeModalOpen(false)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-primary"
                  onClick={submitNodeModal}
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet Peringatan Reset Planning */}
      {pendingResetAction && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 2550 }}
          onClick={() => setPendingResetAction(null)}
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
                  onClick={() => setPendingResetAction(null)}
                  aria-label="Tutup peringatan"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
              <p className="sheet-body-text">
                Tindakan ini akan mengatur ulang status mesin/CQI dan mereset hasil alokasi perencanaan saat ini. Lanjutkan?
              </p>
              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setPendingResetAction(null)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-danger"
                  onClick={() => {
                    const act = pendingResetAction;
                    setPendingResetAction(null);
                    act();
                  }}
                >
                  Lanjutkan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet Konfirmasi Hapus Node */}
      {deleteTarget && (
        <div
          className="app-sheet-overlay"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 2600 }}
          onClick={() => setDeleteTarget(null)}
        >
          <div className="app-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle" />
            <div className="sheet-inner-container">
              <div className="sheet-header-row">
                <div>
                  <h3 className="sheet-title">Hapus Objek</h3>
                </div>
                <button
                  type="button"
                  className="sheet-close-btn"
                  onClick={() => setDeleteTarget(null)}
                  aria-label="Tutup konfirmasi"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
              <p className="sheet-body-text">
                Hapus <strong>&ldquo;{deleteTarget.name}&rdquo;</strong> dari map?
              </p>
              <div className="sheet-actions-row">
                <button
                  type="button"
                  className="sheet-btn sheet-btn-secondary"
                  onClick={() => setDeleteTarget(null)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="sheet-btn sheet-btn-danger"
                  onClick={confirmDeleteNode}
                >
                  Hapus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
