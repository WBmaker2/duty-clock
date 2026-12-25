import { openDB, type IDBPDatabase } from 'idb';
import type {
  AcademicPeriodConfig,
  ClassSafetyInput,
  LegalTrainingPreset,
  ParsedCertificate,
  SafetyArea7Preset,
  SchoolLevel,
  StaffMappingEntry,
  TrackBVerificationResult,
  UploadedCertItem,
} from '../../types/dutyClock';

const DB_NAME = 'duty-clock-db';
const DB_VERSION = 1;
const API_KEY_STORAGE = 'duty_clock_gemini_api_key';
const PUBLIC_PC_STORAGE = 'duty_clock_public_pc';

interface DutyClockDBSchema {
  certificates: {
    key: string;
    value: UploadedCertItem;
  };
  parsedCerts: {
    key: string;
    value: ParsedCertificate;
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
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
      },
    });
  }
  return dbPromise;
}

/** 공용 PC를 체크하면 창을 닫을 때 키를 지우고, 아니면 이 브라우저에 계속 기억한다. */
export function loadPublicPcMode(): boolean {
  try {
    return localStorage.getItem(PUBLIC_PC_STORAGE) === 'true';
  } catch {
    return false;
  }
}

export function loadApiKey(): string {
  try {
    const sessionKey = sessionStorage.getItem(API_KEY_STORAGE);
    if (sessionKey) return sessionKey;
    return localStorage.getItem(API_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string, publicPc = loadPublicPcMode()): void {
  try {
    const trimmed = key.trim();
    localStorage.setItem(PUBLIC_PC_STORAGE, publicPc ? 'true' : 'false');
    localStorage.removeItem(API_KEY_STORAGE);
    sessionStorage.removeItem(API_KEY_STORAGE);
    if (trimmed) (publicPc ? sessionStorage : localStorage).setItem(API_KEY_STORAGE, trimmed);
  } catch {
    // ignore storage errors in private mode
  }
}

export async function saveUploadedCerts(items: UploadedCertItem[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('certificates', 'readwrite');
  for (const item of items) {
    await tx.store.put(item);
  }
  await tx.done;
}

export async function loadUploadedCerts(): Promise<UploadedCertItem[]> {
  const db = await getDb();
  const list = await db.getAll('certificates');
  return list.sort((a, b) => a.certId.localeCompare(b.certId));
}

export async function clearUploadedCerts(): Promise<void> {
  const db = await getDb();
  await db.clear('certificates');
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

export async function saveSafetyState(state: {
  schoolLevel: SchoolLevel;
  presets: SafetyArea7Preset[];
  classes: ClassSafetyInput[];
  verification: TrackBVerificationResult | null;
}): Promise<void> {
  const db = await getDb();
  await db.put('kv', state, 'safetyState');
}

export async function loadSafetyState(): Promise<{
  schoolLevel: SchoolLevel;
  presets: SafetyArea7Preset[];
  classes: ClassSafetyInput[];
  verification: TrackBVerificationResult | null;
} | null> {
  const db = await getDb();
  const data = await db.get('kv', 'safetyState');
  return data
    ? (data as {
        schoolLevel: SchoolLevel;
        presets: SafetyArea7Preset[];
        classes: ClassSafetyInput[];
        verification: TrackBVerificationResult | null;
      })
    : null;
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
  await db.clear('parsedCerts');
  await db.delete('kv', 'staffMapping');
}

export async function deleteCertRecords(certIds: string[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['certificates', 'parsedCerts'], 'readwrite');
  for (const id of certIds) {
    await tx.objectStore('certificates').delete(id);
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
