import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cloneDefaultLegalPresets,
  DEFAULT_MASK_REGIONS,
  MASK_PRESETS,
} from '../constants/legalTrainingPresets';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  MaskPresetId,
  MaskRegion,
  ParsedCertificate,
  StaffMappingEntry,
  UploadedCertItem,
} from '../types/dutyClock';
import { aggregateStaffCompliance } from '../services/aggregator/hoursAggregator';
import {
  runCertOcrBatchQueue,
  type BatchQueueProgress,
} from '../services/gemini/certOcrBatchQueue';
import { reverifyLowConfidenceCertificate } from '../services/gemini/supplementRecommender';
import {
  generateDemoCertificateImage,
  processAndMaskCertificatePages,
  remaskFromOriginalDataUrl,
} from '../services/privacy/certCanvasMasker';
import { tryParseCertificateFromPdfText } from '../services/privacy/localPdfCertParser';
import { LocalStaffMap } from '../services/privacy/staffAnonymizer';
import {
  clearAllTrackAData,
  deleteCertRecords,
  loadLegalPresets,
  loadParsedCerts,
  loadStaffMapping,
  loadUploadedCerts,
  saveLegalPresets,
  saveParsedCerts,
  saveStaffMapping,
  saveUploadedCerts,
} from '../services/storage/dutyDb';

export function useCertOcrQueue(periodConfig: AcademicPeriodConfig) {
  const staffMapRef = useRef<LocalStaffMap>(new LocalStaffMap());
  const abortRef = useRef<AbortController | null>(null);

  const [staffMapVersion, setStaffMapVersion] = useState(0);
  const [presets, setPresets] = useState<LegalTrainingPreset[]>(cloneDefaultLegalPresets);
  const [maskPresetId, setMaskPresetId] = useState<MaskPresetId>('standard_top');
  const [maskRegions, setMaskRegions] = useState<MaskRegion[]>(DEFAULT_MASK_REGIONS);
  const [applyMask, setApplyMask] = useState(true);

  const [uploadedCerts, setUploadedCerts] = useState<UploadedCertItem[]>([]);
  const [parsedCerts, setParsedCerts] = useState<ParsedCertificate[]>([]);
  const [isMasking, setIsMasking] = useState(false);
  const [maskingStatus, setMaskingStatus] = useState('');
  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [queueProgress, setQueueProgress] = useState<BatchQueueProgress | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastInfoMessage, setLastInfoMessage] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  // IndexedDB 체크포인트 복원
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedCerts, savedParsed, savedStaff, savedPresets] = await Promise.all([
          loadUploadedCerts(),
          loadParsedCerts(),
          loadStaffMapping(),
          loadLegalPresets(),
        ]);
        if (!active) return;

        if (savedStaff.length > 0) {
          staffMapRef.current = new LocalStaffMap(savedStaff);
          setStaffMapVersion((v) => v + 1);
        }
        if (savedPresets && savedPresets.length > 0) {
          setPresets(savedPresets);
        }
        setUploadedCerts(savedCerts);
        setParsedCerts(savedParsed);
      } catch (err) {
        console.warn('IndexedDB 로드 경고:', err);
      } finally {
        if (active) setIsHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const updatePresets = useCallback((next: LegalTrainingPreset[]) => {
    setPresets(next);
    saveLegalPresets(next).catch(() => {});
  }, []);

  const selectMaskPreset = useCallback((presetId: MaskPresetId) => {
    setMaskPresetId(presetId);
    const found = MASK_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setMaskRegions(found.regions.map((r) => ({ ...r })));
    }
  }, []);

  const nextCertSequence = useCallback((): number => {
    let maxNum = 0;
    for (const item of uploadedCerts) {
      const m = item.certId.match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    for (const p of parsedCerts) {
      const m = p.certId.match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return maxNum;
  }, [uploadedCerts, parsedCerts]);

  /**
   * 다건 파일 / 폴더 업로드 → 멀티페이지 PDF 전 페이지 분할 + 로컬 텍스트 우선 판독 + Canvas 개인정보 마스킹
   */
  const ingestFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter((f) => {
        const lower = f.name.toLowerCase();
        return (
          f.type === 'application/pdf' ||
          f.type.startsWith('image/') ||
          /\.(pdf|png|jpe?g|webp)$/i.test(lower)
        );
      });

      if (files.length === 0) {
        setLastError('지원되는 이수증 파일(PDF, JPG, PNG, WebP)이 선택되지 않았습니다.');
        return;
      }

      setIsMasking(true);
      setLastError(null);
      setLastInfoMessage(null);
      const newItems: UploadedCertItem[] = [];
      const locallyParsedItems: ParsedCertificate[] = [];
      let seq = nextCertSequence();
      let multiPageCount = 0;

      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          setMaskingStatus(
            `로컬 개인정보 마스킹·멀티페이지 PDF 분석 중 (${i + 1}/${files.length})...`
          );

          const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
          const knownRealNames = staffMapRef.current.getAllRealNames();
          const pages = await processAndMaskCertificatePages(
            file,
            maskRegions,
            applyMask,
            knownRealNames
          );
          if (pages.length > 1) multiPageCount += 1;

          for (const processed of pages) {
            seq += 1;
            const certId = `CERT-${String(seq).padStart(3, '0')}`;
            const { staffAnonId, sanitizedFileName } = staffMapRef.current.registerFromFile(
              file.name,
              certId,
              relativePath
            );

            // 디지털 PDF 텍스트 레이어가 충분하면 로컬 0원 즉시 판독 시도
            let localParsed: ParsedCertificate | null = null;
            if (processed.sanitizedPdfText) {
              localParsed = tryParseCertificateFromPdfText({
                certId,
                staffAnonId,
                sanitizedText: processed.sanitizedPdfText,
                presets,
              });
            }

            if (localParsed) {
              locallyParsedItems.push(localParsed);
            }

            newItems.push({
              certId,
              staffAnonId,
              sanitizedFileName,
              maskedBase64Jpeg: processed.maskedBase64Jpeg,
              previewDataUrl: processed.previewDataUrl,
              originalDataUrl: processed.originalDataUrl,
              sanitizedPdfText: processed.sanitizedPdfText,
              sourceType: processed.sourceType,
              pageNumber: processed.pageNumber,
              totalPages: processed.totalPages,
              width: processed.width,
              height: processed.height,
              fileSizeBytes: processed.fileSizeBytes,
              maskRegionsApplied: applyMask ? [...maskRegions] : [],
              status: localParsed ? 'done' : 'pending',
              uploadedAt: new Date().toISOString(),
            });
          }
        }

        setUploadedCerts((prev) => [...prev, ...newItems]);
        if (locallyParsedItems.length > 0) {
          setParsedCerts((prev) =>
            [...prev, ...locallyParsedItems].sort((a, b) => a.certId.localeCompare(b.certId))
          );
        }
        setStaffMapVersion((v) => v + 1);

        await Promise.all([
          saveUploadedCerts(newItems),
          locallyParsedItems.length > 0 ? saveParsedCerts(locallyParsedItems) : Promise.resolve(),
          saveStaffMapping(staffMapRef.current.toSerializable()),
        ]);

        const notes: string[] = [`총 ${newItems.length}페이지 적재 완료`];
        if (multiPageCount > 0) {
          notes.push(`멀티페이지 PDF ${multiPageCount}건 자동 분할`);
        }
        if (locallyParsedItems.length > 0) {
          notes.push(`디지털 PDF ${locallyParsedItems.length}건 로컬 0원 즉시 판독 완료`);
        }
        setLastInfoMessage(notes.join(' · '));
      } catch (err) {
        setLastError(err instanceof Error ? err.message : '파일 전처리 중 오류가 발생했습니다.');
      } finally {
        setIsMasking(false);
        setMaskingStatus('');
      }
    },
    [nextCertSequence, maskRegions, applyMask, presets]
  );

  /**
   * 기존 업로드된 이수증에 새 마스킹 영역을 재적용
   */
  const remaskCertificates = useCallback(
    async (
      nextRegions: MaskRegion[],
      nextApplyMask: boolean,
      targetCertId?: string
    ): Promise<number> => {
      setMaskRegions(nextRegions.map((r) => ({ ...r })));
      setApplyMask(nextApplyMask);

      const targets = uploadedCerts.filter(
        (u) => (!targetCertId || u.certId === targetCertId) && Boolean(u.originalDataUrl)
      );
      if (targets.length === 0) return 0;

      setIsMasking(true);
      setMaskingStatus(`로컬 마스킹 재적용 중 (${targets.length}건)...`);
      try {
        const updatedList: UploadedCertItem[] = [];
        for (const item of targets) {
          const res = await remaskFromOriginalDataUrl(
            item.originalDataUrl!,
            nextRegions,
            nextApplyMask
          );
          updatedList.push({
            ...item,
            maskedBase64Jpeg: res.maskedBase64Jpeg,
            previewDataUrl: res.previewDataUrl,
            fileSizeBytes: res.fileSizeBytes,
            maskRegionsApplied: nextApplyMask ? nextRegions.map((r) => ({ ...r })) : [],
          });
        }
        const updateMap = new Map(updatedList.map((u) => [u.certId, u]));
        setUploadedCerts((prev) => prev.map((it) => updateMap.get(it.certId) ?? it));
        await saveUploadedCerts(updatedList);
        return updatedList.length;
      } finally {
        setIsMasking(false);
        setMaskingStatus('');
      }
    },
    [uploadedCerts]
  );

  /**
   * 교직원 명부(Roster) 일괄 등록 / 수정 / 삭제
   */
  const importStaffRoster = useCallback(async (rawText: string) => {
    const res = staffMapRef.current.importRosterLines(rawText);
    setStaffMapVersion((v) => v + 1);
    await saveStaffMapping(staffMapRef.current.toSerializable());
    return res;
  }, []);

  const updateStaffEntry = useCallback(
    async (
      anonId: string,
      patch: { realName?: string; department?: string; exemptNote?: string }
    ) => {
      staffMapRef.current.updateStaffEntry(anonId, patch);
      setStaffMapVersion((v) => v + 1);
      await saveStaffMapping(staffMapRef.current.toSerializable());
    },
    []
  );

  const removeStaffEntry = useCallback(async (anonId: string) => {
    staffMapRef.current.removeStaffEntry(anonId);
    setStaffMapVersion((v) => v + 1);
    await saveStaffMapping(staffMapRef.current.toSerializable());
  }, []);

  /**
   * 교내 집합연수(강사 초빙 단체 이수) 일괄 등록
   */
  const registerGroupTraining = useCallback(
    async (params: {
      courseTitle: string;
      categoryCodes: string[];
      durationMinutes: number;
      completionDate: string;
      issuer: string;
      targetStaffAnonIds: string[];
      areaMinutesBreakdown?: Record<string, number>;
    }): Promise<number> => {
      if (params.targetStaffAnonIds.length === 0 || params.categoryCodes.length === 0) {
        return 0;
      }
      let seq = nextCertSequence();
      const created: ParsedCertificate[] = params.targetStaffAnonIds.map((staffAnonId) => {
        seq += 1;
        return {
          certId: `GRP-${String(seq).padStart(3, '0')}`,
          staffAnonId,
          courseTitle: params.courseTitle.trim(),
          matchedCategoryCodes: [...params.categoryCodes],
          durationMinutes: params.durationMinutes,
          areaMinutesBreakdown: params.areaMinutesBreakdown,
          completionDate: params.completionDate,
          certificateNo: null,
          issuer: params.issuer.trim() || `${periodConfig.schoolName} 집합연수`,
          ocrConfidence: 'HIGH',
          ocrNote: '교내 집합연수(출석부 확인) 일괄 등록',
          manuallyVerified: true,
          recordSource: 'group_training',
        };
      });

      setParsedCerts((prev) =>
        [...prev, ...created].sort((a, b) => a.certId.localeCompare(b.certId))
      );
      await saveParsedCerts(created);
      return created.length;
    },
    [nextCertSequence, periodConfig.schoolName]
  );

  /**
   * Stage 1 배치 OCR 시작 / 이어하기
   */
  const startBatchOcr = useCallback(
    async (apiKey: string) => {
      if (isRunningOcr) return;
      if (!apiKey.trim()) {
        setLastError('상단 [API 키 & 설정]에서 Google AI Studio API 키를 먼저 입력해 주세요.');
        return;
      }

      const pendingCount = uploadedCerts.filter((c) => c.status !== 'done').length;
      if (pendingCount === 0) {
        setLastError('판독 대기 중인 이수증이 없습니다. 새 이수증을 업로드해 주세요.');
        return;
      }

      setIsRunningOcr(true);
      setLastError(null);
      abortRef.current = new AbortController();

      try {
        await runCertOcrBatchQueue({
          apiKey,
          items: uploadedCerts,
          presets,
          staffMap: staffMapRef.current,
          signal: abortRef.current.signal,
          onProgress: (prog) => setQueueProgress(prog),
          onBatchComplete: (updatedBatch, newlyParsed) => {
            const updateMap = new Map(updatedBatch.map((u) => [u.certId, u]));
            setUploadedCerts((prev) =>
              prev.map((item) => updateMap.get(item.certId) ?? item)
            );
            if (newlyParsed.length > 0) {
              setParsedCerts((prev) => {
                const map = new Map(prev.map((p) => [p.certId, p]));
                for (const item of newlyParsed) {
                  map.set(item.certId, { ...item, recordSource: 'ocr' });
                }
                return Array.from(map.values()).sort((a, b) =>
                  a.certId.localeCompare(b.certId)
                );
              });
            }
          },
        });
      } catch (err) {
        setLastError(err instanceof Error ? err.message : '배치 OCR 중 오류가 발생했습니다.');
      } finally {
        setIsRunningOcr(false);
        abortRef.current = null;
      }
    },
    [isRunningOcr, uploadedCerts, presets]
  );

  const stopBatchOcr = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /**
   * Stage 1.5: 저신뢰 이수증 정밀 확대 재판독 (Code Execution Zoom & Inspect)
   */
  const runZoomReverify = useCallback(
    async (apiKey: string, certId: string): Promise<{ certificate: ParsedCertificate; summary: string }> => {
      const targetItem = uploadedCerts.find((c) => c.certId === certId);
      if (!targetItem) throw new Error('대상 이수증 이미지를 찾을 수 없습니다.');
      const prevParsed = parsedCerts.find((p) => p.certId === certId);

      const { certificate, zoomInspectionSummary } = await reverifyLowConfidenceCertificate({
        apiKey,
        item: targetItem,
        previousResult: prevParsed,
        presets,
        staffMap: staffMapRef.current,
      });

      setParsedCerts((prev) => {
        const next = prev.some((p) => p.certId === certId)
          ? prev.map((p) => (p.certId === certId ? certificate : p))
          : [...prev, certificate];
        saveParsedCerts(next).catch(() => {});
        return next;
      });

      return { certificate, summary: zoomInspectionSummary };
    },
    [uploadedCerts, parsedCerts, presets]
  );

  /**
   * 검수 모달에서 수동 확정/수정 저장 (소유자 변경 포함)
   */
  const updateParsedCertificate = useCallback((updated: ParsedCertificate) => {
    setParsedCerts((prev) => {
      const next = prev.some((p) => p.certId === updated.certId)
        ? prev.map((p) => (p.certId === updated.certId ? updated : p))
        : [...prev, updated];
      saveParsedCerts(next).catch(() => {});
      return next;
    });
    // 업로드 아이템의 소유자(staffAnonId)도 동기화
    setUploadedCerts((prev) => {
      let changed = false;
      const next = prev.map((u) => {
        if (u.certId === updated.certId && u.staffAnonId !== updated.staffAnonId) {
          changed = true;
          return { ...u, staffAnonId: updated.staffAnonId };
        }
        return u;
      });
      if (changed) {
        saveUploadedCerts(next).catch(() => {});
      }
      return next;
    });
  }, []);

  /**
   * 개별 이수증 삭제
   */
  const deleteCertificate = useCallback(async (certId: string) => {
    setUploadedCerts((prev) => prev.filter((u) => u.certId !== certId));
    setParsedCerts((prev) => prev.filter((p) => p.certId !== certId));
    await deleteCertRecords([certId]);
  }, []);

  /**
   * 스냅샷 복원용 Track A 상태 덮어쓰기
   */
  const restoreTrackAFromSnapshot = useCallback(
    async (data: {
      legalPresets: LegalTrainingPreset[];
      staffMapping: StaffMappingEntry[];
      parsedCerts: ParsedCertificate[];
    }) => {
      await clearAllTrackAData();
      staffMapRef.current = new LocalStaffMap(data.staffMapping);
      setPresets(data.legalPresets);
      setUploadedCerts([]);
      setParsedCerts(data.parsedCerts);
      setStaffMapVersion((v) => v + 1);
      await Promise.all([
        saveLegalPresets(data.legalPresets),
        saveStaffMapping(data.staffMapping),
        saveParsedCerts(data.parsedCerts),
      ]);
    },
    []
  );

  /**
   * 실사용 시연용 가상 이수증 세트 불러오기
   * (미제출 교직원 1명 포함 명부, 4대폭력 통합 240분, 중복 발급번호, 작년 만료, 저신뢰 흐린 스캔본 포함)
   */
  const loadDemoData = useCallback(async () => {
    setIsMasking(true);
    setLastError(null);
    setLastInfoMessage(null);
    staffMapRef.current.clear();

    // 교직원 명부 선등록 (완전 미제출자 정다은 포함하여 현실적인 학교 모수 시연)
    staffMapRef.current.getOrCreateAnonId('김민지', '교원(1학년)');
    staffMapRef.current.getOrCreateAnonId('이준호', '교원(3학년)');
    staffMapRef.current.getOrCreateAnonId('박서연', '교원(5학년)');
    staffMapRef.current.getOrCreateAnonId('최현우', '행정실');
    staffMapRef.current.getOrCreateAnonId('정다은', '교육공무직', '미제출 확인 필요');

    const y = periodConfig.year;
    const demoSpecs = [
      {
        realName: '김민지',
        issuer: '중앙교육연수원',
        courseTitle: `${y} 교직원 4대 폭력 예방 통합 연수`,
        codes: ['VIOLENCE_4'],
        durationMinutes: 240,
        durationText: '4시간 (240분)',
        completionDate: `${y}-05-14`,
        certificateNo: `NETI-${y}-10041`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '김민지',
        issuer: '중앙교육연수원',
        courseTitle: '아동학대 및 긴급복지 신고의무자 통합교육',
        codes: ['CHILD_ABUSE', 'WELFARE'],
        durationMinutes: 120,
        durationText: '2시간 (120분)',
        completionDate: `${y}-06-02`,
        certificateNo: `NETI-${y}-10088`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '김민지',
        issuer: '시도교육연수원',
        courseTitle: '직장 내 장애인 인식개선·개인정보보호 통합 직무연수',
        codes: ['DISABILITY', 'PRIVACY'],
        durationMinutes: 120,
        durationText: '2시간 (120분)',
        completionDate: `${y}-08-21`,
        certificateNo: `EDU-${y}-44102`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '김민지',
        issuer: '국민권익위원회 청렴연수원',
        courseTitle: '공직자 청렴·부패방지 및 이해충돌방지 교육',
        codes: ['INTEGRITY'],
        durationMinutes: 120,
        durationText: '2시간 (120분)',
        completionDate: `${y}-08-28`,
        certificateNo: `ACRC-${y}-44199`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '김민지',
        issuer: '대한적십자사',
        courseTitle: '교직원 응급처치 및 심폐소생술(CPR) 실습과정',
        codes: ['CPR'],
        durationMinutes: 180,
        durationText: '3시간',
        completionDate: `${y}-09-12`,
        certificateNo: `KRC-${y}-88712`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '김민지',
        issuer: '에듀넷 티-클리어',
        courseTitle: '학교폭력 예방 어울림 교직원 연수',
        codes: ['SCHOOL_VIOLENCE'],
        durationMinutes: 60,
        durationText: '1시간',
        completionDate: `${y}-09-18`,
        certificateNo: `EDUNET-${y}-3112`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '이준호',
        issuer: '중앙교육연수원',
        courseTitle: '아동학대 신고의무자 교육',
        codes: ['CHILD_ABUSE'],
        durationMinutes: 60,
        durationText: '1시간',
        completionDate: `${y}-04-10`,
        certificateNo: `NETI-${y}-20991`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '이준호',
        issuer: '중앙교육연수원',
        courseTitle: '아동학대 신고의무자 교육 (중복 제출본)',
        codes: ['CHILD_ABUSE'],
        durationMinutes: 60,
        durationText: '1시간',
        completionDate: `${y}-04-10`,
        certificateNo: `NETI-${y}-20991`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '이준호',
        issuer: '시도교육연수원',
        courseTitle: '공직자 청렴 및 이해충돌방지 교육 (1차)',
        codes: ['INTEGRITY'],
        durationMinutes: 60,
        durationText: '1시간',
        completionDate: `${y}-07-15`,
        certificateNo: `EDU-${y}-55190`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '이준호',
        issuer: '시도교육연수원',
        courseTitle: '4대 폭력 예방 통합교육 (전년도 이수증)',
        codes: ['VIOLENCE_4'],
        durationMinutes: 240,
        durationText: '4시간',
        completionDate: `${y - 1}-11-10`,
        certificateNo: `EDU-${y - 1}-99012`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '박서연',
        issuer: '한국장애인고용공단',
        courseTitle: '직장 내 장애인 인식개선 교육 (흐린 스캔본)',
        codes: ['DISABILITY'],
        durationMinutes: 60,
        durationText: '1시간 (60분)',
        completionDate: `${y}-10-03`,
        certificateNo: `KEAD-${y}-7721`,
        confidence: 'LOW_CHECK_NEEDED' as const,
        blurry: true,
        ocrNote: '스캔 해상도가 낮아 이수시간(60분) 및 발급번호 정밀 확인이 필요합니다.',
      },
      {
        realName: '박서연',
        issuer: '중앙교육연수원',
        courseTitle: '개인정보보호 및 정보보안 기본과정',
        codes: ['PRIVACY'],
        durationMinutes: 60,
        durationText: '1시간',
        completionDate: `${y}-05-25`,
        certificateNo: `NETI-${y}-31205`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '박서연',
        issuer: '중앙교육연수원',
        courseTitle: '긴급복지지원 신고의무자 및 학교폭력 예방',
        codes: ['WELFARE', 'SCHOOL_VIOLENCE'],
        durationMinutes: 120,
        durationText: '2시간',
        completionDate: `${y}-06-18`,
        certificateNo: `NETI-${y}-31900`,
        confidence: 'MEDIUM' as const,
      },
      {
        realName: '최현우',
        issuer: '대한심폐소생협회',
        courseTitle: '교직원 응급처치 및 심폐소생술(AED 포함)',
        codes: ['CPR'],
        durationMinutes: 180,
        durationText: '3시간',
        completionDate: `${y}-08-05`,
        certificateNo: `KACPR-${y}-6104`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '최현우',
        issuer: '국민권익위원회 청렴연수원',
        courseTitle: '부패방지 및 이해충돌방지법 핵심 과정',
        codes: ['INTEGRITY'],
        durationMinutes: 120,
        durationText: '2시간',
        completionDate: `${y}-09-02`,
        certificateNo: `ACRC-${y}-4821`,
        confidence: 'HIGH' as const,
      },
      {
        realName: '최현우',
        issuer: '양성평등교육진흥원',
        courseTitle: '4대 폭력 예방 통합연수',
        codes: ['VIOLENCE_4'],
        durationMinutes: 240,
        durationText: '4시간',
        completionDate: `${y}-10-11`,
        certificateNo: `KIGEPE-${y}-7301`,
        confidence: 'HIGH' as const,
      },
    ];

    const demoUploaded: UploadedCertItem[] = [];
    const demoParsed: ParsedCertificate[] = [];

    demoSpecs.forEach((spec, idx) => {
      const certId = `CERT-${String(idx + 1).padStart(3, '0')}`;
      const staffAnonId = staffMapRef.current.getOrCreateAnonId(spec.realName);
      const rendered = generateDemoCertificateImage({
        issuer: spec.issuer,
        courseTitle: spec.courseTitle,
        durationText: spec.durationText,
        completionDate: spec.completionDate,
        certificateNo: spec.certificateNo,
        blurry: spec.blurry,
        maskRegions: applyMask ? maskRegions : [],
      });

      demoUploaded.push({
        certId,
        staffAnonId,
        sanitizedFileName: `${certId}_${staffAnonId.replace(/\s+/g, '')}.jpg`,
        maskedBase64Jpeg: rendered.maskedBase64Jpeg,
        previewDataUrl: rendered.previewDataUrl,
        originalDataUrl: rendered.originalDataUrl,
        sourceType: 'image',
        pageNumber: 1,
        totalPages: 1,
        width: rendered.width,
        height: rendered.height,
        fileSizeBytes: Math.round((rendered.maskedBase64Jpeg.length * 3) / 4),
        maskRegionsApplied: applyMask ? [...maskRegions] : [],
        status: 'done',
        uploadedAt: new Date().toISOString(),
      });

      demoParsed.push({
        certId,
        staffAnonId,
        courseTitle: spec.courseTitle,
        matchedCategoryCodes: spec.codes,
        durationMinutes: spec.durationMinutes,
        completionDate: spec.completionDate,
        certificateNo: spec.certificateNo,
        issuer: spec.issuer,
        ocrConfidence: spec.confidence,
        ocrNote: spec.ocrNote,
        recordSource: 'ocr',
      });
    });

    await clearAllTrackAData();
    await Promise.all([
      saveUploadedCerts(demoUploaded),
      saveParsedCerts(demoParsed),
      saveStaffMapping(staffMapRef.current.toSerializable()),
    ]);

    setUploadedCerts(demoUploaded);
    setParsedCerts(demoParsed);
    setStaffMapVersion((v) => v + 1);
    setQueueProgress(null);
    setIsMasking(false);
  }, [periodConfig.year, applyMask, maskRegions]);

  const clearAll = useCallback(async () => {
    staffMapRef.current.clear();
    setUploadedCerts([]);
    setParsedCerts([]);
    setQueueProgress(null);
    setLastError(null);
    setLastInfoMessage(null);
    setStaffMapVersion((v) => v + 1);
    await clearAllTrackAData();
  }, []);

  const summary = useMemo(() => {
    const knownStaffIds = staffMapRef.current.getAllEntries().map((e) => e.anonId);
    return aggregateStaffCompliance(
      parsedCerts,
      presets,
      periodConfig.year,
      periodConfig.mode,
      knownStaffIds
    );
    // staffMapVersion forces recomputation when local staff entries change
  }, [parsedCerts, presets, periodConfig.year, periodConfig.mode, staffMapVersion]);

  const lowConfidenceItems = useMemo(() => {
    return parsedCerts
      .filter((p) => p.ocrConfidence === 'LOW_CHECK_NEEDED' && !p.manuallyVerified)
      .map((parsed) => ({
        parsed,
        uploaded: uploadedCerts.find((u) => u.certId === parsed.certId),
      }));
  }, [parsedCerts, uploadedCerts]);

  const pendingOcrCount = useMemo(
    () => uploadedCerts.filter((c) => c.status !== 'done').length,
    [uploadedCerts]
  );

  return {
    staffMap: staffMapRef.current,
    staffMapVersion,
    presets,
    updatePresets,
    maskPresetId,
    selectMaskPreset,
    maskRegions,
    setMaskRegions,
    applyMask,
    setApplyMask,
    uploadedCerts,
    parsedCerts,
    summary,
    lowConfidenceItems,
    pendingOcrCount,
    isHydrated,
    isMasking,
    maskingStatus,
    isRunningOcr,
    queueProgress,
    lastError,
    setLastError,
    lastInfoMessage,
    ingestFiles,
    remaskCertificates,
    importStaffRoster,
    updateStaffEntry,
    removeStaffEntry,
    registerGroupTraining,
    startBatchOcr,
    stopBatchOcr,
    runZoomReverify,
    updateParsedCertificate,
    deleteCertificate,
    restoreTrackAFromSnapshot,
    loadDemoData,
    clearAll,
  };
}
