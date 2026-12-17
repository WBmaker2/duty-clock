# ⏱️ DutyClock (`duty-clock`) — 법정의무교육·학생 안전교육(51차시) 이수증 일괄 OCR & 미이수 집계기 구현 계획서

> [!NOTE]
> **프로젝트 개요**: Google AI Studio 무료 API 키(BYOK)와 **`gemini-3.5-flash-lite`** 모델의 **다건 이수증 PDF/이미지 고속 배치 OCR, `Code Execution`(Zoom & Inspect 정밀 재판독 + 시수 이중 검산), `Structured Outputs`**를 결합하여, ① **교직원 법정의무교육 이수증 수십 장을 일괄 판독·집계**하고 ② **학생 안전교육 7대 표준안(51차시) 학급별 부족 시수를 자동 검출**하며, **교육청 보고용 집계표(`.hwpx`/CSV)와 미이수자 안내 멘트**까지 한 번에 완성하는 **Vite + React + TypeScript 기반 학교 행정 지원 웹앱**입니다.
>
> * **영어 프로젝트명**: `DutyClock`
> * **권장 프로젝트 폴더명**: `duty-clock`

> [!CAUTION]
> **교직원 이수증 개인정보 보호(Zero-PII) 설계 원칙**
> * 교직원 법정의무교육 이수증 PDF/이미지에는 **성명, 생년월일, 나이스 개인번호(소속·직급)**가 기재되어 있습니다.
> * 본 앱은 업로드 시 ① 파일명(`홍길동_아동학대.pdf`) 또는 교직원별 폴더(`홍길동/`)를 브라우저 로컬 `LocalStaffMap`에서만 **`교직원 01 ~ 60` 익명 ID**로 자동 매핑해 원본 파일명을 폐기하고, ② 이미지·PDF 상단 개인정보(생년월일·개인번호) 영역에 **로컬 Canvas 일괄 가림막**을 적용한 뒤에만 API로 전송합니다.
> * 최종 보고서 CSV/`.hwpx` 내보내기 시에만 브라우저 메모리 내부에서 원래 교직원 성명을 재결합합니다.

---

## 1. 기획 목표 및 현장 업무 해결 가치

* **대상 사용자**: 학교 안전교육 담당 교사(생활·안전부장), 교무기획·연수 담당 교사, 행정실 법정연수 취합 담당자
* **해결하는 현장 Pain Point**:
  1. **이수증 PDF 수십~수백 장 수작업 대조**: 매 학기·연말 교직원 30~80명이 제출하는 중앙교육연수원·시도교육연수원·에듀넷·외부기관 이수증(서식이 모두 다름)을 하나씩 열어 과정명·이수 시간(분/시간)·이수 연도를 엑셀에 옮겨 적는 반복 노동 해소.
  2. **학생 안전교육 7대 표준안(51차시) 누락 방지**: 학급별 안전교육 실적에서 7개 영역 중 단 1개 영역(예: 직업안전 2차시, 응급처치 2차시)이라도 법정 기준 시수에 미달하면 교육청 점검 지적 대상이 되므로, 부족 차시를 학급×영역 히트맵으로 즉시 시각화하고 보충 수업안을 제안.
  3. **미이수자 개별 독촉 안내 자동화**: 마감 전 미이수 교직원·시수 부족 학급별로 누락 영역과 남은 필요 시간만 깔끔하게 묶어 교내 메신저(쿨메신저/업무포털) 안내 문구로 1클릭 복사.

---

## 2. 시스템 아키텍처 및 기술 스택 (Vite + React + TypeScript)

```mermaid
flowchart TD
    subgraph Client["🖥️ duty-clock (Vite + React + TypeScript Zero-PII BYOK SPA)"]
        Preset["⚙️ 법정 기준 시수 프리셋<br/>Track A: 교직원 법정연수 8~12종<br/>Track B: 학생 안전교육 7대 영역 51차시 (유/초/중/고)"]
        Upload["📁 다건 업로드 & 로컬 익명 매핑<br/>이수증 PDF/이미지(폴더 업로드 지원) · 학급 실적 CSV/HWPX"]
        Mask["🛡️ 로컬 개인정보 가림막 & 압축 (Canvas)<br/>생년월일·개인번호 마스킹 · 1600px 리사이징 · 익명 ID 부여"]
        Verify["🧮 결정론적 시수 합산·검산기 (hoursAggregator.ts)<br/>분→시간 변환 · 유효 연도 판별 · 7대 영역 51차시 미달 판정"]
        Dash["📊 2-Track 통합 대시보드<br/>교직원×연수 매트릭스 · 학급×7대영역 히트맵 · 저신뢰 OCR 검수"]
        Export["📦 보고서 & 안내 출력 엔진<br/>교육청 보고용 집계표 .hwpx · 실명 재결합 CSV · 미이수자 안내 멘트"]
        DB[("💾 IndexedDB & localStorage<br/>API 키 · 배치 OCR 체크포인트 · 학교별 연수 기준 프리셋")]
    end

    subgraph Gemini["⚡ Gemini 3.5 Flash-Lite 2-Track OCR & 집계 파이프라인"]
        S1["Stage 1: 다건 이수증 고속 배치 OCR<br/>3~5장 인라인 배치(<2MB) · thinking: minimal<br/>과정명 · 법정영역 매핑 · 이수시간 · 이수일자 · 신뢰도 JSON"]
        S15["Stage 1.5 (선택): 저신뢰 이수증 정밀 재판독<br/>tools: code_execution (Zoom & Inspect)<br/>흐린 스캔본·기울어진 사진 자동 회전·확대"]
        S2["Stage 2: 실적 교차 검산 & 보충 교육안 생성<br/>tools: code_execution · thinking: medium<br/>부족 시수 검증 · 7대 영역 미달 학급용 보충 수업 추천"]
    end

    Preset --> S1
    Upload --> Mask -->|"익명·마스킹 이수증"| S1
    S1 -->|"체크포인트 저장"| DB
    S1 --> Verify
    Verify -.->|"LOW_CHECK 클릭 시"| S15 -.-> Verify
    Upload -->|"Track B 학급 CSV/HWPX"| Verify
    Verify --> S2 --> Dash --> Export
    Upload -.->|"로컬 실명 매핑표 (내보내기 시에만 결합)"| Export
```

### 핵심 기술 스택

| 영역 | 기술 / 라이브러리 | 선정 이유 |
| :--- | :--- | :--- |
| **프레임워크 / 빌드** | **Vite 6 + React 19 + TypeScript** | 폴더 업로드(`webkitdirectory`), 대규모 교직원×영역 매트릭스 UI, GitHub Pages 배포 |
| **스타일링** | **Tailwind CSS v4** + `lucide-react` | 이수 완료(초록)/진행중(노랑)/미이수(빨강) 히트맵 매트릭스 및 A4 인쇄 스타일 |
| **Gemini API 연동** | **`@google/genai` (최신 Interactions API)** | `gemini-3.5-flash-lite` 인라인 멀티 이미지·PDF, `code_execution` Zoom & 검산, `response_format` JSON |
| **전처리 / 파싱 / 저장** | **HTML5 Canvas** + **`pdfjs-dist`** + **`papaparse`** + **`idb`** | PDF 이수증 페이지 이미지화·로컬 개인정보 마스킹, 학급 CSV 파싱, 체크포인트 영속화 |
| **양방향 `.hwpx` / 스키마** | **`jszip`** + OWPML 파서/빌더 + **Zod** | 학급 안전교육 `.hwpx` 실적표 읽기(입력) + 교육청 보고용 집계표 `.hwpx` 생성(출력) |
| **테스트** | **Vitest** + **Playwright** | 7대 영역 51차시 합산, 분/시간 환산, 유효 연도 필터, Zero-PII 마스킹, HWPX 빌더 검증 |

---

## 3. 2-Track 법정 기준 시수 모델 & 결정론적 검산기

### 3.1. Track A — 교직원 법정의무교육 기본 프리셋 (사용자 편집 가능)

| 연수 코드 | 법정 의무교육 항목 | 기본 필수 시간 | 인정 주기 | 판별 키워드 매핑 예시 |
| :---: | :--- | :---: | :---: | :--- |
| `CHILD_ABUSE` | 아동학대 신고의무자 교육 | 1시간 | 매년 | 아동학대 예방, 신고의무자 |
| `WELFARE` | 긴급복지지원 신고의무자 교육 | 1시간 | 매년 | 긴급복지, 위기가구 |
| `DISABILITY` | 직장 내 장애인 인식개선 교육 | 1시간 | 매년 | 장애인식개선, 장애인권 |
| `VIOLENCE_4` | 4대 폭력(성희롱·성매매·성폭력·가정폭력) 예방 | 각 1시간 (총 4h) | 매년 | 폭력예방 통합, 성희롱, 성폭력 |
| `INTEGRITY` | 청렴·부패방지 및 이해충돌방지 교육 | 2시간 | 매년 | 청렴교육, 행동강령, 갑질예방 |
| `PRIVACY` | 개인정보보호 및 정보보안 교육 | 1시간 | 매년 | 개인정보, 정보보안 |
| `SCHOOL_VIOLENCE` | 학교폭력 예방교육 (교직원) | 1시간 | 매년 | 학교폭력, 어울림 |
| `CPR` | 응급처치 및 심폐소생술 교육 | 3시간 (실습 포함) | 매년 | 심폐소생술, 응급처치, AED |

### 3.2. Track B — 학생 안전교육 7대 표준안 (51차시) 기준 프리셋

| 영역 번호 | 7대 표준안 영역 | 초등 기준(예시) | 중·고 기준 | 커스텀 수정 |
| :---: | :--- | :---: | :---: | :---: |
| **1** | 생활안전 | 12차시 | 10차시 | 학교별 계획 반영 가능 |
| **2** | 교통안전 | 11차시 | 10차시 | 학교별 계획 반영 가능 |
| **3** | 폭력예방 및 신변보호 | 8차시 | 8차시 | 학교별 계획 반영 가능 |
| **4** | 약물 및 사이버중독 예방 | 10차시 | 10차시 | 학교별 계획 반영 가능 |
| **5** | 재난안전 | 6차시 | 6차시 | 학교별 계획 반영 가능 |
| **6** | 직업안전 | 2차시 | 3차시 | 학교별 계획 반영 가능 |
| **7** | 응급처치 | 2차시 | 4차시 | 학교별 계획 반영 가능 |
| **합계** | **총 법정 필수 시수** | **51차시** | **51차시** | **영역별 개별 충족 필수** |

> [!TIP]
> **결정론적 집계 규칙 (`hoursAggregator.ts`)**: AI OCR이 추출한 `durationMinutes`(예: `60분`, `1시간 30분` → `90분`)와 `completionDate`를 TypeScript 순수 함수가 ① **해당 학년도 유효 기간(`2026-03-01 ~ 2027-02-28` 또는 당해 연도 `01-01 ~ 12-31`) 여부 판별**, ② **동일 이수증 중복 제출(동일 발급번호/동일 과정·일자) 자동 제거**, ③ **영역별 필요 시수 대비 달성률·부족 시수 산출**을 100% 정확하게 수행합니다.

---

## 4. `gemini-3.5-flash-lite` 배치 OCR & 부족 시수 보충안 파이프라인

> [!IMPORTANT]
> **API 최적화 원칙**
> * **PDF/이미지 통일 전처리**: 이수증 PDF는 `pdfjs-dist`로 1페이지를 Canvas 렌더링(최대 1600px JPEG, 약 250 KB)하고 로컬 가림막을 적용해 **3~5장씩 인라인 배치(< 2 MB, 20 MB 제한 여유)**로 전송합니다.
> * **429 순차 폴백 & 체크포인트**: 교직원 60명 × 평균 4장 = 240장도 5장 배치(48회 요청, 2병렬, 429 시 순차 폴백) + `IndexedDB` 체크포인트 저장으로 중간에 끊겨도 이어서 처리합니다.
> * **구형 파라미터 제거**: `temperature`, `top_p`, `top_k`를 제거하고 `generation_config.thinking_level`만 단계별로 제어합니다.

### 4.1. 단계별 API 호출 시퀀스

```mermaid
sequenceDiagram
    autonumber
    actor Admin as 안전·연수 담당 교사
    participant App as duty-clock 앱 (Zero-PII)
    participant S1 as Stage 1: 이수증 배치 OCR<br/>(minimal + JSON)
    participant S15 as Stage 1.5: 저신뢰 확대 재판독<br/>(code_execution Zoom)
    participant S2 as Stage 2: 시수 검산 & 보충안<br/>(code_execution + medium)

    Admin->>App: Track A(이수증 폴더) 또는 Track B(학급 안전실적) 업로드
    App->>App: 파일명/폴더명 로컬 익명 매핑(교직원 01~60) + 생년월일/개인번호 마스킹
    loop 3~5장 이수증 배치 (최대 2병렬, 429 시 순차 폴백)
        App->>S1: 마스킹된 이수증 이미지 3~5장 + 법정영역 코드 목록
        S1-->>App: 과정명 · 매핑영역 · 이수분(min) · 이수일 · 발급번호 · 신뢰도 JSON
        App->>App: IndexedDB 체크포인트 저장 & 중복 이수증 필터링
    end
    opt 저신뢰(LOW_CHECK) 이수증 클릭 시
        Admin->>App: 흐린 이수증 [🔍 정밀 확대 재판독] 클릭
        App->>S15: 해당 이미지 + code_execution (회전·크롭·확대)
        S15-->>App: 재판독 결과 JSON
    end
    App->>App: hoursAggregator.ts 결정론적 합산 (미이수 교직원 · 부족 학급 도출)
    App->>S2: 학급×7대영역 부족 시수 JSON + code_execution 검산
    S2-->>App: 부족 영역별 추천 보충 수업안(차시별 주제·활동) JSON
    App-->>Admin: 통합 매트릭스 대시보드 & 보고서(.hwpx/CSV) · 미이수 안내 멘트 활성화
```

### 4.2. 핵심 Interactions API 요청 코드 스니펫

```typescript
// Stage 1: 이수증 4장 고속 배치 OCR 및 법정 영역 자동 분류 (thinking_level: minimal)
const stage1Response = await ai.interactions.create({
  model: "gemini-3.5-flash-lite",
  input: [
    {
      type: "text",
      text: `아래 ${batch.length}장의 교직원 연수 이수증 이미지(${batch.map((b) => b.certId).join(", ")})를 판독해 JSON으로 추출해줘.
각 이수증별 필수 추출 항목:
- courseTitle: 이수증에 적힌 정확한 과정명
- matchedCategoryCodes: 아래 법정의무교육 코드 중 해당하는 코드 배열 (통합 연수인 경우 복수 매핑 가능, 해당 없으면 ["OTHER"])
  코드 목록: ${JSON.stringify(activeCategoryPresets)}
- durationMinutes: 총 이수 시간(분 단위 정수, 예: 1시간=60, 2시간 30분=150)
- completionDate: 이수 완료일 (YYYY-MM-DD)
- certificateNo: 발급번호/이수번호 (중복 제출 판별용, 없으면 null)
- issuer: 발급기관명
- ocrConfidence: "HIGH" | "MEDIUM" | "LOW_CHECK_NEEDED" (글자가 흐리거나 이수시간 불명확 시 반드시 LOW_CHECK_NEEDED)`,
    },
    ...batch.flatMap((item) => [
      { type: "text" as const, text: `[${item.certId} / 소유자: ${item.staffAnonId}]` },
      {
        type: "image" as const,
        data: item.maskedBase64Jpeg,
        mime_type: "image/jpeg" as const,
      },
    ]),
  ],
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: certOcrBatchJsonSchema,
  },
  generation_config: { thinking_level: "minimal" },
});
```

---

## 5. 출력 엔진 설계 (교육청 보고용 `.hwpx` · CSV · 미이수 안내 멘트)

* **교육청 보고용 집계표 `.hwpx` (`dutyReportHwpxBuilder.ts`)**:
  * `JSZip` + `mimetype` 무압축(`STORE`) 최우선 기록, A4 가로/세로 공문 여백, XML 특수문자 이스케이프 준수.
  * **Track A 보고서**: 학교 전체 법정의무교육 이수율 요약 표(`<hp:tbl>`) + 영역별 이수 현황 표 + (옵션: 로컬 실명 재결합) 교직원별 이수 매트릭스 표.
  * **Track B 보고서**: 전 학년 안전교육 7대 표준안(51차시) 학급별 이수 실적표(`<hp:tbl>`) + 미달 학급 보충 계획 표.
* **미이수자·부족 학급 안내 멘트 생성기**:
  * 예: *"[법정의무교육 안내] ○○○ 선생님, 현재 2026학년도 필수 연수 중 ① 청렴교육(1시간 부족), ② 장애인식개선교육(미이수)이 확인됩니다. 12월 20일까지 이수증을 제출해 주시기 바랍니다."* — 개인별·학급별 원클릭 복사 및 일괄 텍스트 내보내기.

---

## 6. UI/UX 화면 구성 명세 및 프로젝트 디렉토리 구조 (`duty-clock/`)

### 화면 레이아웃
* **상단 Track 전환 탭**: `[👩‍🏫 Track A: 교직원 법정의무교육]` ↔ `[🚸 Track B: 학생 안전교육 51차시]` + 전체 달성률 KPI 게이지 + `[📥 교육청 보고서 .hwpx]` · `[📊 CSV]`
* **Track A 화면**: ① 이수증 업로드 & 로컬 개인정보 마스킹 바 → ② 저신뢰 OCR(`LOW_CHECK_NEEDED`) 검수 카드(원본 이수증 ↔ 판독 값 대조 + `[🔍 정밀 확대 재판독]`) → ③ **교직원 × 법정영역 이수 매트릭스**(미이수 빨간 셀 필터 + `[💬 미이수자 안내 복사]`)
* **Track B 화면**: ① 학급별 실적 CSV/`.hwpx` 업로드 → ② **학급 × 7대 영역 51차시 히트맵**(부족 시수 `-2h` 붉은 배지) → ③ 부족 영역별 추천 보충 수업 카드

### 프로젝트 디렉토리 구조

```text
duty-clock/
├── index.html
├── package.json                        # react, vite, tailwindcss, @google/genai, zod, jszip, pdfjs-dist, papaparse, idb, lucide-react, vitest
├── vite.config.ts
├── tsconfig.json
└── src/
    ├── main.tsx
    ├── App.tsx                         # 2-Track 통합 레이아웃 및 기준 프리셋 관리
    ├── types/
    │   └── dutyClock.ts                # LegalTrainingPreset, SafetyArea7Preset, ParsedCertificate, StaffComplianceRow, ClassSafetyRow
    ├── constants/
    │   ├── legalTrainingPresets.ts     # 교직원 법정의무교육 8종 기본 프리셋
    │   └── safety51Presets.ts          # 학생 안전교육 7대 표준안 51차시 학교급별 프리셋
    ├── schemas/
    │   └── dutySchemas.ts              # Stage 1·1.5·2 JSON Schema & Zod 검증기
    ├── services/
    │   ├── privacy/
    │   │   ├── staffAnonymizer.ts      # 파일명·폴더명 기반 교직원 실명 → 익명 ID 로컬 매핑
    │   │   └── certCanvasMasker.ts     # PDF 페이지 렌더링 + 생년월일/개인번호 로컬 Canvas 마스킹 & 1600px 압축
    │   ├── aggregator/
    │   │   ├── hoursAggregator.ts      # 유효 연도 필터, 중복 이수증 제거, 분→시간 합산, 51차시 부족 판정
    │   │   └── reminderBuilder.ts      # 미이수 교직원·부족 학급별 메신저 안내 멘트 생성기
    │   ├── parsers/
    │   │   ├── classCsvParser.ts       # 학급 안전실적 CSV 파서 (papaparse)
    │   │   └── hwpxTableExtractor.ts   # 안전교육 실적 .hwpx 표 텍스트 추출기
    │   ├── gemini/
    │   │   ├── geminiClient.ts         # @google/genai 래퍼, 429 순차 폴백
    │   │   ├── certOcrBatchQueue.ts    # 3~5장 배치 OCR 큐 + IndexedDB 체크포인트 이어하기
    │   │   └── supplementRecommender.ts # Stage 1.5 Zoom 재판독 & Stage 2 부족 영역 보충 수업안
    │   ├── hwpx/
    │   │   ├── dutyReportHwpxBuilder.ts # 교육청 보고용 집계표 .hwpx 빌더 (mimetype STORE)
    │   │   ├── xmlEscape.ts
    │   │   └── templates/              # containerXml.ts, contentHpf.ts, headerXml.ts, trackASectionXml.ts, trackBSectionXml.ts
    │   └── storage/
    │       └── dutyDb.ts               # IndexedDB 체크포인트 · 학교별 커스텀 시수 프리셋
    ├── hooks/
    │   ├── useCertOcrQueue.ts
    │   └── useSafety51Tracker.ts
    ├── components/
    │   ├── TrackSwitcherHeader.tsx
    │   ├── staff/
    │   │   ├── CertUploadAndMaskPanel.tsx # 폴더/다건 업로드 + 로컬 개인정보 마스킹
    │   │   ├── LowConfidenceReviewModal.tsx # 저신뢰 이수증 원본 대조 & Zoom 재판독
    │   │   └── StaffComplianceMatrix.tsx  # 교직원×법정영역 달성 매트릭스 + 안내 멘트 복사
    │   └── safety/
    │       ├── Safety51Heatmap.tsx        # 학급×7대영역 51차시 히트맵
    │       └── SupplementLessonDrawer.tsx # 부족 영역 보충 수업안 추천 드로어
    └── __tests__/
        ├── hoursAggregator.test.ts     # 분→시간 합산, 중복 발급번호 제거, 유효 연도, 51차시 미달 판정 테스트
        ├── staffAnonymizer.test.ts     # 파일명/폴더명 실명 제거 및 API 페이로드 Zero-PII 단언 테스트
        └── dutyReportHwpxBuilder.test.ts # .hwpx ZIP 구조(mimetype STORE) 및 XML 유효성 테스트
```

---

## 7. 단계별 개발 로드맵 및 검증 체크리스트

```mermaid
flowchart LR
    P1["Phase 1<br/>법정·51차시 프리셋 &<br/>익명화·결정론적 집계기"] --> P2["Phase 2<br/>PDF 렌더링 · 마스킹 &<br/>Stage 1 배치 OCR 큐"]
    P2 --> P3["Phase 3<br/>Track A 매트릭스 &<br/>Track B 51차시 히트맵"]
    P3 --> P4["Phase 4<br/>Stage 1.5 Zoom · 보충안 &<br/>보고서 .hwpx/CSV"]
    P4 --> P5["Phase 5<br/>Vitest/Playwright 검증 &<br/>배포"]
```

* **자동화 검증 (`npx vitest run` / Playwright)**:
  * `hoursAggregator`: 4대 폭력 통합 연수 1장(240분)이 4개 세부 영역에 정확히 반영되고, 작년 이수증(`2025-11-10`)은 올해 실적에서 자동 제외되며, 중복 발급번호가 1회만 집계되는지 검증.
  * `safety51`: 총합은 52차시이나 `직업안전`만 1차시(기준 2차시)인 학급을 정확히 **"미달(직업안전 -1차시)"**로 판정하는지 검증.
  * `dutyReportHwpxBuilder`: `mimetype` 무압축 최우선 배치 및 매트릭스 표 열 너비 정합성 검증.
* **수동 실사용 검증**: 서로 다른 연수원 양식(중앙교육연수원, 시도교육연수원, 외부기관)의 가상 이수증 PDF/이미지 20장과 학급별 51차시 실적 CSV를 투입해 ① OCR 정확도 및 저신뢰 필터 동작, ② 미이수 교직원 안내 멘트 정확도, ③ 한컴 한글에서 교육청 보고용 `.hwpx` 집계표 정상 열림 여부를 확인.
