import ExcelJS from 'exceljs';
import { formatIndonesianDate, MachinePart, rule } from '../engine/brain';
import { ActivePlanning, MachineNode } from '../types/planning';

const ARGB = {
  navy: 'FF1E3A5F',
  cobalt: 'FF2563EB',
  teal: 'FF0F766E',
  tealSoft: 'FFCCFBF1',
  tealLight: 'FFF0FDFA',
  slateIce: 'FFE2E8F0',
  slateSoft: 'FFF8FAFC',
  slateMuted: 'FF475569',
  slateDark: 'FF0F172A',
  borderSoft: 'FFCBD5E1',
  white: 'FFFFFFFF',
  indigoSoft: 'FFEEF2FF',
  indigoText: 'FF312E81',
  blueSoft: 'FFEFF6FF',
  blueText: 'FF1D4ED8',
  mintSoft: 'FFECFDF5',
  mintText: 'FF065F46',
  amberSoft: 'FFFEF3C7',
  amberText: 'FF92400E',
  redSolid: 'FFDC2626',
  redSoft: 'FFFEE2E2',
  redText: 'FF991B1B',
};

export interface ExportPlanningExcelOptions {
  existingFile?: File | null;
}

export interface ExportPlanningExcelResult {
  fileName: string;
  sheetName: string;
  totalSheets: number;
  appendedToExisting: boolean;
}

export function formatPlanSheetName(planDateStr?: string): string {
  const raw = (planDateStr || '').trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `PLAN ${dd}${mm}${yyyy.slice(-2)}`;
  }

  const parsed = raw ? new Date(raw) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `PLAN ${dd}${mm}${yy}`;
}

function resolveUniqueSheetName(wb: ExcelJS.Workbook, baseName: string): string {
  const sanitized = baseName.replace(/[\\/*?:[\]]/g, '').trim().slice(0, 31) || 'PLAN';
  if (!wb.getWorksheet(sanitized)) return sanitized;

  let suffixIdx = 2;
  while (suffixIdx < 100) {
    const suffix = ` (${suffixIdx})`;
    const candidate = `${sanitized.slice(0, 31 - suffix.length)}${suffix}`;
    if (!wb.getWorksheet(candidate)) return candidate;
    suffixIdx++;
  }
  return `${sanitized.slice(0, 26)}_${Date.now().toString().slice(-4)}`;
}

function boxBorder(argb = ARGB.borderSoft): Partial<ExcelJS.Borders> {
  return {
    top: { style: 'thin', color: { argb } },
    left: { style: 'thin', color: { argb } },
    bottom: { style: 'thin', color: { argb } },
    right: { style: 'thin', color: { argb } },
  };
}

function applyRangeStyle(
  ws: ExcelJS.Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  styleObj: Partial<ExcelJS.Style>
) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      if (styleObj.font) cell.font = { ...styleObj.font };
      if (styleObj.fill) cell.fill = { ...styleObj.fill } as ExcelJS.Fill;
      if (styleObj.alignment) cell.alignment = { ...styleObj.alignment };
      if (styleObj.border) cell.border = { ...styleObj.border };
      if (styleObj.numFmt) cell.numFmt = styleObj.numFmt;
    }
  }
}

function appendPlanningSheetToWorkbook(
  wb: ExcelJS.Workbook,
  plan: ActivePlanning,
  runningMachines: MachineNode[]
): string {
  const planDateStr = plan.date || new Date().toISOString().slice(0, 10);
  const currentShiftVal = plan.shift || 1;
  const formattedDate = formatIndonesianDate(planDateStr);
  const allRunning =
    runningMachines.length > 0 ? runningMachines : plan.slots.flatMap((s) => s.machines || []);

  const sheetName = resolveUniqueSheetName(wb, formatPlanSheetName(planDateStr));
  const ws = wb.addWorksheet(sheetName, {
    properties: { tabColor: { argb: ARGB.navy } },
    views: [{ showGridLines: true, state: 'frozen', ySplit: 7 }],
  });

  const sortedSlots = [...plan.slots].sort((a, b) => rule.getCqiNumber(a) - rule.getCqiNumber(b));
  const joinMachineParts = (parts: MachinePart[]) =>
    (parts || []).map((p) => p.text).join(', ') || '-';

  const totalMachines = sortedSlots.reduce((acc, s) => acc + (s.machines || []).length, 0);
  const unassignedCount = (plan.unassignedMachines || []).length;
  const totalCore = sortedSlots.reduce((acc, s) => acc + (s.coreNames || []).length, 0);
  const totalNonCore = sortedSlots.reduce((acc, s) => acc + (s.nonCore || []).length, 0);
  const totalLongshift = sortedSlots.reduce((acc, s) => acc + (s.longshift || []).length, 0);

  let maxMesinLen = 34;
  const plannedRows = sortedSlots.map((s, idx) => {
    const cqiNum = rule.getCqiNumber(s);
    const coreStr = (s.coreNames || []).join(', ') || '-';
    const lineLabel = s.line || rule.getCqiPrimaryLine(s.cqi) || '-';
    const ncArr = rule.getSlotSupportPersonnel(s);
    const subRows: Array<{
      person: string;
      supType: 'nc' | 'ls' | 'none';
      mesin: string;
    }> = [];

    if (ncArr.length === 0) {
      const parts = rule.getSlotMachineParts(s.machines || [], allRunning);
      const mesinText = joinMachineParts(parts);
      if (mesinText.length > maxMesinLen) maxMesinLen = mesinText.length;
      subRows.push({
        person: '-',
        supType: 'none',
        mesin: mesinText,
      });
    } else if (ncArr.length === 1) {
      const isLs = rule.isLongshiftToken(ncArr[0]);
      const label = isLs ? '(LS)' : ncArr[0];
      const parts = rule.getSlotMachineParts(s.machines || [], allRunning);
      const mesinText = joinMachineParts(parts);
      if (mesinText.length > maxMesinLen) maxMesinLen = mesinText.length;
      subRows.push({
        person: label,
        supType: isLs ? 'ls' : 'nc',
        mesin: mesinText,
      });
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
        const pParts = rule.getSlotMachineParts(pMacs, allRunning);
        const mesinText = joinMachineParts(pParts);
        if (mesinText.length > maxMesinLen) maxMesinLen = mesinText.length;
        subRows.push({
          person: label,
          supType: isLs ? 'ls' : 'nc',
          mesin: mesinText,
        });
      });
    }

    return {
      index: idx + 1,
      cqiName: `CQI ${cqiNum}`,
      lineLabel,
      coreStr,
      subRows,
    };
  });

  if (unassignedCount > 0) {
    const uSummary = joinMachineParts(rule.getSlotMachineParts(plan.unassignedMachines, allRunning));
    if (uSummary.length > maxMesinLen) maxMesinLen = uSummary.length;
  }

  ws.columns = [
    { key: 'no', width: 7 },
    { key: 'cqi', width: 12 },
    { key: 'line', width: 14 },
    { key: 'core', width: 18 },
    { key: 'nc', width: 20 },
    { key: 'mesin', width: Math.min(72, Math.max(40, Math.ceil(maxMesinLen * 0.95) + 4)) },
  ];

  const lastCol = 6;

  // Row 1: Title Banner
  const r1 = ws.addRow(['PLANNING LIQUID 3 — JADWAL AKTIF QUALITY', '', '', '', '', '']);
  ws.mergeCells(r1.number, 1, r1.number, lastCol);
  r1.height = 28;
  applyRangeStyle(ws, r1.number, 1, r1.number, lastCol, {
    font: { name: 'Calibri', size: 13, bold: true, color: { argb: ARGB.white } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.navy } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.navy),
  });

  // Row 2: Subtitle Banner
  const r2 = ws.addRow([
    `Hari/Tanggal : ${formattedDate}   |   Shift : ${currentShiftVal}`,
    '',
    '',
    '',
    '',
    '',
  ]);
  ws.mergeCells(r2.number, 1, r2.number, lastCol);
  r2.height = 22;
  applyRangeStyle(ws, r2.number, 1, r2.number, lastCol, {
    font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.slateDark } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.slateIce } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.borderSoft),
  });

  // Row 3: Spacer
  const r3 = ws.addRow(['']);
  r3.height = 8;

  // Row 4 & 5: KPI Strip (tanpa kolom STATUS / PERLU PERHATIAN)
  const rKpiLabel = ws.addRow([
    'TOTAL CQI AKTIF',
    '',
    'MESIN RUNNING',
    'CORE',
    'NON-CORE / (LS)',
    'UNASSIGNED',
  ]);
  ws.mergeCells(rKpiLabel.number, 1, rKpiLabel.number, 2);
  rKpiLabel.height = 20;
  applyRangeStyle(ws, rKpiLabel.number, 1, rKpiLabel.number, lastCol, {
    font: { name: 'Calibri', size: 9, bold: true, color: { argb: ARGB.indigoText } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.indigoSoft } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.borderSoft),
  });

  const rKpiVal = ws.addRow([
    `${sortedSlots.length} CQI`,
    '',
    `${totalMachines} Mesin`,
    `${totalCore} Orang`,
    `${totalNonCore} NC + ${totalLongshift} LS`,
    `${unassignedCount} Mesin`,
  ]);
  ws.mergeCells(rKpiVal.number, 1, rKpiVal.number, 2);
  rKpiVal.height = 24;
  applyRangeStyle(ws, rKpiVal.number, 1, rKpiVal.number, lastCol, {
    font: { name: 'Calibri', size: 11, bold: true, color: { argb: ARGB.slateDark } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.white } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.borderSoft),
  });

  // Row 6: Spacer
  const r6 = ws.addRow(['']);
  r6.height = 8;

  // Row 7: Table Header (tanpa kolom JML)
  const rHead = ws.addRow(['NO', 'CQI', 'LINE', 'CORE', 'NON-CORE / (LS)', 'MESIN TERALOKASI']);
  rHead.height = 26;
  applyRangeStyle(ws, rHead.number, 1, rHead.number, lastCol, {
    font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.white } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.cobalt } },
    alignment: { vertical: 'middle', horizontal: 'center', wrapText: true },
    border: boxBorder(ARGB.cobalt),
  });

  // Slot Rows
  plannedRows.forEach((item, slotIdx) => {
    const startRow = ws.rowCount + 1;
    const zebraBg = slotIdx % 2 === 0 ? ARGB.white : ARGB.slateSoft;
    item.subRows.forEach((sub, k) => {
      const addedRow = ws.addRow([
        k === 0 ? item.index : '',
        k === 0 ? item.cqiName : '',
        k === 0 ? item.lineLabel : '',
        k === 0 ? item.coreStr : '',
        sub.person,
        sub.mesin,
      ]);
      addedRow.height = 22;

      const supBg =
        sub.supType === 'ls' ? ARGB.amberSoft : sub.supType === 'nc' ? ARGB.mintSoft : zebraBg;
      const supFg =
        sub.supType === 'ls' ? ARGB.amberText : sub.supType === 'nc' ? ARGB.mintText : ARGB.slateMuted;

      applyRangeStyle(ws, addedRow.number, 1, addedRow.number, 1, {
        font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.slateMuted } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } },
        alignment: { vertical: 'middle', horizontal: 'center' },
        border: boxBorder(ARGB.borderSoft),
      });
      applyRangeStyle(ws, addedRow.number, 2, addedRow.number, 2, {
        font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.indigoText } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.indigoSoft } },
        alignment: { vertical: 'middle', horizontal: 'center' },
        border: boxBorder(ARGB.borderSoft),
      });
      applyRangeStyle(ws, addedRow.number, 3, addedRow.number, 3, {
        font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.slateDark } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } },
        alignment: { vertical: 'middle', horizontal: 'center' },
        border: boxBorder(ARGB.borderSoft),
      });
      applyRangeStyle(ws, addedRow.number, 4, addedRow.number, 4, {
        font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.blueText } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.blueSoft } },
        alignment: { vertical: 'middle', horizontal: 'center', wrapText: true },
        border: boxBorder(ARGB.borderSoft),
      });
      applyRangeStyle(ws, addedRow.number, 5, addedRow.number, 5, {
        font: { name: 'Calibri', size: 10, bold: sub.supType !== 'none', color: { argb: supFg } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: supBg } },
        alignment: { vertical: 'middle', horizontal: 'center' },
        border: boxBorder(ARGB.borderSoft),
      });
      applyRangeStyle(ws, addedRow.number, 6, addedRow.number, 6, {
        font: { name: 'Calibri', size: 10, color: { argb: ARGB.slateDark } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } },
        alignment: { vertical: 'middle', horizontal: 'left', wrapText: true },
        border: boxBorder(ARGB.borderSoft),
      });
    });

    const endRow = startRow + item.subRows.length - 1;
    if (item.subRows.length > 1) {
      ws.mergeCells(startRow, 1, endRow, 1);
      ws.mergeCells(startRow, 2, endRow, 2);
      ws.mergeCells(startRow, 3, endRow, 3);
      ws.mergeCells(startRow, 4, endRow, 4);
    }
  });

  if (unassignedCount > 0) {
    ws.addRow([]);
    const unassignedSummary = joinMachineParts(
      rule.getSlotMachineParts(plan.unassignedMachines, allRunning)
    );
    const unHdRow = ws.addRow([
      `${unassignedCount} MESIN BELUM TERALOKASI (UNASSIGNED)`,
      '',
      '',
      '',
      '',
      '',
    ]);
    ws.mergeCells(unHdRow.number, 1, unHdRow.number, lastCol);
    unHdRow.height = 22;
    applyRangeStyle(ws, unHdRow.number, 1, unHdRow.number, lastCol, {
      font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.white } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.redSolid } },
      alignment: { vertical: 'middle', horizontal: 'center' },
      border: boxBorder(ARGB.redSolid),
    });

    const unDataRow = ws.addRow(['-', 'UNASSIGNED', '-', '-', '-', unassignedSummary]);
    unDataRow.height = 22;
    applyRangeStyle(ws, unDataRow.number, 1, unDataRow.number, lastCol, {
      font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.redText } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.redSoft } },
      alignment: { vertical: 'middle', horizontal: 'center', wrapText: true },
      border: boxBorder(ARGB.redSolid),
    });
    ws.getCell(unDataRow.number, 6).alignment = {
      vertical: 'middle',
      horizontal: 'left',
      wrapText: true,
    };
  }

  ws.addRow([]);

  // Bottom Special Tasks Block
  const qcList = (plan.qcPassed || []).map((q) => q.trim()).filter(Boolean);
  if (qcList.length === 0) qcList.push('-');
  const milVal = plan.milStd !== undefined ? plan.milStd.trim() || '-' : 'Yadi';
  const supportVal = plan.supportFg !== undefined ? plan.supportFg.trim() || '-' : 'Priyya';

  const spHeaderRow = ws.addRow([
    'TUGAS KHUSUS QUALITY — QC PASSED',
    '',
    '',
    'MIL-STD',
    '',
    'SUPPORT FG',
  ]);
  spHeaderRow.height = 24;
  ws.mergeCells(spHeaderRow.number, 1, spHeaderRow.number, 3);
  ws.mergeCells(spHeaderRow.number, 4, spHeaderRow.number, 5);
  applyRangeStyle(ws, spHeaderRow.number, 1, spHeaderRow.number, 3, {
    font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.white } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.teal } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.teal),
  });
  applyRangeStyle(ws, spHeaderRow.number, 4, spHeaderRow.number, 6, {
    font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.white } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.navy } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.navy),
  });

  const spStartRow = ws.rowCount + 1;
  qcList.forEach((qcName, idx) => {
    const r = ws.addRow([
      `QC ${idx + 1}`,
      qcName,
      '',
      idx === 0 ? milVal : '',
      '',
      idx === 0 ? supportVal : '',
    ]);
    r.height = 21;
    ws.mergeCells(r.number, 2, r.number, 3);
    applyRangeStyle(ws, r.number, 1, r.number, 1, {
      font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.teal } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.tealSoft } },
      alignment: { vertical: 'middle', horizontal: 'center' },
      border: boxBorder(ARGB.borderSoft),
    });
    applyRangeStyle(ws, r.number, 2, r.number, 3, {
      font: { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.slateDark } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.tealLight } },
      alignment: { vertical: 'middle', horizontal: 'center' },
      border: boxBorder(ARGB.borderSoft),
    });
  });
  const spEndRow = spStartRow + qcList.length - 1;
  ws.mergeCells(spStartRow, 4, spEndRow, 5);
  if (spEndRow > spStartRow) {
    ws.mergeCells(spStartRow, 6, spEndRow, 6);
  }
  applyRangeStyle(ws, spStartRow, 4, spEndRow, 6, {
    font: { name: 'Calibri', size: 11, bold: true, color: { argb: ARGB.indigoText } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.indigoSoft } },
    alignment: { vertical: 'middle', horizontal: 'center' },
    border: boxBorder(ARGB.borderSoft),
  });

  return sheetName;
}

export async function exportPlanningExcel(
  plan: ActivePlanning,
  runningMachines: MachineNode[],
  options?: ExportPlanningExcelOptions
): Promise<ExportPlanningExcelResult> {
  if (!plan || !plan.slots || plan.slots.length === 0) {
    throw new Error('Data planning belum tersedia untuk diekspor.');
  }

  const planDateStr = plan.date || new Date().toISOString().slice(0, 10);
  const currentShiftVal = plan.shift || 1;
  const wb = new ExcelJS.Workbook();
  let appendedToExisting = false;

  if (options?.existingFile) {
    const arrayBuffer = await options.existingFile.arrayBuffer();
    await wb.xlsx.load(arrayBuffer);
    appendedToExisting = true;
  }

  const sheetName = appendPlanningSheetToWorkbook(wb, plan, runningMachines);
  const totalSheets = wb.worksheets.length;

  const baseOriginalName = options?.existingFile?.name?.trim();
  const fileName = baseOriginalName
    ? baseOriginalName.toLowerCase().endsWith('.xlsx')
      ? baseOriginalName
      : `${baseOriginalName}.xlsx`
    : `Planning_Liquid_3_${planDateStr}_Shift${currentShiftVal}.xlsx`;

  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  );
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  return {
    fileName,
    sheetName,
    totalSheets,
    appendedToExisting,
  };
}
