import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  TrackAAggregationSummary,
} from '../../../types/dutyClock';
import type { LocalStaffMap } from '../../privacy/staffAnonymizer';
import { formatHoursShort } from '../../aggregator/hoursAggregator';
import { escapeXml } from '../xmlEscape';

// A4 가로 (297mm × 210mm) — 1mm ≈ 283.465 HWPUNIT
const PAGE_WIDTH = 84188;
const PAGE_HEIGHT = 59528;
const MARGIN_LR = 5669; // 20mm
const MARGIN_TOP = 5669; // 20mm
const MARGIN_BOTTOM = 4252; // 15mm
export const TRACK_A_CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LR * 2; // 72850

interface TableCellSpec {
  text: string;
  borderFillId?: 2 | 3 | 4 | 5;
  charPrId?: 0 | 3 | 4;
  paraPrId?: 0 | 1 | 2;
}

function buildParagraphXml(text: string, paraPrId = 0, charPrId = 0): string {
  return `  <hp:p id="0" paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="${charPrId}"><hp:t>${escapeXml(text)}</hp:t></hp:run>
  </hp:p>`;
}

function buildCellParagraphsXml(text: string, paraPrId: number, charPrId: number): string {
  const lines = text.split('\n');
  return lines
    .map(
      (line) => `            <hp:p id="0" paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${charPrId}"><hp:t>${escapeXml(line)}</hp:t></hp:run>
            </hp:p>`
    )
    .join('\n');
}

export function buildApprovalBoxTableXml(tableId: number, totalWidth: number): string {
  // 우측 정렬 느낌의 결재란(담당·부장·교감·교장) 공문 표
  const colWidths = distributeColumnWidths(totalWidth, [4.6, 0.7, 1.15, 1.15, 1.15, 1.15]);
  const rows: TableCellSpec[][] = [
    [
      { text: '', borderFillId: 2, paraPrId: 0 },
      { text: '결재', borderFillId: 3, charPrId: 3, paraPrId: 1 },
      { text: '담당', borderFillId: 3, charPrId: 3, paraPrId: 1 },
      { text: '부장', borderFillId: 3, charPrId: 3, paraPrId: 1 },
      { text: '교감', borderFillId: 3, charPrId: 3, paraPrId: 1 },
      { text: '교장', borderFillId: 3, charPrId: 3, paraPrId: 1 },
    ],
    [
      { text: '※ 본 집계표는 DutyClock 결정론적 검산기로 자동 생성되었습니다.', borderFillId: 2, paraPrId: 0 },
      { text: '서명', borderFillId: 3, charPrId: 3, paraPrId: 1 },
      { text: '', borderFillId: 2, paraPrId: 1 },
      { text: '', borderFillId: 2, paraPrId: 1 },
      { text: '', borderFillId: 2, paraPrId: 1 },
      { text: '', borderFillId: 2, paraPrId: 1 },
    ],
  ];
  return buildTableXml(tableId, colWidths, rows);
}
export function distributeColumnWidths(totalWidth: number, ratios: number[]): number[] {
  const ratioSum = ratios.reduce((a, b) => a + b, 0);
  const widths = ratios.map((r) => Math.floor((totalWidth * r) / ratioSum));
  const used = widths.reduce((a, b) => a + b, 0);
  if (widths.length > 0) {
    widths[widths.length - 1] += totalWidth - used;
  }
  return widths;
}

function buildTableXml(
  tableId: number,
  colWidths: number[],
  rows: TableCellSpec[][]
): string {
  const rowCnt = rows.length;
  const colCnt = colWidths.length;
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  const rowHeight = 2200;

  const trXml = rows
    .map((cells, rowIdx) => {
      const tcXml = cells
        .map((cell, colIdx) => {
          const w = colWidths[colIdx] ?? 5000;
          const bf = cell.borderFillId ?? (rowIdx === 0 ? 3 : 2);
          const cp = cell.charPrId ?? (rowIdx === 0 ? 3 : 0);
          const pp = cell.paraPrId ?? 1;
          return `        <hp:tc name="" header="${rowIdx === 0 ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
${buildCellParagraphsXml(cell.text, pp, cp)}
          </hp:subList>
          <hp:cellAddr colAddr="${colIdx}" rowAddr="${rowIdx}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${w}" height="${rowHeight}"/>
          <hp:cellMargin left="141" right="141" top="85" bottom="85"/>
        </hp:tc>`;
        })
        .join('\n');
      return `      <hp:tr>\n${tcXml}\n      </hp:tr>`;
    })
    .join('\n');

  return `  <hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:tbl id="${tableId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
        <hp:sz width="${totalWidth}" widthRelTo="ABSOLUTE" height="${rowCnt * rowHeight}" heightRelTo="ABSOLUTE" protect="0"/>
        <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
        <hp:outMargin left="0" right="0" top="141" bottom="283"/>
        <hp:inMargin left="141" right="141" top="85" bottom="85"/>
${trXml}
      </hp:tbl>
    </hp:run>
  </hp:p>`;
}

export function buildTrackASectionXml(params: {
  summary: TrackAAggregationSummary;
  presets: LegalTrainingPreset[];
  config: AcademicPeriodConfig;
  staffMap: LocalStaffMap;
  includeRealNames: boolean;
  generatedDateText: string;
}): string {
  const { summary, presets, config, staffMap, includeRealNames, generatedDateText } = params;
  const activePresets = presets.filter((p) => p.enabled);

  // 1. 요약 KPI 표
  const kpiColWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, [1, 1, 1, 1]);
  const kpiRows: TableCellSpec[][] = [
    [
      { text: '대상 교직원 수' },
      { text: '전 영역 이수 완료' },
      { text: '전체 항목 달성률' },
      { text: '미이수·진행중 인원' },
    ],
    [
      { text: `${summary.totalStaffCount}명` },
      { text: `${summary.fullyCompliantStaffCount}명`, borderFillId: 5 },
      { text: `${summary.overallCompletionRate}%`, charPrId: 3 },
      {
        text: `${summary.totalStaffCount - summary.fullyCompliantStaffCount}명`,
        borderFillId: summary.totalStaffCount - summary.fullyCompliantStaffCount > 0 ? 4 : 5,
        charPrId: summary.totalStaffCount - summary.fullyCompliantStaffCount > 0 ? 4 : 0,
      },
    ],
  ];

  // 2. 영역별 이수 현황 표
  const areaColWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, [3.2, 1.2, 1.1, 1.1, 1.1, 1.3]);
  const areaRows: TableCellSpec[][] = [
    [
      { text: '법정의무교육 영역' },
      { text: '필수 기준' },
      { text: '이수 완료' },
      { text: '진행 중' },
      { text: '미이수' },
      { text: '달성률' },
    ],
    ...activePresets.map((p): TableCellSpec[] => {
      const st = summary.areaStats[p.code];
      const rate = st?.completionRate ?? 0;
      return [
        { text: p.name, paraPrId: 0 },
        { text: `${p.requiredHours}시간` },
        { text: `${st?.completedStaff ?? 0}명`, borderFillId: 5 },
        { text: `${st?.inProgressStaff ?? 0}명` },
        {
          text: `${st?.missingStaff ?? 0}명`,
          borderFillId: (st?.missingStaff ?? 0) > 0 ? 4 : 2,
          charPrId: (st?.missingStaff ?? 0) > 0 ? 4 : 0,
        },
        { text: `${rate}%`, charPrId: 3 },
      ];
    }),
  ];

  // 3. 교직원별 이수 매트릭스 표 (부서/비고 포함)
  const hasNotes = summary.rows.some((r) => Boolean(staffMap.getEntry(r.staffAnonId)?.exemptNote));
  const matrixRatios = hasNotes
    ? [1.8, ...activePresets.map(() => 1.0), 1.0, 1.3]
    : [1.8, ...activePresets.map(() => 1.0), 1.1];
  const matrixColWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, matrixRatios);
  const matrixHeader: TableCellSpec[] = [
    { text: includeRealNames ? '성명' : '교직원 ID' },
    ...activePresets.map((p) => ({ text: `${p.shortName}\n(${p.requiredHours}h)` })),
    { text: '달성률' },
    ...(hasNotes ? [{ text: '비고' }] : []),
  ];

  const matrixBody: TableCellSpec[][] = summary.rows.map((row) => {
    const label = staffMap.getExportName(row.staffAnonId, includeRealNames);
    const entry = staffMap.getEntry(row.staffAnonId);
    const cells: TableCellSpec[] = [{ text: label, charPrId: 3 }];
    for (const p of activePresets) {
      const prog = row.areaMap[p.code];
      if (prog?.status === 'EXEMPT') {
        cells.push({ text: '면제', borderFillId: 2 });
      } else if (!prog || prog.status === 'MISSING') {
        cells.push({ text: '미이수', borderFillId: 4, charPrId: 4 });
      } else if (prog.status === 'IN_PROGRESS') {
        cells.push({
          text: `${formatHoursShort(prog.completedMinutes)}/${p.requiredHours}h`,
          borderFillId: 4,
          charPrId: 4,
        });
      } else {
        cells.push({
          text: `완료(${formatHoursShort(prog.completedMinutes)})`,
          borderFillId: 5,
        });
      }
    }
    cells.push({
      text: row.isExemptAll ? '면제' : `${row.completionRate}%`,
      borderFillId: row.isExemptAll ? 2 : row.isFullyCompliant ? 5 : 4,
      charPrId: row.isExemptAll ? 0 : row.isFullyCompliant ? 3 : 4,
    });
    if (hasNotes) {
      cells.push({ text: entry?.exemptNote ?? '-', paraPrId: 0 });
    }
    return cells;
  });

  const periodLabel =
    config.mode === 'academic_year'
      ? `${config.year}학년도 (${config.year}.03.01. ~ ${config.year + 1}.02.28.)`
      : `${config.year}년 (${config.year}.01.01. ~ ${config.year}.12.31.)`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">
  <hp:p id="0" paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="1">
      <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>
        <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
        <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
        <hp:pagePr landscape="WIDELY" width="${PAGE_WIDTH}" height="${PAGE_HEIGHT}" gutterType="LEFT_ONLY">
          <hp:margin header="2835" footer="2835" gutter="0" left="${MARGIN_LR}" right="${MARGIN_LR}" top="${MARGIN_TOP}" bottom="${MARGIN_BOTTOM}"/>
        </hp:pagePr>
      </hp:secPr>
      <hp:t>${escapeXml(`${config.schoolName} ${config.year}학년도 교직원 법정의무교육 이수 실적 집계표`)}</hp:t>
    </hp:run>
  </hp:p>
${buildParagraphXml(`집계 기간: ${periodLabel}  |  작성일: ${generatedDateText}  |  표기 기준: ${includeRealNames ? '실명 표기(내부 보고용)' : '익명 ID 표기(Zero-PII)'}`, 2, 0)}
${config.includeApprovalBox ? buildApprovalBoxTableXml(100, TRACK_A_CONTENT_WIDTH) : ''}
${buildParagraphXml('1. 법정의무교육 이수 총괄 현황', 0, 2)}
${buildTableXml(101, kpiColWidths, kpiRows)}
${buildParagraphXml('2. 법정 영역별 이수 현황', 0, 2)}
${buildTableXml(102, areaColWidths, areaRows)}
${buildParagraphXml('3. 교직원별 법정의무교육 이수 매트릭스', 0, 2)}
${buildTableXml(103, matrixColWidths, [matrixHeader, ...matrixBody])}
${buildParagraphXml(`※ 유효 기간 외 이수증(${summary.outOfPeriodCount}건), 중복 제출(${summary.duplicateCount}건) 및 전체 면제 대상자(${summary.exemptAllStaffCount ?? 0}명)는 집계 모수에서 자동 제외되었습니다.  끝.`, 0, 0)}
</hs:sec>`;
}
