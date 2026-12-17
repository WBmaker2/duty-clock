import { z } from 'zod';

export const OcrConfidenceSchema = z.enum(['HIGH', 'MEDIUM', 'LOW_CHECK_NEEDED']);

export const ParsedCertificateItemSchema = z.object({
  certId: z.string().min(1),
  staffAnonId: z.string().min(1),
  courseTitle: z.string().min(1),
  matchedCategoryCodes: z.array(z.string()).default(['OTHER']),
  durationMinutes: z.number().int().min(0).max(10000),
  detectedSubAreas: z.array(z.string()).optional(),
  completionDate: z.string().default(''),
  certificateNo: z.string().nullable().default(null),
  issuer: z.string().default('미상'),
  ocrConfidence: OcrConfidenceSchema,
  ocrNote: z.string().optional(),
});

export const CertOcrBatchResponseSchema = z.object({
  certificates: z.array(ParsedCertificateItemSchema),
});

export const SingleZoomReverifyResponseSchema = z.object({
  certificate: ParsedCertificateItemSchema,
  zoomInspectionSummary: z.string().optional(),
});

export const SafetyArea7CodeSchema = z.enum([
  'LIFE',
  'TRAFFIC',
  'VIOLENCE',
  'DRUG_CYBER',
  'DISASTER',
  'OCCUPATION',
  'FIRST_AID',
]);

export const SupplementLessonItemSchema = z.object({
  sessionNo: z.number().int().min(1),
  title: z.string().min(1),
  learningObjective: z.string().min(1),
  mainActivity: z.string().min(1),
  materials: z.string().default('학교안전정보센터 영상 및 활동지'),
  durationMinutes: z.number().int().min(20).max(120).default(40),
  referenceResource: z.string().optional(),
});

export const SupplementRecommendationSchema = z.object({
  areaCode: SafetyArea7CodeSchema,
  areaName: z.string().min(1),
  targetClasses: z.array(z.string()),
  neededHours: z.number().min(1),
  lessons: z.array(SupplementLessonItemSchema),
  verificationNote: z.string().optional(),
});

export const TrackBVerificationResponseSchema = z.object({
  verificationSummary: z.string().min(1),
  deficitClassCountVerified: z.number().int().min(0),
  recommendations: z.array(SupplementRecommendationSchema),
});

/**
 * JSON Schema for Stage 1 Batch OCR (`response_format.schema`)
 */
export const certOcrBatchJsonSchema = {
  type: 'object',
  properties: {
    certificates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          certId: { type: 'string' },
          staffAnonId: { type: 'string' },
          courseTitle: { type: 'string' },
          matchedCategoryCodes: {
            type: 'array',
            items: { type: 'string' },
          },
          durationMinutes: { type: 'integer' },
          detectedSubAreas: {
            type: 'array',
            items: { type: 'string' },
            description:
              '4대 폭력 세부 영역 해당 시: VIOLENCE_HARASSMENT, VIOLENCE_PROSTITUTION, VIOLENCE_SEXUAL, VIOLENCE_DOMESTIC',
          },
          completionDate: { type: 'string', description: 'YYYY-MM-DD 형식' },
          certificateNo: { type: ['string', 'null'] },
          issuer: { type: 'string' },
          ocrConfidence: {
            type: 'string',
            enum: ['HIGH', 'MEDIUM', 'LOW_CHECK_NEEDED'],
          },
          ocrNote: { type: 'string' },
        },
        required: [
          'certId',
          'staffAnonId',
          'courseTitle',
          'matchedCategoryCodes',
          'durationMinutes',
          'completionDate',
          'certificateNo',
          'issuer',
          'ocrConfidence',
        ],
      },
    },
  },
  required: ['certificates'],
} as const;

/**
 * JSON Schema for Stage 1.5 Zoom & Inspect Re-verification
 */
export const singleZoomReverifyJsonSchema = {
  type: 'object',
  properties: {
    certificate: certOcrBatchJsonSchema.properties.certificates.items,
    zoomInspectionSummary: { type: 'string' },
  },
  required: ['certificate'],
} as const;

/**
 * JSON Schema for Stage 2 Track B Verification & Supplement Lesson Plans
 */
export const trackBVerificationJsonSchema = {
  type: 'object',
  properties: {
    verificationSummary: { type: 'string' },
    deficitClassCountVerified: { type: 'integer' },
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          areaCode: {
            type: 'string',
            enum: [
              'LIFE',
              'TRAFFIC',
              'VIOLENCE',
              'DRUG_CYBER',
              'DISASTER',
              'OCCUPATION',
              'FIRST_AID',
            ],
          },
          areaName: { type: 'string' },
          targetClasses: { type: 'array', items: { type: 'string' } },
          neededHours: { type: 'integer' },
          verificationNote: { type: 'string' },
          lessons: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                sessionNo: { type: 'integer' },
                title: { type: 'string' },
                learningObjective: { type: 'string' },
                mainActivity: { type: 'string' },
                materials: { type: 'string' },
                durationMinutes: { type: 'integer' },
                referenceResource: { type: 'string' },
              },
              required: [
                'sessionNo',
                'title',
                'learningObjective',
                'mainActivity',
                'materials',
                'durationMinutes',
              ],
            },
          },
        },
        required: ['areaCode', 'areaName', 'targetClasses', 'neededHours', 'lessons'],
      },
    },
  },
  required: ['verificationSummary', 'deficitClassCountVerified', 'recommendations'],
} as const;
