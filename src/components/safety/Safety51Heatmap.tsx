import { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  Copy,
  FileUp,
  Loader2,
  MessageSquareText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  SAFETY_7_ORDER,
  SCHOOL_LEVEL_LABELS,
} from '../../constants/safety51Presets';
import type {
  AcademicPeriodConfig,
  SafetyArea7Code,
  SafetyArea7Preset,
  SchoolLevel,
  TrackBAggregationSummary,
  TrackBVerificationResult,
} from '../../types/dutyClock';
import {
  buildBulkClassSafetyReminderText,
  buildClassSafetyReminderMessage,
} from '../../services/aggregator/reminderBuilder';

interface Safety51HeatmapProps {
  schoolLevel: SchoolLevel;
  onChangeSchoolLevel: (level: SchoolLevel) => void;
  presets: SafetyArea7Preset[];
  onUpdatePresetHours: (code: SafetyArea7Code, hours: number) => void;
  summary: TrackBAggregationSummary;
  config: AcademicPeriodConfig;
  warnings: string[];
  lastError: string | null;
  hasApiKey: boolean;
  isVerifying: boolean;
  verification: TrackBVerificationResult | null;
  onFileSelected: (file: File) => void;
  onUpdateClassHours: (classId: string, code: SafetyArea7Code, hours: number) => void;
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
  summary,
  config,
  warnings,
  lastError,
  hasApiKey,
  isVerifying,
  verification,
  onFileSelected,
  onUpdateClassHours,
  onLoadSample,
  onClear,
  onRunSupplementPlan,
  onOpenSupplementDrawer,
  onNotify,
}: Safety51HeatmapProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [onlyDeficit, setOnlyDeficit] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{ classId: string; code: SafetyArea7Code } | null>(
    null
  );

  const presetMap = new Map(presets.map((p) => [p.code, p]));
  const totalRequiredHours = presets.reduce((sum, p) => sum + p.requiredHours, 0);
  const displayedRows = onlyDeficit ? summary.rows.filter((r) => !r.isCompliant) : summary.rows;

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
              CSV 또는 <code>.hwpx</code> 실적표를 올려 부족 차시를 즉시 검출하세요.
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
              accept=".csv,.hwpx,text/csv"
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
              <span>실적 CSV / .hwpx 업로드</span>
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
            <span className="text-[11px] font-medium text-indigo-700">총 법정 필수</span>
            <span className="mt-0.5 text-lg font-extrabold tabular-nums text-indigo-950">
              {totalRequiredHours}차시
            </span>
          </div>
        </div>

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

            <button
              type="button"
              disabled={summary.totalClassCount === 0}
              onClick={() => {
                const bulk = buildBulkClassSafetyReminderText(summary.rows, config);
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
                    return (
                      <th
                        key={code}
                        scope="col"
                        className="min-w-[92px] px-2.5 py-2.5 text-center font-bold text-slate-700"
                      >
                        <div>{p.shortName}</div>
                        <div className="mt-0.5 text-[10px] font-medium text-slate-500 tabular-nums">
                          기준 {p.requiredHours}차시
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
                      <button
                        type="button"
                        onClick={() => {
                          const msg = buildClassSafetyReminderMessage(row, config);
                          copyText(msg, row.classId, `${row.classId} 담임 안내 멘트를 복사했습니다.`);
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
