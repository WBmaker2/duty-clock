import * as XLSX from 'xlsx';
import {
  VIOLENCE_4_SUB_CODES,
  VIOLENCE_4_SUB_KEYWORDS,
} from '../../constants/legalTrainingPresets';
import type { LegalTrainingPreset, ParsedCertificate } from '../../types/dutyClock';
import { normalizeDateString, parseDurationToMinutes } from '../aggregator/hoursAggregator';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';

export interface NeisExcelImportResult {
  certificates: ParsedCertificate[];
  matchedRowCount: number;
  skippedNonLegalCount: number;
  skippedInvalidCount: number;
  newStaffCount: number;
  sheetName: string;
  warnings: string[];
}

function toUint8Array(input: ArrayBuffer | Uint8Array): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/**
 * NEIS 엑셀 연수시간/학점 셀을 분 단위 정수로 변환
 * 예: "15시간", "1시간 30분", "60분", "2(30시간)", "1.5"
 */
function parseNeisDurationMinutes(rawHours: string, rawCredits?: string): number {
  const txt = rawHours.trim();
  if (txt) {
    // 괄호 안 시간 표기 우선 (예: "2학점(30시간)")
    const parenHour = txt.match(/\((\s*\d+(?:\.\d+)?\s*(?:시간|분).*?)\)/);
    if (parenHour) {
      const m = parseDurationToMinutes(parenHour[1]);
      if (m > 0) return m;
    }
    if (/(시간|분|차시|h|min)/i.test(txt)) {
      const m = parseDurationToMinutes(txt);
      if (m > 0) return m;
    }
    const pureNum = Number.parseFloat(txt.replace(/,/g, ''));
    if (Number.isFinite(pureNum) && pureNum > 0) {
      // 15 이하의 소수/정수는 시간으로 간주 (예: 1 → 60분, 2.5 → 150분), 30 이상은 분으로 간주
      return pureNum >= 30 && Number.isInteger(pureNum) ? pureNum : Math.round(pureNum * 60);
    }
  }
  if (rawCredits) {
    const cNum = Number.parseFloat(rawCredits.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(cNum) && cNum > 0) {
      // 나이스 표준: 1학점 = 15시간(900분)
      return Math.round(cNum * 15 * 60);
    }
  }
  return 0;
}

/**
 * 연수기간 셀에서 완료일(마지막 YYYY-MM-DD) 추출
 */
function parseNeisCompletionDate(rawDate: string): string | null {
  if (!rawDate) return null;
  const all = [...rawDate.matchAll(/(\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2})/g)];
  if (all.length > 0) {
    return normalizeDateString(all[all.length - 1][1]);
  }
  // Excel 직렬 날짜 숫자 처리
  if (/^\d{5}$/.test(rawDate.trim())) {
    const serial = Number(rawDate.trim());
    const utcDays = Math.floor(serial - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  return normalizeDateString(rawDate);
}

/**
 * 과정명 기반 법정의무교육 카테고리 코드 매칭
 */
export function matchLegalCategoriesFromCourseTitle(
  courseTitle: string,
  presets: LegalTrainingPreset[]
): { codes: string[]; detectedSubAreas?: string[] } {
  const activePresets = presets.filter((p) => p.enabled);
  const titleNorm = courseTitle.replace(/\s+/g, '').toLowerCase();
  const matchedCodes: string[] = [];

  for (const preset of activePresets) {
    const hit = preset.keywords.some((kw) =>
      titleNorm.includes(kw.replace(/\s+/g, '').toLowerCase())
    );
    if (hit) {
      matchedCodes.push(preset.code);
    }
  }

  let detectedSubAreas: string[] | undefined;
  if (matchedCodes.includes('VIOLENCE_4')) {
    const subs: string[] = [];
    if (/4대폭력|사대폭력|폭력예방통합|4대예방/.test(titleNorm)) {
      subs.push(...VIOLENCE_4_SUB_CODES);
    } else {
      for (const subCode of VIOLENCE_4_SUB_CODES) {
        const kws = VIOLENCE_4_SUB_KEYWORDS[subCode] ?? [];
        if (kws.some((kw) => titleNorm.includes(kw))) {
          subs.push(subCode);
        }
      }
    }
    if (subs.length > 0) detectedSubAreas = subs;
  }

  return { codes: matchedCodes, detectedSubAreas };
}

/**
 * 표준 나이스(NEIS) 개인별/교직원별 직무연수 이수현황 엑셀 유연 파서 (API 비용 0원)
 * - 성명, 소속/부서/직위, 연수과정명, 연수기관, 연수기간/이수일자, 이수시간(학점), 이수번호 열을 자동 탐지합니다.
 */
export async function parseNeisTrainingExcel(params: {
  input: ArrayBuffer | Uint8Array | File;
  presets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
  startingSeq: number;
  includeUnmatchedAsOther?: boolean;
}): Promise<NeisExcelImportResult> {
  const { input, presets, staffMap, includeUnmatchedAsOther = false } = params;
  const buf = input instanceof File ? await input.arrayBuffer() : input;
  const wb = XLSX.read(toUint8Array(buf), { type: 'array', raw: false });
  const warnings: string[] = [];
  const staffSizeBefore = staffMap.getAllEntries().length;

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    const ref = sheet['!ref'];
    if (!ref) continue;
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
      raw: false,
    }) as string[][];

    if (matrix.length < 2) continue;

    // 헤더 행 유연 탐지 (상위 10행 이내)
    let headerIdx = -1;
    let colName = -1;
    let colDept = -1;
    let colCourse = -1;
    let colIssuer = -1;
    let colDate = -1;
    let colHours = -1;
    let colCredits = -1;
    let colCertNo = -1;

    for (let r = 0; r < Math.min(10, matrix.length); r++) {
      const row = matrix[r].map((c) => String(c ?? '').replace(/\s+/g, '').toLowerCase());
      const find = (re: RegExp) => row.findIndex((c) => re.test(c));

      const fCourse = find(/(과정명|연수명|교육명|강좌명|연수과정)/);
      const fName = find(/^(성명|이름|교직원명|이수자|수강자|대상자)$|성명|이수자명/);
      const fHours = find(/(이수시간|연수시간|인정시간|교육시간|시간\(분\)|시간)/);

      if (fCourse !== -1 && (fName !== -1 || fHours !== -1)) {
        headerIdx = r;
        colCourse = fCourse;
        colName = fName;
        colDept = find(/(소속|부서|직종|직위|담당)/);
        colIssuer = find(/(연수기관|발급기관|기관명|교육기관|주관)/);
        colDate = find(/(이수일|수료일|연수기간|교육기간|완료일|발급일|종료일|일자)/);
        colHours = fHours;
        colCredits = find(/(학점)/);
        colCertNo = find(/(이수번호|발급번호|수료번호|증서번호|인정번호|등록번호)/);
        break;
      }
    }

    if (headerIdx === -1) continue;

    if (colName === -1) {
      warnings.push(
        `'${sheetName}' 시트에서 성명 열을 찾지 못해 첫 번째 열 또는 미분류 교직원으로 처리했습니다.`
      );
    }

    const certificates: ParsedCertificate[] = [];
    let skippedNonLegalCount = 0;
    let skippedInvalidCount = 0;
    let seq = params.startingSeq;

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      const courseTitle = String(row[colCourse] ?? '').trim();
      if (!courseTitle || /^(합계|총계|소계|평균|과정명)$/i.test(courseTitle)) continue;

      const rawName = colName !== -1 ? String(row[colName] ?? '').trim() : '';
      const rawDept = colDept !== -1 ? String(row[colDept] ?? '').trim() : undefined;
      const rawIssuer = colIssuer !== -1 ? String(row[colIssuer] ?? '').trim() : '';
      const rawDate = colDate !== -1 ? String(row[colDate] ?? '').trim() : '';
      const rawHours = colHours !== -1 ? String(row[colHours] ?? '').trim() : '';
      const rawCredits = colCredits !== -1 ? String(row[colCredits] ?? '').trim() : '';
      const rawCertNo = colCertNo !== -1 ? String(row[colCertNo] ?? '').trim() : '';

      const { codes, detectedSubAreas } = matchLegalCategoriesFromCourseTitle(courseTitle, presets);
      if (codes.length === 0) {
        if (!includeUnmatchedAsOther) {
          skippedNonLegalCount += 1;
          continue;
        }
      }

      const durationMinutes = parseNeisDurationMinutes(rawHours, rawCredits);
      const completionDate = parseNeisCompletionDate(rawDate);

      if (durationMinutes <= 0 || !completionDate) {
        skippedInvalidCount += 1;
        continue;
      }

      const staffAnonId = staffMap.getOrCreateAnonId(rawName || '미분류 교직원', rawDept);
      seq += 1;
      certificates.push({
        certId: `NEIS-${String(seq).padStart(3, '0')}`,
        staffAnonId,
        courseTitle,
        matchedCategoryCodes: codes.length > 0 ? codes : ['OTHER'],
        durationMinutes,
        detectedSubAreas,
        completionDate,
        certificateNo: rawCertNo || null,
        issuer: rawIssuer || '나이스(NEIS) 직무연수',
        ocrConfidence: codes.length > 0 ? 'HIGH' : 'MEDIUM',
        ocrNote: '나이스(NEIS) 연수이수현황 엑셀에서 로컬 즉시 추출됨 (API 비용 0원)',
        recordSource: 'neis_excel',
      });
    }

    const newStaffCount = staffMap.getAllEntries().length - staffSizeBefore;
    return {
      certificates,
      matchedRowCount: certificates.length,
      skippedNonLegalCount,
      skippedInvalidCount,
      newStaffCount,
      sheetName,
      warnings,
    };
  }

  return {
    certificates: [],
    matchedRowCount: 0,
    skippedNonLegalCount: 0,
    skippedInvalidCount: 0,
    newStaffCount: 0,
    sheetName: wb.SheetNames[0] ?? '',
    warnings: [
      '엑셀 시트에서 표준 나이스(NEIS) 연수이수현황 헤더(성명, 연수과정명, 이수시간, 연수기간 등)를 찾지 못했습니다.',
    ],
  };
}

/**
 * 표준 나이스(NEIS) 연수이수현황 테스트/입력용 Excel 양식 생성
 */
export function buildNeisTrainingExcelTemplate(year = 2026): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['소속', '성명', '연수과정명', '연수기관', '연수기간', '이수시간', '이수번호'],
    [
      '교원(1학년)',
      '시연가',
      `${year} 아동학대 및 긴급복지 신고의무자 통합교육`,
      '중앙교육연수원',
      `${year}-04-01 ~ ${year}-04-12`,
      '2시간',
      `NETI-${year}-8101`,
    ],
    [
      '행정실',
      '시연라',
      '공직자 청렴·부패방지 및 이해충돌방지 교육',
      '국민권익위원회 청렴연수원',
      `${year}-05-10 ~ ${year}-05-15`,
      '2시간',
      `ACRC-${year}-9204`,
    ],
  ]);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 38 },
    { wch: 24 },
    { wch: 26 },
    { wch: 12 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, '연수이수현황');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}
