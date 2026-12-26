import {
  BarChart3,
  Clock,
  Download,
  FileSpreadsheet,
  Files,
  KeyRound,
  Lock,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import type { AcademicPeriodConfig, ApiKeyStorageMode, TrackType } from '../types/dutyClock';

export type ActiveTab = TrackType | 'dashboard';

interface TrackSwitcherHeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  config: AcademicPeriodConfig;
  hasApiKey: boolean;
  apiKeyStorageMode: ApiKeyStorageMode;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  kpiRate: number;
  kpiLabel: string;
  kpiSubtext: string;
  canExport: boolean;
  canExportCombined: boolean;
  onExportHwpx: () => void;
  onExportCombinedHwpx: () => void;
  onExportExcel: () => void;
  onExportCsv: () => void;
  onOpenSettings: () => void;
}

export function TrackSwitcherHeader({
  activeTab,
  onSelectTab,
  config,
  hasApiKey,
  apiKeyStorageMode,
  canInstallPwa,
  onInstallPwa,
  kpiRate,
  kpiLabel,
  kpiSubtext,
  canExport,
  canExportCombined,
  onExportHwpx,
  onExportCombinedHwpx,
  onExportExcel,
  onExportCsv,
  onOpenSettings,
}: TrackSwitcherHeaderProps) {
  const gaugeColor =
    kpiRate >= 90 ? 'bg-emerald-500' : kpiRate >= 60 ? 'bg-amber-500' : 'bg-rose-500';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm no-print">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          {/* 브랜드 */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  DutyClock
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Zero-PII
                </span>
                {apiKeyStorageMode === 'session' && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
                    title="공용 PC 세션 전용 모드: 브라우저 종료 시 API 키가 자동 삭제됩니다."
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    공용PC 모드
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {config.schoolName} · {config.year}
                {config.mode === 'academic_year' ? '학년도' : '년'} 법정의무교육 &amp; 51차시 통합 집계
              </p>
            </div>
          </div>

          {/* 전체 달성률 KPI 게이지 */}
          <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
            <div className="min-w-[140px]">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-slate-600">{kpiLabel}</span>
                <span className="font-bold tabular-nums text-slate-900">{kpiRate}%</span>
              </div>
              <div
                className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-valuenow={kpiRate}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={kpiLabel}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${gaugeColor}`}
                  style={{ width: `${Math.min(100, Math.max(0, kpiRate))}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{kpiSubtext}</p>
            </div>
          </div>

          {/* 우측 액션 버튼 */}
          <div className="flex flex-wrap items-center gap-2">
            {canInstallPwa && onInstallPwa && (
              <button
                type="button"
                onClick={onInstallPwa}
                title="교무실 PC 바탕화면 오프라인 앱으로 설치"
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                <span>앱 설치</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                hasApiKey
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              {hasApiKey ? (
                <Settings2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              ) : (
                <KeyRound className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              )}
              <span>{hasApiKey ? 'API·기준 설정' : 'API 키 설정'}</span>
            </button>

            <button
              type="button"
              onClick={onExportHwpx}
              disabled={!canExport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>보고서 .hwpx</span>
            </button>

            <button
              type="button"
              onClick={onExportCombinedHwpx}
              disabled={!canExportCombined}
              title="교직원 법정의무교육(Track A)과 학생 안전교육 51차시(Track B)를 1개 공문 .hwpx로 통합 출력합니다."
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <Files className="h-3.5 w-3.5" aria-hidden="true" />
              <span>통합 .hwpx</span>
            </button>

            <button
              type="button"
              onClick={onExportExcel}
              disabled={!canExport}
              title="라이브 수식(SUM·AVERAGE·달성률)이 포함된 교육청 보고용 Excel(.xlsx) 워크북을 생성합니다."
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={onExportCsv}
              disabled={!canExport}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* 상단 Track 전환 탭 (Accessible Tablist + Shape Indicator) */}
        <div
          role="tablist"
          aria-label="집계 트랙 전환"
          className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 pt-1"
        >
          <button
            type="button"
            role="tab"
            id="tab-track-a"
            aria-selected={activeTab === 'trackA'}
            onClick={() => onSelectTab('trackA')}
            className={`duty-tab inline-flex shrink-0 items-center gap-2 px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'trackA'
                ? 'text-indigo-700'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Track A: 교직원 법정의무교육</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-track-b"
            aria-selected={activeTab === 'trackB'}
            onClick={() => onSelectTab('trackB')}
            className={`duty-tab inline-flex shrink-0 items-center gap-2 px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'trackB'
                ? 'text-indigo-700'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <span>Track B: 학생 안전교육 51차시</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-dashboard"
            aria-selected={activeTab === 'dashboard'}
            onClick={() => onSelectTab('dashboard')}
            className={`duty-tab inline-flex shrink-0 items-center gap-2 px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'dashboard'
                ? 'text-indigo-700'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            <span>종합 현황 대시보드</span>
          </button>
        </div>
      </div>
    </header>
  );
}
