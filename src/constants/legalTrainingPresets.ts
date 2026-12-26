import type { LegalTrainingPreset, MaskPresetId, MaskRegion, StaffRole } from '../types/dutyClock';

export const STAFF_ROLE_ORDER: StaffRole[] = [
  'TEACHER',
  'ADMIN',
  'PUBLIC_STAFF',
  'CONTRACT',
  'OTHER',
];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  TEACHER: '교원',
  ADMIN: '지방공무원(행정)',
  PUBLIC_STAFF: '교육공무직',
  CONTRACT: '기간제·강사',
  OTHER: '기타',
};

export function inferStaffRoleFromDepartment(dept?: string): StaffRole | undefined {
  if (!dept) return undefined;
  const s = dept.replace(/\s+/g, '');
  if (/기간제|방과후|강사|시간제|산학/.test(s)) return 'CONTRACT';
  if (/교원|교사|교감|교장|부장|학년|담임|보건|영양교사|사서교사|상담교사|특수/.test(s)) {
    return 'TEACHER';
  }
  if (/행정|공무원|주무관|실장|시설관리|운전/.test(s)) return 'ADMIN';
  if (/공무직|조리|실무사|돌봄|지킴이|배움터|전담사/.test(s)) return 'PUBLIC_STAFF';
  return 'OTHER';
}

export function inferExemptAllFromNote(note?: string): boolean {
  if (!note) return false;
  const s = note.replace(/\s+/g, '');
  return /전체면제|육아휴직|병가휴직|질병휴직|휴직중|장기파견|파견중|전출|면제대상/.test(s);
}

export const VIOLENCE_4_SUB_KEYWORDS: Record<string, string[]> = {
  VIOLENCE_HARASSMENT: ['성희롱'],
  VIOLENCE_PROSTITUTION: ['성매매'],
  VIOLENCE_SEXUAL: ['성폭력', '디지털성범죄'],
  VIOLENCE_DOMESTIC: ['가정폭력', '교제폭력'],
};

export interface MaskPresetDefinition {
  id: MaskPresetId;
  name: string;
  description: string;
  regions: MaskRegion[];
}

export const MASK_PRESETS: MaskPresetDefinition[] = [
  {
    id: 'standard_top',
    name: '표준 상단 가림막 (기본)',
    description: '상단 성명·생년월일·좌상단 개인번호 영역 가림',
    regions: [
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
    ],
  },
  {
    id: 'neti_portrait',
    name: '중앙교육연수원·에듀넷 (세로)',
    description: '상단 인적사항(성명·소속·생년월일) 집중 가림',
    regions: [
      {
        id: 'neti-person-box',
        label: '성명·생년월일·소속 영역',
        x: 0.08,
        y: 0.21,
        width: 0.84,
        height: 0.14,
      },
    ],
  },
  {
    id: 'edu_portrait',
    name: '시도교육연수원·청렴연수원 (세로)',
    description: '우상단 인적표 및 좌상단 개인번호 가림',
    regions: [
      {
        id: 'edu-right-pii',
        label: '우상단 성명·생년월일 표',
        x: 0.42,
        y: 0.14,
        width: 0.52,
        height: 0.18,
      },
      {
        id: 'edu-left-id',
        label: '좌상단 개인번호',
        x: 0.06,
        y: 0.06,
        width: 0.36,
        height: 0.08,
      },
    ],
  },
  {
    id: 'cpr_landscape',
    name: '대한적십자사·심폐소생술 (가로)',
    description: '가로형 수료증 좌측/상단 성명·생년월일 가림',
    regions: [
      {
        id: 'cpr-top-pii',
        label: '가로형 성명·생년월일 영역',
        x: 0.1,
        y: 0.22,
        width: 0.8,
        height: 0.15,
      },
    ],
  },
  {
    id: 'top_and_center',
    name: '강화 가림막 (상단+중앙 인적표)',
    description: '서식이 불규칙한 외부기관 이수증용 이중 보호',
    regions: [
      {
        id: 'strong-top',
        label: '상단 개인정보',
        x: 0.06,
        y: 0.14,
        width: 0.88,
        height: 0.15,
      },
      {
        id: 'strong-mid',
        label: '중앙 인적사항 우측',
        x: 0.52,
        y: 0.32,
        width: 0.42,
        height: 0.12,
      },
    ],
  },
];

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
