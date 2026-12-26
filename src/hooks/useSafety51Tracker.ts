import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSafety51Presets } from '../constants/safety51Presets';
import type {
  ClassSafetyInput,
  GradeHourOverrides,
  SafetyArea7Code,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  TrackBPaceMode,
  TrackBVerificationResult,
} from '../types/dutyClock';
import { SAFETY_7_ORDER } from '../constants/safety51Presets';
import { aggregateSafety51 } from '../services/aggregator/hoursAggregator';
import {
  buildOfflineSupplementPlans,
  generateTrackBSupplementPlans,
} from '../services/gemini/supplementRecommender';
import {
  buildSampleSafetyClasses,
  parseClassSafetyCsvFile,
} from '../services/parsers/classCsvParser';
import { extractClassSafetyFromHwpx } from '../services/parsers/hwpxTableExtractor';
import { parseClassSafetyExcel } from '../services/excel/excelService';
import {
  createSafetyTrainingEvent,
  revertSafetyTrainingEvent,
} from '../services/safety/safetyEventLedger';
import { loadSafetyState, saveSafetyState } from '../services/storage/dutyDb';

export function useSafety51Tracker() {
  const [schoolLevel, setSchoolLevelState] = useState<SchoolLevel>('elementary');
  const [presets, setPresets] = useState<SafetyArea7Preset[]>(() =>
    getSafety51Presets('elementary')
  );
  const [classes, setClasses] = useState<ClassSafetyInput[]>([]);
  const [paceMode, setPaceModeState] = useState<TrackBPaceMode>('final_100');
  const [events, setEvents] = useState<SafetyTrainingEvent[]>([]);
  const [gradeOverrides, setGradeOverrides] = useState<GradeHourOverrides>({});
  const [verification, setVerification] = useState<TrackBVerificationResult | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await loadSafetyState();
        if (!active) return;
        if (saved) {
          setSchoolLevelState(saved.schoolLevel);
          setPresets(saved.presets);
          setClasses(saved.classes);
          if (saved.paceMode) setPaceModeState(saved.paceMode);
          if (saved.events) setEvents(saved.events);
          if (saved.gradeOverrides) setGradeOverrides(saved.gradeOverrides);
          setVerification(saved.verification);
        }
      } catch (err) {
        console.warn('Track B 상태 복원 경고:', err);
      } finally {
        if (active) setIsHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persist = useCallback(
    (
      nextLevel: SchoolLevel,
      nextPresets: SafetyArea7Preset[],
      nextClasses: ClassSafetyInput[],
      nextVerification: TrackBVerificationResult | null,
      extra?: {
        paceMode?: TrackBPaceMode;
        events?: SafetyTrainingEvent[];
        gradeOverrides?: GradeHourOverrides;
      }
    ) => {
      saveSafetyState({
        schoolLevel: nextLevel,
        presets: nextPresets,
        classes: nextClasses,
        paceMode: extra?.paceMode ?? paceMode,
        events: extra?.events ?? events,
        gradeOverrides: extra?.gradeOverrides ?? gradeOverrides,
        verification: nextVerification,
      }).catch(() => {});
    },
    [paceMode, events, gradeOverrides]
  );

  const setPaceMode = useCallback(
    (nextMode: TrackBPaceMode) => {
      setPaceModeState(nextMode);
      persist(schoolLevel, presets, classes, verification, { paceMode: nextMode });
    },
    [schoolLevel, presets, classes, verification, persist]
  );

  const changeSchoolLevel = useCallback(
    (level: SchoolLevel) => {
      const nextPresets = getSafety51Presets(level);
      setSchoolLevelState(level);
      setPresets(nextPresets);
      setVerification(null);
      persist(level, nextPresets, classes, null);
    },
    [classes, persist]
  );

  const updatePresetHours = useCallback(
    (code: SafetyArea7Code, requiredHours: number) => {
      const safe = Math.max(0, Math.min(40, Math.round(requiredHours)));
      const nextPresets = presets.map((p) =>
        p.code === code ? { ...p, requiredHours: safe } : p
      );
      setPresets(nextPresets);
      persist(schoolLevel, nextPresets, classes, verification);
    },
    [presets, schoolLevel, classes, verification, persist]
  );

  const ingestSafetyFile = useCallback(
    async (file: File) => {
      setLastError(null);
      setWarnings([]);
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
          const res = await parseClassSafetyExcel(file);
          setWarnings(res.warnings);
          if (res.classes.length === 0) {
            setLastError(
              res.warnings[0] ?? '엑셀 파일에서 학급별 7대 안전교육 실적표를 찾지 못했습니다.'
            );
            return;
          }
          setClasses(res.classes);
          setVerification(null);
          persist(schoolLevel, presets, res.classes, null);
        } else if (lower.endsWith('.hwpx')) {
          const res = await extractClassSafetyFromHwpx(file);
          setWarnings(res.warnings);
          if (res.classes.length === 0) {
            setLastError(
              res.warnings[0] ?? 'HWPX 문서에서 학급별 안전교육 실적표를 찾지 못했습니다.'
            );
            return;
          }
          setClasses(res.classes);
          setVerification(null);
          persist(schoolLevel, presets, res.classes, null);
        } else if (lower.endsWith('.csv') || file.type.includes('csv') || file.type.includes('text')) {
          const res = await parseClassSafetyCsvFile(file);
          setWarnings(res.warnings);
          if (res.classes.length === 0) {
            setLastError('CSV 파일에서 유효한 학급 행을 찾지 못했습니다.');
            return;
          }
          setClasses(res.classes);
          setVerification(null);
          persist(schoolLevel, presets, res.classes, null);
        } else {
          setLastError('Excel(.xlsx/.xls), CSV 또는 HWPX(.hwpx) 형식의 학급 안전교육 실적표 파일을 업로드해 주세요.');
        }
      } catch (err) {
        setLastError(err instanceof Error ? err.message : '파일 파싱 중 오류가 발생했습니다.');
      }
    },
    [schoolLevel, presets, persist]
  );

  const updateClassAreaHours = useCallback(
    (classId: string, areaCode: SafetyArea7Code, nextHours: number) => {
      const safe = Math.max(0, Math.min(50, Number.isFinite(nextHours) ? nextHours : 0));
      const nextClasses = classes.map((cls) =>
        cls.classId === classId
          ? { ...cls, hoursByArea: { ...cls.hoursByArea, [areaCode]: safe } }
          : cls
      );
      setClasses(nextClasses);
      persist(schoolLevel, presets, nextClasses, verification);
    },
    [classes, schoolLevel, presets, verification, persist]
  );

  const loadSampleClasses = useCallback(() => {
    const sample = buildSampleSafetyClasses(schoolLevel);
    setClasses(sample);
    setWarnings([]);
    setLastError(null);
    setVerification(null);
    persist(schoolLevel, presets, sample, null);
  }, [schoolLevel, presets, persist]);

  const clearClasses = useCallback(() => {
    setClasses([]);
    setEvents([]);
    setGradeOverrides({});
    setVerification(null);
    setWarnings([]);
    setLastError(null);
    persist(schoolLevel, presets, [], null, { events: [], gradeOverrides: {} });
  }, [schoolLevel, presets, persist]);

  /**
   * 전교생 또는 특정 학년 학급들에 공동 안전교육 시수 일괄 반영 + 활동 이력 대장(Event Ledger) 기록
   */
  const bulkAddAreaHours = useCallback(
    (params: {
      targetGrade: number | 'ALL';
      areaCode: SafetyArea7Code;
      deltaHours: number;
      date?: string;
      title?: string;
      memo?: string;
    }) => {
      if (classes.length === 0 || !Number.isFinite(params.deltaHours) || params.deltaHours === 0) {
        return 0;
      }
      const { event, nextClasses } = createSafetyTrainingEvent({
        date: params.date ?? new Date().toISOString().slice(0, 10),
        title: params.title?.trim() || '공동 안전교육 일괄 반영',
        targetGrade: params.targetGrade,
        areaCode: params.areaCode,
        hours: params.deltaHours,
        classes,
        memo: params.memo,
      });
      const nextEvents = [event, ...events];
      setClasses(nextClasses);
      setEvents(nextEvents);
      persist(schoolLevel, presets, nextClasses, verification, { events: nextEvents });
      return event.targetClassIds.length;
    },
    [classes, events, schoolLevel, presets, verification, persist]
  );

  const undoSafetyEvent = useCallback(
    (eventId: string) => {
      const { nextEvents, nextClasses, reverted } = revertSafetyTrainingEvent(
        eventId,
        events,
        classes
      );
      if (!reverted) return null;
      setEvents(nextEvents);
      setClasses(nextClasses);
      persist(schoolLevel, presets, nextClasses, verification, { events: nextEvents });
      return reverted;
    },
    [events, classes, schoolLevel, presets, verification, persist]
  );

  const updateGradeOverride = useCallback(
    (grade: number, areaCode: SafetyArea7Code, hours: number | null) => {
      const nextOverrides: GradeHourOverrides = { ...gradeOverrides };
      const cur = { ...(nextOverrides[grade] ?? {}) };
      if (hours === null || !Number.isFinite(hours)) {
        delete cur[areaCode];
      } else {
        cur[areaCode] = Math.max(0, Math.min(40, Math.round(hours)));
      }
      if (Object.keys(cur).length === 0) {
        delete nextOverrides[grade];
      } else {
        nextOverrides[grade] = cur;
      }
      setGradeOverrides(nextOverrides);
      persist(schoolLevel, presets, classes, verification, { gradeOverrides: nextOverrides });
    },
    [gradeOverrides, schoolLevel, presets, classes, verification, persist]
  );

  /**
   * 파일 업로드 없이 UI에서 학년×반 학급 목록 자동 생성 (+ 특수학급 옵션)
   */
  const generateClassGrid = useCallback(
    (params: { maxGrade: number; classesPerGrade: number; includeSpecialClass: boolean }) => {
      const zeroHours = Object.fromEntries(SAFETY_7_ORDER.map((c) => [c, 0])) as Record<
        SafetyArea7Code,
        number
      >;
      const generated: ClassSafetyInput[] = [];
      for (let g = 1; g <= params.maxGrade; g++) {
        for (let c = 1; c <= params.classesPerGrade; c++) {
          generated.push({
            classId: `${g}학년 ${c}반`,
            grade: g,
            classNo: c,
            hoursByArea: { ...zeroHours },
          });
        }
      }
      if (params.includeSpecialClass) {
        generated.push({
          classId: '특수학급(도움반)',
          grade: params.maxGrade + 1,
          classNo: 1,
          hoursByArea: { ...zeroHours },
        });
      }
      setClasses(generated);
      setWarnings([]);
      setLastError(null);
      setVerification(null);
      persist(schoolLevel, presets, generated, null);
      return generated.length;
    },
    [schoolLevel, presets, persist]
  );

  const restoreTrackBFromSnapshot = useCallback(
    (state: {
      schoolLevel: SchoolLevel;
      presets: SafetyArea7Preset[];
      classes: ClassSafetyInput[];
      paceMode?: TrackBPaceMode;
      events?: SafetyTrainingEvent[];
      gradeOverrides?: GradeHourOverrides;
      verification: TrackBVerificationResult | null;
    }) => {
      const nextPace = state.paceMode ?? 'final_100';
      const nextEvents = state.events ?? [];
      const nextOverrides = state.gradeOverrides ?? {};
      setSchoolLevelState(state.schoolLevel);
      setPresets(state.presets);
      setClasses(state.classes);
      setPaceModeState(nextPace);
      setEvents(nextEvents);
      setGradeOverrides(nextOverrides);
      setVerification(state.verification);
      persist(state.schoolLevel, state.presets, state.classes, state.verification, {
        paceMode: nextPace,
        events: nextEvents,
        gradeOverrides: nextOverrides,
      });
    },
    [persist]
  );

  const paceRatio = paceMode === 'semester1_50' ? 0.5 : paceMode === 'mid_75' ? 0.75 : 1;

  const summary = useMemo(
    () => aggregateSafety51(classes, presets, paceRatio, gradeOverrides),
    [classes, presets, paceRatio, gradeOverrides]
  );

  const runVerificationAndRecommend = useCallback(
    async (apiKey: string) => {
      if (classes.length === 0) {
        setLastError('먼저 학급별 안전교육 실적(CSV/.hwpx)을 업로드하거나 샘플 데이터를 불러와 주세요.');
        return;
      }
      setIsVerifying(true);
      setLastError(null);
      try {
        let result: TrackBVerificationResult;
        if (apiKey.trim()) {
          result = await generateTrackBSupplementPlans({
            apiKey,
            schoolLevel,
            summary,
          });
        } else {
          result = buildOfflineSupplementPlans(schoolLevel, summary);
        }
        setVerification(result);
        persist(schoolLevel, presets, classes, result);
      } catch (err) {
        setLastError(
          err instanceof Error
            ? `AI 검산 오류: ${err.message} (오프라인 표준 교안으로 대체할 수 있습니다)`
            : '보충 수업안 생성 중 오류가 발생했습니다.'
        );
      } finally {
        setIsVerifying(false);
      }
    },
    [classes, schoolLevel, summary, presets, persist]
  );

  const runOfflineRecommend = useCallback(() => {
    if (classes.length === 0) return;
    const result = buildOfflineSupplementPlans(schoolLevel, summary);
    setVerification(result);
    setLastError(null);
    persist(schoolLevel, presets, classes, result);
  }, [classes, schoolLevel, summary, presets, persist]);

  return {
    schoolLevel,
    changeSchoolLevel,
    presets,
    updatePresetHours,
    classes,
    paceMode,
    setPaceMode,
    events,
    gradeOverrides,
    summary,
    verification,
    warnings,
    isVerifying,
    isHydrated,
    lastError,
    setLastError,
    ingestSafetyFile,
    updateClassAreaHours,
    bulkAddAreaHours,
    undoSafetyEvent,
    updateGradeOverride,
    generateClassGrid,
    restoreTrackBFromSnapshot,
    loadSampleClasses,
    clearClasses,
    runVerificationAndRecommend,
    runOfflineRecommend,
  };
}
