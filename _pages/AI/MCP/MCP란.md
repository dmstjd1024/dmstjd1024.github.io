---
title:  "MCP의 Host·Client·Server 구조와 JSON-RPC 호출 예제"
subtitle: "MCP 는 AI 앱이 외부 도구를 찾고 부르는 JSON-RPC 규약이다. 현재 규격 2026-07-28 에서는 initialize 절차가 없어지고 요청마다 버전을 적는다"
description: "MCP 는 AI 앱이 외부 도구를 찾고 부르는 JSON-RPC 규약이다. 현재 규격 2026-07-28 에서는 initialize 절차가 없어지고 요청마다 버전을 적는다"
categories:
  - AI
tags:
  - MCP

date: 2025-06-04
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/mcp_thumbnail.jpg"
card_thumbnail: "/assets/img/thumbnail/mcp_card.jpg"
redirect_from:
  - /AI/MCP란.html
---
## 결론부터

MCP(Model Context Protocol)는 AI 애플리케이션이 외부 도구를 **찾고(`tools/list`) 부르며(`tools/call`), 데이터를 읽는 형식**을 정한 규약이다. 메시지는 JSON-RPC 2.0 이다.

- 모델은 도구를 직접 실행하지 않는다. 어떤 도구를 어떤 인자로 부를지 고르고, 요청은 애플리케이션 안의 Client 가 보낸다
- 도구를 실행하는 쪽은 Server 다
- 현재 규격은 `2026-07-28` 이다. `2025-11-25` 까지 있던 `initialize` 절차가 없어졌으니, 예전 예제를 따라 할 때는 규격 날짜부터 본다

아래 구조와 규칙은 [공식 아키텍처 문서](https://modelcontextprotocol.io/docs/learn/architecture)와 [2026-07-28 규격](https://modelcontextprotocol.io/specification/2026-07-28)을 2026-12-29 에 확인한 것이다.

## 도구마다 다르던 연동 형식을 하나로 맞춘다

규약이 없으면 에이전트 프레임워크마다 DB·API·파일 연동 코드를 따로 만든다. MCP 를 쓰면 Server 하나를 여러 애플리케이션이 같은 형식으로 부른다.

<div class="diagram" role="img" aria-label="MCP 이전의 제각각 연동과 이후의 표준 규약 비교">
{% include diagrams/mcp--standardization.svg %}
</div>

MCP 가 정하는 것은 주고받는 형식까지다. 애플리케이션이 LLM 을 어떻게 쓰고 받은 문맥을 어떻게 관리할지는 정하지 않는다.

## Host 가 Server 마다 Client 를 하나씩 만든다

<div class="diagram" role="img" aria-label="MCP 의 Host, Client, Server 구조">
{% include diagrams/mcp--host-client-server.svg %}
</div>

| 구성 요소 | 하는 일 | 예 |
|---|---|---|
| Host | Client 를 만들고 관리하는 AI 애플리케이션 | Claude Code, Claude Desktop, VS Code |
| Client | Server 하나와의 연결을 맡는 Host 안의 부품 | Host 가 Server 마다 하나씩 만든다 |
| Server | 도구와 데이터를 제공하는 프로그램 | 파일 시스템 서버, Sentry 서버 |

Server 라는 이름은 실행 위치와 무관하다. 같은 컴퓨터에서 자식 프로세스로 뜨는 것도 Server 다. 연결 방식은 둘이다.

- stdio — Host 가 Server 를 자식 프로세스로 띄우고 표준 입출력으로 주고받는다. 로컬 도구에 쓴다
- Streamable HTTP — HTTP POST 로 보낸다. 원격 서버에 쓴다

## Server 가 내놓는 것은 Tool·Resource·Prompt 셋이다

| 종류 | 무엇인가 | 부르는 메서드 |
|---|---|---|
| Tool | 실행할 수 있는 함수. API 호출, DB 조회 | `tools/list`, `tools/call` |
| Resource | 읽을 데이터. 파일 내용, DB 스키마 | `resources/list`, `resources/read` |
| Prompt | 다시 쓸 수 있는 지시문 틀 | `prompts/list`, `prompts/get` |

DB 서버라면 조회 함수는 Tool, 스키마는 Resource, 조회 예시를 담은 지시문은 Prompt 로 나눈다.

## 도구 호출은 다섯 단계로 돈다

1. Client 가 `tools/list` 로 도구 이름, 설명, 입력 형식을 받는다
2. Host 가 그 목록을 사용자의 요청과 함께 모델에 넘긴다
3. 모델이 도구와 인자를 고른다
4. Client 가 `tools/call` 을 보내고 Server 가 실행해 결과를 돌려준다
5. Host 가 결과를 모델에 다시 넘기고, 모델이 답을 만들거나 다음 도구를 고른다

## 최소 stdio 서버로 메시지를 직접 본다

동작을 보려고 만든 예시다. SDK 없이 Python 표준 라이브러리만 쓴다. 입력 검증과 오류 처리를 거의 뺐으므로 실제 서버는 [공식 SDK](https://modelcontextprotocol.io/docs/2026-07-28/sdk)로 만든다.

```python
# server.py
import json
import sys

VERSION = "2026-07-28"
VERSION_FIELD = "io.modelcontextprotocol/protocolVersion"
CACHE = {"ttlMs": 0, "cacheScope": "private"}
TOOL = {
    "name": "add",
    "description": "두 정수를 더한다",
    "inputSchema": {
        "type": "object",
        "properties": {"a": {"type": "integer"}, "b": {"type": "integer"}},
        "required": ["a", "b"],
    },
}


def handle(method, params):
    requested = params.get("_meta", {}).get(VERSION_FIELD)
    if requested is None:  # 버전이 빠진 요청은 형식 오류다
        return {"error": {"code": -32602, "message": "Invalid params",
                          "data": {"supported": [VERSION]}}}
    if requested != VERSION:
        return {"error": {"code": -32022, "message": "Unsupported protocol version",
                          "data": {"supported": [VERSION], "requested": requested}}}
    if method == "server/discover":
        return {"result": {"resultType": "complete", "supportedVersions": [VERSION],
                           "capabilities": {"tools": {}}, **CACHE}}
    if method == "tools/list":
        return {"result": {"resultType": "complete", "tools": [TOOL], **CACHE}}
    if method == "tools/call" and params.get("name") == "add":
        args = params["arguments"]
        return {"result": {"resultType": "complete", "isError": False,
                           "content": [{"type": "text", "text": str(args["a"] + args["b"])}]}}
    return {"error": {"code": -32601, "message": "Method not found"}}


for line in sys.stdin:
    request = json.loads(line)
    print("받은 요청:", request["method"], file=sys.stderr)  # 로그는 stderr 로
    if "id" in request:
        reply = {"jsonrpc": "2.0", "id": request["id"], **handle(request["method"], request.get("params", {}))}
        print(json.dumps(reply, ensure_ascii=False), flush=True)
```

두 정수를 더하는 도구 하나를 가진 서버다. 요청 세 개를 한 줄씩 넣어 본다.

```bash
META='"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}'

printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{'"$META"'}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"add","arguments":{"a":2,"b":3},'"$META"'}}' \
  '{"jsonrpc":"2.0","id":3,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"demo","version":"1.0"}}}' \
  | python3 server.py 2>/dev/null
```

세 번째는 예전 규격의 `initialize` 요청이다. macOS 의 Python 3 로 실행한 출력은 이렇다.

```text
{"jsonrpc": "2.0", "id": 1, "result": {"resultType": "complete", "tools": [{"name": "add", "description": "두 정수를 더한다", "inputSchema": {"type": "object", "properties": {"a": {"type": "integer"}, "b": {"type": "integer"}}, "required": ["a", "b"]}}], "ttlMs": 0, "cacheScope": "private"}}
{"jsonrpc": "2.0", "id": 2, "result": {"resultType": "complete", "isError": false, "content": [{"type": "text", "text": "5"}]}}
{"jsonrpc": "2.0", "id": 3, "error": {"code": -32602, "message": "Invalid params", "data": {"supported": ["2026-07-28"]}}}
```

앞의 두 줄이 도구 목록과 실행 결과 `5` 다. 마지막 줄은 요청의 `_meta` 에 버전이 없다는 거절이고, 이 서버가 지원하는 버전 `2026-07-28` 을 함께 알려 준다.

이 예시는 새 규격만 안다. `initialize` 로 시작하는 예전 Client 에 등록하면 연결되지 않는다.

## 예전 예제가 연결되지 않으면 규격 날짜를 본다

[버전 문서](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)가 정한 차이는 이렇다.

| | `2025-11-25` 까지 | `2026-07-28` |
|---|---|---|
| 시작 | `initialize` 로 버전과 기능을 합의한다 | 시작 절차가 없다 |
| 버전 표시 | 시작할 때 합의한다. HTTP 는 이후 요청마다 `MCP-Protocol-Version` 헤더에도 적는다 | 요청마다 `_meta` 에 적는다. HTTP 는 `MCP-Protocol-Version` 헤더에도 적는다 |
| 서버 정보 확인 | `initialize` 응답 | `server/discover` (호출은 선택, 서버 구현은 필수) |
| 상태 | 연결 단위 세션 | 요청 하나하나가 독립적이다 |

- 버전이 안 맞으면 서버는 `-32022` 와 지원 버전 목록을 돌려준다. Client 는 목록에 있는 버전으로 다시 보낸다
- 한쪽이 새 규격만, 다른 쪽이 예전 규격만 알면 연결은 실패한다. 둘 중 하나는 양쪽을 다 지원해야 한다

## stdio 서버의 로그는 stderr 로 보낸다

[stdio 규격](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio)은 서버가 stdout 에 MCP 메시지가 아닌 것을 쓰면 안 된다고 정한다. 디버깅용 `print("시작")` 한 줄도 메시지 흐름에 섞인다. 위 예시가 로그를 `sys.stderr` 로 보내는 이유다.

메시지 하나는 한 줄이어야 한다. JSON 을 보기 좋게 여러 줄로 출력해도 규격 위반이다.

## 그럼 함수 호출 기능만으로는 안 되나

애플리케이션 하나에서만 쓸 도구라면 모델 API 의 함수 호출에 코드를 직접 연결해도 된다. MCP 는 같은 도구를 여러 애플리케이션에서 쓰거나, 남이 만든 도구를 코드 수정 없이 붙일 때 값이 있다. 이 기준은 규격이 아니라 내 정리다.

## 정리

- Host 는 애플리케이션, Client 는 그 안의 연결 담당, Server 는 도구를 실행하는 프로그램이다
- 모델은 도구를 고르고 Server 가 실행한다
- 연결이 안 되면 양쪽이 지원하는 규격 날짜와, stdout 에 섞인 로그를 먼저 본다
