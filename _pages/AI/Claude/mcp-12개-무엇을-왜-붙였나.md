---
title:  "Claude Code MCP 서버 등록의 스코프 선택과 API 키 관리"
subtitle: "settings.json 의 mcpServers 는 읽히지 않아 claude mcp add 로 등록한다. local·project·user 스코프를 고르는 기준, API 키를 평문으로 남기지 않는 방법, 버전 고정 스크립트를 정리했다"
description: "settings.json 의 mcpServers 는 읽히지 않아 claude mcp add 로 등록한다. local·project·user 스코프를 고르는 기준, API 키를 평문으로 남기지 않는 방법, 버전 고정 스크립트를 정리했다"
categories:
  - AI
tags:
  - MCP
  - Claude Code
  - 비밀 관리

date: 2026-08-27
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/mcp_thumbnail.jpg"
card_thumbnail: "/assets/img/thumbnail/mcp_card.jpg"
---
## 결론부터

MCP(Model Context Protocol)는 AI 가 외부 서비스를 도구로 쓰게 해 주는 규약이다. 개념은 [따로 쓴 글](/AI/MCP/MCP란.html)에 있다. Claude Code 에 붙일 때 정할 것은 넷이다.

- **어디에 등록하나** — `settings.json` 의 `mcpServers` 는 읽히지 않는다. `claude mcp add` 로 등록한다
- **어느 스코프로 거나** — 기본값인 local 에서 시작하고, 팀이 같이 쓰면 project, 모든 세션에 필요하면 user 로 넓힌다
- **키를 어디에 두나** — 설정에는 `${변수}` 만 적고 값은 환경변수로 넘긴다
- **어느 버전을 실행하나** — `npx` 로 띄우는 서버는 버전을 고정한다

```bash
claude mcp add chrome-devtools -- npx -y chrome-devtools-mcp@1.7.0   # 지금 프로젝트에만 (local)
claude mcp list                                                      # 등록·연결 상태 확인
claude mcp get chrome-devtools                                       # 어느 스코프이고 무엇을 실행하는지
```

## settings.json 에 쓰면 안 읽힌다

MCP 를 `settings.json` 에 적어두면 dotfiles 심링크(원본을 가리키는 바로가기 파일)로 맥 4대에 퍼질 테니 편할 것 같았다. 그런데 **Claude Code 가 그 자리를 읽지 않는다.** 선언해 둔 서버가 `claude mcp list` 에 나오지 않았고 세션의 도구 목록에도 없었다.

2026-12-30 에 2.1.354 로 다시 확인했다. 빈 설정 폴더를 만들어 같은 서버를 `settings.json` 과 세 스코프에 하나씩 넣었더니, `settings.json` 에 적은 것만 목록에서 빠졌다. **경고도 나오지 않는다.**

| 적은 곳 | `claude mcp list` |
|---|---|
| `settings.json` 의 `mcpServers` | 나오지 않는다 |
| `claude mcp add` (local) | 나온다 |
| `claude mcp add -s user` | 나온다 |
| `claude mcp add -s project` | 나온다. 승인 전에는 `Pending approval` |

여러 기기에 퍼뜨리고 싶으면 파일을 공유하지 말고, 설치 스크립트가 `claude mcp add` 를 부르게 한다.

## 스코프를 고르는 기준

[공식 문서](https://code.claude.com/docs/en/mcp)의 스코프는 셋이다. 이름이 겹치면 local, project, user 순으로 앞의 것이 이긴다. 항목을 합치지 않고 하나만 통째로 쓴다.

| 스코프 | 읽히는 곳 | 저장되는 곳 | 고르는 경우 |
|---|---|---|---|
| `local` (기본) | 지금 프로젝트만 | `~/.claude.json` | 나만 쓰거나 시험해 본다 |
| `project` | 지금 프로젝트만 | 레포의 `.mcp.json` | 팀원도 같은 서버가 필요하다 |
| `user` | 내 모든 프로젝트 | `~/.claude.json` | 어느 프로젝트에서든 매번 쓴다 |

user 로 걸기 전에 한 번 더 따진다. 로컬에서 프로세스로 뜨는 서버는 **세션마다 하나씩 뜬다.** 나는 세 개를 user 로 걸었다가 [메모리 때문에 뺐다](/AI/Claude/mcp-3종을-전역에서-뺐다.html).

project 는 받는 쪽도 생각한다. `.mcp.json` 은 커밋되므로 팀원의 컴퓨터에서 실행할 명령을 정하는 파일이다. 대화형 세션은 실행 전에 승인을 묻지만, **`claude -p` 는 물을 수 없어 그대로 띄운다.** 남의 레포에서 `claude -p` 를 돌릴 때는 `--strict-mcp-config` 로 막는다.

이 셋 말고도 플러그인이 등록하는 서버와 claude.ai 계정에 연결한 커넥터가 있다. 커넥터는 로컬 파일에 정의가 없다. 설정 파일에서 못 찾겠으면 `claude mcp list` 에서 이름을 찾아 `claude mcp get` 으로 출처를 본다.

## API 키를 평문으로 남기지 않는다

`-e API_KEY=실제값` 으로 등록하면 그 값이 `~/.claude.json` 이나 `.mcp.json` 에 그대로 적힌다. 설정에는 변수 이름만 적는다. 작은따옴표로 감싸야 셸이 먼저 풀지 않는다.

```bash
claude mcp add -s user my-server -e 'API_KEY=${MY_SERVICE_KEY}' -- npx -y my-mcp-server@1.0.0
```

저장된 파일에는 `${MY_SERVICE_KEY}` 가 그대로 남고, Claude Code 가 서버를 띄울 때 환경변수의 값으로 바꿔 넘긴다. 확인용 서버로 값이 넘어가는 것과 설정 파일에 값이 없는 것을 봤다. 변수가 없으면 목록 명령이 이렇게 알려 준다.

```text
[Warning] [my-server] mcpServers.my-server: Missing environment variables: MY_SERVICE_KEY
```

- `.mcp.json` 은 커밋되는 파일이다. 여기에 실제 키를 적으면 레포로 나간다
- 원격(HTTP) 서버의 헤더에도 같은 문법을 쓴다. 다만 `ANTHROPIC_API_KEY` 처럼 정해진 이름은 빈 값으로 읽힌다. 서비스 전용 이름을 따로 만든다
- OAuth 를 지원하는 원격 서버라면 키를 적지 않고 `/mcp` 에서 로그인한다
- 이미 평문으로 넣었다면 지우고 다시 등록한 뒤 **키도 새로 발급한다**

2026년 8월에 살펴본 내 `~/.claude.json` 에도 API 키가 평문으로 있었다. 화면을 캡처하거나 설정을 붙여 넣기 전에 `~/.claude.json` 의 `env` 와 `headers` 를 먼저 본다.

## 버전을 고정한다

`npx -y 패키지@latest` 는 확인 없이 최신 버전을 받아 실행한다. 패키지가 탈취되면 그 코드가 바로 돈다. `chrome-devtools` 는 브라우저를 조작하는 서버라 특히 위험해서 버전을 박았다.

설치 스크립트에서 등록 여부만 보면 옛 버전이 남는다. **버전 문자열까지 비교해서 다르면 지우고 다시 건다.** 아래는 모든 세션에 필요한 서버를 user 로 걸 때의 예시다. `claude mcp get` 은 같은 이름의 local 등록을 먼저 보여 주므로, 파일에서 user 항목만 읽어 비교한다.

```bash
VER="1.0.0"
if jq -e --arg p "my-mcp-server@$VER" '.mcpServers["my-server"].args | index($p)' \
     "${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json" >/dev/null 2>&1; then
  echo "이미 등록됨 (@$VER)"
else
  # 존재 여부만 보면 낡은 핀이 남는다
  claude mcp remove -s user my-server >/dev/null 2>&1 || true
  claude mcp add -s user my-server -e 'API_KEY=${MY_SERVICE_KEY}' -- npx -y "my-mcp-server@$VER"
fi
```

버전을 올릴 때는 `VER` 만 바꾸고 다시 실행한다.

## 도구 개수보다 왕복 횟수를 본다

2026년 8월에는 서버를 12개까지 붙였다. 그때 브라우저 자동화의 1순위는 도구가 30개인 `chrome-devtools` 가 아니라 도구가 하나뿐인 [Aside](/AI/Claude/aside란.html) 였다. 클릭·입력·확인을 도구 호출로 하나씩 나누는 대신 코드 한 덩어리로 묶어 보낼 수 있어서다. 콘솔이나 성능 트레이스처럼 그걸로 안 되는 일만 `chrome-devtools` 로 보냈다.

그 뒤 Aside 와 GitHub MCP, 전역 `chrome-devtools` 는 등록을 뺐다. 붙이기 전에 볼 것은 셋이다. 이미 있는 CLI 로 되는 일인지, 모든 세션에 필요한지, 한 작업에 몇 번을 왕복하는지다.

## 정리

- `settings.json` 의 `mcpServers` 는 경고 없이 무시된다. `claude mcp add` 로 등록하고 `claude mcp list` 로 확인한다
- 스코프는 local 에서 시작한다. user 로 건 로컬 서버는 세션마다 프로세스가 된다
- 설정 파일에는 `${변수}` 만 남긴다
- `npx` 서버는 버전을 고정하고, 스크립트는 버전까지 비교한다

같이 읽을 글:
[MCP 란](/AI/MCP/MCP란.html) ·
[Claude Code 전역 MCP 등록 해제와 세션 재시작](/AI/Claude/mcp-3종을-전역에서-뺐다.html) ·
[Claude Code 설정을 맥 4대에 나눠 담기](/AI/Claude/claude-code-셋업-계층과-플러그인.html)
