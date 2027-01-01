---
title:  "Aside 브라우저 자동화에서 exec·repl·MCP를 고르는 기준"
subtitle: "작업을 통째로 맡기면 exec, 증거를 직접 확인하면 repl, 다른 에이전트가 브라우저를 쓰면 MCP다. 루틴이 402로 멈춘 것은 MCP 연결과 무관한 크레딧 문제였다"
description: "작업을 통째로 맡기면 exec, 증거를 직접 확인하면 repl, 다른 에이전트가 브라우저를 쓰면 MCP다. 루틴이 402로 멈춘 것은 MCP 연결과 무관한 크레딧 문제였다"
categories:
  - AI
tags:
  - 브라우저 자동화
  - MCP

date: 2026-08-27
last_modified_at: 2027-01-01
redirect_from:
  - /AI/Claude/MCP-연결이란-방향이-있는-연결은-다시-붙여도-같은-문제를-풀지-못한다.html
thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/claude_card.png"
---
## 한 줄로

[Aside](https://aside.com) 는 **내가 로그인해 둔 브라우저를 AI 에이전트가 조종하게 해주는 브라우저**다.
빈 브라우저에서 시작하는 자동화와 달리 로그인 단계를 다시 밟지 않는다.

부르는 방법은 셋이고, 누가 판단하느냐로 고른다.

| 방법 | 판단하는 쪽 | 쓸 때 |
|---|---|---|
| `aside exec` | Aside 의 에이전트 | 여러 단계의 일을 목표만 주고 맡길 때 |
| `aside repl` | 코드를 쓴 나 | DOM·스크린샷처럼 증거를 직접 확인할 때 |
| `aside mcp` | 연결한 에이전트(Claude Code 등). `exec` 도구로 맡긴 일은 Aside 의 에이전트 | 다른 에이전트가 작업 도중 브라우저를 쓸 때 |

**`repl` 과 `mcp` 는 외부 에이전트의 명령을 묻지 않고 실행한다.** `exec` 은 `Settings > Permissions` 의 규칙을 따르지만 이 둘은 그 규칙으로 제한되지 않는다. 그래서 [공식 문서](https://docs.aside.com/help/developers.md)는 로그인된 사이트를 맡겨도 되는 에이전트만 연결하라고 한다.

> 나는 2026-09-08 에 Claude Code 에서 Aside MCP 등록을 뺐다. 브라우저 작업을 다른 도구 하나로 모으면서다.
> 아래에서 "공식 문서" 라고 적은 내용은 2026-12-29 에 다시 확인했고, 사용 경험은 그 전의 것이다.

## exec 은 위임, repl 은 증거 확인이다

공식 문서의 예시는 이렇다. 첫 줄은 자연어로 목표를 던지고, 둘째 줄은 코드를 직접 쓴다.

```bash
aside exec "Open localhost:3000 and verify the checkout summary"
aside repl "const page = await openTab('https://example.com'); console.log(await page.title())"
```

에이전트에게 맡기면 "했습니다" 라는 말이 돌아온다. repl 은 스크린샷과 DOM 을 내가 직접 본다.
**검증이 목적이면 repl 이 맞다.** 앱이 설치해 준 스킬 문서도 다운로드·스크린샷·민감한 로그인 작업에는 repl 을 권했다.

스크립트에서 `exec` 을 쓸 때 주의할 점이 하나 있다. 공식 문서에 따르면 `--timeout` 은
**CLI 의 대기만 끝내고 Aside 쪽 작업은 취소하지 않는다.** 그대로 재시도하면 같은 일이 두 번 돌 수 있다.
먼저 `aside session inspect <id>` 로 상태를 보거나 `aside session stop <id>` 로 멈춘다.

명령과 옵션은 [Aside CLI, MCP, and REPL 문서](https://docs.aside.com/help/developers.md)에 있다.

## snapshot 의 ref 는 새로 찍으면 버린다

repl 에서 페이지를 읽는 기본 방법은 `snapshot()` 이다. HTML 전체가 아니라
**접근성 트리(화면 낭독기가 쓰는 구조 정보)** 를 압축해서 주고, 각 요소에 `e12` 같은 ref ID 를 붙인다.

```js
const s1 = await snapshot(page, { interactive: true });
console.log(s1.tree);
```

앱이 설치해 준 스킬 문서(2026-08 기준)에 적힌 규칙 중 실수하기 쉬운 것이 셋이다.

- **ref ID 는 DOM 속성이 아니다.** `page.locator('e31')` 에는 넣을 수 있지만 CSS 선택자에 섞으면 안 된다
- **스냅샷을 새로 찍으면 이전 ref 는 무효다.** 클릭으로 화면이 바뀌면 다시 찍고 새 ref 를 쓴다
- **`slice()` 로 잘라 쓰지 않는다.** 토큰을 아끼려다 필요한 요소를 버리게 된다

읽는 순서는 싼 것부터다. 상호작용 요소만 → 전체 스냅샷 → 잠깐 기다렸다 다시 → 스크린샷.

## 로그인 세션 재사용이 맞지 않는 경우

**로그인 세션을 물고 있다는 장점이 그대로 한계가 된다.** 신규 사용자 화면처럼 깨끗한 비로그인 상태가
필요한 검증에는 쓰기 어렵다.

반대 방향으로 막힌 적도 있다. 전용 프로필로 도는 자동화에 로그인 쿠키가 없었다. Aside 를 썼어도 풀리지 않았을 문제다.
평소 브라우저를 조종하는 도구라 그 전용 프로필에는 세션이 남지 않는다.

| 필요한 상태 | 고르는 방식 |
|---|---|
| 내 로그인 그대로 | Aside, 또는 [Playwright MCP](https://github.com/microsoft/playwright-mcp) 의 `--extension` (실행 중인 브라우저에 연결) |
| 로그인하지 않은 깨끗한 상태 | Playwright MCP 의 `--isolated` (프로필을 메모리에만 둔다) |
| 자동화 전용 로그인 | Playwright 의 [`storageState`](https://playwright.dev/docs/auth) 저장·재사용 |

`storageState` 파일에는 계정을 사칭할 수 있는 쿠키와 헤더가 들어갈 수 있다. 공식 문서는 비공개 저장소에도 올리지 말라고 한다.
표의 Playwright 방식은 문서로 확인한 선택지이고, 내가 Aside 와 나란히 돌려 비교한 결과는 아니다.

## 루틴이 402 로 멈추면 MCP 가 아니라 크레딧을 본다

Aside 의 루틴(정해진 시각에 혼자 도는 자동화)이 크레딧 부족(402)으로 멈춘 적이 있다.
예전에 Claude 와 MCP 로 붙여 뒀던 기억이 나서, 다시 연결하면 풀리는지 확인했다. **풀리지 않는 구조였다.**

```text
MCP 연결   Claude(판단) ──MCP──> Aside(브라우저 조작)     모델 비용: Claude 구독
루틴       Aside(판단 + 브라우저 조작)                    모델 비용: Aside 크레딧
```

MCP 는 한쪽이 다른 쪽을 도구로 부르는 연결이다. 부르는 쪽이 `repl` 처럼 브라우저를 조작하는 도구만 쓰면 판단도 모델 비용도 부르는 쪽 몫이다.
다만 지금 Aside MCP 에는 Aside 에이전트에게 일을 맡기는 `exec` 도구도 있고, 그 일은 Aside 에 설정한 모델로 돈다.
멈췄을 때의 루틴은 Aside 가 자기 모델로 혼자 돌리는 일이라 Claude 가 관여하지 않았다. Claude 쪽 등록을 뺀 뒤에도 루틴은 계속 돌고 있었다.

**멈춘 작업에서 어느 쪽이 모델을 부르는지를 먼저 보면, 어느 계정을 확인할지가 정해진다.**

크레딧 문제라면 공식 문서에 나온 방법은 이렇다.

1. `aside usage` 로 남은 주간 크레딧과 초기화 시각을 본다
2. `Settings > Models > Providers` 에서 자기 AI 구독·API 키·로컬 서버를 연결한다. 이렇게 돈 작업의 모델 추론은 Aside 플랜 크레딧을 쓰지 않는다
3. 기억 추출이나 제목 생성 같은 배경 작업은 Aside 모델로 남아 있으면 여전히 크레딧을 쓴다

근거는 [모델과 제공자 설정 문서](https://docs.aside.com/help/ai.md)다. 멈췄던 내 루틴은 2번으로 되살렸다. 앱의 기본 모델만 바꿨을 때는 이미 있던 루틴에 적용되지 않아, 루틴을 다시 만들어 Claude 구독으로 돌렸다.

## 설치 주체가 갈리면 "없다" 는 규칙이 틀린다

Aside 는 내 환경에 CLI·MCP 서버·스킬 세 자리로 들어왔다. CLI 와 스킬은 앱이 설치했고, MCP 는 내 dotfiles(설정 저장소)의
설치 스크립트가 등록했다. 스크립트는 회사 머신에만 등록하도록 돼 있었고, 그래서 규칙 파일에 이렇게 적었다.

```text
aside MCP 는 회사 머신에만 등록된다. 개인 머신에는 없다.
```

**틀린 문장이었다.** 개인 머신에도 등록돼 있었다. 내 스크립트가 등록하지 않는다는 것과 그 머신에 없다는 것은 다른 말이다.
설치 경로가 둘 이상일 수 있는 도구는 규칙에 "없다" 고 적지 않고, `claude mcp list` 로 그 머신의 상태를 확인한다.

## 정리

- 목표만 주고 맡기면 `exec`, 증거를 직접 보려면 `repl`, 다른 에이전트가 쓰면 `mcp`
- `exec` 의 타임아웃은 작업을 취소하지 않는다. 재시도 전에 세션을 확인한다
- 스냅샷을 새로 찍으면 이전 ref 는 쓰지 않는다
- 비로그인 상태 검증은 격리 프로필을 쓰는 도구에 맡긴다
- 402 로 멈췄으면 그 작업의 모델 비용이 어느 계정에서 나가는지부터 본다

같이 읽을 글:
[Claude Code MCP 서버 등록의 스코프 선택과 API 키 관리](/AI/Claude/mcp-12개-무엇을-왜-붙였나.html) ·
[Claude Code 전역 MCP 등록 해제와 세션 재시작](/AI/Claude/mcp-3종을-전역에서-뺐다.html)
