import * as pdfjsLib from 'pdfjs-dist';
import type { MaskRegion } from '../../types/dutyClock';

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
  width: number;
  height: number;
  sourceType: 'pdf' | 'image';
  fileSizeBytes: number;
}

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.82;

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

async function renderPdfFirstPageToCanvas(file: File): Promise<HTMLCanvasElement> {
  ensurePdfWorker();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);

  const unscaledViewport = page.getViewport({ scale: 1 });
  const targetScale = Math.min(
    2.2,
    MAX_DIMENSION / Math.max(unscaledViewport.width, unscaledViewport.height, 1)
  );
  const viewport = page.getViewport({ scale: Math.max(1, targetScale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성할 수 없습니다.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  await pdf.destroy();
  return canvas;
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

/**
 * 업로드된 PDF 또는 이미지 이수증을 1600px 이하 JPEG로 압축하고
 * 로컬 Canvas에서 생년월일·개인번호 가림막을 영구 적용합니다.
 */
export async function processAndMaskCertificateFile(
  file: File,
  maskRegions: MaskRegion[],
  applyMask: boolean
): Promise<MaskedImageResult> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  const sourceCanvas = isPdf
    ? await renderPdfFirstPageToCanvas(file)
    : await renderImageFileToCanvas(file);

  const { width, height } = scaleDimensions(sourceCanvas.width, sourceCanvas.height);

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const ctx = outputCanvas.getContext('2d');
  if (!ctx) throw new Error('출력 Canvas 2D 컨텍스트를 생성할 수 없습니다.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(sourceCanvas, 0, 0, width, height);

  if (applyMask && maskRegions.length > 0) {
    drawMaskOverlay(ctx, width, height, maskRegions);
  }

  const previewDataUrl = outputCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const maskedBase64Jpeg = previewDataUrl.replace(/^data:image\/jpeg;base64,/, '');
  const approxBytes = Math.round((maskedBase64Jpeg.length * 3) / 4);

  return {
    maskedBase64Jpeg,
    previewDataUrl,
    width,
    height,
    sourceType: isPdf ? 'pdf' : 'image',
    fileSizeBytes: approxBytes,
  };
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
}): { maskedBase64Jpeg: string; previewDataUrl: string; width: number; height: number } {
  const width = 900;
  const height = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { maskedBase64Jpeg: '', previewDataUrl: '', width, height };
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
  ctx.fillText('성    명: [로컬 마스킹됨]', 95, 310);
  ctx.fillText('생년월일: [로컬 마스킹됨]', 95, 360);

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

  if (params.maskRegions && params.maskRegions.length > 0) {
    drawMaskOverlay(ctx, width, height, params.maskRegions);
  }

  const previewDataUrl = canvas.toDataURL('image/jpeg', 0.8);
  return {
    previewDataUrl,
    maskedBase64Jpeg: previewDataUrl.replace(/^data:image\/jpeg;base64,/, ''),
    width,
    height,
  };
}
