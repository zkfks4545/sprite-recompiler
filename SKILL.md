---
name: sprite-recompiler
description: >-
  Engine-agnostic 2D sprite decompilation, part rigging, procedural animation,
  automated quality validation, and sprite sheet/GIF export pipeline. Use when
  turning a static 2D character image into editable parts and reproducible
  sprite animations (idle, walk, attack, recoil, custom clips), restoring
  upscaled pixel-art grids, debugging detached pixel fragments, or exporting
  PNG sequences, sprite sheets, GIF previews, and JSON metadata.
---

# Sprite Recompiler

**Deconstruct. Rig. Animate. Recompile.**

## 1. 스킬의 목적

정적인 2D 캐릭터 이미지 1장을 분석하여 **편집 가능한 파츠와 구조 데이터**로 분해하고,
리그(`RigDefinition`)와 모션(`MotionDefinition`)을 분리 정의해 **결정론적 스프라이트 애니메이션**으로 재구성합니다.

- 특정 게임 엔진(Phaser, Unity, Godot 등), 특정 프로젝트 구조, 특정 AI 모델/에이전트 제품에 의존하지 않습니다.
- 원본 이미지와 중간 산출물(복원 격자, 파츠 정의, 리그, 모션, 렌더 설정)을 보존하여 언제든 개별 수정 후 재컴파일할 수 있습니다.
- 확보된 원화 이미지 이후의 분석·복원·분해·컴파일·검증·출력·미리보기는 외부 스킬 의존 없이 자체 엔진만으로 완결합니다. (원화가 없는 경우에는 이미지 생성 도구 등 정상 수단으로 단일 캐릭터 원화 시안을 먼저 확보합니다.)

## 2. 활성화 조건

다음 요청을 받았을 때 이 스킬을 활성화합니다.

- 정적인 캐릭터 이미지(PNG 또는 팔레트 글자 격자)로 2D 스프라이트 애니메이션(대기, 걷기, 달리기, 공격, 피격 등)을 제작할 때
- AI 생성기 등에서 확대 출력된 도트 시안의 픽셀 격자를 원본 해상도로 복원해야 할 때
- 캐릭터를 파츠(머리, 몸통, 팔다리, 무기, 꼬리, 날개 등)로 나누어 리깅하거나 가려진 영역을 복원할 때
- 스프라이트 시트, PNG 시퀀스, GIF 미리보기 및 엔진 중립적 JSON 메타데이터를 생성할 때
- 생성된 스프라이트 프레임의 조각 분리, 프레임 잘림, 루프 끊김을 검사하고 수정할 때

**비활성화 대상**: 3D 모델 리깅, 스켈레톤 메시 본 스키닝 전용 작업, 순수 일러스트 생성(애니메이션 재구성 목적이 없는 경우).

## 3. 필수 작업 원칙 및 금지 사항 (Hard Guardrails)

어떤 모델·에이전트 환경에서 이 스킬을 실행하더라도 아래 8개 조항을 예외 없이 준수합니다.

1. **레퍼런스와 캐릭터 변경 금지**: 사용자 승인 없는 레퍼런스·캐릭터·외형·비율 변경은 불허합니다.
2. **원화 우선 제작 및 시안 첨삭 게이트**: 파츠 분해·리깅·애니메이션 전에 **완성된 단일 캐릭터 원화 시안**을 반드시 먼저 확보합니다. **시안이 존재하지 않는 경우**에는 완성된 원화 시안을 먼저 제작하여 사용자에게 제시하고 **첨삭·승인을 받은 뒤에만** 이후 단계(분석·분해·리깅·애니메이션)로 넘어갑니다.
3. **파츠 역순 제작 금지**: 원화를 확보하지 않은 채 개별 파츠부터 제작(절차적 도형 코드 조합 포함)하여 원화를 역으로 조립하는 방식은 사용자의 별도 요청이 있을 때만 허용합니다.
4. **절단부 복원 필수**: 파츠 분리 및 움직임으로 드러나는 관절 노출부와 가려진 영역을 반드시 복원(`extendHidden`, `fillOperations` 등)하고 검수합니다.
5. **관절 내부 외곽선 제거**: 파츠가 맞닿는 관절 연결부 내부에 불필요한 외곽선이 남아 절단되어 보이지 않도록 제거하고, 연결부의 색상과 명암 연속성을 유지합니다.
6. **단계별 산출물 보존**: 원화, 분할 이미지(`_part-map.png`·초기 파츠), 복원 파츠, 리깅(`rig.json`), 애니메이션(`motion.json`·프레임·시트·GIF)을 각각 독립 산출물로 저장·보존합니다.
7. **시각적 품질 검증 필수**: 자동 검증(`automatedStatus`) 통과만으로 작업 완료를 선언하지 않습니다. 반드시 확대 프레임과 실크기 재생의 시각적 품질 검수를 수행합니다.
8. **절차 우회 금지**: 필수 단계(원화 확보, 이미지 생성, 격자 복원 등)를 수행할 수 없다면 임의로 대체·우회 제작하지 않고 즉시 중단하여 해당 제약을 보고합니다.

## 4. 지원하는 입력과 출력

### 지원 입력
- **PNG 이미지**: 투명 배경을 가진 네이티브 도트 PNG 또는 확대된 도트 시안 PNG
- **Indexed Grid JSON** (`schemas/source-image.schema.json`): 팔레트 + 문자 격자 기반 원본 데이터
- **선언적 파츠 분류 규칙 / 마스크** (`schemas/part-definition.schema.json`): 기하 규칙(`rect`, `linearSplit`, `rowBounds`, `polygon`, `ellipse`, `points`) 또는 색상 매핑 PNG 마스크
- **리그 정의** (`schemas/rig-definition.schema.json`): 이족(`biped`), 사족(`quadruped`), 무정형(`amorphous`), 날개형(`winged`), 기계형(`mechanical`), 커스텀(`custom`)
- **모션 정의** (`schemas/motion-definition.schema.json`): 키포즈, 프레임별 지속 시간, 루프 여부, 이벤트, 시맨틱 그룹(`@upper` 등)
- **프로젝트 매니페스트** (`project.json`): 위 파일들과 렌더 설정(`schemas/render-config.schema.json`)을 묶은 일괄 실행 설정

### 지원 출력 (엔진 중립 표준)
- `frames/<clip>-<index>.png`: 프레임별 PNG 시퀀스
- `sheet.png`: 가로 1줄 스프라이트 시트 PNG
- `gifs/<clip>.gif`: 클립별 애니메이션 GIF 미리보기
- `parts/<partId>.png`, `parts/_part-map.png`, `parts/_source.png`: 파츠별 독립 이미지 및 분할 맵
- `metadata.json`: 프레임 크기, 기준점(`anchor`), 클립 인덱스·지속 시간·이벤트, 부착점(`attachments`) 궤적
- `rig.json`, `motion.json`, `render-config.json`: 재편집 가능한 분리 데이터
- `validation.json`: 자동 품질 검사 리포트 (`automatedStatus`와 `visualReviewStatus` 분리 기록)
- `preview-bundle.json`: 독립 미리보기 워크벤치용 번들 매니페스트

## 5. 작업 유형별 실행 절차

모든 명령은 `sprite-recompiler` 루트 디렉터리에서 Node.js(>= 22.18)로 직접 실행합니다.

### 유형 0. 원본 시안이 없는 경우 (원화 선행 제작 및 첨삭 게이트)
1. 이미지 생성 도구 등 정상 수단으로 **완성된 단일 캐릭터 원화 시안 1장**을 먼저 제작해 보존합니다.
   - 시안 생성에 실패하면 파츠 역순 제작이나 절차적 도형 코드로 대체하지 말고 **즉시 중단**하여 제약을 보고합니다.
2. 파츠 분해·리깅·애니메이션으로 곧바로 넘어가지 않고, 완성된 원화 시안을 사용자에게 먼저 제시해 **첨삭(생김새·비율·포즈 피드백 및 승인)**을 받습니다.
3. 사용자가 원화 시안을 승인한 이후에만 유형 A → B → C → D 단계로 진행합니다.

### 유형 A. 새 정적 이미지 분석 및 도트 격자 복원
1. 입력 이미지를 분석해 해상도·투명도·팔레트·권장 전처리 전략을 확인합니다.
   ```bash
   node scripts/cli.ts analyze <image.png> --out analysis.json
   ```
2. `recommendedStrategy`에 따라 분기합니다.
   - `direct-pixel-grid`: 이미 네이티브 도트 해상도이므로 바로 분해 단계로 이동합니다.
   - `pixel-grid-restoration`: `gridCandidates` 상위 2~3개 `cellSize`로 복원 후 결과 PNG를 시각 비교합니다.
     ```bash
     node scripts/cli.ts restore <image.png> --cell <size> --out source.json --png restored.png
     ```
   - `highres-rgba-passthrough`: v0.1은 `pixel` 렌더러만 구현되어 있으므로, 해당 제약을 보고한 뒤 도트 원화 시안 재확보 또는 향후 고해상도 렌더러 확장 방안을 안내합니다.

### 유형 B. 파츠 분해 및 가려진 영역 복원
1. 캐릭터 체형에 맞는 템플릿(`templates/character-*.rig.json`)을 선택하고 `part-rules.json`을 작성합니다.
2. 파츠를 분해해 개별 파츠 PNG를 확인합니다.
   ```bash
   node scripts/cli.ts decompile <source.json|image.png> --rules part-rules.json --out decompiled/
   ```
3. 움직일 때 드러날 뒤 파츠에 구멍이 생기지 않도록 `extendHidden` 또는 `fillOperations`를 설정합니다.

### 유형 C. 리그·모션 작성 및 전체 파이프라인 컴파일
1. `rig.json`(파츠 ID, 피벗, 레이어 순서, 그룹, 제약, 기준점)과 `motion.json`(클립별 키포즈, 지속 시간, 이벤트)을 분리 작성합니다.
2. `project.json`을 구성하고 전체 파이프라인을 실행합니다.
   ```bash
   node scripts/cli.ts pipeline <project.json> --out <output-dir>
   ```
3. 모션만 수정하거나 파츠 규칙만 수정할 때는 원본(`source.json`)을 건드리지 않고 해당 JSON만 수정 후 `pipeline`을 재실행합니다.

### 유형 D. 품질 검증 및 독립 미리보기 검수
1. 자동 검증을 확인합니다(`validation.json` 또는 `validate` 명령).
   ```bash
   node scripts/cli.ts validate <project.json>
   ```
2. 독립 미리보기 서버를 띄워 6배 이상 확대 프레임 스텝, 피벗·경계·기준점 오버레이, 1배 실크기 재생을 눈으로 검수합니다.
   ```bash
   node scripts/cli.ts preview <output-dir> --port 4173
   ```

## 6. 모듈 선택 기준

| 상황 | 선택 모듈 / 옵션 |
|---|---|
| 확대된 도트 시안 입력 | `engine/analyzer/grid-restorer.ts` (`analyze` → `restore`) |
| 좌표 기반 규칙 분해 | `engine/decompiler/rule-engine.ts` (`part-rules.json`의 `rules`) |
| 외부 페인트 툴로 만든 분할 마스크 사용 | `part-rules.json`의 `maskPath` + `maskColorMap` |
| 앞 파츠 이동 시 뒤 파츠 음영 자연 연장 | `part-rules.json`의 `extendHidden` (소형 `depth: 2~3`, 중/고밀도 `depth: 4~6`) |
| 이족 반측면 걷기 | `rig.json`의 `shearLegs` + `motion.json`의 `stride` |
| 무정형/덩어리 캐릭터 | `body` 바닥 중앙 피벗 `sx`/`sy` + `face` 비스케일 `dy` 추적 |
| 사족 보행 캐릭터 | 4개 다리 관절 피벗 + 대각선 다리 쌍 교차 회전 |
| 도트 프레임 렌더링 | `render.renderer: "pixel"` (v0.1 구현 완료) |
| 고해상도 RGBA / 메시 변형 | `highres-rgba` / `mesh-deform`은 **v0.1 미구현 확장 슬롯** — 구현된 것으로 오인하지 말 것 |
| 자체 모듈로 불가능한 뒷모습 생성·대규모 재작화 | `adapters/README.md`의 외부 스킬 선택적 연동 원칙 검토 |

## 7. 애니메이션 제작 원칙 (요약)

- **원본 보존**: 확보된 원본 도트 격자는 훼손하지 않고 파츠/리그/모션 데이터만 반복 수정합니다.
- **요청 범위 준수**: 사용자가 요청한 클립만 제작하며, 요청받지 않은 추가 모션 클립(예: 공격만 요청했는데 대기 모션 추가)을 임의로 덧붙이지 않습니다.
- **관절 결합 및 연속성 유지**: 머리와 몸통 등 연결된 상체 파츠는 시맨틱 그룹(`@upper`)으로 묶어 함께 이동하고, 관절 내부 외곽선이나 1px 분리 틈이 생기지 않도록 색상·명암 연속성을 유지합니다.
- **애니메이션 11대 원칙 적용**: Squash & Stretch, Anticipation, Follow Through, Overlapping Action, Timing & Spacing, Arcs, Exaggeration, Slow In & Slow Out, Pose to Pose, Smear Frames, Part Swap/Redraw를 체형과 해상도에 맞춰 절제 있게 적용합니다.
- **모션-이미지 분리**: 캐릭터 이름이나 게임 전투 상태에 종속된 로직을 엔진에 하드코딩하지 않습니다.

## 8. 오류 발생 시 대응 방법

- **필수 단계 수행 불가 / 원화 부재 / 이미지 생성 실패 (예: `HTTP 503`, 쿼터 초과, 생성 실패)**: 절차적 도형 코드(`fillEllipse`/`fillPoly` 등)나 파츠 역순 조립으로 우회·대체하지 말고 **즉시 작업을 중단(Stop)**합니다. 해당 제약과 오류 원인을 그대로 보고한 뒤 사용자에게 원본 시안 제공, 재시도, 또는 작업 보류 여부를 확인합니다.
- **`DETACHED_FRAGMENT` (덩어리 수 증가)**: 리포트의 `smallestComponent.samplePixel` 좌표를 확인하고, 해당 외곽선 픽셀을 감싸는 파츠로 `part-rules.json` 상단 예외 규칙을 추가합니다.
- **`FRAME_BORDER_TOUCH` (프레임 잘림 위험)**: `project.json`의 `render.padding`(left/right/top/bottom)을 여유 있게 늘립니다.
- **`DUPLICATE_CONSECUTIVE_FRAME` / `LOOP_DUPLICATE_BOUNDARY`**: 인접하거나 루프 양 끝에 중복된 키포즈를 제거하고 위상 차이를 부여합니다.
- **`NO_TRANSPARENCY`**: 입력 이미지에 단색 배경이 남아 있으므로 배경 제거 후 다시 분석합니다.
- **격자 복원 결과 뭉개짐**: `gridCandidates`의 다른 `cellSize`를 시험하고, 격자가 불규칙하면 억지 복원을 멈춘 뒤 해당 제약을 보고하고 더 선명한 시안을 요청하거나 참조 시안을 바탕으로 정밀 보정합니다(원화 없이 파츠 역순 제작·절차적 도형 대체 금지).
- **회전한 가는 선 끊김**: `render.subpixelSamples`가 `4` 이상인지, `majorityThreshold`가 `0.3` 부근인지 확인하고 회전 각도를 30° 이내로 완화합니다.

## 9. 결과물 검수 기준

1. **자동 검사(`automatedStatus`)**: 에러(`errors`) 0건. 경고(`warnings`)가 있다면 의도된 동작인지 근거를 확인합니다.
2. **시각 검수(`visualReviewStatus`)**: 자동 검사 통과만으로 완료를 선언하지 않습니다. Preview에서 6x 확대 스텝·1x 실제 크기·피벗/경계/기준점 오버레이·관절 내부 외곽선 및 절단부 복원 상태·루프 연결성을 확인한 뒤 최종 승인합니다.
3. **결정론 확인**: 동일한 입력과 설정으로 두 번 컴파일했을 때 프레임 픽셀과 출력 메타데이터가 바이트 단위로 동일해야 합니다.

## 10. 참고 문서 읽는 조건 (Progressive Disclosure)

필요한 단계에서만 해당 참고 문서를 열어 컨텍스트를 절약합니다.

- 키포즈 타이밍, 보폭 계산, 11대 애니메이션 원칙을 설계할 때 → [references/animation-principles.md](./references/animation-principles.md)
- 파츠 분할 경계, 피벗 위치, `extendHidden` 및 가려진 영역 복원을 설계할 때 → [references/rigging-guide.md](./references/rigging-guide.md)
- 확대 도트 격자 복원 파라미터, 역변환 샘플링, 4×4 다수결 렌더링을 조정할 때 → [references/pixel-rendering.md](./references/pixel-rendering.md)
- 자동 검사 오류 원인을 진단하거나 최종 시각 검수를 진행할 때 → [references/quality-checklist.md](./references/quality-checklist.md)
- 게임 엔진 어댑터나 외부 스킬 확장 연동을 검토할 때 → [adapters/README.md](./adapters/README.md)
