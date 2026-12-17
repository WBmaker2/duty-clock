import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, SearchCheck, Trash2, X, ZoomIn } from 'lucide-react';
import type {
  LegalTrainingPreset,
  ParsedCertificate,
  StaffMappingEntry,
  UploadedCertItem,
} from '../../types/dutyClock';

interface LowConfidenceReviewModalProps {
  open: boolean;
  onClose: () => void;
  parsed: ParsedCertificate | null;
  uploaded?: UploadedCertItem;
  presets: LegalTrainingPreset[];
  staffEntries: StaffMappingEntry[];
  revealRealNames: boolean;
  hasApiKey: boolean;
  onZoomReverify: (certId: string) => Promise<{ certificate: ParsedCertificate; summary: string }>;
  onSaveVerified: (updated: ParsedCertificate) => void;
  onDeleteCert: (certId: string) => void;
}

export function LowConfidenceReviewModal({
  open,
  onClose,
  parsed,
  uploaded,
  presets,
  staffEntries,
  revealRealNames,
  hasApiKey,
  onZoomReverify,
  onSaveVerified,
  onDeleteCert,
}: LowConfidenceReviewModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [draft, setDraft] = useState<ParsedCertificate | null>(parsed);
  const [isZooming, setIsZooming] = useState(false);
  const [zoomMessage, setZoomMessage] = useState<string | null>(null);
  const [zoomError, setZoomError] = useState<string | null>(null);
  const [magnified, setMagnified] = useState(false);

  useEffect(() => {
    setDraft(parsed ? { ...parsed, matchedCategoryCodes: [...parsed.matchedCategoryCodes] } : null);
    setZoomMessage(null);
    setZoomError(null);
    setMagnified(false);
  }, [parsed, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && parsed && !dialog.open) {
      dialog.showModal();
    } else if ((!open || !parsed) && dialog.open) {
      dialog.close();
    }
  }, [open, parsed]);

  if (!draft) {
    return <dialog ref={dialogRef} className="hidden" />;
  }

  const handleToggleCode = (code: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const exists = prev.matchedCategoryCodes.includes(code);
      const nextCodes = exists
        ? prev.matchedCategoryCodes.filter((c) => c !== code)
        : [...prev.matchedCategoryCodes.filter((c) => c !== 'OTHER'), code];
      return {
        ...prev,
        matchedCategoryCodes: nextCodes.length > 0 ? nextCodes : ['OTHER'],
      };
    });
  };

  const handleRunZoom = async () => {
    if (!hasApiKey) {
      setZoomError('정밀 확대 재판독(Code Execution)을 실행하려면 먼저 Gemini API 키를 입력해 주세요.');
      return;
    }
    setIsZooming(true);
    setZoomError(null);
    setZoomMessage(null);
    try {
      const { certificate, summary } = await onZoomReverify(draft.certId);
      setDraft({ ...certificate, matchedCategoryCodes: [...certificate.matchedCategoryCodes] });
      setZoomMessage(summary);
    } catch (err) {
      setZoomError(err instanceof Error ? err.message : '정밀 확대 재판독 중 오류가 발생했습니다.');
    } finally {
      setIsZooming(false);
    }
  };

  const handleConfirm = () => {
    onSaveVerified({
      ...draft,
      ocrConfidence: 'HIGH',
      manuallyVerified: true,
    });
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="review-modal-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="w-[min(96vw,1000px)]"
    >
      <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                {draft.certId}
              </span>
              <span className="text-xs font-semibold text-slate-600">{draft.staffAnonId}</span>
              <h1 id="review-modal-title" className="text-base font-bold text-slate-900">
                이수증 원본 대조 및 정밀 검수
              </h1>
            </div>
            {draft.ocrNote && (
              <p className="mt-1 text-xs text-amber-700">AI 메모: {draft.ocrNote}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="검수 모달 닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Split Content */}
        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 md:grid-cols-12">
          {/* 좌측: 마스킹된 이수증 이미지 미리보기 */}
          <div className="flex flex-col gap-2 md:col-span-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                마스킹 적용 이수증 미리보기
              </span>
              <button
                type="button"
                onClick={() => setMagnified((m) => !m)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                <span>{magnified ? '화면 맞춤' : '확대 보기'}</span>
              </button>
            </div>
            <div className="flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-3">
              {uploaded?.previewDataUrl ? (
                <img
                  src={uploaded.previewDataUrl}
                  alt={`${draft.certId} 마스킹된 이수증`}
                  className={`mx-auto rounded-lg shadow-sm transition-transform ${
                    magnified ? 'w-[155%] max-w-none' : 'max-h-[480px] w-auto object-contain'
                  }`}
                />
              ) : (
                <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                  미리보기 이미지가 없습니다.
                </div>
              )}
            </div>

            {/* Stage 1.5 Zoom & Inspect Trigger */}
            <button
              type="button"
              onClick={handleRunZoom}
              disabled={isZooming}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-800 transition-colors hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
            >
              {isZooming ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <SearchCheck className="h-4 w-4" />
              )}
              <span>
                {isZooming
                  ? 'Python Code Execution 확대·회전 재판독 중...'
                  : '정밀 확대 재판독 (Stage 1.5 Code Execution)'}
              </span>
            </button>

            {zoomMessage && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {zoomMessage}
              </p>
            )}
            {zoomError && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{zoomError}</p>
            )}
          </div>

          {/* 우측: OCR 판독 결과 편집 폼 */}
          <div className="space-y-4 md:col-span-6">
            {/* 소유자(교직원) 재할당 */}
            <label className="block">
              <span className="text-xs font-semibold text-slate-700">귀속 교직원 (소유자 변경 가능)</span>
              <select
                value={draft.staffAnonId}
                onChange={(e) => setDraft({ ...draft, staffAnonId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
              >
                {staffEntries.map((s) => (
                  <option key={s.anonId} value={s.anonId}>
                    {revealRealNames
                      ? `${s.realName}${s.department ? `/${s.department}` : ''} (${s.anonId})`
                      : `${s.anonId}${s.department ? ` · ${s.department}` : ''}`}
                  </option>
                ))}
                {!staffEntries.some((s) => s.anonId === draft.staffAnonId) && (
                  <option value={draft.staffAnonId}>{draft.staffAnonId}</option>
                )}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">과정명</span>
              <input
                type="text"
                value={draft.courseTitle}
                onChange={(e) => setDraft({ ...draft, courseTitle: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">이수 시간 (분 단위 정수)</span>
                <input
                  type="number"
                  min={0}
                  max={6000}
                  step={30}
                  value={draft.durationMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, durationMinutes: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
                />
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  1시간 = 60분 · 4시간 = 240분
                </span>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">이수 완료일</span>
                <input
                  type="date"
                  value={draft.completionDate}
                  onChange={(e) => setDraft({ ...draft, completionDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">발급기관</span>
                <input
                  type="text"
                  value={draft.issuer}
                  onChange={(e) => setDraft({ ...draft, issuer: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">발급번호 (중복 판별용)</span>
                <input
                  type="text"
                  value={draft.certificateNo ?? ''}
                  onChange={(e) =>
                    setDraft({ ...draft, certificateNo: e.target.value.trim() || null })
                  }
                  placeholder="없으면 비워둠"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </label>
            </div>

            {/* 법정의무교육 영역 매핑 */}
            <div>
              <span className="text-xs font-semibold text-slate-700">
                매핑된 법정의무교육 영역 (통합 연수는 복수 선택 가능)
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {presets
                  .filter((p) => p.enabled)
                  .map((p) => {
                    const checked = draft.matchedCategoryCodes.includes(p.code);
                    return (
                      <label
                        key={p.code}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                          checked
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleCode(p.code)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                        <span className="truncate">{p.shortName}</span>
                      </label>
                    );
                  })}
              </div>

              {/* 복수 영역 통합 이수증 불균등 시간 배분 (선택) */}
              {draft.matchedCategoryCodes.filter((c) => c !== 'OTHER').length >= 2 && (
                <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/60 p-3">
                  <span className="text-[11px] font-bold text-indigo-900">
                    통합 이수증 영역별 시간 개별 지정 (비워두면 균등 배분)
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {draft.matchedCategoryCodes
                      .filter((c) => c !== 'OTHER')
                      .map((code) => {
                        const preset = presets.find((p) => p.code === code);
                        const val = draft.areaMinutesBreakdown?.[code] ?? '';
                        return (
                          <label key={code} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate font-medium text-slate-700">
                              {preset?.shortName ?? code}
                            </span>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={600}
                                step={30}
                                placeholder="균등"
                                value={val}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setDraft((prev) => {
                                    if (!prev) return prev;
                                    const nextMap = { ...(prev.areaMinutesBreakdown ?? {}) };
                                    if (raw === '') {
                                      delete nextMap[code];
                                    } else {
                                      nextMap[code] = Math.max(0, Number(raw) || 0);
                                    }
                                    return {
                                      ...prev,
                                      areaMinutesBreakdown:
                                        Object.keys(nextMap).length > 0 ? nextMap : undefined,
                                    };
                                  });
                                }}
                                className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right text-xs tabular-nums"
                              />
                              <span className="text-slate-500">분</span>
                            </div>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* 관리자 예외 인정 토글 */}
              <label className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draft.forceInclude)}
                  onChange={(e) => setDraft({ ...draft, forceInclude: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-indigo-600"
                />
                <span>유효기간 외 / 중복 자동 제외 무시하고 관리자 예외 인정</span>
              </label>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={() => {
              onDeleteCert(draft.certId);
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>이수증 삭제</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              닫기
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>검수 완료 및 집계 반영</span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
