import { useEffect, useRef, useState } from 'react';
import { BookOpenCheck, Check, Copy, Sparkles, X } from 'lucide-react';
import type { SupplementRecommendation, TrackBVerificationResult } from '../../types/dutyClock';

interface SupplementLessonDrawerProps {
  open: boolean;
  onClose: () => void;
  verification: TrackBVerificationResult | null;
  onNotify: (msg: string) => void;
}

export function SupplementLessonDrawer({
  open,
  onClose,
  verification,
  onNotify,
}: SupplementLessonDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const copyRecommendation = async (rec: SupplementRecommendation) => {
    const text = [
      `[안전교육 보충 수업안 - ${rec.areaName}]`,
      `대상 학급: ${rec.targetClasses.join(', ')} (필요 보충: ${rec.neededHours}차시)`,
      '',
      ...rec.lessons.map(
        (l) =>
          `${l.sessionNo}차시: ${l.title} (${l.durationMinutes}분)\n- 학습목표: ${l.learningObjective}\n- 주요활동: ${l.mainActivity}\n- 준비물: ${l.materials}${l.referenceResource ? `\n- 참고자료: ${l.referenceResource}` : ''}`
      ),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback
    }
    setCopiedKey(rec.areaCode);
    onNotify(`${rec.areaName} 보충 수업안을 복사했습니다.`);
    setTimeout(() => setCopiedKey((prev) => (prev === rec.areaCode ? null : prev)), 1800);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="supplement-drawer-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="drawer-dialog"
    >
      <div className="flex h-full flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="h-5 w-5 text-indigo-600" aria-hidden="true" />
            <div>
              <h1 id="supplement-drawer-title" className="text-base font-bold text-slate-900">
                부족 영역 보충 수업안 추천
              </h1>
              <p className="text-[11px] text-slate-500">
                Stage 2 검산 결과 기반 학급별 맞춤 보충 지도안
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="보충 수업안 드로어 닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {!verification ? (
            <div className="py-12 text-center text-xs text-slate-500">
              아직 생성된 보충 수업안이 없습니다.
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  <span>검산 요약 (미달 {verification.deficitClassCountVerified}학급)</span>
                </div>
                <p className="mt-1 leading-relaxed text-indigo-900">
                  {verification.verificationSummary}
                </p>
              </div>

              {verification.recommendations.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-xs font-semibold text-emerald-800">
                  모든 학급이 7대 안전영역 51차시를 충족하여 추가 보충 수업이 필요하지 않습니다!
                </div>
              ) : (
                verification.recommendations.map((rec) => (
                  <article
                    key={rec.areaCode}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800">
                            {rec.areaName}
                          </span>
                          <span className="text-xs font-bold text-slate-700">
                            최대 {rec.neededHours}차시 보충
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          대상 학급: <strong className="text-slate-700">{rec.targetClasses.join(', ')}</strong>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => copyRecommendation(rec)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {copiedKey === rec.areaCode ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span>복사됨</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>수업안 복사</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="mt-3 space-y-2.5">
                      {rec.lessons.map((lesson) => (
                        <div
                          key={lesson.sessionNo}
                          className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                            <span>
                              {lesson.sessionNo}차시. {lesson.title}
                            </span>
                            <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-600 ring-1 ring-slate-200">
                              {lesson.durationMinutes}분
                            </span>
                          </div>
                          <p className="mt-1.5 text-slate-700">
                            <strong className="text-slate-800">학습목표:</strong>{' '}
                            {lesson.learningObjective}
                          </p>
                          <p className="mt-1 text-slate-700">
                            <strong className="text-slate-800">주요활동:</strong>{' '}
                            {lesson.mainActivity}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            <strong>준비물:</strong> {lesson.materials}
                            {lesson.referenceResource ? ` · 참고: ${lesson.referenceResource}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  </article>
                ))
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
