import * as XLSX from 'xlsx';
import {
  matchSafetyAreaFromHeader,
  SAFETY_7_ORDER,
} from '../../constants/safety51Presets';
import type {
  AcademicPeriodConfig,
  ClassSafetyInput,
  LegalTrainingPreset,
  SafetyArea7Code,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  TrackAAggregationSummary,
  TrackBAggregationSummary,
  TrackBVerificationResult,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';

export interface StaffRosterExcelResult {
  linesText: string;
  rowCount: number;
  sheetName: string;
}

export interface ClassSafetyExcelResult {
  classes: ClassSafetyInput[];
  warnings: string[];
  sheetName: string;
  detectedAreaColumns: Partial<Record<SafetyArea7Code, string>>;
}

function toUint8Array(input: ArrayBuffer | Uint8Array): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/**
 * 워크시트의 병합 셀(!merges)을 전개하여 2차원 문자열 매트릭스로 반환합니다.
 */
function sheetToExpandedMatrix(sheet: XLSX.WorkSheet): string[][] {
  const ref = sheet['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const rows: string[][] = [];

  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      const val = cell ? String(cell.w ?? cell.v ?? '').trim() : '';
      row.push(val);
    }
    rows.push(row);
  }

  // 병합 영역 값 전파 (2단 헤더 등 열 밀림 방지)
  const merges = sheet['!merges'] ?? [];
  for (const m of merges) {
    const startR = m.s.r - range.s.r;
    const startC = m.s.c - range.s.c;
    const originVal = rows[startR]?.[startC] ?? '';
    if (!originVal) continue;
    for (let r = m.s.r; r <= m.e.r; r++) {
      for (let c = m.s.c; c <= m.e.c; c++) {
        const rr = r - range.s.r;
        const cc = c - range.s.c;
        if (rows[rr] && !rows[rr][cc]) {
          rows[rr][cc] = originVal;
        }
      }
    }
  }

  return rows;
}

function parseNumericHours(raw: string): number {
  const cleaned = raw.replace(/\(.*?\)/g, '').replace(/(차시|시간|h|hr)/gi, '').trim();
  const m = cleaned.match(/\d+(?:\.\d+)?/);
  return m ? Math.max(0, Number.parseFloat(m[0])) : 0;
}

function parseGradeAndClass(
  classLabel: string,
  fallbackGrade?: string,
  fallbackClass?: string
): { classId: string; grade: number; classNo: number } {
  const trimmed = classLabel.trim();
  const dashMatch = trimmed.match(/(\d+)\s*[-학년.\s]+\s*(\d+)/);
  if (dashMatch) {
    const g = Number(dashMatch[1]);
    const c = Number(dashMatch[2]);
    return { classId: `${g}학년 ${c}반`, grade: g, classNo: c };
  }

  const gNum = Number.parseInt((fallbackGrade ?? '').replace(/\D/g, ''), 10);
  const cNum = Number.parseInt((fallbackClass ?? '').replace(/\D/g, ''), 10);
  if (Number.isFinite(gNum) && Number.isFinite(cNum)) {
    return { classId: `${gNum}학년 ${cNum}반`, grade: gNum, classNo: cNum };
  }

  return {
    classId: trimmed || '미분류 학급',
    grade: Number.isFinite(gNum) ? gNum : 1,
    classNo: Number.isFinite(cNum) ? cNum : 1,
  };
}

/**
 * Track A: 교직원 명부 Excel(.xlsx/.xls) 파서
 */
export async function parseStaffRosterExcel(
  input: ArrayBuffer | Uint8Array | File
): Promise<StaffRosterExcelResult> {
  const buf = input instanceof File ? await input.arrayBuffer() : input;
  const wb = XLSX.read(toUint8Array(buf), { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('엑셀 파일에서 워크시트를 찾을 수 없습니다.');
  }

  const matrix = sheetToExpandedMatrix(wb.Sheets[sheetName]).filter((row) =>
    row.some((c) => c.length > 0)
  );
  if (matrix.length === 0) {
    return { linesText: '', rowCount: 0, sheetName };
  }

  // 헤더 행 탐지
  let headerRowIdx = -1;
  let nameCol = 0;
  let deptCol = 1;
  let noteCol = 2;

  for (let r = 0; r < Math.min(4, matrix.length); r++) {
    const row = matrix[r];
    const foundName = row.findIndex((c) => /^(성명|이름|교직원명|교직원|name)$/i.test(c.replace(/\s+/g, '')));
    if (foundName !== -1) {
      headerRowIdx = r;
      nameCol = foundName;
      const foundDept = row.findIndex((c) => /부서|직종|소속|담당|직위/.test(c));
      const foundNote = row.findIndex((c) => /비고|사유|면제|메모/.test(c));
      deptCol = foundDept !== -1 ? foundDept : foundName + 1;
      noteCol = foundNote !== -1 ? foundNote : deptCol + 1;
      break;
    }
  }

  const startRow = headerRowIdx === -1 ? 0 : headerRowIdx + 1;
  const lines: string[] = [];

  for (let r = startRow; r < matrix.length; r++) {
    const row = matrix[r];
    const name = (row[nameCol] ?? '').trim();
    if (!name || /^(성명|이름|합계|총계|계)$/i.test(name)) continue;
    const dept = (row[deptCol] ?? '').trim();
    const note = (row[noteCol] ?? '').trim();
    lines.push([name, dept, note].filter((v, idx) => idx === 0 || Boolean(v)).join(', '));
  }

  return { linesText: lines.join('\n'), rowCount: lines.length, sheetName };
}

/**
 * Track B: 학급별 학생 안전교육 7대 표준안(51차시) Excel(.xlsx/.xls) 파서
 * - 여러 시트 중 7대 안전영역 헤더가 포함된 시트를 자동 탐지합니다.
 * - 병합 셀 및 2단 헤더를 자동으로 전개합니다.
 */
export async function parseClassSafetyExcel(
  input: ArrayBuffer | Uint8Array | File
): Promise<ClassSafetyExcelResult> {
  const buf = input instanceof File ? await input.arrayBuffer() : input;
  const wb = XLSX.read(toUint8Array(buf), { type: 'array' });
  const warnings: string[] = [];

  for (const sheetName of wb.SheetNames) {
    const matrix = sheetToExpandedMatrix(wb.Sheets[sheetName]);
    if (matrix.length < 2) continue;

    let headerEndRow = -1;
    let areaColMap: Partial<Record<SafetyArea7Code, number>> = {};
    let detectedAreaColumns: Partial<Record<SafetyArea7Code, string>> = {};

    for (let r = 0; r < Math.min(6, matrix.length); r++) {
      const candidate: Partial<Record<SafetyArea7Code, number>> = {};
      const names: Partial<Record<SafetyArea7Code, string>> = {};
      matrix[r].forEach((cell, idx) => {
        const code = matchSafetyAreaFromHeader(cell);
        if (code && candidate[code] === undefined) {
          candidate[code] = idx;
          names[code] = cell;
        }
      });
      if (Object.keys(candidate).length >= 3) {
        headerEndRow = r;
        areaColMap = candidate;
        detectedAreaColumns = names;
        break;
      }

      if (r + 1 < matrix.length) {
        const combined: Partial<Record<SafetyArea7Code, number>> = {};
        const combinedNames: Partial<Record<SafetyArea7Code, string>> = {};
        const maxLen = Math.max(matrix[r].length, matrix[r + 1].length);
        for (let c = 0; c < maxLen; c++) {
          const txt = `${matrix[r][c] ?? ''} ${matrix[r + 1][c] ?? ''}`.trim();
          const code = matchSafetyAreaFromHeader(txt);
          if (code && combined[code] === undefined) {
            combined[code] = c;
            combinedNames[code] = txt;
          }
        }
        if (Object.keys(combined).length >= 3) {
          headerEndRow = r + 1;
          areaColMap = combined;
          detectedAreaColumns = combinedNames;
          break;
        }
      }
    }

    if (headerEndRow === -1) continue;

    // 학급/학년/반 열 탐지
    let classCol = -1;
    let gradeCol = -1;
    let classNoCol = -1;
    for (let r = 0; r <= headerEndRow; r++) {
      matrix[r].forEach((cell, idx) => {
        const norm = cell.replace(/\s+/g, '').toLowerCase();
        if (classCol === -1 && (norm.includes('학급') || norm === '학년반' || norm === 'class')) {
          classCol = idx;
        } else if (gradeCol === -1 && (norm === '학년' || norm === 'grade')) {
          gradeCol = idx;
        } else if (classNoCol === -1 && (norm === '반' || norm === '반번호')) {
          classNoCol = idx;
        }
      });
    }
    if (classCol === -1 && gradeCol === -1) classCol = 0;

    const missing = SAFETY_7_ORDER.filter((c) => areaColMap[c] === undefined);
    if (missing.length > 0) {
      warnings.push(
        `'${sheetName}' 시트에서 일부 7대 안전영역 열을 찾지 못해 0차시로 처리했습니다: ${missing.join(', ')}`
      );
    }

    const classes: ClassSafetyInput[] = [];
    for (let r = headerEndRow + 1; r < matrix.length; r++) {
      const row = matrix[r];
      const rawLabel =
        (classCol !== -1 ? row[classCol] : '') ||
        (gradeCol !== -1 && classNoCol !== -1 ? `${row[gradeCol]}-${row[classNoCol]}` : '') ||
        '';
      const cleanLabel = rawLabel.trim();
      if (!cleanLabel || /^(합계|평균|총계|계|소계|기준|표준)$/i.test(cleanLabel)) continue;

      const { classId, grade, classNo } = parseGradeAndClass(
        cleanLabel,
        gradeCol !== -1 ? row[gradeCol] : undefined,
        classNoCol !== -1 ? row[classNoCol] : undefined
      );

      const hoursByArea = {} as Record<SafetyArea7Code, number>;
      for (const code of SAFETY_7_ORDER) {
        const colIdx = areaColMap[code];
        hoursByArea[code] = colIdx !== undefined ? parseNumericHours(row[colIdx] ?? '') : 0;
      }

      classes.push({ classId, grade, classNo, hoursByArea });
    }

    classes.sort(
      (a, b) => a.grade - b.grade || a.classNo - b.classNo || a.classId.localeCompare(b.classId, 'ko')
    );

    return { classes, warnings, sheetName, detectedAreaColumns };
  }

  return {
    classes: [],
    warnings: [
      '엑셀 시트에서 7대 안전교육 영역(생활·교통·폭력·약물·재난·직업·응급처치) 열이 포함된 표를 찾지 못했습니다.',
    ],
    sheetName: wb.SheetNames[0] ?? '',
    detectedAreaColumns: {},
  };
}

/**
 * Track A: 교육청 보고용 Excel(.xlsx) 워크북 생성 (총괄요약 + 교직원 매트릭스 + 라이브 수식)
 */
export function buildTrackAExcelWorkbook(params: {
  summary: TrackAAggregationSummary;
  presets: LegalTrainingPreset[];
  config: AcademicPeriodConfig;
  staffMap: LocalStaffMap;
  includeRealNames: boolean;
}): Uint8Array {
  const { summary, presets, config, staffMap, includeRealNames } = params;
  const activePresets = presets.filter((p) => p.enabled);
  const wb = XLSX.utils.book_new();

  // Sheet 1: 총괄 요약
  const overviewRows: Array<Array<string | number>> = [
    [`${config.schoolName} ${config.year}학년도 교직원 법정의무교육 이수 총괄`],
    ['구분', '인원 / 비율', '비고'],
    ['대상 교직원 수', summary.totalStaffCount, `명 (전체 면제 ${summary.exemptAllStaffCount ?? 0}명 제외)`],
    ['전 영역 이수 완료', summary.fullyCompliantStaffCount, '명'],
    ['미이수·진행중 인원', summary.totalStaffCount - summary.fullyCompliantStaffCount, '명'],
    ['전체 항목 달성률(%)', summary.overallCompletionRate, '%'],
    [],
    ['법정의무교육 영역', '필수 시간(h)', '대상(명)', '이수 완료(명)', '진행 중(명)', '미이수(명)', '면제(명)', '달성률(%)'],
    ...activePresets.map((p) => {
      const st = summary.areaStats[p.code];
      return [
        p.name,
        p.requiredHours,
        st?.targetStaff ?? summary.totalStaffCount,
        st?.completedStaff ?? 0,
        st?.inProgressStaff ?? 0,
        st?.missingStaff ?? 0,
        st?.exemptStaff ?? 0,
        st?.completionRate ?? 0,
      ];
    }),
  ];
  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  wsOverview['!cols'] = [
    { wch: 36 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsOverview, '총괄요약');

  // Sheet 2: 교직원별 이수 매트릭스 (수식 포함)
  const header = [
    includeRealNames ? '성명' : '교직원 익명ID',
    '부서/직종',
    ...activePresets.map((p) => `${p.shortName}(분/기준${p.requiredMinutes})`),
    '완료영역수',
    '전체영역수',
    '달성률(%)',
    '상태',
    '비고',
  ];

  const matrixAoa: Array<Array<string | number>> = [header];
  summary.rows.forEach((row) => {
    const entry = staffMap.getEntry(row.staffAnonId);
    matrixAoa.push([
      staffMap.getExportName(row.staffAnonId, includeRealNames),
      entry?.department ?? '',
      ...activePresets.map((p) =>
        row.areaMap[p.code]?.status === 'EXEMPT' ? '면제' : row.areaMap[p.code]?.completedMinutes ?? 0
      ),
      row.completedCount,
      row.totalRequiredAreas,
      row.isExemptAll ? '면제' : row.completionRate,
      row.isExemptAll ? '전체면제' : row.isFullyCompliant ? '완료' : '미이수',
      entry?.exemptNote ?? '',
    ]);
  });

  const wsMatrix = XLSX.utils.aoa_to_sheet(matrixAoa);
  // 각 행의 달성률 셀에 라이브 Excel 수식(=ROUND(완료/전체*100,0)) 주입
  const completedColIdx = 2 + activePresets.length;
  const totalColIdx = completedColIdx + 1;
  const rateColIdx = completedColIdx + 2;
  summary.rows.forEach((row, idx) => {
    if (row.isExemptAll) return;
    const excelRow = idx + 2;
    const compRef = XLSX.utils.encode_cell({ r: excelRow - 1, c: completedColIdx });
    const totRef = XLSX.utils.encode_cell({ r: excelRow - 1, c: totalColIdx });
    const rateAddr = XLSX.utils.encode_cell({ r: excelRow - 1, c: rateColIdx });
    wsMatrix[rateAddr] = {
      t: 'n',
      v: row.completionRate,
      f: `IF(${totRef}=0,100,ROUND(${compRef}/${totRef}*100,0))`,
    };
  });

  wsMatrix['!cols'] = [
    { wch: 16 },
    { wch: 14 },
    ...activePresets.map(() => ({ wch: 15 })),
    { wch: 11 },
    { wch: 11 },
    { wch: 11 },
    { wch: 10 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMatrix, '교직원별_이수현황');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

/**
 * Track B: 학생 안전교육 7대 표준안(51차시) Excel(.xlsx) 워크북 생성 (라이브 SUM/AVERAGE 수식 포함)
 */
export function buildTrackBExcelWorkbook(params: {
  summary: TrackBAggregationSummary;
  presets: SafetyArea7Preset[];
  config: AcademicPeriodConfig;
  verification: TrackBVerificationResult | null;
  events?: SafetyTrainingEvent[];
}): Uint8Array {
  const { summary, presets, config, verification, events } = params;
  const presetMap = new Map(presets.map((p) => [p.code, p]));
  const wb = XLSX.utils.book_new();

  // Sheet 1: 학급별 51차시 실적표
  const header = [
    '학급',
    ...SAFETY_7_ORDER.map((code) => {
      const p = presetMap.get(code)!;
      const req = summary.areaDeficitSummary[code]?.requiredHours ?? p.requiredHours;
      return `${p.name}(기준${req})`;
    }),
    '총이수차시',
    '부족차시합계',
    '미달영역',
    '판정',
  ];

  const rowsAoa: Array<Array<string | number>> = [header];
  summary.rows.forEach((row) => {
    rowsAoa.push([
      row.classId,
      ...SAFETY_7_ORDER.map((code) => row.areas[code].completedHours),
      row.totalCompletedHours,
      row.totalDeficitHours,
      row.deficitAreaCodes
        .map((c) => `${row.areas[c].shortName}(-${row.areas[c].deficitHours})`)
        .join(', ') || '-',
      row.isCompliant ? '충족' : '미달',
    ]);
  });

  // 평균 요약 행 추가
  const avgRowIdx = rowsAoa.length;
  rowsAoa.push([
    '평균',
    ...SAFETY_7_ORDER.map((code) => summary.areaDeficitSummary[code]?.averageCompletedHours ?? 0),
    summary.rows.length > 0
      ? Number(
          (
            summary.rows.reduce((acc, r) => acc + r.totalCompletedHours, 0) / summary.rows.length
          ).toFixed(1)
        )
      : 0,
    summary.rows.length > 0
      ? Number(
          (
            summary.rows.reduce((acc, r) => acc + r.totalDeficitHours, 0) / summary.rows.length
          ).toFixed(1)
        )
      : 0,
    `${config.schoolName} (${summary.compliantClassCount}/${summary.totalClassCount} 충족)`,
    `${summary.overallComplianceRate}%`,
  ]);

  const wsMain = XLSX.utils.aoa_to_sheet(rowsAoa);

  // 각 학급 행에 총이수차시 =SUM(B{r}:H{r}) 수식 주입
  summary.rows.forEach((row, idx) => {
    const r = idx + 1; // 0-based (header is 0)
    const sumAddr = XLSX.utils.encode_cell({ r, c: 8 });
    wsMain[sumAddr] = {
      t: 'n',
      v: row.totalCompletedHours,
      f: `SUM(B${r + 1}:H${r + 1})`,
    };
  });

  // 평균 행에 =ROUND(AVERAGE(...),1) 수식 주입
  if (summary.rows.length > 0) {
    const lastDataExcelRow = summary.rows.length + 1;
    for (let c = 1; c <= 9; c++) {
      const colLetter = XLSX.utils.encode_col(c);
      const addr = XLSX.utils.encode_cell({ r: avgRowIdx, c });
      const prevVal = wsMain[addr]?.v ?? 0;
      wsMain[addr] = {
        t: 'n',
        v: prevVal,
        f: `ROUND(AVERAGE(${colLetter}2:${colLetter}${lastDataExcelRow}),1)`,
      };
    }
  }

  wsMain['!cols'] = [
    { wch: 15 },
    ...SAFETY_7_ORDER.map(() => ({ wch: 16 })),
    { wch: 12 },
    { wch: 13 },
    { wch: 24 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMain, '학급별_51차시실적');

  // Sheet 2: 미달 학급 보충 계획
  const planRows: Array<Array<string | number>> = [
    ['부족 안전영역', '대상 학급', '필요 보충(차시)', '추천 보충 수업안', '준비물/참고자료'],
  ];
  if (verification && verification.recommendations.length > 0) {
    for (const rec of verification.recommendations) {
      planRows.push([
        rec.areaName,
        rec.targetClasses.join(', '),
        rec.neededHours,
        rec.lessons.map((l) => `[${l.sessionNo}차시] ${l.title}`).join(' / '),
        rec.lessons.map((l) => l.materials).join(', '),
      ]);
    }
  } else {
    for (const code of SAFETY_7_ORDER) {
      const st = summary.areaDeficitSummary[code];
      if (!st || st.deficitClassCount === 0) continue;
      const targets = summary.rows
        .filter((r) => r.deficitAreaCodes.includes(code))
        .map((r) => r.classId);
      planRows.push([
        st.name,
        targets.join(', '),
        st.maxDeficitHours,
        `${st.name} 학교안전정보센터 표준 보충안 지도 예정`,
        '학교안전정보센터(schoolsafe.kr)',
      ]);
    }
  }
  const wsPlan = XLSX.utils.aoa_to_sheet(planRows);
  wsPlan['!cols'] = [{ wch: 20 }, { wch: 24 }, { wch: 14 }, { wch: 46 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, wsPlan, '미달학급_보충계획');

  // Sheet 3: 학교 공동 안전교육 실시 내역 (이력 대장)
  if (events && events.length > 0) {
    const eventRows: Array<Array<string | number>> = [
      ['실시 일자', '활동명', '대상 학년', '안전 영역', '반영 차시', '반영 학급 수', '비고'],
      ...events.map((ev) => [
        ev.date,
        ev.title,
        ev.targetGrade === 'ALL' ? '전 학년' : `${ev.targetGrade}학년`,
        presetMap.get(ev.areaCode)?.name ?? ev.areaCode,
        ev.hours,
        ev.targetClassIds.length,
        ev.memo ?? '',
      ]),
    ];
    const wsEvents = XLSX.utils.aoa_to_sheet(eventRows);
    wsEvents['!cols'] = [
      { wch: 13 },
      { wch: 30 },
      { wch: 12 },
      { wch: 20 },
      { wch: 11 },
      { wch: 13 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsEvents, '공동안전교육_실시내역');
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

/**
 * 표준 입력 양식 Excel(.xlsx) 템플릿 생성
 */
export function buildStaffRosterExcelTemplate(): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['성명', '부서/직종', '비고'],
    ['시연가', '교원(1학년)', ''],
    ['시연가', '행정실', '동명이인 구분 예시'],
    ['시연나', '교원(3학년)', ''],
    ['시연다', '교육공무직', '하반기 복직'],
  ]);
  ws['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws, '교직원명부');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}

export function buildTrackBExcelTemplate(presets: SafetyArea7Preset[]): Uint8Array {
  const presetMap = new Map(presets.map((p) => [p.code, p]));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['학급', ...SAFETY_7_ORDER.map((c) => presetMap.get(c)!.name)],
    ['1학년 1반', ...SAFETY_7_ORDER.map((c) => presetMap.get(c)!.requiredHours)],
    ['1학년 2반', ...SAFETY_7_ORDER.map((c) => Math.max(0, presetMap.get(c)!.requiredHours - 1))],
    ['2학년 1반', ...SAFETY_7_ORDER.map((c) => presetMap.get(c)!.requiredHours)],
  ]);
  ws['!cols'] = [{ wch: 14 }, ...SAFETY_7_ORDER.map(() => ({ wch: 18 }))];
  XLSX.utils.book_append_sheet(wb, ws, '학생안전교육_51차시');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}
