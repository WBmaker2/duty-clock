import type {
  ClassSafetyInput,
  SafetyArea7Code,
  SafetyTrainingEvent,
} from '../../types/dutyClock';

/**
 * Track B: 학교 공동 안전교육 활동 이력 대장(Event Ledger) 순수 함수 유틸
 * - 단순 숫자 증감 대신 일자·활동명·대상 학년·차시를 기록하고,
 *   잘못 입력된 이력을 1클릭 취소(Undo)할 때 정확한 차시를 복원합니다.
 */

export function createSafetyTrainingEvent(params: {
  date: string;
  title: string;
  targetGrade: number | 'ALL';
  areaCode: SafetyArea7Code;
  hours: number;
  classes: ClassSafetyInput[];
  memo?: string;
}): { event: SafetyTrainingEvent; nextClasses: ClassSafetyInput[] } {
  const safeHours = Number.isFinite(params.hours) ? params.hours : 0;
  const targetClassIds: string[] = [];

  const nextClasses = params.classes.map((cls) => {
    const matched = params.targetGrade === 'ALL' || cls.grade === params.targetGrade;
    if (!matched) return cls;
    targetClassIds.push(cls.classId);
    const current = cls.hoursByArea[params.areaCode] ?? 0;
    const nextVal = Math.max(0, Math.min(50, current + safeHours));
    return {
      ...cls,
      hoursByArea: {
        ...cls.hoursByArea,
        [params.areaCode]: nextVal,
      },
    };
  });

  const event: SafetyTrainingEvent = {
    id: `EV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    date: params.date || new Date().toISOString().slice(0, 10),
    title: params.title.trim() || '공동 안전교육',
    targetGrade: params.targetGrade,
    targetClassIds,
    areaCode: params.areaCode,
    hours: safeHours,
    memo: params.memo?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };

  return { event, nextClasses };
}

/**
 * 이력 대장의 특정 공동 안전교육을 취소하고 반영된 차시를 정확히 되돌립니다.
 */
export function revertSafetyTrainingEvent(
  eventId: string,
  events: SafetyTrainingEvent[],
  classes: ClassSafetyInput[]
): { nextEvents: SafetyTrainingEvent[]; nextClasses: ClassSafetyInput[]; reverted: SafetyTrainingEvent | null } {
  const target = events.find((e) => e.id === eventId) ?? null;
  if (!target) {
    return { nextEvents: events, nextClasses: classes, reverted: null };
  }

  const classIdSet = new Set(target.targetClassIds);
  const nextClasses = classes.map((cls) => {
    if (!classIdSet.has(cls.classId)) return cls;
    const current = cls.hoursByArea[target.areaCode] ?? 0;
    const nextVal = Math.max(0, Math.min(50, current - target.hours));
    return {
      ...cls,
      hoursByArea: {
        ...cls.hoursByArea,
        [target.areaCode]: nextVal,
      },
    };
  });

  return {
    nextEvents: events.filter((e) => e.id !== eventId),
    nextClasses,
    reverted: target,
  };
}
