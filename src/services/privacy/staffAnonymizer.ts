import type { StaffEmploymentStatus, StaffMappingEntry, StaffRole } from '../../types/dutyClock';
import {
  inferExemptAllFromNote,
  inferStaffRoleFromDepartment,
} from '../../constants/legalTrainingPresets';

/**
 * Zero-PII 로컬 교직원 익명화 매퍼
 * - 파일명(예: 홍길동_아동학대.pdf) 또는 폴더 경로(예: 2026이수증/홍길동/청렴.pdf)에서
 *   교직원 성명을 추출해 브라우저 로컬 메모리에서만 `교직원 01 ~ NN` 익명 ID로 매핑합니다.
 * - API 전송 페이로드에는 원본 파일명이나 실명이 절대 포함되지 않습니다.
 */

const COMMON_TRAINING_KEYWORDS = [
  '아동학대',
  '긴급복지',
  '장애인',
  '장애인식',
  '장애인권',
  '4대폭력',
  '성희롱',
  '성매매',
  '성폭력',
  '가정폭력',
  '폭력예방',
  '청렴',
  '부패방지',
  '이해충돌',
  '개인정보',
  '정보보안',
  '학교폭력',
  '심폐소생술',
  '응급처치',
  '이수증',
  '수료증',
  '확인서',
  '연수',
  '교육',
  '법정의무',
  '의무교육',
  '교직원',
  '선생님',
  '교사',
  'cert',
  'certificate',
  'scan',
  'img',
  'pdf',
];

const GENERIC_ROOT_FOLDERS = new Set([
  '이수증',
  '법정의무교육',
  '법정연수',
  '연수이수증',
  '교직원',
  '제출',
  '스캔',
  '업로드',
  'downloads',
  'desktop',
  'documents',
  'certificates',
  'certs',
]);

function looksLikeKoreanName(token: string): boolean {
  const cleaned = token.replace(/(선생님|교사|주무관|실장|교장|교감|행정실장|영양사|보건교사|사서교사)$/, '').trim();
  if (!/^[가-힣]{2,4}$/.test(cleaned)) return false;
  return !COMMON_TRAINING_KEYWORDS.some((kw) => cleaned.includes(kw));
}

function cleanStaffToken(raw: string): string {
  return raw
    .replace(/\.(pdf|png|jpe?g|webp|bmp|gif)$/i, '')
    .replace(/^\d{4}[-_.\s]?(학년도|년)?[-_.\s]?/, '')
    .replace(/(선생님|교사|주무관|행정실장)$/, '')
    .trim();
}

/**
 * 파일명 또는 webkitRelativePath에서 교직원 성명(식별자)을 추출합니다.
 */
export function extractStaffNameFromFilePath(fileName: string, relativePath?: string): string {
  // 1. 폴더 구조 우선 분석 (예: "2026이수증/홍길동/아동학대.pdf" 또는 "홍길동/청렴.pdf")
  if (relativePath && relativePath.includes('/')) {
    const segments = relativePath
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    // 파일명 제외한 상위 폴더를 안쪽(가장 구체적)부터 확인
    const folders = segments.slice(0, -1).reverse();
    for (const folder of folders) {
      const normalized = cleanStaffToken(folder);
      if (!normalized) continue;
      if (GENERIC_ROOT_FOLDERS.has(normalized.toLowerCase())) continue;
      if (/^\d{4}(학년도|년)?$/.test(normalized)) continue;
      if (looksLikeKoreanName(normalized)) {
        return normalized;
      }
      // 폴더가 "1학년_시연바" 형태인 경우
      const subTokens = normalized.split(/[_\-\s]+/).filter(Boolean);
      for (const t of subTokens) {
        if (looksLikeKoreanName(t)) return cleanStaffToken(t);
      }
      // 일반 폴더명이지만 최상위 루트 폴더가 아닌 경우 (예: "교직원A", "행정실_박OO")
      if (folders.length >= 2 || !GENERIC_ROOT_FOLDERS.has(folder.toLowerCase())) {
        return normalized;
      }
    }
  }

  // 2. 파일명 분석 (예: "홍길동_아동학대.pdf", "2026_시연아-청렴교육.jpg", "아동학대_시연자.pdf")
  const baseName = fileName.replace(/\.[^.]+$/, '').trim();
  const tokens = baseName
    .split(/[_\-\s()[\]]+/)
    .map((t) => cleanStaffToken(t))
    .filter(Boolean);

  for (const token of tokens) {
    if (looksLikeKoreanName(token)) {
      return token;
    }
  }

  // 한글 성명 패턴이 없다면 첫 번째 비-키워드 토큰 사용
  for (const token of tokens) {
    const lower = token.toLowerCase();
    const isKeyword = COMMON_TRAINING_KEYWORDS.some((kw) => lower.includes(kw));
    const isDateLike = /^\d{4,8}$/.test(token);
    if (!isKeyword && !isDateLike && token.length >= 2) {
      return token;
    }
  }

  return '미분류 교직원';
}

export class LocalStaffMap {
  private nameToEntry = new Map<string, StaffMappingEntry>();
  private anonToEntry = new Map<string, StaffMappingEntry>();
  private counter = 0;

  private buildCompositeKey(realName: string, department?: string): string {
    const cleanName = realName.trim() || '미분류 교직원';
    const cleanDept = department?.trim() ?? '';
    return cleanDept ? `${cleanName}::${cleanDept}` : cleanName;
  }

  constructor(initialEntries?: StaffMappingEntry[]) {
    if (initialEntries) {
      for (const entry of initialEntries) {
        const key = this.buildCompositeKey(entry.realName, entry.department);
        this.nameToEntry.set(key, entry);
        // Also keep plain realName index if not already taken (helps file matching)
        if (!this.nameToEntry.has(entry.realName)) {
          this.nameToEntry.set(entry.realName, entry);
        }
        this.anonToEntry.set(entry.anonId, entry);
        const match = entry.anonId.match(/(\d+)$/);
        if (match) {
          this.counter = Math.max(this.counter, Number(match[1]));
        }
      }
    }
  }

  /**
   * 실명을 익명 ID(`교직원 01`)로 매핑하거나 기존 익명 ID를 반환합니다.
   * - department(직종/부서)가 함께 주어지면 동명이인(`시연가/교원`, `시연가/행정실`)을 별도 교직원으로 구분합니다.
   */
  getOrCreateAnonId(
    realName: string,
    department?: string,
    exemptNote?: string,
    options?: { role?: StaffRole; employmentStatus?: StaffEmploymentStatus; exemptAreaCodes?: string[] }
  ): string {
    const trimmed = realName.trim() || '미분류 교직원';
    const dept = department?.trim() || undefined;
    const compositeKey = this.buildCompositeKey(trimmed, dept);
    const inferredRole = options?.role ?? inferStaffRoleFromDepartment(dept);
    const inferredStatus =
      options?.employmentStatus ?? (inferExemptAllFromNote(exemptNote) ? 'EXEMPT_ALL' : undefined);

    // 1. 정확히 일치하는 복합 키(성명+부서) 우선 탐색
    const exactMatch = this.nameToEntry.get(compositeKey);
    if (exactMatch) {
      if (exemptNote && !exactMatch.exemptNote) {
        exactMatch.exemptNote = exemptNote.trim();
      }
      if (inferredRole && !exactMatch.role) {
        exactMatch.role = inferredRole;
      }
      if (inferredStatus && !exactMatch.employmentStatus) {
        exactMatch.employmentStatus = inferredStatus;
      }
      if (options?.exemptAreaCodes?.length && !exactMatch.exemptAreaCodes?.length) {
        exactMatch.exemptAreaCodes = [...options.exemptAreaCodes];
      }
      return exactMatch.anonId;
    }

    // 2. 부서 없이 조회 시(파일명 자동 매칭 등) 동일 실명 첫 번째 항목 재사용
    if (!dept) {
      const plainMatch = this.nameToEntry.get(trimmed);
      if (plainMatch) {
        return plainMatch.anonId;
      }
    } else {
      // 기존에 부서 없이 등록된 동일 실명 항목이 있으면 부서 보강
      const plainMatch = this.nameToEntry.get(trimmed);
      if (plainMatch && !plainMatch.department) {
        plainMatch.department = dept;
        if (inferredRole && !plainMatch.role) plainMatch.role = inferredRole;
        if (inferredStatus && !plainMatch.employmentStatus) {
          plainMatch.employmentStatus = inferredStatus;
        }
        if (exemptNote) plainMatch.exemptNote = exemptNote.trim();
        this.nameToEntry.set(compositeKey, plainMatch);
        return plainMatch.anonId;
      }
    }

    this.counter += 1;
    const anonId = `교직원 ${String(this.counter).padStart(2, '0')}`;
    const entry: StaffMappingEntry = {
      anonId,
      realName: trimmed,
      department: dept,
      role: inferredRole,
      employmentStatus: inferredStatus ?? 'ACTIVE',
      exemptAreaCodes: options?.exemptAreaCodes ? [...options.exemptAreaCodes] : undefined,
      exemptNote: exemptNote?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    this.nameToEntry.set(compositeKey, entry);
    if (!this.nameToEntry.has(trimmed)) {
      this.nameToEntry.set(trimmed, entry);
    }
    this.anonToEntry.set(anonId, entry);
    return anonId;
  }

  /**
   * 동일 실명 후보 목록 조회 (동명이인 감지 및 로컬 PDF 본문 성명 매칭용)
   */
  findEntriesByRealName(realName: string): StaffMappingEntry[] {
    const clean = realName.trim();
    if (!clean) return [];
    return Array.from(this.anonToEntry.values()).filter((e) => e.realName === clean);
  }

  /**
   * 교직원 명부(CSV/줄바꿈 텍스트) 일괄 등록
   * 형식 예: "홍길동", "홍길동, 교원", "홍길동, 행정실, 육아휴직"
   */
  importRosterLines(rawText: string): { addedCount: number; totalCount: number } {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let addedCount = 0;

    for (const line of lines) {
      const cols = line
        .split(/[,\t|]/)
        .map((c) => c.trim().replace(/^["']|["']$/g, ''))
        .filter((c, i) => i === 0 ? Boolean(c) : true);
      const name = cols[0];
      if (!name || /^(성명|이름|교직원명|name)$/i.test(name)) continue;
      const dept = cols[1] || undefined;
      const note = cols[2] || undefined;
      const before = this.anonToEntry.size;
      this.getOrCreateAnonId(name, dept, note);
      if (this.anonToEntry.size > before) {
        addedCount += 1;
      }
    }

    return { addedCount, totalCount: this.anonToEntry.size };
  }

  /**
   * 파일명/경로에서 실명을 추출하고 익명 ID와 실명이 제거된 안전 파일명을 반환합니다.
   */
  registerFromFile(
    fileName: string,
    certId: string,
    relativePath?: string
  ): {
    staffAnonId: string;
    sanitizedFileName: string;
    extractedRealName: string;
    isAmbiguous: boolean;
    candidateAnonIds: string[];
  } {
    const realName = extractStaffNameFromFilePath(fileName, relativePath);
    const homonyms = this.findEntriesByRealName(realName);
    const staffAnonId = this.getOrCreateAnonId(realName);
    const ext = fileName.split('.').pop()?.toLowerCase() ?? 'jpg';
    const safeExt = ['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
    const compactAnon = staffAnonId.replace(/\s+/g, '');
    const sanitizedFileName = `${certId}_${compactAnon}.${safeExt}`;
    const isUnclassified = realName === '미분류 교직원';
    const isAmbiguous = isUnclassified || homonyms.length >= 2;
    const candidateAnonIds = homonyms.map((h) => h.anonId);
    return {
      staffAnonId,
      sanitizedFileName,
      extractedRealName: realName,
      isAmbiguous,
      candidateAnonIds,
    };
  }

  getEntry(anonId: string): StaffMappingEntry | undefined {
    return this.anonToEntry.get(anonId);
  }

  getRealName(anonId: string): string | undefined {
    return this.anonToEntry.get(anonId)?.realName;
  }

  getDisplayName(anonId: string, revealRealName: boolean): string {
    const entry = this.anonToEntry.get(anonId);
    if (!revealRealName) {
      return entry?.department ? `${anonId} · ${entry.department}` : anonId;
    }
    if (!entry) return anonId;
    const deptSuffix = entry.department ? `/${entry.department}` : '';
    return `${entry.realName}${deptSuffix} (${anonId})`;
  }

  getExportName(anonId: string, includeRealName: boolean): string {
    if (!includeRealName) return anonId;
    const entry = this.anonToEntry.get(anonId);
    if (!entry) return anonId;
    // 동명이인이 있을 때만 부서 병기
    const sameNameCount = Array.from(this.anonToEntry.values()).filter(
      (e) => e.realName === entry.realName
    ).length;
    if (sameNameCount > 1 && entry.department) {
      return `${entry.realName}(${entry.department})`;
    }
    return entry.realName;
  }

  private rebuildNameIndex(): void {
    this.nameToEntry.clear();
    for (const entry of this.anonToEntry.values()) {
      const compositeKey = this.buildCompositeKey(entry.realName, entry.department);
      this.nameToEntry.set(compositeKey, entry);
      if (!this.nameToEntry.has(entry.realName)) {
        this.nameToEntry.set(entry.realName, entry);
      }
    }
  }

  updateRealName(anonId: string, newRealName: string): void {
    this.updateStaffEntry(anonId, { realName: newRealName });
  }

  updateStaffEntry(
    anonId: string,
    patch: {
      realName?: string;
      department?: string;
      role?: StaffRole;
      employmentStatus?: StaffEmploymentStatus;
      exemptAreaCodes?: string[];
      exemptNote?: string;
    }
  ): void {
    const existing = this.anonToEntry.get(anonId);
    if (!existing) return;
    const nextDept =
      patch.department !== undefined ? patch.department.trim() || undefined : existing.department;
    const nextNote =
      patch.exemptNote !== undefined ? patch.exemptNote.trim() || undefined : existing.exemptNote;
    const updated: StaffMappingEntry = {
      ...existing,
      realName: patch.realName !== undefined ? patch.realName.trim() || existing.realName : existing.realName,
      department: nextDept,
      role:
        patch.role !== undefined
          ? patch.role
          : existing.role ?? inferStaffRoleFromDepartment(nextDept),
      employmentStatus:
        patch.employmentStatus !== undefined
          ? patch.employmentStatus
          : existing.employmentStatus ?? 'ACTIVE',
      exemptAreaCodes:
        patch.exemptAreaCodes !== undefined
          ? patch.exemptAreaCodes.length > 0
            ? [...patch.exemptAreaCodes]
            : undefined
          : existing.exemptAreaCodes,
      exemptNote: nextNote,
    };
    this.anonToEntry.set(anonId, updated);
    this.rebuildNameIndex();
  }

  removeStaffEntry(anonId: string): void {
    this.anonToEntry.delete(anonId);
    this.rebuildNameIndex();
  }

  getAllEntries(): StaffMappingEntry[] {
    return Array.from(this.anonToEntry.values()).sort((a, b) =>
      a.anonId.localeCompare(b.anonId, 'ko')
    );
  }

  getAllRealNames(): string[] {
    const unique = new Set<string>();
    for (const entry of this.anonToEntry.values()) {
      if (entry.realName && entry.realName !== '미분류 교직원') {
        unique.add(entry.realName);
      }
    }
    return Array.from(unique);
  }

  toSerializable(): StaffMappingEntry[] {
    return this.getAllEntries();
  }

  clear(): void {
    this.nameToEntry.clear();
    this.anonToEntry.clear();
    this.counter = 0;
  }
}

/**
 * Zero-PII 단언 가드: API 전송 직전 페이로드(텍스트/JSON)에
 * 등록된 교직원 실명이나 생년월일/주민번호 패턴이 포함되지 않았는지 검증합니다.
 */
export function assertZeroPiiPayload(
  payload: unknown,
  staffMap: LocalStaffMap
): { safe: boolean; leakedTokens: string[] } {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const leakedTokens: string[] = [];

  for (const realName of staffMap.getAllRealNames()) {
    if (realName.length >= 2 && serialized.includes(realName)) {
      leakedTokens.push(realName);
    }
  }

  // 주민등록번호 패턴 검출
  const rrnMatches = serialized.match(/\b\d{6}-[1-4]\d{6}\b/g);
  if (rrnMatches) {
    leakedTokens.push(...rrnMatches);
  }

  return {
    safe: leakedTokens.length === 0,
    leakedTokens,
  };
}
