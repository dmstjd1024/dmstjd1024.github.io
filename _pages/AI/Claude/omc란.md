---
title:  "OMC가 여러 에이전트에 작업을 나누는 방식과 자동 실행 조건"
subtitle: "oh-my-claudecode 5.0.0은 plan·execute·review·verify로 단계를 나눈다. 자동 실행을 켤 때는 파일 수보다 구현과 검증을 반복해야 하는지를 기준으로 삼는다"
description: "oh-my-claudecode 5.0.0은 plan·execute·review·verify로 단계를 나눈다. 자동 실행을 켤 때는 파일 수보다 구현과 검증을 반복해야 하는지를 기준으로 삼는다"
categories:
  - AI
tags:
  - 에이전틱 워크플로우
  - 스킬
  - 교차 리뷰
  - 무인 코딩 루프

date: 2026-08-27
last_modified_at: 2026-12-29
redirect_from:
  - /AI/Claude/omc-긴-과정-줄이기.html
thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/claude_card.png"
---
## 한 줄로

**하나의 요청을 여러 에이전트에게 나눠 실행시키는 플러그인**이다. oh-my-claudecode, 줄여서
OMC. MIT 라이선스이고 [Yeachan-Heo/oh-my-claudecode](https://github.com/Yeachan-Heo/oh-my-claudecode)
에서 받는다.

[Superpowers](/AI/Claude/superpowers란.html) 가 **절차**를 세운다면 OMC 는 **인력**을
나눈다. 층이 달라서 둘을 같이 쓴다.

아래 숫자와 인용은 글을 쓴 2026년 8월의 5.0.0 기준이다. 이후 버전은 다를 수 있다.

| 항목 | 수 |
|---|---:|
| 스킬 | 31 |
| 에이전트 | 19 |
| MCP 도구 | 54 |
| 브리지 코드 | 31,928줄 |

## 뼈대는 4단계다

31개 스킬이 흩어져 있는 게 아니라 정식 흐름이 하나 있다.

```
plan  →  execute  →  review  →  verify
```

각 스킬 문서에 "canonical" 이라고 못박혀 있다. `execute` 문서에는 이런 문장이 있다.

```
This is the canonical execution workflow.
autopilot, ralph, ultrawork, ultragoal, ultrapilot, pipeline,
and swarm route here.
```

즉 `ralph` 든 `autopilot` 이든 결국 같은 실행 경로를 탄다. 겉으로 보이는 이름이 여럿일 뿐
안쪽은 하나다.

## 자기 승인을 못 하게 막아뒀다

이 도구에서 제일 눈여겨본 설계다. **각 단계가 자기 일을 스스로 통과시키지 말라고 지침에 적혀 있다.**

| 단계 | 금지된 것 |
|---|---|
| `plan` | 실행 금지 — "planning modes ... produce plans/specs/proposals **only**" |
| `execute` | 자기 승인 금지 — "do not self-approve; hand off to `review` or `verify`" |
| `review` | 자기 작성물 심사 금지 — "Review never authors the change it is judging" |

`plan` 은 파일을 고치거나 커밋·푸시·PR 을 할 수 없게 명시돼 있고, 산출물에 `pending
approval` 을 붙여야 한다. `review` 는 "리뷰어가 작성자와 같은 컨텍스트여서는 안 된다" 고
못박는다.

AI 에게 일을 맡길 때 제일 위험한 게 **스스로 "다 됐다" 고 판정하는 것**인데, 그걸 단계마다
지침으로 막아 둔 셈이다. 실제로 차단하는 장치가 있는지는 확인하지 않았다.

## 에이전트 19개와 모델 핀

에이전트마다 쓸 모델이 파일에 박혀 있다.

| 티어 | 수 | 예 |
|---|---:|---|
| opus | 7 | analyst, architect, critic, code-reviewer, security-reviewer, planner, code-simplifier |
| sonnet | 10 | executor, debugger, test-engineer, verifier, git-master, tracer … |
| haiku | 2 | explore, writer |

설계 의도는 명확하다 — **판단이 필요한 일에 opus, 실행에 sonnet, 단순 조회에 haiku.**
README 는 이 라우팅으로 토큰을 30~50% 아낀다고 주장한다.

### 그런데 함정이 있다

`/model` 로 세션을 sonnet 으로 낮춰도 **위임 에이전트는 자기 핀을 따른다.** OMC 지침에
그대로 적혀 있다.

```
The session model set via /model governs the main loop only;
delegated agents run on their pinned tier
```

즉 세션을 가볍게 해뒀어도 `ralph` 나 `team` 에서 **opus 로 고정된 에이전트에 위임하면 opus 가 호출된다.**
그래서 자동으로 켜지는 조건을 좁혀야 했다. 아래 "자동 실행은 조건과 제외 목록을 같이 둔다" 에 적었다.

## 실행 모드 넷

이름이 비슷해서 헷갈리는데 성격이 다르다.

| 모드 | 핵심 | 상태 저장 |
|---|---|---|
| `ralph` | PRD(제품 요구사항 문서) 의 모든 항목이 통과할 때까지 **반복** | `prd.json` (세션 안) |
| `team` | N 개 에이전트가 **공유 목록**을 나눠 처리 | 공유 task list |
| `autopilot` | 아이디어 2~3줄에서 **전 생애주기** 자율 실행 | 단계별 진행상태 |
| `ultragoal` | **세션을 넘어** 지속되는 원장 | `.omc/ultragoal/` |

`ralph` 의 완료 판정이 인상적이다.

```
Completion is NEVER inferred from PR/branch/merge status alone;
git state is a warning signal only.
```

PR 이 머지됐다고 끝났다고 보지 않는다. PRD 항목이 전부 `passes: true` 이고 검증자가 확인해야
끝이다. `autopilot` 에는 무한루프 방지도 있다 — QA 를 최대 5회 돌리되, **같은 에러가 3회
반복되면 멈추고 보고**한다.

`ultragoal` 만 성격이 다르다. 루프를 돌지 않고 **세션 간 상태 보존**이 목적이다. Claude Code
자체의 `/goal` 이 세션 스코프라 상태를 잃는다는 문제를 메우려는 것이다.

## 절반이 기억 도구다

MCP 브리지가 제공하는 도구 54개를 범주로 나누면 이렇다.

| 범주 | 수 |
|---|---:|
| LSP (코드 탐색) | 12 |
| wiki | 7 |
| notepad | 6 |
| state | 5 |
| shared_memory | 5 |
| project_memory | 4 |
| 그 외 | 15 |

**wiki + notepad + state + shared_memory + project_memory = 27개.** 절반이 코드를 만지는
도구가 아니라 **세션을 넘어 맥락을 유지하는 도구**다.

여러 에이전트가 일을 나눠 하려면 서로 뭘 했는지 알아야 하고, 세션이 끊겨도 이어져야 한다.
그 요구가 도구 구성에 그대로 드러난다.

## 5.0.0 이 표면적을 깎았다

이전 버전(4.15.10)에는 스킬이 41개였다. 5.0.0 에서 **31개로 줄었다.**

CHANGELOG 의 표현이 단호하다.

```
removes 17 legacy names outright
rather than keeping them as compatibility aliases
```

호환 별칭조차 안 남기고 지웠다는 것이다. `ultrawork`, `ultraqa`, `deep-dive`, `sciomc` 등이
사라졌다.

### 줄이는 과정이 부채를 남겼다

여기서 실제로 확인한 게 있다. **지운 이름들이 문서 곳곳에 살아 있다.**

| 어디 | 무엇 |
|---|---|
| `cancel` 스킬 설명 | 없는 모드 4개(`ultrawork`·`swarm`·`ultrapilot`·`pipeline`)를 나열 |
| `ralph` 스킬 본문 | "직접 제어하려면 `ultrawork` 를 쓰라" — 없는 스킬로 안내 |
| `execute` 스킬 | retired 된 이름들이 "route here" 목록에 그대로 |
| MCP 브리지 | `merge-readiness` 스킬은 지웠는데 도구 5개는 남음 |

내 규칙 파일도 삭제된 `ultrawork` 를 가리키고 있었다. 그 규칙을 고친 과정과 낡은 이름을 찾는 스크립트는
[CLAUDE.md의 낡은 규칙을 찾는 법](/AI/Claude/내가-쓴-규칙을-검증했다.html)에 적었다.

## 자동 실행은 조건과 제외 목록을 같이 둔다

OMC 의 실행 모드는 `ralph`·`team`·`autopilot` 같은 키워드로 켠다. 그런데 나는 그 키워드를 쓰지 않았다.
23일치 대화에서 내 발화 565건을 검색했더니, OMC·superpowers 의 키워드 11종이 **전부 0회**였다.

그래서 키워드가 없어도 조건이 맞으면 켜지도록 전역 `CLAUDE.md` 에 규칙을 넣었다. 승인을 묻는 대신 한 줄로 알리고 바로 시작하고,
"직접 해줘" 라고 하면 단독으로 처리하게 했다.

### 파일 3개 기준은 너무 자주 켜졌다

3주 뒤에 규칙을 고쳤다. 조사나 설정 수정에도 모드가 켜져 opus 에이전트 토큰을 쓰고 있었다. 파일 3개짜리 작업은 흔하고,
조사만 해도 파일을 여러 개 읽는다. 기준을 5개로 올리고, 파일 수와 무관하게 제외할 작업을 적었다.

| 제외한 작업 | 이유 |
|---|---|
| 조사·분석·질문 답변 | 파일을 많이 읽어도 변경이 없다 |
| 설정 파일 수정 | 파일 수가 작업의 크기를 말해주지 않는다 |
| 문서 작성 | 코드 변경이 없다 |
| 기계적 일괄 변경 | 이름 바꾸기는 파일 30개라도 검증 루프가 필요 없다 |

**기준은 파일 수가 아니라 "구현하고 검증하는 일을 반복해야 하는가" 다.** 여러 에이전트를 쓰는 이득이 그 반복에서 나온다고 봤다.
두 규칙을 비교해 토큰을 재지는 않았으므로 얼마나 줄었는지는 모른다.

규칙으로 옮기면 이런 모양이다. 내가 쓴 규칙을 줄인 예시다.

```markdown
## OMC 자동 실행

아래를 모두 만족할 때만 자동으로 실행한다.
- 파일·모듈이나 독립된 하위 작업이 5개 이상이다
- 구현하고 검증하는 일을 실제로 반복해야 한다
- 여러 턴이 걸리는 규모다

조사·분석, 설정 파일 수정, 문서 작업, 기계적 일괄 변경에는 실행하지 않는다.
시작할 때 한 줄로 알린다. 사용자가 "직접 해줘" 라고 하면 단독으로 처리한다.
요구가 모호하면 계획 합의부터 한다.
```

## 정리

- **무엇** — 에이전트 19개에 일을 나눠 실행시키는 오케스트레이션 층 (MIT)
- **뼈대** — `plan → execute → review → verify`. plan·execute·review 에 자기 승인을 막는 지침이 있다
- **비용** — README 는 모델 핀으로 아낀다고 하지만, **위임 에이전트는 세션 모델을 무시한다**
- **성격** — MCP 도구 54개 중 27개가 기억 계열
- **자동 실행** — 파일 수보다 구현·검증 반복이 필요한지를 본다. 조사·설정·문서·일괄 변경은 제외한다
- **주의** — 5.0.0 이 스킬을 41→31 로 줄였고, 옛 이름을 가리키는 문서가 곳곳에 남아 있다

같이 읽을 글:
[Superpowers 란](/AI/Claude/superpowers란.html)
