import { formatIndonesianDate, rule } from '../engine/brain';
import {
  getCachedGoogleAccessToken,
  refreshGoogleSheetsToken,
} from '../lib/firebase';
import { ActivePlanning, MachineNode } from '../types/planning';

const MASTER_SHEET_TITLE = 'PLAN LIQUID 3 - Master Planning Quality';
const TAB_LATEST = 'Planning Terbaru';
const TAB_DIAGRAM = 'Diagram & Detail';
const LEGACY_TAB_SUMMARY = 'Ringkasan Harian';

export interface SheetSyncResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  syncedAt: string;
  action: 'created' | 'updated';
}

interface SpreadsheetSheetInfo {
  properties?: {
    sheetId?: number;
    title?: string;
    index?: number;
  };
  charts?: Array<{
    chartId?: number;
  }>;
}

interface SpreadsheetMeta {
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties?: { title?: string };
  sheets?: SpreadsheetSheetInfo[];
}

interface RgbColor {
  red: number;
  green: number;
  blue: number;
}

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return { red: r, green: g, blue: b };
}

const COLORS = {
  navy: hexToRgb('#1E3A5F'),
  cobalt: hexToRgb('#2563EB'),
  teal: hexToRgb('#0F766E'),
  tealSoft: hexToRgb('#CCFBF1'),
  tealLight: hexToRgb('#F0FDFA'),
  slateIce: hexToRgb('#E2E8F0'),
  slateSoft: hexToRgb('#F8FAFC'),
  slateMuted: hexToRgb('#475569'),
  slateDark: hexToRgb('#0F172A'),
  borderSoft: hexToRgb('#CBD5E1'),
  white: hexToRgb('#FFFFFF'),
  indigoSoft: hexToRgb('#EEF2FF'),
  indigoText: hexToRgb('#312E81'),
  blueSoft: hexToRgb('#EFF6FF'),
  blueText: hexToRgb('#1D4ED8'),
  emeraldSoft: hexToRgb('#DCFCE7'),
  emeraldText: hexToRgb('#166534'),
  mintSoft: hexToRgb('#ECFDF5'),
  mintText: hexToRgb('#065F46'),
  amberSoft: hexToRgb('#FEF3C7'),
  amberText: hexToRgb('#92400E'),
  orangeSoft: hexToRgb('#FFEDD5'),
  orangeText: hexToRgb('#9A3412'),
  redSolid: hexToRgb('#DC2626'),
  redSoft: hexToRgb('#FEE2E2'),
  redText: hexToRgb('#991B1B'),
};

function makeBorders(color: RgbColor = COLORS.borderSoft, style: 'SOLID' | 'SOLID_MEDIUM' = 'SOLID') {
  const side = { style, width: style === 'SOLID_MEDIUM' ? 2 : 1, color };
  return { top: side, bottom: side, left: side, right: side };
}

function buildCellFormatRequest(
  sheetId: number,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number,
  options: {
    bg?: RgbColor;
    fg?: RgbColor;
    bold?: boolean;
    fontSize?: number;
    fontFamily?: string;
    hAlign?: 'LEFT' | 'CENTER' | 'RIGHT';
    vAlign?: 'TOP' | 'MIDDLE' | 'BOTTOM';
    wrap?: 'WRAP' | 'OVERFLOW_CELL' | 'CLIP';
    borders?: ReturnType<typeof makeBorders>;
    numberFormat?: { type: string; pattern: string };
  }
) {
  const userEnteredFormat: Record<string, unknown> = {};
  const fields: string[] = [];

  if (options.bg) {
    userEnteredFormat.backgroundColor = options.bg;
    fields.push('userEnteredFormat.backgroundColor');
  }
  if (options.fg || options.bold !== undefined || options.fontSize || options.fontFamily) {
    userEnteredFormat.textFormat = {
      ...(options.fg ? { foregroundColor: options.fg } : {}),
      ...(options.bold !== undefined ? { bold: options.bold } : {}),
      ...(options.fontSize ? { fontSize: options.fontSize } : {}),
      fontFamily: options.fontFamily || 'Plus Jakarta Sans',
    };
    fields.push('userEnteredFormat.textFormat');
  }
  if (options.hAlign) {
    userEnteredFormat.horizontalAlignment = options.hAlign;
    fields.push('userEnteredFormat.horizontalAlignment');
  }
  if (options.vAlign) {
    userEnteredFormat.verticalAlignment = options.vAlign;
    fields.push('userEnteredFormat.verticalAlignment');
  }
  if (options.wrap) {
    userEnteredFormat.wrapStrategy = options.wrap;
    fields.push('userEnteredFormat.wrapStrategy');
  }
  if (options.borders) {
    userEnteredFormat.borders = options.borders;
    fields.push('userEnteredFormat.borders');
  }
  if (options.numberFormat) {
    userEnteredFormat.numberFormat = options.numberFormat;
    fields.push('userEnteredFormat.numberFormat');
  }

  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: startRow,
        endRowIndex: endRow,
        startColumnIndex: startCol,
        endColumnIndex: endCol,
      },
      cell: { userEnteredFormat },
      fields: fields.join(','),
    },
  };
}

function buildMergeRequest(
  sheetId: number,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number
) {
  return {
    mergeCells: {
      range: {
        sheetId,
        startRowIndex: startRow,
        endRowIndex: endRow,
        startColumnIndex: startCol,
        endColumnIndex: endCol,
      },
      mergeType: 'MERGE_ALL',
    },
  };
}

function buildColWidthRequest(sheetId: number, colIndex: number, pixelSize: number) {
  return {
    updateDimensionProperties: {
      range: {
        sheetId,
        dimension: 'COLUMNS',
        startIndex: colIndex,
        endIndex: colIndex + 1,
      },
      properties: { pixelSize },
      fields: 'pixelSize',
    },
  };
}

function buildRowHeightRequest(sheetId: number, startRow: number, endRow: number, pixelSize: number) {
  return {
    updateDimensionProperties: {
      range: {
        sheetId,
        dimension: 'ROWS',
        startIndex: startRow,
        endIndex: endRow,
      },
      properties: { pixelSize },
      fields: 'pixelSize',
    },
  };
}

async function getValidAccessToken(): Promise<string> {
  const cached = getCachedGoogleAccessToken();
  if (cached) return cached;
  return refreshGoogleSheetsToken();
}

async function googleApiFetch(url: string, init: RequestInit, token: string): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  if (res.status === 401 || res.status === 403) {
    const freshToken = await refreshGoogleSheetsToken();
    return fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${freshToken}`,
        'Content-Type': 'application/json',
      },
    });
  }
  return res;
}

async function findExistingMasterSpreadsheet(token: string): Promise<string | null> {
  const q = encodeURIComponent(
    `name='${MASTER_SHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
  );
  const res = await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,trashed)&pageSize=5`,
    { method: 'GET' },
    token
  );
  if (!res.ok) return null;
  const data = await res.json();
  const files = Array.isArray(data.files) ? data.files : [];
  return files[0]?.id || null;
}

async function fetchSpreadsheetMeta(spreadsheetId: string, token: string): Promise<SpreadsheetMeta | null> {
  const res = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,index),charts(chartId))`,
    { method: 'GET' },
    token
  );
  if (!res.ok) return null;
  return (await res.json()) as SpreadsheetMeta;
}

async function createMasterSpreadsheet(token: string): Promise<SpreadsheetMeta> {
  const res = await googleApiFetch(
    'https://sheets.googleapis.com/v4/spreadsheets',
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: MASTER_SHEET_TITLE },
        sheets: [
          {
            properties: {
              title: TAB_LATEST,
              index: 0,
              tabColor: COLORS.navy,
            },
          },
          {
            properties: {
              title: TAB_DIAGRAM,
              index: 1,
              tabColor: COLORS.teal,
            },
          },
        ],
      }),
    },
    token
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal membuat Google Spreadsheet: ${errText}`);
  }
  return (await res.json()) as SpreadsheetMeta;
}

async function readSheetValues(spreadsheetId: string, range: string, token: string): Promise<string[][]> {
  const res = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}`,
    { method: 'GET' },
    token
  );
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.values) ? data.values : [];
}

async function executeBatchUpdate(
  spreadsheetId: string,
  requests: Record<string, unknown>[],
  token: string
): Promise<void> {
  if (requests.length === 0) return;
  const res = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    },
    token
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal memformat Google Sheets: ${errText}`);
  }
}

async function ensureTwoCleanTabs(
  meta: SpreadsheetMeta,
  token: string
): Promise<{ latestSheetId: number; diagramSheetId: number; existingCharts: number[] }> {
  const sheets = meta.sheets || [];
  const byTitle = new Map<string, SpreadsheetSheetInfo>();
  sheets.forEach((s) => {
    if (s.properties?.title) byTitle.set(s.properties.title, s);
  });

  const setupRequests: Record<string, unknown>[] = [];
  if (!byTitle.has(TAB_LATEST)) {
    setupRequests.push({
      addSheet: {
        properties: { title: TAB_LATEST, index: 0, tabColor: COLORS.navy },
      },
    });
  }
  if (!byTitle.has(TAB_DIAGRAM)) {
    setupRequests.push({
      addSheet: {
        properties: { title: TAB_DIAGRAM, index: 1, tabColor: COLORS.teal },
      },
    });
  }

  if (setupRequests.length > 0) {
    await executeBatchUpdate(meta.spreadsheetId, setupRequests, token);
  }

  const refreshed = (await fetchSpreadsheetMeta(meta.spreadsheetId, token)) || meta;
  const updatedSheets = refreshed.sheets || [];
  const cleanupRequests: Record<string, unknown>[] = [];
  let latestSheetId = 0;
  let diagramSheetId = 0;
  const existingCharts: number[] = [];

  updatedSheets.forEach((s) => {
    const title = s.properties?.title || '';
    const sheetId = s.properties?.sheetId;
    if (sheetId === undefined) return;

    if (title === TAB_LATEST) {
      latestSheetId = sheetId;
      cleanupRequests.push({
        updateSheetProperties: {
          properties: { sheetId, index: 0, tabColor: COLORS.navy },
          fields: 'index,tabColor',
        },
      });
    } else if (title === TAB_DIAGRAM) {
      diagramSheetId = sheetId;
      cleanupRequests.push({
        updateSheetProperties: {
          properties: { sheetId, index: 1, tabColor: COLORS.teal },
          fields: 'index,tabColor',
        },
      });
      (s.charts || []).forEach((ch) => {
        if (typeof ch.chartId === 'number') existingCharts.push(ch.chartId);
      });
    } else {
      cleanupRequests.push({ deleteSheet: { sheetId } });
    }
  });

  existingCharts.forEach((chartId) => {
    cleanupRequests.push({ deleteEmbeddedObject: { objectId: chartId } });
  });

  if (cleanupRequests.length > 0) {
    await executeBatchUpdate(meta.spreadsheetId, cleanupRequests, token);
  }

  return { latestSheetId, diagramSheetId, existingCharts };
}

interface HistoryLogRow {
  key: string;
  date: string;
  dateDisplay: string;
  shift: string | number;
  totalCqi: string | number;
  totalMachines: string | number;
  totalCore: string | number;
  totalNonCore: string | number;
  totalLongshift: string | number;
  specialSummary: string;
  syncedAt: string;
}

async function readExistingHistoryRows(
  meta: SpreadsheetMeta,
  token: string
): Promise<HistoryLogRow[]> {
  const results: HistoryLogRow[] = [];
  const seen = new Set<string>();
  const titles = new Set((meta.sheets || []).map((s) => s.properties?.title).filter(Boolean));

  if (titles.has(TAB_DIAGRAM)) {
    const rows = await readSheetValues(meta.spreadsheetId, `${TAB_DIAGRAM}!A1:K1000`, token);
    const headerIdx = rows.findIndex((r) => r[0] === 'Kunci' && r[1] === 'Tanggal');
    if (headerIdx >= 0) {
      for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r[0] || !r[1]) continue;
        if (seen.has(r[0])) continue;
        seen.add(r[0]);
        results.push({
          key: r[0],
          date: r[1],
          dateDisplay: r[2] || formatIndonesianDate(r[1]),
          shift: r[3] || 1,
          totalCqi: r[4] || 0,
          totalMachines: r[5] || 0,
          totalCore: r[6] || 0,
          totalNonCore: r[7] || 0,
          totalLongshift: r[8] || 0,
          specialSummary: r[9] || '-',
          syncedAt: r[10] || '',
        });
      }
    }
  }

  // Migrate rows from legacy 3-tab spreadsheet if present
  if (titles.has(LEGACY_TAB_SUMMARY)) {
    const legacyRows = await readSheetValues(
      meta.spreadsheetId,
      `${LEGACY_TAB_SUMMARY}!A2:M500`,
      token
    );
    legacyRows.forEach((r) => {
      if (!r || !r[0] || !r[1] || seen.has(r[0])) return;
      seen.add(r[0]);
      const special = `QC: ${r[9] || '-'} | Mil: ${r[10] || '-'} | FG: ${r[11] || '-'}`;
      results.push({
        key: r[0],
        date: r[1],
        dateDisplay: r[2] || formatIndonesianDate(r[1]),
        shift: r[3] || 1,
        totalCqi: r[4] || 0,
        totalMachines: r[5] || 0,
        totalCore: r[6] || 0,
        totalNonCore: r[7] || 0,
        totalLongshift: r[8] || 0,
        specialSummary: special,
        syncedAt: r[12] || '',
      });
    });
  }

  return results;
}

export async function syncPlanningToSingleMasterSheet(
  plan: ActivePlanning,
  runningMachines: MachineNode[],
  savedSpreadsheetId: string
): Promise<SheetSyncResult> {
  const token = await getValidAccessToken();
  let meta: SpreadsheetMeta | null = null;
  let action: 'created' | 'updated' = 'updated';

  if (savedSpreadsheetId) {
    meta = await fetchSpreadsheetMeta(savedSpreadsheetId, token);
  }
  if (!meta) {
    const foundId = await findExistingMasterSpreadsheet(token);
    if (foundId) {
      meta = await fetchSpreadsheetMeta(foundId, token);
    }
  }
  if (!meta) {
    meta = await createMasterSpreadsheet(token);
    action = 'created';
  }

  // Read historical rows BEFORE cleaning old tabs
  const previousHistory = await readExistingHistoryRows(meta, token);

  const { latestSheetId, diagramSheetId } = await ensureTwoCleanTabs(meta, token);

  const syncedAt = new Date().toISOString();
  const syncTimeDisplay = new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const planDate = plan.date || new Date().toISOString().slice(0, 10);
  const shiftNum = Number(plan.shift || 1);
  const dateDisplay = formatIndonesianDate(planDate);
  const sortedSlots = [...(plan.slots || [])].sort(
    (a, b) => rule.getCqiNumber(a) - rule.getCqiNumber(b)
  );

  const totalMachines = sortedSlots.reduce((acc, s) => acc + (s.machines || []).length, 0);
  const unassignedCount = (plan.unassignedMachines || []).length;
  const totalCore = sortedSlots.reduce((acc, s) => acc + (s.coreNames || []).length, 0);
  const totalNonCore = sortedSlots.reduce((acc, s) => acc + (s.nonCore || []).length, 0);
  const totalLongshift = sortedSlots.reduce((acc, s) => acc + (s.longshift || []).length, 0);

  const qcList = (plan.qcPassed || []).map((q) => q.trim()).filter(Boolean);
  const qcStr = qcList.join(', ') || '-';
  const milStdStr = plan.milStd !== undefined ? plan.milStd.trim() || '-' : 'Yadi';
  const supportFgStr = plan.supportFg !== undefined ? plan.supportFg.trim() || '-' : 'Priyya';
  const recordKey = `${planDate}#S${shiftNum}`;

  // Analyze CQI status counts
  let overloadCount = 0;
  let shortageCount = 0;
  sortedSlots.forEach((s) => {
    const macLen = (s.machines || []).length;
    if (macLen > 8) overloadCount++;
    if (rule.getCqiShortage(s)) shortageCount++;
  });
  const overallStatus =
    unassignedCount > 0 || overloadCount > 0 || shortageCount > 0
      ? 'PERLU PERHATIAN'
      : 'SIAP / OPTIMAL';

  // =========================================================================
  // TAB 1: "Planning Terbaru" (A..G)
  // =========================================================================
  const latestRows: (string | number)[][] = [
    ['PLANNING LIQUID 3 — JADWAL AKTIF QUALITY', '', '', '', '', '', ''],
    [`Hari/Tanggal: ${dateDisplay}   |   Shift: ${shiftNum}   |   Disinkronkan: ${syncTimeDisplay}`, '', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
    ['TOTAL CQI AKTIF', '', 'MESIN TERALOKASI', 'CORE', 'NON-CORE / (LS)', 'UNASSIGNED', 'STATUS PLANNING'],
    [`${sortedSlots.length} CQI`, '', `${totalMachines} Mesin`, `${totalCore} Orang`, `${totalNonCore} NC + ${totalLongshift} LS`, `${unassignedCount} Mesin`, overallStatus],
    ['', '', '', '', '', '', ''],
    ['NO', 'CQI', 'LINE', 'CORE', 'NON-CORE / (LS)', 'MESIN TERALOKASI', 'JML'],
  ];

  interface SlotBlockMeta {
    startRowIdx: number;
    rowCount: number;
    slotIdx: number;
    subTypes: Array<'nc' | 'ls' | 'none'>;
    subMacCounts: number[];
    isOverload: boolean;
    hasShortage: boolean;
  }

  const slotBlocks: SlotBlockMeta[] = [];

  sortedSlots.forEach((s, idx) => {
    const cqiNum = rule.getCqiNumber(s);
    const coreStr = (s.coreNames || []).join(', ') || '-';
    const ncArr = rule.getSlotSupportPersonnel(s);
    const lineLabel = s.line || rule.getCqiPrimaryLine(s.cqi) || '-';
    const startRowIdx = latestRows.length;
    const subTypes: Array<'nc' | 'ls' | 'none'> = [];
    const subMacCounts: number[] = [];

    if (ncArr.length === 0) {
      const parts = rule.getSlotMachineParts(s.machines || [], runningMachines);
      const count = (s.machines || []).length;
      latestRows.push([
        idx + 1,
        `CQI ${cqiNum}`,
        lineLabel,
        coreStr,
        '-',
        parts.map((p) => p.text).join(', ') || '-',
        count,
      ]);
      subTypes.push('none');
      subMacCounts.push(count);
    } else if (ncArr.length === 1) {
      const isLs = rule.isLongshiftToken(ncArr[0]);
      const label = isLs ? '(LS)' : ncArr[0];
      const parts = rule.getSlotMachineParts(s.machines || [], runningMachines);
      const count = (s.machines || []).length;
      latestRows.push([
        idx + 1,
        `CQI ${cqiNum}`,
        lineLabel,
        coreStr,
        label,
        parts.map((p) => p.text).join(', ') || '-',
        count,
      ]);
      subTypes.push(isLs ? 'ls' : 'nc');
      subMacCounts.push(count);
    } else {
      const buckets = rule.partitionMachinesBySupport(
        s.machines || [],
        ncArr.length,
        s.machineColAssignments || null
      );
      ncArr.forEach((nc, pIdx) => {
        const isLs = rule.isLongshiftToken(nc);
        const label = isLs ? '(LS)' : nc;
        const pMacs = buckets[pIdx] || [];
        const parts = rule.getSlotMachineParts(pMacs, runningMachines);
        latestRows.push([
          pIdx === 0 ? idx + 1 : '',
          pIdx === 0 ? `CQI ${cqiNum}` : '',
          pIdx === 0 ? lineLabel : '',
          pIdx === 0 ? coreStr : '',
          label,
          parts.map((p) => p.text).join(', ') || '-',
          pMacs.length,
        ]);
        subTypes.push(isLs ? 'ls' : 'nc');
        subMacCounts.push(pMacs.length);
      });
    }

    slotBlocks.push({
      startRowIdx,
      rowCount: latestRows.length - startRowIdx,
      slotIdx: idx,
      subTypes,
      subMacCounts,
      isOverload: (s.machines || []).length > 8,
      hasShortage: Boolean(rule.getCqiShortage(s)),
    });
  });

  let unassignedHeaderRowIdx = -1;
  let unassignedDataRowIdx = -1;
  if (unassignedCount > 0) {
    latestRows.push(['', '', '', '', '', '', '']);
    unassignedHeaderRowIdx = latestRows.length;
    latestRows.push([`PERHATIAN: ${unassignedCount} MESIN BELUM TERALOKASI (UNASSIGNED)`, '', '', '', '', '', '']);
    unassignedDataRowIdx = latestRows.length;
    const unParts = rule.getSlotMachineParts(plan.unassignedMachines, runningMachines);
    latestRows.push(['-', 'UNASSIGNED', '-', '-', '-', unParts.map((p) => p.text).join(', '), unassignedCount]);
  }

  latestRows.push(['', '', '', '', '', '', '']);
  const specialHeaderRowIdx = latestRows.length;
  latestRows.push(['TUGAS KHUSUS QUALITY — QC PASSED', '', '', 'MIL-STD', '', 'SUPPORT FG', '']);

  const qcDisplayRows = qcList.length > 0 ? qcList : ['-'];
  const specialDataStartIdx = latestRows.length;
  qcDisplayRows.forEach((qcName, i) => {
    latestRows.push([
      `QC ${i + 1}`,
      qcName,
      '',
      i === 0 ? milStdStr : '',
      '',
      i === 0 ? supportFgStr : '',
      '',
    ]);
  });

  // =========================================================================
  // TAB 2: "Diagram & Detail" (A..K)
  // =========================================================================
  const diagramRows: (string | number)[][] = [
    ['DIAGRAM BEBAN KERJA & REKAP DETAIL PLANNING — PLAN LIQUID 3', '', '', '', '', '', '', '', '', '', ''],
    [`Snapshot Aktif: ${dateDisplay}   |   Shift: ${shiftNum}   |   Update: ${syncTimeDisplay}`, '', '', '', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', '', '', '', ''],
    ['CQI', 'Line', 'Jumlah Mesin', 'Total MP', 'Utilisasi', 'Status Beban'],
  ];

  const cqiChartStartRow = 3; // header at row index 3 (row 4 in 1-based)
  const cqiStatusLabels: string[] = [];

  sortedSlots.forEach((s) => {
    const cqiNum = rule.getCqiNumber(s);
    const lineLabel = s.line || rule.getCqiPrimaryLine(s.cqi) || '-';
    const macLen = (s.machines || []).length;
    const mpCount =
      (s.coreNames || []).length + (s.nonCore || []).length + (s.longshift || []).length;
    const utilRatio = Math.round((macLen / 8) * 100) / 100;
    const shortage = rule.getCqiShortage(s);
    const capRule = rule.getClusterCapacityRule(s);

    let statusText = 'Optimal';
    if (macLen === 0) statusText = 'Kosong';
    else if (macLen > 8) statusText = 'Overload';
    else if (shortage) statusText = shortage.missingCore ? 'Kurang Core' : 'Kurang Support';
    else if (macLen > capRule.max1Nc && s.nonCore.length + s.longshift.length < 2) {
      statusText = 'Padat';
    }

    cqiStatusLabels.push(statusText);
    diagramRows.push([`CQI ${cqiNum}`, lineLabel, macLen, mpCount, utilRatio, statusText]);
  });

  if (sortedSlots.length === 0) {
    cqiStatusLabels.push('Kosong');
    diagramRows.push(['CQI -', '-', 0, 0, 0, 'Kosong']);
  }
  const cqiChartEndRow = diagramRows.length; // exclusive

  // Manpower composition table below CQI table (columns A..C)
  diagramRows.push(['', '', '', '', '', '']);
  const mpTableHeaderRow = diagramRows.length;
  diagramRows.push(['Kategori Manpower', 'Jumlah', 'Peran Tugas']);
  const mpTableDataStartRow = diagramRows.length;
  diagramRows.push(['Core Manpower', totalCore, 'Operator Utama CQI']);
  diagramRows.push(['Non-Core', totalNonCore, 'Support Reguler']);
  diagramRows.push(['Longshift (LS)', totalLongshift, 'Support Tambahan']);
  diagramRows.push(['QC Passed', qcList.length, qcStr]);
  const mpTableDataEndRow = diagramRows.length;

  // Ensure History table sits cleanly below embedded charts (charts occupy ~rows 3..33 on cols H..K)
  while (diagramRows.length < 35) {
    diagramRows.push(['', '', '', '', '', '', '', '', '', '', '']);
  }

  const historyBannerRowIdx = diagramRows.length;
  diagramRows.push(['RIWAYAT & DETAIL REKAP MULTI-SHIFT (TERDATA DALAM 1 FILE)', '', '', '', '', '', '', '', '', '', '']);
  const historyHeaderRowIdx = diagramRows.length;
  diagramRows.push([
    'Kunci',
    'Tanggal',
    'Hari/Tanggal',
    'Shift',
    'Total CQI',
    'Mesin Running',
    'Core',
    'Non-Core',
    'Longshift',
    'Tugas Khusus (QC / Mil-Std / FG)',
    'Terakhir Disinkronkan',
  ]);

  const currentHistoryEntry: HistoryLogRow = {
    key: recordKey,
    date: planDate,
    dateDisplay,
    shift: shiftNum,
    totalCqi: sortedSlots.length,
    totalMachines,
    totalCore,
    totalNonCore,
    totalLongshift,
    specialSummary: `QC: ${qcStr} | Mil-Std: ${milStdStr} | FG: ${supportFgStr}`,
    syncedAt: syncTimeDisplay,
  };

  const mergedHistory = [
    currentHistoryEntry,
    ...previousHistory.filter((h) => h.key !== recordKey),
  ].sort((a, b) => {
    const cmpDate = String(b.date).localeCompare(String(a.date));
    if (cmpDate !== 0) return cmpDate;
    return Number(b.shift) - Number(a.shift);
  });

  const historyDataStartIdx = diagramRows.length;
  mergedHistory.forEach((h) => {
    diagramRows.push([
      h.key,
      h.date,
      h.dateDisplay,
      h.shift,
      h.totalCqi,
      h.totalMachines,
      h.totalCore,
      h.totalNonCore,
      h.totalLongshift,
      h.specialSummary,
      h.syncedAt || syncedAt,
    ]);
  });
  const historyDataEndIdx = diagramRows.length;

  // =========================================================================
  // Clear old formatting/merges & Write both tabs
  // =========================================================================
  const clearFormatRequests: Record<string, unknown>[] = [
    {
      unmergeCells: {
        range: { sheetId: latestSheetId, startRowIndex: 0, endRowIndex: 500, startColumnIndex: 0, endColumnIndex: 12 },
      },
    },
    {
      unmergeCells: {
        range: { sheetId: diagramSheetId, startRowIndex: 0, endRowIndex: 800, startColumnIndex: 0, endColumnIndex: 14 },
      },
    },
    {
      updateCells: {
        range: { sheetId: latestSheetId, startRowIndex: 0, endRowIndex: 500, startColumnIndex: 0, endColumnIndex: 12 },
        fields: 'userEnteredValue,userEnteredFormat',
      },
    },
    {
      updateCells: {
        range: { sheetId: diagramSheetId, startRowIndex: 0, endRowIndex: 800, startColumnIndex: 0, endColumnIndex: 14 },
        fields: 'userEnteredValue,userEnteredFormat',
      },
    },
  ];
  await executeBatchUpdate(meta.spreadsheetId, clearFormatRequests, token);

  const valuesBatchRes = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      meta.spreadsheetId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `${TAB_LATEST}!A1`, values: latestRows },
          { range: `${TAB_DIAGRAM}!A1`, values: diagramRows },
        ],
      }),
    },
    token
  );
  if (!valuesBatchRes.ok) {
    const errText = await valuesBatchRes.text();
    throw new Error(`Gagal menulis data ke Google Sheets: ${errText}`);
  }

  // =========================================================================
  // Apply Rich Styling, Merges, Column Widths & Native Charts
  // =========================================================================
  const styleRequests: Record<string, unknown>[] = [
    // --- TAB 1: Planning Terbaru ---
    {
      updateSheetProperties: {
        properties: { sheetId: latestSheetId, gridProperties: { frozenRowCount: 7 } },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    buildColWidthRequest(latestSheetId, 0, 56),
    buildColWidthRequest(latestSheetId, 1, 96),
    buildColWidthRequest(latestSheetId, 2, 110),
    buildColWidthRequest(latestSheetId, 3, 145),
    buildColWidthRequest(latestSheetId, 4, 165),
    buildColWidthRequest(latestSheetId, 5, 390),
    buildColWidthRequest(latestSheetId, 6, 74),

    // Title & Subtitle Banner
    buildMergeRequest(latestSheetId, 0, 1, 0, 7),
    buildRowHeightRequest(latestSheetId, 0, 1, 38),
    buildCellFormatRequest(latestSheetId, 0, 1, 0, 7, {
      bg: COLORS.navy,
      fg: COLORS.white,
      bold: true,
      fontSize: 13,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.navy),
    }),
    buildMergeRequest(latestSheetId, 1, 2, 0, 7),
    buildRowHeightRequest(latestSheetId, 1, 2, 24),
    buildCellFormatRequest(latestSheetId, 1, 2, 0, 7, {
      bg: COLORS.slateIce,
      fg: COLORS.slateDark,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),
    buildRowHeightRequest(latestSheetId, 2, 3, 10),

    // KPI Strip
    buildMergeRequest(latestSheetId, 3, 4, 0, 2),
    buildMergeRequest(latestSheetId, 4, 5, 0, 2),
    buildRowHeightRequest(latestSheetId, 3, 4, 22),
    buildRowHeightRequest(latestSheetId, 4, 5, 28),
    buildCellFormatRequest(latestSheetId, 3, 4, 0, 7, {
      bg: COLORS.indigoSoft,
      fg: COLORS.indigoText,
      bold: true,
      fontSize: 9,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),
    buildCellFormatRequest(latestSheetId, 4, 5, 0, 6, {
      bg: COLORS.white,
      fg: COLORS.slateDark,
      bold: true,
      fontSize: 11,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),
    buildCellFormatRequest(latestSheetId, 4, 5, 6, 7, {
      bg: overallStatus === 'SIAP / OPTIMAL' ? COLORS.emeraldSoft : COLORS.amberSoft,
      fg: overallStatus === 'SIAP / OPTIMAL' ? COLORS.emeraldText : COLORS.amberText,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),
    buildRowHeightRequest(latestSheetId, 5, 6, 10),

    // Table Header
    buildRowHeightRequest(latestSheetId, 6, 7, 28),
    buildCellFormatRequest(latestSheetId, 6, 7, 0, 7, {
      bg: COLORS.cobalt,
      fg: COLORS.white,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      wrap: 'WRAP',
      borders: makeBorders(COLORS.cobalt),
    }),
  ];

  // Style each CQI block on Tab 1
  slotBlocks.forEach((blk) => {
    const endRow = blk.startRowIdx + blk.rowCount;
    const zebraBg = blk.slotIdx % 2 === 0 ? COLORS.white : COLORS.slateSoft;
    styleRequests.push(buildRowHeightRequest(latestSheetId, blk.startRowIdx, endRow, 24));

    if (blk.rowCount > 1) {
      styleRequests.push(buildMergeRequest(latestSheetId, blk.startRowIdx, endRow, 0, 1));
      styleRequests.push(buildMergeRequest(latestSheetId, blk.startRowIdx, endRow, 1, 2));
      styleRequests.push(buildMergeRequest(latestSheetId, blk.startRowIdx, endRow, 2, 3));
      styleRequests.push(buildMergeRequest(latestSheetId, blk.startRowIdx, endRow, 3, 4));
    }

    // Col A (NO) & Col C (LINE)
    styleRequests.push(
      buildCellFormatRequest(latestSheetId, blk.startRowIdx, endRow, 0, 1, {
        bg: zebraBg,
        fg: COLORS.slateMuted,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(latestSheetId, blk.startRowIdx, endRow, 1, 2, {
        bg: COLORS.indigoSoft,
        fg: COLORS.indigoText,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(latestSheetId, blk.startRowIdx, endRow, 2, 3, {
        bg: zebraBg,
        fg: COLORS.slateDark,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(latestSheetId, blk.startRowIdx, endRow, 3, 4, {
        bg: COLORS.blueSoft,
        fg: COLORS.blueText,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        wrap: 'WRAP',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(latestSheetId, blk.startRowIdx, endRow, 5, 6, {
        bg: zebraBg,
        fg: COLORS.slateDark,
        bold: false,
        fontSize: 10,
        hAlign: 'LEFT',
        vAlign: 'MIDDLE',
        wrap: 'WRAP',
        borders: makeBorders(COLORS.borderSoft),
      })
    );

    blk.subTypes.forEach((st, subIdx) => {
      const rIdx = blk.startRowIdx + subIdx;
      const macCnt = blk.subMacCounts[subIdx] || 0;
      const supBg =
        st === 'ls' ? COLORS.amberSoft : st === 'nc' ? COLORS.mintSoft : zebraBg;
      const supFg =
        st === 'ls' ? COLORS.amberText : st === 'nc' ? COLORS.mintText : COLORS.slateMuted;
      styleRequests.push(
        buildCellFormatRequest(latestSheetId, rIdx, rIdx + 1, 4, 5, {
          bg: supBg,
          fg: supFg,
          bold: st !== 'none',
          fontSize: 10,
          hAlign: 'CENTER',
          vAlign: 'MIDDLE',
          borders: makeBorders(COLORS.borderSoft),
        }),
        buildCellFormatRequest(latestSheetId, rIdx, rIdx + 1, 6, 7, {
          bg: blk.isOverload ? COLORS.redSoft : macCnt > 4 ? COLORS.amberSoft : zebraBg,
          fg: blk.isOverload ? COLORS.redText : macCnt > 4 ? COLORS.amberText : COLORS.slateDark,
          bold: true,
          fontSize: 10,
          hAlign: 'CENTER',
          vAlign: 'MIDDLE',
          borders: makeBorders(COLORS.borderSoft),
        })
      );
    });
  });

  if (unassignedHeaderRowIdx >= 0 && unassignedDataRowIdx >= 0) {
    styleRequests.push(
      buildMergeRequest(latestSheetId, unassignedHeaderRowIdx, unassignedHeaderRowIdx + 1, 0, 7),
      buildRowHeightRequest(latestSheetId, unassignedHeaderRowIdx, unassignedHeaderRowIdx + 1, 24),
      buildCellFormatRequest(latestSheetId, unassignedHeaderRowIdx, unassignedHeaderRowIdx + 1, 0, 7, {
        bg: COLORS.redSolid,
        fg: COLORS.white,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.redSolid),
      }),
      buildRowHeightRequest(latestSheetId, unassignedDataRowIdx, unassignedDataRowIdx + 1, 24),
      buildCellFormatRequest(latestSheetId, unassignedDataRowIdx, unassignedDataRowIdx + 1, 0, 7, {
        bg: COLORS.redSoft,
        fg: COLORS.redText,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        wrap: 'WRAP',
        borders: makeBorders(COLORS.redSolid),
      }),
      buildCellFormatRequest(latestSheetId, unassignedDataRowIdx, unassignedDataRowIdx + 1, 5, 6, {
        bg: COLORS.redSoft,
        fg: COLORS.redText,
        bold: true,
        fontSize: 10,
        hAlign: 'LEFT',
        vAlign: 'MIDDLE',
        wrap: 'WRAP',
        borders: makeBorders(COLORS.redSolid),
      })
    );
  }

  // Bottom Tugas Khusus section
  const specialDataEndIdx = specialDataStartIdx + qcDisplayRows.length;
  styleRequests.push(
    buildMergeRequest(latestSheetId, specialHeaderRowIdx, specialHeaderRowIdx + 1, 0, 3),
    buildMergeRequest(latestSheetId, specialHeaderRowIdx, specialHeaderRowIdx + 1, 3, 5),
    buildMergeRequest(latestSheetId, specialHeaderRowIdx, specialHeaderRowIdx + 1, 5, 7),
    buildRowHeightRequest(latestSheetId, specialHeaderRowIdx, specialHeaderRowIdx + 1, 26),
    buildCellFormatRequest(latestSheetId, specialHeaderRowIdx, specialHeaderRowIdx + 1, 0, 3, {
      bg: COLORS.teal,
      fg: COLORS.white,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.teal),
    }),
    buildCellFormatRequest(latestSheetId, specialHeaderRowIdx, specialHeaderRowIdx + 1, 3, 7, {
      bg: COLORS.navy,
      fg: COLORS.white,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.navy),
    })
  );

  for (let r = specialDataStartIdx; r < specialDataEndIdx; r++) {
    styleRequests.push(
      buildRowHeightRequest(latestSheetId, r, r + 1, 22),
      buildMergeRequest(latestSheetId, r, r + 1, 1, 3),
      buildCellFormatRequest(latestSheetId, r, r + 1, 0, 1, {
        bg: COLORS.tealSoft,
        fg: COLORS.teal,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(latestSheetId, r, r + 1, 1, 3, {
        bg: COLORS.tealLight,
        fg: COLORS.slateDark,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      })
    );
  }

  styleRequests.push(
    buildMergeRequest(latestSheetId, specialDataStartIdx, specialDataEndIdx, 3, 5),
    buildMergeRequest(latestSheetId, specialDataStartIdx, specialDataEndIdx, 5, 7),
    buildCellFormatRequest(latestSheetId, specialDataStartIdx, specialDataEndIdx, 3, 7, {
      bg: COLORS.indigoSoft,
      fg: COLORS.indigoText,
      bold: true,
      fontSize: 11,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    })
  );

  // --- TAB 2: Diagram & Detail ---
  styleRequests.push(
    buildColWidthRequest(diagramSheetId, 0, 130),
    buildColWidthRequest(diagramSheetId, 1, 105),
    buildColWidthRequest(diagramSheetId, 2, 115),
    buildColWidthRequest(diagramSheetId, 3, 95),
    buildColWidthRequest(diagramSheetId, 4, 95),
    buildColWidthRequest(diagramSheetId, 5, 130),
    buildColWidthRequest(diagramSheetId, 6, 28),
    buildColWidthRequest(diagramSheetId, 7, 130),
    buildColWidthRequest(diagramSheetId, 8, 110),
    buildColWidthRequest(diagramSheetId, 9, 250),
    buildColWidthRequest(diagramSheetId, 10, 160),

    buildMergeRequest(diagramSheetId, 0, 1, 0, 11),
    buildRowHeightRequest(diagramSheetId, 0, 1, 36),
    buildCellFormatRequest(diagramSheetId, 0, 1, 0, 11, {
      bg: COLORS.teal,
      fg: COLORS.white,
      bold: true,
      fontSize: 13,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.teal),
    }),
    buildMergeRequest(diagramSheetId, 1, 2, 0, 11),
    buildRowHeightRequest(diagramSheetId, 1, 2, 24),
    buildCellFormatRequest(diagramSheetId, 1, 2, 0, 11, {
      bg: COLORS.tealSoft,
      fg: COLORS.teal,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),

    // CQI Analytics Table Header
    buildRowHeightRequest(diagramSheetId, cqiChartStartRow, cqiChartStartRow + 1, 26),
    buildCellFormatRequest(diagramSheetId, cqiChartStartRow, cqiChartStartRow + 1, 0, 6, {
      bg: COLORS.navy,
      fg: COLORS.white,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.navy),
    })
  );

  for (let r = cqiChartStartRow + 1; r < cqiChartEndRow; r++) {
    const statusTxt = cqiStatusLabels[r - (cqiChartStartRow + 1)] || 'Optimal';
    const isZebra = (r - cqiChartStartRow) % 2 === 0;
    const rowBg = isZebra ? COLORS.slateSoft : COLORS.white;
    let stBg = COLORS.emeraldSoft;
    let stFg = COLORS.emeraldText;
    if (statusTxt === 'Overload') {
      stBg = COLORS.redSoft;
      stFg = COLORS.redText;
    } else if (statusTxt === 'Padat') {
      stBg = COLORS.amberSoft;
      stFg = COLORS.amberText;
    } else if (statusTxt.startsWith('Kurang')) {
      stBg = COLORS.orangeSoft;
      stFg = COLORS.orangeText;
    } else if (statusTxt === 'Kosong') {
      stBg = COLORS.slateIce;
      stFg = COLORS.slateMuted;
    }

    styleRequests.push(
      buildRowHeightRequest(diagramSheetId, r, r + 1, 22),
      buildCellFormatRequest(diagramSheetId, r, r + 1, 0, 4, {
        bg: rowBg,
        fg: COLORS.slateDark,
        bold: false,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(diagramSheetId, r, r + 1, 0, 1, {
        bg: COLORS.indigoSoft,
        fg: COLORS.indigoText,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(diagramSheetId, r, r + 1, 4, 5, {
        bg: rowBg,
        fg: COLORS.slateDark,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        numberFormat: { type: 'PERCENT', pattern: '0%' },
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(diagramSheetId, r, r + 1, 5, 6, {
        bg: stBg,
        fg: stFg,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        borders: makeBorders(COLORS.borderSoft),
      })
    );
  }

  // Manpower Breakdown Table
  styleRequests.push(
    buildRowHeightRequest(diagramSheetId, mpTableHeaderRow, mpTableHeaderRow + 1, 24),
    buildCellFormatRequest(diagramSheetId, mpTableHeaderRow, mpTableHeaderRow + 1, 0, 3, {
      bg: COLORS.cobalt,
      fg: COLORS.white,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.cobalt),
    }),
    buildRowHeightRequest(diagramSheetId, mpTableDataStartRow, mpTableDataEndRow, 22),
    buildCellFormatRequest(diagramSheetId, mpTableDataStartRow, mpTableDataEndRow, 0, 1, {
      bg: COLORS.blueSoft,
      fg: COLORS.blueText,
      bold: true,
      fontSize: 10,
      hAlign: 'LEFT',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),
    buildCellFormatRequest(diagramSheetId, mpTableDataStartRow, mpTableDataEndRow, 1, 2, {
      bg: COLORS.white,
      fg: COLORS.slateDark,
      bold: true,
      fontSize: 10,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.borderSoft),
    }),
    buildCellFormatRequest(diagramSheetId, mpTableDataStartRow, mpTableDataEndRow, 2, 3, {
      bg: COLORS.slateSoft,
      fg: COLORS.slateMuted,
      bold: false,
      fontSize: 9,
      hAlign: 'LEFT',
      vAlign: 'MIDDLE',
      wrap: 'WRAP',
      borders: makeBorders(COLORS.borderSoft),
    })
  );

  // History Log Table
  styleRequests.push(
    buildMergeRequest(diagramSheetId, historyBannerRowIdx, historyBannerRowIdx + 1, 0, 11),
    buildRowHeightRequest(diagramSheetId, historyBannerRowIdx, historyBannerRowIdx + 1, 28),
    buildCellFormatRequest(diagramSheetId, historyBannerRowIdx, historyBannerRowIdx + 1, 0, 11, {
      bg: COLORS.navy,
      fg: COLORS.white,
      bold: true,
      fontSize: 11,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      borders: makeBorders(COLORS.navy),
    }),
    buildRowHeightRequest(diagramSheetId, historyHeaderRowIdx, historyHeaderRowIdx + 1, 26),
    buildCellFormatRequest(diagramSheetId, historyHeaderRowIdx, historyHeaderRowIdx + 1, 0, 11, {
      bg: COLORS.cobalt,
      fg: COLORS.white,
      bold: true,
      fontSize: 9,
      hAlign: 'CENTER',
      vAlign: 'MIDDLE',
      wrap: 'WRAP',
      borders: makeBorders(COLORS.cobalt),
    })
  );

  for (let r = historyDataStartIdx; r < historyDataEndIdx; r++) {
    const isCurrent = r === historyDataStartIdx;
    const bg = isCurrent
      ? COLORS.emeraldSoft
      : (r - historyDataStartIdx) % 2 === 0
      ? COLORS.white
      : COLORS.slateSoft;
    styleRequests.push(
      buildRowHeightRequest(diagramSheetId, r, r + 1, 22),
      buildCellFormatRequest(diagramSheetId, r, r + 1, 0, 11, {
        bg,
        fg: isCurrent ? COLORS.emeraldText : COLORS.slateDark,
        bold: isCurrent,
        fontSize: 9,
        hAlign: 'CENTER',
        vAlign: 'MIDDLE',
        wrap: 'WRAP',
        borders: makeBorders(COLORS.borderSoft),
      }),
      buildCellFormatRequest(diagramSheetId, r, r + 1, 9, 10, {
        bg,
        fg: isCurrent ? COLORS.emeraldText : COLORS.slateDark,
        bold: isCurrent,
        fontSize: 9,
        hAlign: 'LEFT',
        vAlign: 'MIDDLE',
        wrap: 'WRAP',
        borders: makeBorders(COLORS.borderSoft),
      })
    );
  }

  // Native Embedded Charts on Tab 2 ("Diagram & Detail") anchored on Columns H..K
  styleRequests.push(
    {
      addChart: {
        chart: {
          spec: {
            title: 'Distribusi Mesin & Manpower per CQI',
            basicChart: {
              chartType: 'COLUMN',
              legendPosition: 'BOTTOM_LEGEND',
              headerCount: 1,
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Meja CQI' },
                { position: 'LEFT_AXIS', title: 'Jumlah' },
              ],
              domains: [
                {
                  domain: {
                    sourceRange: {
                      sources: [
                        {
                          sheetId: diagramSheetId,
                          startRowIndex: cqiChartStartRow,
                          endRowIndex: cqiChartEndRow,
                          startColumnIndex: 0,
                          endColumnIndex: 1,
                        },
                      ],
                    },
                  },
                },
              ],
              series: [
                {
                  series: {
                    sourceRange: {
                      sources: [
                        {
                          sheetId: diagramSheetId,
                          startRowIndex: cqiChartStartRow,
                          endRowIndex: cqiChartEndRow,
                          startColumnIndex: 2,
                          endColumnIndex: 3,
                        },
                      ],
                    },
                  },
                  targetAxis: 'LEFT_AXIS',
                  color: COLORS.cobalt,
                },
                {
                  series: {
                    sourceRange: {
                      sources: [
                        {
                          sheetId: diagramSheetId,
                          startRowIndex: cqiChartStartRow,
                          endRowIndex: cqiChartEndRow,
                          startColumnIndex: 3,
                          endColumnIndex: 4,
                        },
                      ],
                    },
                  },
                  targetAxis: 'LEFT_AXIS',
                  color: COLORS.teal,
                },
              ],
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: diagramSheetId, rowIndex: 3, columnIndex: 7 },
              widthPixels: 560,
              heightPixels: 310,
            },
          },
        },
      },
    },
    {
      addChart: {
        chart: {
          spec: {
            title: 'Komposisi Manpower Shift Aktif',
            pieChart: {
              legendPosition: 'RIGHT_LEGEND',
              pieHole: 0.45,
              domain: {
                sourceRange: {
                  sources: [
                    {
                      sheetId: diagramSheetId,
                      startRowIndex: mpTableHeaderRow,
                      endRowIndex: mpTableDataEndRow,
                      startColumnIndex: 0,
                      endColumnIndex: 1,
                    },
                  ],
                },
              },
              series: {
                sourceRange: {
                  sources: [
                    {
                      sheetId: diagramSheetId,
                      startRowIndex: mpTableHeaderRow,
                      endRowIndex: mpTableDataEndRow,
                      startColumnIndex: 1,
                      endColumnIndex: 2,
                    },
                  ],
                },
              },
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: diagramSheetId, rowIndex: 19, columnIndex: 7 },
              widthPixels: 560,
              heightPixels: 270,
            },
          },
        },
      },
    }
  );

  await executeBatchUpdate(meta.spreadsheetId, styleRequests, token);

  return {
    spreadsheetId: meta.spreadsheetId,
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`,
    spreadsheetTitle: meta.properties?.title || MASTER_SHEET_TITLE,
    syncedAt,
    action,
  };
}
