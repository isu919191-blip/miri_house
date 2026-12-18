---
name: mirihouse-qa-check
description: >-
  미리하우스 화면을 실제 브라우저로 전수 클릭 검증할 때 사용하는 스킬. 전 평형(18·25·34·45·54)×전 컨셉(전월세 가성비·젠·호텔·화이트·실속형)×전 공간×낮/밤 토글을 320·402·1280 뷰포트에서 누르고 콘솔 에러·깨진 이미지·가로 넘침·금액 일치·무반응 버튼을 검증한다. "QA 돌려줘", "버튼 다 눌러봐", "배포 전 확인", "화면 확인해줘" 같은 지시에 반응한다.
---

# 미리하우스 전수 QA

성욱님 규칙: **"버튼 하나씩 눌러보고 확인해달라니깐."**
"고쳤다"는 말은 금지. **클릭 수·에러 0·깨진 이미지 0·가로 넘침 0px·금액 일치**를 숫자와 스크린샷으로 증명한다.

---

## 1. 검증 매트릭스 (전수)

| 축 | 값 |
| --- | --- |
| 평형 | 18 · 25 · 34 · 45 · 54평 |
| 컨셉 | 전월세 가성비 · 젠 · 호텔 · 화이트 · 실속형 |
| 공간 | 거실 · 주방 · 욕실 · 안방 · 방2 · (45·54평) 방3 · 현관 — 단 **전월세 가성비는 거실·주방·욕실 3개만** 열려야 정상 |
| 낮/밤 | ☀️ 낮 · 🌙 밤(조명 ON) — 모든 공간 |
| 뷰포트 | **320**(소형) · **402**(주력 모바일) · **1280**(데스크톱) |
| 자재 | 각 공간의 모든 자재 카드 1번 이상 클릭(선택→이미지 변경 확인) |

- 예상 조합 수: 올수리 4컨셉×5평형×전공간×2 + 전월세 1컨셉×5평형×3공간×2. 스크립트로 **자동으로 전부** 돌린다. 샘플 몇 개만 누르고 "QA 완료" 금지.
- 탭·버튼·토글·뒤로가기·모달 열기/닫기·CTA도 클릭 대상에 포함한다.
- 새 기능이 생기면 그 기능의 모든 상태도 매트릭스에 추가한다.

---

## 2. 판정 기준 (하나라도 실패면 FAIL)

| # | 항목 | 기준 |
| --- | --- | --- |
| 1 | 콘솔 에러 | `console.error` **0건** |
| 2 | 페이지 예외 | `pageerror` **0건** |
| 3 | 실패 요청 | `requestfailed` 및 4xx/5xx **0건** |
| 4 | 깨진 이미지 | `<img>` 중 `complete && naturalWidth===0` **0건** (배경 이미지도 네트워크 200 확인) |
| 5 | 가로 넘침 | `documentElement.scrollWidth <= window.innerWidth` (320·402·1280 전부, 초과 **0px**) |
| 6 | 무반응 버튼 | 모든 버튼 클릭 시 **무언가 변한다**: 이미지 src/해시, `aria-pressed/selected`, 활성 클래스, 화면, 또는 금액. 무반응 **0건** |
| 7 | 이미지 변경 | 자재·공간·컨셉·평형·낮밤 변경 시 기대한 이미지가 **실제로 바뀐다**(src 또는 캐시버스터 비교). 단 "시안 컷 준비 중" 라벨이 있는 예외 항목은 제외하고 목록에 남김 |
| 8 | 상태 누수 | 새 진입 시 이전 단지·모드·컨셉이 남지 않는다. 컨셉→평수→우리집 연결값만 이어진다 |
| 9 | 금액 불변식 | 진입가 == 컨피규레이터 초기 총액, 라인 합 == 총액, 18·25·34·45·54평 전부 일치. `NaN`·`0원`·음수 **0건** |
| 10 | VAT | 화면 전체 텍스트에 `VAT 별도`·`부가세 별도`·`+세금` **0건**. 금액마다 `VAT 10% 포함` 고지 존재 |
| 11 | 필수 문구 | `추가금 0원`, `정산 · 안심 구조`, `실영수증`, `차액 100% 환불`, `무이자 할부`, `분위기 참고용 시안`, 계약 배지(1,500만 기준: 미만/이상) — 견적 화면에 존재 |
| 12 | 금지 문구 | `싸구려`, `50평+`, `추가금(현장)` 안내 문구 **0건** |
| 13 | 밤 토글 | 모든 공간에서 낮↔밤 전환 시 이미지 또는 감광 레이어가 변하고, 밤 컷이 없으면 `밤 · 조명 톤` 라벨 |
| 14 | 접근성 | 콘텐츠 이미지 `alt`, 토글 `aria-pressed`, 터치 타깃 44px 이상(주요 버튼) |
| 15 | 전환 | 화면·탭 전환에 transition/animation 존재(0ms 즉시 교체 아님), `prefers-reduced-motion`에서 꺼짐 |
| 16 | 성능 | 모바일에서 960px 초과 이미지 로드 없음, 총 전송량 과도(수십 MB) 아님, 첫 화면 3초 내 주요 버튼 클릭 가능 |

---

## 3. 도구

- **Playwright MCP** — 눈으로 확인할 때: 화면 캡처, 특정 요소 클릭, 스크린샷 저장.
- **Playwright 스크립트** — 전수 매트릭스는 스크립트로 돌린다. `qa/` 폴더에 날짜·기능별로 둔다. (기존 프로토타입 방식: `qa/qa.py`, `qa/qa_photo_first.py`)
- 결과 폴더: `qa/<YYYY-MM-DD>-<기능>/` — 스크린샷(`mobile-402-*.png`, `desktop-1280-*.png`, `small-320-*.png`)과 `report.json`.

### 스크립트 골격 (Python Playwright 예시)

```python
# qa/tam_full_qa.py — 전 평형×전 컨셉×전 공간×낮/밤 전수 클릭
import json, re
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
PY = [18, 25, 34, 45, 54]
CONCEPTS = ["rental", "zen", "hotel", "white", "practical"]
SPACES = ["living", "kitchen", "bath", "master", "room2", "room3", "entry"]
VIEWPORTS = [("small-320", 320, 800), ("mobile-402", 402, 874), ("desktop-1280", 1280, 900)]
BANNED = ["VAT 별도", "부가세 별도", "싸구려", "50평+"]
REQUIRED = ["추가금 0원", "실영수증", "차액 100% 환불", "무이자 할부", "VAT 10% 포함"]

def check_page(page, errors, bad_imgs, overflows, label):
    errors.extend(page.evaluate("window.__qaErrors || []"))
    broken = page.evaluate("""() => [...document.images]
        .filter(i => i.complete && i.naturalWidth === 0).map(i => i.src)""")
    bad_imgs.extend([(label, b) for b in broken])
    ow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    if ow > 0:
        overflows.append((label, ow))
    return page.inner_text("body")

def main():
    report = {"clicks": 0, "errors": [], "bad_images": [], "overflows": [],
              "unresponsive": [], "price_mismatch": [], "banned": [], "missing": []}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for vp_name, w, h in VIEWPORTS:
            ctx = browser.new_context(viewport={"width": w, "height": h})
            page = ctx.new_page()
            page.on("console", lambda m: report["errors"].append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: report["errors"].append(str(e)))
            page.on("requestfailed", lambda r: report["errors"].append(f"REQFAIL {r.url}"))
            page.goto(BASE, wait_until="networkidle")

            for py in PY:
                for c in CONCEPTS:
                    for sp in SPACES:
                        # 1) 화면 진입·컨셉·평형·공간 선택 (프로젝트의 실제 셀렉터로 교체)
                        # 2) 낮/밤 토글 각각 클릭하며 이미지 src 해시가 바뀌는지 기록
                        # 3) 각 자재 카드 클릭 → 이미지/선택상태 변화 확인
                        # 4) 무반응 버튼: 클릭 전후 스냅샷(이미지src, 클래스, 텍스트) 비교
                        ...
                        report["clicks"] += n
                        body = check_page(page, report["errors"], report["bad_images"],
                                          report["overflows"], f"{vp_name}/{py}/{c}/{sp}")
                        for b in BANNED:
                            if b in body: report["banned"].append((py, c, b))
                        page.screenshot(path=f"qa/out/{vp_name}-{py}-{c}-{sp}.png")

            ctx.close()
        browser.close()
    json.dump(report, open("qa/out/report.json", "w"), ensure_ascii=False, indent=2)
    assert not report["errors"] and not report["bad_images"] and not report["overflows"], report

if __name__ == "__main__":
    main()
```

- 셀렉터·경로는 실제 프로젝트에 맞게 바꾼다. 이미지 변경은 `src` 문자열이 아니라 **로드된 이미지 해시**(`b64`/`etag`/element screenshot hash)로 비교해야 같은 파일명 덮어쓰기에도 잡힌다.
- 금액 검증은 별도 테스트로: `src/lib/pricing` 단위 테스트(진입가 == 초기 총액, 라인 합 == 총액, 환불 계산) + 화면 견적서 텍스트 파싱.
- MCP로는 대표 3~4컷을 직접 캡처해 **눈으로** 확인한다(글자 겹침, 잘림, 대비).

---

## 4. 실행 순서

1. **변경 전 베이스라인**을 잡는다(가능하면): 클릭 수·스크린샷.
2. 변경 후 **빌드/서버**를 띄우고 스크립트를 돌린다. 320·402·1280 전부.
3. 실패 항목은 원인을 찾아 고치고 **전체 스위트를 다시** 돌린다(실패 항목만 재실행 금지 — 회귀 확인).
4. 실패가 남으면 FAIL로 보고하고, 지어내지 않는다.
5. 보고 형식:

```
### QA 결과 — PASS / FAIL
- 클릭: N회 (평형5 × 컨셉5 × 공간×낮밤 × 뷰포트3)
- 콘솔 에러: 0 / 깨진 이미지: 0 / 가로 넘침: 0px
- 무반응 버튼: 0 / 금액 불일치: 0 / 금지 문구: 0
- 확인된 예외(이미지 컷 준비 중): ...
- 스크린샷: qa/<날짜>-<기능>/...
- 남은 실패(있으면): 항목·재현 경로·원인
```

---

## 5. 자주 놓치는 버그 (체크리스트에 추가)

- 탭은 바뀌는데 **이미지가 안 바뀜** (2026-12-12 전월세 타워형·욕실 버그)
- 이전 단지/모드/컨셉 선택이 남아 다른 컨셉 화면에 표시됨
- 금액이 STEP 1 카드와 견적서에서 다름
- 옵션 칩 금액과 실제 총액 증감이 다름 — 확정 규칙(2026-12-14)은 칩 = 총액 증감(VAT·공과잡비 5% 포함). 칩을 누르기 전후 총액 차이와 칩 금액이 1만 원 단위까지 같아야 PASS
- 밤 토글이 일부 공간에서만 동작
- 모바일 320px에서 금액/라벨 가로 넘침
- 스크롤 중 sticky CTA가 콘텐츠를 가림
- 뒤로가기 후 상태 복원이 잘못됨
- 이미지 lazy 로드 전 빈 회색 박스가 남음
- 새 이미지의 구도가 기준 컷과 달라 비교가 안 됨

---

## 6. "QA 돌려줘" 최소 세트

전체 스위트가 오래 걸리면 최소한 아래는 반드시 포함한다:
- 5평형 × 5컨셉 진입 → 견적 화면 진입(총액 일치)
- 대표 평형(34평)의 전 공간 × 전 자재 카드 × 낮/밤 × 3뷰포트
- 320px 전 평형 첫 화면·견적 화면 가로 넘침
- 금지/필수 문구 grep
- 콘솔 에러·깨진 이미지 0
