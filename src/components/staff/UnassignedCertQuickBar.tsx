import { UserCheck, Users } from 'lucide-react';
import type { StaffMappingEntry, UploadedCertItem } from '../../types/dutyClock';

interface UnassignedCertQuickBarProps {
  items: UploadedCertItem[];
  staffEntries: StaffMappingEntry[];
  revealRealNames: boolean;
  onAssignOwner: (certId: string, staffAnonId: string) => void;
}

export function UnassignedCertQuickBar({
  items,
  staffEntries,
  revealRealNames,
  onAssignOwner,
}: UnassignedCertQuickBarProps) {
  if (items.length === 0) return null;

  return (
    <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-xs no-print">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4.5 w-4.5 text-indigo-600" aria-hidden="true" />
          <h2 className="text-sm font-bold text-indigo-950">
            소유자 빠른 배정 필요 ({items.length}건) — 미분류 파일 · 동명이인 확인
          </h2>
        </div>
        <span className="text-xs text-indigo-800/80">
          파일명에 성명이 없거나 동명이인이 있는 이수증입니다. 담당자를 선택해 귀속을 확정하세요.
        </span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const candidates =
            item.ownerCandidates && item.ownerCandidates.length > 0
              ? staffEntries.filter((s) => item.ownerCandidates!.includes(s.anonId))
              : staffEntries;

          return (
            <div
              key={item.certId}
              className="flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-white p-2.5"
            >
              {item.previewDataUrl ? (
                <img
                  src={item.previewDataUrl}
                  alt={`${item.certId} 썸네일`}
                  className="h-14 w-10 shrink-0 rounded border border-slate-200 object-cover"
                />
              ) : (
                <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-500">
                  PDF
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono font-bold text-indigo-800">
                    {item.certId}
                  </span>
                  <span className="truncate text-slate-500">
                    {item.ownerCandidates && item.ownerCandidates.length >= 2
                      ? '동명이인 후보'
                      : '미분류'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={`${item.certId} 소유자 선택`}
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        onAssignOwner(item.certId, e.target.value);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="" disabled>
                      담당 교직원 선택...
                    </option>
                    {candidates.map((s) => (
                      <option key={s.anonId} value={s.anonId}>
                        {revealRealNames
                          ? `${s.realName}${s.department ? ` (${s.department})` : ''} · ${s.anonId}`
                          : `${s.anonId}${s.department ? ` · ${s.department}` : ''}`}
                      </option>
                    ))}
                  </select>
                  <UserCheck className="h-4 w-4 shrink-0 text-indigo-500" aria-hidden="true" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
