import JSZip from 'jszip';
import { matchSafetyAreaFromHeader, SAFETY_7_ORDER } from '../../constants/safety51Presets';
import type { ClassSafetyInput, SafetyArea7Code } from '../../types/dutyClock';

export interface HwpxSafetyExtractResult {
  classes: ClassSafetyInput[];
  warnings: string[];
  extractedTableCount: number;
}

interface ParsedCell {
  text: string;
  colAddr?: number;
  rowAddr?: number;
  colSpan: number;
  rowSpan: number;
}

function extractTextFromXmlFragment(xml: string): string {
  // <hp:t>...</hp:t> 또는 <t>...</t> 텍스트 추출
  const matches = [
    ...xml.matchAll(/<(?:[a-zA-Z0-9_-]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?t>/g),
  ];
  if (matches.length === 0) return '';
  return matches
    .map((m) =>
      m[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCellMeta(tcXml: string): ParsedCell {
  const text = extractTextFromXmlFragment(tcXml);
  const addrMatch = tcXml.match(
    /<(?:[a-zA-Z0-9_-]+:)?cellAddr\b[^>]*\bcolAddr="(\d+)"[^>]*\browAddr="(\d+)"[^>]*\/?>/
  );
  const spanMatch = tcXml.match(
    /<(?:[a-zA-Z0-9_-]+:)?cellSpan\b[^>]*\bcolSpan="(\d+)"[^>]*\browSpan="(\d+)"[^>]*\/?>/
  );

  return {
    text,
    colAddr: addrMatch ? Number(addrMatch[1]) : undefined,
    rowAddr: addrMatch ? Number(addrMatch[2]) : undefined,
    colSpan: spanMatch ? Math.max(1, Number(spanMatch[1])) : 1,
    rowSpan: spanMatch ? Math.max(1, Number(spanMatch[2])) : 1,
  };
}

/**
 * OWPML `<hp:tbl>` 내부의 `colSpan`/`rowSpan` 병합 셀을 정확한 2차원 그리드로 전개합니다.
 * - 브라우저와 Node(Vitest) 환경 모두에서 동일하게 동작합니다.
 */
export function extractTablesFromSectionXml(sectionXml: string): string[][][] {
  const tables: string[][][] = [];
  const tblRegex = /<(?:[a-zA-Z0-9_-]+:)?tbl\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?tbl>/g;
  let tblMatch: RegExpExecArray | null;

  while ((tblMatch = tblRegex.exec(sectionXml)) !== null) {
    const tblBody = tblMatch[1];
    const rawRows: ParsedCell[][] = [];
    const trRegex = /<(?:[a-zA-Z0-9_-]+:)?tr\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?tr>/g;
    let trMatch: RegExpExecArray | null;

    while ((trMatch = trRegex.exec(tblBody)) !== null) {
      const trBody = trMatch[1];
      const cells: ParsedCell[] = [];
      const tcRegex = /<(?:[a-zA-Z0-9_-]+:)?tc\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?tc>/g;
      let tcMatch: RegExpExecArray | null;

      while ((tcMatch = tcRegex.exec(trBody)) !== null) {
        cells.push(parseCellMeta(tcMatch[1]));
      }
      if (cells.length > 0) {
        rawRows.push(cells);
      }
    }

    if (rawRows.length === 0) continue;

    // 2D 그리드 전개 (rowSpan/colSpan 반영)
    const grid: string[][] = [];
    const occupied: boolean[][] = [];

    const ensureRow = (r: number) => {
      while (grid.length <= r) {
        grid.push([]);
        occupied.push([]);
      }
    };

    rawRows.forEach((rowCells, rIdx) => {
      ensureRow(rIdx);
      let cursorCol = 0;

      for (const cell of rowCells) {
        let targetRow = cell.rowAddr ?? rIdx;
        let targetCol = cell.colAddr;

        if (targetCol === undefined) {
          while (occupied[targetRow]?.[cursorCol]) {
            cursorCol += 1;
          }
          targetCol = cursorCol;
        }

        for (let dr = 0; dr < cell.rowSpan; dr++) {
          const rr = targetRow + dr;
          ensureRow(rr);
          for (let dc = 0; dc < cell.colSpan; dc++) {
            const cc = targetCol + dc;
            occupied[rr][cc] = true;
            grid[rr][cc] = cell.text;
          }
        }

        cursorCol = Math.max(cursorCol, targetCol + cell.colSpan);
      }
    });

    // 열 너비 정규화 (빈 슬롯을 ''로 채움)
    const maxCols = grid.reduce((m, row) => Math.max(m, row.length), 0);
    const normalizedGrid = grid.map((row) =>
      Array.from({ length: maxCols }, (_, idx) => row[idx] ?? '')
    );

    if (normalizedGrid.length > 0) {
      tables.push(normalizedGrid);
    }
  }
  return tables;
}

function parseHoursCell(text: string): number {
  const cleaned = text.replace(/\(.*?\)/g, '').replace(/(차시|시간|h)/gi, '').trim();
  const match = cleaned.match(/\d+(?:\.\d+)?/);
  return match ? Math.max(0, Number.parseFloat(match[0])) : 0;
}

/**
 * 안전교육 실적 `.hwpx` 파일에서 `<hp:tbl>` 표를 파싱해 학급별 7대 안전영역 시수 데이터를 추출합니다.
 * - 병합 셀(`colSpan`/`rowSpan`)과 2단 병합 헤더를 지원합니다.
 */
export async function extractClassSafetyFromHwpx(
  input: ArrayBuffer | Uint8Array | File
): Promise<HwpxSafetyExtractResult> {
  const warnings: string[] = [];
  const buffer = input instanceof File ? await input.arrayBuffer() : input;
  const zip = await JSZip.loadAsync(buffer);

  const sectionFiles = Object.keys(zip.files)
    .filter((name) => /^Contents\/section\d+\.xml$/i.test(name))
    .sort();

  if (sectionFiles.length === 0) {
    return {
      classes: [],
      warnings: ['.hwpx 문서에서 Contents/section*.xml 본문을 찾을 수 없습니다.'],
      extractedTableCount: 0,
    };
  }

  let extractedTableCount = 0;
  const classes: ClassSafetyInput[] = [];

  for (const sectionPath of sectionFiles) {
    const xmlText = await zip.files[sectionPath].async('string');
    const tables = extractTablesFromSectionXml(xmlText);
    extractedTableCount += tables.length;

    for (const rows of tables) {
      if (rows.length < 2) continue;

      // 헤더 행 탐지: 단일 행 또는 2단 병합 헤더(상위+하위 결합)까지 검사
      let headerEndRowIdx = -1;
      let areaColMap: Partial<Record<SafetyArea7Code, number>> = {};

      for (let r = 0; r < Math.min(4, rows.length); r++) {
        const candidate: Partial<Record<SafetyArea7Code, number>> = {};
        rows[r].forEach((cell, idx) => {
          const code = matchSafetyAreaFromHeader(cell);
          if (code && candidate[code] === undefined) {
            candidate[code] = idx;
          }
        });
        if (Object.keys(candidate).length >= 3) {
          headerEndRowIdx = r;
          areaColMap = candidate;
          break;
        }

        // 2단 헤더 결합 검사 (r행 + r+1행)
        if (r + 1 < rows.length) {
          const combinedCandidate: Partial<Record<SafetyArea7Code, number>> = {};
          const maxLen = Math.max(rows[r].length, rows[r + 1].length);
          for (let c = 0; c < maxLen; c++) {
            const combinedText = `${rows[r][c] ?? ''} ${rows[r + 1][c] ?? ''}`.trim();
            const code = matchSafetyAreaFromHeader(combinedText);
            if (code && combinedCandidate[code] === undefined) {
              combinedCandidate[code] = c;
            }
          }
          if (Object.keys(combinedCandidate).length >= 3) {
            headerEndRowIdx = r + 1;
            areaColMap = combinedCandidate;
            break;
          }
        }
      }

      if (headerEndRowIdx === -1) continue;

      // 학급 열 탐지 (헤더 0..headerEndRowIdx 범위에서 탐색)
      let classColIdx = -1;
      for (let r = 0; r <= headerEndRowIdx && classColIdx === -1; r++) {
        classColIdx = rows[r].findIndex((c) => /학급|학년반|반/.test(c));
      }
      if (classColIdx === -1) classColIdx = 0;

      for (let r = headerEndRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const rawLabel = (row[classColIdx] ?? '').trim();
        if (!rawLabel || /^(합계|평균|총계|기준|계|소계)$/i.test(rawLabel)) continue;

        const m = rawLabel.match(/(\d+)\s*[-학년.\s]+\s*(\d+)/);
        const grade = m ? Number(m[1]) : 1;
        const classNo = m ? Number(m[2]) : classes.length + 1;
        const classId = m ? `${grade}학년 ${classNo}반` : rawLabel;

        const hoursByArea = {} as Record<SafetyArea7Code, number>;
        for (const code of SAFETY_7_ORDER) {
          const idx = areaColMap[code];
          hoursByArea[code] =
            idx !== undefined && row[idx] !== undefined ? parseHoursCell(row[idx]) : 0;
        }

        classes.push({ classId, grade, classNo, hoursByArea });
      }
    }
  }

  if (classes.length === 0) {
    warnings.push(
      'HWPX 내 표에서 7대 안전교육 영역(생활·교통·폭력·약물·재난·직업·응급처치) 열이 포함된 학급 실적표를 찾지 못했습니다.'
    );
  }

  return { classes, warnings, extractedTableCount };
}
