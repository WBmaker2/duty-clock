import type {
  AcademicPeriodConfig,
  ClassSafetyRow,
  StaffComplianceRow,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';
import { formatMinutesToKorean } from './hoursAggregator';

export type ReminderTone = 'polite' | 'urgent';

export interface ReminderOptions {
  tone?: ReminderTone;
  includePortalLinks?: boolean;
}

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];

export const TRAINING_PORTAL_LINKS: Record<string, { label: string; url: string }> = {
  CHILD_ABUSE: { label: '중앙교육연수원', url: 'https://www.neti.go.kr' },
  WELFARE: { label: '중앙교육연수원', url: 'https://www.neti.go.kr' },
  DISABILITY: { label: '한국장애인고용공단', url: 'https://edu.kead.or.kr' },
  VIOLENCE_4: { label: '중앙교육연수원', url: 'https://www.neti.go.kr' },
  INTEGRITY: { label: '청렴연수원', url: 'https://edu.acrc.go.kr' },
  PRIVACY: { label: '개인정보보호 포털', url: 'https://www.privacy.go.kr' },
  SCHOOL_VIOLENCE: { label: '중앙교육연수원', url: 'https://www.neti.go.kr' },
  CPR: { label: '학교안전정보센터', url: 'https://www.schoolsafe.kr' },
};

function formatDeadlineKorean(deadlineDate: string): string {
  const m = deadlineDate.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return deadlineDate;
  return `${Number(m[2])}월 ${Number(m[3])}일`;
}

function buildPortalHints(codes: string[]): string {
  const seen = new Map<string, string>();
  for (const code of codes) {
    const info = TRAINING_PORTAL_LINKS[code];
    if (info && !seen.has(info.label)) {
      seen.set(info.label, info.url);
    }
  }
  if (seen.size === 0) return '';
  const links = Array.from(seen.entries())
    .map(([label, url]) => `${label}(${url})`)
    .join(', ');
  return `\n※ 수강 사이트 안내: ${links}`;
}

/**
 * Track A: 개별 미이수 교직원 안내 멘트 생성
 */
export function buildStaffReminderMessage(
  row: StaffComplianceRow,
  config: AcademicPeriodConfig,
  staffMap: LocalStaffMap,
  useRealName: boolean,
  options: ReminderOptions = {}
): string {
  const displayName = staffMap.getExportName(row.staffAnonId, useRealName);
  const incompleteAreas = Object.values(row.areaMap).filter((a) => a.status !== 'COMPLETED');
  const tone = options.tone ?? 'polite';
  const includeLinks = Boolean(options.includePortalLinks);

  if (incompleteAreas.length === 0) {
    return `[법정의무교육 완료] ${displayName} 선생님, ${config.year}학년도 법정의무교육 전 영역을 이수 완료하셨습니다. 협조해 주셔서 감사합니다.`;
  }

  const details = incompleteAreas
    .map((area, idx) => {
      const marker = CIRCLED_NUMS[idx] ?? `${idx + 1}.`;
      const reason =
        area.status === 'MISSING'
          ? '미이수'
          : `${formatMinutesToKorean(area.deficitMinutes)} 부족`;
      return `${marker} ${area.shortName}(${reason})`;
    })
    .join(', ');

  const deadlineText = formatDeadlineKorean(config.deadlineDate);
  const portalHint = includeLinks
    ? buildPortalHints(incompleteAreas.map((a) => a.code))
    : '';

  if (tone === 'urgent') {
    return `[긴급·법정의무교육 마감 임박] ${displayName} 선생님, ${config.year}학년도 법정 필수 연수 중 ${details} 항목이 아직 미완료 상태입니다. 교육청 보고 마감(${deadlineText}) 전까지 반드시 이수증을 제출해 주시기 바랍니다.${portalHint}`;
  }

  return `[법정의무교육 안내] ${displayName} 선생님, 현재 ${config.year}학년도 필수 연수 중 ${details}이(가) 확인됩니다. ${deadlineText}까지 이수증을 제출해 주시기 바랍니다.${portalHint}`;
}

/**
 * Track A: 미이수 교직원 전체 일괄 안내 텍스트
 */
export function buildBulkStaffReminderText(
  rows: StaffComplianceRow[],
  config: AcademicPeriodConfig,
  staffMap: LocalStaffMap,
  useRealName: boolean,
  options: ReminderOptions = {}
): string {
  const incompleteRows = rows.filter((r) => !r.isFullyCompliant);
  if (incompleteRows.length === 0) {
    return `[${config.schoolName} ${config.year}학년도 법정의무교육] 전 교직원 이수가 완료되었습니다.`;
  }

  const toneLabel = options.tone === 'urgent' ? '마감 임박 독촉' : '미이수자 안내';
  const header = `[${config.schoolName} ${config.year}학년도 법정의무교육 ${toneLabel} (${incompleteRows.length}명)]\n마감일: ${config.deadlineDate}\n${'─'.repeat(42)}`;
  const body = incompleteRows
    .map((r) => buildStaffReminderMessage(r, config, staffMap, useRealName, options))
    .join('\n\n');

  return `${header}\n\n${body}`;
}

/**
 * Track B: 학급별 안전교육 51차시 부족 영역 안내 멘트
 */
export function buildClassSafetyReminderMessage(
  row: ClassSafetyRow,
  config: AcademicPeriodConfig,
  options: ReminderOptions = {}
): string {
  if (row.isCompliant) {
    return `[학생 안전교육 완료] ${row.classId} 담임선생님, ${config.year}학년도 7대 표준안(51차시) 전 영역 기준 시수를 충족하였습니다. 감사합니다.`;
  }

  const deficits = row.deficitAreaCodes
    .map((code, idx) => {
      const area = row.areas[code];
      const marker = CIRCLED_NUMS[idx] ?? `${idx + 1}.`;
      return `${marker} ${area.name}(${area.completedHours}/${area.requiredHours}차시, ${area.deficitHours}차시 부족)`;
    })
    .join(', ');

  const deadlineText = formatDeadlineKorean(config.deadlineDate);
  const portalHint = options.includePortalLinks
    ? '\n※ 표준 교안·영상: 학교안전정보센터(https://www.schoolsafe.kr)'
    : '';

  if (options.tone === 'urgent') {
    return `[긴급·안전교육 51차시 마감 안내] ${row.classId} 담임선생님, 7대 안전교육 영역 중 ${deficits}이(가) 기준에 미달하여 교육청 점검 보완이 필요합니다. ${deadlineText}까지 보충 수업 실시 및 나이스 실적 반영을 부탁드립니다.${portalHint}`;
  }

  return `[학생 안전교육 51차시 안내] ${row.classId} 담임선생님, 현재 7대 안전교육 영역 중 ${deficits}이(가) 기준 시수에 미달합니다. ${deadlineText}까지 보충 수업을 실시하고 실적을 반영해 주시기 바랍니다.${portalHint}`;
}

export function buildBulkClassSafetyReminderText(
  rows: ClassSafetyRow[],
  config: AcademicPeriodConfig,
  options: ReminderOptions = {}
): string {
  const deficitRows = rows.filter((r) => !r.isCompliant);
  if (deficitRows.length === 0) {
    return `[${config.schoolName} ${config.year}학년도 학생 안전교육 51차시] 전 학급 7대 영역 기준 시수를 충족하였습니다.`;
  }

  const toneLabel = options.tone === 'urgent' ? '미달 학급 마감 독촉' : '미달 학급 안내';
  const header = `[${config.schoolName} ${config.year}학년도 학생 안전교육 51차시 ${toneLabel} (${deficitRows.length}학급)]\n마감일: ${config.deadlineDate}\n${'─'.repeat(42)}`;
  const body = deficitRows
    .map((r) => buildClassSafetyReminderMessage(r, config, options))
    .join('\n\n');
  return `${header}\n\n${body}`;
}
