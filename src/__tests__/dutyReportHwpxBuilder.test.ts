import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { cloneDefaultLegalPresets } from '../constants/legalTrainingPresets';
import { getSafety51Presets } from '../constants/safety51Presets';
import {
  aggregateSafety51,
  aggregateStaffCompliance,
} from '../services/aggregator/hoursAggregator';
import {
  buildTrackAHwpxReport,
  buildTrackBHwpxReport,
} from '../services/hwpx/dutyReportHwpxBuilder';
import { TRACK_A_CONTENT_WIDTH } from '../services/hwpx/templates/trackASectionXml';
import {
  extractClassSafetyFromHwpx,
  extractTablesFromSectionXml,
} from '../services/parsers/hwpxTableExtractor';
import { LocalStaffMap } from '../services/privacy/staffAnonymizer';
import type { AcademicPeriodConfig } from '../types/dutyClock';

const TEST_CONFIG: AcademicPeriodConfig = {
  schoolName: '한빛초등학교 <안전&연수>',
  year: 2026,
  mode: 'academic_year',
  deadlineDate: '2026-12-20',
};

/**
 * ZIP 로컬 파일 헤더 바이너리를 직접 검사하여 첫 번째 엔트리가
 * 무압축(compression method === 0) 'mimetype'인지 확인
 */
function inspectFirstZipEntry(bytes: Uint8Array): {
  fileName: string;
  compressionMethod: number;
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // PK\x03\x04
  expect(view.getUint32(0, true)).toBe(0x04034b50);
  const compressionMethod = view.getUint16(8, true);
  const fileNameLength = view.getUint16(26, true);
  const nameBytes = bytes.slice(30, 30 + fileNameLength);
  const fileName = new TextDecoder('utf-8').decode(nameBytes);
  return { fileName, compressionMethod };
}

describe('dutyReportHwpxBuilder (.hwpx ZIP/OWPML 구조 및 양방향 정합성)', () => {
  it('Track A .hwpx는 mimetype 무압축(STORE) 최우선 배치, XML 이스케이프, 표 열 너비 합계 정합성을 충족한다', async () => {
    const presets = cloneDefaultLegalPresets();
    const staffMap = new LocalStaffMap();
    const anon1 = staffMap.getOrCreateAnonId('김민지');

    const summary = aggregateStaffCompliance(
      [
        {
          certId: 'CERT-001',
          staffAnonId: anon1,
          courseTitle: '아동학대 & 긴급복지 <통합>',
          matchedCategoryCodes: ['CHILD_ABUSE', 'WELFARE'],
          durationMinutes: 120,
          completionDate: '2026-06-01',
          certificateNo: 'NETI-2026-01',
          issuer: '중앙교육연수원',
          ocrConfidence: 'HIGH',
        },
      ],
      presets,
      2026,
      'academic_year',
      [anon1]
    );

    const bytes = await buildTrackAHwpxReport({
      summary,
      presets,
      config: TEST_CONFIG,
      staffMap,
      includeRealNames: true,
    });

    // 1. 바이너리 레벨 mimetype STORE 최우선 검증
    const first = inspectFirstZipEntry(bytes);
    expect(first.fileName).toBe('mimetype');
    expect(first.compressionMethod).toBe(0); // STORE

    // 2. 필수 OWPML 패키지 파일 검증
    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file('mimetype')?.async('string')).toBe('application/hwp+zip');
    expect(zip.file('version.xml')).toBeTruthy();
    expect(zip.file('META-INF/container.xml')).toBeTruthy();
    expect(zip.file('Contents/content.hpf')).toBeTruthy();
    expect(zip.file('Contents/header.xml')).toBeTruthy();

    const section0 = await zip.file('Contents/section0.xml')!.async('string');
    // XML 특수문자 이스케이프 확인
    expect(section0).toContain('&lt;안전&amp;연수&gt;');
    expect(section0).toContain('김민지');

    // 3. 매트릭스 표(id="103") 첫 번째 행의 셀 너비 합계가 정확히 본문 폭(72850)과 일치하는지 검증
    const tbl103Match = section0.match(/<hp:tbl id="103"[\s\S]*?<hp:tr>([\s\S]*?)<\/hp:tr>/);
    expect(tbl103Match).toBeTruthy();
    const cellWidths = [...tbl103Match![1].matchAll(/<hp:cellSz width="(\d+)"/g)].map((m) =>
      Number(m[1])
    );
    const widthSum = cellWidths.reduce((a, b) => a + b, 0);
    expect(widthSum).toBe(TRACK_A_CONTENT_WIDTH);
  });

  it('Track B .hwpx 생성 후 hwpxTableExtractor로 다시 읽으면 학급별 7대 안전교육 시수가 정확히 복원된다', async () => {
    const presets = getSafety51Presets('elementary');
    const summary = aggregateSafety51(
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
        {
          classId: '3학년 2반',
          grade: 3,
          classNo: 2,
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
      presets
    );

    const bytes = await buildTrackBHwpxReport({
      summary,
      presets,
      schoolLevel: 'elementary',
      config: TEST_CONFIG,
      verification: null,
    });

    const first = inspectFirstZipEntry(bytes);
    expect(first.fileName).toBe('mimetype');
    expect(first.compressionMethod).toBe(0);

    // 양방향 .hwpx 파서 라운드트립 검증
    const extracted = await extractClassSafetyFromHwpx(bytes);
    expect(extracted.classes).toHaveLength(2);
    expect(extracted.classes[0].classId).toBe('2학년 1반');
    expect(extracted.classes[0].hoursByArea.OCCUPATION).toBe(1);
    expect(extracted.classes[0].hoursByArea.LIFE).toBe(14);
    expect(extracted.classes[1].classId).toBe('3학년 2반');
    expect(extracted.classes[1].hoursByArea.OCCUPATION).toBe(2);
  });

  it('HWPX 헤더 셀 줄바꿈이 복수 <hp:p>로 분리되고, 결재란 옵션 및 병합 셀(colSpan/rowSpan) 표 파싱이 정확히 동작한다', async () => {
    const presets = cloneDefaultLegalPresets();
    const staffMap = new LocalStaffMap();
    const anon1 = staffMap.getOrCreateAnonId('홍길동', '교원', '신규');
    const summary = aggregateStaffCompliance([], presets, 2026, 'academic_year', [anon1]);

    const bytes = await buildTrackAHwpxReport({
      summary,
      presets,
      config: { ...TEST_CONFIG, includeApprovalBox: true },
      staffMap,
      includeRealNames: true,
    });

    const zip = await JSZip.loadAsync(bytes);
    const section0 = await zip.file('Contents/section0.xml')!.async('string');
    // 결재란 포함 확인
    expect(section0).toContain('<hp:t>결재</hp:t>');
    expect(section0).toContain('<hp:t>교장</hp:t>');
    // 셀 헤더의 줄바꿈이 <hp:t> 내부 리터럴 \n 없이 별도 <hp:p>로 분리되었는지 확인
    expect(section0).not.toMatch(/<hp:t>[^<]*\n[^<]*<\/hp:t>/);

    // 2단 병합 헤더(rowSpan=2 학급 열 + colSpan=3 상위 그룹) HWPX 표 파싱 검증
    const mergedSectionXml = `
      <hs:sec>
        <hp:tbl id="1">
          <hp:tr>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>학급</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="0" rowAddr="0"/><hp:cellSpan colSpan="1" rowSpan="2"/></hp:tc>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>안전교육 7대 표준안</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="1" rowAddr="0"/><hp:cellSpan colSpan="3" rowSpan="1"/></hp:tc>
          </hp:tr>
          <hp:tr>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>생활안전</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="1" rowAddr="1"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>교통안전</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="2" rowAddr="1"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>응급처치</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="3" rowAddr="1"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
          </hp:tr>
          <hp:tr>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>1학년 3반</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="0" rowAddr="2"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>12차시</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="1" rowAddr="2"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>11차시</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="2" rowAddr="2"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
            <hp:tc><hp:subList><hp:p><hp:run><hp:t>2차시</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="3" rowAddr="2"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>
          </hp:tr>
        </hp:tbl>
      </hs:sec>
    `;

    const grid = extractTablesFromSectionXml(mergedSectionXml);
    expect(grid).toHaveLength(1);
    expect(grid[0][1][0]).toBe('학급');
    expect(grid[0][1][1]).toBe('생활안전');
    expect(grid[0][2][0]).toBe('1학년 3반');
    expect(grid[0][2][3]).toBe('2차시');

    // JSZip으로 래핑하여 extractClassSafetyFromHwpx까지 종단 검증
    const mockZip = new JSZip();
    mockZip.file('Contents/section0.xml', mergedSectionXml);
    const mockBytes = await mockZip.generateAsync({ type: 'uint8array' });
    const parsed = await extractClassSafetyFromHwpx(mockBytes);
    expect(parsed.classes).toHaveLength(1);
    expect(parsed.classes[0].classId).toBe('1학년 3반');
    expect(parsed.classes[0].hoursByArea.LIFE).toBe(12);
    expect(parsed.classes[0].hoursByArea.TRAFFIC).toBe(11);
    expect(parsed.classes[0].hoursByArea.FIRST_AID).toBe(2);
  });
});
