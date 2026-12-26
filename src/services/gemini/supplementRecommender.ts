import {
  singleZoomReverifyJsonSchema,
  SingleZoomReverifyResponseSchema,
  trackBVerificationJsonSchema,
  TrackBVerificationResponseSchema,
} from '../../schemas/dutySchemas';
import type {
  LegalTrainingPreset,
  ParsedCertificate,
  SafetyArea7Code,
  SchoolLevel,
  SupplementRecommendation,
  TrackBAggregationSummary,
  TrackBVerificationResult,
  UploadedCertItem,
} from '../../types/dutyClock';
import { SCHOOL_LEVEL_LABELS } from '../../constants/safety51Presets';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';
import { loadMaskedBase64ForCert } from '../storage/dutyDb';
import { runStructuredInteraction } from './geminiClient';

/**
 * Stage 1.5: 저신뢰(LOW_CHECK_NEEDED) 이수증 정밀 확대 재판독
 * - tools: [{ type: 'code_execution' }] (Zoom & Inspect: 회전·크롭·명암 보정)
 */
export async function reverifyLowConfidenceCertificate(params: {
  apiKey: string;
  item: UploadedCertItem;
  previousResult?: ParsedCertificate;
  presets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
}): Promise<{ certificate: ParsedCertificate; zoomInspectionSummary: string }> {
  const activePresets = params.presets
    .filter((p) => p.enabled)
    .map((p) => ({
      code: p.code,
      name: p.name,
      requiredHours: p.requiredHours,
      keywords: p.keywords,
    }));

  const prompt = `이 교직원 연수 이수증(${params.item.certId} / 소유자: ${params.item.staffAnonId})은 1차 OCR에서 저신뢰(LOW_CHECK_NEEDED)로 판정되었습니다.
Python code_execution 도구(PIL/OpenCV 등)를 사용해 이미지를 회전 보정·명암 대비 향상·과정명/이수시간/이수일자/발급번호 영역 확대(Zoom & Inspect)하여 정확히 재판독해 주세요.

기존 1차 판독 참고값: ${params.previousResult ? JSON.stringify(params.previousResult) : '없음'}
법정의무교육 코드 목록: ${JSON.stringify(activePresets)}

응답 JSON은 certificate 객체와 zoomInspectionSummary(어느 영역을 확대·보정해 확인했는지 한국어 1~2문장)를 포함해야 합니다.`;

  const maskedBase64 =
    params.item.maskedBase64Jpeg || (await loadMaskedBase64ForCert(params.item.certId)) || '';
  if (!maskedBase64) {
    throw new Error('재판독할 마스킹 이수증 이미지를 찾을 수 없습니다.');
  }

  const raw = await runStructuredInteraction<unknown>({
    apiKey: params.apiKey,
    input: [
      { type: 'text', text: prompt },
      {
        type: 'image',
        data: maskedBase64,
        mime_type: 'image/jpeg',
      },
    ],
    jsonSchema: singleZoomReverifyJsonSchema as unknown as Record<string, unknown>,
    thinkingLevel: 'medium',
    enableCodeExecution: true,
    staffMapForZeroPiiCheck: params.staffMap,
  });

  const parsed = SingleZoomReverifyResponseSchema.parse(raw);
  return {
    certificate: {
      ...parsed.certificate,
      certId: params.item.certId,
      staffAnonId: params.item.staffAnonId,
      zoomReverified: true,
    },
    zoomInspectionSummary:
      parsed.zoomInspectionSummary ?? 'Python 확대·보정 재판독을 완료했습니다.',
  };
}

/**
 * Stage 2: Track B 학급별 51차시 부족 시수 교차 검산 및 보충 수업안 생성
 * - tools: [{ type: 'code_execution' }], thinking_level: 'medium'
 */
export async function generateTrackBSupplementPlans(params: {
  apiKey: string;
  schoolLevel: SchoolLevel;
  summary: TrackBAggregationSummary;
}): Promise<TrackBVerificationResult> {
  const deficitClasses = params.summary.rows
    .filter((r) => !r.isCompliant)
    .map((r) => ({
      classId: r.classId,
      totalCompletedHours: r.totalCompletedHours,
      totalRequiredHours: r.totalRequiredHours,
      deficits: r.deficitAreaCodes.map((code) => ({
        areaCode: code,
        areaName: r.areas[code].name,
        completed: r.areas[code].completedHours,
        required: r.areas[code].requiredHours,
        deficit: r.areas[code].deficitHours,
      })),
    }));

  if (deficitClasses.length === 0) {
    return {
      verifiedAt: new Date().toISOString(),
      verificationSummary:
        '전 학급이 학생 안전교육 7대 표준안(51차시) 모든 영역의 법정 기준 시수를 충족하였습니다.',
      deficitClassCountVerified: 0,
      recommendations: [],
    };
  }

  const prompt = `당신은 대한민국 학교 안전교육 7대 표준안(51차시) 및 2022 개정 교육과정 연계 전문 컨설턴트입니다.
학교급: ${SCHOOL_LEVEL_LABELS[params.schoolLevel]}
아래 미달 학급 데이터를 먼저 Python code_execution으로 교차 검산(학급 수, 영역별 최대 부족 차시 검증)한 뒤,
부족한 각 안전영역별로 현장 교사가 즉시 창의적 체험활동이나 교과 연계(예: 바른생활/안전한생활/사회/체육/보건/기술·가정/진로) 시간에 활용해 나이스 안전교육 실적으로 입력할 수 있는 보충 수업안을 최대 부족 차시 수만큼 설계해 JSON으로 반환해 주세요.

미달 학급 데이터:
${JSON.stringify(deficitClasses, null, 2)}

요구사항:
1. verificationSummary: Python 검산 결과 요약 (미달 학급 수, 가장 시급한 영역 명시)
2. deficitClassCountVerified: 검산된 미달 학급 수 정수
3. recommendations: 부족한 영역별로 묶어 targetClasses, neededHours(해당 영역 최대 부족 차시), lessons(차시별 제목·학습목표·주요활동·준비물·수업시간·referenceResource에 학교안전정보센터(schoolsafe.kr) 단원 및 교과·창체 연계 방안 명시) 작성.`;

  const raw = await runStructuredInteraction<unknown>({
    apiKey: params.apiKey,
    input: [{ type: 'text', text: prompt }],
    jsonSchema: trackBVerificationJsonSchema as unknown as Record<string, unknown>,
    thinkingLevel: 'medium',
    enableCodeExecution: true,
  });

  const parsed = TrackBVerificationResponseSchema.parse(raw);
  return {
    verifiedAt: new Date().toISOString(),
    verificationSummary: parsed.verificationSummary,
    deficitClassCountVerified: parsed.deficitClassCountVerified,
    recommendations: parsed.recommendations,
  };
}

const OFFLINE_LESSON_BANK: Record<
  SafetyArea7Code,
  Array<{ title: string; objective: string; activity: string; materials: string; ref: string }>
> = {
  LIFE: [
    {
      title: '교내·생활 공간 위험요소 찾아 안전지도 만들기',
      objective: '학교와 가정의 일상 공간에서 발생하기 쉬운 안전사고 원인을 파악하고 예방 수칙을 실천한다.',
      activity: '모둠별 교내 안전 위험 구역(계단, 복도, 문틈) 점검 체크리스트 작성 및 안전 픽토그램 제작',
      materials: '교내 안전 체크리스트, 활동지, 색연필',
      ref: '학교안전정보센터 생활안전 표준안',
    },
  ],
  TRAFFIC: [
    {
      title: '보행자 사각지대 체험 및 횡단보도 방어보행 실천',
      objective: '차량 사각지대와 우회전 일시정지 규칙을 이해하고 안전한 등하교 보행 습관을 기른다.',
      activity: '학교 주변 통학로 위험 지점 영상 분석 및 방어보행 3원칙(서다·보다·걷다) 역할극',
      materials: '도로교통공단 교육 영상, 통학로 지도',
      ref: '도로교통공단 어린이·청소년 교통안전 자료',
    },
  ],
  VIOLENCE: [
    {
      title: '경계 존중과 위기 상황 거절·신고 의사소통 훈련',
      objective: '신체적·언어적 경계 침해 상황을 구별하고 즉각 도움을 요청하는 방법을 익힌다.',
      activity: '상황 카드별 안전한 거절 표현 연습 및 117·아동안전지킴이집 활용 시뮬레이션',
      materials: '상황 대처 카드, 학교폭력 예방 워크북',
      ref: '교육부 어울림 프로그램 및 신변보호 표준안',
    },
  ],
  DRUG_CYBER: [
    {
      title: '디지털 과의존 자가진단과 건강한 미디어 사용 약속',
      objective: '스마트폰·SNS·사이버 도박 및 유해 약물의 위험성을 인지하고 자기조절 계획을 세운다.',
      activity: '나의 하루 미디어 사용량 그래프 그리기 및 학급 디지털 웰빙 서약서 작성',
      materials: '과의존 자가진단표, 약물 오남용 예방 영상',
      ref: '한국지능정보사회진흥원(NIA) 스마트쉼센터',
    },
  ],
  DISASTER: [
    {
      title: '화재·지진 발생 시 3분 골든타임 대피 시뮬레이션',
      objective: '재난 유형별 국민행동요령을 숙지하고 실제 교실 대피 동선에 따라 침착하게 대피한다.',
      activity: '교실 비상구·소화기 위치 확인, 젖은 손수건 활용 자세 실습 및 모의 대피 훈련',
      materials: '교실 대피도, 교육용 모의 소화기, 재난안전 영상',
      ref: '행정안전부 국민재난안전포털',
    },
  ],
  OCCUPATION: [
    {
      title: '실험·실습실 및 체험 활동 안전수칙과 보호구 착용법',
      objective: '직업·진로 체험 및 과학·실과 실습 과정에서 발생할 수 있는 안전사고를 예방한다.',
      activity: '안전보건표지(경고·지시·금지) 퀴즈, 직업군별 필수 보호구 매칭 및 안전수칙 포스터 제작',
      materials: '안전보건표지 카드, 보호구 그림 자료, 활동지',
      ref: '안전보건공단 학교 직업안전 표준교안',
    },
    {
      title: '청소년 진로·현장 체험 시 산업안전 권리와 위험성 평가',
      objective: '작업 환경의 잠재적 유해·위험 요인을 사전에 파악하고 안전 작업 절차를 이해한다.',
      activity: '사례 기반 위험요인 찾기(TBM 활동) 및 안전한 작업 순서도 작성',
      materials: '위험성 평가 워크시트, 현장 안전 사례 영상',
      ref: '안전보건공단 청소년 직업안전 자료',
    },
  ],
  FIRST_AID: [
    {
      title: '심폐소생술(CPR)과 자동심장충격기(AED) 사용 절차 익히기',
      objective: '심정지 환자 발견 시 의식 확인부터 119 신고, 가슴압박, AED 적용까지 순서를 정확히 수행한다.',
      activity: 'CPR 4단계(깨우고·알리고·누르고·사용하고) 실습 및 교내 AED 설치 위치 확인',
      materials: 'CPR 실습 마네킹(또는 쿠션), 교육용 AED, 안내 영상',
      ref: '대한심폐소생협회·학교안전정보센터 표준 영상',
    },
    {
      title: '기도폐쇄(하임리히법) 및 생활 속 출혈·화상 응급처치',
      objective: '일상에서 자주 발생하는 기도폐쇄, 코피, 화상, 염좌의 올바른 초기 대응법을 익힌다.',
      activity: '짝 활동으로 하임리히법 압박 위치 확인 및 응급처치 OX 퀴즈',
      materials: '응급처치 가이드 포스터, 삼각건·붕대',
      ref: '대한적십자사 학교 응급처치 매뉴얼',
    },
  ],
};

/**
 * API 키 없이도 부족 영역 보충 수업안을 즉시 생성해 볼 수 있는 오프라인 기본 추천기
 */
export function buildOfflineSupplementPlans(
  schoolLevel: SchoolLevel,
  summary: TrackBAggregationSummary
): TrackBVerificationResult {
  const deficitRows = summary.rows.filter((r) => !r.isCompliant);
  const byArea = new Map<SafetyArea7Code, { areaName: string; classes: string[]; maxDeficit: number }>();

  for (const row of deficitRows) {
    for (const code of row.deficitAreaCodes) {
      const area = row.areas[code];
      const existing = byArea.get(code) ?? {
        areaName: area.name,
        classes: [],
        maxDeficit: 0,
      };
      existing.classes.push(row.classId);
      existing.maxDeficit = Math.max(existing.maxDeficit, area.deficitHours);
      byArea.set(code, existing);
    }
  }

  const durationMinutes = schoolLevel === 'elementary' || schoolLevel === 'kindergarten' ? 40 : 45;
  const recommendations: SupplementRecommendation[] = [];

  for (const [code, info] of byArea.entries()) {
    const bank = OFFLINE_LESSON_BANK[code];
    const needed = Math.max(1, Math.ceil(info.maxDeficit));
    const lessons = Array.from({ length: needed }, (_, idx) => {
      const tpl = bank[idx % bank.length];
      return {
        sessionNo: idx + 1,
        title: idx < bank.length ? tpl.title : `${tpl.title} (심화 실습 ${idx + 1}차시)`,
        learningObjective: tpl.objective,
        mainActivity: tpl.activity,
        materials: tpl.materials,
        durationMinutes,
        referenceResource: tpl.ref,
      };
    });

    recommendations.push({
      areaCode: code,
      areaName: info.areaName,
      targetClasses: info.classes,
      neededHours: needed,
      lessons,
      verificationNote: `결정론적 검산 완료: 총 ${info.classes.length}개 학급에서 최대 ${needed}차시 보충 필요`,
    });
  }

  return {
    verifiedAt: new Date().toISOString(),
    verificationSummary:
      deficitRows.length === 0
        ? '전 학급이 7대 안전교육 51차시 기준을 모두 충족했습니다.'
        : `총 ${summary.totalClassCount}개 학급 중 ${deficitRows.length}개 학급에서 영역별 기준 시수 미달이 확인되었습니다. (표준 오프라인 교안 적용 — API 키 입력 시 Gemini Code Execution 맞춤 교안 생성 가능)`,
    deficitClassCountVerified: deficitRows.length,
    recommendations,
  };
}
