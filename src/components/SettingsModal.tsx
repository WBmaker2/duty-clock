import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Download,
  FileUp,
  KeyRound,
  Loader2,
  Lock,
  MessageSquareText,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import {
  cloneDefaultLegalPresets,
  STAFF_ROLE_LABELS,
  STAFF_ROLE_ORDER,
} from '../constants/legalTrainingPresets';
import { DEFAULT_REMINDER_TEMPLATES } from '../services/aggregator/reminderBuilder';
import { testGeminiApiConnection } from '../services/gemini/geminiClient';
import type { WorkspaceArchiveRecord } from '../services/storage/dutyDb';
import type {
  AcademicPeriodConfig,
  ApiKeyStorageMode,
  LegalTrainingPreset,
  ReminderTemplateConfig,
  StaffRole,
  TrainingCycle,
} from '../types/dutyClock';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  apiKey: string;
  apiKeyStorageMode: ApiKeyStorageMode;
  onSaveApiKey: (key: string, mode: ApiKeyStorageMode) => void;
  periodConfig: AcademicPeriodConfig;
  onSavePeriodConfig: (config: AcademicPeriodConfig) => void;
  legalPresets: LegalTrainingPreset[];
  onSaveLegalPresets: (presets: LegalTrainingPreset[]) => void;
  reminderTemplates: ReminderTemplateConfig;
  onSaveReminderTemplates: (templates: ReminderTemplateConfig) => void;
  archives: WorkspaceArchiveRecord[];
  onSaveCurrentArchive: () => void;
  onLoadArchive: (year: number) => void;
  onStartNextYearWithCarryOver: () => void;
  onDeleteArchive: (year: number) => void;
  onClearCompletedOriginals: () => Promise<number>;
  onExportSnapshot: (includeRealNames: boolean) => void;
  onImportSnapshot: (file: File) => void;
  onNotify?: (msg: string) => void;
}

export function SettingsModal({
  open,
  onClose,
  apiKey,
  apiKeyStorageMode,
  onSaveApiKey,
  periodConfig,
  onSavePeriodConfig,
  legalPresets,
  onSaveLegalPresets,
  reminderTemplates,
  onSaveReminderTemplates,
  archives,
  onSaveCurrentArchive,
  onLoadArchive,
  onStartNextYearWithCarryOver,
  onDeleteArchive,
  onClearCompletedOriginals,
  onExportSnapshot,
  onImportSnapshot,
  onNotify,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const snapshotFileRef = useRef<HTMLInputElement | null>(null);
  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftKeyMode, setDraftKeyMode] = useState<ApiKeyStorageMode>(apiKeyStorageMode);
  const [draftConfig, setDraftConfig] = useState<AcademicPeriodConfig>(periodConfig);
  const [draftPresets, setDraftPresets] = useState<LegalTrainingPreset[]>(legalPresets);
  const [draftTemplates, setDraftTemplates] = useState<ReminderTemplateConfig>(reminderTemplates);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetHours, setNewPresetHours] = useState(1);
  const [newPresetKeywords, setNewPresetKeywords] = useState('');
  const [isTestingApi, setIsTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ ok: boolean; message: string } | null>(null);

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
    setDraftKeyMode(apiKeyStorageMode);
    setDraftConfig(periodConfig);
    setDraftPresets(legalPresets);
    setDraftTemplates(reminderTemplates);
    setApiTestResult(null);
  }, [open, apiKey, apiKeyStorageMode, periodConfig, legalPresets, reminderTemplates]);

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
    onSaveApiKey(draftKey.trim(), draftKeyMode);
    onSavePeriodConfig(draftConfig);
    onSaveLegalPresets(draftPresets);
    onSaveReminderTemplates(draftTemplates);
    onClose();
  };

  const handleTestApi = async () => {
    setIsTestingApi(true);
    setApiTestResult(null);
    const res = await testGeminiApiConnection(draftKey);
    setApiTestResult({ ok: res.ok, message: res.message });
    setIsTestingApi(false);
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
              모든 설정과 API 키는 현재 브라우저(localStorage / IndexedDB)에만 안전하게 저장됩니다.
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
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="AIzaSy... (Google AI Studio API Key 입력)"
                autoFocus
                className="min-w-[220px] flex-1 rounded-lg border border-indigo-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
              <button
                type="button"
                onClick={handleTestApi}
                disabled={isTestingApi || !draftKey.trim()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-2.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-45 cursor-pointer"
              >
                {isTestingApi ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wifi className="h-3.5 w-3.5" />
                )}
                <span>연결 테스트</span>
              </button>
            </div>
            {apiTestResult && (
              <p
                className={`mt-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  apiTestResult.ok
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {apiTestResult.message}
              </p>
            )}
            <label className="mt-2.5 flex items-center gap-2 rounded-lg border border-indigo-200/80 bg-white/80 px-3 py-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={draftKeyMode === 'session'}
                onChange={(e) => setDraftKeyMode(e.target.checked ? 'session' : 'local')}
                className="h-4 w-4 rounded border-slate-300 text-amber-600"
              />
              <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                <strong>공용 PC 세션 전용 모드</strong> (체크 시 <code>sessionStorage</code> 사용 — 브라우저 종료 시 API 키 자동 삭제 · 기본값은 로컬 저장)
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
                  <div className="w-full space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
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
                    <div className="flex flex-wrap items-center gap-1.5 pl-6 text-[10px]">
                      <span className="text-slate-500">대상 직종 (미선택 시 전체):</span>
                      {STAFF_ROLE_ORDER.filter((r) => r !== 'OTHER').map((role: StaffRole) => {
                        const checked = Boolean(preset.applicableRoles?.includes(role));
                        return (
                          <button
                            key={role}
                            type="button"
                            onClick={() => {
                              setDraftPresets((prev) =>
                                prev.map((p) => {
                                  if (p.code !== preset.code) return p;
                                  const cur = p.applicableRoles ?? [];
                                  const next = cur.includes(role)
                                    ? cur.filter((r) => r !== role)
                                    : [...cur, role];
                                  return {
                                    ...p,
                                    applicableRoles: next.length > 0 ? next : undefined,
                                  };
                                })
                              );
                            }}
                            className={`rounded-full px-2 py-0.5 font-semibold cursor-pointer ${
                              checked
                                ? 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-300'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                            }`}
                          >
                            {STAFF_ROLE_LABELS[role]}
                          </button>
                        );
                      })}
                    </div>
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

          {/* 안내 멘트 커스텀 템플릿 */}
          <section className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                <MessageSquareText className="h-4 w-4 text-indigo-600" />
                <span>미이수자 안내 멘트 커스텀 템플릿</span>
              </div>
              <button
                type="button"
                onClick={() => setDraftTemplates({ ...DEFAULT_REMINDER_TEMPLATES })}
                className="text-[11px] font-medium text-slate-500 hover:text-indigo-600 cursor-pointer"
              >
                기본 문구 복원
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              사용 가능 변수: <code>{'{성명}'}</code>, <code>{'{학급}'}</code>, <code>{'{연도}'}</code>,{' '}
              <code>{'{미이수항목}'}</code>, <code>{'{마감일}'}</code>, <code>{'{링크}'}</code>
            </p>
            <div className="grid grid-cols-1 gap-2.5 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-700">교직원 정중 안내형</span>
                <textarea
                  rows={2}
                  value={draftTemplates.politeStaffTemplate}
                  onChange={(e) =>
                    setDraftTemplates((prev) => ({ ...prev, politeStaffTemplate: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">교직원 마감 긴급형</span>
                <textarea
                  rows={2}
                  value={draftTemplates.urgentStaffTemplate}
                  onChange={(e) =>
                    setDraftTemplates((prev) => ({ ...prev, urgentStaffTemplate: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                />
              </label>
            </div>
          </section>

          {/* 다중 학년도 워크스페이스 아카이브 & 2·3년 주기 자동 이월 */}
          <section className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-indigo-950">
                <Archive className="h-4 w-4 text-indigo-600" />
                <span>다중 학년도 아카이브 &amp; 다년 주기 자동 이월</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onSaveCurrentArchive}
                  className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                >
                  현재 {periodConfig.year}학년도 보관
                </button>
                <button
                  type="button"
                  onClick={onStartNextYearWithCarryOver}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  {periodConfig.year + 1}학년도 시작 (이월 포함)
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-600">
              차년도 시작 시 현재 학년도를 자동 보관하고 교직원 명부·커스텀 프리셋과{' '}
              <strong>2년/3년 주기 유효 이수증</strong>을 자동 이월합니다.
            </p>
            {archives.length > 0 && (
              <div className="divide-y divide-indigo-100 rounded-lg border border-indigo-100 bg-white">
                {archives.map((arc) => (
                  <div
                    key={arc.year}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{arc.label}</span>
                      <span className="ml-2 text-[11px] text-slate-500">
                        교직원 {arc.staffMapping.length}명 · 이수증 {arc.parsedCerts.length}건 · 학급{' '}
                        {arc.safetyState.classes.length}곳
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onLoadArchive(arc.year)}
                        className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        불러오기
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteArchive(arc.year)}
                        aria-label={`${arc.label} 보관 삭제`}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 로컬 스냅샷 백업 / 복원 (PC 이동 & 인수인계) */}
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-bold text-slate-800">
              로컬 데이터 백업·인수인계 및 용량 관리
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              교무실 PC 이동이나 차년도 담당자 인수인계를 위해 데이터를 파일로 백업·복원하거나, OCR 완료 원본 이미지를 비워 브라우저 용량을 절약합니다.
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
              <button
                type="button"
                onClick={async () => {
                  const count = await onClearCompletedOriginals();
                  onNotify?.(
                    count > 0
                      ? `OCR 완료된 원본 이미지 ${count}건을 비워 브라우저 용량을 확보했습니다.`
                      : '비울 원본 이미지가 없습니다.'
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>완료 원본 이미지 비우기</span>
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
