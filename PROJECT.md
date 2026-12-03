# Sprite Recompiler — Project & Engineering Guide (v0.1.0)

이 문서는 `Sprite Recompiler`의 내부 아키텍처, 모듈 경계, 데이터 계약, 개발·검증 환경, 구현 현황 및 후속 개발(v0.2+) 진입점을 정리한 **개발자·기여자용 프로젝트 안내서**입니다.

저장소 소개 및 시각적 데모는 [README.md](./README.md)를, 에이전트 실행 규격은 [SKILL.md](./SKILL.md)를 참고하세요.

---

## 1. 아키텍처 및 설계 불변식 (Invariants)

1. **엔진·캐릭터·플랫폼 독립성**
   - `engine/` 내부에는 특정 게임 프로젝트, 게임 엔진(Phaser/Unity/Godot), 특정 캐릭터 좌표, 특정 PC 절대 경로, 특정 AI 제품 코드를 두지 않습니다.
2. **제로 런타임 의존성**
   - PNG 디코더/인코더(`engine/core/png-codec.ts`)와 GIF89a 인코더(`engine/core/gif-codec.ts`)를 순수 TypeScript + `node:zlib`로 내장해 OS별 네이티브 바이너리 빌드 없이 Node.js `>= 22.18.0`에서 즉시 실행됩니다.
3. **데이터 분리 원칙**
   - `SourceImage`, `PartDefinitionSet`, `RigDefinition`, `MotionDefinition`, `RenderConfig`, `AnimationMetadata`, `ValidationReport` 7종 스키마(`schemas/*.schema.json`)가 서로 분리 직렬화됩니다.
   - 원본 도트 데이터는 수정하지 않고 파츠 규칙·리그·모션만 개별 수정 후 재컴파일합니다.
4. **결정론적 컴파일**
   - 동일한 입력과 설정은 항상 바이트 단위로 동일한 RGBA 프레임, PNG 시트, GIF89a, JSON 메타데이터를 생성합니다.
5. **자동 검사 vs 시각 검수 분리**
   - `ValidationReport.automatedStatus`와 `visualReviewStatus`를 분리 유지하며, 자동 통과만으로 시각적 자연스러움을 선언하지 않습니다.

---

## 2. 디렉터리 구조 및 모듈 책임

```text
sprite-recompiler/
├── README.md                 # GitHub 소개 및 시각적 데모 갤러리
├── PROJECT.md                # 개발자·후속 개발용 프로젝트 구조 및 인수인계 문서 (현재 문서)
├── SKILL.md                  # Agent Skills 표준 정의서
├── ROADMAP.md                # v0.1 완료 항목 및 v0.2~v0.4 확장 로드맵
├── VERIFICATION.md           # 정적 검사·단위/통합 테스트·78프레임 픽셀 회귀 검증 보고서
├── docs/
│   └── media/                # README용 결정론적 생성 시각 자료 (GIF, 분해도 PNG, 시트 PNG, SVG)
├── engine/
│   ├── index.ts              # 공개 엔진 진입점
│   ├── core/                 # 공통 타입, 색상, 픽셀 그리드, 순수 TS PNG/GIF 코덱, JSON 직렬화
│   ├── analyzer/             # 이미지 구조 분석 + 범용 확대 도트 격자 복원기 (grid-restorer.ts)
│   ├── decompiler/           # 선언적 규칙 엔진 + 외부 마스크 + fillOperations + extendHidden
│   ├── rig/                  # RigBuilder, 변환 제약, 시맨틱 그룹(@upper) 해석, FK/IK/메시 확장 계약
│   ├── motion/               # MotionComposer, 선택적 모션 템플릿, 이징·키포즈 보간
│   ├── renderer/             # 교체 가능한 SpriteCompiler + PixelRenderer + 미구현 확장 스텁
│   ├── validator/            # 8방향 조각 검사, 잘림, 투명, 중복, 팔레트, 기준점, 루프 연속성
│   └── exporter/             # PNG 시퀀스, 시트, GIF, 파츠 PNG, JSON, 프리뷰 번들 출력
├── scripts/
│   ├── cli.ts                # 통합 CLI (analyze, restore, decompile, pipeline, validate, preview)
│   ├── serve-preview.ts      # 제로 의존성 로컬 프리뷰 HTTP 서버
│   └── generate-readme-media.ts # README 시각 자료(GIF/분해도/시트) 재생성 스크립트
├── schemas/                  # 7종 공통 JSON Schema (Draft 2020-12)
├── templates/                # 체형별 리그(biped/amorphous/quadruped) 및 기본 모션 JSON 템플릿
├── references/               # 애니메이션 원칙, 리깅, 픽셀 렌더링, 품질 체크리스트 참고 문서
├── adapters/                 # 게임 엔진 어댑터 및 선택적 외부 스킬 연동 계약
├── preview/                  # 게임 엔진 비의존 HTML/CSS/JS 프리뷰 워크벤치
├── examples/                 # 범용 테스트 예제 3종 (knight-biped, jelly-blob, robo-hound)
└── tests/                    # 단위·통합·결정론·결함검출·CLI/프리뷰 테스트 스위트
```

---

## 3. 개발 및 검증 명령어

```bash
# 1. 개발 의존성 설치 (typescript, @types/node — 런타임 실행에는 불필요)
npm install

# 2. TypeScript 엄격 타입 검사 (erasableSyntaxOnly: true)
npm run typecheck

# 3. 전체 테스트 스위트 실행 (Node.js 내장 test runner)
npm test

# 4. 범용 테스트 예제 3종 일괄 컴파일 및 출력
npm run examples:build

# 5. README용 시각 자료(docs/media/*) 결정론적 재생성
npm run docs:media

# 6. 독립 프리뷰 워크벤치 실행
node scripts/cli.ts preview examples/knight-biped/dist --port 4173
```

> `pnpm`을 사용하는 환경에서도 `pnpm install && pnpm test`로 동일하게 실행됩니다.

### CLI 세부 명령어

```bash
# 정적 PNG 구조·팔레트·격자 후보 분석
node scripts/cli.ts analyze <image.png> --out analysis.json

# 확대 도트 시안 격자 복원
node scripts/cli.ts restore <image.png> --cell <size> --merge 30 --out source.json --png restored.png

# 규칙 또는 색상 마스크 기반 파츠 분해
node scripts/cli.ts decompile <source.json|image.png> --rules part-rules.json [--mask mask.png] --out decompiled/

# 엔드-투-엔드 컴파일·검증·번들 출력
node scripts/cli.ts pipeline <project.json> --out <outDir>

# 메모리 컴파일 후 자동 품질 검사 리포트만 출력
node scripts/cli.ts validate <project.json>
```

---

## 4. v0.1 구현 현황 및 후속 개발 확장 슬롯

| 영역 | 상태 (v0.1) | 위치 / 확장 계약 |
|---|---|---|
| PNG/GIF89a 순수 TS 코덱 | **구현 및 검증 완료** | `engine/core/png-codec.ts`, `gif-codec.ts` |
| 이미지 분석 및 확대 도트 격자 복원 | **구현 및 검증 완료** | `engine/analyzer/` |
| 선언적 규칙/마스크 파츠 분해 및 `extendHidden` | **구현 및 검증 완료** | `engine/decompiler/` |
| 범용 리그 빌더(이족/무정형/사족) 및 변환 제약 | **구현 및 검증 완료** | `engine/rig/` |
| 분리 모션, 시맨틱 그룹(`@group`), 템플릿, 이징 보간 | **구현 및 검증 완료** | `engine/motion/` |
| 도트 렌더러 (`PixelRenderer`, 4×4 회전 다수결, 다리 기울이기) | **구현 및 검증 완료** | `engine/renderer/pixel-renderer.ts` |
| 자동 품질 검사(조각/잘림/투명/중복/팔레트/루프/기준점) | **구현 및 검증 완료** | `engine/validator/index.ts` |
| 엔진 중립 번들 Exporter & 독립 Preview 워크벤치 | **구현 및 검증 완료** | `engine/exporter/`, `preview/`, `scripts/serve-preview.ts` |
| 고해상도 RGBA 렌더러 (`highres-rgba`) | **미구현 (확장 스텁)** | `HighResRgbaRendererStub` (`engine/renderer/interfaces.ts`) |
| 2D 메시 변형 렌더러 (`mesh-deform`) | **미구현 (확장 스텁)** | `MeshDeformationRendererStub` (`engine/renderer/interfaces.ts`) |
| 계층형 본 FK / 2-Bone IK / 메시 디포머 | **미구현 (인터페이스)** | `IFkHierarchySolver`, `IIkSolver`, `IMeshDeformer` (`engine/rig/constraints.ts`) |
| 관절 연결·발 접지 정량 검증기 기본 구현 | **미구현 (확장 훅)** | `IJointContinuityValidator`, `IFootGroundingValidator` (`engine/validator/index.ts`) |
| AI/ML 자동 파츠 세그멘테이션·인페인팅 어댑터 | **미구현 (선택 계약)** | `adapters/external-skill-hooks.ts` |
| Phaser / Unity / Godot 전용 출력 어댑터 | **미구현 (예정)** | `IEngineExportAdapter` (`adapters/README.md`) |
| 체형 간 모션 리타게팅 자동 비율 보정 | **미구현 (예정)** | v0.1은 시맨틱 그룹(`@upper`) 기반 호환만 지원 |

---

## 5. 후속 개발 참고 문서

- 단계별 마일스톤 및 확장 계획: [ROADMAP.md](./ROADMAP.md)
- 단위·통합·격리 실행·78프레임 픽셀 회귀 검증 결과: [VERIFICATION.md](./VERIFICATION.md)
- 게임 엔진 어댑터 및 외부 스킬 연동 원칙: [adapters/README.md](./adapters/README.md)
- 도메인 기술 참고서: [references/pixel-rendering.md](./references/pixel-rendering.md), [references/rigging-guide.md](./references/rigging-guide.md), [references/animation-principles.md](./references/animation-principles.md), [references/quality-checklist.md](./references/quality-checklist.md)
