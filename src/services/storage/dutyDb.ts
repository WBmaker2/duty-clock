import { openDB, type IDBPDatabase } from 'idb';
import type {
  AcademicPeriodConfig,
  ApiKeyStorageMode,
  ClassSafetyInput,
  GradeHourOverrides,
  LegalTrainingPreset,
  ParsedCertificate,
  ReminderTemplateConfig,
  SafetyArea7Preset,
  SafetyTrainingEvent,
  SchoolLevel,
  StaffMappingEntry,
  TrackBPaceMode,
  TrackBVerificationResult,
  UploadedCertItem,
} from '../../types/dutyClock';

const DB_NAME = 'duty-clock-db';
const DB_VERSION = 2;
const API_KEY_STORAGE = 'duty_clock_gemini_api_key';
const API_KEY_MODE_STORAGE = 'duty_clock_api_key_mode';

export interface CertBlobRecord {
  certId: string;
  maskedBlob?: Blob;
  originalBlob?: Blob;
}

export interface PersistedSafetyState {
  schoolLevel: SchoolLevel;
  presets: SafetyArea7Preset[];
  classes: ClassSafetyInput[];
  paceMode?: TrackBPaceMode;
  events?: SafetyTrainingEvent[];
  gradeOverrides?: GradeHourOverrides;
  verification: TrackBVerificationResult | null;
}

export interface WorkspaceArchiveRecord {
  year: number;
  label: string;
  savedAt: string;
  periodConfig: AcademicPeriodConfig;
  legalPresets: LegalTrainingPreset[];
  staffMapping: StaffMappingEntry[];
  parsedCerts: ParsedCertificate[];
  safetyState: PersistedSafetyState;
}

interface DutyClockDBSchema {
  certificates: {
    key: string;
    value: UploadedCertItem;
  };
  parsedCerts: {
    key: string;
    value: ParsedCertificate;
  };
  certBlobs: {
    key: string;
    value: CertBlobRecord;
  };
  workspaces: {
    key: number;
    value: WorkspaceArchiveRecord;
  };
  kv: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<DutyClockDBSchema>> | null = null;

async function getDb(): Promise<IDBPDatabase<DutyClockDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<DutyClockDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('certificates')) {
          db.createObjectStore('certificates', { keyPath: 'certId' });
        }
        if (!db.objectStoreNames.contains('parsedCerts')) {
          db.createObjectStore('parsedCerts', { keyPath: 'certId' });
        }
        if (!db.objectStoreNames.contains('certBlobs')) {
          db.createObjectStore('certBlobs', { keyPath: 'certId' });
        }
        if (!db.objectStoreNames.contains('workspaces')) {
          db.createObjectStore('workspaces', { keyPath: 'year' });
        }
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
      },
    });
  }
  return dbPromise;
}

export function loadApiKeyStorageMode(): ApiKeyStorageMode {
  try {
    const mode = localStorage.getItem(API_KEY_MODE_STORAGE);
    return mode === 'session' ? 'session' : 'local';
  } catch {
    return 'local';
  }
}

export function saveApiKeyStorageMode(mode: ApiKeyStorageMode): void {
  try {
    localStorage.setItem(API_KEY_MODE_STORAGE, mode);
    if (mode === 'session') {
      // 공용 PC 모드로 전환 시 기존 localStorage 키를 sessionStorage로 이동 후 삭제
      const existing = localStorage.getItem(API_KEY_STORAGE);
      if (existing) {
        sessionStorage.setItem(API_KEY_STORAGE, existing);
        localStorage.removeItem(API_KEY_STORAGE);
      }
    } else {
      // 기본 로컬 저장 모드로 전환 시 sessionStorage 키를 localStorage로 복원
      const existing = sessionStorage.getItem(API_KEY_STORAGE);
      if (existing) {
        localStorage.setItem(API_KEY_STORAGE, existing);
        sessionStorage.removeItem(API_KEY_STORAGE);
      }
    }
  } catch {
    // ignore storage errors in private mode
  }
}

export function loadApiKey(): string {
  try {
    const mode = loadApiKeyStorageMode();
    if (mode === 'session') {
      return sessionStorage.getItem(API_KEY_STORAGE) ?? '';
    }
    return localStorage.getItem(API_KEY_STORAGE) ?? sessionStorage.getItem(API_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string, modeOverride?: ApiKeyStorageMode): void {
  try {
    const mode = modeOverride ?? loadApiKeyStorageMode();
    if (modeOverride) {
      localStorage.setItem(API_KEY_MODE_STORAGE, modeOverride);
    }
    const trimmed = key.trim();
    if (mode === 'session') {
      localStorage.removeItem(API_KEY_STORAGE);
      if (!trimmed) {
        sessionStorage.removeItem(API_KEY_STORAGE);
      } else {
        sessionStorage.setItem(API_KEY_STORAGE, trimmed);
      }
    } else {
      sessionStorage.removeItem(API_KEY_STORAGE);
      if (!trimmed) {
        localStorage.removeItem(API_KEY_STORAGE);
      } else {
        localStorage.setItem(API_KEY_STORAGE, trimmed);
      }
    }
  } catch {
    // ignore storage errors in private mode
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, base64] = dataUrl.split(',');
  const mimeMatch = meta.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] ?? 'image/jpeg';
  const binary = atob(base64 ?? '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function base64JpegToBlob(base64: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Blob 변환 실패'));
    reader.readAsDataURL(blob);
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Blob DataURL 변환 실패'));
    reader.readAsDataURL(blob);
  });
}

export async function saveUploadedCerts(items: UploadedCertItem[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['certificates', 'certBlobs'], 'readwrite');
  const certStore = tx.objectStore('certificates');
  const blobStore = tx.objectStore('certBlobs');

  for (const item of items) {
    const hasMasked = Boolean(item.maskedBase64Jpeg || item.hasMaskedBlob);
    const hasOriginal = Boolean(item.originalDataUrl || item.hasOriginalBlob);

    // 대용량 이미지는 별도 certBlobs 스토어에 바이너리 Blob으로 분리 저장
    if (item.maskedBase64Jpeg || item.originalDataUrl) {
      const existingBlob = (await blobStore.get(item.certId)) as CertBlobRecord | undefined;
      await blobStore.put({
        certId: item.certId,
        maskedBlob: item.maskedBase64Jpeg
          ? base64JpegToBlob(item.maskedBase64Jpeg)
          : existingBlob?.maskedBlob,
        originalBlob: item.originalDataUrl
          ? dataUrlToBlob(item.originalDataUrl)
          : existingBlob?.originalBlob,
      });
    }

    // 메타데이터 레코드에는 중복 base64/dataUrl을 비워 저장 용량과 메모리 절감
    const metaRecord: UploadedCertItem = {
      ...item,
      maskedBase64Jpeg: '',
      previewDataUrl: '',
      originalDataUrl: undefined,
      hasMaskedBlob: hasMasked,
      hasOriginalBlob: hasOriginal,
    };
    await certStore.put(metaRecord);
  }
  await tx.done;
}

export async function loadUploadedCerts(): Promise<UploadedCertItem[]> {
  const db = await getDb();
  const [list, blobs] = await Promise.all([
    db.getAll('certificates'),
    db.getAll('certBlobs'),
  ]);
  const blobMap = new Map(blobs.map((b) => [b.certId, b]));

  const hydrated = await Promise.all(
    list.map(async (item) => {
      const blobRec = blobMap.get(item.certId);
      let maskedBase64Jpeg = item.maskedBase64Jpeg || '';
      let previewDataUrl = item.previewDataUrl || '';
      let originalDataUrl = item.originalDataUrl;

      if (blobRec?.maskedBlob && !previewDataUrl) {
        previewDataUrl = URL.createObjectURL(blobRec.maskedBlob);
        if (!maskedBase64Jpeg && item.status !== 'done') {
          // OCR 대기/오류 항목만 즉시 base64 복원해 메모리 절약
          maskedBase64Jpeg = await blobToBase64(blobRec.maskedBlob);
        }
      }
      if (blobRec?.originalBlob && !originalDataUrl) {
        originalDataUrl = await blobToDataUrl(blobRec.originalBlob).catch(() => undefined);
      }

      return {
        ...item,
        maskedBase64Jpeg,
        previewDataUrl,
        originalDataUrl,
        hasMaskedBlob: Boolean(blobRec?.maskedBlob || item.hasMaskedBlob || maskedBase64Jpeg),
        hasOriginalBlob: Boolean(blobRec?.originalBlob || item.hasOriginalBlob || originalDataUrl),
      };
    })
  );

  return hydrated.sort((a, b) => a.certId.localeCompare(b.certId));
}

export async function loadMaskedBase64ForCert(certId: string): Promise<string | null> {
  const db = await getDb();
  const blobRec = await db.get('certBlobs', certId);
  if (blobRec?.maskedBlob) {
    return blobToBase64(blobRec.maskedBlob);
  }
  const meta = await db.get('certificates', certId);
  return meta?.maskedBase64Jpeg || null;
}

export async function clearCompletedOriginalBlobs(completedCertIds: string[]): Promise<number> {
  const db = await getDb();
  const tx = db.transaction(['certBlobs', 'certificates'], 'readwrite');
  const blobStore = tx.objectStore('certBlobs');
  const certStore = tx.objectStore('certificates');
  let cleared = 0;

  for (const certId of completedCertIds) {
    const rec = (await blobStore.get(certId)) as CertBlobRecord | undefined;
    if (rec?.originalBlob) {
      await blobStore.put({ certId, maskedBlob: rec.maskedBlob, originalBlob: undefined });
      cleared += 1;
    }
    const meta = (await certStore.get(certId)) as UploadedCertItem | undefined;
    if (meta && (meta.originalDataUrl || meta.hasOriginalBlob)) {
      await certStore.put({ ...meta, originalDataUrl: undefined, hasOriginalBlob: false });
    }
  }
  await tx.done;
  return cleared;
}

export async function clearUploadedCerts(): Promise<void> {
  const db = await getDb();
  await db.clear('certificates');
  await db.clear('certBlobs');
}

export async function saveParsedCerts(items: ParsedCertificate[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('parsedCerts', 'readwrite');
  for (const item of items) {
    await tx.store.put(item);
  }
  await tx.done;
}

export async function loadParsedCerts(): Promise<ParsedCertificate[]> {
  const db = await getDb();
  const list = await db.getAll('parsedCerts');
  return list.sort((a, b) => a.certId.localeCompare(b.certId));
}

export async function clearParsedCerts(): Promise<void> {
  const db = await getDb();
  await db.clear('parsedCerts');
}

export async function saveStaffMapping(entries: StaffMappingEntry[]): Promise<void> {
  const db = await getDb();
  await db.put('kv', entries, 'staffMapping');
}

export async function loadStaffMapping(): Promise<StaffMappingEntry[]> {
  const db = await getDb();
  const data = await db.get('kv', 'staffMapping');
  return Array.isArray(data) ? (data as StaffMappingEntry[]) : [];
}

export async function saveLegalPresets(presets: LegalTrainingPreset[]): Promise<void> {
  const db = await getDb();
  await db.put('kv', presets, 'legalPresets');
}

export async function loadLegalPresets(): Promise<LegalTrainingPreset[] | null> {
  const db = await getDb();
  const data = await db.get('kv', 'legalPresets');
  return Array.isArray(data) ? (data as LegalTrainingPreset[]) : null;
}

export async function saveSafetyState(state: PersistedSafetyState): Promise<void> {
  const db = await getDb();
  await db.put('kv', state, 'safetyState');
}

export async function loadSafetyState(): Promise<PersistedSafetyState | null> {
  const db = await getDb();
  const data = await db.get('kv', 'safetyState');
  return data ? (data as PersistedSafetyState) : null;
}

export async function savePeriodConfig(config: AcademicPeriodConfig): Promise<void> {
  const db = await getDb();
  await db.put('kv', config, 'periodConfig');
}

export async function loadPeriodConfig(): Promise<AcademicPeriodConfig | null> {
  const db = await getDb();
  const data = await db.get('kv', 'periodConfig');
  return data ? (data as AcademicPeriodConfig) : null;
}

export async function clearAllTrackAData(): Promise<void> {
  const db = await getDb();
  await db.clear('certificates');
  await db.clear('certBlobs');
  await db.clear('parsedCerts');
  await db.delete('kv', 'staffMapping');
}

export async function deleteCertRecords(certIds: string[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['certificates', 'certBlobs', 'parsedCerts'], 'readwrite');
  for (const id of certIds) {
    await tx.objectStore('certificates').delete(id);
    await tx.objectStore('certBlobs').delete(id);
    await tx.objectStore('parsedCerts').delete(id);
  }
  await tx.done;
}

export async function saveReminderLog(log: Record<string, string>): Promise<void> {
  const db = await getDb();
  await db.put('kv', log, 'reminderSentLog');
}

export async function loadReminderLog(): Promise<Record<string, string>> {
  const db = await getDb();
  const data = await db.get('kv', 'reminderSentLog');
  return data && typeof data === 'object' ? (data as Record<string, string>) : {};
}

export async function saveReminderTemplates(templates: ReminderTemplateConfig): Promise<void> {
  const db = await getDb();
  await db.put('kv', templates, 'reminderTemplates');
}

export async function loadReminderTemplates(): Promise<ReminderTemplateConfig | null> {
  const db = await getDb();
  const data = await db.get('kv', 'reminderTemplates');
  return data && typeof data === 'object' ? (data as ReminderTemplateConfig) : null;
}

export async function saveWorkspaceArchive(record: WorkspaceArchiveRecord): Promise<void> {
  const db = await getDb();
  await db.put('workspaces', record);
}

export async function loadWorkspaceArchive(year: number): Promise<WorkspaceArchiveRecord | null> {
  const db = await getDb();
  const data = await db.get('workspaces', year);
  return data ?? null;
}

export async function listWorkspaceArchives(): Promise<WorkspaceArchiveRecord[]> {
  const db = await getDb();
  const list = await db.getAll('workspaces');
  return list.sort((a, b) => b.year - a.year);
}

export async function deleteWorkspaceArchive(year: number): Promise<void> {
  const db = await getDb();
  await db.delete('workspaces', year);
}
