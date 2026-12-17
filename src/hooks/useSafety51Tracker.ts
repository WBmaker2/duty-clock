import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSafety51Presets } from '../constants/safety51Presets';
import type {
  ClassSafetyInput,
  SafetyArea7Code,
  SafetyArea7Preset,
  SchoolLevel,
  TrackBVerificationResult,
} from '../types/dutyClock';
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
import { loadSafetyState, saveSafetyState } from '../services/storage/dutyDb';

export function useSafety51Tracker() {
  const [schoolLevel, setSchoolLevelState] = useState<SchoolLevel>('elementary');
  const [presets, setPresets] = useState<SafetyArea7Preset[]>(() =>
    getSafety51Presets('elementary')
  );
  const [classes, setClasses] = useState<ClassSafetyInput[]>([]);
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
      nextVerification: TrackBVerificationResult | null
    ) => {
      saveSafetyState({
        schoolLevel: nextLevel,
        presets: nextPresets,
        classes: nextClasses,
        verification: nextVerification,
      }).catch(() => {});
    },
    []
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
        if (lower.endsWith('.hwpx')) {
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
          setLastError('CSV 또는 HWPX(.hwpx) 형식의 학급 안전교육 실적표 파일을 업로드해 주세요.');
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
    setVerification(null);
    setWarnings([]);
    setLastError(null);
    persist(schoolLevel, presets, [], null);
  }, [schoolLevel, presets, persist]);

  const summary = useMemo(
    () => aggregateSafety51(classes, presets),
    [classes, presets]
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
    summary,
    verification,
    warnings,
    isVerifying,
    isHydrated,
    lastError,
    setLastError,
    ingestSafetyFile,
    updateClassAreaHours,
    loadSampleClasses,
    clearClasses,
    runVerificationAndRecommend,
    runOfflineRecommend,
  };
}
