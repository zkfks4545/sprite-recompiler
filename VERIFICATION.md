# Verification & Regression Report — Sprite Recompiler v0.1.0

작성일: 2026-12-03
실행 환경: Node.js `v24.16.0`, npm `10.2.5`, TypeScript `~5.9.3` (Windows)

---

## 1. 검증 항목 요약

| 검증 영역 | 실행 명령 / 방법 | 결과 | 비고 |
|---|---|---|---|
| 정적 타입 검사 | `npm run typecheck` (`tsc --noEmit`) | **PASS** | `strict: true`, `erasableSyntaxOnly: true`, 에러 0건 |
| 단위·통합·결정론 테스트 | `node --test tests/*.test.ts` | **PASS (12/12)** | 코덱, 분석/격자복원, 분해, 3체형 컴파일/출력, 결함검출, CLI/프리뷰 서버 |
| 원본 프로젝트 비의존 격리 실행 | `%TEMP%\sprite-recompiler-isolated-check`로 복사(`node_modules` 제외) 후 테스트 & 예제 3종 빌드 | **PASS** | 원본 게임 프로젝트 및 외부 패키지 없이 12/12 테스트 및 3종 번들 빌드 성공 |
| 기존 파이프라인 회귀 검증 (픽셀 일치) | 기존 게임 프로젝트 6종 리그(78프레임) 대비 `decompileSprite` + `PixelRenderer` 출력 비교 | **PASS (78/78 프레임, 0 픽셀 차이)** | `imp`(13), `slime`(13), `goblin`(13), `human-warrior`(13), `vampire`(6), `succubus`(20) |
| 실제 확대 PNG 격자 복원 검증 | 실제 확대 시안 PNG(`1354×1161`) 대상 `analyzeImage` + `restorePixelGrid` 실행 | **PASS** | `recommendedStrategy=pixel-grid-restoration`, `46×40` 격자·54색 팔레트 복원 확인 |
| 원본 게임 프로젝트 무훼손 확인 | 상위 저장소 `git status -sb` 및 `git diff --stat` | **PASS** | 기존 추적 파일 변경 0건, 신규 미추적 디렉터리 `sprite-recompiler/`만 존재 |
| 브라우저 시각 검수 (Preview UI) | Preview HTTP 서버 HTTP 200 응답·HTML/JSON/PNG 제공은 자동 검증 완료; 실제 브라우저 화면 눈 검수는 수동 단계 | **PENDING (시각 검수 대기)** | 자동 검사 통과만으로 자연스러움을 단정하지 않음 |

---

## 2. 테스트 스위트 상세 (`tests/*.test.ts`)

1. **`tests/codec.test.ts`**
   - PNG 인코딩/디코딩 라운드트립 및 바이트 결정론 검증
   - GIF89a 애니메이션 인코딩(헤더, 투명도, 루프 확장, 트레일러, 결정론) 검증
2. **`tests/analyzer.test.ts`**
   - 네이티브 도트 이미지 분석(`direct-pixel-grid`, 경계, 고유 색 수) 검증
   - 20배 확대·오프셋 시프트 합성 시안 대상 격자 오프셋 추정 및 원본 100% 픽셀 복원 검증
3. **`tests/decompiler.test.ts`**
   - 선언적 규칙 엔진 + `extendHidden` 이어 그리기(빈 배경 비침범 포함) 검증
   - 외부 색상 매핑 마스크 이미지(`maskImage` + `maskColorMap`) 분해 검증
4. **`tests/pipeline-examples.test.ts`**
   - 3종의 서로 다른 범용 테스트 아키타입(`knight-biped` 이족, `jelly-blob` 무정형, `robo-hound` 사족)을 동일 엔진으로 컴파일·검증·출력
   - 모든 프레임의 반복 실행 결정론(픽셀 버퍼 일치) 확인
   - `motion.json`만 독립 수정 시 `source`/`rig` 수정 없이 대상 프레임만 갱신됨을 확인
   - 미구현 렌더러 스텁(`highres-rgba`, `mesh-deform`) 호출 시 명시적 예외 발생 확인
5. **`tests/validator.test.ts`**
   - 의도적으로 주입한 결함 4종(`DETACHED_FRAGMENT`, `FRAME_BORDER_TOUCH`, `DUPLICATE_CONSECUTIVE_FRAME`, `LOOP_DUPLICATE_BOUNDARY`) 검출 확인
   - 확장 검증기 인터페이스(`IJointContinuityValidator`, `IFootGroundingValidator`) 호출 확인
6. **`tests/cli-preview.test.ts`**
   - `cli.ts`의 `pipeline`, `analyze`, `decompile`, `validate` 명령 엔드-투-엔드 실행 확인
   - `serve-preview.ts` 로컬 서버 기동 후 `/`, `/bundle/preview-bundle.json`, `/bundle/sheet.png` HTTP 200 응답 검증

---

## 3. 기존 파이프라인 픽셀 회귀 검증 결과

추출 전 기존 엔진의 6개 캐릭터 리그 전체 프레임과 `sprite-recompiler`의 `decompileSprite` + `PixelRenderer` 출력을 픽셀 단위로 1:1 비교한 결과입니다.

| 대상 리그 | 검증 프레임 수 | 포함 기능 | 픽셀 불일치 수 |
|---|---:|---|---:|
| `imp` | 13 | 8파츠, `shearLegs`, `strideHide`, `glow` + 반짝임, 4×4 회전 다수결 | **0** |
| `slime` | 13 | 2파츠, `repairOutline`, 스쿼시/스트레치 스케일링 | **0** |
| `goblin` | 13 | 9파츠, `repairOutline`, `shearLegs`, `strideHide`, 팔뚝 `sx` 신축 | **0** |
| `human-warrior` | 13 | 7파츠, `shearLegs`, 팔-검 연계 회전/신축 | **0** |
| `vampire` | 6 | 11파츠, `extendHidden`, `glow` | **0** |
| `succubus` | 20 | 12파츠, `extendHidden`, `solidColor`, `filledOutline` 내부 외곽선 치환 | **0** |
| **합계** | **78** | **추출 대상 도트 렌더링 기능 전체** | **0** |

> 참고: 배포용 `sprite-recompiler` 저장소 자체에는 기존 게임 프로젝트의 코드나 에셋 참조를 포함하지 않았습니다.

---

## 4. 구현 완료 vs 미구현 확장 기능 구분

### 실제 실행 및 테스트로 확인된 기능 (v0.1)
- PNG/GIF89a 순수 TypeScript 코덱
- 이미지 분석(`ImageAnalyzer`) 및 확대 도트 격자 복원(`grid-restorer.ts`)
- 규칙/마스크 기반 파츠 분해, 선언적 `fillOperations`, `extendHidden` 가려진 영역 이어 그리기
- 범용 리그 빌더(`RigBuilder`) 및 이족/무정형/사족 아키타입 처리
- 분리된 모션 정의(`MotionDefinition`), 시맨틱 그룹(`@upper`), 선택적 템플릿, 이징 보간
- `PixelRenderer` 기반 프레임 컴파일 및 부착점 궤적 계산
- 자동 품질 검사(`QualityValidator`)와 자동/시각 검수 상태 분리
- 엔진 중립 번들 출력(PNG 시퀀스, 시트, GIF, 파츠 PNG, JSON)
- 독립 CLI 및 독립 프리뷰 HTTP 서버/UI

### 확장 인터페이스만 마련된 미구현 기능 (v0.2+ 예정)
- `highres-rgba` 렌더러 (`HighResRgbaRendererStub`)
- `mesh-deform` 렌더러 (`MeshDeformationRendererStub`)
- 계층형 본 FK/IK 솔버 (`IFkHierarchySolver`, `IIkSolver`, `IMeshDeformer`)
- 관절 연결·발 접지 정량 검증기 기본 구현 (`IJointContinuityValidator`, `IFootGroundingValidator`)
- AI/ML 기반 자동 파츠 세그멘테이션 및 인페인팅 (`adapters/external-skill-hooks.ts`)
- Phaser / Unity / Godot 전용 메타데이터 출력 어댑터 (`IEngineExportAdapter`)
- 모션 리타게팅 자동 비율 보정
