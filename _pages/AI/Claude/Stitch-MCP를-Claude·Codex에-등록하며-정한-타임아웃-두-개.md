---
title:  "Stitch MCP를 Claude·Codex에 등록하며 정한 타임아웃 두 개"
subtitle: "화면 1장 생성이 77~122초 걸려 MCP 도구 대기 시간을 300초로 늘렸고, 키를 읽는 op 에는 자동 동기화와 Claude Code 세션에서만 20초 감시를 붙였다"
description: "화면 1장 생성이 77~122초 걸려 MCP 도구 대기 시간을 300초로 늘렸고, 키를 읽는 op 에는 자동 동기화와 Claude Code 세션에서만 20초 감시를 붙였다"

categories:
  - AI
tags:
  - 타임아웃·재시도
  - MCP
  - 설정 동기화
  - 비밀 관리
  - 셸 스크립트

date: 2026-12-14
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/claude_card.png"
---
## 한 줄로

Google Stitch MCP 를 dotfiles 의 `install.sh` 로 Claude Code 와 Codex 에 등록했다. 여기서 타임아웃을 두 개 정했다. 하나는 늘린 쪽이다. 화면 생성이 오래 걸려서 MCP 도구 호출을 300초까지 기다리게 했다. 다른 하나는 줄인 쪽이다. API 키를 읽는 1Password CLI(`op`)가 무인 실행에서 멈추지 않게 20초 감시를 붙였다. 두 번째는 처음에 "무인 실행에서는 건너뛴다"로 만들었다가, 같은 날 "시도하고 20초에 끊는다"로 바꿨다.

## 문제: 화면 생성이 기본 대기 시간보다 길었다

- 대상 — Google Stitch. 텍스트를 주면 앱 화면 시안을 만들어 주는 서비스이고, 원격 MCP 서버(`https://stitch.googleapis.com/mcp`)를 제공한다
- 목표 — 내 머신 전부에서 Claude Code 와 Codex 가 이 MCP 를 쓰게 한다
- 제약 1 — MCP 설정은 `~/.claude.json` 과 `~/.codex/config.toml` 에만 산다. dotfiles 의 다른 설정처럼 심링크(원본을 가리키는 바로가기 파일)로 퍼뜨릴 수 없다. 그래서 `install.sh` 가 머신마다 CLI 로 등록한다
- 제약 2 — 요청 헤더에 API 키가 들어간다. 키는 레포에 두지 않고 1Password 에서 읽는다
- 증상 — 화면 1장 생성에 77~122초가 걸렸다. 두 도구 모두 기본값 60초에 걸린다. 다만 60초가 재는 구간은 도구마다 다르다

### 60초는 도구마다 다른 구간을 잰다

[Codex 문서](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)의 `tool_timeout_sec` 는 서버가 도구를 실행하는 시간의 제한이고 기본값이 60초다. Claude Code 는 [문서](https://code.claude.com/docs/en/mcp)에서 제한을 셋으로 나눈다. 아래는 HTTP 서버 기준이다.

| Claude Code 의 제한 | 기본값 | 바꾸는 곳 |
|---|---|---|
| 요청에 응답을 **시작**할 때까지 | 60초 | 서버의 `timeout` 을 60000 보다 크게, 또는 `MCP_TIMEOUT` |
| 응답도 진행 알림도 없는 채로 있는 시간 | 5분 | `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT`. 서버의 `timeout` 이 더 길면 그만큼 늘어난다 |
| 도구 호출 전체 | 약 28시간 | 서버의 `timeout`, 또는 `MCP_TOOL_TIMEOUT` |

서버별 `timeout` 을 300000 으로 주면 첫 줄은 60초에서 300초로 **늘고**, 마지막 줄은 28시간에서 300초로 **줄어든다**. 이 글에서 필요했던 것은 첫 줄이다.

## 첫 번째 타임아웃: 도구 호출을 300초까지 기다린다

두 도구에서 같은 값을 다른 단위로 넣는다. Claude Code 는 밀리초, Codex 는 초다.

```bash
# Claude Code — user 스코프에 JSON 으로 등록. timeout 단위는 ms
claude mcp add-json -s user stitch \
  '{"type":"http","url":"https://stitch.googleapis.com/mcp",
    "headers":{"X-Goog-Api-Key":"<KEY>"},"timeout":300000}'
```

```toml
# Codex — ~/.codex/config.toml 에 덧붙인다. 단위는 초
[mcp_servers.stitch]
url = "https://stitch.googleapis.com/mcp"
http_headers = { "X-Goog-Api-Key" = "<KEY>" }
tool_timeout_sec = 300
```

`<KEY>` 자리에는 `install.sh` 가 1Password 에서 읽은 값이 들어간다. 실제 스크립트는 키를 환경변수로 넘겨 python 으로 JSON 을 만든 뒤 `add-json` 에 넘긴다. 300초는 측정한 가장 긴 값(122초)의 두 배를 넘는다. 왜 꼭 300인지는 커밋에 남기지 않았다.

### "이미 등록됨" 을 타임아웃 값으로 판정한다

`install.sh` 는 여러 번 돌려도 같은 결과가 나와야 한다. 그래서 등록 전에 이미 있는지 본다. Claude 쪽은 서버 이름이 아니라 **타임아웃 값까지 맞는지**를 본다.

```bash
# 300000ms 로 등록된 stitch 가 없으면 (다시) 등록 대상이다
claude mcp get stitch 2>/dev/null | grep -q "Timeout: 300000ms" || need_claude=1
```

`claude mcp get` 은 등록된 서버의 설정을 사람이 읽는 형식으로 출력한다. 위처럼 등록된 상태라면 그 안에 `Timeout: 300000ms` 줄이 있다. 이름만 보면 타임아웃 없이 등록된 옛 설정도 "등록됨" 으로 통과한다. 값으로 보면 그런 설정은 등록 대상이 된다. 등록할 때는 기존 항목을 `claude mcp remove -s user stitch` 로 지우고 새로 넣는다.

## 처음에는 무인 실행에서 키 읽기를 건너뛰었다

키를 읽는 `op read` 가 걸림돌이었다. 전날 `install.sh` 의 `.env` 생성 단계에서, Claude Code 세션 안의 `op` 가 1Password 승인 창을 기다리며 멈출 수 있다는 걸 확인했다. 그래서 그 단계는 Claude Code 세션 안에서 건너뛰게 해 두었다([CLAUDE.md 지시문을 줄인 글](/AI/Claude/CLAUDEmd-는-로-옮겨도-읽는-양이-그대로다.html)).

`install.sh` 는 사람만 돌리지 않는다.

- `CLAUDE_SYNC_INSTALL` — dotfiles 자동 동기화가 pull 뒤에 `install.sh` 를 부를 때 붙인다
- `CLAUDECODE` — Claude Code 세션 안에서 돌 때 있다. pull 뒤 에이전트가 `install.sh` 를 돌리는 흐름이 여기에 해당한다

첫 버전은 `.env` 단계와 같은 원칙을 따랐다. 둘 중 하나라도 있으면 `op` 를 부르지 않고 이렇게만 출력했다.

```text
⚠️ stitch MCP 미등록 — 키를 1Password 에서 읽어야 해서 터미널에서 직접 install.sh 를 돌려 등록
```

멈추지는 않는다. 대신 머신마다 사람이 터미널에서 `install.sh` 를 한 번 돌리기 전까지 등록이 되지 않는다. 자동 동기화와 에이전트가 `install.sh` 를 돌리는 경로는 이 등록에 아무 역할을 하지 못한다.

## 두 번째 타임아웃: op read 에 20초 감시를 붙였다

같은 날 1시간 반쯤 뒤에 방향을 바꿨다. 무인 실행에서도 키 읽기를 **시도**하고, 20초가 지나면 `op` 에 종료 신호를 보낸다. `op` 가 끝난 뒤 읽은 키가 비어 있으면 이번 등록이나 갱신을 건너뛴다. 건너뛴 머신은 다음 `install.sh` 실행 때 다시 시도한다. 두 환경변수가 모두 없을 때, 즉 터미널에서 직접 돌릴 때는 감시 없이 끝까지 기다린다. 승인 창이 뜨면 돌린 사람이 누르면 되기 때문이다. 사람이 Claude Code 세션 안에서 돌려도 `CLAUDECODE` 가 있으므로 감시가 걸린다.

20초를 왜 골랐는지는 커밋에 없다. 견줄 수 있는 값은 평소 응답 시간이다. 전날 다시 재 봤을 때 `op` 는 서비스 계정으로 1초 안에 응답했다(당시 커밋 메시지). 그런데 12-01 에는 서비스 계정 토큰으로도 응답 없이 멈추는 일이 재현됐다(`install.sh` 의 코드 주석). 가끔이지만 멈출 수 있다는 전제는 그대로다.

### timeout(1) 으로 감싸면 1Password 승인 팝업이 뜬다

명령에 시간 제한을 거는 표준 방법은 coreutils 의 `timeout` 이다. `install.sh` 의 `[env]` 블록 주석에 이걸 쓰지 않는 이유를 적어 뒀다.

- 1Password 앱은 자신에게 접근하는 프로세스의 코드 서명을 검사한다
- `op` 에는 Apple 인증 서명(Developer ID)이 있어 통과한다
- coreutils 의 `timeout`·`gtimeout` 에는 adhoc 서명(개발사 인증 없는 임시 서명)만 붙어 있다. 그래서 감싸는 순간 "다른 앱 데이터에 접근하려고 합니다" 승인 팝업이 매번 뜬다
- 무인 실행에서는 그 팝업에 응답할 사람이 없다. 멈춤을 막으려고 넣은 도구가 새 멈춤을 만든다

그래서 셸 기능만으로 감시를 만들었다. `op` 를 백그라운드로 띄우고 1초마다 살아 있는지 본다. 아래는 `install.sh` 의 해당 부분에서 변수 이름만 줄인 것이다.

```bash
limit=0
[[ -n "${CLAUDE_SYNC_INSTALL:-}" || -n "${CLAUDECODE:-}" ]] && limit=20   # 두 변수가 없으면 0 = 무제한
tmp="$(mktemp)"
op read 'op://<vault>/<item>/STITCH_API_KEY' >"$tmp" 2>/dev/null &
pid=$!
waited=0
while kill -0 "$pid" 2>/dev/null; do          # kill -0 은 신호를 보내지 않고 생존만 확인한다
  if (( limit && waited >= limit )); then kill "$pid" 2>/dev/null; break; fi
  sleep 1; waited=$((waited + 1))
done
wait "$pid" 2>/dev/null || true
key="$(<"$tmp")"; rm -f "$tmp"
```

`op` 자체는 서명이 정상인 프로세스로 그대로 돈다. 감시하는 쪽은 `kill`·`sleep` 뿐이라 1Password 앱에 접근하지 않는다. 키가 비어 있으면 `op 20초 대기, 다음 실행 때 재시도` 처럼 몇 초 기다렸는지를 같이 출력하고 등록을 건너뛴다.

## 남겨둔 것

- **키는 레포 밖에 있지만 머신에는 남는다.** `add-json` 에 JSON 을 인자로 넘기는 동안 키가 프로세스 인자에 보이고, 등록한 뒤에는 `~/.claude.json` 과 `~/.codex/config.toml` 에 저장된다. 다른 사람과 같이 쓰는 머신이라면 이 방식이 맞지 않는다
- **Codex 쪽 멱등 검사는 섹션 이름만 본다.** `[mcp_servers.stitch]` 줄이 있으면 등록된 것으로 친다. Claude 쪽처럼 값을 보지 않으므로, 다른 `tool_timeout_sec` 로 들어간 설정이 있으면 고쳐지지 않는다
- **키를 못 읽으면 이번 등록이나 갱신을 건너뛰고 다음 실행 때 다시 시도한다.** 그동안은 미등록이거나 옛 설정 그대로다. 알림은 `install.sh` 출력 한 줄뿐이다
- **서비스 계정인데 `op` 가 왜 멈추는지는 아직 모른다.** 앞 글에서 남긴 질문이 그대로다. 이번 변경은 원인을 고친 것이 아니라 멈춰도 `install.sh` 전체가 막히지 않게 한 것이다. 다만 종료 신호를 보낸 뒤의 `wait` 에는 상한이 없어서, `op` 가 신호를 받고도 끝나지 않으면 여전히 멈춘다

## 남는 교훈

**같은 스크립트 안에서도 타임아웃의 방향은 대상마다 반대였다.**

- MCP 도구 호출 — 일이 원래 오래 걸린다. 60초 제한을 실제 소요 시간(77~122초) 위로 **늘렸다**
- `op read` — 평소 1초 안에 끝나는 명령이 가끔 멈춘다. 자동 동기화와 Claude Code 세션에서만 **짧게 끊었다**

두 가지를 더 남긴다.

- **"건너뛴다" 와 "시도하고 끊는다" 는 결과가 다르다.** 건너뛰면 멈추지 않지만, 사람이 오기 전까지 영영 등록되지 않는다. 시도하고 끊으면 `op` 가 종료 신호로 끝나는 한 멈추지 않으면서, `op` 가 제때 응답한 실행에서는 등록이 끝난다
- **감시 도구가 감시 대상의 환경을 바꾸는지 본다.** `timeout` 으로 감싸면 1Password 가 보는 호출 주체가 바뀐다. 그래서 `kill -0` 루프를 썼다

`install.sh` 에 외부 인증을 기다릴 수 있는 명령을 넣을 때 정할 것은 두 가지다. 사람이 돌릴 때와 무인으로 돌 때 각각 얼마나 기다릴지, 그리고 끊겼을 때 다음 실행에서 다시 시도하는지다.
