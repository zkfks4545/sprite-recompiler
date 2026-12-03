# Adapters & Optional External Extensions

Sprite Recompiler의 코어 엔진은 특정 게임 엔진이나 외부 AI 스킬 없이 완전히 독립적으로 실행됩니다.
이 디렉터리는 향후 선택적 확장을 연결하기 위한 어댑터 계약(`external-skill-hooks.ts`)을 정의합니다.

## 1. 게임 엔진 전용 출력 어댑터 (향후 확장)

현재 v0.1 Exporter는 엔진 중립적인 표준 포맷(`sheet.png`, `frames/*.png`, `gifs/*.gif`, `metadata.json`)을 출력합니다.
아래 엔진 전용 포맷 변환 어댑터는 v0.1에 구현되지 않았으며, `IEngineExportAdapter` 인터페이스를 통해 별도로 추가할 수 있습니다.

- **Phaser 3 Adapter** (예정): Texture Atlas JSON + Animation Config 생성
- **Unity Adapter** (예정): Sprite Slice 메타데이터(`.meta` 가이드) / AnimationClip JSON 생성
- **Godot Adapter** (예정): `SpriteFrames` (`.tres`) 리소스 생성

## 2. 외부 스킬 연동 원칙

외부 이미지 생성, 자동 파츠 분할, 가려진 영역 인페인팅, 시각 검수 스킬은 **필수 의존성이 아닙니다**.

- 코어 모듈로 해결 가능한 작업(확보된 원화의 격자 복원, 규칙/마스크 기반 분할, `extendHidden` 이어 그리기, 프레임 컴파일, 자동 품질 검사)은 자체 엔진으로 처리합니다.
- 원화가 제공되지 않아 단일 캐릭터 원화 시안을 먼저 확보해야 하거나, 자체 모듈만으로 해결이 어려운 경우(예: 1장짜리 시안에 전혀 없는 뒷모습 생성, 복잡한 프레임별 재작화, 고해상도 자동 세그멘테이션)에는 외부 이미지 생성·분할 스킬을 선택적으로 호출합니다. 단, 원화 시안 확보에 실패하면 파츠 역순 제작이나 절차적 도형 코드로 우회하지 않고 즉시 중단·보고합니다.
- 외부 코드나 문서를 이 저장소에 포함할 경우 반드시 라이선스 호환성을 사전에 확인합니다.
