import { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  Copy,
  Download,
  FileUp,
  Grid2x2Plus,
  Loader2,
  MessageSquareText,
  PlusCircle,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  SAFETY_7_ORDER,
  SCHOOL_LEVEL_LABELS,
} from '../../constants/safety51Presets';
import type {
  AcademicPeriodConfig,
  GradeHourOverrides,
  ReminderTemplateConfig,
  SafetyArea7Code,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  TrackBAggregationSummary,
  TrackBPaceMode,
  TrackBVerificationResult,
} from '../../types/dutyClock';
import {
  buildBulkClassSafetyReminderText,
  buildClassSafetyReminderMessage,
  type ReminderTone,
} from '../../services/aggregator/reminderBuilder';
import {
  buildTrackBSafetyCsvTemplate,
  downloadCsvText,
} from '../../services/export/csvExporter';
import { buildTrackBExcelTemplate } from '../../services/excel/excelService';
import { triggerBinaryDownload } from '../../services/hwpx/dutyReportHwpxBuilder';

interface Safety51HeatmapProps {
  schoolLevel: SchoolLevel;
  onChangeSchoolLevel: (level: SchoolLevel) => void;
  presets: SafetyArea7Preset[];
  onUpdatePresetHours: (code: SafetyArea7Code, hours: number) => void;
  paceMode: TrackBPaceMode;
  onChangePaceMode: (mode: TrackBPaceMode) => void;
  events: SafetyTrainingEvent[];
  gradeOverrides: GradeHourOverrides;
  summary: TrackBAggregationSummary;
  config: AcademicPeriodConfig;
  customReminderTemplates?: Partial<ReminderTemplateConfig>;
  reminderSentLog: Record<string, string>;
  onMarkReminderSent: (key: string) => void;
  warnings: string[];
  lastError: string | null;
  hasApiKey: boolean;
  isVerifying: boolean;
  verification: TrackBVerificationResult | null;
  onFileSelected: (file: File) => void;
  onUpdateClassHours: (classId: string, code: SafetyArea7Code, hours: number) => void;
  onBulkAddHours: (params: {
    targetGrade: number | 'ALL';
    areaCode: SafetyArea7Code;
    deltaHours: number;
    date?: string;
    title?: string;
    memo?: string;
  }) => number;
  onUndoEvent: (eventId: string) => SafetyTrainingEvent | null;
  onUpdateGradeOverride: (grade: number, areaCode: SafetyArea7Code, hours: number | null) => void;
  onGenerateClasses: (params: {
    maxGrade: number;
    classesPerGrade: number;
    includeSpecialClass: boolean;
  }) => number;
  onLoadSample: () => void;
  onClear: () => void;
  onRunSupplementPlan: () => void;
  onOpenSupplementDrawer: () => void;
  onNotify: (msg: string) => void;
}

export function Safety51Heatmap({
  schoolLevel,
  onChangeSchoolLevel,
  presets,
  onUpdatePresetHours,
  paceMode,
  onChangePaceMode,
  events,
  gradeOverrides,
  summary,
  config,
  customReminderTemplates,
  reminderSentLog,
  onMarkReminderSent,
  warnings,
  lastError,
  hasApiKey,
  isVerifying,
  verification,
  onFileSelected,
  onUpdateClassHours,
  onBulkAddHours,
  onUndoEvent,
  onUpdateGradeOverride,
  onGenerateClasses,
  onLoadSample,
  onClear,
  onRunSupplementPlan,
  onOpenSupplementDrawer,
  onNotify,
}: Safety51HeatmapProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [onlyDeficit, setOnlyDeficit] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reminderTone, setReminderTone] = useState<ReminderTone>('polite');
  const [includeLinks, setIncludeLinks] = useState<boolean>(true);
  const [editingCell, setEditingCell] = useState<{ classId: string; code: SafetyArea7Code } | null>(
    null
  );
  const [showBulkTools, setShowBulkTools] = useState(false);
  const [bulkGrade, setBulkGrade] = useState<number | 'ALL'>('ALL');
  const [bulkArea, setBulkArea] = useState<SafetyArea7Code>('DISASTER');
  const [bulkDelta, setBulkDelta] = useState<number>(1);
  const [bulkDate, setBulkDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [bulkTitle, setBulkTitle] = useState<string>('');
  const [overrideGrade, setOverrideGrade] = useState<number>(3);
  const [genMaxGrade, setGenMaxGrade] = useState<number>(schoolLevel === 'elementary' ? 6 : 3);
  const [genPerGrade, setGenPerGrade] = useState<number>(2);
  const [genSpecial, setGenSpecial] = useState<boolean>(false);

  const presetMap = new Map(presets.map((p) => [p.code, p]));
  const totalRequiredHours = Object.values(summary.areaDeficitSummary).reduce(
    (sum, a) => sum + a.requiredHours,
    0
  );
  const displayedRows = onlyDeficit ? summary.rows.filter((r) => !r.isCompliant) : summary.rows;
  const availableGrades = Array.from(new Set(summary.rows.map((r) => r.grade))).sort((a, b) => a - b);

  const copyText = async (text: string, key: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedId(key);
    onNotify(toastMsg);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  return (
    <div className="space-y-5">
      {/* 상단 업로드 & 학교급 51차시 기준 편집 카드 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs no-print">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                1
              </span>
              <h2 className="text-base font-bold text-slate-900">
                학급별 안전교육 7대 표준안 (51차시) 실적 업로드 및 기준 시수
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              총합이 51차시 이상이라도 7대 영역 중 단 1개 영역이라도 부족하면 교육청 점검 지적 대상입니다.
              Excel(<code>.xlsx/.xls</code>), CSV 또는 <code>.hwpx</code> 실적표를 올려 부족 차시를 즉시 검출하세요.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="학교급 51차시 프리셋 선택"
              value={schoolLevel}
              onChange={(e) => onChangeSchoolLevel(e.target.value as SchoolLevel)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
              {(Object.keys(SCHOOL_LEVEL_LABELS) as SchoolLevel[]).map((lvl) => (
                <option key={lvl} value={lvl}>
                  {SCHOOL_LEVEL_LABELS[lvl]}
                </option>
              ))}
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.hwpx,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFileSelected(f);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>실적 Excel / CSV / .hwpx 업로드</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const bytes = buildTrackBExcelTemplate(presets);
                triggerBinaryDownload(
                  bytes,
                  `${config.schoolName}_안전교육51차시_입력양식.xlsx`,
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                );
                onNotify('학급별 51차시 표준 Excel(.xlsx) 입력 양식을 다운로드했습니다.');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>양식 XLSX</span>
            </button>

            <button
              type="button"
              onClick={() => {
                downloadCsvText(
                  buildTrackBSafetyCsvTemplate(presets),
                  `${config.schoolName}_안전교육51차시_입력양식.csv`
                );
                onNotify('학급별 51차시 표준 CSV 입력 양식을 다운로드했습니다.');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>양식 CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBulkTools((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                showBulkTools
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Grid2x2Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>학급 생성 · 공동훈련 반영</span>
            </button>

            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>샘플 학급 실적 불러오기</span>
            </button>

            {summary.totalClassCount > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>초기화</span>
              </button>
            )}
          </div>
        </div>

        {/* 7대 영역별 기준 시수 커스텀 스트립 */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {SAFETY_7_ORDER.map((code) => {
            const p = presetMap.get(code)!;
            const areaDeficit = summary.areaDeficitSummary[code];
            return (
              <div
                key={code}
                className={`rounded-xl border p-2.5 text-xs ${
                  areaDeficit && areaDeficit.deficitClassCount > 0
                    ? 'border-rose-200 bg-rose-50/60'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="truncate font-semibold text-slate-800" title={p.name}>
                  {p.areaNo}. {p.shortName}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <span className="text-[11px] text-slate-500">기준</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={p.requiredHours}
                      aria-label={`${p.name} 기준 차시`}
                      onChange={(e) => onUpdatePresetHours(code, Number(e.target.value))}
                      className="w-11 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right text-xs font-bold tabular-nums"
                    />
                    <span className="text-[11px] text-slate-500">h</span>
                  </div>
                </div>
                {areaDeficit && areaDeficit.deficitClassCount > 0 && (
                  <div className="mt-1 text-[10px] font-bold text-rose-700">
                    미달 {areaDeficit.deficitClassCount}학급 (최대 -{areaDeficit.maxDeficitHours}h)
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex flex-col justify-center rounded-xl border border-indigo-200 bg-indigo-50/80 p-2.5 text-center">
            <span className="text-[11px] font-medium text-indigo-700">
              {paceMode === 'semester1_50'
                ? '1학기 목표(50%)'
                : paceMode === 'mid_75'
                ? '중간 목표(75%)'
                : '총 법정 필수'}
            </span>
            <span className="mt-0.5 text-lg font-extrabold tabular-nums text-indigo-950">
              {totalRequiredHours}차시
            </span>
          </div>
        </div>

        {/* 학기 진도 점검 기준 토글 + 공동훈련/학급 생성 도구 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-700">점검 시점 기준:</span>
            {(
              [
                { id: 'semester1_50', label: '1학기 말 (50%)' },
                { id: 'mid_75', label: '2학기 중간 (75%)' },
                { id: 'final_100', label: '학년말 최종 (100%)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangePaceMode(opt.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  paceMode === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            학기 중에도 영역별 진도 미달 학급을 조기 경보할 수 있습니다.
          </span>
        </div>

        {showBulkTools && (
          <div className="mt-3 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* 전교생/학년 공동 안전교육 이력 대장 기록 */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-emerald-950">
                  공동 안전훈련 일괄 반영 &amp; 증빙 이력 기록 (화재대피·생존수영 등)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="date"
                    aria-label="공동훈련 실시 일자"
                    value={bulkDate}
                    onChange={(e) => setBulkDate(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    aria-label="공동훈련 활동명"
                    value={bulkTitle}
                    onChange={(e) => setBulkTitle(e.target.value)}
                    placeholder="활동명 (예: 전교생 화재대피훈련)"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="일괄 반영 대상 학년"
                    value={bulkGrade}
                    onChange={(e) =>
                      setBulkGrade(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">전 학급 ({summary.totalClassCount}학급)</option>
                    {availableGrades.map((g) => (
                      <option key={g} value={g}>
                        {g}학년 전체
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="일괄 반영 안전 영역"
                    value={bulkArea}
                    onChange={(e) => setBulkArea(e.target.value as SafetyArea7Code)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    {SAFETY_7_ORDER.map((code) => (
                      <option key={code} value={code}>
                        {presetMap.get(code)?.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={-10}
                    max={10}
                    step={1}
                    value={bulkDelta}
                    aria-label="가산 차시"
                    onChange={(e) => setBulkDelta(Number(e.target.value) || 1)}
                    className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs font-bold tabular-nums"
                  />
                  <span className="text-xs text-slate-600">차시</span>
                  <button
                    type="button"
                    disabled={summary.totalClassCount === 0}
                    onClick={() => {
                      const cnt = onBulkAddHours({
                        targetGrade: bulkGrade,
                        areaCode: bulkArea,
                        deltaHours: bulkDelta,
                        date: bulkDate,
                        title: bulkTitle || `${presetMap.get(bulkArea)?.shortName} 공동훈련`,
                      });
                      onNotify(
                        `${cnt}개 학급의 [${presetMap.get(bulkArea)?.shortName}]에 ${
                          bulkDelta > 0 ? `+${bulkDelta}` : bulkDelta
                        }차시 반영 및 이력 대장에 기록했습니다.`
                      );
                      setBulkTitle('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    <span>기록·반영</span>
                  </button>
                </div>
              </div>

              {/* 학급 그리드 자동 생성 */}
              <div className="space-y-2 border-t border-emerald-200 pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
                <div className="text-xs font-bold text-slate-900">
                  파일 없이 학급 목록 자동 생성 (특수학급 지원)
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex items-center gap-1">
                    <span>학년 수</span>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={genMaxGrade}
                      onChange={(e) => setGenMaxGrade(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                      className="w-12 rounded border border-slate-300 bg-white px-2 py-1 text-right tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <span>학년당 반 수</span>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={genPerGrade}
                      onChange={(e) => setGenPerGrade(Math.max(1, Math.min(15, Number(e.target.value) || 1)))}
                      className="w-12 rounded border border-slate-300 bg-white px-2 py-1 text-right tabular-nums"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={genSpecial}
                      onChange={(e) => setGenSpecial(e.target.checked)}
                      className="h-3.5 w-3.5 rounded text-indigo-600"
                    />
                    <span>특수학급 포함</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const total = onGenerateClasses({
                        maxGrade: genMaxGrade,
                        classesPerGrade: genPerGrade,
                        includeSpecialClass: genSpecial,
                      });
                      onNotify(`${total}개 학급을 생성했습니다. 셀을 클릭해 차시를 입력하거나 공동훈련을 일괄 반영하세요.`);
                    }}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    학급 생성
                  </button>
                </div>

                {/* 학년별 차등 기준 시수 설정 */}
                {availableGrades.length > 0 && (
                  <div className="border-t border-emerald-200/80 pt-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-bold text-slate-700">학년별 차등 기준:</span>
                      <select
                        aria-label="차등 기준 대상 학년"
                        value={overrideGrade}
                        onChange={(e) => setOverrideGrade(Number(e.target.value))}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                      >
                        {availableGrades.map((g) => (
                          <option key={g} value={g}>
                            {g}학년
                          </option>
                        ))}
                      </select>
                      <span className="text-slate-500">
                        (예: 생존수영 등 특정 학년 별도 기준 적용)
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {SAFETY_7_ORDER.map((code) => {
                        const p = presetMap.get(code)!;
                        const cur = gradeOverrides[overrideGrade]?.[code];
                        return (
                          <label
                            key={code}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                          >
                            <span className="text-slate-600">{p.shortName}</span>
                            <input
                              type="number"
                              min={0}
                              max={30}
                              placeholder={String(p.requiredHours)}
                              value={cur ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                onUpdateGradeOverride(
                                  overrideGrade,
                                  code,
                                  raw === '' ? null : Number(raw)
                                );
                              }}
                              className="w-9 rounded border border-slate-200 px-1 text-right font-bold tabular-nums"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 공동 안전교육 활동 이력 대장 */}
            {events.length > 0 && (
              <div className="border-t border-emerald-200 pt-3">
                <div className="mb-1.5 text-xs font-bold text-emerald-950">
                  공동 안전교육 실시 이력 대장 ({events.length}건 · HWPX/Excel 증빙표 자동 포함)
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-emerald-200 bg-white p-2 text-xs">
                  {events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-50"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-500">{ev.date}</span>
                        <span className="font-semibold text-slate-900">{ev.title}</span>
                        <span className="rounded bg-indigo-50 px-1.5 py-0.2 text-[10px] font-bold text-indigo-700">
                          {ev.targetGrade === 'ALL' ? '전 학년' : `${ev.targetGrade}학년`} ·{' '}
                          {presetMap.get(ev.areaCode)?.shortName} {ev.hours > 0 ? `+${ev.hours}` : ev.hours}h
                        </span>
                        <span className="text-[10px] text-slate-400">
                          ({ev.targetClassIds.length}학급)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const rev = onUndoEvent(ev.id);
                          if (rev) {
                            onNotify(`'${rev.title}' 반영을 취소하고 학급 차시를 되돌렸습니다.`);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        <Undo2 className="h-3 w-3" />
                        <span>취소(Undo)</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {warnings.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            {warnings.join(' · ')}
          </div>
        )}
        {lastError && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{lastError}</span>
          </div>
        )}
      </section>

      {/* 학급 × 7대 영역 51차시 히트맵 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                2
              </span>
              <h2 id="safety51-heatmap-caption" className="text-base font-bold text-slate-900">
                학급 × 7대 안전영역 51차시 히트맵
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                충족 {summary.compliantClassCount} / 미달 {summary.deficitClassCount}학급
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              셀을 클릭하면 해당 학급의 이수 차시를 바로 수정·검산할 수 있습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDeficit}
                onChange={(e) => setOnlyDeficit(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
              />
              <span>미달 학급만 보기 ({summary.deficitClassCount})</span>
            </label>

            <select
              aria-label="학급 안내 멘트 어조"
              value={reminderTone}
              onChange={(e) => setReminderTone(e.target.value as ReminderTone)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="polite">정중 안내형</option>
              <option value="urgent">마감 긴급형</option>
            </select>

            <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeLinks}
                onChange={(e) => setIncludeLinks(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-indigo-600"
              />
              <span>안전정보센터 링크</span>
            </label>

            <button
              type="button"
              disabled={summary.totalClassCount === 0}
              onClick={() => {
                const bulk = buildBulkClassSafetyReminderText(summary.rows, config, {
                  tone: reminderTone,
                  includePortalLinks: includeLinks,
                  customTemplates: customReminderTemplates,
                });
                copyText(
                  bulk,
                  'BULK_CLASS',
                  `미달 학급 ${summary.deficitClassCount}곳 일괄 안내 멘트를 복사했습니다.`
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              {copiedId === 'BULK_CLASS' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <MessageSquareText className="h-3.5 w-3.5 text-slate-600" />
              )}
              <span>미달 학급 안내 일괄 복사</span>
            </button>

            <button
              type="button"
              disabled={summary.totalClassCount === 0 || isVerifying}
              onClick={onRunSupplementPlan}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
            >
              {isVerifying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookOpenCheck className="h-3.5 w-3.5" />
              )}
              <span>
                {isVerifying
                  ? '검산 & 보충 수업안 생성 중...'
                  : hasApiKey
                  ? 'AI 검산 & 보충 수업안 생성 (Stage 2)'
                  : '보충 수업안 추천 보기 (표준안)'}
              </span>
            </button>

            {verification && (
              <button
                type="button"
                onClick={onOpenSupplementDrawer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <span>추천 교안 열기 ({verification.recommendations.length}영역)</span>
              </button>
            )}
          </div>
        </div>

        {summary.rows.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-14 text-center">
            <p className="text-sm font-semibold text-slate-700">
              아직 업로드된 학급 안전교육 실적이 없습니다.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              CSV 또는 <code>.hwpx</code> 실적표를 업로드하거나 [샘플 학급 실적 불러오기]를 클릭해 7대 영역 히트맵을 확인하세요.
            </p>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="safety51-heatmap-caption"
            className="duty-table-wrapper mt-4"
          >
            <table className="duty-table text-xs">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="min-w-[116px] px-4 py-3 text-left font-bold text-slate-700"
                  >
                    학급
                  </th>
                  {SAFETY_7_ORDER.map((code) => {
                    const p = presetMap.get(code)!;
                    const targetHours = summary.areaDeficitSummary[code]?.requiredHours ?? p.requiredHours;
                    return (
                      <th
                        key={code}
                        scope="col"
                        className="min-w-[92px] px-2.5 py-2.5 text-center font-bold text-slate-700"
                      >
                        <div>{p.shortName}</div>
                        <div className="mt-0.5 text-[10px] font-medium text-slate-500 tabular-nums">
                          {paceMode === 'final_100'
                            ? `기준 ${targetHours}차시`
                            : `목표 ${targetHours} / 연 ${p.requiredHours}`}
                        </div>
                      </th>
                    );
                  })}
                  <th
                    scope="col"
                    className="min-w-[90px] px-3 py-3 text-center font-bold text-slate-700"
                  >
                    총합 ({totalRequiredHours}h)
                  </th>
                  <th
                    scope="col"
                    className="min-w-[116px] px-3 py-3 text-center font-bold text-slate-700"
                  >
                    판정
                  </th>
                  <th
                    scope="col"
                    className="min-w-[100px] px-3 py-3 text-center font-bold text-slate-700 no-print"
                  >
                    담임 안내
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedRows.map((row) => (
                  <tr key={row.classId} className="hover:bg-slate-50/70">
                    <th scope="row" className="px-4 py-3 text-left font-bold text-slate-900">
                      {row.classId}
                    </th>

                    {SAFETY_7_ORDER.map((code) => {
                      const st = row.areas[code];
                      const isEditing =
                        editingCell?.classId === row.classId && editingCell?.code === code;

                      const cellStyle =
                        st.status === 'COMPLETED'
                          ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                          : st.status === 'IN_PROGRESS'
                          ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-300'
                          : 'bg-rose-100 text-rose-900 ring-1 ring-rose-400';

                      return (
                        <td key={code} className="px-2 py-2.5 text-center">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={40}
                              autoFocus
                              defaultValue={st.completedHours}
                              onBlur={(e) => {
                                onUpdateClassHours(row.classId, code, Number(e.target.value));
                                setEditingCell(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  onUpdateClassHours(
                                    row.classId,
                                    code,
                                    Number((e.target as HTMLInputElement).value)
                                  );
                                  setEditingCell(null);
                                } else if (e.key === 'Escape') {
                                  setEditingCell(null);
                                }
                              }}
                              className="w-16 rounded-md border border-indigo-400 bg-white px-2 py-1 text-center text-xs font-bold tabular-nums focus:outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEditingCell({ classId: row.classId, code })}
                              title="클릭하여 이수 차시 수정"
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums transition-transform hover:scale-[1.03] cursor-pointer ${cellStyle}`}
                            >
                              <span>{st.completedHours}h</span>
                              {st.deficitHours > 0 && (
                                <span className="rounded bg-rose-600 px-1 py-0.2 text-[10px] font-extrabold text-white">
                                  -{st.deficitHours}h
                                </span>
                              )}
                            </button>
                          )}
                        </td>
                      );
                    })}

                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-900">
                      {row.totalCompletedHours}차시
                    </td>

                    <td className="px-3 py-2.5 text-center">
                      {row.isCompliant ? (
                        <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          전 영역 충족
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                          미달 (-{row.totalDeficitHours}차시)
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-2.5 text-center no-print">
                      {(() => {
                        const sentKey = `B::${row.classId}`;
                        const sentDate = reminderSentLog[sentKey];
                        return (
                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const msg = buildClassSafetyReminderMessage(row, config, {
                                  tone: reminderTone,
                                  includePortalLinks: includeLinks,
                                  customTemplates: customReminderTemplates,
                                });
                                copyText(
                                  msg,
                                  row.classId,
                                  `${row.classId} 담임 안내 멘트를 복사했습니다.`
                                );
                                onMarkReminderSent(sentKey);
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                                row.isCompliant
                                  ? 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              }`}
                            >
                              {copiedId === row.classId ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" />
                                  <span>복사됨</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>안내 복사</span>
                                </>
                              )}
                            </button>
                            {sentDate && (
                              <span className="text-[10px] font-medium text-emerald-700">
                                발송 {sentDate}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
