import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Filter,
  MessageSquareText,
  Search,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  ParsedCertificate,
  TrackAAggregationSummary,
  UploadedCertItem,
} from '../../types/dutyClock';
import { formatHoursShort } from '../../services/aggregator/hoursAggregator';
import {
  buildBulkStaffReminderText,
  buildStaffReminderMessage,
} from '../../services/aggregator/reminderBuilder';
import type { LocalStaffMap } from '../../services/privacy/staffAnonymizer';

interface StaffComplianceMatrixProps {
  summary: TrackAAggregationSummary;
  presets: LegalTrainingPreset[];
  config: AcademicPeriodConfig;
  staffMap: LocalStaffMap;
  revealRealNames: boolean;
  onToggleRevealRealNames: (next: boolean) => void;
  lowConfidenceItems: Array<{ parsed: ParsedCertificate; uploaded?: UploadedCertItem }>;
  onOpenReview: (parsed: ParsedCertificate) => void;
  onNotify: (msg: string) => void;
}

type FilterMode = 'ALL' | 'INCOMPLETE' | 'COMPLETED';

export function StaffComplianceMatrix({
  summary,
  presets,
  config,
  staffMap,
  revealRealNames,
  onToggleRevealRealNames,
  lowConfidenceItems,
  onOpenReview,
  onNotify,
}: StaffComplianceMatrixProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activePresets = useMemo(() => presets.filter((p) => p.enabled), [presets]);

  const filteredRows = useMemo(() => {
    return summary.rows.filter((row) => {
      if (filterMode === 'INCOMPLETE' && row.isFullyCompliant) return false;
      if (filterMode === 'COMPLETED' && !row.isFullyCompliant) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const anonMatch = row.staffAnonId.toLowerCase().includes(q);
        const realName = (staffMap.getRealName(row.staffAnonId) ?? '').toLowerCase();
        const realMatch = revealRealNames && realName.includes(q);
        if (!anonMatch && !realMatch) return false;
      }
      return true;
    });
  }, [summary.rows, filterMode, searchQuery, staffMap, revealRealNames]);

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

  const incompleteCount = summary.totalStaffCount - summary.fullyCompliantStaffCount;

  return (
    <div className="space-y-5">
      {/* Step 2: 저신뢰 OCR 검수 카드 스트립 */}
      {lowConfidenceItems.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/80 p-4 shadow-xs no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" aria-hidden="true" />
              <h2 className="text-sm font-bold text-amber-950">
                저신뢰 OCR 검수 필요 ({lowConfidenceItems.length}건) — 흐린 스캔본·불명확 시수 확인
              </h2>
            </div>
            <span className="text-xs text-amber-800">
              원본 이미지 대조 또는 Stage 1.5 정밀 확대 재판독으로 정확도를 확정하세요.
            </span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {lowConfidenceItems.map(({ parsed, uploaded }) => (
              <div
                key={parsed.certId}
                className="flex items-center gap-3 rounded-xl border border-amber-200 bg-white p-3 shadow-2xs"
              >
                {uploaded?.previewDataUrl && (
                  <img
                    src={uploaded.previewDataUrl}
                    alt={`${parsed.certId} 미리보기`}
                    className="h-16 w-12 shrink-0 rounded border border-slate-200 object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                      {parsed.certId}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-700">
                      {staffMap.getDisplayName(parsed.staffAnonId, revealRealNames)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs font-medium text-slate-900">
                    {parsed.courseTitle}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {parsed.durationMinutes}분 · {parsed.completionDate || '일자 미확인'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenReview(parsed)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  <SearchCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>정밀 검수</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 자동 필터링 알림 배너 (유효기간 외 / 중복 발급번호) */}
      {summary.excludedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-2.5 text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <span>
              <strong>결정론적 검산 자동 제외:</strong> 총 {summary.excludedCount}건 제외됨 (전년도·유효기간 외{' '}
              <strong>{summary.outOfPeriodCount}건</strong> · 중복 제출{' '}
              <strong>{summary.duplicateCount}건</strong>)
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            유효 이수증 {summary.validatedCertificates.filter((c) => c.isValid).length}건만 집계에 반영되었습니다.
          </span>
        </div>
      )}

      {/* Step 3: 교직원 × 법정영역 이수 매트릭스 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                2
              </span>
              <h2 id="staff-matrix-caption" className="text-base font-bold text-slate-900">
                교직원 × 법정의무교육 이수 매트릭스
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                {summary.fullyCompliantStaffCount}/{summary.totalStaffCount}명 완료
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              초록: 기준 충족 · 노랑: 일부 이수(부족) · 빨강: 미이수 · 각 셀을 클릭해 관련 이수증을 검수할 수 있습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            {/* 로컬 실명 재결합 토글 */}
            <button
              type="button"
              onClick={() => onToggleRevealRealNames(!revealRealNames)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                revealRealNames
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="실명은 브라우저 로컬 메모리에서만 재결합되며 외부 서버로 전송되지 않습니다."
            >
              {revealRealNames ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{revealRealNames ? '로컬 실명 표시 중' : '익명 ID 모드 (Zero-PII)'}</span>
            </button>

            {/* 미이수자 일괄 안내 복사 */}
            <button
              type="button"
              disabled={summary.rows.length === 0}
              onClick={() => {
                const bulk = buildBulkStaffReminderText(
                  summary.rows,
                  config,
                  staffMap,
                  revealRealNames
                );
                copyText(
                  bulk,
                  'BULK_STAFF',
                  `미이수 교직원 ${incompleteCount}명 일괄 안내 멘트를 클립보드에 복사했습니다.`
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
            >
              {copiedId === 'BULK_STAFF' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <MessageSquareText className="h-3.5 w-3.5" />
              )}
              <span>미이수자 일괄 안내 복사 ({incompleteCount}명)</span>
            </button>
          </div>
        </div>

        {/* 필터 & 검색 바 */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'ALL', label: `전체 (${summary.totalStaffCount})` },
                { id: 'INCOMPLETE', label: `미이수·부족 (${incompleteCount})` },
                { id: 'COMPLETED', label: `완료 (${summary.fullyCompliantStaffCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  filterMode === opt.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.id === 'INCOMPLETE' && <Filter className="h-3 w-3 text-rose-500" />}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={revealRealNames ? '성명 또는 교직원 ID 검색...' : '교직원 ID 검색...'}
              aria-label="교직원 검색"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* 테이블 */}
        {summary.rows.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-14 text-center">
            <p className="text-sm font-semibold text-slate-700">
              아직 집계된 교직원 이수증이 없습니다.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              상단에서 이수증 PDF/이미지를 업로드하거나 [가상 이수증 15건 체험]을 클릭해 바로 확인해 보세요.
            </p>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="staff-matrix-caption"
            className="duty-table-wrapper mt-4"
          >
            <table className="duty-table text-xs">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="min-w-[140px] px-4 py-3 text-left font-bold text-slate-700"
                  >
                    {revealRealNames ? '교직원 (익명 ID)' : '교직원 익명 ID'}
                  </th>
                  {activePresets.map((preset) => {
                    const stat = summary.areaStats[preset.code];
                    return (
                      <th
                        key={preset.code}
                        scope="col"
                        className="min-w-[92px] px-2.5 py-2.5 text-center font-bold text-slate-700"
                      >
                        <div>{preset.shortName}</div>
                        <div className="mt-0.5 text-[10px] font-medium text-slate-500 tabular-nums">
                          기준 {preset.requiredHours}h · {stat?.completionRate ?? 0}%
                        </div>
                      </th>
                    );
                  })}
                  <th
                    scope="col"
                    className="min-w-[82px] px-3 py-3 text-center font-bold text-slate-700"
                  >
                    달성률
                  </th>
                  <th
                    scope="col"
                    className="min-w-[116px] px-3 py-3 text-center font-bold text-slate-700 no-print"
                  >
                    개별 안내
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => {
                  const displayName = staffMap.getDisplayName(row.staffAnonId, revealRealNames);
                  return (
                    <tr key={row.staffAnonId} className="hover:bg-slate-50/70">
                      <th scope="row" className="px-4 py-3 text-left font-semibold text-slate-900">
                        <div>{displayName}</div>
                        <div className="text-[11px] font-normal text-slate-400">
                          유효 이수증 {row.certificateCount}건
                        </div>
                      </th>

                      {activePresets.map((preset) => {
                        const cell = row.areaMap[preset.code];
                        const linkedCertId = cell?.certificateIds[0];
                        const linkedCert = linkedCertId
                          ? summary.validatedCertificates.find((c) => c.certId === linkedCertId)
                          : undefined;

                        let pillClass =
                          'bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100';
                        let label = '미이수';

                        if (cell?.status === 'COMPLETED') {
                          pillClass =
                            'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100';
                          label = `완료 ${formatHoursShort(cell.completedMinutes)}`;
                        } else if (cell?.status === 'IN_PROGRESS') {
                          pillClass =
                            'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100';
                          label = `${formatHoursShort(cell.completedMinutes)}/${preset.requiredHours}h`;
                        }

                        return (
                          <td key={preset.code} className="px-2 py-2.5 text-center">
                            {linkedCert ? (
                              <button
                                type="button"
                                onClick={() => onOpenReview(linkedCert)}
                                title={`${linkedCert.courseTitle} (${linkedCert.completionDate})`}
                                className={`inline-flex flex-col items-center rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${pillClass}`}
                              >
                                <span>{label}</span>
                                {cell.subAreasTotal ? (
                                  <span className="text-[9px] opacity-80">
                                    {cell.subAreasFulfilled}/{cell.subAreasTotal}영역
                                  </span>
                                ) : null}
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums ${pillClass}`}
                              >
                                {label}
                              </span>
                            )}
                          </td>
                        );
                      })}

                      <td className="px-3 py-2.5 text-center tabular-nums">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            row.isFullyCompliant
                              ? 'bg-emerald-100 text-emerald-800'
                              : row.completionRate >= 50
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {row.completionRate}%
                        </span>
                      </td>

                      <td className="px-3 py-2.5 text-center no-print">
                        <button
                          type="button"
                          onClick={() => {
                            const msg = buildStaffReminderMessage(
                              row,
                              config,
                              staffMap,
                              revealRealNames
                            );
                            copyText(
                              msg,
                              row.staffAnonId,
                              `${displayName} 안내 멘트를 복사했습니다.`
                            );
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                            row.isFullyCompliant
                              ? 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                              : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                          }`}
                        >
                          {copiedId === row.staffAnonId ? (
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
