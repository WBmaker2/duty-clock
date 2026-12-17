import type {
  AcademicPeriodConfig,
  ClassSafetyRow,
  StaffComplianceRow,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';
import { formatMinutesToKorean } from './hoursAggregator';

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];

function formatDeadlineKorean(deadlineDate: string): string {
  const m = deadlineDate.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return deadlineDate;
  return `${Number(m[2])}월 ${Number(m[3])}일`;
}

/**
 * Track A: 개별 미이수 교직원 안내 멘트 생성
 */
export function buildStaffReminderMessage(
  row: StaffComplianceRow,
  config: AcademicPeriodConfig,
  staffMap: LocalStaffMap,
  useRealName: boolean
): string {
  const displayName = staffMap.getExportName(row.staffAnonId, useRealName);
  const incompleteAreas = Object.values(row.areaMap).filter((a) => a.status !== 'COMPLETED');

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
  return `[법정의무교육 안내] ${displayName} 선생님, 현재 ${config.year}학년도 필수 연수 중 ${details}이(가) 확인됩니다. ${deadlineText}까지 이수증을 제출해 주시기 바랍니다.`;
}

/**
 * Track A: 미이수 교직원 전체 일괄 안내 텍스트
 */
export function buildBulkStaffReminderText(
  rows: StaffComplianceRow[],
  config: AcademicPeriodConfig,
  staffMap: LocalStaffMap,
  useRealName: boolean
): string {
  const incompleteRows = rows.filter((r) => !r.isFullyCompliant);
  if (incompleteRows.length === 0) {
    return `[${config.schoolName} ${config.year}학년도 법정의무교육] 전 교직원 이수가 완료되었습니다.`;
  }

  const header = `[${config.schoolName} ${config.year}학년도 법정의무교육 미이수자 안내 (${incompleteRows.length}명)]\n마감일: ${config.deadlineDate}\n${'─'.repeat(42)}`;
  const body = incompleteRows
    .map((r) => buildStaffReminderMessage(r, config, staffMap, useRealName))
    .join('\n\n');

  return `${header}\n\n${body}`;
}

/**
 * Track B: 학급별 안전교육 51차시 부족 영역 안내 멘트
 */
export function buildClassSafetyReminderMessage(
  row: ClassSafetyRow,
  config: AcademicPeriodConfig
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
  return `[학생 안전교육 51차시 안내] ${row.classId} 담임선생님, 현재 7대 안전교육 영역 중 ${deficits}이(가) 기준 시수에 미달합니다. ${deadlineText}까지 보충 수업을 실시하고 실적을 반영해 주시기 바랍니다.`;
}

export function buildBulkClassSafetyReminderText(
  rows: ClassSafetyRow[],
  config: AcademicPeriodConfig
): string {
  const deficitRows = rows.filter((r) => !r.isCompliant);
  if (deficitRows.length === 0) {
    return `[${config.schoolName} ${config.year}학년도 학생 안전교육 51차시] 전 학급 7대 영역 기준 시수를 충족하였습니다.`;
  }

  const header = `[${config.schoolName} ${config.year}학년도 학생 안전교육 51차시 미달 학급 안내 (${deficitRows.length}학급)]\n마감일: ${config.deadlineDate}\n${'─'.repeat(42)}`;
  const body = deficitRows.map((r) => buildClassSafetyReminderMessage(r, config)).join('\n\n');
  return `${header}\n\n${body}`;
}
