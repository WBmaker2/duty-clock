import { SAFETY_7_ORDER, SCHOOL_LEVEL_LABELS } from '../../../constants/safety51Presets';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  TrackAAggregationSummary,
  TrackBAggregationSummary,
  TrackBVerificationResult,
} from '../../../types/dutyClock';
import { formatHoursShort } from '../../aggregator/hoursAggregator';
import type { LocalStaffMap } from '../../privacy/staffAnonymizer';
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

interface CellSpec {
  text: string;
  borderFillId?: 2 | 3 | 4 | 5;
  charPrId?: 0 | 3 | 4;
  paraPrId?: 0 | 1 | 2;
}

function pXml(text: string, paraPrId = 0, charPrId = 0, pageBreak = 0): string {
  return `  <hp:p id="0" paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="${pageBreak}" columnBreak="0" merged="0">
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
          const paras = cell.text
            .split('\n')
            .map(
              (line) => `            <hp:p id="0" paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${cp}"><hp:t>${escapeXml(line)}</hp:t></hp:run>
            </hp:p>`
            )
            .join('\n');
          return `        <hp:tc name="" header="${rIdx === 0 ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
${paras}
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

/**
 * 직종/부서별 소계 표 데이터 생성
 */
function buildDeptSummaryRows(
  summary: TrackAAggregationSummary,
  staffMap: LocalStaffMap
): CellSpec[][] | null {
  const deptMap = new Map<string, { total: number; compliant: number }>();
  for (const row of summary.rows) {
    if (row.isExemptAll) continue;
    const dept = staffMap.getEntry(row.staffAnonId)?.department?.trim();
    if (!dept) continue;
    const cur = deptMap.get(dept) ?? { total: 0, compliant: 0 };
    cur.total += 1;
    if (row.isFullyCompliant) cur.compliant += 1;
    deptMap.set(dept, cur);
  }
  if (deptMap.size === 0) return null;

  const rows: CellSpec[][] = [
    [
      { text: '부서 / 직종' },
      { text: '대상 인원' },
      { text: '전 영역 완료' },
      { text: '미이수·진행중' },
      { text: '완료율' },
    ],
  ];

  for (const [dept, st] of deptMap.entries()) {
    const missing = st.total - st.compliant;
    const rate = Math.round((st.compliant / st.total) * 100);
    rows.push([
      { text: dept, paraPrId: 0, charPrId: 3 },
      { text: `${st.total}명` },
      { text: `${st.compliant}명`, borderFillId: 5 },
      {
        text: `${missing}명`,
        borderFillId: missing > 0 ? 4 : 2,
        charPrId: missing > 0 ? 4 : 0,
      },
      { text: `${rate}%`, charPrId: 3 },
    ]);
  }
  return rows;
}

/**
 * Track A + Track B 통합 학교 안전·법정연수 종합 보고서 OWPML section0.xml
 */
export function buildCombinedSectionXml(params: {
  trackASummary: TrackAAggregationSummary;
  legalPresets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
  includeRealNames: boolean;
  trackBSummary: TrackBAggregationSummary;
  safetyPresets: SafetyArea7Preset[];
  schoolLevel: SchoolLevel;
  verification: TrackBVerificationResult | null;
  events?: SafetyTrainingEvent[];
  config: AcademicPeriodConfig;
  generatedDateText: string;
}): string {
  const {
    trackASummary,
    legalPresets,
    staffMap,
    includeRealNames,
    trackBSummary,
    safetyPresets,
    schoolLevel,
    verification,
    events,
    config,
    generatedDateText,
  } = params;

  const activeLegal = legalPresets.filter((p) => p.enabled);
  const safetyPresetMap = new Map(safetyPresets.map((p) => [p.code, p]));
  const totalSafetyReq = Object.values(trackBSummary.areaDeficitSummary).reduce(
    (s, a) => s + a.requiredHours,
    0
  );

  // 종합 요약 KPI 표
  const execWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, [1.3, 1.3, 1.3, 1.3]);
  const execRows: CellSpec[][] = [
    [
      { text: '교직원 법정연수 완료' },
      { text: '교직원 항목 달성률' },
      { text: '학생 51차시 충족 학급' },
      { text: '학생 51차시 충족률' },
    ],
    [
      {
        text: `${trackASummary.fullyCompliantStaffCount} / ${trackASummary.totalStaffCount}명`,
        borderFillId: 5,
      },
      { text: `${trackASummary.overallCompletionRate}%`, charPrId: 3 },
      {
        text: `${trackBSummary.compliantClassCount} / ${trackBSummary.totalClassCount}학급`,
        borderFillId: trackBSummary.deficitClassCount > 0 ? 4 : 5,
      },
      { text: `${trackBSummary.overallComplianceRate}%`, charPrId: 3 },
    ],
  ];

  // Track A 부서/직종별 소계 표
  const deptRows = buildDeptSummaryRows(trackASummary, staffMap);
  const deptWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, [2.4, 1.1, 1.1, 1.2, 1.2]);

  // Track A 매트릭스
  const hasNotes = trackASummary.rows.some((r) => Boolean(staffMap.getEntry(r.staffAnonId)?.exemptNote));
  const aMatrixWidths = distributeColumnWidths(
    TRACK_A_CONTENT_WIDTH,
    hasNotes
      ? [1.8, ...activeLegal.map(() => 1.0), 1.0, 1.3]
      : [1.8, ...activeLegal.map(() => 1.0), 1.1]
  );
  const aHeader: CellSpec[] = [
    { text: includeRealNames ? '성명' : '교직원 ID' },
    ...activeLegal.map((p) => ({ text: `${p.shortName}\n(${p.requiredHours}h)` })),
    { text: '달성률' },
    ...(hasNotes ? [{ text: '비고' }] : []),
  ];
  const aBody: CellSpec[][] = trackASummary.rows.map((row) => {
    const entry = staffMap.getEntry(row.staffAnonId);
    const cells: CellSpec[] = [
      { text: staffMap.getExportName(row.staffAnonId, includeRealNames), charPrId: 3 },
    ];
    for (const p of activeLegal) {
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
        cells.push({ text: `완료(${formatHoursShort(prog.completedMinutes)})`, borderFillId: 5 });
      }
    }
    cells.push({
      text: row.isExemptAll ? '면제' : `${row.completionRate}%`,
      borderFillId: row.isExemptAll ? 2 : row.isFullyCompliant ? 5 : 4,
      charPrId: row.isExemptAll ? 0 : row.isFullyCompliant ? 3 : 4,
    });
    if (hasNotes) cells.push({ text: entry?.exemptNote ?? '-', paraPrId: 0 });
    return cells;
  });

  // Track B 매트릭스
  const bMatrixWidths = distributeColumnWidths(
    TRACK_A_CONTENT_WIDTH,
    [1.4, 1, 1, 1.1, 1.1, 1, 1, 1, 1.1, 1.5]
  );
  const bHeader: CellSpec[] = [
    { text: '학급' },
    ...SAFETY_7_ORDER.map((code) => {
      const p = safetyPresetMap.get(code)!;
      const req = trackBSummary.areaDeficitSummary[code]?.requiredHours ?? p.requiredHours;
      return { text: `${p.shortName}\n(${req}차시)` };
    }),
    { text: `합계\n(${totalSafetyReq}차시)` },
    { text: '판정' },
  ];
  const bBody: CellSpec[][] = trackBSummary.rows.map((row) => {
    const cells: CellSpec[] = [{ text: row.classId, charPrId: 3 }];
    for (const code of SAFETY_7_ORDER) {
      const st = row.areas[code];
      if (st.deficitHours > 0) {
        cells.push({ text: `${st.completedHours} (-${st.deficitHours})`, borderFillId: 4, charPrId: 4 });
      } else {
        cells.push({ text: `${st.completedHours}`, borderFillId: 5 });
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

  // Track B 보충 계획
  const planWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, [1.5, 1.8, 0.9, 3.6, 2.2]);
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
      planRows.push([
        { text: rec.areaName, borderFillId: 4, charPrId: 4 },
        { text: rec.targetClasses.join(', '), paraPrId: 0 },
        { text: `${rec.neededHours}차시` },
        {
          text: rec.lessons.map((l) => `[${l.sessionNo}차시] ${l.title}`).join(' / '),
          paraPrId: 0,
        },
        { text: rec.lessons.map((l) => l.materials).join(', '), paraPrId: 0 },
      ]);
    }
  } else if (trackBSummary.deficitClassCount === 0) {
    planRows.push([
      { text: '해당 없음' },
      { text: '전 학급 기준 충족' },
      { text: '0차시' },
      { text: '모든 학급이 7대 표준안 영역별 기준을 충족하였습니다.', paraPrId: 0 },
      { text: '-' },
    ]);
  } else {
    for (const code of SAFETY_7_ORDER) {
      const st = trackBSummary.areaDeficitSummary[code];
      if (st.deficitClassCount === 0) continue;
      const targets = trackBSummary.rows
        .filter((r) => r.deficitAreaCodes.includes(code))
        .map((r) => r.classId);
      planRows.push([
        { text: st.name, borderFillId: 4, charPrId: 4 },
        { text: targets.join(', '), paraPrId: 0 },
        { text: `${st.maxDeficitHours}차시` },
        { text: `${st.name} 영역 학교안전정보센터 표준 보충안 지도 예정`, paraPrId: 0 },
        { text: '학교안전정보센터(schoolsafe.kr)' },
      ]);
    }
  }

  const eventWidths = distributeColumnWidths(TRACK_A_CONTENT_WIDTH, [1.2, 2.8, 1.1, 1.6, 0.9, 1.8]);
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
            { text: safetyPresetMap.get(ev.areaCode)?.shortName ?? ev.areaCode },
            { text: `${ev.hours}차시` },
            { text: ev.memo ?? `${ev.targetClassIds.length}학급 반영`, paraPrId: 0 },
          ]),
        ]
      : [];

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2011/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">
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
      <hp:t>${escapeXml(`${config.schoolName} ${config.year}학년도 법정의무교육 및 학생 안전교육(51차시) 종합 보고서`)}</hp:t>
    </hp:run>
  </hp:p>
${pXml(`학교급 기준: ${SCHOOL_LEVEL_LABELS[schoolLevel]}  |  작성일: ${generatedDateText}  |  표기: ${includeRealNames ? '실명(내부보고)' : '익명(Zero-PII)'}`, 2, 0)}
${config.includeApprovalBox ? buildApprovalBoxTableXml(300, TRACK_A_CONTENT_WIDTH) : ''}
${pXml('Ⅰ. 종합 추진 현황 요약', 0, 2)}
${tblXml(301, execWidths, execRows)}
${deptRows ? `${pXml('1. 부서·직종별 교직원 법정의무교육 이수 소계', 0, 2)}\n${tblXml(302, deptWidths, deptRows)}` : ''}
${pXml('2. 교직원별 법정의무교육 이수 매트릭스', 0, 2)}
${tblXml(303, aMatrixWidths, [aHeader, ...aBody])}
${pXml('Ⅱ. 학생 안전교육 7대 표준안(51차시) 학급별 실적 및 보충 계획', 0, 2, 1)}
${tblXml(304, bMatrixWidths, [bHeader, ...bBody])}
${pXml('3. 미달 학급 보충 교육 계획', 0, 2)}
${tblXml(305, planWidths, planRows)}
${eventRows.length > 0 ? `${pXml('4. 학교 공동 안전교육 실시 내역 (증빙 대장)', 0, 2)}\n${tblXml(306, eventWidths, eventRows)}` : ''}
${pXml('※ 본 종합 보고서는 교직원 법정의무교육 실적과 학생 안전교육 7대 표준안 실적을 결정론적 검산기로 통합 산출하였습니다.  끝.', 0, 0)}
</hs:sec>`;
}
