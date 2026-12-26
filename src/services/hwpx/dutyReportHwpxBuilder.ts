import JSZip from 'jszip';
import type {
  AcademicPeriodConfig,
  LegalTrainingPreset,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  TrackAAggregationSummary,
  TrackBAggregationSummary,
  TrackBVerificationResult,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';
import { buildContainerXml, buildManifestXml, buildVersionXml } from './templates/containerXml';
import { buildContentHpf } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';
import { buildTrackASectionXml } from './templates/trackASectionXml';
import { buildTrackBSectionXml } from './templates/trackBSectionXml';
import { buildCombinedSectionXml } from './templates/combinedSectionXml';

const HWPX_MIMETYPE = 'application/hwp+zip';

function formatKoreanDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}. ${m}. ${day}.`;
}

async function assembleHwpxArchive(params: {
  title: string;
  section0Xml: string;
  previewText: string;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  const createdIso = new Date().toISOString();

  // OCF/HWPX 표준 규격: mimetype을 반드시 최우선, 무압축(STORE)으로 기록
  zip.file('mimetype', HWPX_MIMETYPE, { compression: 'STORE' });
  zip.file('version.xml', buildVersionXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/container.xml', buildContainerXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/manifest.xml', buildManifestXml(), { compression: 'DEFLATE' });
  zip.file('Contents/content.hpf', buildContentHpf(params.title, createdIso), {
    compression: 'DEFLATE',
  });
  zip.file('Contents/header.xml', buildHeaderXml(), { compression: 'DEFLATE' });
  zip.file('Contents/section0.xml', params.section0Xml, { compression: 'DEFLATE' });
  zip.file('Preview/PrvText.txt', params.previewText, { compression: 'DEFLATE' });

  return zip.generateAsync({
    type: 'uint8array',
    mimeType: HWPX_MIMETYPE,
  });
}

export async function buildTrackAHwpxReport(params: {
  summary: TrackAAggregationSummary;
  presets: LegalTrainingPreset[];
  config: AcademicPeriodConfig;
  staffMap: LocalStaffMap;
  includeRealNames: boolean;
}): Promise<Uint8Array> {
  const generatedDateText = formatKoreanDate(new Date());
  const title = `${params.config.schoolName} ${params.config.year}학년도 교직원 법정의무교육 이수 실적 집계표`;
  const section0Xml = buildTrackASectionXml({
    ...params,
    generatedDateText,
  });

  const previewText = [
    title,
    `대상 교직원: ${params.summary.totalStaffCount}명 / 완료: ${params.summary.fullyCompliantStaffCount}명 / 달성률: ${params.summary.overallCompletionRate}%`,
  ].join('\n');

  return assembleHwpxArchive({ title, section0Xml, previewText });
}

export async function buildTrackBHwpxReport(params: {
  summary: TrackBAggregationSummary;
  presets: SafetyArea7Preset[];
  schoolLevel: SchoolLevel;
  config: AcademicPeriodConfig;
  verification: TrackBVerificationResult | null;
  events?: SafetyTrainingEvent[];
}): Promise<Uint8Array> {
  const generatedDateText = formatKoreanDate(new Date());
  const title = `${params.config.schoolName} ${params.config.year}학년도 학생 안전교육 7대 표준안(51차시) 실적 집계표`;
  const section0Xml = buildTrackBSectionXml({
    ...params,
    generatedDateText,
  });

  const previewText = [
    title,
    `전체 학급: ${params.summary.totalClassCount}학급 / 충족: ${params.summary.compliantClassCount}학급 / 미달: ${params.summary.deficitClassCount}학급`,
  ].join('\n');

  return assembleHwpxArchive({ title, section0Xml, previewText });
}

export async function buildCombinedHwpxReport(params: {
  trackASummary: TrackAAggregationSummary;
  legalPresets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
  includeRealNames: boolean;
  trackBSummary: TrackBAggregationSummary;
  safetyPresets: SafetyArea7Preset[];
  schoolLevel: SchoolLevel;
  verification: TrackBVerificationResult | null;
  events?: SafetyTrainingEvent[];
  config: AcademicPeriodConfig;
}): Promise<Uint8Array> {
  const generatedDateText = formatKoreanDate(new Date());
  const title = `${params.config.schoolName} ${params.config.year}학년도 법정의무교육 및 학생 안전교육(51차시) 종합 보고서`;
  const section0Xml = buildCombinedSectionXml({
    ...params,
    generatedDateText,
  });

  const previewText = [
    title,
    `[교직원] ${params.trackASummary.fullyCompliantStaffCount}/${params.trackASummary.totalStaffCount}명 완료 (${params.trackASummary.overallCompletionRate}%)`,
    `[학생 51차시] ${params.trackBSummary.compliantClassCount}/${params.trackBSummary.totalClassCount}학급 충족 (${params.trackBSummary.overallComplianceRate}%)`,
  ].join('\n');

  return assembleHwpxArchive({ title, section0Xml, previewText });
}

export function triggerBinaryDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
