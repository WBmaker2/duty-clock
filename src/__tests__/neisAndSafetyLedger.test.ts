import { describe, expect, it } from 'vitest';
import { cloneDefaultLegalPresets } from '../constants/legalTrainingPresets';
import { getSafety51Presets } from '../constants/safety51Presets';
import {
  buildNeisTrainingExcelTemplate,
  parseNeisTrainingExcel,
} from '../services/parsers/neisTrainingExcelParser';
import { extractLocalOwnerHintFromRawPdfText } from '../services/privacy/localPdfCertParser';
import { LocalStaffMap } from '../services/privacy/staffAnonymizer';
import {
  createSafetyTrainingEvent,
  revertSafetyTrainingEvent,
} from '../services/safety/safetyEventLedger';
import { selectCarryOverCertificates } from '../services/storage/workspaceManager';
import { buildSampleSafetyClasses } from '../services/parsers/classCsvParser';
import {
  buildBulkStaffReminderText,
  buildReminderMailMergeCsv,
  buildStaffReminderMessage,
} from '../services/aggregator/reminderBuilder';
import { aggregateStaffCompliance } from '../services/aggregator/hoursAggregator';
import type { AcademicPeriodConfig, ParsedCertificate } from '../types/dutyClock';

describe('Phase 2 & 3 핵심 기능 검증', () => {
  it('표준 NEIS 연수이수현황 엑셀을 파싱해 법정영역 매핑과 교직원 익명 매칭을 수행한다', async () => {
    const bytes = buildNeisTrainingExcelTemplate(2026);
    const staffMap = new LocalStaffMap();
    const presets = cloneDefaultLegalPresets();

    const res = await parseNeisTrainingExcel({
      input: bytes,
      presets,
      staffMap,
      startingSeq: 0,
    });

    expect(res.certificates.length).toBe(2);
    expect(res.certificates[0].recordSource).toBe('neis_excel');
    expect(res.certificates[0].matchedCategoryCodes).toContain('CHILD_ABUSE');
    expect(res.certificates[0].matchedCategoryCodes).toContain('WELFARE');
    expect(res.certificates[0].durationMinutes).toBe(120);
    expect(res.certificates[1].matchedCategoryCodes).toContain('INTEGRITY');
    expect(res.newStaffCount).toBe(2);
  });

  it('디지털 PDF 원본 텍스트에서 로컬 소유자 성명 힌트를 정확히 추출한다', () => {
    const labelHint = extractLocalOwnerHintFromRawPdfText(
      '연수 이수증\n성 명 : 홍길동\n과정명: 청렴교육',
      []
    );
    expect(labelHint).toEqual({ name: '홍길동', source: 'label' });

    const rosterHint = extractLocalOwnerHintFromRawPdfText(
      '귀하(시연가)는 위 과정을 이수하였음',
      ['시연나', '시연가']
    );
    expect(rosterHint).toEqual({ name: '시연가', source: 'roster' });
  });

  it('Track B 공동 안전교육 이력 대장에 기록 후 1클릭 취소(Undo)하면 학급 차시가 정확히 복원된다', () => {
    const initial = buildSampleSafetyClasses('elementary');
    const beforeDisaster = initial.map((c) => c.hoursByArea.DISASTER);

    const { event, nextClasses } = createSafetyTrainingEvent({
      date: '2026-04-16',
      title: '전교생 화재대피훈련',
      targetGrade: 'ALL',
      areaCode: 'DISASTER',
      hours: 2,
      classes: initial,
    });

    expect(event.targetClassIds.length).toBe(initial.length);
    nextClasses.forEach((c, idx) => {
      expect(c.hoursByArea.DISASTER).toBe(beforeDisaster[idx] + 2);
    });

    const reverted = revertSafetyTrainingEvent(event.id, [event], nextClasses);
    expect(reverted.nextEvents).toHaveLength(0);
    expect(reverted.reverted?.id).toBe(event.id);
    reverted.nextClasses.forEach((c, idx) => {
      expect(c.hoursByArea.DISASTER).toBe(beforeDisaster[idx]);
    });
  });

  it('다중 학년도 전환 시 2·3년 주기 유효 이수증만 자동 이월한다', () => {
    const presets = cloneDefaultLegalPresets().map((p) => {
      if (p.code === 'CPR') return { ...p, cycle: 'BIENNIAL' as const };
      if (p.code === 'PRIVACY') return { ...p, cycle: 'TRIENNIAL' as const };
      return p;
    });
    const certs: ParsedCertificate[] = [
      {
        certId: 'CERT-1',
        staffAnonId: '교직원 01',
        courseTitle: '아동학대 예방 (매년)',
        matchedCategoryCodes: ['CHILD_ABUSE'],
        durationMinutes: 60,
        completionDate: '2026-05-01',
        certificateNo: 'A1',
        issuer: '중앙교육연수원',
        ocrConfidence: 'HIGH',
      },
      {
        certId: 'CERT-2',
        staffAnonId: '교직원 01',
        courseTitle: '심폐소생술 실습 (2년주기)',
        matchedCategoryCodes: ['CPR'],
        durationMinutes: 180,
        completionDate: '2026-09-01',
        certificateNo: 'B1',
        issuer: '대한적십자사',
        ocrConfidence: 'HIGH',
      },
      {
        certId: 'CERT-3',
        staffAnonId: '교직원 01',
        courseTitle: '개인정보보호 (3년주기)',
        matchedCategoryCodes: ['PRIVACY'],
        durationMinutes: 60,
        completionDate: '2025-04-01',
        certificateNo: 'C1',
        issuer: '개인정보보호 포털',
        ocrConfidence: 'HIGH',
      },
    ];

    const carried = selectCarryOverCertificates({
      sourceCerts: certs,
      presets,
      sourceYear: 2026,
      targetYear: 2027,
      mode: 'academic_year',
    });

    expect(carried).toHaveLength(2);
    expect(carried.map((c) => c.matchedCategoryCodes[0])).toEqual(['CPR', 'PRIVACY']);
    expect(carried[0].carriedOverFromYear).toBe(2026);
    expect(carried[0].certId).toBe('CO-2027-CERT-2');
  });

  it('안내 멘트는 전체 면제자와 면제 영역을 제외하고 커스텀 템플릿과 메일머지 CSV를 정확히 생성한다', () => {
    const config: AcademicPeriodConfig = {
      schoolName: '한빛초',
      year: 2026,
      mode: 'academic_year',
      deadlineDate: '2026-12-20',
    };
    const presets = cloneDefaultLegalPresets();
    const staffMap = new LocalStaffMap([
      {
        anonId: '교직원 01',
        realName: '시연가',
        department: '교원',
        role: 'TEACHER',
        employmentStatus: 'ACTIVE',
        exemptAreaCodes: ['CPR'],
        createdAt: '2026-03-01T00:00:00Z',
      },
      {
        anonId: '교직원 02',
        realName: '박휴직',
        department: '교원',
        role: 'TEACHER',
        employmentStatus: 'EXEMPT_ALL',
        createdAt: '2026-03-01T00:00:00Z',
      },
    ]);
    const summary = aggregateStaffCompliance([], presets, 2026, 'academic_year', staffMap.getAllEntries());

    const msg = buildStaffReminderMessage(summary.rows[0], config, staffMap, true, {
      customTemplates: { politeStaffTemplate: '[{성명}] 마감:{마감일} / {미이수항목}' },
    });
    expect(msg).toContain('[시연가] 마감:12월 20일');
    expect(msg).not.toContain('심폐소생');

    const bulk = buildBulkStaffReminderText(summary.rows, config, staffMap, true);
    expect(bulk).toContain('시연가');
    expect(bulk).not.toContain('박휴직');

    const csv = buildReminderMailMergeCsv(summary.rows, config, staffMap, true);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('시연가');
    expect(csv).not.toContain('박휴직');

    // unused import guard check
    expect(getSafety51Presets('elementary').length).toBe(7);
  });
});
