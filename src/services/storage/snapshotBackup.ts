import type {
  AcademicPeriodConfig,
  ClassSafetyInput,
  GradeHourOverrides,
  LegalTrainingPreset,
  ParsedCertificate,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  StaffMappingEntry,
  TrackBPaceMode,
  TrackBVerificationResult,
} from '../../types/dutyClock';

export interface DutyClockSnapshotV1 {
  format: 'duty-clock-snapshot';
  version: 1;
  exportedAt: string;
  includeRealNames: boolean;
  periodConfig: AcademicPeriodConfig;
  legalPresets: LegalTrainingPreset[];
  staffMapping: StaffMappingEntry[];
  parsedCerts: ParsedCertificate[];
  safetyState: {
    schoolLevel: SchoolLevel;
    presets: SafetyArea7Preset[];
    classes: ClassSafetyInput[];
    paceMode?: TrackBPaceMode;
    events?: SafetyTrainingEvent[];
    gradeOverrides?: GradeHourOverrides;
    verification: TrackBVerificationResult | null;
  };
}

/**
 * 교무실 PC ↔ 노트북 이동 및 담당자 인수인계용 경량 스냅샷 JSON 생성
 * - 대용량 원본 이미지는 제외하고 집계/명부/프리셋/실적 데이터만 저장합니다.
 * - includeRealNames=false 시 실명을 익명 ID로 치환해 외부 공유용 Zero-PII 스냅샷을 만듭니다.
 */
export function buildSnapshotJson(params: {
  includeRealNames: boolean;
  periodConfig: AcademicPeriodConfig;
  legalPresets: LegalTrainingPreset[];
  staffMapping: StaffMappingEntry[];
  parsedCerts: ParsedCertificate[];
  safetyState: DutyClockSnapshotV1['safetyState'];
}): string {
  const safeStaff = params.includeRealNames
    ? params.staffMapping
    : params.staffMapping.map((s) => ({
        ...s,
        realName: s.anonId,
      }));

  const snapshot: DutyClockSnapshotV1 = {
    format: 'duty-clock-snapshot',
    version: 1,
    exportedAt: new Date().toISOString(),
    includeRealNames: params.includeRealNames,
    periodConfig: params.periodConfig,
    legalPresets: params.legalPresets,
    staffMapping: safeStaff,
    parsedCerts: params.parsedCerts,
    safetyState: params.safetyState,
  };

  return JSON.stringify(snapshot, null, 2);
}

export function parseSnapshotJson(rawJson: string): DutyClockSnapshotV1 {
  const data = JSON.parse(rawJson) as Partial<DutyClockSnapshotV1>;
  if (data.format !== 'duty-clock-snapshot' || data.version !== 1) {
    throw new Error('올바른 DutyClock 백업 스냅샷 파일(.dutyclock.json)이 아닙니다.');
  }
  if (!data.periodConfig || !Array.isArray(data.legalPresets) || !Array.isArray(data.parsedCerts)) {
    throw new Error('스냅샷 파일의 필수 항목이 손상되었습니다.');
  }
  return data as DutyClockSnapshotV1;
}

export function downloadSnapshotFile(jsonText: string, fileName: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
