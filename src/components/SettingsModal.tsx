import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileUp,
  KeyRound,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { cloneDefaultLegalPresets } from '../constants/legalTrainingPresets';
import { loadPublicPcMode } from '../services/storage/dutyDb';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  TrainingCycle,
} from '../types/dutyClock';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string, publicPc: boolean) => void;
  periodConfig: AcademicPeriodConfig;
  onSavePeriodConfig: (config: AcademicPeriodConfig) => void;
  legalPresets: LegalTrainingPreset[];
  onSaveLegalPresets: (presets: LegalTrainingPreset[]) => void;
  onExportSnapshot: (includeRealNames: boolean) => void;
  onImportSnapshot: (file: File) => void;
}

export function SettingsModal({
  open,
  onClose,
  apiKey,
  onSaveApiKey,
  periodConfig,
  onSavePeriodConfig,
  legalPresets,
  onSaveLegalPresets,
  onExportSnapshot,
  onImportSnapshot,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const snapshotFileRef = useRef<HTMLInputElement | null>(null);
  const [draftKey, setDraftKey] = useState(apiKey);
  const [publicPc, setPublicPc] = useState(loadPublicPcMode);
  const [draftConfig, setDraftConfig] = useState<AcademicPeriodConfig>(periodConfig);
  const [draftPresets, setDraftPresets] = useState<LegalTrainingPreset[]>(legalPresets);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetHours, setNewPresetHours] = useState(1);
  const [newPresetKeywords, setNewPresetKeywords] = useState('');

  const handleAddCustomPreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    const code = `CUSTOM_${Date.now().toString(36).toUpperCase()}`;
    const shortName = trimmed.slice(0, 6);
    const kws = newPresetKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setDraftPresets((prev) => [
      ...prev,
      {
        code,
        name: trimmed,
        shortName,
        requiredHours: newPresetHours,
        requiredMinutes: Math.round(newPresetHours * 60),
        cycle: 'ANNUAL',
        keywords: kws.length > 0 ? kws : [trimmed],
        enabled: true,
        isCustom: true,
      },
    ]);
    setNewPresetName('');
    setNewPresetKeywords('');
    setNewPresetHours(1);
  };

  useEffect(() => {
    setDraftKey(apiKey);
    setPublicPc(loadPublicPcMode());
    setDraftConfig(periodConfig);
    setDraftPresets(legalPresets);
  }, [open, apiKey, periodConfig, legalPresets]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSave = () => {
    onSaveApiKey(draftKey.trim(), publicPc);
    onSavePeriodConfig(draftConfig);
    onSaveLegalPresets(draftPresets);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="settings-modal-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="w-[min(94vw,760px)]"
    >
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h1 id="settings-modal-title" className="text-lg font-bold text-slate-900">
              API 키 · 학년도 · 법정 기준 시수 설정
            </h1>
            <p className="text-xs text-slate-500">
              모든 설정과 API 키는 현재 브라우저에만 저장됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="설정 창 닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* BYOK Gemini API Key */}
          <section className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
              <KeyRound className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <span>Google AI Studio 무료 API 키 (BYOK · gemini-3.5-flash-lite)</span>
            </div>
            <p className="mt-1 text-xs text-indigo-800/80">
              이수증 일괄 OCR(Stage 1), 흐린 스캔본 Zoom 재판독(Stage 1.5), 안전교육 보충안 검산(Stage 2)에 사용됩니다.
            </p>
            <input
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="AIzaSy... (Google AI Studio API Key 입력)"
              autoFocus
              className="mt-3 w-full rounded-lg border border-indigo-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
            <label className="flex cursor-pointer items-start gap-2.5 mt-2">
              <input
                type="checkbox"
                checked={publicPc}
                onChange={(e) => setPublicPc(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
              />
              <span className="text-xs">
                <strong className="text-indigo-950">공용 PC (창을 닫으면 API 키 자동 삭제)</strong>
                <span className="mt-0.5 block text-[11px] text-indigo-800/80">
                  체크하지 않으면 이 브라우저에 키를 계속 기억합니다.
                </span>
              </span>
            </label>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>
                Zero-PII 원칙: 교직원 성명은 로컬 매핑표에만 보관되며 마스킹된 익명 이수증만 API로 전송됩니다.
              </span>
            </div>
          </section>

          {/* 학교 및 유효기간 설정 */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-800">학교 정보 및 이수 인정 기간</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">학교명 (보고서·안내문 표기)</span>
                <input
                  type="text"
                  value={draftConfig.schoolName}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, schoolName: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600">제출 마감일 (안내 멘트용)</span>
                <input
                  type="date"
                  value={draftConfig.deadlineDate}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, deadlineDate: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600">기준 연도</span>
                <input
                  type="number"
                  min={2020}
                  max={2035}
                  value={draftConfig.year}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      year: Number(e.target.value) || 2026,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600">유효 이수일자 판정 기준</span>
                <select
                  value={draftConfig.mode}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      mode: e.target.value as AcademicPeriodConfig['mode'],
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="academic_year">
                    학년도 기준 ({draftConfig.year}-03-01 ~ {draftConfig.year + 1}-02-28)
                  </option>
                  <option value="calendar_year">
                    당해 연도 기준 ({draftConfig.year}-01-01 ~ {draftConfig.year}-12-31)
                  </option>
                </select>
              </label>

              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 sm:col-span-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draftConfig.includeApprovalBox)}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      includeApprovalBox: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>교육청 보고서 `.hwpx` 상단에 공문 결재란(담당·부장·교감·교장) 포함</span>
              </label>
            </div>
          </section>

          {/* Track A 교직원 법정연수 기준 편집 */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-800">
                Track A 교직원 법정의무교육 기준 프리셋 ({draftPresets.filter((p) => p.enabled).length}종 활성)
              </h2>
              <button
                type="button"
                onClick={() => setDraftPresets(cloneDefaultLegalPresets())}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-indigo-600 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>기본값 복원</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {draftPresets.map((preset) => (
                <div
                  key={preset.code}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                >
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preset.enabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setDraftPresets((prev) =>
                          prev.map((p) => (p.code === preset.code ? { ...p, enabled: checked } : p))
                        );
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <span className="font-medium text-slate-900">{preset.name}</span>
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">
                        {preset.code}
                      </span>
                    </div>
                  </label>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`${preset.name} 인정 주기`}
                      value={preset.cycle}
                      onChange={(e) => {
                        const nextCycle = e.target.value as TrainingCycle;
                        setDraftPresets((prev) =>
                          prev.map((p) => (p.code === preset.code ? { ...p, cycle: nextCycle } : p))
                        );
                      }}
                      className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700"
                    >
                      <option value="ANNUAL">매년</option>
                      <option value="BIENNIAL">2년 주기</option>
                      <option value="TRIENNIAL">3년 주기</option>
                    </select>
                    <span className="text-xs text-slate-500">필수</span>
                    <input
                      type="number"
                      min={0.5}
                      max={20}
                      step={0.5}
                      value={preset.requiredHours}
                      onChange={(e) => {
                        const hrs = Math.max(0.5, Number(e.target.value) || 1);
                        setDraftPresets((prev) =>
                          prev.map((p) =>
                            p.code === preset.code
                              ? { ...p, requiredHours: hrs, requiredMinutes: Math.round(hrs * 60) }
                              : p
                          )
                        );
                      }}
                      className="w-14 rounded-md border border-slate-300 px-2 py-1 text-right text-xs font-semibold tabular-nums"
                    />
                    <span className="text-xs text-slate-500">시간</span>
                    {preset.isCustom && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftPresets((prev) => prev.filter((p) => p.code !== preset.code))
                        }
                        aria-label={`${preset.name} 삭제`}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* 사용자 정의 법정연수 항목 추가 */}
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
              <span className="text-xs font-bold text-slate-700">
                + 학교별 추가 의무교육 항목 등록 (예: 자살예방·생명존중, 산업안전보건, 다문화이해)
              </span>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  placeholder="연수명 (예: 자살예방 생명존중 교육)"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                />
                <input
                  type="text"
                  value={newPresetKeywords}
                  onChange={(e) => setNewPresetKeywords(e.target.value)}
                  placeholder="매칭 키워드 (쉼표 구분: 자살예방, 생명존중)"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                />
                <input
                  type="number"
                  min={0.5}
                  max={20}
                  step={0.5}
                  value={newPresetHours}
                  onChange={(e) => setNewPresetHours(Math.max(0.5, Number(e.target.value) || 1))}
                  aria-label="새 연수 필수 시간"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs tabular-nums sm:col-span-1"
                />
                <button
                  type="button"
                  onClick={handleAddCustomPreset}
                  disabled={!newPresetName.trim()}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 sm:col-span-2 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>추가</span>
                </button>
              </div>
            </div>
          </section>

          {/* 로컬 스냅샷 백업 / 복원 (PC 이동 & 인수인계) */}
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-bold text-slate-800">
              로컬 데이터 백업 및 인수인계 (.dutyclock.json)
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              교무실 PC 이동이나 차년도 담당자 인수인계를 위해 프리셋·명부·집계 실적을 파일로 백업·복원합니다.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onExportSnapshot(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>익명 백업 내보내기 (Zero-PII)</span>
              </button>
              <button
                type="button"
                onClick={() => onExportSnapshot(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>실명 포함 백업 (내부 인수인계용)</span>
              </button>
              <input
                ref={snapshotFileRef}
                type="file"
                accept=".json,.dutyclock.json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportSnapshot(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => snapshotFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>백업 파일 복원</span>
              </button>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
          >
            설정 저장
          </button>
        </div>
      </div>
    </dialog>
  );
}
