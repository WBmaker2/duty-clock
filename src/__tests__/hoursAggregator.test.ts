import { describe, expect, it } from 'vitest';
import {
  cloneDefaultLegalPresets,
  VIOLENCE_4_SUB_CODES,
} from '../constants/legalTrainingPresets';
import { getSafety51Presets } from '../constants/safety51Presets';
import {
  aggregateSafety51,
  aggregateStaffCompliance,
  formatMinutesToKorean,
  parseDurationToMinutes,
} from '../services/aggregator/hoursAggregator';
import type { LegalTrainingPreset, ParsedCertificate } from '../types/dutyClock';

describe('hoursAggregator (Track A & Track B 결정론적 집계기)', () => {
  it('4대 폭력 통합 연수 1장(240분)이 4개 세부 영역에 각 60분씩 정확히 반영된다', () => {
    const expandedSubPresets: LegalTrainingPreset[] = VIOLENCE_4_SUB_CODES.map((code, idx) => ({
      code,
      name: ['성희롱 예방', '성매매 예방', '성폭력 예방', '가정폭력 예방'][idx],
      shortName: ['성희롱', '성매매', '성폭력', '가정폭력'][idx],
      requiredHours: 1,
      requiredMinutes: 60,
      cycle: 'ANNUAL',
      keywords: [],
      enabled: true,
    }));

    const integratedCert: ParsedCertificate = {
      certId: 'CERT-001',
      staffAnonId: '교직원 01',
      courseTitle: '2026 교직원 4대 폭력 예방 통합 연수',
      matchedCategoryCodes: ['VIOLENCE_4'],
      durationMinutes: 240,
      completionDate: '2026-05-14',
      certificateNo: 'NETI-2026-10041',
      issuer: '중앙교육연수원',
      ocrConfidence: 'HIGH',
    };

    const result = aggregateStaffCompliance([integratedCert], expandedSubPresets, 2026, 'academic_year');
    expect(result.rows).toHaveLength(1);
    const staff = result.rows[0];
    expect(staff.isFullyCompliant).toBe(true);
    expect(staff.completedCount).toBe(4);
    for (const subCode of VIOLENCE_4_SUB_CODES) {
      expect(staff.areaMap[subCode].completedMinutes).toBe(60);
      expect(staff.areaMap[subCode].status).toBe('COMPLETED');
    }

    // 기본 8종 프리셋에서도 VIOLENCE_4 4/4 세부 영역 충족 확인
    const defaultResult = aggregateStaffCompliance(
      [integratedCert],
      cloneDefaultLegalPresets(),
      2026,
      'academic_year'
    );
    const v4 = defaultResult.rows[0].areaMap.VIOLENCE_4;
    expect(v4.status).toBe('COMPLETED');
    expect(v4.subAreasFulfilled).toBe(4);
    expect(v4.subAreasTotal).toBe(4);
  });

  it('작년 이수증(2025-11-10)은 2026학년도 실적에서 자동 제외되고, 중복 발급번호는 1회만 집계된다', () => {
    const presets = cloneDefaultLegalPresets();
    const certs: ParsedCertificate[] = [
      {
        certId: 'CERT-001',
        staffAnonId: '교직원 01',
        courseTitle: '아동학대 신고의무자 교육',
        matchedCategoryCodes: ['CHILD_ABUSE'],
        durationMinutes: 60,
        completionDate: '2026-04-10',
        certificateNo: 'NETI-2026-8888',
        issuer: '중앙교육연수원',
        ocrConfidence: 'HIGH',
      },
      {
        certId: 'CERT-002',
        staffAnonId: '교직원 01',
        courseTitle: '아동학대 신고의무자 교육 (재제출)',
        matchedCategoryCodes: ['CHILD_ABUSE'],
        durationMinutes: 60,
        completionDate: '2026-04-10',
        certificateNo: 'NETI-2026-8888', // 동일 발급번호 중복!
        issuer: '중앙교육연수원',
        ocrConfidence: 'HIGH',
      },
      {
        certId: 'CERT-003',
        staffAnonId: '교직원 01',
        courseTitle: '청렴교육 (전년도)',
        matchedCategoryCodes: ['INTEGRITY'],
        durationMinutes: 120,
        completionDate: '2025-11-10', // 작년 만료 이수증!
        certificateNo: 'EDU-2025-1234',
        issuer: '시도교육연수원',
        ocrConfidence: 'HIGH',
      },
    ];

    const summary = aggregateStaffCompliance(certs, presets, 2026, 'academic_year');
    expect(summary.outOfPeriodCount).toBe(1);
    expect(summary.duplicateCount).toBe(1);
    expect(summary.excludedCount).toBe(2);

    const row = summary.rows[0];
    // 중복 제거되어 120분이 아니라 60분만 집계되어야 함
    expect(row.areaMap.CHILD_ABUSE.completedMinutes).toBe(60);
    expect(row.areaMap.CHILD_ABUSE.status).toBe('COMPLETED');
    // 작년 이수증은 자동 제외되어 0분(미이수)이어야 함
    expect(row.areaMap.INTEGRITY.completedMinutes).toBe(0);
    expect(row.areaMap.INTEGRITY.status).toBe('MISSING');
  });

  it('분/시간 파싱 및 한국어 포맷팅이 정확하다', () => {
    expect(parseDurationToMinutes('1시간 30분')).toBe(90);
    expect(parseDurationToMinutes('60분')).toBe(60);
    expect(parseDurationToMinutes('2.5시간')).toBe(150);
    expect(formatMinutesToKorean(90)).toBe('1시간 30분');
    expect(formatMinutesToKorean(120)).toBe('2시간');
  });

  it('safety51: 총합은 52차시이나 직업안전만 1차시(기준 2차시)인 학급을 정확히 미달(직업안전 -1차시)로 판정한다', () => {
    const elemPresets = getSafety51Presets('elementary');
    const summary = aggregateSafety51(
      [
        {
          classId: '2학년 1반',
          grade: 2,
          classNo: 1,
          // 합계 = 14 + 11 + 8 + 10 + 6 + 1 + 2 = 52차시 (>= 51차시)
          hoursByArea: {
            LIFE: 14,
            TRAFFIC: 11,
            VIOLENCE: 8,
            DRUG_CYBER: 10,
            DISASTER: 6,
            OCCUPATION: 1, // 기준 2차시 대비 -1차시 부족!
            FIRST_AID: 2,
          },
        },
      ],
      elemPresets
    );

    expect(summary.totalClassCount).toBe(1);
    expect(summary.deficitClassCount).toBe(1);
    expect(summary.compliantClassCount).toBe(0);

    const cls = summary.rows[0];
    expect(cls.totalCompletedHours).toBe(52);
    expect(cls.isCompliant).toBe(false);
    expect(cls.deficitAreaCodes).toEqual(['OCCUPATION']);
    expect(cls.areas.OCCUPATION.deficitHours).toBe(1);
    expect(cls.areas.OCCUPATION.status).toBe('IN_PROGRESS');
    expect(cls.totalDeficitHours).toBe(1);
  });

  it('성희롱 예방만 4시간(240분) 이수한 경우 4대 폭력 4/4 완료로 오판하지 않고 1/4 진행중으로 판정한다', () => {
    const presets = cloneDefaultLegalPresets();
    const singleSubCert: ParsedCertificate = {
      certId: 'CERT-V1',
      staffAnonId: '교직원 01',
      courseTitle: '직장 내 성희롱 예방 심화 과정',
      matchedCategoryCodes: ['VIOLENCE_4'],
      durationMinutes: 240,
      completionDate: '2026-06-15',
      certificateNo: 'NETI-2026-5555',
      issuer: '중앙교육연수원',
      ocrConfidence: 'HIGH',
    };

    const summary = aggregateStaffCompliance([singleSubCert], presets, 2026, 'academic_year');
    const v4 = summary.rows[0].areaMap.VIOLENCE_4;
    expect(v4.subAreasFulfilled).toBe(1);
    expect(v4.subAreasTotal).toBe(4);
    expect(v4.status).toBe('IN_PROGRESS');
    expect(v4.deficitMinutes).toBeGreaterThanOrEqual(180);
  });

  it('불균등 통합연수(areaMinutesBreakdown), 2년 주기(BIENNIAL), 예외 인정(forceInclude)이 정확히 반영된다', () => {
    const presets = cloneDefaultLegalPresets().map((p) =>
      p.code === 'CPR' ? { ...p, cycle: 'BIENNIAL' as const } : p
    );

    const certs: ParsedCertificate[] = [
      {
        certId: 'CERT-UNEQUAL',
        staffAnonId: '교직원 01',
        courseTitle: '아동학대·청렴 통합연수 (1h + 2h)',
        matchedCategoryCodes: ['CHILD_ABUSE', 'INTEGRITY'],
        durationMinutes: 180,
        areaMinutesBreakdown: { CHILD_ABUSE: 60, INTEGRITY: 120 },
        completionDate: '2026-05-01',
        certificateNo: 'MIX-01',
        issuer: '시도교육연수원',
        ocrConfidence: 'HIGH',
      },
      {
        certId: 'CERT-BIENNIAL',
        staffAnonId: '교직원 01',
        courseTitle: '교직원 심폐소생술 실습',
        matchedCategoryCodes: ['CPR'],
        durationMinutes: 180,
        completionDate: '2025-10-10', // 전년도지만 BIENNIAL이므로 2026학년도 유효!
        certificateNo: 'KRC-2025-01',
        issuer: '대한적십자사',
        ocrConfidence: 'HIGH',
      },
      {
        certId: 'CERT-FORCE',
        staffAnonId: '교직원 01',
        courseTitle: '개인정보보호 교육 (전년도 예외 인정)',
        matchedCategoryCodes: ['PRIVACY'],
        durationMinutes: 60,
        completionDate: '2025-09-01',
        certificateNo: 'PRIV-2025-01',
        issuer: '중앙교육연수원',
        ocrConfidence: 'HIGH',
        forceInclude: true,
      },
    ];

    const summary = aggregateStaffCompliance(certs, presets, 2026, 'academic_year');
    const row = summary.rows[0];
    expect(row.areaMap.CHILD_ABUSE.completedMinutes).toBe(60);
    expect(row.areaMap.INTEGRITY.completedMinutes).toBe(120);
    expect(row.areaMap.INTEGRITY.status).toBe('COMPLETED');
    expect(row.areaMap.CPR.status).toBe('COMPLETED');
    expect(row.areaMap.PRIVACY.status).toBe('COMPLETED');
  });

  it('Track B 1학기 말(50%) 점검 모드에서는 영역별 목표 시수가 절반(올림)으로 계산된다', () => {
    const elemPresets = getSafety51Presets('elementary');
    const summary = aggregateSafety51(
      [
        {
          classId: '1학년 1반',
          grade: 1,
          classNo: 1,
          hoursByArea: {
            LIFE: 6,
            TRAFFIC: 6,
            VIOLENCE: 4,
            DRUG_CYBER: 5,
            DISASTER: 3,
            OCCUPATION: 1,
            FIRST_AID: 1,
          },
        },
      ],
      elemPresets,
      0.5
    );
    expect(summary.rows[0].isCompliant).toBe(true);
    expect(summary.rows[0].areas.LIFE.requiredHours).toBe(6);
    expect(summary.rows[0].areas.OCCUPATION.requiredHours).toBe(1);
  });

  it('전체 면제자(EXEMPT_ALL)는 모수에서 제외되고, 직종별 대상 분기(applicableRoles) 및 개별 면제가 정확히 계산된다', () => {
    const presets = cloneDefaultLegalPresets().map((p) =>
      p.code === 'SCHOOL_VIOLENCE' ? { ...p, applicableRoles: ['TEACHER' as const] } : p
    );

    const staffEntries = [
      {
        anonId: '교직원 01',
        realName: '김교사',
        role: 'TEACHER' as const,
        employmentStatus: 'ACTIVE' as const,
        createdAt: '2026-03-01T00:00:00Z',
      },
      {
        anonId: '교직원 02',
        realName: '이행정',
        role: 'ADMIN' as const,
        employmentStatus: 'ACTIVE' as const,
        exemptAreaCodes: ['CPR'],
        createdAt: '2026-03-01T00:00:00Z',
      },
      {
        anonId: '교직원 03',
        realName: '박휴직',
        role: 'TEACHER' as const,
        employmentStatus: 'EXEMPT_ALL' as const,
        exemptNote: '육아휴직',
        createdAt: '2026-03-01T00:00:00Z',
      },
    ];

    const summary = aggregateStaffCompliance([], presets, 2026, 'academic_year', staffEntries);
    expect(summary.totalStaffCount).toBe(2);
    expect(summary.exemptAllStaffCount).toBe(1);

    const teacherRow = summary.rows.find((r) => r.staffAnonId === '교직원 01')!;
    const adminRow = summary.rows.find((r) => r.staffAnonId === '교직원 02')!;
    const exemptRow = summary.rows.find((r) => r.staffAnonId === '교직원 03')!;

    expect(teacherRow.areaMap.SCHOOL_VIOLENCE.status).toBe('MISSING');
    expect(adminRow.areaMap.SCHOOL_VIOLENCE.status).toBe('EXEMPT');
    expect(adminRow.areaMap.CPR.status).toBe('EXEMPT');
    expect(adminRow.totalRequiredAreas).toBe(6); // 8 - 2 exempt
    expect(exemptRow.isExemptAll).toBe(true);
    expect(exemptRow.totalRequiredAreas).toBe(0);
    expect(summary.areaStats.SCHOOL_VIOLENCE.targetStaff).toBe(1);
    expect(summary.areaStats.SCHOOL_VIOLENCE.exemptStaff).toBe(2);
  });

  it('Track B 학년별 차등 기준 시수(gradeOverrides)가 해당 학년에만 정확히 적용된다', () => {
    const elemPresets = getSafety51Presets('elementary');
    const summary = aggregateSafety51(
      [
        {
          classId: '2학년 1반',
          grade: 2,
          classNo: 1,
          hoursByArea: {
            LIFE: 12,
            TRAFFIC: 11,
            VIOLENCE: 8,
            DRUG_CYBER: 10,
            DISASTER: 6,
            OCCUPATION: 2,
            FIRST_AID: 2,
          },
        },
        {
          classId: '3학년 1반',
          grade: 3,
          classNo: 1,
          hoursByArea: {
            LIFE: 12,
            TRAFFIC: 11,
            VIOLENCE: 8,
            DRUG_CYBER: 10,
            DISASTER: 6,
            OCCUPATION: 2,
            FIRST_AID: 2,
          },
        },
      ],
      elemPresets,
      1,
      { 3: { LIFE: 16 } } // 3학년 생활안전 16차시 기준
    );

    const g2 = summary.rows.find((r) => r.grade === 2)!;
    const g3 = summary.rows.find((r) => r.grade === 3)!;
    expect(g2.isCompliant).toBe(true);
    expect(g3.isCompliant).toBe(false);
    expect(g3.areas.LIFE.deficitHours).toBe(4);
  });
});
