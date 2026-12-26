import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type {
  AcademicPeriodConfig,
  ApiKeyStorageMode,
  ParsedCertificate,
  ReminderTemplateConfig,
} from './types/dutyClock';
import { useCertOcrQueue } from './hooks/useCertOcrQueue';
import { useSafety51Tracker } from './hooks/useSafety51Tracker';
import { TrackSwitcherHeader, type ActiveTab } from './components/TrackSwitcherHeader';
import { SettingsModal } from './components/SettingsModal';
import { CertUploadAndMaskPanel } from './components/staff/CertUploadAndMaskPanel';
import { UnassignedCertQuickBar } from './components/staff/UnassignedCertQuickBar';
import { LowConfidenceReviewModal } from './components/staff/LowConfidenceReviewModal';
import { StaffComplianceMatrix } from './components/staff/StaffComplianceMatrix';
import { StaffRosterAndGroupModal } from './components/staff/StaffRosterAndGroupModal';
import { InteractiveMaskEditorModal } from './components/staff/InteractiveMaskEditorModal';
import { Safety51Heatmap } from './components/safety/Safety51Heatmap';
import { SupplementLessonDrawer } from './components/safety/SupplementLessonDrawer';
import { ExecutiveSummaryDashboard } from './components/dashboard/ExecutiveSummaryDashboard';
import { DEFAULT_REMINDER_TEMPLATES } from './services/aggregator/reminderBuilder';
import {
  buildCombinedHwpxReport,
  buildTrackAHwpxReport,
  buildTrackBHwpxReport,
  triggerBinaryDownload,
} from './services/hwpx/dutyReportHwpxBuilder';
import {
  buildTrackAExcelWorkbook,
  buildTrackBExcelWorkbook,
} from './services/excel/excelService';
import {
  buildTrackACsv,
  buildTrackBCsv,
  downloadCsvText,
} from './services/export/csvExporter';
import {
  deleteWorkspaceArchive,
  listWorkspaceArchives,
  loadApiKey,
  loadApiKeyStorageMode,
  loadPeriodConfig,
  loadReminderLog,
  loadReminderTemplates,
  loadWorkspaceArchive,
  saveApiKey,
  saveApiKeyStorageMode,
  savePeriodConfig,
  saveReminderLog,
  saveReminderTemplates,
  saveWorkspaceArchive,
  type WorkspaceArchiveRecord,
} from './services/storage/dutyDb';
import {
  buildWorkspaceArchiveRecord,
  selectCarryOverCertificates,
} from './services/storage/workspaceManager';
import {
  buildSnapshotJson,
  downloadSnapshotFile,
  parseSnapshotJson,
} from './services/storage/snapshotBackup';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DEFAULT_PERIOD_CONFIG: AcademicPeriodConfig = {
  schoolName: '한빛초등학교',
  year: 2026,
  mode: 'academic_year',
  deadlineDate: '2026-12-20',
  includeApprovalBox: true,
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('trackA');
  const [apiKeyStorageMode, setApiKeyStorageMode] = useState<ApiKeyStorageMode>(() =>
    loadApiKeyStorageMode()
  );
  const [apiKey, setApiKey] = useState<string>(() => loadApiKey());
  const [periodConfig, setPeriodConfig] = useState<AcademicPeriodConfig>(DEFAULT_PERIOD_CONFIG);
  const [reminderTemplates, setReminderTemplates] = useState<ReminderTemplateConfig>(
    DEFAULT_REMINDER_TEMPLATES
  );
  const [archives, setArchives] = useState<WorkspaceArchiveRecord[]>([]);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rosterModalState, setRosterModalState] = useState<{
    open: boolean;
    tab: 'roster' | 'group';
  }>({ open: false, tab: 'roster' });
  const [maskEditorOpen, setMaskEditorOpen] = useState(false);
  const [revealRealNames, setRevealRealNames] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<ParsedCertificate | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [reminderSentLog, setReminderSentLog] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    loadPeriodConfig()
      .then((saved) => {
        if (saved) setPeriodConfig(saved);
      })
      .catch(() => {});
    loadReminderLog()
      .then((log) => setReminderSentLog(log))
      .catch(() => {});
    loadReminderTemplates()
      .then((tpl) => {
        if (tpl) setReminderTemplates({ ...DEFAULT_REMINDER_TEMPLATES, ...tpl });
      })
      .catch(() => {});
    listWorkspaceArchives()
      .then((list) => setArchives(list))
      .catch(() => {});

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleMarkReminderSent = (key: string) => {
    const now = new Date();
    const stamp = `${now.getMonth() + 1}/${now.getDate()}`;
    setReminderSentLog((prev) => {
      const next = { ...prev, [key]: stamp };
      saveReminderLog(next).catch(() => {});
      return next;
    });
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const trackA = useCertOcrQueue(periodConfig);
  const trackB = useSafety51Tracker();

  const handleSaveApiKey = (nextKey: string, mode: ApiKeyStorageMode) => {
    saveApiKeyStorageMode(mode);
    setApiKeyStorageMode(mode);
    setApiKey(nextKey);
    saveApiKey(nextKey, mode);
    const modeLabel = mode === 'session' ? '공용 PC 세션 전용(브라우저 종료 시 삭제)' : '로컬 브라우저 영구 저장';
    showToast(
      nextKey
        ? `Gemini API 키가 [${modeLabel}] 모드로 저장되었습니다.`
        : `API 키가 삭제되었습니다. (${modeLabel})`
    );
  };

  const handleSaveReminderTemplates = (nextTemplates: ReminderTemplateConfig) => {
    setReminderTemplates(nextTemplates);
    saveReminderTemplates(nextTemplates).catch(() => {});
  };

  const handleSaveCurrentArchive = async () => {
    const rec = buildWorkspaceArchiveRecord({
      periodConfig,
      legalPresets: trackA.presets,
      staffMapping: trackA.staffMap.toSerializable(),
      parsedCerts: trackA.parsedCerts,
      safetyState: {
        schoolLevel: trackB.schoolLevel,
        presets: trackB.presets,
        classes: trackB.classes,
        paceMode: trackB.paceMode,
        events: trackB.events,
        gradeOverrides: trackB.gradeOverrides,
        verification: trackB.verification,
      },
    });
    await saveWorkspaceArchive(rec);
    setArchives(await listWorkspaceArchives());
    showToast(`${rec.label} 작업 상태를 로컬 아카이브에 보관했습니다.`);
  };

  const handleLoadArchive = async (year: number) => {
    const rec = await loadWorkspaceArchive(year);
    if (!rec) return;
    handleSavePeriodConfig(rec.periodConfig);
    await trackA.restoreTrackAFromSnapshot({
      legalPresets: rec.legalPresets,
      staffMapping: rec.staffMapping,
      parsedCerts: rec.parsedCerts,
    });
    trackB.restoreTrackBFromSnapshot(rec.safetyState);
    showToast(`${rec.label} 아카이브를 불러왔습니다.`);
    setSettingsOpen(false);
  };

  const handleStartNextYearWithCarryOver = async () => {
    await handleSaveCurrentArchive();
    const nextYear = periodConfig.year + 1;
    const nextConfig: AcademicPeriodConfig = {
      ...periodConfig,
      year: nextYear,
      deadlineDate: `${nextYear}-12-20`,
    };
    const carryOverCerts = selectCarryOverCertificates({
      sourceCerts: trackA.parsedCerts,
      presets: trackA.presets,
      sourceYear: periodConfig.year,
      targetYear: nextYear,
      mode: periodConfig.mode,
    });
    handleSavePeriodConfig(nextConfig);
    await trackA.restoreTrackAFromSnapshot({
      legalPresets: trackA.presets,
      staffMapping: trackA.staffMap.toSerializable(),
      parsedCerts: carryOverCerts,
    });
    trackB.clearClasses();
    showToast(
      `${nextYear}학년도 시작 완료! 기존 ${periodConfig.year}학년도 자동 보관 및 다년 주기 이수증 ${carryOverCerts.length}건 이월됨.`
    );
    setSettingsOpen(false);
  };

  const handleDeleteArchive = async (year: number) => {
    await deleteWorkspaceArchive(year);
    setArchives(await listWorkspaceArchives());
    showToast(`${year}학년도 보관 아카이브를 삭제했습니다.`);
  };

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
  };

  const handleSavePeriodConfig = (nextCfg: AcademicPeriodConfig) => {
    setPeriodConfig(nextCfg);
    savePeriodConfig(nextCfg).catch(() => {});
  };

  const handleExportSnapshot = (includeRealNames: boolean) => {
    const json = buildSnapshotJson({
      includeRealNames,
      periodConfig,
      legalPresets: trackA.presets,
      staffMapping: trackA.staffMap.toSerializable(),
      parsedCerts: trackA.parsedCerts,
      safetyState: {
        schoolLevel: trackB.schoolLevel,
        presets: trackB.presets,
        classes: trackB.classes,
        paceMode: trackB.paceMode,
        events: trackB.events,
        gradeOverrides: trackB.gradeOverrides,
        verification: trackB.verification,
      },
    });
    const suffix = includeRealNames ? '실명인수인계' : '익명ZeroPII';
    downloadSnapshotFile(
      json,
      `${periodConfig.schoolName}_${periodConfig.year}_백업_${suffix}.dutyclock.json`
    );
    showToast(`로컬 백업 스냅샷(${suffix})을 다운로드했습니다.`);
  };

  const handleImportSnapshot = async (file: File) => {
    try {
      const text = await file.text();
      const snapshot = parseSnapshotJson(text);
      handleSavePeriodConfig(snapshot.periodConfig);
      await trackA.restoreTrackAFromSnapshot({
        legalPresets: snapshot.legalPresets,
        staffMapping: snapshot.staffMapping,
        parsedCerts: snapshot.parsedCerts,
      });
      if (snapshot.safetyState) {
        trackB.restoreTrackBFromSnapshot(snapshot.safetyState);
      }
      showToast(
        `백업 스냅샷 복원 완료 (교직원 ${snapshot.staffMapping.length}명 · 학급 ${snapshot.safetyState?.classes.length ?? 0}곳)`
      );
      setSettingsOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? `복원 실패: ${err.message}` : '백업 파일 복원에 실패했습니다.');
    }
  };

  const handleExportHwpx = async () => {
    try {
      if (activeTab === 'trackA') {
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
      } else if (activeTab === 'trackB') {
        const bytes = await buildTrackBHwpxReport({
          summary: trackB.summary,
          presets: trackB.presets,
          schoolLevel: trackB.schoolLevel,
          config: periodConfig,
          verification: trackB.verification,
          events: trackB.events,
        });
        triggerBinaryDownload(
          bytes,
          `${periodConfig.schoolName}_${periodConfig.year}_학생안전교육_51차시_집계표.hwpx`,
          'application/hwp+zip'
        );
        showToast('교육청 보고용 학생 안전교육 51차시 집계표(.hwpx)를 생성했습니다.');
      } else {
        await handleExportCombinedHwpx();
      }
    } catch (err) {
      showToast(
        err instanceof Error ? `HWPX 생성 오류: ${err.message}` : 'HWPX 보고서 생성에 실패했습니다.'
      );
    }
  };

  const handleExportCombinedHwpx = async () => {
    try {
      const bytes = await buildCombinedHwpxReport({
        trackASummary: trackA.summary,
        legalPresets: trackA.presets,
        staffMap: trackA.staffMap,
        includeRealNames: revealRealNames,
        trackBSummary: trackB.summary,
        safetyPresets: trackB.presets,
        schoolLevel: trackB.schoolLevel,
        verification: trackB.verification,
        events: trackB.events,
        config: periodConfig,
      });
      const suffix = revealRealNames ? '실명' : '익명';
      triggerBinaryDownload(
        bytes,
        `${periodConfig.schoolName}_${periodConfig.year}_법정연수_안전51차시_종합보고서_${suffix}.hwpx`,
        'application/hwp+zip'
      );
      showToast('교직원 법정연수 + 학생 51차시 통합 종합 보고서(.hwpx)를 생성했습니다.');
    } catch (err) {
      showToast(
        err instanceof Error
          ? `통합 HWPX 오류: ${err.message}`
          : '통합 HWPX 보고서 생성에 실패했습니다.'
      );
    }
  };

  const handleExportExcel = () => {
    try {
      const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (activeTab === 'trackA' || activeTab === 'dashboard') {
        const bytes = buildTrackAExcelWorkbook({
          summary: trackA.summary,
          presets: trackA.presets,
          config: periodConfig,
          staffMap: trackA.staffMap,
          includeRealNames: revealRealNames,
        });
        const suffix = revealRealNames ? '실명' : '익명';
        triggerBinaryDownload(
          bytes,
          `${periodConfig.schoolName}_${periodConfig.year}_법정의무교육_집계표_${suffix}.xlsx`,
          xlsxMime
        );
        showToast('수식이 포함된 교직원 법정의무교육 Excel(.xlsx) 집계표를 생성했습니다.');
      } else {
        const bytes = buildTrackBExcelWorkbook({
          summary: trackB.summary,
          presets: trackB.presets,
          config: periodConfig,
          verification: trackB.verification,
          events: trackB.events,
        });
        triggerBinaryDownload(
          bytes,
          `${periodConfig.schoolName}_${periodConfig.year}_학생안전교육_51차시_집계표.xlsx`,
          xlsxMime
        );
        showToast('수식이 포함된 학생 안전교육 51차시 Excel(.xlsx) 집계표를 생성했습니다.');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? `Excel 생성 오류: ${err.message}` : 'Excel 내보내기에 실패했습니다.'
      );
    }
  };

  const handleExportCsv = () => {
    if (activeTab === 'trackA' || activeTab === 'dashboard') {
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
    activeTab === 'trackB'
      ? trackB.summary.overallComplianceRate
      : trackA.summary.overallCompletionRate;

  const kpiLabel =
    activeTab === 'trackB' ? '학급별 51차시 기준 충족률' : '교직원 전체 항목 달성률';

  const kpiSubtext =
    activeTab === 'trackB'
      ? `기준 충족 ${trackB.summary.compliantClassCount}/${trackB.summary.totalClassCount}학급 · 미달 ${trackB.summary.deficitClassCount}학급`
      : `전 영역 완료 ${trackA.summary.fullyCompliantStaffCount}/${trackA.summary.totalStaffCount}명 · 검수 필요 ${trackA.summary.lowConfidenceCount}건`;

  const canExport =
    activeTab === 'trackB'
      ? trackB.summary.totalClassCount > 0
      : activeTab === 'dashboard'
      ? trackA.summary.totalStaffCount > 0 || trackB.summary.totalClassCount > 0
      : trackA.summary.totalStaffCount > 0;

  const canExportCombined =
    trackA.summary.totalStaffCount > 0 || trackB.summary.totalClassCount > 0;

  const staffEntries = trackA.staffMap.getAllEntries();

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <TrackSwitcherHeader
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        config={periodConfig}
        hasApiKey={Boolean(apiKey.trim())}
        apiKeyStorageMode={apiKeyStorageMode}
        canInstallPwa={Boolean(deferredInstallPrompt)}
        onInstallPwa={handleInstallPwa}
        kpiRate={kpiRate}
        kpiLabel={kpiLabel}
        kpiSubtext={kpiSubtext}
        canExport={canExport}
        canExportCombined={canExportCombined}
        onExportHwpx={handleExportHwpx}
        onExportCombinedHwpx={handleExportCombinedHwpx}
        onExportExcel={handleExportExcel}
        onExportCsv={handleExportCsv}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {/* Track A Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-track-a"
          hidden={activeTab !== 'trackA'}
        >
          {activeTab === 'trackA' && (
            <div className="space-y-5">
              <CertUploadAndMaskPanel
                uploadedCerts={trackA.uploadedCerts}
                pendingOcrCount={trackA.pendingOcrCount}
                failedOcrCount={trackA.failedOcrCount}
                mappedStaffCount={staffEntries.length}
                year={periodConfig.year}
                applyMask={trackA.applyMask}
                onToggleMask={trackA.setApplyMask}
                maskPresetId={trackA.maskPresetId}
                onSelectMaskPreset={trackA.selectMaskPreset}
                maskRegions={trackA.maskRegions}
                onChangeMaskTopHeight={(ratio) => {
                  trackA.setMaskRegions((prev) =>
                    prev.map((r, i) => (i === 0 ? { ...r, height: ratio } : r))
                  );
                }}
                onOpenMaskEditor={() => setMaskEditorOpen(true)}
                onOpenRosterModal={(tab) => setRosterModalState({ open: true, tab })}
                isMasking={trackA.isMasking}
                maskingStatus={trackA.maskingStatus}
                isRunningOcr={trackA.isRunningOcr}
                queueProgress={trackA.queueProgress}
                hasApiKey={Boolean(apiKey.trim())}
                lastError={trackA.lastError}
                lastInfoMessage={trackA.lastInfoMessage}
                onFilesSelected={trackA.ingestFiles}
                onNeisExcelSelected={trackA.importNeisExcel}
                onStartOcr={() => trackA.startBatchOcr(apiKey)}
                onRetryFailedOcr={() => trackA.retryFailedOcr(apiKey)}
                onStopOcr={trackA.stopBatchOcr}
                onLoadDemo={trackA.loadDemoData}
                onClearAll={trackA.clearAll}
                onNotify={showToast}
              />

              <UnassignedCertQuickBar
                items={trackA.unassignedItems}
                staffEntries={staffEntries}
                revealRealNames={revealRealNames}
                onAssignOwner={async (certId, staffAnonId) => {
                  await trackA.reassignCertOwner(certId, staffAnonId);
                  showToast(`${certId} 이수증의 소유자를 재배정했습니다.`);
                }}
              />

              <StaffComplianceMatrix
                summary={trackA.summary}
                presets={trackA.presets}
                config={periodConfig}
                staffMap={trackA.staffMap}
                revealRealNames={revealRealNames}
                onToggleRevealRealNames={setRevealRealNames}
                lowConfidenceItems={trackA.lowConfidenceItems}
                reminderSentLog={reminderSentLog}
                customReminderTemplates={reminderTemplates}
                onMarkReminderSent={handleMarkReminderSent}
                onOpenReview={(parsed) => setReviewTarget(parsed)}
                onForceIncludeCert={(cert) => {
                  trackA.updateParsedCertificate(cert);
                  showToast(`${cert.certId} 이수증을 관리자 예외 인정으로 집계에 반영했습니다.`);
                }}
                onDeleteCert={(certId) => {
                  trackA.deleteCertificate(certId);
                  showToast(`${certId} 이수증을 삭제했습니다.`);
                }}
                onRegisterManualCert={trackA.registerManualCertificate}
                onToggleAreaExempt={trackA.toggleStaffAreaExempt}
                onNotify={showToast}
              />
            </div>
          )}
        </div>

        {/* Track B Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-track-b"
          hidden={activeTab !== 'trackB'}
        >
          {activeTab === 'trackB' && (
            <Safety51Heatmap
              schoolLevel={trackB.schoolLevel}
              onChangeSchoolLevel={trackB.changeSchoolLevel}
              presets={trackB.presets}
              onUpdatePresetHours={trackB.updatePresetHours}
              paceMode={trackB.paceMode}
              onChangePaceMode={trackB.setPaceMode}
              events={trackB.events}
              gradeOverrides={trackB.gradeOverrides}
              summary={trackB.summary}
              config={periodConfig}
              customReminderTemplates={reminderTemplates}
              reminderSentLog={reminderSentLog}
              onMarkReminderSent={handleMarkReminderSent}
              warnings={trackB.warnings}
              lastError={trackB.lastError}
              hasApiKey={Boolean(apiKey.trim())}
              isVerifying={trackB.isVerifying}
              verification={trackB.verification}
              onFileSelected={trackB.ingestSafetyFile}
              onUpdateClassHours={trackB.updateClassAreaHours}
              onBulkAddHours={trackB.bulkAddAreaHours}
              onUndoEvent={trackB.undoSafetyEvent}
              onUpdateGradeOverride={trackB.updateGradeOverride}
              onGenerateClasses={trackB.generateClassGrid}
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

        {/* Dashboard Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-dashboard"
          hidden={activeTab !== 'dashboard'}
        >
          {activeTab === 'dashboard' && (
            <ExecutiveSummaryDashboard
              config={periodConfig}
              trackASummary={trackA.summary}
              legalPresets={trackA.presets}
              staffMap={trackA.staffMap}
              trackBSummary={trackB.summary}
              events={trackB.events}
              onJumpToTrack={(t) => setActiveTab(t)}
            />
          )}
        </div>
      </main>

      {/* Modals & Drawers */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        apiKey={apiKey}
        apiKeyStorageMode={apiKeyStorageMode}
        onSaveApiKey={handleSaveApiKey}
        periodConfig={periodConfig}
        onSavePeriodConfig={handleSavePeriodConfig}
        legalPresets={trackA.presets}
        onSaveLegalPresets={trackA.updatePresets}
        reminderTemplates={reminderTemplates}
        onSaveReminderTemplates={handleSaveReminderTemplates}
        archives={archives}
        onSaveCurrentArchive={handleSaveCurrentArchive}
        onLoadArchive={handleLoadArchive}
        onStartNextYearWithCarryOver={handleStartNextYearWithCarryOver}
        onDeleteArchive={handleDeleteArchive}
        onClearCompletedOriginals={trackA.clearCompletedOriginals}
        onExportSnapshot={handleExportSnapshot}
        onImportSnapshot={handleImportSnapshot}
        onNotify={showToast}
      />

      <StaffRosterAndGroupModal
        open={rosterModalState.open}
        initialTab={rosterModalState.tab}
        onClose={() => setRosterModalState((prev) => ({ ...prev, open: false }))}
        staffEntries={staffEntries}
        presets={trackA.presets}
        config={periodConfig}
        onImportRoster={trackA.importStaffRoster}
        onUpdateStaffEntry={trackA.updateStaffEntry}
        onRemoveStaffEntry={trackA.removeStaffEntry}
        onRegisterGroupTraining={trackA.registerGroupTraining}
        onNotify={showToast}
      />

      <InteractiveMaskEditorModal
        open={maskEditorOpen}
        onClose={() => setMaskEditorOpen(false)}
        uploadedCerts={trackA.uploadedCerts}
        maskPresetId={trackA.maskPresetId}
        maskRegions={trackA.maskRegions}
        applyMask={trackA.applyMask}
        onSelectPreset={trackA.selectMaskPreset}
        onApplyRemask={trackA.remaskCertificates}
        onNotify={showToast}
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
        staffEntries={staffEntries}
        revealRealNames={revealRealNames}
        hasApiKey={Boolean(apiKey.trim())}
        onZoomReverify={(certId) => trackA.runZoomReverify(apiKey, certId)}
        onSaveVerified={(updated) => {
          trackA.updateParsedCertificate(updated);
          showToast(`${updated.certId} 이수증 검수가 완료되어 집계에 반영되었습니다.`);
        }}
        onDeleteCert={(certId) => {
          trackA.deleteCertificate(certId);
          showToast(`${certId} 이수증을 삭제했습니다.`);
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
