import { SAFETY_7_ORDER } from '../../constants/safety51Presets';
import type {
  LegalTrainingPreset,
  SafetyArea7Preset,
  TrackAAggregationSummary,
  TrackBAggregationSummary,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function rowsToBomCsv(rows: Array<Array<string | number>>): string {
  const body = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  return `\uFEFF${body}`;
}

export function buildTrackACsv(params: {
  summary: TrackAAggregationSummary;
  presets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
  includeRealNames: boolean;
}): string {
  const activePresets = params.presets.filter((p) => p.enabled);
  const header: string[] = [
    params.includeRealNames ? '성명' : '교직원 익명ID',
    '익명ID',
    ...activePresets.map((p) => `${p.shortName}(분/기준${p.requiredMinutes}분)`),
    '완료영역수',
    '전체영역수',
    '달성률(%)',
    '상태',
  ];

  const dataRows = params.summary.rows.map((row) => {
    const exportName = params.staffMap.getExportName(row.staffAnonId, params.includeRealNames);
    return [
      exportName,
      row.staffAnonId,
      ...activePresets.map((p) => {
        const prog = row.areaMap[p.code];
        return prog ? prog.completedMinutes : 0;
      }),
      row.completedCount,
      row.totalRequiredAreas,
      row.completionRate,
      row.isFullyCompliant ? '완료' : '미이수',
    ];
  });

  return rowsToBomCsv([header, ...dataRows]);
}

export function buildTrackBCsv(params: {
  summary: TrackBAggregationSummary;
  presets: SafetyArea7Preset[];
}): string {
  const presetMap = new Map(params.presets.map((p) => [p.code, p]));
  const header = [
    '학급',
    ...SAFETY_7_ORDER.map((code) => {
      const p = presetMap.get(code)!;
      return `${p.name}(기준${p.requiredHours}차시)`;
    }),
    '총이수차시',
    '부족차시합계',
    '미달영역',
    '판정',
  ];

  const dataRows = params.summary.rows.map((row) => [
    row.classId,
    ...SAFETY_7_ORDER.map((code) => row.areas[code].completedHours),
    row.totalCompletedHours,
    row.totalDeficitHours,
    row.deficitAreaCodes.map((c) => `${row.areas[c].shortName}(-${row.areas[c].deficitHours})`).join('; ') || '-',
    row.isCompliant ? '충족' : '미달',
  ]);

  return rowsToBomCsv([header, ...dataRows]);
}

export function downloadCsvText(csvContent: string, fileName: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
