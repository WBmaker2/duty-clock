import JSZip from 'jszip';
import { matchSafetyAreaFromHeader, SAFETY_7_ORDER } from '../../constants/safety51Presets';
import type { ClassSafetyInput, SafetyArea7Code } from '../../types/dutyClock';

export interface HwpxSafetyExtractResult {
  classes: ClassSafetyInput[];
  warnings: string[];
  extractedTableCount: number;
}

function extractTextFromXmlFragment(xml: string): string {
  // <hp:t>...</hp:t> 또는 <t>...</t> 텍스트 추출
  const matches = [...xml.matchAll(/<(?:[a-zA-Z0-9_-]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?t>/g)];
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

function extractTablesFromSectionXml(sectionXml: string): string[][][] {
  const tables: string[][][] = [];
  const tblRegex = /<(?:hp:)?tbl\b[^>]*>([\s\S]*?)<\/(?:hp:)?tbl>/g;
  let tblMatch: RegExpExecArray | null;

  while ((tblMatch = tblRegex.exec(sectionXml)) !== null) {
    const tblBody = tblMatch[1];
    const rows: string[][] = [];
    const trRegex = /<(?:hp:)?tr\b[^>]*>([\s\S]*?)<\/(?:hp:)?tr>/g;
    let trMatch: RegExpExecArray | null;

    while ((trMatch = trRegex.exec(tblBody)) !== null) {
      const trBody = trMatch[1];
      const cells: string[] = [];
      const tcRegex = /<(?:hp:)?tc\b[^>]*>([\s\S]*?)<\/(?:hp:)?tc>/g;
      let tcMatch: RegExpExecArray | null;

      while ((tcMatch = tcRegex.exec(trBody)) !== null) {
        cells.push(extractTextFromXmlFragment(tcMatch[1]));
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }

    if (rows.length > 0) {
      tables.push(rows);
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

      // 헤더 행 탐지 (7대 안전영역 키워드가 3개 이상 매칭되는 첫 행)
      let headerRowIdx = -1;
      let areaColMap: Partial<Record<SafetyArea7Code, number>> = {};

      for (let r = 0; r < Math.min(3, rows.length); r++) {
        const candidate: Partial<Record<SafetyArea7Code, number>> = {};
        rows[r].forEach((cell, idx) => {
          const code = matchSafetyAreaFromHeader(cell);
          if (code && candidate[code] === undefined) {
            candidate[code] = idx;
          }
        });
        if (Object.keys(candidate).length >= 3) {
          headerRowIdx = r;
          areaColMap = candidate;
          break;
        }
      }

      if (headerRowIdx === -1) continue;

      const headerRow = rows[headerRowIdx];
      let classColIdx = headerRow.findIndex((c) => /학급|학년반|반/.test(c));
      if (classColIdx === -1) classColIdx = 0;

      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const rawLabel = (row[classColIdx] ?? '').trim();
        if (!rawLabel || /^(합계|평균|총계|기준|계)$/i.test(rawLabel)) continue;

        const m = rawLabel.match(/(\d+)\s*[-학년.\s]+\s*(\d+)/);
        const grade = m ? Number(m[1]) : 1;
        const classNo = m ? Number(m[2]) : classes.length + 1;
        const classId = m ? `${grade}학년 ${classNo}반` : rawLabel;

        const hoursByArea = {} as Record<SafetyArea7Code, number>;
        for (const code of SAFETY_7_ORDER) {
          const idx = areaColMap[code];
          hoursByArea[code] = idx !== undefined && row[idx] !== undefined ? parseHoursCell(row[idx]) : 0;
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
