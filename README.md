<div align="center">

# Sprite Recompiler

**Deconstruct. Rig. Animate. Recompile.**

정적인 2D 캐릭터 이미지 **한 장**을 편집 가능한 파츠와 구조 데이터로 분해하고,<br>
리깅·절차적 모션을 적용해 결정론적 스프라이트 애니메이션으로 재구성하는 **독립 실행형 Agent Skill & 자체 엔진**

![Version](https://img.shields.io/badge/version-0.1.0-7b4fd6)
![Node](https://img.shields.io/badge/node-%3E%3D22.18-339933)
![Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-4ade80)
![Agent Skill](https://img.shields.io/badge/Agent%20Skill-SKILL.md-b591ff)
![License](https://img.shields.io/badge/license-MIT-blue)

<br>

<img src="./docs/media/pipeline-flow.svg" alt="Sprite Recompiler Pipeline: Analyze, Deconstruct, Rig & Motion, Recompile, Validate & Export" width="100%" />

</div>

---

## 한눈에 보는 결과물 (Live Animation Gallery)

그림을 프레임마다 새로 그리지 않고, **한 장의 정적 도트 이미지**에서 파츠를 분해해 대기·이동·공격 애니메이션을 결정론적으로 생성합니다.
이족 보행, 무정형 덩어리, 사족 보행 등 **서로 전혀 다른 체형 3종을 동일한 엔진**으로 처리합니다.

### 1. Sentinel Knight — 이족 보행 (Biped · 90×87 · 8파츠 · 14프레임)

> 고밀도 도트 시안(`1024×1024`, 셀 `10.24px`)을 자체 격자 복원기로 `90×87`로 복원 → 8파츠 분해, 반측면 다리 기울이기(`shearLegs`), 투구 깃털·망토 중첩 흔들림, 전신 런지 + 대검 오버헤드 참격 + 선언적 스미어 아크(`vfx`)

| 대기 (Idle · 4F · 210ms) | 걷기 (Walk · 4F · 155ms) | 공격 (Heavy Cleave · 6F) |
| :---: | :---: | :---: |
| <img src="./docs/media/knight-idle.gif" alt="Sentinel Knight Idle" width="220" /> | <img src="./docs/media/knight-walk.gif" alt="Sentinel Knight Walk" width="220" /> | <img src="./docs/media/knight-attack.gif" alt="Sentinel Knight Attack" width="220" /> |

### 2. Emerald Jelly Blob — 무정형 (Amorphous · 20×16 · 2파츠 · 13프레임)

> 바닥 중앙 피벗 기준 스쿼시 & 스트레치(`sx`/`sy`), 얼굴·하이라이트는 늘이지 않고 `dy`만 추적

| 대기 (Idle · 4F · 220ms) | 이동 (Hop · 4F · 140ms) | 공격 (Lunge · 5F · 100ms) |
| :---: | :---: | :---: |
| <img src="./docs/media/jelly-idle.gif" alt="Jelly Blob Idle" width="220" /> | <img src="./docs/media/jelly-hop.gif" alt="Jelly Blob Hop" width="220" /> | <img src="./docs/media/jelly-lunge.gif" alt="Jelly Blob Lunge" width="220" /> |

### 3. Mecha Hound — 사족 보행 (Quadruped · 79×70 · 7파츠 · 14프레임)

> 고밀도 사족 시안(`1200×896`, 셀 `12px`)을 `79×70`으로 복원 → 4다리·꼬리·몸체·머리 7파츠 분해, 대각선 다리 쌍 교차 보행(Trot), 웅크림 차징 + 공중 도약 사이버 발톱 참격(Pounce)

| 대기 (Idle · 4F · 200ms) | 속보 (Trot · 4F · 135ms) | 공격 (Cyber Pounce · 6F) |
| :---: | :---: | :---: |
| <img src="./docs/media/hound-idle.gif" alt="Mecha Hound Idle" width="220" /> | <img src="./docs/media/hound-trot.gif" alt="Mecha Hound Trot" width="220" /> | <img src="./docs/media/hound-pounce.gif" alt="Mecha Hound Pounce" width="220" /> |

---

## 파츠 분해도 & 스프라이트 시트 (Deconstruct → Recompile)

원본 도트(`source.json`)는 한 번 복원한 뒤 **수정하지 않고 보존**합니다.
선언적 분류 규칙(`part-rules.json`) 또는 외부 색상 마스크로 파츠를 분리하고, 앞 파츠에 가려진 뒤 파츠 영역을 자동으로 이어 메운(`extendHidden`) 뒤, 각 파츠에 관절 피벗(`+`)과 모션을 적용해 원본 해상도 그대로 프레임을 굽습니다.

### Sentinel Knight — 원본 → 파츠 지도 → 8파츠 분해도 (뒤 → 앞) & 14프레임 시트

<p align="center">
  <img src="./docs/media/knight-deconstruct.png" alt="Knight Deconstruction: Source, Part Map, and 8 Exploded Parts with Pivots" width="100%" />
</p>
<p align="center">
  <img src="./docs/media/knight-sheet.png" alt="Knight 14-Frame Sprite Sheet" width="100%" />
</p>

- **그리는 순서**: `plume` → `cloak` → `legBack` → `legFront` → `body` → `armBack` → `head` → `weapon`
- **가려진 자리 복원**: `extendHidden (depth: 5)`로 투구 깃털·망토·양다리 상단을 앞 파츠 음영 결에 맞춰 연장해 큰 동작에서도 구멍이 드러나지 않습니다.

### Emerald Jelly Blob — 원본 → 파츠 지도 → 2파츠 분해도 & 13프레임 시트

<p align="center">
  <img src="./docs/media/jelly-deconstruct.png" alt="Jelly Blob Deconstruction: Source, Part Map, Body and Face layers" width="68%" />
</p>
<p align="center">
  <img src="./docs/media/jelly-sheet.png" alt="Jelly Blob 13-Frame Sprite Sheet" width="100%" />
</p>

- **그리는 순서**: `body` → `face`
- **가려진 자리 복원**: `fillBehindOwner`로 눈·하이라이트 뒤의 몸체 색을 메워 얼굴이 위아래로 움직여도 빈칸이 생기지 않습니다.

### Mecha Hound — 원본 → 파츠 지도 → 7파츠 분해도 & 14프레임 시트

<p align="center">
  <img src="./docs/media/hound-deconstruct.png" alt="Mecha Hound Deconstruction: Source, Part Map, and 7 Exploded Parts with Pivots" width="100%" />
</p>
<p align="center">
  <img src="./docs/media/hound-sheet.png" alt="Mecha Hound 14-Frame Sprite Sheet" width="100%" />
</p>

- **그리는 순서**: `tail` → `legBackFar` → `legFrontFar` → `legBackNear` → `legFrontNear` → `body` → `head`
- **사족 보행 처리**: 인간형 전용 코드 없이 4개 다리 관절 피벗과 `extendHidden (depth: 6)`만으로 어깨·고관절 이음매 틈 없는 대각선 보행을 구성합니다.

---

## 어떻게 동작하나요? (5단계 제작 공정)

1. **분석 & 격자 복원 (`ImageAnalyzer` / `grid-restorer`)**
   - 입력 PNG의 해상도·투명 영역·경계·팔레트를 분석합니다.
   - AI 생성기 등에서 확대 출력된 도트 시안은 색 경계 히스토그램으로 칸 크기·오프셋을 추정하고, 각 칸의 **중앙 40% 영역 최빈색**을 샘플링해 번짐 없는 원본 격자를 복원합니다.
2. **파츠 분해 & 가려진 영역 메우기 (`ImageDecompiler`)**
   - 좌표 규칙(`rect`, `linearSplit`, `polygon`, `rowBounds`, `exclude`)이나 외부 색상 마스크 PNG로 파츠를 나눕니다.
   - 앞 파츠에 가려져 있던 뒤 파츠의 픽셀은 `extendHidden`으로 인접 내부 색을 이어 채우고, 렌더링 시 빈 공간으로 드러난 단면은 외곽선 색으로 자동 마감합니다.
3. **리그 & 모션 분리 정의 (`RigBuilder` / `MotionComposer`)**
   - 파츠 피벗·레이어 순서·제약·부착점(`rig.json`)과 키포즈·지속시간·이벤트(`motion.json`)를 완전히 분리합니다.
   - 상체 파츠를 `@upper` 같은 시맨틱 그룹으로 묶어두면 모션 데이터를 다른 캐릭터에도 재사용할 수 있습니다.
4. **결정론적 프레임 컴파일 (`SpriteCompiler` / `PixelRenderer`)**
   - **역변환 샘플링**: 출력 픽셀에서 원본 좌표를 역계산해 이동·회전 시 빈 구멍이 생기지 않습니다.
   - **비회전 최근접 / 회전 4×4 다수결**: 회전이 없을 때는 원본 도트를 1픽셀 손상 없이 복사하고, 회전할 때는 픽셀당 16개 하위 지점 다수결로 1px 무기 자루나 꼬리가 점선처럼 끊기는 현상을 막습니다.
   - **반측면 다리 기울이기 (`shearLegs`)**: 엉덩이를 고정한 채 발쪽으로 갈수록 원본 다리 도트를 기울여 틈 없이 걷기를 생성합니다.
5. **자동 검증 & 엔진 중립 출력 (`QualityValidator` / `Exporter` / `Preview`)**
   - 모든 프레임의 8방향 연결 덩어리 수(떨어진 픽셀 조각), 프레임 경계 잘림, 투명도, 중복 프레임, 팔레트 잡색, 루프 연결성을 자동 검사합니다.
   - PNG 시퀀스, 가로 스프라이트 시트, GIF89a 미리보기, 파츠별 PNG, 엔진 중립 JSON 메타데이터를 출력하고 독립 브라우저 프리뷰로 검수합니다.

### 반측면 걷기 4프레임 원리

<p align="center">
  <img src="./docs/media/walk-cycle.svg" alt="4-Frame Half-Side Walk Cycle Diagram" width="100%" />
</p>

> 발이 땅에서 미끄러지지 않도록 걷기 프레임 간격은 `≈ (2 × step ÷ 이동속도[px/s]) ÷ 2 × 1000 ms`에 맞춰 조정합니다.

### 자주 발생하는 문제와 해결 기준

| 증상 | 주요 원인 | 해결 방법 |
|---|---|---|
| 공격 중 1~2px 조각이 떨어져 나옴 (`DETACHED_FRAGMENT`) | 외곽선 일부가 인접 파츠 규칙에 잘못 걸림 | `part-rules.json` 최상단에 예외 규칙 추가 |
| 머리가 몸에서 1도트 떠 보임 | 머리에만 단독 `dy` 적용 | `@upper` 그룹으로 상체를 함께 이동 |
| 걷기 다리가 허벅지에서 끊김 | 다리를 통째로 수평 이동 | `shearLegs` 기울이기 또는 관절 상단 겹침 보강 |
| 회전한 칼·지팡이·꼬리가 점선으로 끊김 | 단일 지점 최근접 샘플링 | `PixelRenderer`의 `4×4` 서브픽셀 다수결 유지 |
| 프레임 끝이 잘림 (`FRAME_BORDER_TOUCH`) | 회전/이동 범위에 비해 여백 부족 | `render.padding` 여유 확대 |
| 앞 파츠가 움직일 때 뒤에 구멍이 보임 | 가려진 영역 미복원 | `extendHidden.depth` 조정 또는 `fillOperations` 보강 |

---

## 이 방식이 잘 맞는 범위 vs 바꿔야 할 때

| 잘 맞는 경우 | 다른 도구나 방식을 써야 하는 경우 |
|---|---|
| 키 **20~90도트** 수준의 2D 도트/픽셀아트 캐릭터 | **고해상도 일반 2D 일러스트** (Spine·Live2D·메시 변형 도구 권장) |
| 시안 **한 장**으로 대기·걷기·공격 프로토타입을 빠르게 뽑을 때 | **큰 각도 회전·완전한 방향 전환·뒷모습 생성**이 필요한 경우 |
| 원본 도트를 훼손하지 않고 수치로 동작을 반복 수정하고 싶을 때 | 프레임마다 **과감한 원근 변화나 손그림 작화**가 핵심인 연출 |
| 게임 엔진(Phaser·Unity·Godot)과 무관한 표준 에셋 파이프라인이 필요할 때 | v0.1 기준 고해상도 RGBA 보간·FK/IK 솔버가 즉시 필요한 경우 ([ROADMAP.md](./ROADMAP.md) 참고) |

---

## 빠른 시작 (Quick Start)

**요구 환경**: Node.js `>= 22.18.0` (외부 런타임 패키지 설치 없이 즉시 실행 가능)

```bash
# 1. 내장 범용 예제 3종(이족 / 무정형 / 사족) 일괄 빌드
npm run examples:build

# 2. 독립 프리뷰 워크벤치 실행 (재생, 스텝, 1x~12x 줌, 피벗·경계·기준점, 검수 리포트)
node scripts/cli.ts preview examples/knight-biped/dist --port 4173

# 3. 정적 PNG 이미지 분석 및 격자 복원
node scripts/cli.ts analyze path/to/sprite.png --out analysis.json
node scripts/cli.ts restore path/to/upscaled.png --cell 16 --out source.json --png restored.png

# 4. 내 프로젝트 컴파일 & 자동 품질 검증
node scripts/cli.ts pipeline path/to/project.json --out ./dist
node scripts/cli.ts validate path/to/project.json
```

### Agent Skill로 사용하기

이 저장소 루트의 [SKILL.md](./SKILL.md)는 **Agent Skills 표준**에 맞춰 작성되어 특정 AI 모델이나 제품에 종속되지 않습니다.
에이전트의 스킬 디렉터리(예: `.agents/skills/sprite-recompiler/`)에 이 폴더를 배치하면 에이전트가 이미지 분석 → 격자 복원 → 파츠 분해 → 리깅 → 컴파일 → 자동/시각 검수 절차를 바로 실행할 수 있습니다.

---

## 문서 안내

| 문서 | 대상 및 내용 |
|---|---|
| [SKILL.md](./SKILL.md) | Agent Skills 표준 명세 — 활성화 조건, 작업 유형별 절차, 오류 대응, 검수 기준 |
| [PROJECT.md](./PROJECT.md) | **후속 개발 및 기여자 가이드** — 디렉터리 구조, 모듈 경계, CLI 명세, v0.1 구현 현황표 |
| [ROADMAP.md](./ROADMAP.md) | v0.1 완료 범위 및 v0.2~v0.4 확장 계획 (FK/IK, 고해상도/메시 렌더러, 엔진 어댑터) |
| [VERIFICATION.md](./VERIFICATION.md) | 타입 검사, 12개 자동화 테스트, 완전 격리 실행, 기존 파이프라인 78프레임 0-diff 회귀 보고서 |
| [references/](./references/animation-principles.md) | 애니메이션 11대 원칙, 리깅 가이드, 픽셀 렌더링 알고리즘, 시각 검수 체크리스트 |
