import { SAFETY_7_ORDER, SCHOOL_LEVEL_LABELS } from '../../../constants/safety51Presets';
import type {
  AcademicPeriodConfig,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  TrackBAggregationSummary,
  TrackBVerificationResult,
} from '../../../types/dutyClock';
import { escapeXml } from '../xmlEscape';
import {
  buildApprovalBoxTableXml,
  distributeColumnWidths,
  TRACK_A_CONTENT_WIDTH,
} from './trackASectionXml';

const PAGE_WIDTH = 84188;
const PAGE_HEIGHT = 59528;
const MARGIN_LR = 5669;
const MARGIN_TOP = 5669;
const MARGIN_BOTTOM = 4252;
export const TRACK_B_CONTENT_WIDTH = TRACK_A_CONTENT_WIDTH; // 72850

interface CellSpec {
  text: string;
  borderFillId?: 2 | 3 | 4 | 5;
  charPrId?: 0 | 3 | 4;
  paraPrId?: 0 | 1 | 2;
}

function pXml(text: string, paraPrId = 0, charPrId = 0): string {
  return `  <hp:p id="0" paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="${charPrId}"><hp:t>${escapeXml(text)}</hp:t></hp:run>
  </hp:p>`;
}

function tblXml(tableId: number, colWidths: number[], rows: CellSpec[][]): string {
  const rowCnt = rows.length;
  const colCnt = colWidths.length;
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  const rowHeight = 2200;

  const trs = rows
    .map((cells, rIdx) => {
      const tcs = cells
        .map((cell, cIdx) => {
          const w = colWidths[cIdx] ?? 5000;
          const bf = cell.borderFillId ?? (rIdx === 0 ? 3 : 2);
          const cp = cell.charPrId ?? (rIdx === 0 ? 3 : 0);
          const pp = cell.paraPrId ?? 1;
          const lineParagraphs = cell.text
            .split('\n')
            .map(
              (line) => `            <hp:p id="0" paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${cp}"><hp:t>${escapeXml(line)}</hp:t></hp:run>
            </hp:p>`
            )
            .join('\n');
          return `        <hp:tc name="" header="${rIdx === 0 ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
${lineParagraphs}
          </hp:subList>
          <hp:cellAddr colAddr="${cIdx}" rowAddr="${rIdx}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${w}" height="${rowHeight}"/>
          <hp:cellMargin left="141" right="141" top="85" bottom="85"/>
        </hp:tc>`;
        })
        .join('\n');
      return `      <hp:tr>\n${tcs}\n      </hp:tr>`;
    })
    .join('\n');

  return `  <hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:tbl id="${tableId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
        <hp:sz width="${totalWidth}" widthRelTo="ABSOLUTE" height="${rowCnt * rowHeight}" heightRelTo="ABSOLUTE" protect="0"/>
        <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
        <hp:outMargin left="0" right="0" top="141" bottom="283"/>
        <hp:inMargin left="141" right="141" top="85" bottom="85"/>
${trs}
      </hp:tbl>
    </hp:run>
  </hp:p>`;
}

export function buildTrackBSectionXml(params: {
  summary: TrackBAggregationSummary;
  presets: SafetyArea7Preset[];
  schoolLevel: SchoolLevel;
  config: AcademicPeriodConfig;
  verification: TrackBVerificationResult | null;
  events?: SafetyTrainingEvent[];
  generatedDateText: string;
}): string {
  const { summary, presets, schoolLevel, config, verification, events, generatedDateText } = params;
  const presetMap = new Map(presets.map((p) => [p.code, p]));
  const totalReq = presets.reduce((acc, p) => acc + p.requiredHours, 0);

  // 1. 요약 표
  const kpiWidths = distributeColumnWidths(TRACK_B_CONTENT_WIDTH, [1, 1, 1, 1]);
  const kpiRows: CellSpec[][] = [
    [
      { text: '전체 학급 수' },
      { text: '7대 영역 충족 학급' },
      { text: '시수 미달 학급' },
      { text: '기준 충족률' },
    ],
    [
      { text: `${summary.totalClassCount}학급` },
      { text: `${summary.compliantClassCount}학급`, borderFillId: 5 },
      {
        text: `${summary.deficitClassCount}학급`,
        borderFillId: summary.deficitClassCount > 0 ? 4 : 5,
        charPrId: summary.deficitClassCount > 0 ? 4 : 0,
      },
      { text: `${summary.overallComplianceRate}%`, charPrId: 3 },
    ],
  ];

  // 2. 학급 × 7대 안전교육 실적표
  const matrixWidths = distributeColumnWidths(
    TRACK_B_CONTENT_WIDTH,
    [1.4, 1, 1, 1.1, 1.1, 1, 1, 1, 1.1, 1.5]
  );

  const matrixHeader: CellSpec[] = [
    { text: '학급' },
    ...SAFETY_7_ORDER.map((code) => {
      const p = presetMap.get(code)!;
      return { text: `${p.shortName}\n(${p.requiredHours}차시)` };
    }),
    { text: `합계\n(${totalReq}차시)` },
    { text: '판정' },
  ];

  const matrixBody: CellSpec[][] = summary.rows.map((row) => {
    const cells: CellSpec[] = [{ text: row.classId, charPrId: 3 }];
    for (const code of SAFETY_7_ORDER) {
      const st = row.areas[code];
      if (st.deficitHours > 0) {
        cells.push({
          text: `${st.completedHours} (-${st.deficitHours})`,
          borderFillId: 4,
          charPrId: 4,
        });
      } else {
        cells.push({
          text: `${st.completedHours}`,
          borderFillId: 5,
        });
      }
    }
    cells.push({ text: `${row.totalCompletedHours}차시`, charPrId: 3 });
    cells.push({
      text: row.isCompliant ? '충족' : `미달(-${row.totalDeficitHours}차시)`,
      borderFillId: row.isCompliant ? 5 : 4,
      charPrId: row.isCompliant ? 3 : 4,
    });
    return cells;
  });

  // 3. 미달 학급 보충 계획 표
  const planWidths = distributeColumnWidths(TRACK_B_CONTENT_WIDTH, [1.5, 1.8, 0.9, 3.6, 2.2]);
  const planRows: CellSpec[][] = [
    [
      { text: '부족 안전영역' },
      { text: '대상 학급' },
      { text: '보충 차시' },
      { text: '추천 보충 수업 주제 및 주요 활동' },
      { text: '준비물 / 참고자료' },
    ],
  ];

  if (verification && verification.recommendations.length > 0) {
    for (const rec of verification.recommendations) {
      const lessonSummary = rec.lessons
        .map((l) => `[${l.sessionNo}차시] ${l.title} - ${l.mainActivity}`)
        .join(' / ');
      const materials = rec.lessons.map((l) => l.materials).join(', ');
      planRows.push([
        { text: rec.areaName, borderFillId: 4, charPrId: 4 },
        { text: rec.targetClasses.join(', '), paraPrId: 0 },
        { text: `${rec.neededHours}차시` },
        { text: lessonSummary, paraPrId: 0 },
        { text: materials, paraPrId: 0 },
      ]);
    }
  } else if (summary.deficitClassCount === 0) {
    planRows.push([
      { text: '해당 없음' },
      { text: '전 학급 기준 충족' },
      { text: '0차시' },
      { text: '모든 학급이 7대 표준안 51차시 영역별 기준을 충족하였습니다.', paraPrId: 0 },
      { text: '-' },
    ]);
  } else {
    for (const code of SAFETY_7_ORDER) {
      const st = summary.areaDeficitSummary[code];
      if (st.deficitClassCount === 0) continue;
      const targetClasses = summary.rows
        .filter((r) => r.deficitAreaCodes.includes(code))
        .map((r) => r.classId);
      planRows.push([
        { text: st.name, borderFillId: 4, charPrId: 4 },
        { text: targetClasses.join(', '), paraPrId: 0 },
        { text: `${st.maxDeficitHours}차시` },
        { text: `${st.name} 영역 학교안전정보센터 표준안 보충 지도 예정`, paraPrId: 0 },
        { text: '학교안전정보센터 표준 교안' },
      ]);
    }
  }

  // 4. 학교 공동 안전교육 실시 내역 (이력 대장)
  const eventWidths = distributeColumnWidths(TRACK_B_CONTENT_WIDTH, [1.2, 2.8, 1.1, 1.6, 0.9, 1.8]);
  const eventRows: CellSpec[][] =
    events && events.length > 0
      ? [
          [
            { text: '실시 일자' },
            { text: '공동 안전교육 활동명' },
            { text: '대상 학년' },
            { text: '안전 영역' },
            { text: '차시' },
            { text: '비고' },
          ],
          ...events.map((ev): CellSpec[] => [
            { text: ev.date },
            { text: ev.title, paraPrId: 0 },
            { text: ev.targetGrade === 'ALL' ? '전 학년' : `${ev.targetGrade}학년` },
            { text: presetMap.get(ev.areaCode)?.shortName ?? ev.areaCode },
            { text: `${ev.hours}차시` },
            { text: ev.memo ?? `${ev.targetClassIds.length}학급 반영`, paraPrId: 0 },
          ]),
        ]
      : [];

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
      <hp:t>${escapeXml(`${config.schoolName} ${config.year}학년도 학생 안전교육 7대 표준안(51차시) 실적 집계표`)}</hp:t>
    </hp:run>
  </hp:p>
${pXml(`학교급 기준: ${SCHOOL_LEVEL_LABELS[schoolLevel]}  |  작성일: ${generatedDateText}`, 2, 0)}
${config.includeApprovalBox ? buildApprovalBoxTableXml(200, TRACK_B_CONTENT_WIDTH) : ''}
${pXml('1. 학생 안전교육(51차시) 이수 총괄 현황', 0, 2)}
${tblXml(201, kpiWidths, kpiRows)}
${pXml('2. 학급별 7대 안전교육 영역 이수 실적표 (영역별 개별 충족 기준)', 0, 2)}
${tblXml(202, matrixWidths, [matrixHeader, ...matrixBody])}
${pXml('3. 미달 학급 보충 교육 계획', 0, 2)}
${tblXml(203, planWidths, planRows)}
${eventRows.length > 0 ? `${pXml('4. 학교 공동 안전교육 실시 내역 (증빙 대장)', 0, 2)}\n${tblXml(204, eventWidths, eventRows)}` : ''}
${pXml('※ 총 이수 차시가 51차시 이상이라도 7대 영역 중 1개 영역 이상 기준 시수 미달 시 교육청 점검 기준에 따라 미달로 판정합니다.  끝.', 0, 0)}
</hs:sec>`;
}
