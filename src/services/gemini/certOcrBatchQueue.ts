import {
  certOcrBatchJsonSchema,
  CertOcrBatchResponseSchema,
} from '../../schemas/dutySchemas';
import type {
  LegalTrainingPreset,
  ParsedCertificate,
  UploadedCertItem,
} from '../../types/dutyClock';
import type { LocalStaffMap } from '../privacy/staffAnonymizer';
import { loadMaskedBase64ForCert, saveParsedCerts, saveUploadedCerts } from '../storage/dutyDb';
import { runStructuredInteraction } from './geminiClient';

const MAX_BATCH_COUNT = 4;
const MAX_BATCH_BYTES = 1_800_000; // < 2MB 인라인 배치 제한 준수

export interface BatchQueueProgress {
  total: number;
  completed: number;
  failed: number;
  activeBatchIndex: number;
  totalBatches: number;
  concurrencyMode: 'parallel_2' | 'sequential_fallback';
  statusMessage: string;
}

export interface RunBatchOcrOptions {
  apiKey: string;
  items: UploadedCertItem[];
  presets: LegalTrainingPreset[];
  staffMap: LocalStaffMap;
  signal?: AbortSignal;
  onProgress?: (progress: BatchQueueProgress) => void;
  onBatchComplete?: (
    updatedItems: UploadedCertItem[],
    newlyParsed: ParsedCertificate[]
  ) => void;
}

/**
 * 3~4장씩 (< 1.8MB) 인라인 배치로 청킹
 */
export function chunkCertificatesForBatch(items: UploadedCertItem[]): UploadedCertItem[][] {
  const batches: UploadedCertItem[][] = [];
  let current: UploadedCertItem[] = [];
  let currentBytes = 0;

  for (const item of items) {
    const itemBytes = item.fileSizeBytes || Math.round((item.maskedBase64Jpeg.length * 3) / 4);
    if (
      current.length > 0 &&
      (current.length >= MAX_BATCH_COUNT || currentBytes + itemBytes > MAX_BATCH_BYTES)
    ) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(item);
    currentBytes += itemBytes;
  }

  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/**
 * Stage 1: 다건 이수증 고속 배치 OCR 큐
 * - 3~4장 인라인 배치(<2MB), thinking_level: minimal
 * - 최대 2병렬 실행 → 429 감지 시 즉시 1순차 폴백
 * - 매 배치 종료 시 IndexedDB 체크포인트 저장으로 중단 후 이어하기 지원
 */
export async function runCertOcrBatchQueue(options: RunBatchOcrOptions): Promise<{
  parsed: ParsedCertificate[];
  failedIds: string[];
}> {
  const pendingItems = options.items.filter((it) => it.status !== 'done');
  if (pendingItems.length === 0) {
    return { parsed: [], failedIds: [] };
  }

  const activeCategoryPresets = options.presets
    .filter((p) => p.enabled)
    .map((p) => ({
      code: p.code,
      name: p.name,
      requiredHours: p.requiredHours,
      keywords: p.keywords,
    }));

  const batches = chunkCertificatesForBatch(pendingItems);
  const allParsed: ParsedCertificate[] = [];
  const failedIds: string[] = [];

  let concurrencyMode: 'parallel_2' | 'sequential_fallback' = 'parallel_2';
  let completedCount = options.items.length - pendingItems.length;
  let failedCount = 0;
  let nextBatchIndex = 0;

  const emitProgress = (batchIdx: number, message: string) => {
    options.onProgress?.({
      total: options.items.length,
      completed: completedCount,
      failed: failedCount,
      activeBatchIndex: batchIdx + 1,
      totalBatches: batches.length,
      concurrencyMode,
      statusMessage: message,
    });
  };

  const processBatch = async (batchIdx: number): Promise<void> => {
    if (options.signal?.aborted) return;
    const batch = batches[batchIdx];

    const processingItems: UploadedCertItem[] = batch.map((it) => ({
      ...it,
      status: 'processing',
      errorMessage: undefined,
    }));
    options.onBatchComplete?.(processingItems, []);

    emitProgress(
      batchIdx,
      `배치 ${batchIdx + 1}/${batches.length} (${batch.length}장) 고속 OCR 판독 중...`
    );

    try {
      const promptText = `아래 ${batch.length}장의 교직원 연수 이수증 이미지(${batch.map((b) => b.certId).join(', ')})를 판독해 JSON으로 추출해줘.
상단의 어두운 사각형은 개인정보 보호 가림막이므로 무시하고, 과정명·이수시간·이수일자·발급번호·발급기관을 정확히 읽어줘.

각 이수증별 필수 추출 항목:
- certId: 입력에 명시된 정확한 ID (예: CERT-001)
- staffAnonId: 입력에 명시된 익명 소유자 ID (예: 교직원 01)
- courseTitle: 이수증에 적힌 정확한 과정명
- matchedCategoryCodes: 아래 법정의무교육 코드 중 해당하는 코드 배열 (통합 연수인 경우 복수 매핑 가능, 해당 없으면 ["OTHER"])
  코드 목록: ${JSON.stringify(activeCategoryPresets)}
- durationMinutes: 총 이수 시간(분 단위 정수, 예: 1시간=60, 1시간 30분=90, 4시간=240)
- detectedSubAreas: VIOLENCE_4에 해당하는 경우 실제 포함된 세부 영역 배열 (VIOLENCE_HARASSMENT=성희롱, VIOLENCE_PROSTITUTION=성매매, VIOLENCE_SEXUAL=성폭력, VIOLENCE_DOMESTIC=가정폭력. 4대 폭력 통합이면 4개 모두 기입)
- completionDate: 이수 완료일 (YYYY-MM-DD 형식, 불명확하면 빈 문자열)
- certificateNo: 발급번호/이수번호 (중복 제출 판별용, 없으면 null)
- issuer: 발급기관명 (예: 중앙교육연수원, 시도교육연수원 등)
- ocrConfidence: "HIGH" | "MEDIUM" | "LOW_CHECK_NEEDED" (글자가 흐리거나 기울어졌거나 이수시간·일자가 불명확하면 반드시 LOW_CHECK_NEEDED)
- ocrNote: 특이사항 또는 불확실한 부분 간단 메모`;

      const hydratedBatch = await Promise.all(
        batch.map(async (item) => {
          if (item.maskedBase64Jpeg) return item;
          const b64 = await loadMaskedBase64ForCert(item.certId);
          return b64 ? { ...item, maskedBase64Jpeg: b64 } : item;
        })
      );

      const inputParts = [
        { type: 'text' as const, text: promptText },
        ...hydratedBatch.flatMap((item) => [
          {
            type: 'text' as const,
            text: item.sanitizedPdfText
              ? `[${item.certId} / 소유자: ${item.staffAnonId}]\n(로컬 PDF 텍스트 참고, PII 제거됨): ${item.sanitizedPdfText.slice(0, 600)}`
              : `[${item.certId} / 소유자: ${item.staffAnonId}]`,
          },
          {
            type: 'image' as const,
            data: item.maskedBase64Jpeg,
            mime_type: 'image/jpeg' as const,
          },
        ]),
      ];

      const rawResponse = await runStructuredInteraction<unknown>({
        apiKey: options.apiKey,
        input: inputParts,
        jsonSchema: certOcrBatchJsonSchema as unknown as Record<string, unknown>,
        thinkingLevel: 'minimal',
        staffMapForZeroPiiCheck: options.staffMap,
        onRateLimit: () => {
          concurrencyMode = 'sequential_fallback';
          emitProgress(
            batchIdx,
            '429 요청 한도 감지 → 순차 폴백 모드로 자동 전환하여 안정적으로 계속 처리합니다.'
          );
        },
      });

      const validated = CertOcrBatchResponseSchema.parse(rawResponse);
      const resultMap = new Map(validated.certificates.map((c) => [c.certId, c]));

      const parsedBatch: ParsedCertificate[] = [];
      const updatedItems: UploadedCertItem[] = batch.map((item) => {
        const hit = resultMap.get(item.certId);
        if (!hit) {
          failedCount += 1;
          failedIds.push(item.certId);
          return {
            ...item,
            status: 'error',
            errorMessage: '응답에서 해당 이수증 결과가 누락되었습니다.',
          };
        }
        parsedBatch.push({
          ...hit,
          certId: item.certId,
          staffAnonId: item.staffAnonId,
        });
        completedCount += 1;
        return {
          ...item,
          status: 'done',
          errorMessage: undefined,
        };
      });

      // 체크포인트 IndexedDB 저장
      await saveUploadedCerts(updatedItems);
      if (parsedBatch.length > 0) {
        await saveParsedCerts(parsedBatch);
        allParsed.push(...parsedBatch);
      }

      options.onBatchComplete?.(updatedItems, parsedBatch);
      emitProgress(
        batchIdx,
        `배치 ${batchIdx + 1}/${batches.length} 완료 및 체크포인트 저장됨`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const errorItems: UploadedCertItem[] = batch.map((item) => {
        failedCount += 1;
        failedIds.push(item.certId);
        return {
          ...item,
          status: 'error',
          errorMessage: msg,
        };
      });
      await saveUploadedCerts(errorItems);
      options.onBatchComplete?.(errorItems, []);
      emitProgress(batchIdx, `배치 ${batchIdx + 1} 오류: ${msg}`);
    }
  };

  // 동적 동시성 워커 풀 (초기 2병렬, 429 감지 시 1순차 폴백)
  const workerLoop = async (workerId: number) => {
    while (nextBatchIndex < batches.length && !options.signal?.aborted) {
      if (workerId > 0 && concurrencyMode === 'sequential_fallback') {
        // 429 순차 폴백 전환 시 보조 워커 종료
        return;
      }
      const idx = nextBatchIndex;
      nextBatchIndex += 1;
      await processBatch(idx);
    }
  };

  await Promise.all([workerLoop(0), workerLoop(1)]);

  return { parsed: allParsed, failedIds };
}
