---
title:  "Superpowers가 AI 코딩에 설계와 검증 절차를 적용하는 방식"
subtitle: "설계 승인 전에는 만들지 말라는 규칙을 훅이 아니라 스킬 문서로 지시한다. 7.0.2 의 스킬 15개와 예외, 못 잡는 것을 정리했다"
description: "설계 승인 전에는 만들지 말라는 규칙을 훅이 아니라 스킬 문서로 지시한다. 7.0.2 의 스킬 15개와 예외, 못 잡는 것을 정리했다"
categories:
  - AI
tags:
  - 에이전틱 워크플로우
  - 스킬

date: 2026-08-27
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/claude_card.png"
---
## 한 줄로

**AI 에게 "바로 코딩하지 말고 이 절차를 밟아라" 를 지시하는 플러그인**이다. 코드로 막는 것이 아니라 스킬 문서로 시킨다.

**일하는 순서를 바꾸는 데 초점을 둔다.** 설치하면 절차별 스킬을 쓸 수 있고,
Claude 가 작업에 들어가는 방식이 달라진다.

만든 사람은 Jesse Vincent(obra), MIT 라이선스다. Anthropic 공식
마켓플레이스에 올라와 있어 한 줄로 깔린다.

```
/plugin install superpowers@claude-plugins-official
```

## 무엇이 들어 있나

스킬 15개다. 내 머신에 깔린 7.0.2(2026-11-03 릴리스) 기준으로 전부 나열하면 이렇다. 이 글을 처음 쓴 6.3.0 때는 `diagnosing-superpowers` 가 없는 14개였다.

| 스킬 | 언제 |
|---|---|
| `brainstorming` | 기능을 만들기 전 — 요구사항과 설계를 먼저 캐묻는다 |
| `writing-plans` | 요구사항이 정해진 뒤 계획 문서를 쓴다 |
| `executing-plans` | 그 계획을 순차 실행한다 |
| `subagent-driven-development` | 계획을 서브에이전트에게 나눠 실행한다 |
| `dispatching-parallel-agents` | 독립적인 일 2개 이상을 동시에 던진다 |
| `test-driven-development` | 구현 전에 테스트부터 쓴다 |
| `systematic-debugging` | 버그를 만나면 고치기 전에 원인을 좁힌다 |
| `requesting-code-review` | 작업을 마치고 리뷰를 요청한다 |
| `receiving-code-review` | 받은 리뷰를 맹목적으로 따르지 않고 검증한다 |
| `verification-before-completion` | "다 됐다" 고 말하기 전에 실제로 돌려본다 |
| `using-git-worktrees` | 작업을 격리된 워크트리에서 한다 |
| `finishing-a-development-branch` | 브랜치를 어떻게 정리할지 결정한다 |
| `writing-skills` | 스킬 자체를 만들거나 고칠 때 |
| `diagnosing-superpowers` | 이 플러그인을 쓴 세션이 왜 잘못됐는지 되짚을 때 |
| `using-superpowers` | 위 스킬들을 언제 부를지 정하는 진입점 |

이름만 봐도 성격이 보인다. **테스트·디버깅·리뷰·검증 스킬이 다섯 개**다. 코드를 더 빨리 쓰게 하는
스킬은 하나도 없다.

## 핵심은 게이트다

`brainstorming` 스킬 안에 이런 태그가 있다. 7.0.2 원문의 앞부분이다.

```
<HARD-GATE>
Nothing gets built until your human partner approves the design doc:
the short one for a small change, the full one for a project.
Building includes writing product code, scaffolding, installing
dependencies, creating projects, and invoking an implementation skill.
Reading and exploring are fine.
...
</HARD-GATE>
```

"설계 문서를 승인받기 전에는 **아무것도 만들지 말라**" 는 것이다. 읽고 살펴보는 것은 괜찮다.

7.0.0 에서 이 스킬이 다시 쓰이면서 예외가 생겼다. 6.3.0 의 게이트는 "절차는 일의 크기에 맞춰 줄여도 승인은 빼지 않는다"였다. 지금은 이렇게 갈린다.

| 상황 | 7.0.2 가 시키는 것 |
|---|---|
| 필요한 정보가 요청에 다 있는 작은 일 | 질문도 설계 문서도 없이 바로 한다 |
| 작은 변경 | 짧은 설계 문서를 승인받는다 |
| 프로젝트 | 전체 설계 문서를 승인받는다 |
| 버릴 시제품(spike) | 동의하면 승인 문서 없이 만든다. 계속 쓰려면 다시 게이트를 거친다 |
| 사용자가 질문을 건너뛰겠다고 함 | 게이트도 함께 끝난다 |

TDD 스킬에도 비슷한 문장이 있다. 절 제목이 **"The Iron Law"** 다.

```
NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST
```

## 순서가 정해져 있다

스킬들이 흩어져 있는 게 아니라 흐름을 이룬다. 대략 이런 순서다.

```
brainstorming        설계를 캐묻고 승인받는다      ← 여기서 막힌다
      ↓
writing-plans        구현 계획을 잘게 쪼갠다
      ↓
using-git-worktrees  실행 직전에 격리된 작업 공간을 만든다
      ↓
subagent-driven-development / executing-plans
      ↓
test-driven-development   RED → GREEN → REFACTOR
      ↓
requesting-code-review    리뷰를 받는다
      ↓
finishing-a-development-branch   병합·PR·보류 중 선택 (폐기는 직접 요청할 때만)
```

계획을 쪼개는 단위도 정해져 있다. 7.0.2 의 `writing-plans` 는 작업 하나를 **따로 테스트하고 리뷰할 수 있는 가장 작은 단위**로 잡고, 그 안의 단계마다 결과를 확인할 수 있게 쓰라고 한다.
`TBD` 처럼 아무것도 정하지 않는 줄은 자기검토에서 걸러낸다. 6.3.0 에 있던 "2~5분" 기준은 빠졌다.

## 강제력의 정체

여기서 짚어둘 게 있다. 이 게이트는 **훅이 아니라 문장**이다.

- 훅 — 스크립트가 도구 호출을 실제로 막는다. 모델의 협조가 필요 없다
- 스킬의 MUST — 모델에게 강하게 말하는 것이다. 대체로 지켜지지만 보장은 아니다

같은 구분을 [훅은 언제 막고 언제 못 막나](/AI/Claude/훅은-언제-막고-언제-못-막나.html)
에서 실측으로 다뤘다. 승인 생략 목록인 `--allowedTools` 는 나머지 도구를 막지 않았고, `PreToolUse` 훅은
도구 호출을 실제로 막았다.

Superpowers 는 위 두 가지 중 스킬의 MUST 에 해당한다. **절차를 코드로 막는 게 아니라 규율로 세운다.**
문장 강도를 극단까지 올려 그 격차를 메우는 방식이고, `using-superpowers` 에는 이런
기준까지 적혀 있다.

```
If you think there is even a 1% chance a skill might apply to what you are doing,
you ABSOLUTELY MUST invoke the skill.
```

1% 라도 해당될 것 같으면 무조건 부르라는 것이다. 판단 재량을 최대한 좁힌다.

## 안 맞는 경우도 있다

이 게이트가 늘 이득은 아니다. 버릴 시제품이나 오타 한 줄에 설계 승인을 붙이면 과하다. 7.0 의 예외 두 개가 바로 이 경우다.

설계를 거쳐도 못 잡는 것이 있다. [명세 작성 → 검토 → 계획 → 구현](/AI/Claude/ai에게-스펙을-쓰게-하고-자기검토를-시키고-구현하기.html) 순서로 기능 하나를 만든 적이 있는데, 결과가 이렇게 갈렸다.

- 잡은 것 — 문법이 틀린 쿼리, 기존 화면에 영향을 주는 모달 구조. 둘 다 코드를 쓰기 전에 고쳤다
- 놓친 것 — 명세에 적힌 표시 이름과 권한 표시 규칙. 계획에서 빠져 구현한 뒤 따로 고쳤다

**설계 승인은 구조를 잡는 절차이고 세부 누락은 테스트와 리뷰가 잡는다.** 스킬이 설계에서 끝나지 않고 TDD 와 리뷰까지 이어지는 이유로 읽힌다.

상황마다 필요한 절차가 달라서 전역 규칙에 라우팅을 적어뒀다. 상황별로 어느 스킬을 쓸지 미리 정해둔 것이다.

| 상황 | 사용 |
|---|---|
| 새 기능 (대화형) | brainstorming → writing-plans → subagent-driven-development |
| 버그 수정 | systematic-debugging |
| 완료 검증 | verification-before-completion **1회만** |

마지막 줄에 "1회만" 이 붙은 이유가 있다. 다른 플러그인(OMC)에도 검증 단계가 있어서, 둘 다
돌리면 검증이 겹칠 수 있다. 이 조합 문제는 [AI 작업 규칙을 전역 설정·스킬·훅으로 나눈 이유](/AI/Claude/에이전틱-워크플로우-설계란.html)에서 다룬다.

## 정리

- **무엇** — 절차 규율을 스킬 15개(7.0.2)로 심는 공식 마켓플레이스 등록 플러그인 (MIT, obra)
- **성격** — 기능 추가가 아니라 순서 변경. 15개 중 테스트·디버깅·리뷰·검증 스킬이 다섯
- **강제력** — 훅이 아니라 문장. 강하게 말하지만 물리적 차단은 아니다
- **핵심** — `HARD-GATE`. 설계 승인 전에는 만들지 않는다. 7.0 부터 작은 일과 시제품은 예외가 있다
- **주의** — 버전마다 스킬 내용이 바뀐다. 인용문은 설치된 버전의 `SKILL.md` 로 확인한다. 다른 플러그인과 검증이 겹칠 수 있다

같이 읽을 글:
[Claude Code 설정을 맥 4대에 나눠 담기](/AI/Claude/claude-code-셋업-계층과-플러그인.html)
