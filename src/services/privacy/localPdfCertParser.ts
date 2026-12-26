import { VIOLENCE_4_SUB_CODES, VIOLENCE_4_SUB_KEYWORDS } from '../../constants/legalTrainingPresets';
import type { LegalTrainingPreset, ParsedCertificate } from '../../types/dutyClock';
import { normalizeDateString, parseDurationToMinutes } from '../aggregator/hoursAggregator';

/**
 * PDF 텍스트 레이어에서 교직원 실명, 주민등록번호, 생년월일, 나이스 개인번호를
 * 브라우저 로컬에서 완전히 제거(Zero-PII)합니다.
 */
export function scrubPiiFromPdfText(rawText: string, knownRealNames: string[] = []): string {
  let text = rawText;

  // 1. 주민등록번호 마스킹
  text = text.replace(/\b\d{6}\s*-\s*[1-4]\d{6}\b/g, '[주민번호 마스킹]');

  // 2. 생년월일 라인 마스킹
  text = text.replace(
    /(생\s*년\s*월\s*일|출\s*생\s*일)\s*[:：]?\s*\d{2,4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}일?/g,
    '$1: [마스킹]'
  );

  // 3. 성명 / 이름 / 나이스 개인번호 라인 마스킹
  text = text.replace(
    /(성\s*명|이\s*름|수\s*강\s*자|이\s*수\s*자)\s*[:：]\s*[가-힣]{2,4}/g,
    '$1: [마스킹]'
  );
  text = text.replace(
    /(개인번호|나이스번호|NEIS\s*번호|교직원번호)\s*[:：]?\s*[A-Za-z0-9-]{4,20}/gi,
    '$1: [마스킹]'
  );

  // 4. 등록된 교직원 실명 전수 제거
  for (const name of knownRealNames) {
    if (name.length >= 2) {
      text = text.split(name).join('[교직원]');
    }
  }

  return text;
}

const KNOWN_ISSUERS = [
  '중앙교육연수원',
  '국민권익위원회 청렴연수원',
  '청렴연수원',
  '한국장애인고용공단',
  '양성평등교육진흥원',
  '한국양성평등교육진흥원',
  '대한적십자사',
  '대한심폐소생협회',
  '에듀넷',
  '티처빌',
  '에듀니티',
  '아이스크림 원격교육연수원',
  '안전보건공단',
  '도로교통공단',
  '아동권리보장원',
  '한국보건복지인재원',
  '개인정보보호위원회',
  '개인정보보호 포털',
  '서울특별시교육청교육연수원',
  '경기도교육청연수원',
  '경기도교육청율곡연수원',
  '부산광역시교육연수원',
  '대구광역시교육연수원',
  '인천광역시교육연수원',
  '시도교육연수원',
];

/**
 * 로컬 메모리 전용: 디지털 PDF 원본 텍스트에서 소유자 성명 힌트를 추출합니다.
 * - 파일명에 성명이 없는 경우(`cert_01.pdf`) 등록 명부 매칭이나 동명이인 판별에 사용됩니다.
 * - 반환된 값은 외부 API로 절대 전송되지 않습니다.
 */
export function extractLocalOwnerHintFromRawPdfText(
  rawText: string,
  knownRealNames: string[] = []
): { name: string | null; source: 'label' | 'roster' | null } {
  if (!rawText) return { name: null, source: null };

  // 1. 명시적 라벨("성명 : 시연가", "이수자: 홍길동")
  const labelMatch = rawText.match(
    /(?:성\s*명|이\s*름|수\s*강\s*자|이\s*수\s*자)\s*[:：]\s*([가-힣]{2,4})/
  );
  if (labelMatch?.[1]) {
    const candidate = labelMatch[1].trim();
    if (!/^(마스킹|교직원|홍길동예시)$/.test(candidate)) {
      return { name: candidate, source: 'label' };
    }
  }

  // 2. 등록된 교직원 명부에서 매칭 (긴 이름 우선)
  const sortedNames = [...knownRealNames]
    .filter((n) => n && n.length >= 2 && n !== '미분류 교직원')
    .sort((a, b) => b.length - a.length);
  for (const name of sortedNames) {
    if (rawText.includes(name)) {
      return { name, source: 'roster' };
    }
  }

  return { name: null, source: null };
}

/**
 * 로컬 PDF 텍스트 레이어에서 이수증 핵심 필드를 규칙 기반으로 즉시 추출합니다.
 * - 디지털 발급 PDF(중앙교육연수원·청렴연수원 등)의 경우 API 호출 없이 0원으로 즉시 판독합니다.
 * - 핵심 필드(과정명·시간·일자·영역 매칭) 중 하나라도 불확실하면 null을 반환해 Gemini Vision OCR로 넘깁니다.
 */
export function tryParseCertificateFromPdfText(params: {
  certId: string;
  staffAnonId: string;
  sanitizedText: string;
  presets: LegalTrainingPreset[];
}): ParsedCertificate | null {
  const text = params.sanitizedText.replace(/\r/g, '\n');
  if (text.replace(/\s+/g, '').length < 30) {
    return null;
  }

  // 1. 과정명 추출
  const courseMatch =
    text.match(/(?:과\s*정\s*명|연\s*수\s*명|교\s*육\s*명|강\s*좌\s*명)\s*[:：]?\s*([^\n]{3,80})/) ??
    text.match(/「([^」]{3,70})」/);
  const courseTitle = courseMatch?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
  if (!courseTitle || courseTitle.length < 3) {
    return null;
  }

  // 2. 이수 시간 추출
  const durationLineMatch = text.match(
    /(?:이\s*수\s*시\s*간|연\s*수\s*시\s*간|교\s*육\s*시\s*간|인\s*정\s*시\s*간)\s*[:：]?\s*([^\n]{1,30})/
  );
  let durationMinutes = 0;
  if (durationLineMatch) {
    durationMinutes = parseDurationToMinutes(durationLineMatch[1]);
  }
  if (durationMinutes <= 0) {
    const fallbackDur = text.match(/(\d+(?:\.\d+)?\s*시간(?:\s*\d+\s*분)?|\d+\s*분)/);
    if (fallbackDur) {
      durationMinutes = parseDurationToMinutes(fallbackDur[1]);
    }
  }
  if (durationMinutes <= 0 || durationMinutes > 6000) {
    return null;
  }

  // 3. 이수 완료일 추출 (생년월일 제외, 이수일/수료일/발급일 우선)
  const dateLineMatch = text.match(
    /(?:이\s*수\s*일\s*자?|수\s*료\s*일\s*자?|발\s*급\s*일\s*자?|이\s*수\s*기\s*간)\s*[:：]?\s*([^\n]{8,40})/
  );
  let completionDate: string | null = null;
  if (dateLineMatch) {
    // 기간("2026.05.01 ~ 2026.05.14")인 경우 마지막 날짜(완료일) 추출
    const allDates = [
      ...dateLineMatch[1].matchAll(/(\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2})/g),
    ];
    if (allDates.length > 0) {
      completionDate = normalizeDateString(allDates[allDates.length - 1][1]);
    }
  }
  if (!completionDate) {
    const anyDates = [...text.matchAll(/(20\d{2}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2})/g)];
    if (anyDates.length > 0) {
      completionDate = normalizeDateString(anyDates[anyDates.length - 1][1]);
    }
  }
  if (!completionDate) {
    return null;
  }

  // 4. 발급번호 추출
  const certNoMatch = text.match(
    /(?:발\s*급\s*번\s*호|이\s*수\s*번\s*호|수\s*료\s*번\s*호|증\s*서\s*번\s*호)\s*[:：]?\s*([A-Za-z0-9가-힣_-]{4,40})/
  );
  const certificateNo = certNoMatch?.[1]?.trim() ?? null;

  // 5. 발급기관 추출
  const issuerMatch = text.match(/(?:발\s*급\s*기\s*관|연\s*수\s*기\s*관|교\s*육\s*기\s*관)\s*[:：]?\s*([^\n]{2,40})/);
  let issuer = issuerMatch?.[1]?.trim() ?? '';
  if (!issuer) {
    issuer = KNOWN_ISSUERS.find((k) => text.includes(k)) ?? '디지털 PDF 발급기관';
  }

  // 6. 활성 법정연수 프리셋 키워드 매칭
  const activePresets = params.presets.filter((p) => p.enabled);
  const titleNorm = courseTitle.replace(/\s+/g, '').toLowerCase();
  const matchedCodes: string[] = [];

  for (const preset of activePresets) {
    const hit = preset.keywords.some((kw) =>
      titleNorm.includes(kw.replace(/\s+/g, '').toLowerCase())
    );
    if (hit) {
      matchedCodes.push(preset.code);
    }
  }

  if (matchedCodes.length === 0) {
    return null;
  }

  // 4대 폭력 세부 영역 자동 감지
  const detectedSubAreas: string[] = [];
  if (matchedCodes.includes('VIOLENCE_4')) {
    if (/4대폭력|사대폭력|폭력예방통합/.test(titleNorm)) {
      detectedSubAreas.push(...VIOLENCE_4_SUB_CODES);
    } else {
      for (const subCode of VIOLENCE_4_SUB_CODES) {
        const kws = VIOLENCE_4_SUB_KEYWORDS[subCode] ?? [];
        if (kws.some((kw) => titleNorm.includes(kw))) {
          detectedSubAreas.push(subCode);
        }
      }
    }
  }

  return {
    certId: params.certId,
    staffAnonId: params.staffAnonId,
    courseTitle,
    matchedCategoryCodes: matchedCodes,
    durationMinutes,
    detectedSubAreas: detectedSubAreas.length > 0 ? detectedSubAreas : undefined,
    completionDate,
    certificateNo,
    issuer,
    ocrConfidence: 'HIGH',
    ocrNote: '디지털 PDF 텍스트 레이어에서 로컬 즉시 추출됨 (API 비용 0원)',
    recordSource: 'local_pdf_text',
  };
}
