import { describe, expect, it } from 'vitest';
import { cloneDefaultLegalPresets } from '../constants/legalTrainingPresets';
import { getSafety51Presets } from '../constants/safety51Presets';
import {
  scrubPiiFromPdfText,
  tryParseCertificateFromPdfText,
} from '../services/privacy/localPdfCertParser';
import {
  buildSnapshotJson,
  parseSnapshotJson,
} from '../services/storage/snapshotBackup';

describe('localPdfCertParser & snapshotBackup', () => {
  it('디지털 PDF 텍스트에서 주민번호·생년월일·개인번호·실명을 완전 마스킹하고 이수증을 로컬 0원으로 추출한다', () => {
    const rawPdfText = `
      연 수 이 수 증
      발급번호: NETI-2026-44551
      성명: 홍길동
      생년월일: 1988.05.12
      주민번호: 880512-1234567
      개인번호: K10293847
      과정명: 2026 교직원 아동학대 신고의무자 및 긴급복지지원 교육
      이수시간: 2시간 (120분)
      이수일자: 2026.07.22
      중앙교육연수원
    `;

    const scrubbed = scrubPiiFromPdfText(rawPdfText, ['홍길동']);
    expect(scrubbed).not.toContain('홍길동');
    expect(scrubbed).not.toContain('880512-1234567');
    expect(scrubbed).not.toContain('1988.05.12');
    expect(scrubbed).not.toContain('K10293847');

    const parsed = tryParseCertificateFromPdfText({
      certId: 'CERT-101',
      staffAnonId: '교직원 01',
      sanitizedText: scrubbed,
      presets: cloneDefaultLegalPresets(),
    });

    expect(parsed).not.toBeNull();
    expect(parsed!.recordSource).toBe('local_pdf_text');
    expect(parsed!.durationMinutes).toBe(120);
    expect(parsed!.completionDate).toBe('2026-07-22');
    expect(parsed!.certificateNo).toBe('NETI-2026-44551');
    expect(parsed!.issuer).toBe('중앙교육연수원');
    expect(parsed!.matchedCategoryCodes).toContain('CHILD_ABUSE');
    expect(parsed!.matchedCategoryCodes).toContain('WELFARE');
  });

  it('스냅샷 익명 백업(includeRealNames=false) 시 실명이 완벽히 제거되고 정상 복원된다', () => {
    const json = buildSnapshotJson({
      includeRealNames: false,
      periodConfig: {
        schoolName: '한빛초',
        year: 2026,
        mode: 'academic_year',
        deadlineDate: '2026-12-20',
        includeApprovalBox: true,
      },
      legalPresets: cloneDefaultLegalPresets(),
      staffMapping: [
        {
          anonId: '교직원 01',
          realName: '김민지',
          department: '교원',
          createdAt: '2026-03-01T00:00:00Z',
        },
      ],
      parsedCerts: [],
      safetyState: {
        schoolLevel: 'elementary',
        presets: getSafety51Presets('elementary'),
        classes: [],
        verification: null,
      },
    });

    expect(json).not.toContain('김민지');
    const restored = parseSnapshotJson(json);
    expect(restored.staffMapping[0].realName).toBe('교직원 01');
    expect(restored.periodConfig.includeApprovalBox).toBe(true);
  });
});
