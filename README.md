# Pinit UI design

[pinit-fe](https://github.com/Pinit-Scheduler/pinit-fe)와 같은 화면에서 UI를 검토하고 바꿔 보는 비공개 저장소입니다. 화면 코드는 pinit-fe 소스를 그대로 가져온 것이며, 데이터는 브라우저 안의 예시(mock) API로만 동작합니다.

- 기준 FE: `Pinit-Scheduler/pinit-fe` 브랜치 `claude/split-report` `7a5fe86` (2026-12-26, `master` `945cd5fc` 위. 쪼개기 보고서 화면으로 아직 병합 전이다. 병합되면 그 커밋으로 바꾼다)

## 실행

```sh
npm install
npm start
```

http://127.0.0.1:4173 을 열고 예시 계정 `demo` / `demo1234`로 로그인합니다. `.env`의 `VITE_USE_MOCK_API=true` 때문에 실제 서버에 연결하지 않습니다. mock은 개발 서버에서만 켜지므로 화면 확인은 `npm start`로 합니다.

## FE와 맞추기

FE가 바뀌면 같은 경로의 파일을 FE의 새 커밋으로 다시 가져오고 위 기준 커밋을 바꿉니다.

```sh
git -C ../pinit-fe archive <commit> -- src public tests qa index.html package.json package-lock.json tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts eslint.config.js .gitignore vercel.json | tar -x
```

`package.json`의 이름과 `start` 스크립트는 이 저장소 값으로 유지합니다.

가져온 뒤 FE에 없는 `src/`·`tests/`·`qa/` 파일은 지운다(`tar -x`는 지우지 않는다).

## 테스트

```sh
npm test
```

`npm test`는 FE의 테스트 전부(`tests/*.test.mjs`)를 돌린다. `tests/`와 `qa/`도 FE와 같은 파일이고, D4에서 그대로 옮긴다.

- `tests/fixtures/mind-map-text-cases.json`은 BE의 글 정리 표(`pinit-monolith` `modules/task/src/test/resources/mind-map/text-normalization-cases.json`)의 사본입니다. 화면과 서버가 같은 표로 글을 정리하는지 봅니다. 표가 바뀌면 BE에서 다시 가져옵니다.
- `tests/fixtures/day-opening/plan-examples.json`은 BE 계약 예시(`pinit-monolith` `docs/day-opening/contract/plan-examples.json`, `5436224d`)의 사본입니다. mock 규칙 사본이 서버와 같은 값을 내는지 봅니다. BE 예시가 바뀌면 다시 가져옵니다.

## 마인드맵 화면 확인

```sh
node qa/mind-map/local.mjs
```

Playwright(Chromium)로 실제 앱을 PC 1280×860과 폰 390×800에서 걷습니다. 개발 서버(mock 켜짐)를 5198번에 스스로 띄우고, `demo` / `demo1234`로 로그인한 뒤 메뉴와 링크로만 옮겨 다닙니다(새로 읽으면 mock의 로그인과 상태가 처음으로 돌아갑니다). 단계마다 가로 넘침과 기대하지 않은 console error를 보고, 화면을 `qa/mind-map/screenshots/`에 밝은·어두운 테마로 찍습니다(`deviceScaleFactor: 1`, 커밋하지 않습니다). Playwright는 이 저장소의 의존성이 아니므로 전역에 두거나 `npm i --no-save playwright && npx playwright install chromium`으로 설치합니다.

- `QA_ORIGIN=http://127.0.0.1:4173`: 서버를 띄우지 않고 `npm start`로 띄운 앱을 씁니다.
- `QA_VIEWPORT=desktop|tablet|mobile`, `QA_TODAY=1`(홈 카드만), `QA_MENU=1`(메뉴·설정 줄만), `QA_SCREENSHOT_DIR`, `QA_FAILED_DIR`(실패한 단계의 화면).

개발자 도구의 `__pinitMock`으로 서버의 경우를 흉내 냅니다.

- `__pinitMock.mindMap.failNextSave('server' | 'lost' | null)`: 다음 저장 한 번을 실패시킵니다. `server`는 반영하지 않고 500, `lost`는 반영한 뒤 503(응답을 받지 못한 저장)입니다.
- `__pinitMock.mindMap.failNextLoad(true)`: 다음 맵 읽기 한 번을 500으로 답합니다(본문은 BE가 저장된 맵을 읽지 못했을 때와 같습니다).
- `__pinitMock.mindMap.withdraw(memberId = 1)`: 회원을 탈퇴시킵니다. 맵을 지우고, 그 뒤의 처음 저장을 409 `MEMBER_WITHDRAWN`으로 거절합니다(새로 고치면 되돌아갑니다).
- `__pinitMock.mindMap.remoteEdit()`: 다른 기기나 MCP가 고친 것처럼 주제 바로 아래 첫 가지 글 끝에 ` (다른 기기)`를 붙이고 version을 올립니다.
- `__pinitMock.setLatency(ms)`: 모든 mock 응답을 늦춥니다(새로 고쳐도 남으니 끝나면 `0`으로 되돌립니다).

### 재어 보고 정한 것

- **폰의 동작 단추 줄(390px)**: 일곱 단추(하위 가지, 같은 단계, 글 고치기, 체크박스, 접기, 삭제, 되돌리기)를 아이콘 위·글 아래(11.5px)로 한 줄에 둡니다. 실제 화면에서 단추 줄 356px, 단추마다 폭 48px·높이 50px, 글은 모두 한 줄이고 가장 긴 글(하위 가지·같은 단계·글 고치기)이 42.5px로 단추 안쪽에 들어갑니다. 그래서 글을 숨기는 대안은 쓰지 않았습니다. 375px에서는 단추 46px로 글이 안쪽 여백에 1.5px, 360px에서는 43px로 0.5px 걸쳐 여유가 거의 없습니다(여전히 한 줄이고 단추 테두리 안).
- **좁은 PC 창**: 캔버스 폭이 1,000px 미만이면(`@container mind-map-stage (max-width: 999px)`) 단추 옆 단축키(`kbd`)를 숨겨 일곱 단추가 캔버스 안에 다 들어갑니다. 1280px 창에서는 보이고, 900·1024px 창에서는 숨습니다.
- **미니 플레이어와 단추 줄**: 진행 중인 일정의 미니 플레이어가 캔버스 아래에 떠 있으면 단추 줄을 그만큼 올립니다. 올리는 양은 `MiniPlayerBar.css`의 아래 여백을 옮겨 온 PC 24px, 폰 32px입니다(두 파일이 따로 바뀌면 다시 맞춥니다).
- **폰의 위 막대**: 첫 줄에 `← 홈`·제목·저장 상태(오른쪽 끝), 둘째 줄에 숫자를 둡니다. 390px에서 저장 상태가 혼자 다음 줄 왼쪽으로 밀려나던 것을 고쳤고, `저장하지 못함`·이유·`다시 시도`도 첫 줄에 들어갑니다(이유는 말줄임).
- **설정의 마인드맵 줄**: 설정 머리 바로 아래에 새 카드(`마인드맵`)를 두고 그 안에 `마인드맵` 줄 하나를 둡니다. 폰에서 마인드맵으로 들어가는 주된 길이라 맨 위에 둡니다.
- **오늘 화면의 홈 카드**: "오늘의 작업"은 카드가 있어도 제자리이고, "오늘의 일정"은 한 칸(1000px 이하)이면 제자리, 두 칸이면 카드 높이 + 간격만큼만 내려갑니다. mock의 일정·작업이 오늘 날짜에 따라 바뀌어 절대 위치는 날마다 달라지므로, 스크립트는 카드가 없던 때의 배치와 비교합니다.

### 잘라내기·복사·붙여넣기에서 정한 것

- **여는 길**: 고른 상태에서 `Ctrl`/`⌘` `X`·`C`·`V`, 그리고 가지 메뉴(PC는 가지를 오른쪽 단추로, 터치는 500ms 길게 눌러 엽니다). 단추 줄에는 넣지 않았습니다. 세 단추를 더해 열 개로 재어 보니 폰 390px(단추 33px)과 PC 900·1024·1280px 모두에서 글이 잘렸습니다. 메뉴는 터치에서 손가락에 가리지 않게 누른 곳 위에 열고(자리가 없으면 아래), 무대 밖으로 나가지 않게 맞춥니다. 메뉴 밖을 누르거나, 키를 누르거나(`Esc`), 휠을 굴리거나, 창을 떠나면 닫힙니다.
- **붙이는 곳**: 고른 가지의 마지막 하위 가지입니다. 아래 가지까지 체크·접힘 그대로 붙이고 id는 새로 만들며, 붙인 첫 가지를 고릅니다. 가지 수·깊이 한도를 넘으면 하나도 붙이지 않고 알립니다. 주제는 복사할 수 있고 잘라낼 수 없습니다.
- **시스템 클립보드**: 복사·잘라내기는 들여 쓴 목록 글(`- [ ] 글`, 두 칸 들여쓰기)도 씁니다. 단축키 붙여넣기는 브라우저의 붙여넣기 이벤트에서 글을 읽어, 화면이 복사한 글과 같으면 화면의 클립보드(접힘까지)를, 다르면 그 글을 줄마다 가지로 읽어 붙입니다(더 들여 쓴 줄은 하위 가지, 목록 기호는 빼고 `[ ]`·`[x]`는 체크박스, 한도를 넘는 글은 잘라 알림). 붙여넣기 이벤트가 오지 않는 브라우저에서는 화면의 클립보드를 붙입니다. 메뉴의 붙여넣기는 권한 창을 피하려고 화면의 클립보드만 씁니다(없으면 흐리게).
- **기록과 저장**: 잘라내기·붙여넣기는 되돌리기 기록에 들고 1초 모아 저장합니다. 복사는 나무를 바꾸지 않습니다. 클립보드는 되돌리기와 서버에서 다시 받기에도 남고, 페이지를 떠나면 사라집니다. 서버·MCP 계약은 바뀌지 않습니다(통째 저장).
- **한글 자판**: `Ctrl`·`⌘` 단축키의 글자는 `key`가 라틴 글자가 아니면(`ㅊ`) 물리 키(`code`의 `KeyC`)로 읽습니다. 기존 `Ctrl Z`·`Ctrl Y`에도 같이 적용됩니다.
- 화면 확인의 `clipboard` 단계가 PC는 단축키와 오른쪽 단추 메뉴, 폰은 CDP 터치로 길게 눌러 연 메뉴로 복사·붙여넣기·잘라내기를 걷습니다.

### 저장에서 정한 것

- **창이 숨을 때**(`visibilitychange`가 `hidden`: 탭 바꾸기, 폰에서 앱 나가기): 1초 뒤로 미뤄 둔 변경을 바로 보냅니다. 보통 저장처럼 응답을 받아 저장 상태에 보이고, 본문이 64KB 안이면 keepalive로 보내 탭이 그대로 닫혀도 끝까지 갑니다. 글을 쓰는 중이면 보내지 않습니다(보내면 쓰던 글이 빠진 나무가 가는 중이라, 이어 탭이 닫힐 때 `pagehide`가 쓰던 글까지 보내지 못합니다). 그때는 탭이 닫힐 때 `pagehide`가 쓰던 글을 확정한 나무를 keepalive로 보냅니다.
- **탭을 닫을 때 보낸 저장**(`pagehide`의 keepalive)은 응답을 받지 못한 저장으로 둡니다. 페이지가 되살아나면(bfcache) 다음 저장이 받은 충돌의 저장 번호로 그 저장이 들어갔는지 압니다.
- **페이지를 떠난 뒤의 저장이 실패하면**(응답 없음·5xx·시간 초과·400 등) 어느 화면에 있든 토스트로 `마인드맵의 마지막 변경을 저장하지 못했어요. 마인드맵을 다시 열면 이어서 저장해요.`를 띄웁니다. 같은 계정으로 마인드맵을 다시 열었을 때 서버의 version이 그 변경의 기준 그대로면 그 나무로 시작해 바로 저장하고, 그사이 다른 곳에서 바뀌었으면 덮지 않고 `마인드맵의 마지막 변경을 저장하지 못했어요. 그사이 다른 곳에서 바뀌어 최신 내용을 불러왔어요.`를 띄웁니다. 응답만 잃고 들어간 경우(서버 나무가 그 나무)는 알리지 않습니다. 화면 확인은 `leave-fails` 단계가 화면의 `fetch`를 감싸 떠나는 순간의 저장을 모두 500으로 만들어 봅니다.
- **홈 카드**도 페이지처럼 방금 떠난 페이지의 저장이 끝난 뒤에 맵을 읽습니다. 다시 읽은 맵은 아는 것보다 version이 클 때만 받아들입니다(그사이 저장이 성공했으면 답이 낡았습니다).
- **화면 읽기**: 저장 상태는 저장하지 못한 이유만 알립니다(`aria-live`). 쓰는 중인 가지 글은 이름이 `가지 글`인 글 상자이고, 캔버스는 키보드 초점이 있을 때 테두리를 보입니다.

### 확인하지 않았다

- 실제 한글 입력기. 조합 중의 Enter·Tab은 `isComposing`·keyCode 229인 키 이벤트를 보내 확인했을 뿐입니다.
- 실제 폰의 손가락 끌기와 두 손가락 확대. Chromium에 CDP 터치 이벤트를 보내 확인했을 뿐입니다.
- 탭을 닫거나 창이 숨는 순간의 저장(`pagehide`의 keepalive, 창이 숨을 때 바로 보내는 저장)과 그 64KB 한도. 저장기 테스트로만 확인했습니다.
- Firefox와 Safari. Chromium에서만 걸었습니다. 특히 쓸 수 없는 요소에 초점이 있을 때 붙여넣기 이벤트가 오는지(오지 않으면 화면의 클립보드만 붙습니다), Safari가 초점이 캔버스일 때 `navigator.clipboard.writeText`를 받는지.
- 실제 폰의 가지 길게 누르기. iOS의 길게 누르기 말풍선·돋보기와 안드로이드가 길게 누를 때 보내는 `contextmenu`가 메뉴와 겹치지 않는지는 실제 기기에서 보지 않았습니다.
- 페이지를 떠났다가 저장 응답이 오기 전에 돌아오는 경합. 저장기 테스트(`tests/mind-map-saver.test.mjs`)로만 확인했습니다.
- MCP 동의 화면의 마인드맵 문구. mock에 OAuth 동의 경로가 없어 화면으로는 보지 못했고 단위 테스트로만 확인했습니다.

## 하루 열기 화면 확인

```sh
node qa/day-opening/local.mjs
```

마인드맵 확인과 같은 틀입니다. 개발 서버(mock 켜짐)를 5199번에 스스로 띄우고 PC 1280×860, 태블릿 768×1024, 폰 390×800 세 폭에서 장면마다 새 탭으로 `demo` / `demo1234`(빈 날 장면은 `pinit` / `pinit`)로 로그인한 뒤 메뉴와 단추로만 옮겨 다닙니다. 단계마다 가로 넘침과 기대하지 않은 console error를 보고, 화면을 `qa/day-opening/screenshots/`에 밝은·어두운 테마로 찍습니다(`deviceScaleFactor: 1`, 커밋하지 않습니다). mock은 화면 안의 `fetch`를 바꿔 답하므로, 스크립트는 그 `fetch`를 한 겹 감싸 보낸 요청과 응답을 셉니다.

- `QA_ORIGIN=http://127.0.0.1:4173`: 서버를 띄우지 않고 `npm start`로 띄운 앱을 씁니다.
- `QA_VIEWPORT=desktop|tablet|mobile`, `QA_SCENE=<장면 이름>`(예: `flow`, `midnight`, 주지 않으면 모든 장면을 차례로 돕니다. 첫 실패에서 멈춥니다), `QA_SCREENSHOT_DIR`, `QA_FAILED_DIR`(실패한 단계의 화면).

화면과 mock은 페이지의 시계를 오늘(서울) 09:00로 고정해 함께 씁니다(`when`·`reopen-own-slot` 장면은 18:03). 실제 시각이 저녁이어도 "언제" 보기와 빈 칸이 같고, 보기는 상대적인 사실(시각 순, 5분 단위, 지난 시각 없음, 앞 항목이 잡은 칸과 겹치지 않음)로 단언합니다. 일정 기준 장면은 `pick-two-groups`(오늘 일정·할 일 두 묶음), `when`(보기 넷, 앞 항목 칸 빠짐), `schedule-only`(일정만 고르면 얼마나·언제를 묻지 않음), `slot-taken`(`slotTakenOnce` → 언제로 돌아가 다시 마침), `finale`(핀과 시각이 찍힌 판), `reopen-own-slot`(다시 정하기의 보기에 내 칸), `completion-meeting`(회의 완료 → 완료 확인 시트)입니다. 하루 계획으로 넘기는 단추는 없어졌습니다. 하루 계획 화면의 옛 `?taskIds=&minutes=` 처리를 보던 `plan` 장면은 그 처리가 FE에서 없어져 지웠습니다.

세 폭에서 오늘 계획 판의 자리(PC는 오른쪽 칸, 태블릿은 질문 아래, 폰은 접이식 줄), 마무리의 순서(핀 → 색종이 → 끝), 움직임 줄이기에서 핀이 꽂힌 채 나타나고 색종이가 없는 것을 단언합니다. 승인된 시안은 `pinit-docs`의 `docs/projects/day-opening/mockup-responsive.html`입니다.

개발자 도구의 `__pinitMock.dayOpening`으로 서버의 경우를 흉내 냅니다.

- `setNow(ms | null)`: mock과 남은 시간 계산의 지금(예: 다음 날 00:05로 옮겨 날짜 바뀜을 봅니다). `null`이면 실제 시각.
- `setSuggestionSource('AI' | 'HISTORY' | 'NONE' | null)`: R3의 출처를 정합니다. `null`이면 규칙대로(동의·한도·지난 답).
- `setSuggestionDelay(ms)`: R3를 늦게 답합니다(기본 900). 9000이면 화면이 8초에 끊고 제안 없음으로 봅니다.
- `setAvailable(on)`: AI 스위치(기본 켜짐).
- `setConsented(on)`: 회원 1의 AI 동의(기본 없음).
- `setRemainingMinutes(n | null)`: 계산 맥락의 시간창을 `[지금, 지금 + n분)`로, 막힌 구간을 비운 것으로 둡니다. "언제" 보기도 이 창 안에서만 나옵니다. `null`이면 시간창·생활 시간·일정으로 계산합니다.
- `failNextSave('lost' | 'server' | null)`: 다음 저장(R2) 한 번을 실패시킵니다. `server`는 반영하지 않고 500, `lost`는 반영한 뒤 503입니다.
- `remoteSave()`: 다른 화면이 저장한 것처럼 오늘 기록의 version을 올립니다(다음 계산·저장이 409).
- `setWithdrawn(on)`: 회원 1의 탈퇴 표시(기본 꺼짐). 켜면 처음 저장과 AI 동의가 409 `MEMBER_WITHDRAWN`입니다.
- `slotTakenOnce()`: 다음 마무리 한 번을 409 `SLOT_TAKEN`으로 답합니다(칸은 채우지 않습니다).
- `resetToday()`: 오늘 기록을 지웁니다(다음 날을 흉내 낼 때).

mock 회원 1(demo)에게는 어제부터 12일 전까지 날마다 마친 기록이 있습니다(연속 12, 어제의 `UI 리서치 정리`는 결과 없음).

A2부터 계산·검색·`plan`·`card` 따위는 `src/mocks/dayOpeningPlan.ts`의 규칙 사본이 서버처럼 답합니다. 마무리 기록의 답이 비면 mock도 409 `ANSWER_MISSING`입니다.

### D1 백엔드와 맞춘 것

pinit-monolith의 하루 열기(`interfaces/dayopening`, `application/dayopening`)와 하루 계획(`PlanControllerV2`, `DayPlanningService`, `PlanRequestPolicy`)을 기준으로 mock을 맞췄습니다. 문구는 `DayOpeningErrorMessages`, `PlanningErrorMessages`, `RequestErrorMessages`의 것을 그대로 씁니다. A2의 규칙 사본은 BE A1의 `DayOpeningPlanner`(계산·보기·판)와 `DayOpeningPlanReader`(읽기)를 따르고, 모든 항목을 미룬 마무리는 `DayOpeningErrorMessages.ALL_DEFERRED`, 답이 빈 마무리 기록은 `ANSWER_MISSING`(409)의 문구를 그대로 씁니다.

- **검사 차례**: 저장(R2)은 요청 날짜(`DAY_CHANGED`, `latestVersion`은 오늘 행의 version 또는 0) → 처음 저장이면 탈퇴(`MEMBER_WITHDRAWN`) → 마친 날(`DAY_FINISHED`, 읽은 version이 맞아도) → version(`VERSION_CONFLICT`) → 항목 규칙. 결과 입력(R5)은 모양 → `OUTCOME_NONE` → 없는 항목 404(전체 `ErrorResponse`). AI 동의는 안내 버전 → 탈퇴.
- **화면이 409를 다루는 법**: `VERSION_CONFLICT`·`DAY_FINISHED`는 서버 문구를 한 번 알리고 최신 기록으로 다시 세웁니다(저절로 다시 보내지 않습니다). `DAY_CHANGED`는 새 날로 다시 시작합니다. `MEMBER_WITHDRAWN`은 계획대로 잃은 저장(서버 문구와 다시 시도)으로 둡니다.
- **고를 수 있는 할 일**: 보이고 미완료이고 개인 스페이스의 것이거나 담당이 나. R2는 오늘 기록에 아직 없는 할 일에만 이 검사를 하고, 남는 항목은 완료·휴지통·담당 바뀜 뒤에도 고를 때의 제목으로 남깁니다.
- **마무리·다시 정하기**: R4는 마친 날에 마친 뒤 version이나 그 직전 version으로 와도 같은 값, R4b는 마치지 않은 날이면 같은 version을 돌려주고 아무것도 바꾸지 않습니다.
- **400 모양**: 빠진 값은 `date`·`expectedVersion`·`items`·`items[i]`·`items[i].taskId`를 모두, 값의 종류가 틀리면 처음 틀린 곳 하나(`items[1].impactSource` 모양)를 `입력한 내용을 다시 확인해 주세요.`로 답합니다. JSON이 아니면 `errors` 없이 `요청을 처리하지 못했어요. 화면을 새로고침한 뒤 다시 시도해 주세요.` R6의 거꾸로 된 기간은 `from`의 `RANGE_INVALID`, 62일 초과는 `to`의 `RANGE_TOO_LONG`, 읽지 못한 날짜는 `errors` 없는 일반 400입니다.
- **실제 시간**: R1에는 없고(null), R6는 그날 완료한 할 일에 내 일정이 연결돼 있으면 그 일정의 경과 분입니다.
- **R1 후보의 오늘 일정**: 오늘 시작하는 내 미완료 일정만 순서를 앞당깁니다.
- **하루 계획의 고른 일**(`taskIds`·`minutes`): 고른 할 일 가운데 보이고 미완료이고 내게 배정됐거나 개인 스페이스의 것, 쪼개기 잠금과 내 일정이 없는 것만 후보이고, 반복 회차는 그 날짜에만입니다. 마감 범위는 보지 않습니다. `taskIds`의 차례는 보지 않고 플래너 차례(필수 등급, 마감, 중요도, 난이도, 만든 때, id)로 놓으므로, 화면도 첫 순서를 앞에 두어 보내지 않고 "먼저 배치된다"고 말하지 않습니다. 블록 길이는 그 분(보정 없음), 하루 목표는 그날 기존 작업 일정 시간 + 고른 분의 합입니다. 고른 스페이스·프로젝트는 싣지 않습니다. 개수·겹침이 틀리면 400 `FOCUS_SELECTION`, 분이 5~720·5분 단위가 아니면 `PLANNED_MINUTES`(승인 블록의 `plannedMinutes`도 같음), 숫자로 읽지 못하면 일반 문구입니다.

### D5가 확정한 것

- **주간 리뷰의 `commitments`**: BE `WeeklyCommitments`와 `WeeklyReviewResponse`가 정한 뜻이고 mock도 같은 규칙으로 답합니다. `openedDays`는 마친 날 수, `items`와 결과 넷은 마친 날의 미루지 않은 항목, `deferred`는 미룬 항목, `plannedMinutes`·`actualMinutes`는 실제 시간을 아는 항목끼리의 합, `actualUnknown`은 나머지, `misses[]`는 `PARTLY`·`NOT_MET` 항목입니다. 단순화 하나: mock의 실제 시간은 지난날의 완료·일정 기록이 없어 시드 값(`weeklyActualMinutes`)이고, BE는 그날 완료와 연결 일정으로 계산합니다.
- **R6 응답 모양**: `{from, to, openings: DayOpeningView[]}`은 D1 백엔드와 같습니다. 화면은 아직 R6를 쓰지 않고 mock과 API 함수만 둡니다.

### 확인하지 않았다

- 실제 한글 입력기. 조합 중의 Enter는 `isComposing`인 키 이벤트를 보내 확인했을 뿐입니다.
- 실제 폰의 손가락 누름(두꺼운 단추의 눌림, 시트 끌기). Chromium의 마우스 클릭으로만 걸었습니다.
- 핀잇 앱 안의 오늘 화면. 앱이 오늘 화면을 직접 그리므로 웹의 카드와 자동 열기는 앱 안에서 그려지지 않습니다.
- 첫 일 시작하기에서 시작 전(`NOT_STARTED`·`SUSPENDED`) 일정을 시작하는 길. mock에는 늘 진행 중인 일정이 있어 서버가 두 번째 시작을 거절하므로(토스트로 서버 문구), 진행 중 일정과 일정 없는 할 일의 두 길만 걸었습니다.
- Firefox와 Safari. Chromium에서만 걸었습니다.
