import { useRef } from 'react';
import {
  FileUp,
  FolderUp,
  Loader2,
  Play,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Users,
  CheckSquare,
  Download,
  FileSpreadsheet,
  RotateCcw,
} from 'lucide-react';
import { MASK_PRESETS } from '../../constants/legalTrainingPresets';
import { buildNeisTrainingExcelTemplate } from '../../services/parsers/neisTrainingExcelParser';
import { triggerBinaryDownload } from '../../services/hwpx/dutyReportHwpxBuilder';
import type { MaskPresetId, MaskRegion, UploadedCertItem } from '../../types/dutyClock';
import type { BatchQueueProgress } from '../../services/gemini/certOcrBatchQueue';

interface CertUploadAndMaskPanelProps {
  uploadedCerts: UploadedCertItem[];
  pendingOcrCount: number;
  failedOcrCount: number;
  mappedStaffCount: number;
  year: number;
  applyMask: boolean;
  onToggleMask: (next: boolean) => void;
  maskPresetId: MaskPresetId;
  onSelectMaskPreset: (id: MaskPresetId) => void;
  maskRegions: MaskRegion[];
  onChangeMaskTopHeight: (heightRatio: number) => void;
  onOpenMaskEditor: () => void;
  onOpenRosterModal: (tab: 'roster' | 'group') => void;
  isMasking: boolean;
  maskingStatus: string;
  isRunningOcr: boolean;
  queueProgress: BatchQueueProgress | null;
  hasApiKey: boolean;
  lastError: string | null;
  lastInfoMessage: string | null;
  onFilesSelected: (files: FileList | File[]) => void;
  onNeisExcelSelected: (file: File) => void;
  onStartOcr: () => void;
  onRetryFailedOcr: () => void;
  onStopOcr: () => void;
  onLoadDemo: () => void;
  onClearAll: () => void;
  onNotify: (msg: string) => void;
}

export function CertUploadAndMaskPanel({
  uploadedCerts,
  pendingOcrCount,
  failedOcrCount,
  mappedStaffCount,
  year,
  applyMask,
  onToggleMask,
  maskPresetId,
  onSelectMaskPreset,
  maskRegions,
  onChangeMaskTopHeight,
  onOpenMaskEditor,
  onOpenRosterModal,
  isMasking,
  maskingStatus,
  isRunningOcr,
  queueProgress,
  hasApiKey,
  lastError,
  lastInfoMessage,
  onFilesSelected,
  onNeisExcelSelected,
  onStartOcr,
  onRetryFailedOcr,
  onStopOcr,
  onLoadDemo,
  onClearAll,
  onNotify,
}: CertUploadAndMaskPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const neisFileRef = useRef<HTMLInputElement | null>(null);

  const mainStripHeight = Math.round((maskRegions[0]?.height ?? 0.16) * 100);
  const doneCount = uploadedCerts.filter((c) => c.status === 'done').length;
  const smartMaskedCount = uploadedCerts.filter((c) => c.autoSmartMasked).length;
  const estimatedBatchCalls = pendingOcrCount > 0 ? Math.ceil(pendingOcrCount / 4) : 0;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs no-print">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
              1
            </span>
            <h2 className="text-base font-bold text-slate-900">
              이수증 PDF/이미지 일괄 업로드 &amp; 로컬 개인정보 마스킹
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            파일명(<code className="rounded bg-slate-100 px-1 py-0.5">홍길동_아동학대.pdf</code>) 또는 교직원별 폴더(
            <code className="rounded bg-slate-100 px-1 py-0.5">홍길동/</code>)를 올리면 브라우저 내부에서만{' '}
            <strong>교직원 01~60</strong>으로 익명화하고 상단 개인정보를 가린 뒤 OCR을 수행합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={neisFileRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onNeisExcelSelected(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => neisFileRef.current?.click()}
            disabled={isMasking || isRunningOcr}
            title="나이스(NEIS) 개인별 연수이수현황 엑셀을 업로드해 API 비용 0원으로 법정연수를 자동 반영합니다."
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
            <span>NEIS 엑셀 임포트</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const bytes = buildNeisTrainingExcelTemplate(year);
              triggerBinaryDownload(
                bytes,
                `NEIS_연수이수현황_입력양식_${year}.xlsx`,
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              );
              onNotify('표준 나이스(NEIS) 연수이수현황 엑셀 양식을 다운로드했습니다.');
            }}
            title="나이스(NEIS) 연수이수현황 표준 입력 양식 다운로드"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">NEIS양식</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenRosterModal('roster')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Users className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            <span>교직원 명부 ({mappedStaffCount}명)</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenRosterModal('group')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>교내 집합연수 일괄 등록</span>
          </button>

          <button
            type="button"
            onClick={onLoadDemo}
            disabled={isMasking || isRunningOcr}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>가상 이수증 16건 체험</span>
          </button>

          {uploadedCerts.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              disabled={isMasking || isRunningOcr}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>초기화</span>
            </button>
          )}
        </div>
      </div>

      {/* Zero-PII 마스킹 바 & 업로드 영역 */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 드롭존 / 버튼 */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) {
              onFilesSelected(e.dataTransfer.files);
            }
          }}
          className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition-colors hover:border-indigo-400 hover:bg-indigo-50/30 lg:col-span-6"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) onFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            className="hidden"
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files?.length) onFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />

          {isMasking ? (
            <div className="flex flex-col items-center gap-2 py-2">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              <p className="text-xs font-semibold text-indigo-800">{maskingStatus}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  <span>이수증 파일 선택 (PDF·JPG·PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <FolderUp className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                  <span>교직원별 폴더 통째로 업로드</span>
                </button>
              </div>
              <p className="mt-2.5 text-[11px] text-slate-500">
                멀티페이지 PDF 전 페이지 자동 분할 · 디지털 PDF는 텍스트 레이어 로컬 0원 즉시 판독 우선 적용
              </p>
            </>
          )}
        </div>

        {/* 로컬 개인정보 마스킹 & 배치 OCR 컨트롤 */}
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyMask}
                  onChange={(e) => onToggleMask(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <Shield className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>로컬 Canvas 개인정보 가림막 자동 적용</span>
              </label>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                로컬 매핑: {mappedStaffCount}명 · 이수증 {uploadedCerts.length}건
                {smartMaskedCount > 0 ? ` · 좌표마스킹 ${smartMaskedCount}` : ''}
              </span>
            </div>

            {applyMask && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="발급기관별 마스킹 프리셋"
                    value={maskPresetId}
                    onChange={(e) => onSelectMaskPreset(e.target.value as MaskPresetId)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700"
                  >
                    {MASK_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    {maskPresetId === 'custom' && (
                      <option value="custom">사용자 지정 가림막 ({maskRegions.length}개)</option>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={onOpenMaskEditor}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>드래그 편집·재적용</span>
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="shrink-0 text-[11px] text-slate-600">
                    상단 가림막 높이 ({mainStripHeight}%)
                  </span>
                  <input
                    type="range"
                    min={8}
                    max={30}
                    value={mainStripHeight}
                    onChange={(e) => onChangeMaskTopHeight(Number(e.target.value) / 100)}
                    aria-label="상단 개인정보 가림막 높이 비율"
                    className="h-1.5 flex-1 accent-emerald-600"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <div className="text-xs text-slate-600">
              {uploadedCerts.length === 0 ? (
                <span>업로드된 이수증이 없습니다.</span>
              ) : pendingOcrCount === 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  전체 {doneCount}건 OCR 완료 (체크포인트 저장됨)
                </span>
              ) : (
                <span>
                  판독 대기 <strong className="text-indigo-700">{pendingOcrCount}건</strong> (예상{' '}
                  <strong>{estimatedBatchCalls}회</strong> 요청) / 완료 {doneCount}건
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!isRunningOcr && failedOcrCount > 0 && (
                <button
                  type="button"
                  onClick={onRetryFailedOcr}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>실패 건만 재시도 ({failedOcrCount})</span>
                </button>
              )}

              {isRunningOcr ? (
                <button
                  type="button"
                  onClick={onStopOcr}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>일시 정지 (체크포인트 유지)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartOcr}
                  disabled={pendingOcrCount === 0 || isMasking}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {doneCount > 0 && pendingOcrCount > 0
                      ? `배치 OCR 이어하기 (${pendingOcrCount}건)`
                      : `Gemini 배치 OCR 시작 (${pendingOcrCount}건)`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 진행률 바 & 429 폴백 상태 */}
      {queueProgress && (
        <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-indigo-950">{queueProgress.statusMessage}</span>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  queueProgress.concurrencyMode === 'sequential_fallback'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-indigo-100 text-indigo-800'
                }`}
              >
                {queueProgress.concurrencyMode === 'sequential_fallback'
                  ? '429 순차 폴백 모드'
                  : '2병렬 고속 배치'}
              </span>
              <span className="font-bold tabular-nums text-indigo-900">
                {queueProgress.completed}/{queueProgress.total}건
              </span>
            </div>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-indigo-100">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-300"
              style={{
                width: `${
                  queueProgress.total === 0
                    ? 0
                    : Math.round((queueProgress.completed / queueProgress.total) * 100)
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {!hasApiKey && pendingOcrCount > 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            실제 Gemini 배치 OCR을 실행하려면 상단 <strong>[API 키 설정]</strong>에서 Google AI Studio 키를 입력해 주세요.
          </span>
        </div>
      )}

      {lastInfoMessage && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{lastInfoMessage}</span>
        </div>
      )}

      {lastError && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{lastError}</span>
        </div>
      )}
    </section>
  );
}
