# 2D Sprite Decompilation & Rigging Guide

이 문서는 정적인 2D 캐릭터 이미지를 파츠로 분해하고 `RigDefinition`을 설계하는 표준 절차를 정의합니다.

## 1. 파츠 분할 원칙

**따로 움직여야 하는 부위만 분리합니다.** 불필요하게 잘게 쪼개면 관절마다 틈(seam)과 외곽선 깨짐 위험이 급증합니다.

| 아키타입 | 권장 파츠 구성 | 레이어 순서 (뒤 → 앞) |
|---|---|---|
| `biped` | `backAccessory(날개/망토/꼬리)`, `legBack`, `legFront`, `body`, `head`, `weapon` | 뒤 장식 → 뒷다리 → 앞다리 → 몸통 → 머리 → 무기 |
| `quadruped` | `tail`, `legBackFar`, `legFrontFar`, `body`, `legBackNear`, `legFrontNear`, `head` | 꼬리 → 원경 다리 → 몸통 → 근경 다리 → 머리 |
| `amorphous` | `body`, `face` | 몸체 → 얼굴(눈·하이라이트) |
| `winged` / `mechanical` | 위 구성에 `wingBack`, `wingFront`, `turret`, `antenna` 등 자유 부위 추가 | 카메라에서 먼 쪽 → 가까운 쪽 |

### 외곽선 귀속 및 관절 내부 외곽선 제거 규칙
- 바깥쪽 실루엣 외곽선 픽셀은 **그 외곽선이 감싸는 파츠**에 귀속시킵니다.
- **관절 내부 외곽선 제거**: 어깨·목·허리·고관절 등 파츠가 서로 연결되는 내부 경계에는 불필요한 검은 외곽선을 남기지 않고 제거하여, 연결부의 색상과 명암 연속성을 유지합니다.
- 경계가 애매할 때는 "움직일 때 함께 따라가야 덜 어색한 파츠"에 배치합니다.
- `rules`는 **위에서 아래로 첫 일치 우선(first-match-wins)** 입니다. 겹치는 예외 영역(예: 무기 위로 솟은 뿔 끝)을 규칙 최상단에 배치하고, 가장 넓은 기본 영역(예: `body`)을 최하단 `all` 규칙 또는 `defaultPart`로 둡니다.

## 2. 피벗(Pivot) 배치 기준

피벗은 픽셀 덩어리의 중심이 아니라 **실제 회전·신축 관절**에 둡니다.

- **머리**: 목 중심 (턱 아래 중앙)
- **팔 / 팔뚝**: 어깨 또는 팔꿈치
- **다리**: 고관절 (허벅지 최상단 중앙)
- **무기**: 쥔 손(그립) 위치
- **날개 / 망토 / 꼬리**: 몸통에 부착되는 뿌리 점
- **무정형 몸체**: 바닥 접지선 중앙

## 3. 가려진 영역 복원 (Occluded Region Restoration)

단일 시안에서 앞 파츠가 이동하면 뒤 파츠에 빈 구멍이 노출됩니다. 다음 두 방식을 조합해 해결합니다.

1. **`extendHidden` (권장 기본)**: 앞 파츠가 원래 덮고 있던 픽셀 영역에 한해, 뒤 파츠의 인접 내부 색(외곽선 제외)을 `depth` 칸만큼 단계적으로 이어 그립니다. 렌더링 시 빈 공간으로 노출된 메움 픽셀의 가장자리는 `outline` 색으로 자동 마감됩니다.
   - 소형 도트(20~50px): `depth: 2~3`
   - 중/고밀도 도트(70~140px): `depth: 4~6`
2. **선언적 `fillOperations` (보조 보강)**:
   - `copyPart`: 앞 허벅지에 완전히 가려진 뒷 허벅지를 복사할 때
   - `overlapRows`: 무릎·엉덩이 관절 경계를 2~4줄 겹쳐 회전 시 틈을 방지할 때
   - `fillBehindOwner`: 무정형 캐릭터에서 얼굴 파츠 뒤의 몸체 색을 메울 때
   - `fillRect` / `fillFromNeighbor` / `paintPixels`: 소규모 국소 보강

## 4. 시맨틱 그룹(`groups`)과 모션 분리

`RigPartSpec.groups`에 `"upper"`, `"legs"`, `"accessories"` 등의 그룹 태그를 부여하고, `MotionDefinition`에서 `"@upper"`처럼 그룹 타깃을 사용하면 동일한 모션 클립을 다른 캐릭터 리그에도 재사용할 수 있습니다.

## 5. 향후 확장 슬롯 (v0.1 미구현)

`RigDefinition.extensions`에는 향후 버전을 위한 `skeleton` (계층형 FK/IK)과 `meshDeform` 인터페이스가 예약되어 있습니다. v0.1에서는 `parentId`와 `connections`를 메타데이터 및 검증용으로 보존하며, 다관절 연계는 명시적 포즈 또는 헬퍼 함수로 구성합니다.
