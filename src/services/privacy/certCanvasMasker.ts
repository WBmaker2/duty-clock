import * as pdfjsLib from 'pdfjs-dist';
import type { MaskRegion } from '../../types/dutyClock';
import { scrubPiiFromPdfText } from './localPdfCertParser';

// Vite 번들 환경에서 pdf.js 워커를 안전하게 로드
let workerConfigured = false;
function ensurePdfWorker(): void {
  if (workerConfigured || typeof window === 'undefined') return;
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    workerConfigured = true;
  } catch {
    // 테스트 환경 등에서 worker URL 생성이 불가능할 때 무시
  }
}

export interface MaskedImageResult {
  maskedBase64Jpeg: string;
  previewDataUrl: string;
  originalDataUrl: string;
  sanitizedPdfText?: string;
  /** In-memory only raw text for local owner matching (never persisted or sent to API) */
  rawPdfTextForLocalOwnerMatch?: string;
  autoSmartMasked?: boolean;
  detectedMaskRegions?: MaskRegion[];
  pageNumber?: number;
  totalPages?: number;
  width: number;
  height: number;
  sourceType: 'pdf' | 'image';
  fileSizeBytes: number;
}

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.82;
const MAX_PDF_PAGES = 30;

function drawMaskOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  maskRegions: MaskRegion[]
): void {
  for (const region of maskRegions) {
    const rx = Math.round(region.x * width);
    const ry = Math.round(region.y * height);
    const rw = Math.round(region.width * width);
    const rh = Math.round(region.height * height);

    if (rw <= 0 || rh <= 0) continue;

    // 불투명 다크 마스킹 박스
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(rx, ry, rw, rh);

    // 빗금 패턴 경계선으로 AI OCR에게 의도적 개인정보 가림막임을 명시
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(2, Math.round(Math.min(width, height) * 0.002));
    ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);

    const fontSize = Math.max(12, Math.min(22, Math.round(rh * 0.28)));
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 ${fontSize}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('[개인정보 보호 마스킹 영역]', rx + rw / 2, ry + rh / 2);
    ctx.restore();
  }
}

function scaleDimensions(origW: number, origH: number): { width: number; height: number } {
  if (origW <= MAX_DIMENSION && origH <= MAX_DIMENSION) {
    return { width: origW, height: origH };
  }
  const ratio = Math.min(MAX_DIMENSION / origW, MAX_DIMENSION / origH);
  return {
    width: Math.max(1, Math.round(origW * ratio)),
    height: Math.max(1, Math.round(origH * ratio)),
  };
}

interface RenderedPdfPage {
  canvas: HTMLCanvasElement;
  pageNumber: number;
  totalPages: number;
  rawText: string;
  smartMaskRegions: MaskRegion[];
}

const PII_LABEL_REGEX = /(성\s*명|이\s*름|수\s*강\s*자|이\s*수\s*자|생\s*년\s*월\s*일|출\s*생\s*일|개\s*인\s*번\s*호|나\s*이\s*스\s*번\s*호|NEIS\s*번\s*호|교\s*직\s*원\s*번\s*호)/i;
const RRN_REGEX = /\d{6}\s*-\s*[1-4]\d{6}/;
const BIRTH_DATE_REGEX = /^\d{2,4}[-./년]\s*\d{1,2}[-./월]\s*\d{1,2}일?$/;

function detectPiiBoundingBoxesFromTextItems(
  items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }>,
  viewport: { transform: number[]; width: number; height: number },
  knownRealNames: string[]
): MaskRegion[] {
  const boxes: MaskRegion[] = [];
  const vpW = Math.max(1, viewport.width);
  const vpH = Math.max(1, viewport.height);
  const cleanNames = knownRealNames.filter((n) => n && n.length >= 2 && n !== '미분류 교직원');

  const toNormalizedBox = (
    item: { transform?: number[]; width?: number; height?: number },
    label: string,
    extraRightRatio = 0
  ): MaskRegion | null => {
    if (!item.transform || item.transform.length < 6) return null;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontH = Math.max(10, Math.hypot(tx[2], tx[3]) || (item.height ?? 12));
    const xPx = tx[4];
    const yPx = tx[5] - fontH;
    const wPx = Math.max(24, (item.width ?? fontH * 2) * (viewport.width / Math.max(1, vpW)));
    const padX = 6;
    const padY = 4;
    const x = Math.max(0, Math.min(1, (xPx - padX) / vpW));
    const y = Math.max(0, Math.min(1, (yPx - padY) / vpH));
    const width = Math.max(0.05, Math.min(1 - x, (wPx + padX * 2) / vpW + extraRightRatio));
    const height = Math.max(0.022, Math.min(1 - y, (fontH + padY * 2) / vpH));
    return {
      id: `smart-${boxes.length + 1}`,
      label,
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      width: Number(width.toFixed(4)),
      height: Number(height.toFixed(4)),
    };
  };

  let maskNextInlineCount = 0;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const str = String(it.str ?? '').trim();
    if (!str) continue;

    if (RRN_REGEX.test(str)) {
      const box = toNormalizedBox(it, '주민등록번호');
      if (box) boxes.push(box);
      continue;
    }

    if (cleanNames.some((n) => str.includes(n))) {
      const box = toNormalizedBox(it, '교직원 성명');
      if (box) boxes.push(box);
      continue;
    }

    if (PII_LABEL_REGEX.test(str)) {
      // 라벨 자체에 값까지 포함된 경우 (예: "성명: 홍길동", "생년월일: 1990-01-01")
      if (/[:：]/.test(str) && str.split(/[:：]/)[1]?.trim().length >= 2) {
        const box = toNormalizedBox(it, '인적사항(좌표감지)');
        if (box) boxes.push(box);
      } else {
        // 다음 1~2개 텍스트 아이템(값 영역)까지 마스킹
        const box = toNormalizedBox(it, '인적사항(라벨인접)', 0.16);
        if (box) boxes.push(box);
        maskNextInlineCount = 2;
      }
      continue;
    }

    if (maskNextInlineCount > 0) {
      maskNextInlineCount -= 1;
      if (BIRTH_DATE_REGEX.test(str) || /^[가-힣A-Za-z0-9-]{2,20}$/.test(str)) {
        const box = toNormalizedBox(it, '인적사항(값)');
        if (box) boxes.push(box);
      }
    }
  }

  return boxes;
}

async function renderPdfAllPagesToCanvases(
  file: File,
  knownRealNames: string[] = []
): Promise<RenderedPdfPage[]> {
  ensurePdfWorker();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const totalPages = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const results: RenderedPdfPage[] = [];

  try {
    for (let pageNo = 1; pageNo <= totalPages; pageNo++) {
      const page = await pdf.getPage(pageNo);

      // 2. Canvas 렌더링용 viewport 선계산
      const unscaledViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(
        2.2,
        MAX_DIMENSION / Math.max(unscaledViewport.width, unscaledViewport.height, 1)
      );
      const viewport = page.getViewport({ scale: Math.max(1, targetScale) });

      // 1. 디지털 PDF 텍스트 레이어 우선 추출 + 좌표 기반 정밀 PII 감지
      let rawText = '';
      let smartMaskRegions: MaskRegion[] = [];
      try {
        const textContent = await page.getTextContent();
        const textItems = textContent.items as Array<{
          str?: string;
          transform?: number[];
          width?: number;
          height?: number;
        }>;
        rawText = textItems
          .map((item) => ('str' in item ? String(item.str ?? '') : ''))
          .join(' ')
          .replace(/\s{2,}/g, '\n')
          .trim();
        smartMaskRegions = detectPiiBoundingBoxesFromTextItems(textItems, viewport, knownRealNames);
      } catch {
        rawText = '';
        smartMaskRegions = [];
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성할 수 없습니다.');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      results.push({
        canvas,
        pageNumber: pageNo,
        totalPages: pdf.numPages,
        rawText,
        smartMaskRegions,
      });
    }
  } finally {
    await pdf.destroy();
  }
  return results;
}

async function renderImageFileToCanvas(file: File): Promise<HTMLCanvasElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`이미지를 불러올 수 없습니다: ${file.name}`));
      el.src = objectUrl;
    });

    const { width, height } = scaleDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성할 수 없습니다.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function finalizeMaskedCanvas(
  sourceCanvas: HTMLCanvasElement,
  maskRegions: MaskRegion[],
  applyMask: boolean,
  meta: {
    sourceType: 'pdf' | 'image';
    pageNumber?: number;
    totalPages?: number;
    sanitizedPdfText?: string;
    rawPdfTextForLocalOwnerMatch?: string;
    autoSmartMasked?: boolean;
  }
): MaskedImageResult {
  const { width, height } = scaleDimensions(sourceCanvas.width, sourceCanvas.height);

  // 원본(로컬 재마스킹용, API 미전송)
  const originalCanvas = document.createElement('canvas');
  originalCanvas.width = width;
  originalCanvas.height = height;
  const origCtx = originalCanvas.getContext('2d');
  if (!origCtx) throw new Error('원본 Canvas 2D 컨텍스트를 생성할 수 없습니다.');
  origCtx.fillStyle = '#ffffff';
  origCtx.fillRect(0, 0, width, height);
  origCtx.drawImage(sourceCanvas, 0, 0, width, height);
  const originalDataUrl = originalCanvas.toDataURL('image/jpeg', 0.78);

  // 마스킹 적용본 (API 전송용)
  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const ctx = outputCanvas.getContext('2d');
  if (!ctx) throw new Error('출력 Canvas 2D 컨텍스트를 생성할 수 없습니다.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(originalCanvas, 0, 0, width, height);

  if (applyMask && maskRegions.length > 0) {
    drawMaskOverlay(ctx, width, height, maskRegions);
  }

  const previewDataUrl = outputCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const maskedBase64Jpeg = previewDataUrl.replace(/^data:image\/jpeg;base64,/, '');
  const approxBytes = Math.round((maskedBase64Jpeg.length * 3) / 4);

  return {
    maskedBase64Jpeg,
    previewDataUrl,
    originalDataUrl,
    sanitizedPdfText: meta.sanitizedPdfText,
    rawPdfTextForLocalOwnerMatch: meta.rawPdfTextForLocalOwnerMatch,
    autoSmartMasked: meta.autoSmartMasked,
    detectedMaskRegions: applyMask ? maskRegions : [],
    pageNumber: meta.pageNumber,
    totalPages: meta.totalPages,
    width,
    height,
    sourceType: meta.sourceType,
    fileSizeBytes: approxBytes,
  };
}

/**
 * 업로드된 PDF(전 페이지 자동 분할) 또는 이미지 이수증을 1600px 이하 JPEG로 압축하고
 * 디지털 PDF는 텍스트 좌표 기반 정밀 PII 가림막을 우선 적용하며, 스캔본·이미지는 프리셋 영역으로 마스킹합니다.
 */
export async function processAndMaskCertificatePages(
  file: File,
  maskRegions: MaskRegion[],
  applyMask: boolean,
  knownRealNames: string[] = []
): Promise<MaskedImageResult[]> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    const pages = await renderPdfAllPagesToCanvases(file, knownRealNames);
    return pages.map((p) => {
      const scrubbed = p.rawText ? scrubPiiFromPdfText(p.rawText, knownRealNames) : undefined;
      const useSmart = p.smartMaskRegions.length > 0;
      const effectiveRegions = useSmart ? p.smartMaskRegions : maskRegions;
      return finalizeMaskedCanvas(p.canvas, effectiveRegions, applyMask, {
        sourceType: 'pdf',
        pageNumber: p.pageNumber,
        totalPages: p.totalPages,
        sanitizedPdfText: scrubbed,
        rawPdfTextForLocalOwnerMatch: p.rawText || undefined,
        autoSmartMasked: applyMask && useSmart,
      });
    });
  }

  const sourceCanvas = await renderImageFileToCanvas(file);
  return [
    finalizeMaskedCanvas(sourceCanvas, maskRegions, applyMask, {
      sourceType: 'image',
      pageNumber: 1,
      totalPages: 1,
      autoSmartMasked: false,
    }),
  ];
}

/**
 * 단일 페이지 호환 래퍼
 */
export async function processAndMaskCertificateFile(
  file: File,
  maskRegions: MaskRegion[],
  applyMask: boolean
): Promise<MaskedImageResult> {
  const pages = await processAndMaskCertificatePages(file, maskRegions, applyMask);
  return pages[0];
}

/**
 * 로컬에 보관된 원본(originalDataUrl)으로부터 변경된 마스킹 좌표를 즉시 재적용합니다.
 */
export async function remaskFromOriginalDataUrl(
  originalDataUrl: string,
  maskRegions: MaskRegion[],
  applyMask: boolean
): Promise<{ maskedBase64Jpeg: string; previewDataUrl: string; fileSizeBytes: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('원본 미리보기 이미지를 불러올 수 없습니다.'));
    el.src = originalDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성할 수 없습니다.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (applyMask && maskRegions.length > 0) {
    drawMaskOverlay(ctx, canvas.width, canvas.height, maskRegions);
  }

  const previewDataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const maskedBase64Jpeg = previewDataUrl.replace(/^data:image\/jpeg;base64,/, '');
  const fileSizeBytes = Math.round((maskedBase64Jpeg.length * 3) / 4);
  return { maskedBase64Jpeg, previewDataUrl, fileSizeBytes };
}

/**
 * 데모용 가상 이수증 이미지를 Canvas로 즉석 생성합니다 (실사용 체험·테스트용).
 */
export function generateDemoCertificateImage(params: {
  issuer: string;
  courseTitle: string;
  durationText: string;
  completionDate: string;
  certificateNo: string;
  blurry?: boolean;
  maskRegions?: MaskRegion[];
}): {
  maskedBase64Jpeg: string;
  previewDataUrl: string;
  originalDataUrl: string;
  width: number;
  height: number;
} {
  const width = 900;
  const height = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { maskedBase64Jpeg: '', previewDataUrl: '', originalDataUrl: '', width, height };
  }

  ctx.fillStyle = '#fffdf7';
  ctx.fillRect(0, 0, width, height);

  // 테두리 장식
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 8;
  ctx.strokeRect(36, 36, width - 72, height - 72);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.strokeRect(52, 52, width - 104, height - 104);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 46px serif';
  ctx.textAlign = 'center';
  ctx.fillText('연 수  이 수 증', width / 2, 165);

  ctx.textAlign = 'left';
  ctx.font = '24px sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(`발급번호: ${params.certificateNo}`, 95, 250);
  ctx.fillText('성    명: [로컬 마스킹 대상]', 95, 310);
  ctx.fillText('생년월일: [로컬 마스킹 대상]', 95, 360);

  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(`과 정 명: ${params.courseTitle}`, 95, 480);
  ctx.font = '26px sans-serif';
  ctx.fillText(`이수시간: ${params.durationText}`, 95, 550);
  ctx.fillText(`이수일자: ${params.completionDate}`, 95, 620);

  ctx.textAlign = 'center';
  ctx.font = '26px serif';
  ctx.fillText('위 사람은 소정의 법정의무교육 과정을 성실히 이수하였으므로', width / 2, 780);
  ctx.fillText('이 증서를 수여합니다.', width / 2, 830);

  ctx.font = 'bold 34px serif';
  ctx.fillText(params.issuer, width / 2, 1020);

  if (params.blurry) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(70, 440, 760, 220);
  }

  const originalDataUrl = canvas.toDataURL('image/jpeg', 0.78);

  if (params.maskRegions && params.maskRegions.length > 0) {
    drawMaskOverlay(ctx, width, height, params.maskRegions);
  }

  const previewDataUrl = canvas.toDataURL('image/jpeg', 0.8);
  return {
    previewDataUrl,
    originalDataUrl,
    maskedBase64Jpeg: previewDataUrl.replace(/^data:image\/jpeg;base64,/, ''),
    width,
    height,
  };
}
