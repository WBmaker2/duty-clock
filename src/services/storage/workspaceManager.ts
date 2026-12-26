import type { LegalTrainingPreset, ParsedCertificate } from '../../types/dutyClock';
import { isWithinValidPeriod } from '../aggregator/hoursAggregator';
import type { WorkspaceArchiveRecord } from './dutyDb';

/**
 * 다중 학년도 전환 시 2·3년 주기(BIENNIAL / TRIENNIAL) 연수의 유효 이수증을 자동 이월합니다.
 */
export function selectCarryOverCertificates(params: {
  sourceCerts: ParsedCertificate[];
  presets: LegalTrainingPreset[];
  sourceYear: number;
  targetYear: number;
  mode: 'academic_year' | 'calendar_year';
}): ParsedCertificate[] {
  const { sourceCerts, presets, sourceYear, targetYear, mode } = params;
  const presetMap = new Map(presets.map((p) => [p.code, p]));
  const result: ParsedCertificate[] = [];

  for (const cert of sourceCerts) {
    // 2년 또는 3년 주기 영역이 하나 이상 포함된 경우에만 이월 대상 검사
    const matchingMultiCycle = cert.matchedCategoryCodes
      .map((code) => presetMap.get(code))
      .filter((p): p is LegalTrainingPreset => Boolean(p && p.cycle !== 'ANNUAL'));

    if (matchingMultiCycle.length === 0) continue;

    // targetYear 기준 해당 주기 내에 유효한지 검증
    const stillValid = matchingMultiCycle.some((p) =>
      isWithinValidPeriod(cert.completionDate, targetYear, mode, p.cycle)
    );
    if (!stillValid) continue;

    result.push({
      ...cert,
      certId: `CO-${targetYear}-${cert.certId.replace(/^CO-\d{4}-/, '')}`,
      carriedOverFromYear: cert.carriedOverFromYear ?? sourceYear,
      ocrNote: cert.ocrNote
        ? `${cert.ocrNote} (${sourceYear}학년도 이월)`
        : `${sourceYear}학년도 다년 주기 연수 자동 이월`,
    });
  }

  return result;
}

export function buildWorkspaceArchiveRecord(params: {
  periodConfig: WorkspaceArchiveRecord['periodConfig'];
  legalPresets: WorkspaceArchiveRecord['legalPresets'];
  staffMapping: WorkspaceArchiveRecord['staffMapping'];
  parsedCerts: WorkspaceArchiveRecord['parsedCerts'];
  safetyState: WorkspaceArchiveRecord['safetyState'];
}): WorkspaceArchiveRecord {
  return {
    year: params.periodConfig.year,
    label: `${params.periodConfig.year}${params.periodConfig.mode === 'academic_year' ? '학년도' : '년'}`,
    savedAt: new Date().toISOString(),
    periodConfig: params.periodConfig,
    legalPresets: params.legalPresets,
    staffMapping: params.staffMapping,
    parsedCerts: params.parsedCerts,
    safetyState: params.safetyState,
  };
}
