---
title:  "OMC가 여러 에이전트에 작업을 나누는 방식과 자동 실행 조건"
subtitle: "oh-my-claudecode는 plan·execute·review·verify로 단계를 나눈다. 자동 실행은 작업 규모와 구현·검증 반복, 두 조건을 모두 만족할 때만 켠다"
description: "oh-my-claudecode는 plan·execute·review·verify로 단계를 나눈다. 자동 실행은 작업 규모와 구현·검증 반복, 두 조건을 모두 만족할 때만 켠다"
categories:
  - AI
tags:
  - 에이전틱 워크플로우
  - 스킬
  - 교차 리뷰
  - 무인 코딩 루프

date: 2026-08-27
last_modified_at: 2027-01-01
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

처음 쓴 것은 2026년 8월의 5.0.0 때이고, 숫자와 인용은 2026-12-30 에 내 컴퓨터에 설치된 5.31.1 로 다시 셌다.

설치는 Claude Code 안에서 한 줄씩 입력한다. 버전을 고르지 않으므로 그때의 최신판이 깔린다.

```text
/plugin marketplace add https://github.com/Yeachan-Heo/oh-my-claudecode
/plugin install oh-my-claudecode
/omc-setup
```

파일 하나를 고치는 일이라면 필요 없다. 여러 모듈을 고치며 구현과 검증을 되풀이할 때 쓴다. 판단 기준은 아래 자동 실행 절에 있다.

## 버전이 바뀌어도 남은 것

넉 달 사이 스킬은 여섯 배로 늘었지만 뼈대는 그대로다. 새로 설치했다면 스킬 목록을 훑기보다 네 단계와 모델 핀부터 본다.

| 항목 | 5.0.0 (8월) | 5.31.1 (12월) |
|---|---|---|
| 정식 흐름 | plan · execute · review · verify | 같다 |
| 작성과 승인을 나누는 지침 | 있다 | 있다 |
| 에이전트 | 19개 | 19개 |
| 모델 핀 (opus · sonnet · haiku) | 7 · 10 · 2 | 6 · 11 · 2 |
| 스킬 | 31개 | **198개** |
| MCP 도구 | 54개 | 50개 |

5.0.0 은 스킬을 41개에서 31개로 줄인 버전이었다. 그 뒤로 다시 크게 늘었다.

## 뼈대는 4단계다

정식 흐름은 하나다.

```
plan  →  execute  →  review  →  verify
```

순서대로만 가야 하는 관문은 아니다. `execute` 문서는 `review` 나 `verify` 중 하나로 넘기라고 적는다.
`execute` 문서에는 이런 문장도 있다.

```
This is the canonical execution workflow.
autopilot, ralph, ultragoal, ultrapilot, pipeline, and swarm
route here.
```

즉 `ralph` 든 `autopilot` 이든 결국 같은 실행 경로를 탄다. 겉으로 보이는 이름이 여럿일 뿐
안쪽은 하나다.

단계마다 무엇을 남기는지는 스킬 문서에 정해져 있다. 내가 돌린 결과가 아니라 문서가 요구하는 산출물이다.

| 단계 | 남겨야 하는 것 |
|---|---|
| `plan` | `.omc/plans/` 의 계획 문서. `pending approval` 표시가 붙는다 |
| `execute` | 바뀐 파일, 구현한 내용, 동작한다는 근거, 남은 일 |
| `review` | 심각도 순 지적(파일·줄·실패 시나리오), 확인한 것과 판단하지 못한 것 |
| `verify` | 무엇을 검증했는지, 실행한 명령, 통과한 것, 실패했거나 검증하지 못한 것. 파일이나 명령 출력이 없는 결과는 통과가 아니라 `INCONCLUSIVE` 다 |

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
| opus | 6 | analyst, architect, critic, code-reviewer, planner, code-simplifier |
| sonnet | 11 | executor, debugger, test-engineer, verifier, security-reviewer, git-master … |
| haiku | 2 | explore, writer |

설계 의도는 명확하다 — **판단이 필요한 일에 opus, 실행에 sonnet, 단순 조회에 haiku.**
README 는 이 라우팅으로 토큰을 30~50% 아낀다고 주장한다.

핀은 버전마다 바뀐다. 5.0.0 에서 opus 였던 security-reviewer 는 지금 sonnet 이다. 설치된 값은 이렇게 본다.

```bash
cd ~/.claude/plugins/cache/omc/oh-my-claudecode/5.31.1   # 설치된 버전으로 바꾼다
grep -H '^model:' agents/*.md
```

### 그런데 함정이 있다

`/model` 로 세션을 sonnet 으로 낮춰도 **위임 에이전트는 자기 핀을 따른다.** OMC 지침에
그대로 적혀 있다.

```
The session model set via /model governs the main loop only;
delegated agents run on their pinned tier unless you pass `model`
explicitly or set a per-agent `agents.<name>.model` override.
```

즉 세션을 가볍게 해뒀어도 `ralph` 나 `team` 에서 **opus 로 고정된 에이전트에 위임하면 opus 가 호출된다.**
그래서 자동으로 켜지는 조건을 좁혀야 했다. 아래 "자동 실행은 조건과 제외 목록을 같이 둔다" 에 적었다.
핀 자체를 바꾸려면 프로젝트의 `.claude/omc.jsonc` 에 에이전트별 모델을 적는다. 이 설정은 문서에서 확인했고 써 보지는 않았다.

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

`ultragoal` 만 성격이 다르다. 목표를 끝낼 때까지 이어 가는 것은 같지만, **세션 간 상태 보존**이 목적이다. Claude Code
자체의 `/goal` 이 세션 스코프라 상태를 잃는다는 문제를 메우려는 것이다.

## 절반이 기억 도구다

MCP 서버가 제공하는 도구 50개를 범주로 나누면 이렇다.

| 범주 | 수 |
|---|---:|
| LSP (코드 탐색, 서버 목록을 보는 `lsp_servers` 포함) | 12 |
| wiki | 7 |
| notepad | 6 |
| state | 6 |
| shared_memory | 5 |
| project_memory | 3 |
| 그 외 | 11 |

**wiki + notepad + state + shared_memory + project_memory = 27개.** 절반 남짓이 코드를 만지는
도구가 아니라 **세션을 넘어 맥락을 유지하는 도구**다.

여러 에이전트가 일을 나눠 하려면 서로 뭘 했는지 알아야 하고, 세션이 끊겨도 이어져야 한다.
그 요구가 도구 구성에 그대로 드러난다.

## 없어진 이름을 규칙에서 지운다

버전이 오르면 스킬 이름이 사라진다. 5.0.0 은 옛 이름 17개를 호환 별칭 없이 지웠고, 5.31.1 의 변경 기록에도 `ultrawork`·`ultraqa`·`deep-dive` 등 이미 퇴역한 이름으로 남아 있던 껍데기 스킬(stub) 11개를 지웠다고 적혀 있다.
문서는 뒤늦게 따라온다. 5.31.1 의 `execute` 문서도 스킬 목록에 없는 `ultrapilot`·`pipeline`·`swarm` 을 여전히 나열한다.

내 규칙 파일도 삭제된 `ultrawork` 를 가리키고 있었다. 그 규칙을 고친 과정과 낡은 이름을 찾는 스크립트는
[CLAUDE.md의 낡은 규칙을 찾는 법](/AI/Claude/내가-쓴-규칙을-검증했다.html)에 적었다.

## 자동 실행은 조건과 제외 목록을 같이 둔다

OMC 의 실행 모드는 `ralph`·`autopilot` 같은 키워드나 `/team` 같은 명령으로 켠다. 그런데 나는 그 이름을 쓰지 않았다.
8월에 23일치 대화에서 내 발화 565건을 검색했더니, OMC·superpowers 의 키워드 11종이 **전부 0회**였다.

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

**파일 수만으로 결정하지 않는다.** 규모 조건과 "구현하고 검증하는 일을 반복해야 하는가" 를 모두 만족해야 켠다. 여러 에이전트를 쓰는 이득이 그 반복에서 나온다고 봤다.
두 규칙을 비교해 토큰을 재지는 않았으므로 얼마나 줄었는지는 모른다.

규칙으로 옮기면 이런 모양이다. 내가 쓴 규칙을 줄인 예시다.

```markdown
## OMC 자동 실행

아래를 모두 만족할 때만 자동으로 실행한다.
- 파일·모듈이나 독립된 하위 작업이 5개 이상이다
- 구현하고 검증하는 일을 실제로 반복해야 한다

조사·분석, 설정 파일 수정, 문서 작업, 기계적 일괄 변경에는 실행하지 않는다.
시작할 때 한 줄로 알린다. 사용자가 "직접 해줘" 라고 하면 단독으로 처리한다.
요구가 모호하면 계획 합의부터 한다.
```

## 정리

- **무엇** — 에이전트 19개에 일을 나눠 실행시키는 오케스트레이션 층 (MIT)
- **뼈대** — `plan → execute → review → verify`. plan·execute·review 에 자기 승인을 막는 지침이 있다
- **비용** — README 는 모델 핀으로 아낀다고 하지만, **위임 에이전트는 따로 지정하지 않으면 세션 모델을 따르지 않는다**
- **성격** — MCP 도구 50개 중 27개가 기억 계열
- **자동 실행** — 파일·모듈이나 독립된 하위 작업이 5개 이상이고 구현·검증 반복이 필요할 때만 켠다. 조사·설정·문서·일괄 변경은 제외한다
- **주의** — 스킬은 5.0.0 의 31개에서 5.31.1 의 198개로 늘었고 이름과 모델 핀도 바뀐다. 업데이트한 뒤에는 규칙에 적은 이름이 아직 있는지 확인한다

같이 읽을 글:
[Superpowers 란](/AI/Claude/superpowers란.html)
