import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Shield, Trash2, X } from 'lucide-react';
import { MASK_PRESETS } from '../../constants/legalTrainingPresets';
import type { MaskPresetId, MaskRegion, UploadedCertItem } from '../../types/dutyClock';

interface InteractiveMaskEditorModalProps {
  open: boolean;
  onClose: () => void;
  uploadedCerts: UploadedCertItem[];
  maskPresetId: MaskPresetId;
  maskRegions: MaskRegion[];
  applyMask: boolean;
  onSelectPreset: (id: MaskPresetId) => void;
  onApplyRemask: (
    nextRegions: MaskRegion[],
    nextApplyMask: boolean,
    targetCertId?: string
  ) => Promise<number>;
  onNotify: (msg: string) => void;
}

export function InteractiveMaskEditorModal({
  open,
  onClose,
  uploadedCerts,
  maskPresetId,
  maskRegions,
  applyMask,
  onSelectPreset,
  onApplyRemask,
  onNotify,
}: InteractiveMaskEditorModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [selectedCertId, setSelectedCertId] = useState<string>('');
  const [draftRegions, setDraftRegions] = useState<MaskRegion[]>(maskRegions);
  const [draftApply, setDraftApply] = useState<boolean>(applyMask);
  const [drawingStart, setDrawingStart] = useState<{ x: number; y: number } | null>(null);
  const [drawingCurrent, setDrawingCurrent] = useState<{ x: number; y: number } | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  const remaskableCerts = uploadedCerts.filter((u) => Boolean(u.originalDataUrl || u.previewDataUrl));

  useEffect(() => {
    if (open) {
      setDraftRegions(maskRegions.map((r) => ({ ...r })));
      setDraftApply(applyMask);
      if (remaskableCerts.length > 0) {
        setSelectedCertId((prev) =>
          remaskableCerts.some((c) => c.certId === prev) ? prev : remaskableCerts[0].certId
        );
      }
    }
  }, [open, maskRegions, applyMask]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const activeCert = remaskableCerts.find((c) => c.certId === selectedCertId) ?? remaskableCerts[0];
  const previewSrc = activeCert?.originalDataUrl || activeCert?.previewDataUrl;

  const getRelativePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draftApply) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDrawingStart(pt);
    setDrawingCurrent(pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingStart) return;
    setDrawingCurrent(getRelativePoint(e.clientX, e.clientY));
  };

  const handlePointerUp = () => {
    if (!drawingStart || !drawingCurrent) {
      setDrawingStart(null);
      setDrawingCurrent(null);
      return;
    }
    const x = Math.min(drawingStart.x, drawingCurrent.x);
    const y = Math.min(drawingStart.y, drawingCurrent.y);
    const width = Math.abs(drawingCurrent.x - drawingStart.x);
    const height = Math.abs(drawingCurrent.y - drawingStart.y);

    if (width >= 0.04 && height >= 0.025) {
      setDraftRegions((prev) => [
        ...prev,
        {
          id: `custom-${Date.now()}`,
          label: `사용자 지정 영역 ${prev.length + 1}`,
          x: Number(x.toFixed(3)),
          y: Number(y.toFixed(3)),
          width: Number(width.toFixed(3)),
          height: Number(height.toFixed(3)),
        },
      ]);
      onSelectPreset('custom');
    }
    setDrawingStart(null);
    setDrawingCurrent(null);
  };

  const handleApply = async (scope: 'all' | 'single') => {
    setIsApplying(true);
    try {
      const count = await onApplyRemask(
        draftRegions,
        draftApply,
        scope === 'single' ? activeCert?.certId : undefined
      );
      onNotify(
        count > 0
          ? `마스킹 설정을 저장하고 ${count}건의 이수증에 즉시 재적용했습니다.`
          : '마스킹 설정을 저장했습니다. 새로 업로드하는 이수증부터 자동 적용됩니다.'
      );
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  const activeDrawBox =
    drawingStart && drawingCurrent
      ? {
          left: `${Math.min(drawingStart.x, drawingCurrent.x) * 100}%`,
          top: `${Math.min(drawingStart.y, drawingCurrent.y) * 100}%`,
          width: `${Math.abs(drawingCurrent.x - drawingStart.x) * 100}%`,
          height: `${Math.abs(drawingCurrent.y - drawingStart.y) * 100}%`,
        }
      : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="mask-editor-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="w-[min(96vw,960px)]"
    >
      <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-emerald-600" />
            <div>
              <h1 id="mask-editor-title" className="text-base font-bold text-slate-900">
                인터랙티브 개인정보 가림막 편집기 (Zero-PII)
              </h1>
              <p className="text-xs text-slate-500">
                이수증 이미지 위를 드래그해 가림막 영역을 직접 추가하거나 발급기관별 프리셋을 선택해 즉시 재적용하세요.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 md:grid-cols-12">
          {/* 좌측: 이미지 캔버스 드래그 영역 */}
          <div className="flex flex-col gap-2 md:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                미리보기 위를 드래그하여 가림막 박스 추가
              </span>
              {remaskableCerts.length > 1 && (
                <select
                  value={selectedCertId}
                  onChange={(e) => setSelectedCertId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  {remaskableCerts.map((c) => (
                    <option key={c.certId} value={c.certId}>
                      {c.certId} ({c.staffAnonId})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 p-4">
              {previewSrc ? (
                <div
                  ref={stageRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="relative inline-block max-h-[480px] select-none overflow-hidden rounded-lg shadow-md cursor-crosshair"
                >
                  <img
                    src={previewSrc}
                    alt="마스킹 편집 대상 이수증"
                    draggable={false}
                    className="block max-h-[480px] w-auto object-contain"
                  />
                  {draftApply &&
                    draftRegions.map((r, idx) => (
                      <div
                        key={r.id}
                        style={{
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.width * 100}%`,
                          height: `${r.height * 100}%`,
                        }}
                        className="absolute flex items-center justify-center border-2 border-sky-400 bg-slate-900/85 text-[11px] font-bold text-slate-100"
                      >
                        <span className="truncate px-1">
                          #{idx + 1} {r.label}
                        </span>
                      </div>
                    ))}
                  {activeDrawBox && (
                    <div
                      style={activeDrawBox}
                      className="pointer-events-none absolute border-2 border-dashed border-emerald-400 bg-emerald-500/30"
                    />
                  )}
                </div>
              ) : (
                <div className="py-16 text-center text-xs text-slate-500">
                  업로드된 이수증이 없습니다. 우측에서 발급기관 프리셋을 미리 설정하거나 가상 이수증을 불러와 테스트하세요.
                </div>
              )}
            </div>
          </div>

          {/* 우측: 프리셋 선택 & 영역 목록 */}
          <div className="flex flex-col gap-4 md:col-span-5">
            <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900 cursor-pointer">
              <input
                type="checkbox"
                checked={draftApply}
                onChange={(e) => setDraftApply(e.target.checked)}
                className="h-4 w-4 rounded text-emerald-600"
              />
              <span>로컬 개인정보 마스킹 활성화</span>
            </label>

            <div>
              <span className="text-xs font-bold text-slate-800">발급기관별 마스킹 프리셋</span>
              <div className="mt-2 space-y-1.5">
                {MASK_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onSelectPreset(preset.id);
                      setDraftRegions(preset.regions.map((r) => ({ ...r })));
                    }}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      maskPresetId === preset.id
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold">{preset.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{preset.description}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  적용 가림막 목록 ({draftRegions.length}개)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDraftRegions((prev) => [
                      ...prev,
                      {
                        id: `box-${Date.now()}`,
                        label: `추가 가림막 ${prev.length + 1}`,
                        x: 0.1,
                        y: 0.28,
                        width: 0.8,
                        height: 0.12,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>박스 추가</span>
                </button>
              </div>
              <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                {draftRegions.map((r, idx) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-800">
                        #{idx + 1} {r.label}
                      </div>
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        X:{Math.round(r.x * 100)}% Y:{Math.round(r.y * 100)}% ·{' '}
                        {Math.round(r.width * 100)}%×{Math.round(r.height * 100)}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftRegions((prev) => prev.filter((item) => item.id !== r.id))
                      }
                      aria-label="가림막 삭제"
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            취소
          </button>
          {activeCert && (
            <button
              type="button"
              disabled={isApplying}
              onClick={() => handleApply('single')}
              className="rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
            >
              선택 1건({activeCert.certId})만 재적용
            </button>
          )}
          <button
            type="button"
            disabled={isApplying}
            onClick={() => handleApply('all')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Check className="h-4 w-4" />
            <span>전체 이수증에 저장·재적용</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
