import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  Printer,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { STAFF_ROLE_LABELS, STAFF_ROLE_ORDER } from '../../constants/legalTrainingPresets';
import { SAFETY_7_ORDER } from '../../constants/safety51Presets';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  SafetyTrainingEvent,
  StaffRole,
  TrackAAggregationSummary,
  TrackBAggregationSummary,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../../services/privacy/staffAnonymizer';

interface ExecutiveSummaryDashboardProps {
  config: AcademicPeriodConfig;
  trackASummary: TrackAAggregationSummary;
  legalPresets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
  trackBSummary: TrackBAggregationSummary;
  events: SafetyTrainingEvent[];
  onJumpToTrack: (track: 'trackA' | 'trackB') => void;
}

function getDDayLabel(deadlineDate: string): { label: string; urgent: boolean } {
  const m = deadlineDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { label: deadlineDate || '미지정', urgent: false };
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays === 0) return { label: 'D-Day (오늘 마감)', urgent: true };
  if (diffDays > 0) return { label: `D-${diffDays}`, urgent: diffDays <= 14 };
  return { label: `D+${Math.abs(diffDays)} (마감 경과)`, urgent: true };
}

export function ExecutiveSummaryDashboard({
  config,
  trackASummary,
  legalPresets,
  staffMap,
  trackBSummary,
  events,
  onJumpToTrack,
}: ExecutiveSummaryDashboardProps) {
  const activePresets = legalPresets.filter((p) => p.enabled);
  const dday = getDDayLabel(config.deadlineDate);

  // Track A 병목 영역 TOP 3
  const bottleneckA = activePresets
    .map((p) => {
      const st = trackASummary.areaStats[p.code];
      return {
        code: p.code,
        label: p.shortName,
        rate: st?.completionRate ?? 0,
        incomplete: (st?.missingStaff ?? 0) + (st?.inProgressStaff ?? 0),
        target: st?.targetStaff ?? trackASummary.totalStaffCount,
      };
    })
    .filter((item) => item.target > 0)
    .sort((a, b) => a.rate - b.rate || b.incomplete - a.incomplete);

  const top3Bottlenecks = bottleneckA.slice(0, 3);

  // Track A 직종별 달성률
  const roleStats = STAFF_ROLE_ORDER.map((role: StaffRole) => {
    const rows = trackASummary.rows.filter(
      (r) => !r.isExemptAll && (staffMap.getEntry(r.staffAnonId)?.role ?? 'OTHER') === role
    );
    const completed = rows.filter((r) => r.isFullyCompliant).length;
    const rate = rows.length === 0 ? 0 : Math.round((completed / rows.length) * 100);
    return { role, label: STAFF_ROLE_LABELS[role], total: rows.length, completed, rate };
  }).filter((s) => s.total > 0);

  // Track B 학년별 달성률
  const gradeSet = Array.from(new Set(trackBSummary.rows.map((r) => r.grade))).sort((a, b) => a - b);
  const gradeStats = gradeSet.map((g) => {
    const rows = trackBSummary.rows.filter((r) => r.grade === g);
    const compliant = rows.filter((r) => r.isCompliant).length;
    const rate = rows.length === 0 ? 0 : Math.round((compliant / rows.length) * 100);
    return { grade: g, total: rows.length, compliant, rate };
  });

  // Track B 7대 영역별 평균 충족률
  const safetyAreaBars = SAFETY_7_ORDER.map((code) => {
    const st = trackBSummary.areaDeficitSummary[code];
    const avgPct =
      !st || st.requiredHours <= 0
        ? 100
        : Math.min(100, Math.round((st.averageCompletedHours / st.requiredHours) * 100));
    return {
      code,
      label: st.shortName,
      avgHours: st.averageCompletedHours,
      reqHours: st.requiredHours,
      deficitCount: st.deficitClassCount,
      pct: avgPct,
    };
  });

  return (
    <div className="space-y-5">
      {/* 상단 요약 배너 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-indigo-600" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900">
                {config.schoolName} {config.year}학년도 법정교육·안전교육 종합 현황
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              교장·교감 결재 보고 및 교육청 점검 대비 원페이지 요약 대시보드입니다. (A4 인쇄 최적화)
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
                dday.urgent
                  ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-200'
                  : 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>마감 {config.deadlineDate} ({dday.label})</span>
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>요약 보고서 인쇄</span>
            </button>
          </div>
        </div>

        {/* 4대 핵심 KPI */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
              <Users className="h-3.5 w-3.5" />
              <span>교직원 법정연수 항목 달성률</span>
            </div>
            <div className="mt-1.5 text-3xl font-extrabold tabular-nums text-indigo-950">
              {trackASummary.overallCompletionRate}%
            </div>
            <div className="mt-1 text-[11px] text-indigo-800/80">
              완료 {trackASummary.fullyCompliantStaffCount}/{trackASummary.totalStaffCount}명
              {(trackASummary.exemptAllStaffCount ?? 0) > 0
                ? ` · 면제 ${trackASummary.exemptAllStaffCount}명 제외`
                : ''}
            </div>
          </div>

          <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>학생 안전 51차시 충족률</span>
            </div>
            <div className="mt-1.5 text-3xl font-extrabold tabular-nums text-emerald-950">
              {trackBSummary.overallComplianceRate}%
            </div>
            <div className="mt-1 text-[11px] text-emerald-800/80">
              충족 {trackBSummary.compliantClassCount}/{trackBSummary.totalClassCount}학급 · 공동훈련{' '}
              {events.length}건
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div className="text-xs font-semibold text-amber-800">미이수 교직원 / 검수 대기</div>
            <div className="mt-1.5 text-3xl font-extrabold tabular-nums text-amber-950">
              {Math.max(0, trackASummary.totalStaffCount - trackASummary.fullyCompliantStaffCount)}명
            </div>
            <div className="mt-1 text-[11px] text-amber-800/80">
              저신뢰 OCR 검수 필요 {trackASummary.lowConfidenceCount}건
            </div>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
            <div className="text-xs font-semibold text-rose-700">시수 미달 학급</div>
            <div className="mt-1.5 text-3xl font-extrabold tabular-nums text-rose-950">
              {trackBSummary.deficitClassCount}학급
            </div>
            <div className="mt-1 text-[11px] text-rose-800/80">
              7대 영역 중 1개라도 부족 시 미달 판정
            </div>
          </div>
        </div>
      </section>

      {/* 병목 영역 TOP 3 */}
      {top3Bottlenecks.length > 0 && (
        <section className="rounded-2xl border border-rose-200 bg-rose-50/40 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4.5 w-4.5 text-rose-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-rose-950">
                집중 독려 필요 병목 영역 TOP 3 (교직원 법정연수)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onJumpToTrack('trackA')}
              className="text-xs font-semibold text-rose-700 hover:underline no-print cursor-pointer"
            >
              매트릭스로 이동 →
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {top3Bottlenecks.map((item, idx) => (
              <div
                key={item.code}
                className="rounded-xl border border-rose-200 bg-white p-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                    #{idx + 1} 시급
                  </span>
                  <span className="text-lg font-extrabold tabular-nums text-rose-700">
                    {item.rate}%
                  </span>
                </div>
                <div className="mt-1.5 text-sm font-bold text-slate-900">{item.label}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  미완료 {item.incomplete}명 / 대상 {item.target}명
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2컬럼 차트 섹션 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Track A 영역별 달성률 막대 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-bold text-slate-900">Track A · 법정영역별 이수 달성률</h3>
          {bottleneckA.length === 0 ? (
            <p className="mt-6 text-center text-xs text-slate-400">
              집계된 교직원 법정연수 데이터가 없습니다.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {bottleneckA.map((item) => {
                const color =
                  item.rate >= 90
                    ? 'bg-emerald-500'
                    : item.rate >= 60
                    ? 'bg-amber-500'
                    : 'bg-rose-500';
                return (
                  <div key={item.code} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{item.label}</span>
                      <span className="font-bold tabular-nums text-slate-700">
                        {item.rate}% ({item.target - item.incomplete}/{item.target}명)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${color}`}
                        style={{ width: `${item.rate}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {roleStats.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h4 className="text-xs font-bold text-slate-700">직종별 전 영역 완료율</h4>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {roleStats.map((rs) => (
                  <div key={rs.role} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] font-medium text-slate-600">{rs.label}</div>
                    <div className="mt-0.5 text-base font-extrabold tabular-nums text-slate-900">
                      {rs.rate}%
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {rs.completed}/{rs.total}명 완료
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Track B 7대 영역별 평균 충족률 막대 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Track B · 학생 안전 7대 영역 평균 충족률
            </h3>
            <button
              type="button"
              onClick={() => onJumpToTrack('trackB')}
              className="text-xs font-semibold text-indigo-600 hover:underline no-print cursor-pointer"
            >
              히트맵으로 이동 →
            </button>
          </div>
          {trackBSummary.totalClassCount === 0 ? (
            <p className="mt-6 text-center text-xs text-slate-400">
              집계된 학급 안전교육(51차시) 데이터가 없습니다.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {safetyAreaBars.map((bar) => {
                const color =
                  bar.deficitCount === 0
                    ? 'bg-emerald-500'
                    : bar.pct >= 75
                    ? 'bg-amber-500'
                    : 'bg-rose-500';
                return (
                  <div key={bar.code} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{bar.label}</span>
                      <span className="font-bold tabular-nums text-slate-700">
                        평균 {bar.avgHours}/{bar.reqHours}차시
                        {bar.deficitCount > 0 ? ` (미달 ${bar.deficitCount}학급)` : ' (전 학급 충족)'}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${color}`}
                        style={{ width: `${bar.pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {gradeStats.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h4 className="text-xs font-bold text-slate-700">학년별 51차시 기준 충족률</h4>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {gradeStats.map((gs) => (
                  <div key={gs.grade} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] font-medium text-slate-600">
                      {gs.grade > 6 ? '특수학급' : `${gs.grade}학년`}
                    </div>
                    <div className="mt-0.5 text-base font-extrabold tabular-nums text-slate-900">
                      {gs.rate}%
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {gs.compliant}/{gs.total}학급 충족
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
