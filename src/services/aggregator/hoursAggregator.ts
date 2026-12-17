import { SAFETY_7_ORDER } from '../../constants/safety51Presets';
import { VIOLENCE_4_SUB_CODES } from '../../constants/legalTrainingPresets';
import type {
  AcademicPeriodMode,
  CellStatus,
  ClassSafetyAreaStatus,
  ClassSafetyInput,
  ClassSafetyRow,
  LegalTrainingPreset,
  ParsedCertificate,
  SafetyArea7Code,
  SafetyArea7Preset,
  StaffAreaProgress,
  StaffComplianceRow,
  TrackAAggregationSummary,
  TrackBAggregationSummary,
  ValidatedCertificate,
} from '../../types/dutyClock';

/**
 * 학년도/연도 유효 기간 판별
 * - academic_year: YYYY-03-01 ~ (YYYY+1)-02-28(윤년 29)
 * - calendar_year: YYYY-01-01 ~ YYYY-12-31
 */
export function getAcademicPeriodBounds(
  year: number,
  mode: AcademicPeriodMode
): { startDate: string; endDate: string } {
  if (mode === 'calendar_year') {
    return {
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
    };
  }
  const nextYear = year + 1;
  const isLeap = (nextYear % 4 === 0 && nextYear % 100 !== 0) || nextYear % 400 === 0;
  return {
    startDate: `${year}-03-01`,
    endDate: `${nextYear}-02-${isLeap ? '29' : '28'}`,
  };
}

export function normalizeDateString(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD, YYYY년 MM월 DD일 지원
  const match = trimmed.match(/(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function isWithinValidPeriod(
  completionDate: string,
  year: number,
  mode: AcademicPeriodMode
): boolean {
  const normalized = normalizeDateString(completionDate);
  if (!normalized) return false;
  const { startDate, endDate } = getAcademicPeriodBounds(year, mode);
  return normalized >= startDate && normalized <= endDate;
}

/**
 * 텍스트 이수 시간("1시간 30분", "90분", "2h")을 분 단위 정수로 파싱하는 보조 유틸
 */
export function parseDurationToMinutes(input: string | number): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.round(input) : 0;
  }
  const text = input.trim();
  if (!text) return 0;

  // 순수 숫자인 경우 (분으로 간주)
  if (/^\d+$/.test(text)) {
    return Number(text);
  }

  let totalMinutes = 0;
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(시간|차시|h|hr|hrs)/i);
  if (hourMatch) {
    totalMinutes += Math.round(Number(hourMatch[1]) * 60);
  }
  const minMatch = text.match(/(\d+)\s*(분|m|min)/i);
  if (minMatch) {
    totalMinutes += Number(minMatch[1]);
  }
  return totalMinutes;
}

export function formatMinutesToKorean(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return '0시간';
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  return `${m}분`;
}

export function formatHoursShort(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = safe / 60;
  if (Number.isInteger(hours)) return `${hours}h`;
  return `${Number(hours.toFixed(1))}h`;
}

/**
 * 1차 유효성 검증: 유효 연도 필터링 + 동일 발급번호 / 동일 과정·일자 중복 제거
 */
export function validateAndDeduplicateCertificates(
  certificates: ParsedCertificate[],
  year: number,
  mode: AcademicPeriodMode
): ValidatedCertificate[] {
  const seenCertNo = new Map<string, string>(); // key -> first valid certId
  const seenSignature = new Map<string, string>();

  return certificates.map((cert) => {
    const normalizedDate = normalizeDateString(cert.completionDate);
    if (!normalizedDate) {
      return {
        ...cert,
        isValid: false,
        excludedReason: 'INVALID_DATE',
      };
    }

    if (!isWithinValidPeriod(normalizedDate, year, mode)) {
      return {
        ...cert,
        completionDate: normalizedDate,
        isValid: false,
        excludedReason: 'OUT_OF_PERIOD',
      };
    }

    const cleanedNo = cert.certificateNo?.replace(/[\s-]/g, '').toUpperCase() || '';
    if (cleanedNo.length >= 4) {
      const noKey = `${cert.staffAnonId}::NO::${cleanedNo}`;
      const prevId = seenCertNo.get(noKey);
      if (prevId) {
        return {
          ...cert,
          completionDate: normalizedDate,
          isValid: false,
          excludedReason: 'DUPLICATE',
          duplicateOfCertId: prevId,
        };
      }
      seenCertNo.set(noKey, cert.certId);
    }

    const normalizedTitle = cert.courseTitle.replace(/\s+/g, '').toLowerCase();
    const sigKey = `${cert.staffAnonId}::SIG::${normalizedTitle}::${normalizedDate}::${cert.durationMinutes}`;
    const prevSigId = seenSignature.get(sigKey);
    if (prevSigId) {
      return {
        ...cert,
        completionDate: normalizedDate,
        isValid: false,
        excludedReason: 'DUPLICATE',
        duplicateOfCertId: prevSigId,
      };
    }
    seenSignature.set(sigKey, cert.certId);

    return {
      ...cert,
      completionDate: normalizedDate,
      isValid: true,
      excludedReason: null,
    };
  });
}

function getStatusFromProgress(completed: number, required: number): CellStatus {
  if (required <= 0 || completed >= required) return 'COMPLETED';
  if (completed > 0) return 'IN_PROGRESS';
  return 'MISSING';
}

/**
 * Track A: 교직원 법정의무교육 결정론적 집계기
 * - 4대 폭력 통합 연수(240분) 1장이 4개 세부 영역(각 60분) 또는 VIOLENCE_4(4/4 세부 영역 충족)에 정확히 반영됩니다.
 * - 복수 영역 통합 이수증은 매핑된 유효 영역 수로 균등 배분합니다.
 */
export function aggregateStaffCompliance(
  certificates: ParsedCertificate[],
  presets: LegalTrainingPreset[],
  year: number,
  mode: AcademicPeriodMode,
  knownStaffAnonIds: string[] = []
): TrackAAggregationSummary {
  const activePresets = presets.filter((p) => p.enabled);
  const activeCodeSet = new Set(activePresets.map((p) => p.code));
  const hasExpandedViolenceSubPresets = VIOLENCE_4_SUB_CODES.every((c) => activeCodeSet.has(c));

  const validated = validateAndDeduplicateCertificates(certificates, year, mode);

  const staffIdSet = new Set<string>(knownStaffAnonIds);
  for (const cert of certificates) {
    staffIdSet.add(cert.staffAnonId);
  }
  const sortedStaffIds = Array.from(staffIdSet).sort((a, b) => a.localeCompare(b, 'ko'));

  // staffAnonId -> code -> accumulated progress
  const progressByStaff = new Map<string, Record<string, StaffAreaProgress>>();

  for (const staffId of sortedStaffIds) {
    const areaMap: Record<string, StaffAreaProgress> = {};
    for (const preset of activePresets) {
      areaMap[preset.code] = {
        code: preset.code,
        name: preset.name,
        shortName: preset.shortName,
        completedMinutes: 0,
        requiredMinutes: preset.requiredMinutes,
        deficitMinutes: preset.requiredMinutes,
        status: 'MISSING',
        certificateIds: [],
        subAreasTotal: preset.subAreas?.length,
        subAreasFulfilled: preset.subAreas ? 0 : undefined,
      };
    }
    progressByStaff.set(staffId, areaMap);
  }

  for (const cert of validated) {
    if (!cert.isValid) continue;
    const areaMap = progressByStaff.get(cert.staffAnonId);
    if (!areaMap) continue;

    // 유효 영역 코드 해석
    const resolvedCodes: string[] = [];
    for (const rawCode of cert.matchedCategoryCodes) {
      if (rawCode === 'VIOLENCE_4' && hasExpandedViolenceSubPresets && !activeCodeSet.has('VIOLENCE_4')) {
        resolvedCodes.push(...VIOLENCE_4_SUB_CODES);
      } else if (
        (VIOLENCE_4_SUB_CODES as readonly string[]).includes(rawCode) &&
        activeCodeSet.has('VIOLENCE_4') &&
        !activeCodeSet.has(rawCode)
      ) {
        if (!resolvedCodes.includes('VIOLENCE_4')) {
          resolvedCodes.push('VIOLENCE_4');
        }
      } else if (activeCodeSet.has(rawCode) && !resolvedCodes.includes(rawCode)) {
        resolvedCodes.push(rawCode);
      }
    }

    if (resolvedCodes.length === 0) continue;

    // 복수 영역 통합 이수증 시수 분배
    // 예: 4대 폭력 통합 연수 240분이 4개 세부 영역에 매핑되면 각 60분 배분
    const minutesPerArea =
      resolvedCodes.length === 1
        ? cert.durationMinutes
        : Math.floor(cert.durationMinutes / resolvedCodes.length);

    for (const code of resolvedCodes) {
      const target = areaMap[code];
      if (!target) continue;
      target.completedMinutes += minutesPerArea;
      if (!target.certificateIds.includes(cert.certId)) {
        target.certificateIds.push(cert.certId);
      }
    }
  }

  const areaStats: TrackAAggregationSummary['areaStats'] = {};
  for (const preset of activePresets) {
    areaStats[preset.code] = {
      code: preset.code,
      name: preset.name,
      completedStaff: 0,
      inProgressStaff: 0,
      missingStaff: 0,
      completionRate: 0,
    };
  }

  const rows: StaffComplianceRow[] = sortedStaffIds.map((staffAnonId) => {
    const areaMap = progressByStaff.get(staffAnonId)!;
    let completedCount = 0;
    let totalDeficitMinutes = 0;
    const missingAreaCodes: string[] = [];
    const inProgressAreaCodes: string[] = [];

    for (const preset of activePresets) {
      const progress = areaMap[preset.code];
      progress.deficitMinutes = Math.max(0, progress.requiredMinutes - progress.completedMinutes);
      progress.status = getStatusFromProgress(progress.completedMinutes, progress.requiredMinutes);

      if (progress.subAreasTotal && progress.subAreasTotal > 0) {
        const unitMin = Math.max(1, Math.round(progress.requiredMinutes / progress.subAreasTotal));
        progress.subAreasFulfilled = Math.min(
          progress.subAreasTotal,
          Math.floor(progress.completedMinutes / unitMin)
        );
      }

      totalDeficitMinutes += progress.deficitMinutes;

      if (progress.status === 'COMPLETED') {
        completedCount += 1;
        areaStats[preset.code].completedStaff += 1;
      } else if (progress.status === 'IN_PROGRESS') {
        inProgressAreaCodes.push(preset.code);
        areaStats[preset.code].inProgressStaff += 1;
      } else {
        missingAreaCodes.push(preset.code);
        areaStats[preset.code].missingStaff += 1;
      }
    }

    const totalRequiredAreas = activePresets.length;
    const completionRate =
      totalRequiredAreas === 0 ? 100 : Math.round((completedCount / totalRequiredAreas) * 100);
    const staffCertCount = validated.filter(
      (c) => c.staffAnonId === staffAnonId && c.isValid
    ).length;

    return {
      staffAnonId,
      areaMap,
      completedCount,
      totalRequiredAreas,
      completionRate,
      missingAreaCodes,
      inProgressAreaCodes,
      totalDeficitMinutes,
      isFullyCompliant: totalRequiredAreas > 0 && completedCount === totalRequiredAreas,
      certificateCount: staffCertCount,
    };
  });

  for (const preset of activePresets) {
    const stat = areaStats[preset.code];
    stat.completionRate =
      sortedStaffIds.length === 0
        ? 0
        : Math.round((stat.completedStaff / sortedStaffIds.length) * 100);
  }

  const totalCells = sortedStaffIds.length * activePresets.length;
  const totalCompletedCells = rows.reduce((acc, r) => acc + r.completedCount, 0);
  const overallCompletionRate =
    totalCells === 0 ? 0 : Math.round((totalCompletedCells / totalCells) * 100);

  return {
    rows,
    validatedCertificates: validated,
    excludedCount: validated.filter((c) => !c.isValid).length,
    duplicateCount: validated.filter((c) => c.excludedReason === 'DUPLICATE').length,
    outOfPeriodCount: validated.filter((c) => c.excludedReason === 'OUT_OF_PERIOD').length,
    totalStaffCount: rows.length,
    fullyCompliantStaffCount: rows.filter((r) => r.isFullyCompliant).length,
    overallCompletionRate,
    lowConfidenceCount: certificates.filter(
      (c) => c.ocrConfidence === 'LOW_CHECK_NEEDED' && !c.manuallyVerified
    ).length,
    areaStats,
  };
}

/**
 * Track B: 학생 안전교육 7대 표준안 (51차시) 결정론적 집계기
 * - 총합이 51차시 이상이라도 7개 영역 중 단 1개 영역이라도 기준 시수에 미달하면
 *   정확히 '미달' 및 해당 영역 부족 차시(-Nh)로 판정합니다.
 */
export function aggregateSafety51(
  classes: ClassSafetyInput[],
  presets: SafetyArea7Preset[]
): TrackBAggregationSummary {
  const presetMap = new Map<SafetyArea7Code, SafetyArea7Preset>(
    presets.map((p) => [p.code, p])
  );
  const totalRequiredHours = presets.reduce((sum, p) => sum + p.requiredHours, 0);

  const areaDeficitSummary = {} as TrackBAggregationSummary['areaDeficitSummary'];
  for (const code of SAFETY_7_ORDER) {
    const preset = presetMap.get(code)!;
    areaDeficitSummary[code] = {
      code,
      name: preset.name,
      shortName: preset.shortName,
      requiredHours: preset.requiredHours,
      deficitClassCount: 0,
      maxDeficitHours: 0,
      averageCompletedHours: 0,
    };
  }

  const rows: ClassSafetyRow[] = classes.map((cls) => {
    const areas = {} as Record<SafetyArea7Code, ClassSafetyAreaStatus>;
    const deficitAreaCodes: SafetyArea7Code[] = [];
    let totalCompletedHours = 0;
    let totalDeficitHours = 0;
    let metAreaCount = 0;

    for (const code of SAFETY_7_ORDER) {
      const preset = presetMap.get(code)!;
      const completedHours = Math.max(0, Number(cls.hoursByArea[code] ?? 0));
      const deficitHours = Math.max(0, preset.requiredHours - completedHours);
      const status = getStatusFromProgress(completedHours, preset.requiredHours);

      areas[code] = {
        code,
        areaNo: preset.areaNo,
        name: preset.name,
        shortName: preset.shortName,
        completedHours,
        requiredHours: preset.requiredHours,
        deficitHours,
        status,
      };

      totalCompletedHours += completedHours;
      totalDeficitHours += deficitHours;
      areaDeficitSummary[code].averageCompletedHours += completedHours;

      if (deficitHours > 0) {
        deficitAreaCodes.push(code);
        areaDeficitSummary[code].deficitClassCount += 1;
        areaDeficitSummary[code].maxDeficitHours = Math.max(
          areaDeficitSummary[code].maxDeficitHours,
          deficitHours
        );
      } else {
        metAreaCount += 1;
      }
    }

    const isCompliant = deficitAreaCodes.length === 0;
    const completionRate = Math.round((metAreaCount / SAFETY_7_ORDER.length) * 100);

    return {
      classId: cls.classId,
      grade: cls.grade,
      classNo: cls.classNo,
      totalCompletedHours,
      totalRequiredHours,
      totalDeficitHours,
      areas,
      deficitAreaCodes,
      isCompliant,
      completionRate,
    };
  });

  if (rows.length > 0) {
    for (const code of SAFETY_7_ORDER) {
      areaDeficitSummary[code].averageCompletedHours = Number(
        (areaDeficitSummary[code].averageCompletedHours / rows.length).toFixed(1)
      );
    }
  }

  const compliantClassCount = rows.filter((r) => r.isCompliant).length;
  const deficitClassCount = rows.length - compliantClassCount;
  const overallComplianceRate =
    rows.length === 0 ? 0 : Math.round((compliantClassCount / rows.length) * 100);

  return {
    rows,
    totalClassCount: rows.length,
    compliantClassCount,
    deficitClassCount,
    overallComplianceRate,
    areaDeficitSummary,
  };
}
