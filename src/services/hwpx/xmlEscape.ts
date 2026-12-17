/**
 * OWPML(.hwpx) XML 특수문자 이스케이프 및 유효하지 않은 제어문자 제거
 */
export function escapeXml(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw);
  // XML 1.0 허용 불가 제어문자 제거 (TAB, LF, CR 제외)
  const sanitized = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  return sanitized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
