---
title:  "에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조"
subtitle: "Host 는 앱에 저장한 접속 설정이고 데몬은 에이전트가 도는 서버다. 이 구분으로 접속 오류를 고칠 쪽을 가르고, 프로젝트·워크스페이스·에이전트 용어를 정리했다"
description: "Host 는 앱에 저장한 접속 설정이고 데몬은 에이전트가 도는 서버다. 이 구분으로 접속 오류를 고칠 쪽을 가르고, 프로젝트·워크스페이스·에이전트 용어를 정리했다"

categories:
  - AI
tags:
  - 에이전트 세션 관리

date: 2026-11-30
last_modified_at: 2026-12-30
---
## 결론부터

Paseo 용어는 안에 든 순서대로 쌓으면 안 헷갈린다. **데몬 안에 워크스페이스가, 워크스페이스 안에 에이전트가 있다.** 워크스페이스는 보통 프로젝트로 묶이지만 프로젝트 없이도 만들 수 있다.

```text
Daemon (에이전트가 실제로 도는 서버)
├── Project: my-app (등록한 최상위 폴더)
│   ├── Workspace: main            ← 프로젝트 폴더에서 작업
│   │   ├── Agent session (탭)
│   │   └── Terminal (탭)
│   └── Workspace: fix-login-flow  ← 새 worktree 에서 작업
│       ├── Agent session (탭)
│       └── Agent session (탭)
└── No project (0.22.0 부터)
    └── Workspace: scratch         ← 프로젝트 없이 작업
        └── Agent session (탭)

Host = 앱에 저장한 "저 데몬에 이렇게 붙는다" 는 설정 (트리 밖, 클라이언트 쪽)
```

위 트리에서 Host 만 바깥에 있다. 나머지는 전부 데몬 쪽에 있고, Host 는 앱 쪽에 있다. 이 구분 하나가 접속 용어 전체를 정리해 준다.

이 글의 정의는 Paseo 공식 [용어집(glossary)](https://github.com/getpaseo/paseo/blob/main/docs/glossary.md)과 [문서 색인](https://paseo.sh/llms.txt)의 각 문서에서 가져왔다. **기준 버전은 둘이다.** 처음에는 0.18.1 로 썼고, 2026-12-30 에 CLI 0.22.4 와 그때의 문서로 다시 확인했다. 그사이 바뀐 기본값은 버전을 붙여 적었다.

## 접속: 데몬은 서버이고, Host 는 그 서버를 가리키는 설정이다

- Daemon(데몬) — 에이전트가 실제로 도는 Paseo 서버 프로세스다. 데스크톱 앱은 같은 머신의 데몬을 자동으로 띄운다. 원격 작업이면 다른 머신에 데몬을 띄우고 거기에 붙는다
- Host — 클라이언트(앱) 쪽에 저장하는 **데몬 접속 설정**이다. 앱 화면의 "Add host", "Switch host" 가 이것이다. 한 Host 안에 접속 경로를 여러 개 묶을 수 있다
- Device — Paseo 클라이언트를 돌리는 컴퓨터나 폰이다. Host 설정의 **Devices** 에서 다른 기기를 연결한다
- Relay(릴레이) — VPN·포트 포워딩 없이 붙는 중계 서버다. 데몬이 릴레이로 **바깥 방향 연결**을 열고 폰이 거기서 만난다

Host 에 경로가 여러 개 묶인다는 것은 문서의 예에서 보인다. 릴레이로 페어링한 Host 에 Tailscale 직접 연결을 추가하면, Paseo 는 새 Host 를 만들지 않고 **같은 Host 에 연결을 하나 더** 붙인다. 데몬은 하나이고, 그 데몬에 가는 길이 둘이 된 것이다.

릴레이는 새로 설치하면 꺼져 있다. 앱에서 켜거나, 아래처럼 켜면서 페어링한다. 꺼진 채로 `--relay` 없이 `pair` 만 부르면 실패한다.

```bash
paseo daemon pair --relay
```

이 명령은 QR 코드와 페어링 링크를 출력한다. 폰 앱으로 QR 을 찍거나 링크를 붙여 넣으면 연결된다.

[릴레이 암호화 문서](https://paseo.sh/docs/security/relay-encryption.md)는 릴레이를 **신뢰하지 않아도 되게** 설계했다고 밝힌다. 폰과 데몬 사이는 종단간 암호화(중간 서버도 내용을 못 보는 암호화)라서 릴레이가 보는 것은 IP 주소, 접속 시각, 메시지 크기 같은 것뿐이다. 대신 페어링 링크에 데몬의 공개키가 들어 있으므로 링크는 비밀번호처럼 다룬다.

한 가지 주의할 점이 있다. 앱의 Host 설정 화면이 접속 설정만 다루는 것은 아니다. 이 화면에서 만드는 Agent profile 은 데몬 설정에 저장되고, 요금제 사용량을 조회할지 정하는 Check usage 스위치는 그 Host 에 붙는 모든 기기에 적용된다. **화면 이름이 Host 여도 바뀌는 값은 데몬 쪽에 있을 수 있다.**

### 접속이 안 될 때 어느 쪽 설정을 보나

앞의 두 편에서 겪은 오류를 이 구분에 대 보면 고칠 곳이 갈린다.

| 증상 | 고칠 쪽 | 볼 값 |
|---|---|---|
| 같은 머신의 앱이 `localhost` 로 붙다가 `code 1006` 으로 끊긴다 | 데몬 | `daemon.listen`. Tailscale IP 만 듣게 바꾼 것이 원인이었다 ([7편](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)) |
| 데몬이 `getaddrinfo ENOTFOUND` 로 죽는다 | 데몬 | `daemon.listen`. 0.17.4 는 쉼표로 이은 주소를 받지 못했다 ([8편](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)) |
| `Password required(4401)` 이 나온다 | Host | 앱의 접속 설정에 비밀번호를 넣는다 (8편) |

데몬이 **어디서 접속을 받는지**는 데몬 설정이고, 앱이 **어디로 무엇을 들고 가는지**는 Host 다. 데몬이 듣지 않는 주소라면 Host 를 같은 주소로 다시 만들어도 풀리지 않는다.

## 작업 공간: 워크스페이스는 자리이고, worktree 는 그 자리를 꾸리는 한 방법이다

### Project 와 Workspace

- Project — 등록한 최상위 폴더다. git 레포여도 되고, GitHub 프로젝트여도 되고, **git 이 아닌 그냥 폴더여도 된다.** 앱에서는 "Add project" 로 등록한다
- Workspace — 작업 하나가 벌어지는 자리다. 작업 폴더(cwd) 하나를 갖고, 보통 한 프로젝트에 속한다. 0.22.0 부터는 프로젝트를 고르지 않고도 만들 수 있고, 이런 워크스페이스는 사이드바의 **No project** 아래에 모인다. 그 안에 에이전트 세션, 터미널, 브라우저, diff 를 여러 개 함께 연다

[워크스페이스 문서](https://paseo.sh/docs/workspaces.md)는 이렇게 설명한다. 실제 개발은 긴 채팅 하나에 들어가지 않는다. 한 에이전트에게 기능을 만들게 하고, 터미널에서 서비스를 띄우고, 다른 에이전트에게 diff 리뷰를 시키고, 옆에 브라우저를 켜 둔다. 이것들은 같은 작업이니 같은 자리에 둔다.

### Worktree 와 Isolation

- Worktree — git 의 별도 작업 폴더다. `git worktree list` 에 나오는 것이면 누가 만들었든 worktree 다. Paseo 가 만드는 것은 기본적으로 `$PASEO_HOME/worktrees/` 아래에 생긴다
- Isolation — 워크스페이스를 **만들 때** 고르는 작업 폴더 방식이다. 세 가지가 있다
  - Project directory — 프로젝트 폴더를 그대로 쓴다. 디스크의 파일을 세션끼리 공유한다
  - New worktree — 자기 폴더와 브랜치를 가진 worktree 를 새로 판다
  - Existing worktree — 이미 디스크에 있는 worktree 를 그 브랜치 그대로 쓴다

**Isolation 은 생성 때 한 번 쓰는 입력이지 워크스페이스의 속성이 아니다.** 용어집은 생성 뒤 워크스페이스에 남는 성질을 Workspace kind 라는 이름으로 따로 부른다. 폴더의 실제 git 상태를 보고 정해지는 값이다.

CLI 의 `--isolation` 은 0.18.1 에서 `local` 과 `worktree` 두 값이었고, 0.22.4 에서는 `managed` 가 더해졌다.

| 값 | 작업 폴더 |
|---|---|
| `local` | `--path` 로 넘긴 폴더를 그대로 쓴다. Existing worktree 도 그 경로를 넘긴 `local` 이다 |
| `worktree` | 새 worktree 를 만든다 |
| `managed` | 프로젝트를 지정하지 않을 때 Paseo 가 관리하는 폴더를 쓴다. `--path`·`--project` 와 같이 쓸 수 없다 |

경로·프로젝트·worktree 옵션을 모두 빼면 `managed` 가 기본이다. 프로젝트 폴더에서 일하게 하려면 `--path` 를 빠뜨리지 않는다.

```bash
paseo workspace create --isolation local --path ~/dev/my-app --title main
paseo workspace create --isolation worktree --path ~/dev/my-app --base origin/main
paseo workspace create --isolation worktree --path ~/dev/my-app --base refs/heads/main
```

첫 줄은 프로젝트 폴더에서 작업하는 워크스페이스를, 둘째 줄은 원격의 `main` 에서, 셋째 줄은 내 컴퓨터의 `main` 에서 갈라진 새 worktree 워크스페이스를 만든다. 그냥 `--base main` 이라고 쓰면 원격 브랜치를 먼저 찾는다. **아직 push 하지 않은 로컬 커밋이 빠질 수 있으니**, 거기서 갈라지려면 [worktree 문서](https://paseo.sh/docs/worktrees.md)대로 `refs/heads/main` 을 넘긴다.

### 한 worktree 를 여러 워크스페이스가 쓸 수 있다

워크스페이스와 worktree 는 1:1 이 아니다. 여러 워크스페이스가 같은 worktree 에서 일할 수 있고, 워크스페이스가 하나도 없는 worktree 도 여전히 worktree 다.

같은 폴더를 쓰는 워크스페이스 둘은 무엇을 공유할까. 용어집은 이걸 둘로 가른다.

- 폴더가 정하는 것 — git diff·상태, PR 정보, 파일 탐색기 내용. 같은 폴더면 똑같이 보인다
- 워크스페이스가 갖는 것 — 탭, 에이전트, 터미널, 제목. 옆 워크스페이스로 새지 않는다

### Archive workspace

워크스페이스를 보관(archive)하면 활성 목록에서 빠지고, 그 워크스페이스가 가진 것이 함께 보관된다. 폴더를 지우는지는 경우마다 다르다.

- 일반 폴더 — 지우지 않는다
- Paseo 가 만든 worktree — 그 worktree 를 쓰는 **마지막 워크스페이스가 보관될 때** 지운다. 커밋하지 않은 변경이나 추적하지 않는 파일이 있으면 보관이 막힌다. 단, **gitignore 된 파일(`.env` 등)은 막지 않고 폴더와 함께 지워질 수 있다** ([worktree 문서](https://paseo.sh/docs/worktrees.md)의 What archiving removes)
- `git worktree add` 로 직접 만든 worktree — Existing worktree 목록에는 나오지만 Paseo 가 지우지 않는다

## 에이전트: 에이전트 세션 하나가 탭 하나로 열린다

- Agent session — 워크스페이스 안에서 도는 에이전트 하나다. Provider 하나, Model 하나, 작업 폴더 하나, 대화 기록 하나를 갖는다. 앱 화면에서는 **탭**으로 열린다. UI 에는 아직 "Agent" 라고 적힌 곳이 있지만 용어집은 Agent session 쪽으로 옮겨 가는 중이라고 밝힌다
- Provider — 에이전트를 실제로 돌리는 백엔드다. Claude Code, Codex, GitHub Copilot, OpenCode 등이 있다
- Model — Provider 가 제공하는 특정 LLM 이다
- Mode — Provider 마다 다른 동작 모드다. plan, default, full-access 같은 것이 있고, 앱에는 아이콘으로만 나온다
- Thinking — 생각 수준(thinking level) 설정이다. 고를 수 있는 값은 Provider 와 Model 에 따라 다르다

Provider·Model·Mode·Thinking 을 묶어서 이름을 붙인 것이 Agent profile 이다.

- Agent profile — Provider, Model, Mode, Thinking, 기능 설정, 선택적 시스템 프롬프트, 메모(**When to use**)를 묶은 이름표다. 앱이 아니라 데몬 설정에 저장된다

**프로필은 적용할 때 값을 채워 넣을 뿐, 그 뒤로는 연결이 끊긴다.** 세션이 프로필에 묶이지 않는다. 그래서 저장된 프로필을 나중에 고쳐도 이미 띄운 에이전트는 바뀌지 않는다. 시스템 프롬프트는 새 에이전트를 만들 때만 들어가고, 돌고 있는 에이전트에 프로필을 적용하면 건너뛴다.

When to use 메모는 사람보다 에이전트를 위한 칸이다. 다른 에이전트에게 일을 나눠 주는 에이전트가 이 메모를 읽고 어떤 설정으로 띄울지 고른다.

## 협업과 자동화: Schedule 은 새로 띄우고, Heartbeat 는 다시 깨운다

### Subagent

- Subagent — 부모 에이전트 세션에 딸린 에이전트 세션이다. 컴포저(입력창) 근처의 **Subagents track** 에 나타나고, 열어서 대화를 따라갈 수 있다

같은 명령도 누가 치느냐에 따라 결과가 다르다. 사람이 자기 터미널에서 `paseo run` 을 치면 새 워크스페이스에 에이전트가 생긴다. Paseo 안의 에이전트가 치면 **그 에이전트의 워크스페이스에 subagent 로** 생긴다.

에이전트가 MCP(에이전트와 외부 도구를 잇는 규약) 도구로 다른 에이전트를 다루는 기능은 **0.19.0 부터 기본으로 켜져 있다.** 0.18.1 때는 꺼져 있어 직접 켜야 했다. [오케스트레이션 문서](https://paseo.sh/docs/orchestration.md)에 따르면 끄는 곳은 Settings → Host → Tools & prompts 의 **Enable tools** 다. 셸을 쓸 수 있는 에이전트는 이걸 꺼도 CLI 로 같은 일을 할 수 있다.

### Queue · Steer · Interrupt

돌고 있는 에이전트에 메시지를 보낼 때, 지금 진행 중인 턴을 어떻게 할지 고르는 세 가지다. `paseo send --help` 의 `--behavior` 설명이 이렇다.

- Queue — 진행 중인 턴이 끝날 때까지 기다렸다가 보낸다
- Steer — 진행 중인 턴에 끼워 넣는다
- Interrupt — 진행 중인 턴을 끊고 대체한다

기본값은 보내는 쪽에 따라 다르다. 사람이 보내면 Interrupt 가 기본이다. 에이전트가 보내면 0.19.1 부터 Steer 가 기본이고, Provider 가 Steer 를 지원하지 않으면 Queue 처럼 턴이 끝나기를 기다린다. 0.18.1 때는 에이전트도 턴이 끝나기를 기다리는 쪽이 기본이었다.

끼워 넣은 메시지를 Provider 가 읽기 전에 턴이 끊기면 그 메시지를 잃을 수 있다. 꼭 전달돼야 하는 지시라면 보낸 뒤 대화에 반영됐는지 본다.

### Schedule 과 Heartbeat

둘 다 cron(정해진 주기마다 실행하는 규칙)으로 돈다. 엔진은 같고 하는 일이 다르다.

- Schedule — 실행할 때마다 **새 에이전트**를 띄운다. 매일 아침 이슈 정리처럼 깨끗한 상태에서 시작할 일에 쓴다
- Heartbeat — **이미 있는 에이전트 하나**에 주기적으로 프롬프트를 다시 보낸다. 같은 대화를 이어 가며 CI 가 통과할 때까지 지켜보는 일에 쓴다

Schedule 은 실행마다 워크스페이스를 하나 만든다. **Archive on finish** 가 기본으로 켜져 있어서 실행이 끝나면 그 워크스페이스와 에이전트가 보관된다. 결과를 남겨 두려면 이 옵션을 끈다. Heartbeat 는 기존 에이전트를 쓰므로 이 옵션이 없다.

정해진 시각이 아니라 GitHub 댓글이나 Slack 멘션 같은 이벤트로 에이전트를 띄우는 것은 Hub 라는 별도 기능이다.

### Fork

- Fork — 다른 세션의 대화 기록 사본을 들고 **새 에이전트 세션**을 시작한다. 원래 세션은 건드리지 않고 그대로 돈다. "Fork in a new tab" 과 "Fork in a new workspace" 두 가지가 있다

git 의 fork 와는 상관이 없다. 파일을 떼어 내는 것은 worktree 이고, Fork 가 복사하는 것은 대화 기록이다.

### Skill 과 Plugin

- Skill — 에이전트가 쓰는 재사용 지시문이다. Paseo 는 [오케스트레이션 스킬](https://paseo.sh/docs/skills.md) 네 개를 제공한다
  - `/paseo` — 에이전트·워크스페이스·스케줄 다루는 법을 담은 기본 참조
  - `/paseo-handoff` — 작업과 맥락을 다른 에이전트에게 넘긴다
  - `/paseo-advisor` — 다른 에이전트에게 두 번째 의견을 받는다. 파일은 고치지 않는다
  - `/paseo-committee` — 두 에이전트가 어려운 문제를 따로 분석하게 한다
- Plugin — 데몬 하나에 설치하는 확장이다. 에이전트가 읽는 지시문인 Skill 과 달리 Paseo 자체의 화면·명령·Provider 를 늘린다. 만들고 설치하는 법은 [플러그인 문서](https://paseo.sh/docs/plugins.md)에 있다

## 그럼 git 레포가 아니면 Paseo 를 못 쓰나

쓸 수 있다. Project 는 git 이 아닌 폴더여도 되고, Isolation 을 Project directory 로 고르면 worktree 없이 그 폴더에서 바로 일한다.

문서가 드는 기준은 **작업에 자기만의 파일 사본이 필요한가**다. 필요하면 New worktree 로 폴더와 브랜치를 따로 갖게 한다. 병렬로 도는 에이전트들이 서로의 변경을 밟지 않는 것도 이 덕분이다. 디스크의 파일을 세션끼리 그대로 공유해도 되는 작업이면 Project directory 로 충분하다.

반대로 worktree 를 만들어도 Paseo 의 단위는 여전히 워크스페이스다. worktree 는 워크스페이스의 파일을 떼어 놓는 수단이지, 워크스페이스를 대신하는 개념이 아니다.

## 이 글이 확인한 것과 못 한 것

- CLI 0.22.4 로 다시 본 것은 도움말이다. `paseo send --help` 의 `--behavior` 기본값과 `paseo workspace create` 의 `--isolation`·`--base` 설명을 확인했다. 기본값이 바뀐 버전은 변경 이력에서 찾았다
- 용어집은 GitHub 의 개발 브랜치(main) 문서라 설치된 버전과 다를 수 있다
- 처음 쓸 때 0.18.1 CLI 로 직접 대조한 것은 셋이다. `paseo send --help` 의 `--behavior` 설명, `paseo workspace create --isolation` 이 `local|worktree` 두 값을 받는 것, `--host` 가 데몬 주소를 받는 것
- 앱 화면의 메뉴 이름(Settings → Host → … 같은 경로)은 문서에서 옮긴 것이고 앱에서 하나하나 눌러 보지는 않았다
- Thinking 은 용어집에 독립 항목이 없다. 에이전트 컨트롤과 프로필 문서에 나오는 설명만 옮겼다

## 정리

헷갈리는 짝은 질문 하나로 가를 수 있다.

| 헷갈리는 짝 | 가르는 질문 |
|---|---|
| Daemon / Host | 에이전트가 도는 서버인가, 앱에 저장한 접속 설정인가 |
| Workspace / Worktree | Paseo 의 작업 자리인가, git 의 작업 폴더인가 |
| Isolation / Workspace kind | 만들 때 고른 입력인가, 만든 뒤 git 상태로 정해진 성질인가 |
| Schedule / Heartbeat | 매번 새 에이전트를 띄우나, 같은 에이전트를 다시 깨우나 |
| Fork / Worktree | 대화 기록을 복사하나, 파일을 떼어 놓나 |

Session 은 짝이 아니라 한 단어에 뜻이 둘이다. 하나는 클라이언트와 데몬 사이의 접속으로, 내부에서만 쓰는 말이다. 다른 하나는 사용자가 보는 에이전트 세션이다. 화면이나 문서에서 그냥 "세션" 이라고 하면 대개 후자다. Claude Code 나 Codex 가 자기 쪽에 남기는 세션 기록은 이 둘과 또 다른 것이다.

다른 도구에서 Paseo 로 세션을 옮긴 경위는 [Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)에 적었다.

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. [에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)
9. 에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조 (이 글)
