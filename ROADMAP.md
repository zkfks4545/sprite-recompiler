# Sprite Recompiler Roadmap

이 문서는 v0.1에서 실제 구현·검증된 범위와 향후 버전에서 확장할 기능을 명확히 구분합니다.

## v0.1 — 독립 코어 및 도트 리깅 파이프라인 (현재 버전)

- [x] 공통 데이터 규격 7종 정의 (`schemas/*.schema.json`)
- [x] 순수 TypeScript PNG/GIF89a 코덱 및 결정론적 픽셀 그리드 코어
- [x] `ImageAnalyzer` 및 확대 도트 격자 복원기(`grid-restorer.ts`)
- [x] `ImageDecompiler` (규칙 엔진 + 외부 마스크 + 선언적 채우기 + `extendHidden`)
- [x] `RigBuilder` (이족/무정형/사족 체형 지원, 제약, 시맨틱 그룹, 부착점)
- [x] `MotionComposer` (클립/키포즈/지속시간/이벤트/이징 보간/선택적 모션 템플릿)
- [x] 교체 가능한 `SpriteCompiler` 및 `PixelRenderer` (역변환, 4×4 회전 다수결, 다리 기울이기, 외곽선 마감)
- [x] `QualityValidator` (조각 분리, 잘림, 투명도, 중복 프레임, 팔레트, 기준점, 루프 연결성; 자동 vs 시각 검수 분리)
- [x] `Exporter` (PNG 시퀀스, 시트, GIF89a, 파츠 PNG, JSON 메타데이터)
- [x] 독립 CLI 및 브라우저 프리뷰 워크벤치 (`scripts/cli.ts`, `preview/`)
- [x] 범용 테스트 예제 3종 (`knight-biped`, `jelly-blob`, `robo-hound`) 및 자동화 테스트 스위트

## v0.2 — 계층형 리깅 & 모션 확장

- [ ] **계층형 본 FK 솔버 (`IFkHierarchySolver`)**: `parentId` 기반 누적 월드 변환 및 본 체인 회전
- [ ] **2-Bone IK 솔버 (`IIkSolver`)**: 발 접지 고정 및 무기/손 타깃 추적
- [ ] **모션 리타게팅**: 서로 다른 비율의 호환 리그 간 보폭·진폭 자동 스케일링
- [ ] **스미어 프레임 & 파츠 스왑**: 특정 프레임에서 파츠 이미지 교체(`partSwap`) 공식 스키마 지원
- [ ] **관절 연결·발 접지 정량 검증기**: `IJointContinuityValidator`, `IFootGroundingValidator` 기본 구현

## v0.3 — 멀티 렌더러 & 입력 포맷 확장

- [ ] **High-resolution RGBA Renderer (`highres-rgba`)**: 고해상도 일러스트용 바이리니어/바이큐빅 및 알파 프리멀티플라이 합성
- [ ] **Mesh Deformation Renderer (`mesh-deform`)**: 2D 케이지/삼각형 메시 스키닝 변형
- [ ] **추가 입력 포맷**: WebP / PSD 레이어 직접 가져오기 (선택적 플러그인 또는 어댑터)

## v0.4 — 엔진 어댑터 & 선택적 외부 스킬 연동

- [ ] **Phaser 3 Exporter Adapter**: Texture Atlas + Animation JSON 출력
- [ ] **Unity Exporter Adapter**: Sprite Slice 가이드 + AnimationClip 메타데이터 출력
- [ ] **Godot Exporter Adapter**: `SpriteFrames` (`.tres`) 리소스 출력
- [ ] **선택적 외부 스킬 연동**: 자동 파츠 세그멘테이션(`IExternalPartSegmenter`) 및 가려진 영역 인페인팅(`IExternalInpainter`) 어댑터 예제
