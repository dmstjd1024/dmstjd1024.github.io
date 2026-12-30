---
title:  "에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기"
subtitle: "herdr api schema 로 파라미터와 응답 구조를 확인하고, 막힌 에이전트를 찾는 플러그인을 소켓 API 로 만들었다"
description: "herdr api schema 로 파라미터와 응답 구조를 확인하고, 막힌 에이전트를 찾는 플러그인을 소켓 API 로 만들었다"
categories:
  - AI
tags:
  - 외부 API 연동

date: 2026-09-14
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/herdr_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/herdr_card.png"
---

## 한 줄로

Herdr 의 [Socket API 문서](https://herdr.dev/tui/docs/socket-api/)에는 메서드 이름이 영역별로 적혀 있다.
플러그인을 만들 때 필요한 **파라미터와 응답의 정확한 구조는 `herdr api schema --json` 이 출력하는 스키마에서 본다.**

이 글은 그 스키마를 읽고, 소켓에 요청을 직접 보내 보고, 막힌 에이전트를 찾는 플러그인을 만든 기록이다.
기준은 Herdr 0.9.0 이다.

- 액션을 부를 때는 액션 ID 를 먼저 쓴다. `--plugin` 을 앞에 두면 `unknown option` 이 난다
- `agent.wait` 은 지정한 상태가 되거나 제한 시간이 끝날 때까지 요청 하나로 기다린다. 반복 조회가 필요 없다
- 스키마를 zsh 의 `echo` 로 옮기면 JSON 이 깨진다. 파일로 바로 받는다

## 문서와 스키마가 나눠 갖는 것

| 알고 싶은 것 | 보는 곳 |
|---|---|
| 어떤 메서드가 있나 | Socket API 문서의 Raw methods 표. [0.9.0 태그의 문서](https://github.com/herdrdev/herdr/blob/v0.9.0/docs/next/website/src/content/docs/socket-api.mdx)에는 89개가 있고, [현재 페이지](https://herdr.dev/tui/docs/socket-api/)는 `pane.graphics.*` 4개가 빠져 85개다 |
| 파라미터 이름·필수 여부·응답 필드 | `herdr api schema --json` |
| 플러그인 매니페스트와 환경변수 | [플러그인 문서](https://herdr.dev/tui/docs/plugins/) |

스키마의 요청 메서드는 102개로 표보다 많다. `server.live_handoff`, `integration.list` 처럼 표에 없는 이름도 스키마에는 있다.

## 스키마는 바이너리 안에 있다

`herdr api` 에 하위 명령이 둘 있다.

```
Commands:
  snapshot  Print the live session snapshot
  schema    Print or write the bundled API schema
```

`bundled` — **번들된** 스키마다. 서버에 물어보는 게 아니라 바이너리가 들고 있다.
그냥 치면 요약 몇 줄만 나온다.

```
Herdr API schema
protocol: 22
schema_version: 1
schemas: error_response, event, request, subscription_event, success_response
```

전체 스키마는 `--json` 을 붙여야 나온다.

```bash
herdr api schema --json > schema.json
# 275,126 bytes
```

⚠️ `--json` 과 `--output` 은 **같이 못 쓴다.** 둘 다 주면
`usage: herdr api schema [--json | --output PATH]` 로 거절당한다.
파일로 받고 싶으면 위처럼 리다이렉트하거나 `--output` 만 쓴다.

### 파싱이 깨지면 스키마보다 옮긴 방법을 본다

받은 스키마를 `json.load()` 로 읽다가 이 오류를 만났다.

```
JSONDecodeError: Invalid control character at: line 7627 column 109
```

문자열 안에 실제 줄바꿈이 들어 있다는 뜻이다. 처음에는 Herdr 스키마에 줄바꿈이 그대로 들어 있다고 보고 `strict=False` 로 읽었다.
그런데 [0.9.0 저장소의 스키마 파일](https://github.com/herdrdev/herdr/blob/v0.9.0/docs/next/api/herdr-api.schema.json)은 엄격 모드로도 읽힌다.
그 줄의 줄바꿈은 `\n` 두 글자로 올바르게 적혀 있다.

같은 파일을 zsh 변수에 담아 `echo` 로 저장하면 **같은 줄 같은 칸에서 같은 오류가 난다**(2026-12-30 별도 재현).
zsh 의 `echo` 는 `\n` 을 실제 줄바꿈으로 바꾼다. 당시 명령 기록은 없지만 원인은 이쪽일 가능성이 크다.

```bash
x=$(herdr api schema --json); echo "$x" > schema.json   # zsh 에서 깨진다
herdr api schema --json > schema.json                   # 그대로 저장된다
```

## 메서드 102개

요청은 JSON-RPC 꼴이다. 최상위에 `id` 가 필수고, `oneOf` 아래 각 변형이
`method` 상수와 `params` 참조를 들고 있다.

```json
{"properties": {"method": {"const": "ping", ...},
                "params": {"$ref": "#/schemas/request/$defs/PingParams"}},
 "required": ["method", "params"]}
```

`method` 상수만 전부 뽑아 계열별로 세면 이렇다.

| 계열 | 개수 | 대표 메서드 |
|---|---|---|
| `pane.*` | 36 | `split` · `send_keys` · `read` · `wait_for_output` |
| `agent.*` | 12 | `start` · `prompt` · `wait` · `explain` |
| `plugin.*` | 11 | `link` · `action.invoke` · `pane.open` |
| `workspace.*` | 9 | `create` · `move_block` · `report_metadata` |
| `tab.*` | 7 | `create` · `move` · `focus` |
| `server.*` | 5 | `stop` · `live_handoff` · `reload_config` |
| 나머지 13계열 | 22 | `worktree` · `layout` · `integration` · `events` … |

합치면 102개다. 요청 스키마의 타입 정의는 121개다.

<div class="diagram">
{% include diagrams/herdr--api-surface.svg %}
</div>

## 직접 찔러본다

소켓은 `herdr status` 가 알려준다.

```
socket: /Users/…/.config/herdr/herdr.sock
```

권한은 `srw-------` — 내 계정만 읽고 쓴다. 프로토콜 번호(22)가
클라이언트·서버 양쪽에 같이 찍혀 있어서, 버전이 어긋나면 바로 드러나는 구조다.

핸드셰이크는 없다. **한 줄 JSON 을 던지면 한 줄 JSON 이 돌아온다** (JSON Lines).

```python
import socket, json, os

def call(method, params=None):
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(10)
    s.connect(os.path.expanduser("~/.config/herdr/herdr.sock"))
    s.sendall((json.dumps({"id": "probe-1",
                           "method": method,
                           "params": params or {}}) + "\n").encode())
    buf = b""
    while b"\n" not in buf:
        chunk = s.recv(65536)
        if not chunk:
            break
        buf += chunk
    s.close()
    return json.loads(buf.split(b"\n")[0].decode())
```

`ping` 부터.

```json
{"id":"probe-1","result":{"type":"pong","version":"0.9.0","protocol":22,
 "capabilities":{"live_handoff":true,"detached_server_daemon":true,
                 "endpoint_protocol_generation":1,
                 "surface_interest":true,"health_check":true}}}
```

`capabilities` 의 필드 이름과 타입은 응답 스키마(`success_response` 의 `ServerCapabilities`)에 있다.
**지금 붙은 서버에서 각 값이 켜져 있는지는 `ping` 을 쳐야 안다.**

## 판 상태가 그대로 나온다

`agent.list` 를 부르면 지금 돌고 있는 것들이 전부 나온다.

```
  wE:p1    claude   idle     작업 A
  wE:p2    claude   idle     노트 정리
  w4:p1    claude   idle     dotfiles
  w9:p2    claude   working  Herdr collie 포스트 작성
  wA:p2    claude   working  Claude 세션 내용 확인
  w2:p3    claude   done     Runcat 메모리 사용량 분석
  wG:p1    claude   idle     작업 B

분포: {'idle': 4, 'working': 2, 'done': 1}
```

업무 이름 두 개는 바꿔 적었다. `w9:p2` 는 이 글을 쓰고 있던 판이다.

응답은 `result.agents` 배열이다. 항목마다 `pane_id`, `agent_status`, `workspace_id`, `tab_id`, `terminal_id`, `focused`, `revision` 이 반드시 있고, `agent` 와 `terminal_title_stripped` 는 비어 있을 수 있다.

### `agent_session` — 판이 아니라 대화를 가리킨다

세션 정보가 보고된 항목에는 이런 필드가 붙어 온다. 훅을 깔기 전에 시작한 세션처럼 보고가 없으면 빠져 있다.

```json
"agent_session": {"source":"herdr:claude", "agent":"claude",
                  "kind":"id", "value":"875967a8-…"}
```

Claude Code 의 **세션 UUID** 다. Herdr 가 판 번호만 들고 있는 게 아니라
**그 안에서 돌던 대화를 식별**하고 있다.

[Collie 글](/AI/Claude/collie-폰에서-에이전트-조종.html)에서 폰으로 보낸 답은 새 대화가 아니라 하던 대화에 이어진다.
이 필드로 그게 어느 대화인지 확인할 수 있다.

## 핵심은 `agent.wait` 이었다

`agent` 계열에서 눈에 띄는 건 세 개 조합이다 — `start` · `prompt` · `wait`.
에이전트가 다른 에이전트를 띄우고, 프롬프트를 넣고, 기다린다.

파라미터를 보면 `wait` 이 특이하다.

```
### agent.wait  (AgentWaitParams)
  *target        string
   timeout_ms    ['integer','null']
   until         array
```

`until` 이 **배열**이다. 뭐가 들어가는지 따라가면 `AgentStatus` 가 나온다.

```json
{"enum": ["idle", "working", "blocked", "done", "unknown"], "type": "string"}
```

다섯 개. 앞서 [Herdr 글](/AI/Claude/herdr란.html)에서 화면을 보고 적었던 상태와 정확히 같다.
이제는 스키마가 같은 값을 확인해준다.

그리고 이 조합의 의미가 여기서 드러난다.

```python
call("agent.wait", {"target": "w4:p1", "until": ["blocked"]})
```

**상대 에이전트가 승인이나 답을 기다리며 막힐 때까지 기다린다.**
"일이 끝날 때까지"가 아니라 "사람 손이 필요해질 때까지"다.
위 `call()` 은 소켓 대기를 10초로 걸어 두었으므로, 그보다 오래 기다리려면 소켓 대기도 함께 늘려야 한다.

### 폴링이 아니라 블로킹이다

실제로 재봤다.

| 호출 | 결과 | 걸린 시간 |
|---|---|---|
| 이미 `idle` 인 판에 `until:["idle"]` | 즉시 `agent_info` | **0.030초** |
| 아무도 `blocked` 아닌데 `until:["blocked"]`, 4초 제한 | `{"code":"timeout"}` | **4.062초** |

조건을 이미 만족하면 즉시 돌려주고, 아니면 조건을 만족하거나 제한 시간이 끝날 때까지 **붙잡고 있는다.**
클라이언트가 반복 조회할 필요 없이 요청 하나가 결과를 기다린다. 문서도 `agent.wait` 을 서버가 맡는 이벤트 기반 대기라고 설명한다.

실패는 예외가 아니라 **에러 코드**로 온다.

```json
{"id":"probe-1","error":{"code":"timeout","message":"timed out waiting for agent status"}}
```

## 이 API 를 쓰는 플러그인을 만든다

읽기만 하면 반쪽이다. 같은 API 를 쓰는 플러그인을 하나 만들어봤다.
하는 일은 하나 — **막힌 에이전트를 찾아준다.**

문서가 알려주는 매니페스트 규칙은 이렇다.

- 필수 필드 4개: `id` · `name` · `version` · `min_herdr_version`
- 섹션 6종: `build` · `startup` · `actions` · `events` · `panes` · `link_handlers`
- ⚠️ `command` 는 **argv 배열**이고 **셸을 거치지 않는다** — 파이프도 `~` 확장도 없다

폴더 하나(`herdr-blocked-plugin/`)에 매니페스트 `herdr-plugin.toml` 과 `blocked.py` 를 나란히 둔다. 매니페스트는 이렇다.

```toml
id = "local.blocked-watch"
name = "Blocked Watch"
version = "0.1.0"
min_herdr_version = "0.9.0"
description = "막힌 에이전트를 소켓 API 로 찾아낸다"
platforms = ["macos", "linux"]

[[actions]]
id = "list-blocked"
title = "막힌 에이전트 찾기"
contexts = ["workspace"]
command = ["python3", "blocked.py"]
```

당시 쓴 `blocked.py` 원본은 남아 있지 않다. 아래는 0.9.0 스키마에 맞춰 같은 일을 하도록 다시 쓴 예시다.
가짜 소켓 서버로 응답 처리만 확인했고, 실제 Herdr 에 붙여 돌린 코드는 아니다.

```python
import json, os, socket, sys

sock_path = os.environ.get("HERDR_SOCKET_PATH")
if not sock_path:
    sys.exit("HERDR_SOCKET_PATH 가 없다 — Herdr 가 띄운 게 맞나?")

with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
    s.settimeout(10)
    s.connect(sock_path)
    s.sendall(b'{"id":"blocked-1","method":"agent.list","params":{}}\n')
    reply = json.loads(s.makefile(encoding="utf-8").readline())

if "error" in reply:
    sys.exit(f"agent.list 실패: {reply['error']}")

agents = reply["result"]["agents"]
blocked = [a for a in agents if a["agent_status"] == "blocked"]
print(f"전체 {len(agents)}개 중 막힌 것 {len(blocked)}개")
for a in blocked:
    title = a.get("terminal_title_stripped") or ""
    print(f"  - {a['pane_id']} {a.get('agent')} {title}")
```

**소켓 경로를 박아 넣지 않는다.** Herdr 가 실행할 때 환경변수로 주입한다.
같이 들어오는 것이 `HERDR_BIN_PATH` · `HERDR_PLUGIN_ID` ·
`HERDR_PLUGIN_CONFIG_DIR` · `HERDR_PLUGIN_STATE_DIR` 이다.
설정은 `CONFIG_DIR`, 런타임 상태는 `STATE_DIR` 에 두고 **플러그인 루트에는 쓰지 말라**고
문서가 명시한다.

### 마켓에 올리지 않고 붙인다

```bash
herdr plugin link ./herdr-blocked-plugin
```

```json
{"result":{"plugin":{"enabled":true,"plugin_id":"local.blocked-watch",
 "source":{"kind":"local"},"version":"0.1.0", …},"type":"plugin_linked"}}
```

`link` 는 빌드 단계를 건너뛰고 로컬 디렉터리를 그대로 등록한다.
GitHub 에 올리고 토픽을 달고 인덱싱 30분을 기다릴 필요가 없다.

## 실행하다 만난 함정

액션을 부르려는데 세 번 틀렸다. 도움말은 이렇게 적혀 있다.

```
Usage: herdr plugin action invoke [OPTIONS] <ACTION_ID>
Options:
      --plugin <ID>
```

그래서 이렇게 쳤다 — 전부 실패했다.

```bash
herdr plugin action invoke local.blocked-watch list-blocked   # unknown option
herdr plugin action invoke --plugin local.blocked-watch list-blocked   # unknown option
herdr plugin action invoke --plugin=local.blocked-watch list-blocked   # unknown option
```

액션 ID 만 주자 실행됐다.

```bash
herdr plugin action invoke list-blocked
```

원인은 **인자 순서**다. 도움말의 `[OPTIONS] <ACTION_ID>` 는 옵션을 먼저 쓰는 것처럼 보인다.
하지만 [0.9.0 의 파서](https://github.com/herdrdev/herdr/blob/v0.9.0/src/cli/plugin.rs)는 첫 인자를 무조건 액션 ID 로 읽고, 그 뒤에서만 `--plugin` 을 찾는다.
[CLI 문서](https://herdr.dev/tui/docs/cli-reference/)의 형식은 이렇다.

```bash
herdr plugin action invoke list-blocked --plugin local.blocked-watch
herdr plugin action invoke local.blocked-watch.list-blocked   # 액션 이름이 겹칠 때. 점으로 잇는다
```

이 두 형태는 문서와 소스에서 확인했고 직접 실행하지는 않았다.
콜론으로 이은 `local.blocked-watch:list-blocked` 는 `plugin_action_not_found` 로 끝났다.

### 부르지 않은 정보가 딸려온다

성공 응답에 `context` 가 붙어 있었다.

```json
"context": {"focused_pane_id":"w9:p2", "focused_pane_status":"working",
            "focused_pane_agent":"claude",
            "workspace_id":"w9", "workspace_label":"블로그",
            "tab_label":"블로그", "invocation_source":"cli"}
```

인자로 아무것도 안 줬는데 **호출 당시 포커스된 판과 워크스페이스**를 Herdr 가 채워 넣는다.
이번 호출에서는 그 판이 부른 판이었다. 둘이 언제나 같은지는 확인하지 않았다.

## 결과

```bash
herdr plugin log list
```

```json
{"action_id":"list-blocked","exit_code":0,"status":"succeeded",
 "started_unix_ms":1789371091510, "finished_unix_ms":1789371091629,
 "stderr":"", "stdout":"전체 7개 중 막힌 것 0개\n  - wE:p1 idle …"}
```

이 로그는 당시 원본이 낸 것이다. 모든 판을 찍던 버전이라, 막힌 판만 찍는 위 예시와 출력이 다르다.

`exit_code: 0`. 소켓까지 닿아 7개를 읽어왔다.
시작과 끝 타임스탬프 차이가 **119ms** — 파이썬 프로세스 기동까지 포함한 값이다.

`HERDR_SOCKET_PATH` 가 진짜로 주입된다는 것도 같이 증명됐다.
없으면 죽게 짜놨는데 정상 종료했으니까.

## 알고 쓸 것

[문서](https://herdr.dev/tui/docs/socket-api/)는 JSON API 를 쓰는 쪽에 두 가지를 요구한다. 모르는 필드는 무시하고, 지원하지 않는 메서드는 일반 오류로 처리하는 것이다.
위 코드가 필요한 필드만 꺼내고 `error` 를 먼저 보는 이유다. 버전이 다른 서버에 붙일 때는 `ping` 의 `version` 과 `protocol` 을 먼저 확인한다.

문서의 표에 없고 스키마에만 있는 메서드는 문서로 설명되지 않은 것이다. 플러그인에는 표에 있는 메서드를 먼저 쓴다.

## 정리

- 메서드 이름은 문서에서, 파라미터와 응답 구조는 `herdr api schema --json` 에서 본다
- 소켓은 JSON Lines 이고 핸드셰이크가 없다. 권한은 `600` 으로 내 계정 전용이다
- `agent.wait` 은 요청을 붙잡고 기다린다. 조건을 이미 만족하면 0.030초, 4초 제한에 걸리면 4.062초였다
- `agent.list` 의 `agent_status` 가 `blocked` 인 항목이 사람 손을 기다리는 에이전트다
- 플러그인은 `herdr plugin link` 로 마켓 없이 붙인다. 액션 실행은 119ms 였다
- 액션 ID 를 먼저, `--plugin` 은 뒤에 쓴다
- 스키마는 `echo` 를 거치지 않고 파일로 바로 받는다

---

같이 읽을 글:
[Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html) ·
[Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html) ·
[비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. 에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기 (이 글)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. [에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
