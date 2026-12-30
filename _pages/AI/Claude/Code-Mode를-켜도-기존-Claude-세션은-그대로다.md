---
title:  "Claude Code의 Code Mode가 기존 세션에 적용되지 않는 이유"
subtitle: "Code Mode 여부는 세션을 시작할 때 정해진다. 환경변수를 켜도 일반 모드로 시작한 세션은 일반 모드로 재개되고, Code Mode 세션은 변수를 끄면 재개할 수 없다"
description: "Code Mode 여부는 세션을 시작할 때 정해진다. 환경변수를 켜도 일반 모드로 시작한 세션은 일반 모드로 재개되고, Code Mode 세션은 변수를 끄면 재개할 수 없다"

categories:
  - AI
tags:
  - Claude Code
  - 에이전트 세션 관리

date: 2026-12-09
last_modified_at: 2026-12-30
---
## 결론부터

`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` 을 설정했는데 이어서 연 세션이 그대로라면 정상 동작이다. **Code Mode 여부는 세션을 처음 시작할 때 정해진다.** 적용하려면 새 세션을 시작해야 한다.

| 세션을 시작한 모드 | 변수를 켜고 재개 | 변수를 끄고 재개 |
|---|---|---|
| 일반 모드 | 일반 모드로 열린다 | 일반 모드로 열린다 |
| Code Mode | Code Mode 로 열린다 | 재개가 거부된다 |

[공식 문서](https://code.claude.com/docs/en/code-mode)에 적힌 동작이고, 2026-12-29 에 확인했다. Code Mode 는 실험 기능이라 바뀌거나 없어질 수 있다.

## Code Mode 를 켜는 방법

Code Mode 를 켜면 Claude 가 도구를 하나씩 부르는 대신, 여러 도구 호출을 담은 JavaScript 를 써서 한 번에 실행한다.

한 번만 써 보려면 변수를 붙여 실행한다.

```bash
CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude
```

새 세션마다 켜려면 `~/.claude/settings.json` 에 넣는다. 프로젝트 설정 파일에 넣은 값은 무시된다.

```json
{
  "env": {
    "CLAUDE_CODE_EXPERIMENTAL_CODE_MODE": "1"
  }
}
```

## 지금 세션이 Code Mode 인지 확인하는 방법

설정 파일은 새 세션의 기본값만 알려 준다. 실제 적용 여부는 세션 위쪽에 나오는 줄로 본다.

```text
Code Mode (experimental) is on · this session can be resumed only with Code Mode on
```

아래 줄이 나오면 이 세션은 일반 모드다.

```text
Code Mode (experimental) will be on after you quit and start Claude Code again the same way. This session uses the ordinary tools.
```

`Code Mode (experimental) isn't available` 로 시작하면 요구 조건이 맞지 않는 것이다. 이유가 같은 줄에 나오고 `/status` 에서도 볼 수 있다. 자주 걸리는 요구 조건은 아래와 같다([전체 목록](https://code.claude.com/docs/en/code-mode#requirements), 2026-12-30 확인).

- **실행 위치** — 터미널에서 연 대화형 `claude` 세션이어야 한다. VS Code 패널, 데스크톱 앱, 클라우드 세션에서는 켜지지 않는다
- **버전** — 2.1.323 이상. Amazon Bedrock 같은 클라우드 제공자를 거치면 2.1.331 이상이 필요하고, 게이트웨이를 거치면 쓸 수 없다
- **모델과 설치** — 지원 모델과 네이티브 설치본이 필요하다

## 겪은 일: 설정은 켜져 있는데 일반 모드인 세션이 있었다

여러 PC 의 Claude 세션을 모두 Code Mode 로 맞추려 했다. 설정은 이미 켜져 있어서 고칠 것이 없었다. 그런데도 두 세션은 일반 모드였다. 둘 다 일반 모드로 시작한 세션이었다.

나는 그 두 세션의 대화 기록 파일을 백업한 뒤 직접 고쳐서 모드를 바꿨다. 문서에 없는 우회책이고 버전이 바뀌면 깨질 수 있어 권하지 않는다. 대화를 이어 갈 필요가 있다면 남은 작업과 결정 사항을 요약하게 한 뒤, 그 요약으로 새 세션을 시작하는 편이 안전하다.

## 전부 켜기 전에 확인할 것

- **못 쓰는 기능** — Remote Control, Claude in Chrome, computer use 를 쓸 수 없다. 이 기능이 필요한 세션은 일반 모드로 시작한다
- **되돌리기** — 변수를 끄면 Code Mode 로 만든 세션을 재개할 수 없다. 끄기 전에 이어 갈 세션이 있는지 본다
- **MCP 도구가 안 보일 때** — 도구가 없어진 것이 아니라 부르는 자리가 다를 수 있다. 내 경우 MCP 도구 하나를 찾지 못했는데, 코드 안에서 `mcp__<서버>__<도구>` 형식의 이름으로 불러야 했다

## 정리

- 환경변수와 설정 파일은 새 세션의 기본값이다
- 기존 세션은 시작할 때의 모드를 유지한다
- 켜졌는지는 설정값이 아니라 세션에 표시된 줄이나 `/status` 로 확인한다
- 끄기 전에는 Code Mode 세션을 더 이어 갈 일이 있는지 먼저 본다
