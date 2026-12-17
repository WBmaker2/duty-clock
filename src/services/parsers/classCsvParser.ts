import Papa from 'papaparse';
import { matchSafetyAreaFromHeader, SAFETY_7_ORDER } from '../../constants/safety51Presets';
import type { ClassSafetyInput, SafetyArea7Code, SchoolLevel } from '../../types/dutyClock';

export interface ClassCsvParseResult {
  classes: ClassSafetyInput[];
  warnings: string[];
  detectedAreaColumns: Partial<Record<SafetyArea7Code, string>>;
}

function parseNumericHours(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/(차시|시간|h|hr)/gi, '').trim();
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function parseGradeAndClass(classLabel: string, fallbackGrade?: string, fallbackClass?: string): {
  classId: string;
  grade: number;
  classNo: number;
} {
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
 * 학급별 학생 안전교육 7대 표준안 실적 CSV 텍스트를 파싱합니다.
 */
export function parseClassSafetyCsvText(csvText: string): ClassCsvParseResult {
  const warnings: string[] = [];
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });

  if (parsed.errors.length > 0) {
    warnings.push(...parsed.errors.slice(0, 3).map((e) => `CSV 파싱 경고(${e.row ?? '-'}행): ${e.message}`));
  }

  const fields = parsed.meta.fields ?? [];
  const detectedAreaColumns: Partial<Record<SafetyArea7Code, string>> = {};

  let classCol: string | null = null;
  let gradeCol: string | null = null;
  let classNoCol: string | null = null;

  for (const field of fields) {
    const norm = field.replace(/\s+/g, '').toLowerCase();
    if (!classCol && (norm.includes('학급') || norm === '학년반' || norm === 'class')) {
      classCol = field;
      continue;
    }
    if (!gradeCol && (norm === '학년' || norm === 'grade')) {
      gradeCol = field;
      continue;
    }
    if (!classNoCol && (norm === '반' || norm === '반번호' || norm === 'classno')) {
      classNoCol = field;
      continue;
    }

    const matchedCode = matchSafetyAreaFromHeader(field);
    if (matchedCode && !detectedAreaColumns[matchedCode]) {
      detectedAreaColumns[matchedCode] = field;
    }
  }

  const missingCols = SAFETY_7_ORDER.filter((code) => !detectedAreaColumns[code]);
  if (missingCols.length > 0) {
    warnings.push(
      `일부 7대 안전영역 열을 자동으로 찾지 못해 0차시로 처리했습니다: ${missingCols.join(', ')}`
    );
  }

  const classes: ClassSafetyInput[] = [];
  for (const row of parsed.data) {
    const rawLabel =
      (classCol ? row[classCol] : '') ||
      (gradeCol && classNoCol ? `${row[gradeCol]}-${row[classNoCol]}` : '') ||
      Object.values(row)[0] ||
      '';

    const cleanLabel = String(rawLabel).trim();
    if (!cleanLabel || /^(합계|평균|총계|계)$/i.test(cleanLabel)) continue;

    const { classId, grade, classNo } = parseGradeAndClass(
      cleanLabel,
      gradeCol ? row[gradeCol] : undefined,
      classNoCol ? row[classNoCol] : undefined
    );

    const hoursByArea = {} as Record<SafetyArea7Code, number>;
    for (const code of SAFETY_7_ORDER) {
      const colName = detectedAreaColumns[code];
      hoursByArea[code] = colName ? parseNumericHours(row[colName]) : 0;
    }

    classes.push({ classId, grade, classNo, hoursByArea });
  }

  classes.sort((a, b) => a.grade - b.grade || a.classNo - b.classNo || a.classId.localeCompare(b.classId, 'ko'));

  return { classes, warnings, detectedAreaColumns };
}

/**
 * 업로드된 CSV 파일을 UTF-8 (실패 시 EUC-KR)로 읽어 파싱합니다.
 */
export async function parseClassSafetyCsvFile(file: File): Promise<ClassCsvParseResult> {
  const buffer = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buffer);
  // 한글이 깨진 경우(replacement character 다수) EUC-KR 디코딩 시도
  const brokenCount = (text.match(/\uFFFD/g) ?? []).length;
  if (brokenCount > 3) {
    try {
      text = new TextDecoder('euc-kr').decode(buffer);
    } catch {
      // fallback 유지
    }
  }
  return parseClassSafetyCsvText(text.replace(/^\uFEFF/, ''));
}

/**
 * 시연/테스트용 학급별 51차시 실적 샘플 데이터 생성
 * (일부 학급은 총합 52차시이나 직업안전·응급처치 등 단일 영역 미달 케이스 포함!)
 */
export function buildSampleSafetyClasses(level: SchoolLevel): ClassSafetyInput[] {
  const isSecondary = level === 'middle' || level === 'high';
  if (isSecondary) {
    return [
      {
        classId: '1학년 1반',
        grade: 1,
        classNo: 1,
        hoursByArea: { LIFE: 11, TRAFFIC: 10, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 3, FIRST_AID: 4 },
      },
      {
        classId: '1학년 2반',
        grade: 1,
        classNo: 2,
        hoursByArea: { LIFE: 12, TRAFFIC: 11, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 2, FIRST_AID: 4 },
      },
      {
        classId: '2학년 1반',
        grade: 2,
        classNo: 1,
        hoursByArea: { LIFE: 10, TRAFFIC: 10, VIOLENCE: 8, DRUG_CYBER: 9, DISASTER: 6, OCCUPATION: 3, FIRST_AID: 2 },
      },
      {
        classId: '2학년 2반',
        grade: 2,
        classNo: 2,
        hoursByArea: { LIFE: 10, TRAFFIC: 10, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 3, FIRST_AID: 4 },
      },
      {
        classId: '3학년 1반',
        grade: 3,
        classNo: 1,
        hoursByArea: { LIFE: 10, TRAFFIC: 9, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 5, OCCUPATION: 1, FIRST_AID: 3 },
      },
    ];
  }

  return [
    {
      classId: '1학년 1반',
      grade: 1,
      classNo: 1,
      hoursByArea: { LIFE: 12, TRAFFIC: 11, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 2, FIRST_AID: 2 },
    },
    {
      classId: '2학년 1반',
      grade: 2,
      classNo: 1,
      // 총합 52차시이지만 직업안전만 1차시(기준 2차시)로 미달되는 교육청 핵심 지적 사례!
      hoursByArea: { LIFE: 14, TRAFFIC: 11, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 1, FIRST_AID: 2 },
    },
    {
      classId: '3학년 2반',
      grade: 3,
      classNo: 2,
      hoursByArea: { LIFE: 12, TRAFFIC: 10, VIOLENCE: 8, DRUG_CYBER: 9, DISASTER: 6, OCCUPATION: 2, FIRST_AID: 1 },
    },
    {
      classId: '4학년 1반',
      grade: 4,
      classNo: 1,
      hoursByArea: { LIFE: 13, TRAFFIC: 11, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 2, FIRST_AID: 2 },
    },
    {
      classId: '5학년 2반',
      grade: 5,
      classNo: 2,
      hoursByArea: { LIFE: 12, TRAFFIC: 11, VIOLENCE: 7, DRUG_CYBER: 10, DISASTER: 5, OCCUPATION: 0, FIRST_AID: 2 },
    },
    {
      classId: '6학년 1반',
      grade: 6,
      classNo: 1,
      hoursByArea: { LIFE: 12, TRAFFIC: 11, VIOLENCE: 8, DRUG_CYBER: 10, DISASTER: 6, OCCUPATION: 2, FIRST_AID: 2 },
    },
  ];
}
