import type { LegalTrainingPreset, MaskRegion } from '../types/dutyClock';

export const DEFAULT_LEGAL_TRAINING_PRESETS: LegalTrainingPreset[] = [
  {
    code: 'CHILD_ABUSE',
    name: '아동학대 신고의무자 교육',
    shortName: '아동학대',
    requiredHours: 1,
    requiredMinutes: 60,
    cycle: 'ANNUAL',
    keywords: ['아동학대', '신고의무자', '아동권리', '아동학대 예방'],
    enabled: true,
  },
  {
    code: 'WELFARE',
    name: '긴급복지지원 신고의무자 교육',
    shortName: '긴급복지',
    requiredHours: 1,
    requiredMinutes: 60,
    cycle: 'ANNUAL',
    keywords: ['긴급복지', '위기가구', '긴급복지지원'],
    enabled: true,
  },
  {
    code: 'DISABILITY',
    name: '직장 내 장애인 인식개선 교육',
    shortName: '장애인식',
    requiredHours: 1,
    requiredMinutes: 60,
    cycle: 'ANNUAL',
    keywords: ['장애인식개선', '장애인 인식개선', '장애인권', '장애이해'],
    enabled: true,
  },
  {
    code: 'VIOLENCE_4',
    name: '4대 폭력(성희롱·성매매·성폭력·가정폭력) 예방',
    shortName: '4대폭력',
    requiredHours: 4,
    requiredMinutes: 240,
    cycle: 'ANNUAL',
    keywords: [
      '4대폭력',
      '4대 폭력',
      '폭력예방 통합',
      '성희롱',
      '성매매',
      '성폭력',
      '가정폭력',
      '성인지',
    ],
    subAreas: ['성희롱 예방', '성매매 예방', '성폭력 예방', '가정폭력 예방'],
    enabled: true,
  },
  {
    code: 'INTEGRITY',
    name: '청렴·부패방지 및 이해충돌방지 교육',
    shortName: '청렴교육',
    requiredHours: 2,
    requiredMinutes: 120,
    cycle: 'ANNUAL',
    keywords: ['청렴', '부패방지', '이해충돌', '행동강령', '갑질예방', '청탁금지'],
    enabled: true,
  },
  {
    code: 'PRIVACY',
    name: '개인정보보호 및 정보보안 교육',
    shortName: '개인정보',
    requiredHours: 1,
    requiredMinutes: 60,
    cycle: 'ANNUAL',
    keywords: ['개인정보', '정보보안', '정보보호', '사이버보안'],
    enabled: true,
  },
  {
    code: 'SCHOOL_VIOLENCE',
    name: '학교폭력 예방교육 (교직원)',
    shortName: '학교폭력',
    requiredHours: 1,
    requiredMinutes: 60,
    cycle: 'ANNUAL',
    keywords: ['학교폭력', '어울림', '회복적 생활교육', '교직원 학폭'],
    enabled: true,
  },
  {
    code: 'CPR',
    name: '응급처치 및 심폐소생술 교육',
    shortName: '심폐소생',
    requiredHours: 3,
    requiredMinutes: 180,
    cycle: 'ANNUAL',
    keywords: ['심폐소생술', '응급처치', 'AED', 'CPR', '자동심장충격기'],
    enabled: true,
  },
];

/**
 * 4대 폭력을 4개 세부 영역(각 1시간)으로 분리 관리할 때 사용하는 코드
 */
export const VIOLENCE_4_SUB_CODES = [
  'VIOLENCE_HARASSMENT',
  'VIOLENCE_PROSTITUTION',
  'VIOLENCE_SEXUAL',
  'VIOLENCE_DOMESTIC',
] as const;

export const DEFAULT_MASK_REGIONS: MaskRegion[] = [
  {
    id: 'top-pii-strip',
    label: '상단 성명·생년월일·개인번호 영역',
    x: 0.08,
    y: 0.16,
    width: 0.84,
    height: 0.16,
  },
  {
    id: 'header-neis-id',
    label: '좌상단 나이스 개인번호·발급인적 영역',
    x: 0.04,
    y: 0.04,
    width: 0.44,
    height: 0.1,
  },
];

export function cloneDefaultLegalPresets(): LegalTrainingPreset[] {
  return DEFAULT_LEGAL_TRAINING_PRESETS.map((p) => ({
    ...p,
    keywords: [...p.keywords],
    subAreas: p.subAreas ? [...p.subAreas] : undefined,
  }));
}
