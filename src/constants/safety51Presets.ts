import type { SafetyArea7Code, SafetyArea7Preset, SchoolLevel } from '../types/dutyClock';

export const SAFETY_7_ORDER: SafetyArea7Code[] = [
  'LIFE',
  'TRAFFIC',
  'VIOLENCE',
  'DRUG_CYBER',
  'DISASTER',
  'OCCUPATION',
  'FIRST_AID',
];

const BASE_AREA_META: Record<
  SafetyArea7Code,
  { areaNo: 1 | 2 | 3 | 4 | 5 | 6 | 7; name: string; shortName: string; keywords: string[] }
> = {
  LIFE: {
    areaNo: 1,
    name: '생활안전',
    shortName: '생활',
    keywords: ['생활안전', '생활', '시설안전', '신체활동', '물놀이', '가정안전', '학교안전'],
  },
  TRAFFIC: {
    areaNo: 2,
    name: '교통안전',
    shortName: '교통',
    keywords: ['교통안전', '교통', '보행안전', '자전거', 'PM', '통학로', '대중교통'],
  },
  VIOLENCE: {
    areaNo: 3,
    name: '폭력예방 및 신변보호',
    shortName: '폭력·신변',
    keywords: ['폭력예방', '신변보호', '폭력', '유괴', '실종', '학교폭력', '성폭력', '아동학대'],
  },
  DRUG_CYBER: {
    areaNo: 4,
    name: '약물 및 사이버중독 예방',
    shortName: '약물·사이버',
    keywords: ['약물', '사이버중독', '사이버', '흡연', '음주', '마약', '스마트폰', '도박'],
  },
  DISASTER: {
    areaNo: 5,
    name: '재난안전',
    shortName: '재난',
    keywords: ['재난안전', '재난', '화재', '지진', '태풍', '미세먼지', '사회재난', '자연재난'],
  },
  OCCUPATION: {
    areaNo: 6,
    name: '직업안전',
    shortName: '직업',
    keywords: ['직업안전', '직업', '실험실습', '진로안전', '산업안전', '아르바이트'],
  },
  FIRST_AID: {
    areaNo: 7,
    name: '응급처치',
    shortName: '응급처치',
    keywords: ['응급처치', '응급', '심폐소생술', 'CPR', 'AED', '기도폐쇄', '외상처치'],
  },
};

export const SAFETY_51_HOURS_BY_LEVEL: Record<SchoolLevel, Record<SafetyArea7Code, number>> = {
  kindergarten: {
    LIFE: 13,
    TRAFFIC: 10,
    VIOLENCE: 8,
    DRUG_CYBER: 10,
    DISASTER: 6,
    OCCUPATION: 2,
    FIRST_AID: 2,
  },
  elementary: {
    LIFE: 12,
    TRAFFIC: 11,
    VIOLENCE: 8,
    DRUG_CYBER: 10,
    DISASTER: 6,
    OCCUPATION: 2,
    FIRST_AID: 2,
  },
  middle: {
    LIFE: 10,
    TRAFFIC: 10,
    VIOLENCE: 8,
    DRUG_CYBER: 10,
    DISASTER: 6,
    OCCUPATION: 3,
    FIRST_AID: 4,
  },
  high: {
    LIFE: 10,
    TRAFFIC: 10,
    VIOLENCE: 8,
    DRUG_CYBER: 10,
    DISASTER: 6,
    OCCUPATION: 3,
    FIRST_AID: 4,
  },
};

export const SCHOOL_LEVEL_LABELS: Record<SchoolLevel, string> = {
  kindergarten: '유치원 (51차시)',
  elementary: '초등학교 (51차시)',
  middle: '중학교 (51차시)',
  high: '고등학교 (51차시)',
};

export function getSafety51Presets(level: SchoolLevel): SafetyArea7Preset[] {
  const hoursMap = SAFETY_51_HOURS_BY_LEVEL[level];
  return SAFETY_7_ORDER.map((code) => ({
    ...BASE_AREA_META[code],
    code,
    requiredHours: hoursMap[code],
    keywords: [...BASE_AREA_META[code].keywords],
  }));
}

export function matchSafetyAreaFromHeader(rawHeader: string): SafetyArea7Code | null {
  const normalized = rawHeader.replace(/\s+/g, '').toLowerCase();
  if (!normalized) return null;

  for (const code of SAFETY_7_ORDER) {
    const meta = BASE_AREA_META[code];
    if (meta.keywords.some((kw) => normalized.includes(kw.replace(/\s+/g, '').toLowerCase()))) {
      return code;
    }
  }
  return null;
}
