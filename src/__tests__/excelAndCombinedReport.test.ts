import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { cloneDefaultLegalPresets } from '../constants/legalTrainingPresets';
import { getSafety51Presets } from '../constants/safety51Presets';
import {
  aggregateSafety51,
  aggregateStaffCompliance,
} from '../services/aggregator/hoursAggregator';
import {
  buildClassSafetyReminderMessage,
  buildStaffReminderMessage,
} from '../services/aggregator/reminderBuilder';
import {
  buildStaffRosterExcelTemplate,
  buildTrackAExcelWorkbook,
  buildTrackBExcelWorkbook,
  parseClassSafetyExcel,
  parseStaffRosterExcel,
} from '../services/excel/excelService';
import { buildCombinedHwpxReport } from '../services/hwpx/dutyReportHwpxBuilder';
import { LocalStaffMap } from '../services/privacy/staffAnonymizer';
import type { AcademicPeriodConfig } from '../types/dutyClock';

const CONFIG: AcademicPeriodConfig = {
  schoolName: '한빛초등학교',
  year: 2026,
  mode: 'academic_year',
  deadlineDate: '2026-12-20',
  includeApprovalBox: true,
};

describe('Phase 2: Excel 양방향 입출력, 통합 .hwpx 공문, 안내 멘트 고도화', () => {
  it('교직원 명부 Excel 템플릿 생성 후 parseStaffRosterExcel로 왕복 파싱하면 동명이인·부서·비고가 복원된다', async () => {
    const bytes = buildStaffRosterExcelTemplate();
    const parsed = await parseStaffRosterExcel(bytes);
    expect(parsed.rowCount).toBe(4);
    expect(parsed.linesText).toContain('김민지, 교원(1학년)');
    expect(parsed.linesText).toContain('김민지, 행정실, 동명이인 구분 예시');
  });

  it('Track A/B Excel 워크북에 라이브 수식(SUM·AVERAGE·달성률)이 포함되고 Track B .xlsx 왕복 파싱이 정확하다', async () => {
    const legalPresets = cloneDefaultLegalPresets();
    const safetyPresets = getSafety51Presets('elementary');
    const staffMap = new LocalStaffMap();
    const anon1 = staffMap.getOrCreateAnonId('김민지', '교원(1학년)');

    const trackASummary = aggregateStaffCompliance([], legalPresets, 2026, 'academic_year', [anon1]);
    const trackAXlsx = buildTrackAExcelWorkbook({
      summary: trackASummary,
      presets: legalPresets,
      config: CONFIG,
      staffMap,
      includeRealNames: true,
    });
    const wbA = XLSX.read(trackAXlsx, { type: 'array' });
    expect(wbA.SheetNames).toEqual(['총괄요약', '교직원별_이수현황']);

    const trackBSummary = aggregateSafety51(
      [
        {
          classId: '2학년 1반',
          grade: 2,
          classNo: 1,
          hoursByArea: {
            LIFE: 14,
            TRAFFIC: 11,
            VIOLENCE: 8,
            DRUG_CYBER: 10,
            DISASTER: 6,
            OCCUPATION: 1,
            FIRST_AID: 2,
          },
        },
      ],
      safetyPresets
    );

    const trackBXlsx = buildTrackBExcelWorkbook({
      summary: trackBSummary,
      presets: safetyPresets,
      config: CONFIG,
      verification: null,
    });

    const wbB = XLSX.read(trackBXlsx, { type: 'array' });
    expect(wbB.SheetNames).toEqual(['학급별_51차시실적', '미달학급_보충계획']);
    const mainSheet = wbB.Sheets['학급별_51차시실적'];
    // 총이수차시 라이브 SUM 수식 확인
    expect(mainSheet['I2']?.f).toBe('SUM(B2:H2)');
    // 평균 행 라이브 AVERAGE 수식 확인
    expect(mainSheet['B3']?.f).toBe('ROUND(AVERAGE(B2:B2),1)');

    // 생성된 .xlsx를 parseClassSafetyExcel로 다시 읽기(왕복 검증)
    const extracted = await parseClassSafetyExcel(trackBXlsx);
    expect(extracted.classes).toHaveLength(1);
    expect(extracted.classes[0].classId).toBe('2학년 1반');
    expect(extracted.classes[0].hoursByArea.OCCUPATION).toBe(1);
    expect(extracted.classes[0].hoursByArea.LIFE).toBe(14);
  });

  it('Track A + Track B 통합 .hwpx 공문 보고서에 결재란·직종소계·양쪽 트랙 표가 모두 정상 포함된다', async () => {
    const legalPresets = cloneDefaultLegalPresets();
    const safetyPresets = getSafety51Presets('elementary');
    const staffMap = new LocalStaffMap();
    const anon1 = staffMap.getOrCreateAnonId('홍길동', '교원(2학년)');

    const trackASummary = aggregateStaffCompliance([], legalPresets, 2026, 'academic_year', [anon1]);
    const trackBSummary = aggregateSafety51(
      [
        {
          classId: '1학년 1반',
          grade: 1,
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
      safetyPresets
    );

    const bytes = await buildCombinedHwpxReport({
      trackASummary,
      legalPresets,
      staffMap,
      includeRealNames: true,
      trackBSummary,
      safetyPresets,
      schoolLevel: 'elementary',
      verification: null,
      config: CONFIG,
    });

    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file('mimetype')?.async('string')).toBe('application/hwp+zip');
    const section0 = await zip.file('Contents/section0.xml')!.async('string');
    expect(section0).toContain('<hp:t>결재</hp:t>');
    expect(section0).toContain('부서·직종별 교직원 법정의무교육 이수 소계');
    expect(section0).toContain('교원(2학년)');
    expect(section0).toContain('학생 안전교육 7대 표준안(51차시)');
    expect(section0).toContain('1학년 1반');
    expect(section0).not.toMatch(/<hp:t>[^<]*\n[^<]*<\/hp:t>/);
  });

  it('안내 멘트 긴급 어조 및 연수원·학교안전정보센터 링크 자동 첨부가 정확히 동작한다', () => {
    const legalPresets = cloneDefaultLegalPresets();
    const safetyPresets = getSafety51Presets('elementary');
    const staffMap = new LocalStaffMap();
    const anon1 = staffMap.getOrCreateAnonId('이준호');
    const aSummary = aggregateStaffCompliance([], legalPresets, 2026, 'academic_year', [anon1]);

    const staffMsg = buildStaffReminderMessage(aSummary.rows[0], CONFIG, staffMap, true, {
      tone: 'urgent',
      includePortalLinks: true,
    });
    expect(staffMsg).toContain('긴급·법정의무교육 마감 임박');
    expect(staffMsg).toContain('https://www.neti.go.kr');
    expect(staffMsg).toContain('https://edu.acrc.go.kr');

    const bSummary = aggregateSafety51(
      [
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
            OCCUPATION: 0,
            FIRST_AID: 2,
          },
        },
      ],
      safetyPresets
    );
    const classMsg = buildClassSafetyReminderMessage(bSummary.rows[0], CONFIG, {
      tone: 'urgent',
      includePortalLinks: true,
    });
    expect(classMsg).toContain('긴급·안전교육 51차시 마감 안내');
    expect(classMsg).toContain('https://www.schoolsafe.kr');
  });
});
