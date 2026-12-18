# 미리하우스 — 클로드 코드 스킬 + 적용 패키지

클로드 코드(Claude Code) 프로젝트 루트에 그대로 복사하면 되는 규칙·스킬 모음입니다.

```
CLAUDE.md                               ← 프로젝트 최상위 규칙 (매 세션 자동 로드)
.claude/skills/
  mirihouse-brand-ui/SKILL.md           ← 다크 쇼룸 UI·전환·모바일 퍼스트·선택 자재 즉시 시각화
  mirihouse-pricing-vat/SKILL.md        ← VAT 10% 포함·거품 뺀 턴키·무이자 할부·실영수증 100% 환불
  mirihouse-ai-flow/SKILL.md            ← 1번 사진 한 장 → 2번 도면·주소, nano-banana3 3단계
  mirihouse-site-ops/SKILL.md           ← 추가금 0원·현장 노트·신호등·6단계 검수·1,500만 기준 계약
  mirihouse-qa-check/SKILL.md           ← 전 평형×전 컨셉×전 공간×낮/밤 전수 클릭 QA
```

## 적용 방법

### Mac / Linux
```bash
cd /path/to/your-project          # 클로드 코드 프로젝트 폴더
unzip -o ~/Downloads/mirihouse-claude-code-skills.zip -d .
# 이미 .claude 폴더가 있으면 겹치지 않게 확인:
#   ls -a .claude/skills
# 클로드 코드 실행
claude
```

### Windows (PowerShell)
```powershell
cd C:\path\to\your-project
Expand-Archive -Path "$env:USERPROFILE\Downloads\mirihouse-claude-code-skills.zip" -DestinationPath . -Force
claude
```

클로드 코드 안에서도 복사하게 시킬 수 있습니다.
```
이 zip 파일을 열어서 CLAUDE.md 와 .claude/skills 폴더를 이 프로젝트 루트에 그대로 복사해줘: <zip 파일 경로>
```

## 스킬 부르기 예시

클로드 코드 대화창에 그대로 입력하면 됩니다. (이름을 몰라도 일반 문장으로 시켜도 스킬 설명을 보고 알아서 골라 씁니다.)

| 입력 | 하는 일 |
| --- | --- |
| `/mirihouse-brand-ui` | 다크 쇼룸 토큰·전환·모바일 반응형 점검·수정 |
| `/mirihouse-pricing-vat 견적 화면에 실영수증 환불 구조 넣어줘` | VAT 포함 금액·정산 블록·환불 로직 반영 |
| `/mirihouse-ai-flow 첫 화면은 사진 한 장으로, 도면은 두 번째로` | 사진 우선 STEP 01·도면·주소 STEP 02 흐름 |
| `/mirihouse-site-ops 현장 노트 신호등 색 기준 잡아줘` | 현장 노트·신호등 🟢🟡🔴·검수 규칙 적용 |
| `/mirihouse-qa-check` | 전 평형×전 컨셉×전 공간×낮/밤 전수 클릭 QA |
| `견적 화면 고쳐줘` | pricing-vat + brand-ui + qa-check를 이어서 실행 |
| `QA 돌려줘` | 전수 QA 실행 후 클릭 수·에러·넘침·금액 불일치 보고 |
| `모든 평형에 적용해줘` | 18·25·34·45·54평 전부에 반영 후 매트릭스 확인 |

## 함께 쓰면 좋은 MCP 2종 (선택)
- **Playwright MCP** — 실제 브라우저 클릭·스크린샷 확인
- **Context7 MCP** — 최신 라이브러리 문서 조회

설정 예시:
```bash
claude mcp add playwright npx @playwright/mcp@latest
claude mcp add context7 npx -y @upstash/context7-mcp@latest
```

## 참고
- 프로토타입 인수인계(`CLAUDE_HANDOFF.md`, `preview-house-configurator/`, `miri-site-manager/`, `docs/`)는 별도 패키지 `mirihouse-claude-code-handoff.zip`에 있습니다.
- 대화가 길어지면 `/clear`로 컨텍스트를 비우세요. 규칙은 매 세션 `CLAUDE.md`에서 다시 읽힙니다.
