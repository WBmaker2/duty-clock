import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Filter,
  MessageSquareText,
  PlusCircle,
  RotateCcw,
  Search,
  SearchCheck,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { STAFF_ROLE_LABELS } from '../../constants/legalTrainingPresets';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  ParsedCertificate,
  ReminderTemplateConfig,
  StaffRole,
  TrackAAggregationSummary,
  UploadedCertItem,
  ValidatedCertificate,
} from '../../types/dutyClock';
import { formatHoursShort } from '../../services/aggregator/hoursAggregator';
import {
  buildBulkStaffReminderText,
  buildReminderMailMergeCsv,
  buildStaffReminderMessage,
  type ReminderTone,
} from '../../services/aggregator/reminderBuilder';
import { downloadCsvText } from '../../services/export/csvExporter';
import type { LocalStaffMap } from '../../services/privacy/staffAnonymizer';

interface StaffComplianceMatrixProps {
  summary: TrackAAggregationSummary;
  presets: LegalTrainingPreset[];
  config: AcademicPeriodConfig;
  staffMap: LocalStaffMap;
  revealRealNames: boolean;
  onToggleRevealRealNames: (next: boolean) => void;
  lowConfidenceItems: Array<{ parsed: ParsedCertificate; uploaded?: UploadedCertItem }>;
  reminderSentLog: Record<string, string>;
  customReminderTemplates?: Partial<ReminderTemplateConfig>;
  onMarkReminderSent: (key: string) => void;
  onOpenReview: (parsed: ParsedCertificate) => void;
  onForceIncludeCert: (cert: ParsedCertificate) => void;
  onDeleteCert: (certId: string) => void;
  onRegisterManualCert: (params: {
    staffAnonId: string;
    areaCode: string;
    courseTitle: string;
    durationMinutes: number;
    completionDate: string;
    issuer?: string;
  }) => Promise<ParsedCertificate>;
  onToggleAreaExempt: (anonId: string, areaCode: string) => Promise<boolean | undefined>;
  onNotify: (msg: string) => void;
}

type FilterMode = 'ALL' | 'INCOMPLETE' | 'COMPLETED' | 'EXEMPT';
type SortMode = 'ID' | 'NAME' | 'RATE_ASC' | 'DEFICIT_DESC';

export function StaffComplianceMatrix({
  summary,
  presets,
  config,
  staffMap,
  revealRealNames,
  onToggleRevealRealNames,
  lowConfidenceItems,
  reminderSentLog,
  customReminderTemplates,
  onMarkReminderSent,
  onOpenReview,
  onForceIncludeCert,
  onDeleteCert,
  onRegisterManualCert,
  onToggleAreaExempt,
  onNotify,
}: StaffComplianceMatrixProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [roleFilter, setRoleFilter] = useState<StaffRole | 'ALL'>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('ID');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reminderTone, setReminderTone] = useState<ReminderTone>('polite');
  const [includeLinks, setIncludeLinks] = useState<boolean>(true);
  const [showExcludedList, setShowExcludedList] = useState(false);
  const [multiCertPicker, setMultiCertPicker] = useState<{
    title: string;
    certs: ValidatedCertificate[];
  } | null>(null);
  const [manualCellTarget, setManualCellTarget] = useState<{
    staffAnonId: string;
    displayName: string;
    preset: LegalTrainingPreset;
    isCurrentlyExempt: boolean;
  } | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualMinutes, setManualMinutes] = useState(60);
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));

  const activePresets = useMemo(() => presets.filter((p) => p.enabled), [presets]);
  const excludedOrOtherCerts = useMemo(
    () =>
      summary.validatedCertificates.filter(
        (c) => !c.isValid || c.matchedCategoryCodes.every((code) => code === 'OTHER')
      ),
    [summary.validatedCertificates]
  );

  const filteredRows = useMemo(() => {
    const list = summary.rows.filter((row) => {
      const entry = staffMap.getEntry(row.staffAnonId);
      if (filterMode === 'INCOMPLETE' && (row.isFullyCompliant || row.isExemptAll)) return false;
      if (filterMode === 'COMPLETED' && (!row.isFullyCompliant || row.isExemptAll)) return false;
      if (filterMode === 'EXEMPT' && !row.isExemptAll && (row.exemptAreaCount ?? 0) === 0) {
        return false;
      }

      if (roleFilter !== 'ALL' && (entry?.role ?? 'OTHER') !== roleFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const anonMatch = row.staffAnonId.toLowerCase().includes(q);
        const deptMatch = (entry?.department ?? '').toLowerCase().includes(q);
        const realName = (staffMap.getRealName(row.staffAnonId) ?? '').toLowerCase();
        const realMatch = revealRealNames && realName.includes(q);
        if (!anonMatch && !realMatch && !deptMatch) return false;
      }
      return true;
    });

    if (sortMode === 'RATE_ASC') {
      list.sort((a, b) => {
        if (Boolean(a.isExemptAll) !== Boolean(b.isExemptAll)) return a.isExemptAll ? 1 : -1;
        return a.completionRate - b.completionRate || b.totalDeficitMinutes - a.totalDeficitMinutes;
      });
    } else if (sortMode === 'DEFICIT_DESC') {
      list.sort((a, b) => b.totalDeficitMinutes - a.totalDeficitMinutes);
    } else if (sortMode === 'NAME') {
      list.sort((a, b) =>
        staffMap
          .getDisplayName(a.staffAnonId, revealRealNames)
          .localeCompare(staffMap.getDisplayName(b.staffAnonId, revealRealNames), 'ko')
      );
    }
    return list;
  }, [summary.rows, filterMode, roleFilter, sortMode, searchQuery, staffMap, revealRealNames]);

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
  const exemptAllCount = summary.exemptAllStaffCount ?? 0;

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

      {/* 자동 필터링 알림 배너 + 제외·미분류 이수증 상세 검수 패널 */}
      {excludedOrOtherCerts.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-2.5 text-xs text-slate-700 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <span>
                <strong>결정론적 검산 제외·미분류:</strong> 총 {excludedOrOtherCerts.length}건 (전년도·유효기간 외{' '}
                <strong>{summary.outOfPeriodCount}건</strong> · 중복 제출{' '}
                <strong>{summary.duplicateCount}건</strong>)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowExcludedList((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <span>{showExcludedList ? '내역 접기' : '제외·미분류 내역 검수'}</span>
              {showExcludedList ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {showExcludedList && (
            <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {excludedOrOtherCerts.map((cert) => {
                const reasonBadge =
                  cert.excludedReason === 'OUT_OF_PERIOD'
                    ? '유효기간 외'
                    : cert.excludedReason === 'DUPLICATE'
                    ? `중복 (${cert.duplicateOfCertId ?? ''})`
                    : cert.excludedReason === 'INVALID_DATE'
                    ? '일자 오류'
                    : '미분류(OTHER)';
                return (
                  <div
                    key={cert.certId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                          {reasonBadge}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-slate-600">
                          {cert.certId}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {staffMap.getDisplayName(cert.staffAnonId, revealRealNames)}
                        </span>
                        <span className="truncate text-slate-700">{cert.courseTitle}</span>
                        <span className="text-[11px] text-slate-400">
                          ({cert.completionDate || '일자없음'} · {cert.durationMinutes}분)
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!cert.isValid && (
                        <button
                          type="button"
                          onClick={() => onForceIncludeCert({ ...cert, forceInclude: true })}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>예외 인정</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenReview(cert)}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCert(cert.certId)}
                        aria-label={`${cert.certId} 삭제`}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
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
                {exemptAllCount > 0 ? ` · 면제 ${exemptAllCount}명` : ''}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              초록: 충족 · 노랑: 부족 · 빨강: 미이수 · 회색: 면제 · 빈 셀을 클릭하면 수동 이수 등록 또는 개별 면제를 설정할 수 있습니다.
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

            {/* 안내 멘트 옵션 (어조 + 연수원 링크) */}
            <select
              aria-label="안내 멘트 어조 선택"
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
              <span>연수원 링크</span>
            </label>

            {/* 미이수자 일괄 안내 복사 */}
            <button
              type="button"
              disabled={summary.rows.length === 0}
              onClick={() => {
                const bulk = buildBulkStaffReminderText(
                  summary.rows,
                  config,
                  staffMap,
                  revealRealNames,
                  {
                    tone: reminderTone,
                    includePortalLinks: includeLinks,
                    customTemplates: customReminderTemplates,
                  }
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

            <button
              type="button"
              disabled={incompleteCount === 0}
              onClick={() => {
                const csv = buildReminderMailMergeCsv(
                  summary.rows,
                  config,
                  staffMap,
                  revealRealNames,
                  {
                    tone: reminderTone,
                    includePortalLinks: includeLinks,
                    customTemplates: customReminderTemplates,
                  }
                );
                downloadCsvText(
                  csv,
                  `${config.schoolName}_${config.year}_미이수자_메일머지.csv`
                );
                onNotify(`미이수자 ${incompleteCount}명 메일 머지용 CSV를 다운로드했습니다.`);
              }}
              title="쿨메신저/업무메일 일괄 발송용 안내문구 포함 CSV"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>안내 CSV</span>
            </button>
          </div>
        </div>

        {/* 필터 & 검색 바 */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'ALL', label: `전체 (${summary.rows.length})` },
                  { id: 'INCOMPLETE', label: `미이수·부족 (${incompleteCount})` },
                  { id: 'COMPLETED', label: `완료 (${summary.fullyCompliantStaffCount})` },
                  ...(exemptAllCount > 0 ? [{ id: 'EXEMPT' as const, label: `면제 (${exemptAllCount})` }] : []),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterMode(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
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

            <select
              aria-label="직종 필터"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as StaffRole | 'ALL')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">모든 직종</option>
              {(Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).map((role) => (
                <option key={role} value={role}>
                  {STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </select>

            <select
              aria-label="정렬 기준"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="ID">익명 ID순</option>
              <option value="NAME">이름순</option>
              <option value="RATE_ASC">달성률 낮은 순</option>
              <option value="DEFICIT_DESC">부족 시간 많은 순</option>
            </select>
          </div>

          <div className="relative w-full sm:w-60">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={revealRealNames ? '성명·부서·ID 검색...' : '교직원 ID·부서 검색...'}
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
              상단에서 이수증 PDF/이미지를 업로드하거나 [가상 이수증 16건 체험]을 클릭해 바로 확인해 보세요.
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
                  const staffEntry = staffMap.getEntry(row.staffAnonId);
                  return (
                    <tr key={row.staffAnonId} className="hover:bg-slate-50/70">
                      <th scope="row" className="px-4 py-3 text-left font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span className={row.isExemptAll ? 'text-slate-400 line-through' : ''}>
                            {displayName}
                          </span>
                          {row.isExemptAll && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              전체면제
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-slate-400">
                          <span>유효 이수증 {row.certificateCount}건</span>
                          {staffEntry?.role && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-medium text-slate-600">
                              {STAFF_ROLE_LABELS[staffEntry.role]}
                            </span>
                          )}
                          {staffEntry?.exemptNote && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                              {staffEntry.exemptNote}
                            </span>
                          )}
                        </div>
                      </th>

                      {activePresets.map((preset) => {
                        const cell = row.areaMap[preset.code];
                        const linkedCerts = (cell?.certificateIds ?? [])
                          .map((id) =>
                            summary.validatedCertificates.find((c) => c.certId === id)
                          )
                          .filter((c): c is ValidatedCertificate => Boolean(c));
                        const linkedCert = linkedCerts[0];

                        let pillClass =
                          'bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100';
                        let label = '미이수';

                        if (cell?.status === 'EXEMPT') {
                          pillClass =
                            'bg-slate-100 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-200';
                          label = '면제';
                        } else if (cell?.status === 'COMPLETED') {
                          pillClass =
                            'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100';
                          label = `완료 ${formatHoursShort(cell.completedMinutes)}`;
                        } else if (cell?.status === 'IN_PROGRESS') {
                          pillClass =
                            'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100';
                          label = `${formatHoursShort(cell.completedMinutes)}/${preset.requiredHours}h`;
                        }

                        const openManualModal = () => {
                          setManualCellTarget({
                            staffAnonId: row.staffAnonId,
                            displayName,
                            preset,
                            isCurrentlyExempt: Boolean(
                              staffEntry?.exemptAreaCodes?.includes(preset.code)
                            ),
                          });
                          setManualTitle(`${preset.name} (수동 확인)`);
                          setManualMinutes(cell?.deficitMinutes || preset.requiredMinutes);
                          setManualDate(new Date().toISOString().slice(0, 10));
                        };

                        return (
                          <td key={preset.code} className="px-2 py-2.5 text-center">
                            {linkedCert && cell?.status !== 'EXEMPT' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (linkedCerts.length === 1) {
                                    onOpenReview(linkedCert);
                                  } else {
                                    setMultiCertPicker({
                                      title: `${displayName} · ${preset.shortName} (${linkedCerts.length}건)`,
                                      certs: linkedCerts,
                                    });
                                  }
                                }}
                                title={`${linkedCert.courseTitle} (${linkedCert.completionDate})${
                                  linkedCerts.length > 1 ? ` 외 ${linkedCerts.length - 1}건` : ''
                                }`}
                                className={`inline-flex flex-col items-center rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${pillClass}`}
                              >
                                <span>
                                  {label}
                                  {linkedCerts.length > 1 ? ` (${linkedCerts.length})` : ''}
                                </span>
                                {cell.subAreasTotal ? (
                                  <span className="text-[9px] opacity-80">
                                    {cell.subAreasFulfilled}/{cell.subAreasTotal}영역
                                  </span>
                                ) : null}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={openManualModal}
                                disabled={row.isExemptAll}
                                title={
                                  row.isExemptAll
                                    ? '전체 면제 대상자입니다.'
                                    : '클릭하여 수동 이수 등록 또는 개별 면제 설정'
                                }
                                className={`inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer disabled:cursor-default ${pillClass}`}
                              >
                                {label}
                              </button>
                            )}
                          </td>
                        );
                      })}

                      <td className="px-3 py-2.5 text-center tabular-nums">
                        {row.isExemptAll ? (
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-500">
                            면제
                          </span>
                        ) : (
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
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-center no-print">
                        {(() => {
                          const sentKey = `A::${row.staffAnonId}`;
                          const sentDate = reminderSentLog[sentKey];
                          return (
                            <div className="flex flex-col items-center gap-1">
                              <button
                                type="button"
                                disabled={row.isExemptAll}
                                onClick={() => {
                                  const msg = buildStaffReminderMessage(
                                    row,
                                    config,
                                    staffMap,
                                    revealRealNames,
                                    {
                                      tone: reminderTone,
                                      includePortalLinks: includeLinks,
                                      customTemplates: customReminderTemplates,
                                    }
                                  );
                                  copyText(
                                    msg,
                                    row.staffAnonId,
                                    `${displayName} 안내 멘트를 복사했습니다.`
                                  );
                                  onMarkReminderSent(sentKey);
                                }}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                                  row.isFullyCompliant || row.isExemptAll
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 단건 수동 이수 등록 & 개별 영역 면제 모달 */}
      {manualCellTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 no-print"
          onClick={() => setManualCellTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {manualCellTarget.displayName} · {manualCellTarget.preset.shortName}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  종이 이수증 현장 확인 등록 또는 해당 영역 개별 면제를 설정합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualCellTarget(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                닫기
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-700">과정명 (증빙 메모)</span>
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-slate-700">이수 시간 (분)</span>
                  <input
                    type="number"
                    min={10}
                    max={600}
                    step={30}
                    value={manualMinutes}
                    onChange={(e) => setManualMinutes(Math.max(10, Number(e.target.value) || 60))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">이수 완료일</span>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </label>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={async () => {
                  const nextExempt = await onToggleAreaExempt(
                    manualCellTarget.staffAnonId,
                    manualCellTarget.preset.code
                  );
                  onNotify(
                    `${manualCellTarget.displayName}의 [${manualCellTarget.preset.shortName}] 영역을 ${
                      nextExempt ? '개별 면제 처리' : '면제 해제'
                    }했습니다.`
                  );
                  setManualCellTarget(null);
                }}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {manualCellTarget.isCurrentlyExempt ? '이 영역 면제 해제' : '이 영역 개별 면제'}
              </button>

              <button
                type="button"
                onClick={async () => {
                  await onRegisterManualCert({
                    staffAnonId: manualCellTarget.staffAnonId,
                    areaCode: manualCellTarget.preset.code,
                    courseTitle: manualTitle,
                    durationMinutes: manualMinutes,
                    completionDate: manualDate,
                  });
                  onNotify(
                    `${manualCellTarget.displayName} · [${manualCellTarget.preset.shortName}] ${manualMinutes}분 수동 이수 등록 완료`
                  );
                  setManualCellTarget(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>수동 이수 등록</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 다건 이수증 선택 오버레이 */}
      {multiCertPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 no-print"
          onClick={() => setMultiCertPicker(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{multiCertPicker.title}</h3>
              <button
                type="button"
                onClick={() => setMultiCertPicker(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                닫기
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {multiCertPicker.certs.map((c) => (
                <button
                  key={c.certId}
                  type="button"
                  onClick={() => {
                    setMultiCertPicker(null);
                    onOpenReview(c);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-xs hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-indigo-700">{c.certId}</span>
                    <span className="text-[11px] font-semibold text-slate-600">
                      {c.durationMinutes}분 · {c.completionDate}
                    </span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-900">{c.courseTitle}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{c.issuer}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
