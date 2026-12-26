export type TrackType = 'trackA' | 'trackB';

export type SchoolLevel = 'kindergarten' | 'elementary' | 'middle' | 'high';

export type AcademicPeriodMode = 'academic_year' | 'calendar_year';

export type OcrConfidence = 'HIGH' | 'MEDIUM' | 'LOW_CHECK_NEEDED';

export type CellStatus = 'COMPLETED' | 'IN_PROGRESS' | 'MISSING' | 'EXEMPT';

export type StaffRole = 'TEACHER' | 'ADMIN' | 'PUBLIC_STAFF' | 'CONTRACT' | 'OTHER';

export type StaffEmploymentStatus = 'ACTIVE' | 'EXEMPT_ALL';

export type ApiKeyStorageMode = 'local' | 'session';

export type TrainingCycle = 'ANNUAL' | 'BIENNIAL' | 'TRIENNIAL';

export type TrackBPaceMode = 'final_100' | 'mid_75' | 'semester1_50';

export type MaskPresetId =
  | 'standard_top'
  | 'neti_portrait'
  | 'edu_portrait'
  | 'cpr_landscape'
  | 'top_and_center'
  | 'custom';

export interface MaskRegion {
  id: string;
  label: string;
  /** Normalized 0..1 coordinates relative to image width/height */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LegalTrainingPreset {
  code: string;
  name: string;
  shortName: string;
  requiredHours: number;
  requiredMinutes: number;
  cycle: TrainingCycle;
  keywords: string[];
  subAreas?: string[];
  /** Empty or undefined = all staff; otherwise only listed roles are counted */
  applicableRoles?: StaffRole[];
  enabled: boolean;
  isCustom?: boolean;
}

export type SafetyArea7Code =
  | 'LIFE'
  | 'TRAFFIC'
  | 'VIOLENCE'
  | 'DRUG_CYBER'
  | 'DISASTER'
  | 'OCCUPATION'
  | 'FIRST_AID';

export interface SafetyArea7Preset {
  areaNo: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  code: SafetyArea7Code;
  name: string;
  shortName: string;
  requiredHours: number;
  keywords: string[];
}

export interface StaffMappingEntry {
  anonId: string;
  realName: string;
  department?: string;
  role?: StaffRole;
  employmentStatus?: StaffEmploymentStatus;
  /** Category codes exempted individually (e.g. half-year reinstatement) */
  exemptAreaCodes?: string[];
  exemptNote?: string;
  createdAt: string;
}

export interface UploadedCertItem {
  certId: string;
  staffAnonId: string;
  /** Sanitized filename containing no real staff name */
  sanitizedFileName: string;
  /** Masked JPEG base64 (hydrated on-demand from IndexedDB certBlobs when omitted) */
  maskedBase64Jpeg: string;
  /** Preview URL (may be blob: URL in memory or data: URL) */
  previewDataUrl: string;
  /** Original unmasked preview (local browser memory/IndexedDB only, never sent to API) for re-masking */
  originalDataUrl?: string;
  /** Whether encrypted/binary blobs are stored separately in IndexedDB v2 certBlobs */
  hasMaskedBlob?: boolean;
  hasOriginalBlob?: boolean;
  /** True when PDF text coordinate smart redaction was applied */
  autoSmartMasked?: boolean;
  /** Locally extracted & PII-scrubbed PDF text layer if available */
  sanitizedPdfText?: string;
  /** True when owner was ambiguous (homonym or no name found) and needs quick assignment */
  needsOwnerAssignment?: boolean;
  ownerCandidates?: string[];
  sourceType: 'pdf' | 'image';
  pageNumber?: number;
  totalPages?: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  maskRegionsApplied: MaskRegion[];
  status: 'pending' | 'processing' | 'done' | 'error';
  errorMessage?: string;
  uploadedAt: string;
}

export interface ParsedCertificate {
  certId: string;
  staffAnonId: string;
  courseTitle: string;
  matchedCategoryCodes: string[];
  durationMinutes: number;
  /** Optional explicit per-category minute split for non-uniform integrated certificates */
  areaMinutesBreakdown?: Record<string, number>;
  /** Detected 4대 폭력 sub-area tags (e.g. VIOLENCE_HARASSMENT) for strict sub-area tracking */
  detectedSubAreas?: string[];
  completionDate: string; // YYYY-MM-DD
  certificateNo: string | null;
  issuer: string;
  ocrConfidence: OcrConfidence;
  ocrNote?: string;
  manuallyVerified?: boolean;
  zoomReverified?: boolean;
  /** Source of record: Gemini OCR, local zero-cost PDF text parser, NEIS excel, group training, or manual entry */
  recordSource?: 'ocr' | 'local_pdf_text' | 'group_training' | 'neis_excel' | 'manual';
  /** Carried over from a previous academic year due to BIENNIAL/TRIENNIAL cycle */
  carriedOverFromYear?: number;
  /** Manual override to include an otherwise excluded (duplicate/out-of-period) certificate */
  forceInclude?: boolean;
}

export interface ValidatedCertificate extends ParsedCertificate {
  isValid: boolean;
  excludedReason: 'OUT_OF_PERIOD' | 'DUPLICATE' | 'INVALID_DATE' | null;
  duplicateOfCertId?: string;
}

export interface StaffAreaProgress {
  code: string;
  name: string;
  shortName: string;
  completedMinutes: number;
  requiredMinutes: number;
  deficitMinutes: number;
  status: CellStatus;
  certificateIds: string[];
  subAreasFulfilled?: number;
  subAreasTotal?: number;
}

export interface StaffComplianceRow {
  staffAnonId: string;
  areaMap: Record<string, StaffAreaProgress>;
  completedCount: number;
  totalRequiredAreas: number;
  completionRate: number;
  missingAreaCodes: string[];
  inProgressAreaCodes: string[];
  totalDeficitMinutes: number;
  isFullyCompliant: boolean;
  isExemptAll?: boolean;
  exemptAreaCount?: number;
  certificateCount: number;
}

export interface TrackAAggregationSummary {
  rows: StaffComplianceRow[];
  validatedCertificates: ValidatedCertificate[];
  excludedCount: number;
  duplicateCount: number;
  outOfPeriodCount: number;
  totalStaffCount: number;
  exemptAllStaffCount?: number;
  fullyCompliantStaffCount: number;
  overallCompletionRate: number;
  lowConfidenceCount: number;
  areaStats: Record<
    string,
    {
      code: string;
      name: string;
      targetStaff?: number;
      completedStaff: number;
      inProgressStaff: number;
      missingStaff: number;
      exemptStaff?: number;
      completionRate: number;
    }
  >;
}

export interface ClassSafetyInput {
  classId: string;
  grade: number;
  classNo: number;
  hoursByArea: Record<SafetyArea7Code, number>;
}

export interface ClassSafetyAreaStatus {
  code: SafetyArea7Code;
  areaNo: number;
  name: string;
  shortName: string;
  completedHours: number;
  requiredHours: number;
  deficitHours: number;
  status: CellStatus;
}

export interface ClassSafetyRow {
  classId: string;
  grade: number;
  classNo: number;
  totalCompletedHours: number;
  totalRequiredHours: number;
  /** Sum of area-by-area deficits (cannot be offset by surplus in another area) */
  totalDeficitHours: number;
  areas: Record<SafetyArea7Code, ClassSafetyAreaStatus>;
  deficitAreaCodes: SafetyArea7Code[];
  isCompliant: boolean;
  completionRate: number;
}

export interface TrackBAggregationSummary {
  rows: ClassSafetyRow[];
  totalClassCount: number;
  compliantClassCount: number;
  deficitClassCount: number;
  overallComplianceRate: number;
  areaDeficitSummary: Record<
    SafetyArea7Code,
    {
      code: SafetyArea7Code;
      name: string;
      shortName: string;
      requiredHours: number;
      deficitClassCount: number;
      maxDeficitHours: number;
      averageCompletedHours: number;
    }
  >;
}

export interface SupplementLessonItem {
  sessionNo: number;
  title: string;
  learningObjective: string;
  mainActivity: string;
  materials: string;
  durationMinutes: number;
  referenceResource?: string;
}

export interface SupplementRecommendation {
  areaCode: SafetyArea7Code;
  areaName: string;
  targetClasses: string[];
  neededHours: number;
  lessons: SupplementLessonItem[];
  verificationNote?: string;
}

export interface TrackBVerificationResult {
  verifiedAt: string;
  verificationSummary: string;
  deficitClassCountVerified: number;
  recommendations: SupplementRecommendation[];
}

export interface AcademicPeriodConfig {
  schoolName: string;
  year: number;
  mode: AcademicPeriodMode;
  deadlineDate: string; // YYYY-MM-DD (used in reminder messages)
  includeApprovalBox?: boolean;
}

export interface SafetyTrainingEvent {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  targetGrade: number | 'ALL';
  targetClassIds: string[];
  areaCode: SafetyArea7Code;
  hours: number;
  memo?: string;
  createdAt: string;
}

export type GradeHourOverrides = Record<number, Partial<Record<SafetyArea7Code, number>>>;

export interface ReminderTemplateConfig {
  politeStaffTemplate: string;
  urgentStaffTemplate: string;
  politeClassTemplate: string;
  urgentClassTemplate: string;
}
