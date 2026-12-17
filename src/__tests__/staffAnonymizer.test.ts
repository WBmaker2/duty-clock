import { describe, expect, it } from 'vitest';
import {
  assertZeroPiiPayload,
  extractStaffNameFromFilePath,
  LocalStaffMap,
} from '../services/privacy/staffAnonymizer';

describe('staffAnonymizer (Zero-PII 로컬 익명화 매퍼)', () => {
  it('파일명과 교직원별 폴더 경로에서 성명을 추출해 익명 ID로 매핑하고 파일명에서 실명을 제거한다', () => {
    expect(extractStaffNameFromFilePath('홍길동_아동학대.pdf')).toBe('홍길동');
    expect(extractStaffNameFromFilePath('2026_김영희-청렴교육.jpg')).toBe('김영희');
    expect(extractStaffNameFromFilePath('이수증1.pdf', '2026이수증/박민수/이수증1.pdf')).toBe('박민수');

    const map = new LocalStaffMap();
    const r1 = map.registerFromFile('홍길동_아동학대.pdf', 'CERT-001');
    const r2 = map.registerFromFile('홍길동_청렴교육.pdf', 'CERT-002');
    const r3 = map.registerFromFile('스캔01.jpg', 'CERT-003', '법정의무교육/김영희/스캔01.jpg');

    expect(r1.staffAnonId).toBe('교직원 01');
    expect(r2.staffAnonId).toBe('교직원 01'); // 동일 교직원 재사용
    expect(r3.staffAnonId).toBe('교직원 02');

    // 안전 파일명에 실명이 절대 포함되지 않음
    expect(r1.sanitizedFileName).not.toContain('홍길동');
    expect(r3.sanitizedFileName).not.toContain('김영희');
    expect(r1.sanitizedFileName).toBe('CERT-001_교직원01.pdf');

    // 내보내기 시 로컬 실명 재결합 확인
    expect(map.getExportName('교직원 01', false)).toBe('교직원 01');
    expect(map.getExportName('교직원 01', true)).toBe('홍길동');
  });

  it('API 페이로드에 등록된 교직원 실명이나 주민등록번호가 포함되면 Zero-PII 가드가 차단한다', () => {
    const map = new LocalStaffMap();
    map.getOrCreateAnonId('홍길동');
    map.getOrCreateAnonId('김영희');

    const safePayload = {
      prompt: '[CERT-001 / 소유자: 교직원 01] 이수증을 판독해줘.',
    };
    expect(assertZeroPiiPayload(safePayload, map).safe).toBe(true);

    const leakedNamePayload = {
      prompt: '홍길동 선생님의 아동학대 이수증 판독',
    };
    const nameCheck = assertZeroPiiPayload(leakedNamePayload, map);
    expect(nameCheck.safe).toBe(false);
    expect(nameCheck.leakedTokens).toContain('홍길동');

    const leakedRrnPayload = '생년월일 900101-1234567';
    const rrnCheck = assertZeroPiiPayload(leakedRrnPayload, map);
    expect(rrnCheck.safe).toBe(false);
    expect(rrnCheck.leakedTokens).toContain('900101-1234567');
  });

  it('명부 일괄 등록 시 동명이인을 부서/직종으로 구분하고 내보내기 시 부서를 병기한다', () => {
    const map = new LocalStaffMap();
    const res = map.importRosterLines(
      '성명,부서,비고\n김민지,교원(1학년)\n김민지,행정실,신규발령\n정다은,교육공무직,육아휴직'
    );
    expect(res.addedCount).toBe(3);
    expect(res.totalCount).toBe(3);

    const entries = map.getAllEntries();
    expect(entries).toHaveLength(3);
    expect(map.getExportName(entries[0].anonId, true)).toBe('김민지(교원(1학년))');
    expect(map.getExportName(entries[1].anonId, true)).toBe('김민지(행정실)');
    expect(map.getExportName(entries[2].anonId, true)).toBe('정다은');
    expect(entries[2].exemptNote).toBe('육아휴직');
  });
});
