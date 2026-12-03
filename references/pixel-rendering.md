# Pixel Grid Restoration & Deterministic Pixel Rendering

이 문서는 `ImageAnalyzer`의 도트 격자 복원 알고리즘과 `PixelRenderer`의 프레임 컴파일 알고리즘 명세를 정리합니다.

## 1. 확대 도트 시안 격자 복원 (`engine/analyzer/grid-restorer.ts`)

AI 이미지 생성기나 리사이즈 툴에서 나온 확대 픽셀아트는 도트 한 칸이 수십 픽셀로 확대되어 있고 경계에 번짐(안티앨리어싱)이 섞여 있습니다.

### 단계 1: 경계 히스토그램 및 오프셋 탐색
- 인접 픽셀 간 RGBA 맨해튼 거리 `|dR| + |dG| + |dB| + |dA| > 90`인 경계 횟수를 열(`col[x]`)과 행(`row[y]`)으로 누적합니다.
- 후보 칸 크기 `p`에 대해 시작 오프셋 `off ∈ [0, p)`를 `0.25` 간격으로 스캔하며, 격자선 위치 `r = round(off + k * p)`에서 `edge[r] + 0.5 * (edge[r-1] + edge[r+1])`의 합을 최대화합니다.
- **주의**: 작은 `p`는 격자선 개수가 많아 원점수가 높게 나오므로, 격자선 수로 나눈 정규화 점수(`normalizedScore`)와 런-렝스(run-length) 빈도를 함께 고려하고 상위 후보 2~4개를 복원해 **반드시 눈으로 비교**합니다.

### 단계 2: 칸 중앙 40% 다수결 샘플링
- 각 격자 칸 `(q, r)`의 경계 번짐을 피하기 위해 중앙 `0.3 ~ 0.7` 영역(가운데 40%)만 샘플링합니다.
- 알파 `< 128` 픽셀이 절반을 초과하면 투명(`null`) 처리합니다.
- 불투명 픽셀은 RGB 상위 4비트(`>> 4`) 버킷으로 묶어 최빈 버킷의 평균 RGB를 채택합니다.

### 단계 3: 팔레트 병합 및 여백 정리
- 빈 외곽 행/열을 잘라내되 1도트 여유(`trimMargin = 1`)를 남깁니다.
- 맨해튼 RGB 거리 `<= mergeDistance`(기본 30)인 근접 색상을 하나로 합쳐 팔레트와 글자 격자(`rows`)로 저장합니다.
- 줄 길이가 다를 수 있으므로 읽을 때는 반드시 `(x, y)` 좌표로 인덱싱합니다.

## 2. 결정론적 픽셀 프레임 렌더링 (`engine/renderer/pixel-renderer.ts`)

`PixelRenderer`는 모션 엔진과 분리된 교체 가능 렌더러(`ISpriteRenderer`)입니다.

### 역변환 샘플링 (Inverse Transform Sampling)
출력 픽셀 `(X, Y)`마다 원본 파츠 좌표 `(srcX, srcY)`를 역계산하므로 이동·회전·확대 시 내부 구멍이 생기지 않습니다.

```text
ox = fx - pad.left - dx - pivotX
oy = fy - pad.top  - dy - pivotY
rx = ox * cos(-rot) - oy * sin(-rot)
ry = ox * sin(-rot) + oy * cos(-rot)
srcX = round(rx / sx + pivotX)
srcY = round(ry / sy + pivotY)
```

### 회전 시 4×4 서브픽셀 다수결 vs 비회전 최근접 샘플링
- **`rot === 0`**: 단일 최근접 샘플링으로 원본 도트를 1픽셀 손상 없이 보존합니다.
- **`rot !== 0`**: 픽셀 내부를 `4×4 = 16`개 지점으로 세분 샘플링(`subpixelSamples = 4`)하여, 칠해진 지점이 30% 이상(`majorityThreshold = 0.3`)일 때 최빈 색상을 선택합니다. 이를 통해 1도트 굵기의 사선(무기 자루, 안테나, 꼬리)이 점선처럼 끊기는 현상을 방지합니다.

### 다리 기울이기 (`shearLegs`)
- `t = clamp((sy - hipRow) / (footRow - hipRow), 0, 1)`
- `hip = foot * hipFollow`
- `dx = round(hip + (foot - hip) * t)`
- `dy = sy >= kneeRow ? -lift : 0`
- 위 줄(`sy = 0`)부터 아래로 스캔해 들어 올린 무릎 아래가 허벅지 위에 자연스럽게 겹치도록 합니다.

### 노출 단면 외곽선 마감 (`extendHidden`)
- `extendHidden`으로 채워진 픽셀(`fromFill === 1`)이 최종 프레임에서 투명 배경과 4방향으로 맞닿아 노출되면 `extendHidden.outline` 색으로 테두리를 그어 잘린 단면을 방지합니다.

## 3. 렌더러 확장 구조

`highres-rgba`(고해상도 부드러운 RGBA 보간) 및 `mesh-deform`(메시 변형)은 `ISpriteRenderer` 인터페이스로 분리되어 있으며, v0.1에서는 `PixelRenderer`만 구현되어 있습니다.
