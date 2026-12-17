import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { AcademicPeriodConfig, ParsedCertificate, TrackType } from './types/dutyClock';
import { useCertOcrQueue } from './hooks/useCertOcrQueue';
import { useSafety51Tracker } from './hooks/useSafety51Tracker';
import { TrackSwitcherHeader } from './components/TrackSwitcherHeader';
import { SettingsModal } from './components/SettingsModal';
import { CertUploadAndMaskPanel } from './components/staff/CertUploadAndMaskPanel';
import { LowConfidenceReviewModal } from './components/staff/LowConfidenceReviewModal';
import { StaffComplianceMatrix } from './components/staff/StaffComplianceMatrix';
import { Safety51Heatmap } from './components/safety/Safety51Heatmap';
import { SupplementLessonDrawer } from './components/safety/SupplementLessonDrawer';
import {
  buildTrackAHwpxReport,
  buildTrackBHwpxReport,
  triggerBinaryDownload,
} from './services/hwpx/dutyReportHwpxBuilder';
import {
  buildTrackACsv,
  buildTrackBCsv,
  downloadCsvText,
} from './services/export/csvExporter';
import {
  loadApiKey,
  loadPeriodConfig,
  saveApiKey,
  savePeriodConfig,
} from './services/storage/dutyDb';

const DEFAULT_PERIOD_CONFIG: AcademicPeriodConfig = {
  schoolName: '한빛초등학교',
  year: 2026,
  mode: 'academic_year',
  deadlineDate: '2026-12-20',
};

export function App() {
  const [activeTrack, setActiveTrack] = useState<TrackType>('trackA');
  const [apiKey, setApiKey] = useState<string>(() => loadApiKey());
  const [periodConfig, setPeriodConfig] = useState<AcademicPeriodConfig>(DEFAULT_PERIOD_CONFIG);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [revealRealNames, setRevealRealNames] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<ParsedCertificate | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    loadPeriodConfig()
      .then((saved) => {
        if (saved) setPeriodConfig(saved);
      })
      .catch(() => {});
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const trackA = useCertOcrQueue(periodConfig);
  const trackB = useSafety51Tracker();

  const handleSaveApiKey = (nextKey: string) => {
    setApiKey(nextKey);
    saveApiKey(nextKey);
    showToast(nextKey ? 'Gemini API 키가 로컬 브라우저에 저장되었습니다.' : 'API 키가 삭제되었습니다.');
  };

  const handleSavePeriodConfig = (nextCfg: AcademicPeriodConfig) => {
    setPeriodConfig(nextCfg);
    savePeriodConfig(nextCfg).catch(() => {});
  };

  const handleExportHwpx = async () => {
    try {
      if (activeTrack === 'trackA') {
        const bytes = await buildTrackAHwpxReport({
          summary: trackA.summary,
          presets: trackA.presets,
          config: periodConfig,
          staffMap: trackA.staffMap,
          includeRealNames: revealRealNames,
        });
        const suffix = revealRealNames ? '실명' : '익명';
        triggerBinaryDownload(
          bytes,
          `${periodConfig.schoolName}_${periodConfig.year}_법정의무교육_집계표_${suffix}.hwpx`,
          'application/hwp+zip'
        );
        showToast('교육청 보고용 교직원 법정의무교육 집계표(.hwpx)를 생성했습니다.');
      } else {
        const bytes = await buildTrackBHwpxReport({
          summary: trackB.summary,
          presets: trackB.presets,
          schoolLevel: trackB.schoolLevel,
          config: periodConfig,
          verification: trackB.verification,
        });
        triggerBinaryDownload(
          bytes,
          `${periodConfig.schoolName}_${periodConfig.year}_학생안전교육_51차시_집계표.hwpx`,
          'application/hwp+zip'
        );
        showToast('교육청 보고용 학생 안전교육 51차시 집계표(.hwpx)를 생성했습니다.');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? `HWPX 생성 오류: ${err.message}` : 'HWPX 보고서 생성에 실패했습니다.'
      );
    }
  };

  const handleExportCsv = () => {
    if (activeTrack === 'trackA') {
      const csv = buildTrackACsv({
        summary: trackA.summary,
        presets: trackA.presets,
        staffMap: trackA.staffMap,
        includeRealNames: revealRealNames,
      });
      const suffix = revealRealNames ? '실명재결합' : '익명';
      downloadCsvText(
        csv,
        `${periodConfig.schoolName}_${periodConfig.year}_법정의무교육_${suffix}.csv`
      );
      showToast('교직원 법정의무교육 CSV를 다운로드했습니다.');
    } else {
      const csv = buildTrackBCsv({
        summary: trackB.summary,
        presets: trackB.presets,
      });
      downloadCsvText(
        csv,
        `${periodConfig.schoolName}_${periodConfig.year}_학생안전교육_51차시.csv`
      );
      showToast('학생 안전교육 51차시 CSV를 다운로드했습니다.');
    }
  };

  const kpiRate =
    activeTrack === 'trackA'
      ? trackA.summary.overallCompletionRate
      : trackB.summary.overallComplianceRate;

  const kpiLabel =
    activeTrack === 'trackA' ? '교직원 전체 항목 달성률' : '학급별 51차시 기준 충족률';

  const kpiSubtext =
    activeTrack === 'trackA'
      ? `전 영역 완료 ${trackA.summary.fullyCompliantStaffCount}/${trackA.summary.totalStaffCount}명 · 검수 필요 ${trackA.summary.lowConfidenceCount}건`
      : `기준 충족 ${trackB.summary.compliantClassCount}/${trackB.summary.totalClassCount}학급 · 미달 ${trackB.summary.deficitClassCount}학급`;

  const canExport =
    activeTrack === 'trackA'
      ? trackA.summary.totalStaffCount > 0
      : trackB.summary.totalClassCount > 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <TrackSwitcherHeader
        activeTrack={activeTrack}
        onSelectTrack={setActiveTrack}
        config={periodConfig}
        hasApiKey={Boolean(apiKey.trim())}
        kpiRate={kpiRate}
        kpiLabel={kpiLabel}
        kpiSubtext={kpiSubtext}
        canExport={canExport}
        onExportHwpx={handleExportHwpx}
        onExportCsv={handleExportCsv}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {/* Track A Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-track-a"
          hidden={activeTrack !== 'trackA'}
        >
          {activeTrack === 'trackA' && (
            <div className="space-y-5">
              <CertUploadAndMaskPanel
                uploadedCerts={trackA.uploadedCerts}
                pendingOcrCount={trackA.pendingOcrCount}
                mappedStaffCount={trackA.staffMap.getAllEntries().length}
                applyMask={trackA.applyMask}
                onToggleMask={trackA.setApplyMask}
                maskRegions={trackA.maskRegions}
                onChangeMaskTopHeight={(ratio) => {
                  trackA.setMaskRegions((prev) =>
                    prev.map((r, i) => (i === 0 ? { ...r, height: ratio } : r))
                  );
                }}
                isMasking={trackA.isMasking}
                maskingStatus={trackA.maskingStatus}
                isRunningOcr={trackA.isRunningOcr}
                queueProgress={trackA.queueProgress}
                hasApiKey={Boolean(apiKey.trim())}
                lastError={trackA.lastError}
                onFilesSelected={trackA.ingestFiles}
                onStartOcr={() => trackA.startBatchOcr(apiKey)}
                onStopOcr={trackA.stopBatchOcr}
                onLoadDemo={trackA.loadDemoData}
                onClearAll={trackA.clearAll}
              />

              <StaffComplianceMatrix
                summary={trackA.summary}
                presets={trackA.presets}
                config={periodConfig}
                staffMap={trackA.staffMap}
                revealRealNames={revealRealNames}
                onToggleRevealRealNames={setRevealRealNames}
                lowConfidenceItems={trackA.lowConfidenceItems}
                onOpenReview={(parsed) => setReviewTarget(parsed)}
                onNotify={showToast}
              />
            </div>
          )}
        </div>

        {/* Track B Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-track-b"
          hidden={activeTrack !== 'trackB'}
        >
          {activeTrack === 'trackB' && (
            <Safety51Heatmap
              schoolLevel={trackB.schoolLevel}
              onChangeSchoolLevel={trackB.changeSchoolLevel}
              presets={trackB.presets}
              onUpdatePresetHours={trackB.updatePresetHours}
              summary={trackB.summary}
              config={periodConfig}
              warnings={trackB.warnings}
              lastError={trackB.lastError}
              hasApiKey={Boolean(apiKey.trim())}
              isVerifying={trackB.isVerifying}
              verification={trackB.verification}
              onFileSelected={trackB.ingestSafetyFile}
              onUpdateClassHours={trackB.updateClassAreaHours}
              onLoadSample={trackB.loadSampleClasses}
              onClear={trackB.clearClasses}
              onRunSupplementPlan={async () => {
                await trackB.runVerificationAndRecommend(apiKey);
                setDrawerOpen(true);
              }}
              onOpenSupplementDrawer={() => setDrawerOpen(true)}
              onNotify={showToast}
            />
          )}
        </div>
      </main>

      {/* Modals & Drawers */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        apiKey={apiKey}
        onSaveApiKey={handleSaveApiKey}
        periodConfig={periodConfig}
        onSavePeriodConfig={handleSavePeriodConfig}
        legalPresets={trackA.presets}
        onSaveLegalPresets={trackA.updatePresets}
      />

      <LowConfidenceReviewModal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        parsed={reviewTarget}
        uploaded={
          reviewTarget
            ? trackA.uploadedCerts.find((u) => u.certId === reviewTarget.certId)
            : undefined
        }
        presets={trackA.presets}
        hasApiKey={Boolean(apiKey.trim())}
        onZoomReverify={(certId) => trackA.runZoomReverify(apiKey, certId)}
        onSaveVerified={(updated) => {
          trackA.updateParsedCertificate(updated);
          showToast(`${updated.certId} 이수증 검수가 완료되어 집계에 반영되었습니다.`);
        }}
      />

      <SupplementLessonDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        verification={trackB.verification}
        onNotify={showToast}
      />

      {/* Live Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl no-print"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
