# Quality Validation & Visual Inspection Checklist

Sprite Recompiler는 **자동 구조 검사(`automatedStatus`)**와 **시각적 검수(`visualReviewStatus`)**를 엄격히 분리합니다.
자동 검사를 모두 통과(`pass`)했더라도 애니메이션이 자연스럽다고 단정하지 않으며, 반드시 Preview 환경에서 시각 검수를 거쳐야 합니다.

## 1. 자동 검사 항목 (`engine/validator/index.ts`)

| 코드 | 카테고리 | 심각도 | 검사 내용 |
|---|---|---|---|
| `ANCHOR_BOUNDS` | `anchor` | error | 기준점(anchor)이 프레임 영역 내에 있는지 확인 |
| `EMPTY_FRAME` | `transparency` | error | 완전히 비어 있는 투명 프레임 검출 |
| `NO_TRANSPARENCY` | `transparency` | warn | 투명 픽셀이 전혀 없는 불투명 배경 프레임 경고 |
| `FRAME_BORDER_TOUCH` | `clipping` | warn | 캐릭터 픽셀이 프레임 외곽선(0 또는 width-1/height-1)에 닿아 잘림 위험이 있는지 확인 |
| `DETACHED_FRAGMENT` | `fragmentation` | error | 8방향 BFS 연결 덩어리 수가 기준(원본 포즈)보다 늘어난 경우 검출 및 최소 조각 좌표 출력 |
| `DUPLICATE_CONSECUTIVE_FRAME` | `duplicate-frame` | warn | 인접한 두 프레임이 픽셀 단위로 완전히 동일한 경우 경고 |
| `UNEXPECTED_COLORS` | `palette` | warn | 원본·메움·발광 팔레트에 없는 예기치 않은 잡색 경고 |
| `LOOP_DUPLICATE_BOUNDARY` | `loop-continuity` | warn | 반복 클립의 첫 프레임과 마지막 프레임이 동일해 루프 끊김(double-hold)을 유발하는지 경고 |
| `LOOP_CENTROID_JUMP` | `loop-continuity` | warn | 반복 클립의 마지막→첫 프레임 전환 시 무게중심 급변 검출 |

## 2. 필수 시각 검수 체크리스트 (Preview Workbench)

`node scripts/cli.ts preview <exported-dir>` 실행 후 아래 항목을 확인합니다.

- [ ] **6x 이상 확대 정지 검수**: 프레임 단위(`Prev`/`Next`)로 넘기며 머리·몸통·팔다리 이음매에 1px 틈이나 떠다니는 외곽선이 없는가?
- [ ] **가려진 영역 확인**: 무기·팔·다리가 크게 움직일 때 뒤쪽 파츠에 빈 구멍이나 부자연스러운 절단면이 보이지 않는가?
- [ ] **회전 선 보존**: 회전한 무기 자루·꼬리·안테나가 점선처럼 끊기지 않았는가?
- [ ] **1x 실제 크기 재생**: 확대하지 않은 실제 크기에서도 대기·이동·공격 실루엣이 명확하게 읽히는가?
- [ ] **기준점 및 접지감**: Anchor & Baseline 오버레이를 켰을 때 걷기·대기 중 발 바닥이 수평선에서 부자연스럽게 뜨거나 미끄러지지 않는가?
- [ ] **루프 자연스러움**: 반복 클립(`loop: true`)이 끝에서 처음으로 돌아갈 때 튐(hitch)이나 멈춤이 없는가?
- [ ] **원본 화풍 일관성**: 파츠 변형으로 인해 얼굴 표정·눈·핵심 디테일이 뭉개지지 않았는가?

## 3. 문제 발생 시 진단 및 수정 매핑

| 증상 | 주요 원인 | 수정 위치 |
|---|---|---|
| 한 프레임에만 1~2px 조각이 떨어짐 (`DETACHED_FRAGMENT`) | 외곽선 일부가 인접 파츠 규칙에 잘못 분류됨 | `part-rules.json` 최상단에 예외 규칙 추가 |
| 프레임 끝이 잘림 (`FRAME_BORDER_TOUCH`) | 회전/이동 범위에 비해 패딩이 부족함 | `project.json`의 `render.padding` 확대 |
| 파츠 이동 시 뒤쪽 구멍 노출 | 가려진 영역 메우기 부족 | `part-rules.json`의 `extendHidden.depth` 증가 또는 `fillOperations` 보강 |
| 걷기 중 발이 교차하지 않음 | 두 다리 중심 간격이 보폭보다 넓음 | `motion.json`의 `stride` 중심을 안쪽으로 조정 |
| 루프 전환 시 1프레임 멈춘 듯 보임 | 마지막 프레임이 첫 프레임과 동일함 | `motion.json`에서 중복 끝 프레임 제거 및 중간 위상으로 마감 |
