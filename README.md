# T-Log — Every Journey Becomes a Story

> 휴대폰 사진을 불러오는 순간, 나의 여행 역사가 자동으로 만들어지는 **로컬 우선(Local-first) 평생 여행 아카이브**.
> 저장소: `onenieks-maker/TRAVEL-LOG` · 배포: **https://onenieks-maker.github.io/TRAVEL-LOG/** · 미러: https://onenieks-maker.github.io/JuGu/t-log/

브랜드명은 **T-Log** (부제 `Every Journey Becomes a Story`)이며, 기존 `tmp/JuGu/`·`HEROES`·`SUVIOL`과 코드·저장소가 완전히 분리된 독립 프로젝트입니다.

---

## 1. 핵심 원칙

- **실제 작동하는 기능만**: 목업·가짜 데이터 없이 IndexedDB에 실제 사진 원본 Blob과 메타데이터를 저장합니다.
- **로컬 우선**: 사진 원본·여행·일정·경비·메모·여권·스토리 전부 이 기기의 IndexedDB(`tlog-db`)에만 저장됩니다. 서버 전송은 없습니다.
- **localStorage에는 설정만**: `tlog.settings.v1` (AI 프록시 URL, 소유자 이름, 여권 표시 정보)만 저장합니다.
- **프런트엔드 API 키 0건**: AI 연동은 서버리스 프록시 URL만 설정하며, 키는 서버 환경변수에만 둡니다. 서버가 없어도 실제 여행 데이터 기반 **로컬 에디토리얼 스토리**가 정상 동작합니다.
- **자동 분류는 추천**: AUTO DISCOVERY는 여행 후보만 제안하고, 사용자가 **확인·수정·승인**한 경우에만 앨범을 만듭니다.

## 2. 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| 프런트엔드 | React 18 + TypeScript + Vite (`base: '/TRAVEL-LOG/'`) |
| 라우팅 | React Router HashRouter + `404.html` SPA 폴백 (GitHub Pages 프로젝트 경로 대응) |
| 저장 | IndexedDB (Dexie) — `photos, trips, itinerary, expenses, notes, places, discoveries, stories, kv` |
| 사진 엔진 | 로컬 번들 `exifr` + **자체 TIFF/EXIF/GPS 파서(`src/lib/exifTiff.ts`)** — 빅엔디안(MM)·리틀엔디안(II), GPS IFD/RATIONAL 분수, HEIC/AXIF Exif 아이템, XMP-only GPS·0/0 마스킹 감지. 촬영일은 `DateTimeOriginal → DateTimeDigitized → ModifyDate → 파일명 날짜 → 파일 수정일` 순 폴백(어느 출처인지 UI에 표기). `heic2any`(HEIC → JPEG 변환, 실패 시 안전 폴백), Canvas/OffscreenCanvas 썸네일, SHA-256 중복 탐지. **EXIF는 썸네일·변환보다 먼저 읽어, 뒤 단계가 느려도 GPS·촬영일을 잃지 않음** |
| 지도 | Leaflet + `world-atlas` GeoJSON(오프라인 국가 윤곽·격자, 타일 실패 시 자동 폴백) + **온라인 타일(Esri World Street Map, HTTPS·CORS·API 키 없음)**. 오프라인 모드(픽클 미니앱 패키지 `<meta name="tlog-offline">`)에서는 외부 타일을 아예 요청하지 않음 |
| 위치·지명 | **역지오코딩**(BigDataCloud `reverse-geocode-client` 한국어 행정구역 → 실패 시 Nominatim) + **장소 검색**(Nominatim, 실패/오프라인 시 번들 도시 목록 폴백) + 오프라인 국가/도시/국내 17개 시·도 권역 폴백. **지도 클릭·장소 검색으로 위치 직접 지정** 가능(가져오기 미리보기·사진 상세·일괄 지정) |
| 백업 | JSON / JSZip ZIP(사진 원본 Blob + 썸네일 + `backup.json` 매니페스트) |
| 차트 | 자체 SVG/CSS 차트 (도넛·바) |
| 폰트 | `@fontsource` 번들 (Playfair Display · Cormorant Garamond, 라틴 세리프) + 한글은 기기 시스템 폰트(Apple SD Gothic Neo · Noto Sans KR · Malgun Gothic) — 외부 폰트 요청 없음 |
| 배포 | GitHub Actions → GitHub Pages |

## 3. 화면 및 기능

### P0 (최초 출시 필수)
- **HOME 대시보드** — 최근 여행 히어로, 방문 국가·여행 횟수·방문 도시·누적 거리·사진 수, 최근/다음 여행, 연도별 여행 통계
- **MY WORLD** — Leaflet 세계 지도. 방문 국가는 국가별 밝은 컬러, 방문 예정 국가는 주황 점선, 도시 마커 클릭 시 연결된 여행 앨범 링크. 국가 목록 클릭 시 지도 포커스
- **MY TIMELINE** — 연도별 연대기(예정 여행 포함), 대표 사진·기간·국가/도시·사진 수·이동 거리
- **PHOTO IMPORT** — **📷 사진 · ZIP 한 번에 선택**(`multiple accept="*/*"`) 단일 버튼·드래그앤드롭, `.zip` 선택 시 `jszip`으로 브라우저 안에서 자동 압축 해제(`.jpg/.jpeg/.png/.heic/.heif/.webp` 원본 바이트 그대로 추출, `__MACOSX`·숨김파일·폴더·비이미지 제외, T-Log 백업 ZIP은 `backup.json` 매니페스트로 구분해 BACKUP & RESTORE로 안내, 해제 진행률 표시), EXIF 날짜·GPS 추출, HEIC 변환/폴백, EXIF 없는 사진 수동 날짜·위치 입력(사진별/일괄), SHA-256 중복 탐지(선택 내 중복·기존 저장분), 1,000장 이상 대량 배치 처리, 저장 공간 부족 경고, 가져오기 전 미리보기에서 카드 **🗑️ 빼기**·상단 **전체 비우기**
- **AUTO DISCOVERY** — 날짜 간격(2일 이상 공백) + GPS 거리 클러스터링(거주지 추정 후 80km 이상 또는 다른 국가) + 일상 사진 제외 + 오프라인 국가·도시 추정. 후보 카드에서 **수정 후 승인 / 바로 승인 / 취소**, 승인 시 앨범·장소·지도·타임라인 자동 연결
- **TRIP ALBUM** — 여행 카드 그리드 + 미분류 사진 모음(사진별 여행 배정·날짜·위치·설명 편집, 카드 **🗑️** 단건 삭제, **☑️ 선택 삭제** 모드로 여러 장 톡톡 선택 후 한 번에 삭제)
- **TRIP DETAIL** — 대표 사진·갤러리(카드 **🗑️** 단건 삭제, **☑️ 선택 삭제** 멀티 선택, 라이트박스에서 캡션·날짜·위치·여행 이동·대표 지정·삭제, 여행 사진은 **앨범에서 빼기(미분류)** / **완전 삭제** 구분, 대표 사진 삭제 시 남은 사진으로 자동 보정), 장소 지도(GPS 사진에서 장소 후보 자동 생성), 일정(DAY별), 숙소/항공 메모, 경비, 메모, AI 여행기 탭, 포토북
- **BACKUP & RESTORE** — JSON 메타데이터 백업 / ZIP(사진 원본 포함) 백업, **검증 통과 전 복원 불가**, 잘못된 JSON·ZIP 사전 검증(기존 데이터 무손상), 복원 전 현재 데이터 JSON 백업 안내, 전체 교체/병합 모드, 저장 공간(`navigator.storage.estimate`)·영구 저장 권한 요청, 삭제 전 확인(체크박스 필수) 

### P1 (차별화)
- **AI TRAVEL STORY** — 5종(전체 요약·날짜별 기록·가족 여행 이야기·감성 에세이·SNS 후기). 생성 전 **전송 동의 모달** 필수. 프런트엔드 API 키 0건. 서버리스 프록시 URL 설정 시 해당 서버로 동의한 항목만 전송(사진 원본·GPS 좌표 미전송), 서버 오류·미연결 시 오류 안내 후 **로컬 대체 생성**. 서버 미설정 시 기기 안 로컬 에디토리얼 엔진이 실제 데이터로 작성. 스토리 자동 저장·복사·삭제
- **EXPENSE** — 여행별 경비 CRUD, 7개 분류 도넛 차트, 외화 + 원화 환산, 예산 사용률
- **STATS** — 방문 국가·여행·도시·누적 거리·경비, 연도별 여행/지출/사진 차트, 국가 랭킹, 대륙 분포

### P2 (확장)
- **PASSPORT** — 디지털 여행 여권(소유자·번호·발급일 편집), 여행별 스탬프, 방문 국가 배지 14종(진행률 포함)
- **NEXT JOURNEY** — 다가올 여행 D-day, 예산 목표, 준비물 체크리스트(기본 9종 템플릿·추가·완료), 숙소/항공 메모, 다녀온 여행으로 전환
- **포토북 PDF/인쇄** — A4 가로 표지·프롤로그·갤러리(1~4장 레이아웃)·일정·메모·엔딩 페이지, `window.print()`(인쇄 대화상자에서 PDF 저장), 전용 `@media print` 스타일

## 4. 로컬 실행

```bash
npm install
npm run dev        # 개발 서버 (http://localhost:5173/TRAVEL-LOG/)
npm run build      # tsc -b && vite build → dist/
npm run preview    # http://localhost:4173/TRAVEL-LOG/
```

## 5. GitHub Pages 배포

- 배포 주소: **https://onenieks-maker.github.io/TRAVEL-LOG/**
- `main` = 소스 코드, `gh-pages` = 빌드 산출물(`dist/`) 브랜치. 저장소 Settings → Pages → Source는 **Deploy from a branch → gh-pages / (root)**.
- 빌드·배포: `npm run build` 후 `dist/`를 `gh-pages` 브랜치에 푸시하면 GitHub Pages가 자동으로 게시합니다.
- GitHub Actions로 배포하려면 `ops/github-actions-deploy.example.yml`을 `.github/workflows/deploy.yml`로 복사해 사용하세요(`workflows` 쓰기 권한이 있는 계정/토큰 필요).

## 6. AI 서버리스 프록시 (선택)

기본 상태에서는 AI 서버 없이 **로컬 에디토리얼 엔진**으로 스토리를 만듭니다. 외부 LLM을 연결하려면:

1. `serverless/ai-proxy.example.ts`를 별도 서버리스 프로젝트(Vercel Edge Function 등)에 배포합니다.
2. 서버 환경변수에만 `AI_API_KEY`(및 선택 `AI_MODEL`)를 설정합니다.
3. T-Log의 **BACKUP & SETTINGS → AI 서버리스 프록시 URL**에 배포한 주소를 입력합니다.
4. 스토리 생성 시 전송 동의 모달이 뜨며, 동의하면 여행 메타데이터(제목·국가/도시·기간·일정·메모·경비 요약·사진의 촬영 날짜/도시/설명)만 전송됩니다. **사진 원본 이미지와 GPS 좌표는 전송하지 않습니다.**

## 7. 백업 파일 형식

- 공통 매니페스트: `{ format: "tlog-backup", version: 1, kind: "json" | "zip", app: "T-Log", exportedAt, counts, settings, data }`
- **JSON**: `data.photos`는 메타데이터만(원본 Blob 없음). 복원 시 사진은 `blobMissing`으로 표시되며 placeholder로 보이고, 라이트박스에 원본 없음 안내가 표시됩니다.
- **ZIP**: `backup.json` + `photos/{id}.bin`(원본 Blob) + `photos/{id}.preview.bin`(HEIC 변환본, 있는 경우) + `thumbs/{id}.bin`.
- 복원 시 매니페스트 스키마·테이블 배열·필수 필드·ZIP 내 파일 존재 여부를 먼저 검증하며, 실패하면 기존 데이터를 변경하지 않습니다.

## 8. 검증 결과 (Playwright · 실제 EXIF 이미지)

테스트용 실제 EXIF(날짜+GPS) JPEG 67장(서울 일상 34장 + 오사카·교토 12장 + 파리 10장 + 제주 6장 + 강릉 3장 + 무EXIF 2장), 1,000장 대량 세트(부산), 무EXIF·중복·손상·가짜 HEIC 파일을 파이썬으로 생성해 실제 브라우저에서 검증했습니다.

| 항목 | 결과 |
| --- | --- |
| 단일/다중 업로드, EXIF 날짜·GPS 정확도(일본·오사카 추정), 무EXIF 수동 입력, 중복 제외 | 42/42 PASS |
| 아카이브 67장 가져오기 → AUTO DISCOVERY 후보 4개(오사카·교토/파리/제주/강릉, 서울 일상 제외) → 승인·수정·취소 → 지도·타임라인·앨범 연결 | PASS |
| TRIP DETAIL(갤러리·표지 변경·편집·일정·경비·메모·장소 지도·GPS 장소 생성·스토리·포토북 PDF 다중 페이지) | PASS |
| AI 스토리 5종(로컬)·전송 동의 모달·프록시 연결 실패 시 로컬 대체·스토리 저장 | PASS |
| PASSPORT(스탬프·배지), NEXT JOURNEY(D-8·체크리스트·예산), STATS, EXPENSE | PASS |
| JSON/ZIP(원본 67장 포함) 백업 → 전체 초기화 → 복원 → SHA-256 무결성 67/67 일치, 리로드 유지 | PASS |
| 잘못된 JSON·ZIP 복원 차단(기존 데이터 무손상), JSON 복원 시 원본 없음 안내 | PASS |
| 1,000장 대량 업로드: 분석 **4.5초**, 저장 **0.4초**, JS 힙 증가 약 12MB(8.2→20.6MB) | 39/39 PASS |
| AI 스토리 동의 모달·프록시 전송 실패 시 로컬 대체·로컬 생성, 빌드 산출물 키 스캔 | 22/22 PASS |
| PC(1280×800)·모바일(390×844) 전 화면 가로 넘침 0, 콘솔/HTTP 에러 0 | PASS |
| 프런트엔드 API 키 노출 0건(빌드 산출물 정적 스캔) | PASS |
| **라이브 배포 검증** (`https://onenieks-maker.github.io/TRAVEL-LOG/`): 67장 가져오기→자동 복원 4개→승인·수정·취소→지도·타임라인·여권·통계·스토리·포토북→JSON 백업·리로드 유지, PC·모바일 넘침 0·콘솔/HTTP 에러 0, SPA 404 폴백, 라이브 번들 키 0건 | **53/53 PASS** |
| **원터치 사진·ZIP 통합 + 쉬운 사진 삭제** 로컬 E2E: ZIP 자동 해제(내부 EXIF JPEG 날짜 2024-05-10·GPS 일본·오사카, 원본 바이트 SHA-256 일치, `__MACOSX`·숨김·비이미지 제외), T-Log 백업 ZIP·무이미지·손상 ZIP 가드, 미리보기 빼기·전체 비우기, 단건 삭제, 선택 삭제, 앨범에서 빼기/완전 삭제, 대표 사진 보정, 새로고침 영속성, PC·모바일 넘침 0 | **117/117 PASS** (pick 31 + zip/delete 86) |
| **원터치·삭제 라이브 재검증** (`https://onenieks-maker.github.io/TRAVEL-LOG/`): 원터치 선택 UI 32/32, ZIP 가져오기→미리보기 빼기→단건·선택 삭제→앨범에서 빼기/완전 삭제→대표 사진 보정→리로드 유지 + 모바일 49/49, 기존 전체 회귀 53/53, 콘솔/HTTP 에러 0 | **134/134 PASS** |
| 기존 로컬 회귀 재실행 (`e2e1` 42/42, `e2e2` 148/148, `e2e3` 39/39) | **229/229 PASS** |
| **EXIF/GPS 재구축 E2E** (`qa/exif_gps_e2e.py`, PC 1280×800 + 모바일 390×844): 리틀엔디안 JPEG(용인 37.3398,127.0738 · 2025-08-15), 빅엔디안 JPEG(오사카 34.6937,135.5023 · 2024-05-10), HEIC+EXIF, XMP-only GPS, GPS 0/0 마스킹 배지, EXIF 없음(파일명 날짜·파일 수정일 폴백) → 역지오코딩 한국어 지명(경기도 용인시 수지구 동천동 / 오사카부 오사카시 기타구) → 장소 검색(오사카성·서울역)·지도 클릭 수동 지정 → IndexedDB 저장·새로고침 유지 → 라이트박스 위치 편집기 → 여행 상세 지도 타일·마커, 콘솔/HTTP 오류 0·가로 넘침 0 | **90/90 PASS** |
| **픽클 미니앱 오프라인 패키지** (`mini-apps/t-log`, 외부 요청 0): EXIF/GPS(LE·BE·HEIC·XMP·마스킹) 추출, 오프라인 국가 윤곽 지도, 번들 도시 검색 폴백, 저장·유지 | **20/20 PASS** |
| **라이브 EXIF/GPS 검증** — `https://onenieks-maker.github.io/TRAVEL-LOG/` **90/90 PASS** · 미러 `https://onenieks-maker.github.io/JuGu/t-log/` **90/90 PASS**: 실사진 픽스처 업로드→역지오코딩 한국어 지명→장소 검색·지도 클릭→저장·새로고침 유지→여행 상세 지도, 콘솔/HTTP 오류 0, PC·모바일 가로 넘침 0 | **180/180 PASS** |

*상세 테스트 스크립트는 저장소에 포함하지 않았고(로컬 `qa/`에서 실행), 결과 요약은 위 표와 완료 보고에 기재했습니다.*

## 9. 미구현 · 제한사항 (솔직히)

- **실기기 검증 미완료**: 실물 iPhone(iOS Safari)·Android Chrome의 갤러리 사진 선택 피커와 HEIC 원본 변환은 실기기에서 확인하지 못했습니다. Chromium 기반 자동화(데스크톱·모바일 뷰포트)로만 검증했습니다.
- **HEIC 변환**: `heic2any`는 브라우저 WASM/JS 변환에 의존합니다. 변환 실패 시에도 오류 없이 원본을 보관하고 placeholder로 표시하는 안전 폴백만 검증했습니다(실제 HEIC 파일 변환 성공 여부는 실기기·브라우저별 확인 필요).
- **AI 서버 미배포**: 서버리스 프록시 예시 코드만 저장소에 포함했고 실제 배포는 하지 않았습니다. 기본 동작은 로컬 에디토리얼 엔진이며, 프록시 연결 실패 처리 흐름은 테스트로 검증했습니다.
- **지도·역지오코딩 네트워크 의존**: 실지도 타일은 Esri World Street Map(HTTPS·CORS·키 없음), 상세 지명은 BigDataCloud/Nominatim 공개 API를 씁니다. 네트워크가 없거나 막히면(픽클 미니앱은 외부 네트워크가 차단됨) 온라인 타일을 요청하지 않고 내장 국가 윤곽 지도 + 오프라인 도시/권역 지명으로 자동 폴백합니다. Nominatim 사용 정책에 맞춰 검색은 1.1초 간격으로 조절합니다. 세계 지도 경계는 110m 해상도로 단순화되어 해안·소수 섬 좌표는 가장 가까운 국가(700km 이내)로 추정될 수 있습니다.
- **대륙·기념일 등**: 공휴일·환율 자동 조회는 없으며, 외화 경비는 사용자가 원화 환산액을 직접 입력합니다.
- **다중 기기 동기화 없음**: 설계상 로컬 우선(IndexedDB)이며 서버 동기화는 없습니다. 백업 파일(JSON/ZIP)으로 기기 간 이동합니다.
- **실사진 100장 1차 테스트**: PRD 권고에 따라 실제 사진으로 1차 테스트하는 단계는 대표님 기기에서 진행해 주시면 됩니다(1,000장 합성 세트로 성능·메모리는 검증 완료).

---

© 2026 T-Log · Every Journey Becomes a Story
