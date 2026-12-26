import { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileUp,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { STAFF_ROLE_LABELS, STAFF_ROLE_ORDER } from '../../constants/legalTrainingPresets';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  StaffEmploymentStatus,
  StaffMappingEntry,
  StaffRole,
} from '../../types/dutyClock';
import {
  buildStaffRosterCsvTemplate,
  downloadCsvText,
} from '../../services/export/csvExporter';
import {
  buildStaffRosterExcelTemplate,
  parseStaffRosterExcel,
} from '../../services/excel/excelService';
import { triggerBinaryDownload } from '../../services/hwpx/dutyReportHwpxBuilder';

interface StaffRosterAndGroupModalProps {
  open: boolean;
  initialTab?: 'roster' | 'group';
  onClose: () => void;
  staffEntries: StaffMappingEntry[];
  presets: LegalTrainingPreset[];
  config: AcademicPeriodConfig;
  onImportRoster: (rawText: string) => Promise<{ addedCount: number; totalCount: number }>;
  onUpdateStaffEntry: (
    anonId: string,
    patch: {
      realName?: string;
      department?: string;
      role?: StaffRole;
      employmentStatus?: StaffEmploymentStatus;
      exemptAreaCodes?: string[];
      exemptNote?: string;
    }
  ) => Promise<void>;
  onRemoveStaffEntry: (anonId: string) => Promise<void>;
  onRegisterGroupTraining: (params: {
    courseTitle: string;
    categoryCodes: string[];
    durationMinutes: number;
    completionDate: string;
    issuer: string;
    targetStaffAnonIds: string[];
  }) => Promise<number>;
  onNotify: (msg: string) => void;
}

export function StaffRosterAndGroupModal({
  open,
  initialTab = 'roster',
  onClose,
  staffEntries,
  presets,
  config,
  onImportRoster,
  onUpdateStaffEntry,
  onRemoveStaffEntry,
  onRegisterGroupTraining,
  onNotify,
}: StaffRosterAndGroupModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const csvFileRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<'roster' | 'group'>(initialTab);
  const [rosterInput, setRosterInput] = useState('');

  // 집합연수 일괄 등록 폼 상태
  const activePresets = presets.filter((p) => p.enabled);
  const [courseTitle, setCourseTitle] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<string[]>(() =>
    activePresets[0] ? [activePresets[0].code] : []
  );
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [completionDate, setCompletionDate] = useState(
    () => `${config.year}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`
  );
  const [issuer, setIssuer] = useState(`${config.schoolName} 자체 집합연수`);
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);

  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setTab(initialTab);
      setIssuer(`${config.schoolName} 자체 집합연수`);
      setSelectedStaffIds(staffEntries.filter((s) => s.employmentStatus !== 'EXEMPT_ALL').map((s) => s.anonId));
    }
    prevOpenRef.current = open;
  }, [open, initialTab, config.schoolName, staffEntries]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleImportText = async () => {
    if (!rosterInput.trim()) return;
    const res = await onImportRoster(rosterInput);
    setRosterInput('');
    onNotify(`교직원 ${res.addedCount}명 신규 등록 완료 (전체 ${res.totalCount}명)`);
  };

  const handleRosterFileUpload = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const parsed = await parseStaffRosterExcel(file);
      const res = await onImportRoster(parsed.linesText);
      onNotify(
        `엑셀(${parsed.sheetName})에서 교직원 ${res.addedCount}명 등록 (전체 ${res.totalCount}명)`
      );
      return;
    }
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buffer);
    if ((text.match(/\uFFFD/g) ?? []).length > 3) {
      try {
        text = new TextDecoder('euc-kr').decode(buffer);
      } catch {
        // keep utf-8
      }
    }
    const res = await onImportRoster(text.replace(/^\uFEFF/, ''));
    onNotify(`명부 CSV에서 교직원 ${res.addedCount}명 등록 (전체 ${res.totalCount}명)`);
  };

  const toggleGroupCode = (code: string) => {
    setSelectedCodes((prev) => {
      const next = prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code];
      // 선택한 영역 기준 시간 합계로 기본 시간 자동 제안
      const suggested = presets
        .filter((p) => next.includes(p.code))
        .reduce((acc, p) => acc + p.requiredMinutes, 0);
      if (suggested > 0) setDurationMinutes(suggested);
      return next;
    });
  };

  const handleSubmitGroup = async () => {
    if (!courseTitle.trim()) {
      onNotify('집합연수 과정명을 입력해 주세요.');
      return;
    }
    if (selectedCodes.length === 0) {
      onNotify('최소 1개 이상의 법정연수 영역을 선택해 주세요.');
      return;
    }
    if (selectedStaffIds.length === 0) {
      onNotify('이수 처리할 교직원을 1명 이상 선택해 주세요.');
      return;
    }
    const count = await onRegisterGroupTraining({
      courseTitle,
      categoryCodes: selectedCodes,
      durationMinutes,
      completionDate,
      issuer,
      targetStaffAnonIds: selectedStaffIds,
    });
    onNotify(`교내 집합연수 '${courseTitle}' ${count}명 일괄 이수 등록을 완료했습니다.`);
    setCourseTitle('');
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="roster-group-modal-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="w-[min(95vw,860px)]"
    >
      <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h1 id="roster-group-modal-title" className="text-lg font-bold text-slate-900">
              교직원 명부 관리 &amp; 교내 집합연수 일괄 등록
            </h1>
            <p className="text-xs text-slate-500">
              전 교직원 명부를 먼저 등록하면 미제출자(0건)까지 누락 없이 집계되며, 강사 초빙 집합연수를 1클릭 일괄 반영할 수 있습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="창 닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
          <button
            type="button"
            onClick={() => setTab('roster')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              tab === 'roster'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>교직원 명부 관리 ({staffEntries.length}명)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('group')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              tab === 'group'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
            }`}
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>교내 집합연수 일괄 이수 등록</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'roster' ? (
            <div className="space-y-5">
              {/* 명부 일괄 입력 */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    명부 일괄 등록 (한 줄에 1명: <code>성명, 부서/직종, 비고</code>)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={csvFileRef}
                      type="file"
                      accept=".xlsx,.xls,.csv,text/csv,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleRosterFileUpload(f);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const bytes = buildStaffRosterExcelTemplate();
                        triggerBinaryDownload(
                          bytes,
                          '교직원명부_양식.xlsx',
                          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                        );
                        onNotify('교직원 명부 Excel(.xlsx) 양식을 다운로드했습니다.');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>양식 XLSX</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadCsvText(buildStaffRosterCsvTemplate(), '교직원명부_양식.csv')
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>양식 CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => csvFileRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>명부 Excel/CSV 업로드</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={rosterInput}
                  onChange={(e) => setRosterInput(e.target.value)}
                  placeholder={'시연가, 교원(1학년)\n시연가, 행정실, 동명이인 구분\n홍길동, 교육공무직, 육아휴직(면제)'}
                  className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs focus:border-indigo-500 focus:outline-none"
                />
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">
                    * 실명은 로컬 브라우저에만 보관되며, 동명이인은 부서/직종으로 자동 구분됩니다.
                  </span>
                  <button
                    type="button"
                    onClick={handleImportText}
                    disabled={!rosterInput.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>명부 추가</span>
                  </button>
                </div>
              </div>

              {/* 등록된 교직원 목록 편집 */}
              <div>
                <h2 className="text-xs font-bold text-slate-800">
                  등록된 교직원 로컬 매핑표 ({staffEntries.length}명)
                </h2>
                {staffEntries.length === 0 ? (
                  <p className="mt-3 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                    등록된 교직원이 없습니다. 위에서 명부를 붙여넣거나 CSV를 업로드하세요.
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {staffEntries.map((entry) => (
                      <div
                        key={entry.anonId}
                        className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs"
                      >
                        <span className="w-20 shrink-0 font-mono font-bold text-indigo-700">
                          {entry.anonId}
                        </span>
                        <input
                          type="text"
                          defaultValue={entry.realName}
                          aria-label={`${entry.anonId} 실명`}
                          onBlur={(e) => {
                            if (e.target.value.trim() && e.target.value !== entry.realName) {
                              onUpdateStaffEntry(entry.anonId, { realName: e.target.value });
                            }
                          }}
                          className="w-24 rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-400 focus:outline-none"
                        />
                        <select
                          aria-label={`${entry.anonId} 직종`}
                          value={entry.role ?? 'OTHER'}
                          onChange={(e) =>
                            onUpdateStaffEntry(entry.anonId, {
                              role: e.target.value as StaffRole,
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                        >
                          {STAFF_ROLE_ORDER.map((r) => (
                            <option key={r} value={r}>
                              {STAFF_ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          defaultValue={entry.department ?? ''}
                          placeholder="부서/학년"
                          aria-label={`${entry.anonId} 부서`}
                          onBlur={(e) => {
                            if (e.target.value !== (entry.department ?? '')) {
                              onUpdateStaffEntry(entry.anonId, { department: e.target.value });
                            }
                          }}
                          className="w-28 flex-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none"
                        />
                        <input
                          type="text"
                          defaultValue={entry.exemptNote ?? ''}
                          placeholder="비고 (휴직·복직 등)"
                          aria-label={`${entry.anonId} 비고`}
                          onBlur={(e) => {
                            if (e.target.value !== (entry.exemptNote ?? '')) {
                              onUpdateStaffEntry(entry.anonId, { exemptNote: e.target.value });
                            }
                          }}
                          className="w-28 flex-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 focus:border-indigo-400 focus:outline-none"
                        />
                        <label className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={entry.employmentStatus === 'EXEMPT_ALL'}
                            onChange={(e) =>
                              onUpdateStaffEntry(entry.anonId, {
                                employmentStatus: e.target.checked ? 'EXEMPT_ALL' : 'ACTIVE',
                              })
                            }
                            className="h-3.5 w-3.5 rounded text-amber-600"
                          />
                          <span>전체면제</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => onRemoveStaffEntry(entry.anonId)}
                          title="명부에서 제거"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700">집합연수 과정명</span>
                  <input
                    type="text"
                    value={courseTitle}
                    onChange={(e) => setCourseTitle(e.target.value)}
                    placeholder="예: 2026 교직원 응급처치 및 심폐소생술(CPR) 교내 실습연수"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">이수 시간 (분)</span>
                  <input
                    type="number"
                    min={30}
                    max={600}
                    step={30}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Math.max(10, Number(e.target.value) || 60))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">실시 일자</span>
                  <input
                    type="date"
                    value={completionDate}
                    onChange={(e) => setCompletionDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700">주관 기관 / 강사</span>
                  <input
                    type="text"
                    value={issuer}
                    onChange={(e) => setIssuer(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div>
                <span className="text-xs font-semibold text-slate-700">인정 법정의무교육 영역</span>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {activePresets.map((p) => {
                    const checked = selectedCodes.includes(p.code);
                    return (
                      <label
                        key={p.code}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                          checked
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleGroupCode(p.code)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                        />
                        <span className="truncate">{p.shortName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    참석 교직원 선택 ({selectedStaffIds.length}/{staffEntries.length}명)
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedStaffIds(
                          staffEntries.filter((s) => s.employmentStatus !== 'EXEMPT_ALL').map((s) => s.anonId)
                        )
                      }
                      className="font-semibold text-indigo-600 hover:underline cursor-pointer"
                    >
                      전체(면제제외)
                    </button>
                    {(['TEACHER', 'ADMIN', 'PUBLIC_STAFF'] as StaffRole[]).map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() =>
                          setSelectedStaffIds(
                            staffEntries
                              .filter((s) => s.employmentStatus !== 'EXEMPT_ALL' && s.role === role)
                              .map((s) => s.anonId)
                          )
                        }
                        className="font-semibold text-emerald-700 hover:underline cursor-pointer"
                      >
                        {STAFF_ROLE_LABELS[role]}만
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSelectedStaffIds([])}
                      className="font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      선택 해제
                    </button>
                  </div>
                </div>
                {staffEntries.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    먼저 [교직원 명부 관리] 탭에서 교직원 명단을 등록해 주세요.
                  </p>
                ) : (
                  <div className="mt-2 grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                    {staffEntries.map((entry) => {
                      const checked = selectedStaffIds.includes(entry.anonId);
                      return (
                        <label
                          key={entry.anonId}
                          className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer ${
                            checked
                              ? 'border-emerald-300 bg-white font-semibold text-slate-900'
                              : 'border-transparent text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedStaffIds((prev) => [...prev, entry.anonId]);
                              } else {
                                setSelectedStaffIds((prev) =>
                                  prev.filter((id) => id !== entry.anonId)
                                );
                              }
                            }}
                            className="h-3.5 w-3.5 rounded text-emerald-600"
                          />
                          <span className="truncate">
                            {entry.realName}
                            {entry.department ? ` (${entry.department})` : ''}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleSubmitGroup}
                  disabled={staffEntries.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>{selectedStaffIds.length}명 집합연수 일괄 이수 등록</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
