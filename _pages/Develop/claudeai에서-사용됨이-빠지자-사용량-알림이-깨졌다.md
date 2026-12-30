---
title:  "claude.ai에서 '사용됨'이 빠지자 사용량 알림이 깨졌다"
subtitle: "화면에서 '사용됨' 글자를 찾던 모니터가 정상 화면을 '렌더 안 됨'으로 판정했다. 화면 대신 JSON 필드를 읽는 방법과 화면을 읽어야 할 때의 정규식을 정리했다"
description: "화면에서 '사용됨' 글자를 찾던 모니터가 정상 화면을 '렌더 안 됨'으로 판정했다. 화면 대신 JSON 필드를 읽는 방법과 화면을 읽어야 할 때의 정규식을 정리했다"

categories:
  - Develop
tags:
  - 로깅·모니터링

date: 2026-12-10
last_modified_at: 2026-12-30
---
## 한 줄로

claude.ai 사용량 화면의 표기가 `36% 사용됨`에서 `37%`로 바뀌었다. 내 모니터는 `사용됨`이라는 글자를 찾고 있어서, 정상으로 뜬 화면을 '렌더 안 됨'으로 처리했다. 정규식을 고쳤지만 보름 뒤 행사 문구가 끼어들어 또 깨졌다.

그래서 지금은 **화면보다 정해진 필드로 값을 주는 곳에서 먼저 읽는다.** 방법은 둘이다.

| 방법 | 맞는 경우 |
|---|---|
| Claude Code 상태줄 입력의 `rate_limits` | Claude Code 를 쓰는 동안 화면에 보이면 충분할 때 |
| `paseo usage --json` | 주기 작업이 혼자 돌며 알림을 보낼 때 |

첫 번째는 [상태줄 글](/Develop/로컬-추정치란.html)에 명령까지 있다. 이 글은 두 번째와, 그래도 화면을 읽어야 할 때의 방법을 다룬다.

## 화면 대신 JSON 필드를 읽는다

Paseo(코딩 에이전트를 한곳에서 띄우고 관리하는 도구)는 연결된 계정의 사용량을 모아 둔다. Paseo 데몬이 떠 있으면 명령 하나로 읽는다.

```bash
paseo usage --json
```

출력에서 쓰는 필드만 남기면 이런 모양이다. 값과 시각은 예시다.

```json
[
  { "id": "claude:1", "sourceId": "claude",
    "report": { "status": "available", "windows": [
      { "id": "weekly", "usedPct": 8.7, "resetsAt": "2099-01-01T05:00:00+00:00" }
    ] } }
]
```

5시간 한도가 있는 계정이면 `five_hour` 가 함께 나온다. [없는 계정도 있으므로](/AI/Claude/Claude-5시간-칸이-사라지자-사용량-알림이-통째로-빠졌다.html) 있는 것만 읽는다. 아래는 내 모니터의 판정을 줄여 다시 쓴 예시다. 위 JSON 과 값이 빠진 경우, 시각이 지난 경우, 아는 한도가 없는 경우를 넣어 확인했다.

```python
from datetime import datetime, timezone

def read_limits(reports, source_id, now=None):
    now = now or datetime.now(timezone.utc)
    report = next(r["report"] for r in reports if r["sourceId"] == source_id)
    if report["status"] != "available":
        raise ValueError(f"조회 불가: {report['status']}")
    limits = {}
    for window in report["windows"]:
        if window["id"] not in ("five_hour", "weekly"):
            continue
        used, resets_at = window.get("usedPct"), window.get("resetsAt")
        if not isinstance(used, (int, float)):
            raise ValueError(f"{window['id']}: 값이 없다")      # 0% 로 바꾸지 않는다
        if resets_at and datetime.fromisoformat(resets_at.replace("Z", "+00:00")) <= now:
            raise ValueError(f"{window['id']}: 초기화 전의 값이다")
        limits[window["id"]] = used
    if not limits:
        raise ValueError("아는 한도가 없다")         # 필드 이름이 바뀌면 여기서 걸린다
    return limits
```

- **값이 없으면 0% 로 읽지 않는다** — 조회 실패가 "아직 안 썼다"로 보인다
- **초기화 시각이 지난 값은 버린다** — 모아 둔 값이라 갱신 전의 숫자일 수 있다
- **`--refresh` 를 짧은 주기로 붙이지 않는다** — 새로 조회하게 하는 옵션이다. 자주 부르면 요청 제한(429)에 걸릴 수 있어 내 모니터는 쓰지 않는다
- **한 번 실패했다고 알리지 않는다** — 로그인 토큰이 만료되면 값이 잠시 빈다. 24시간 넘게 못 읽을 때만 한 번 알린다

## 무엇이 깨졌나

12월 9일 23:25부터 Claude 조회만 실패했고 실패 알림 조건이 48번 걸렸다. 판정은 '렌더 안 됨'이었다. 화면도 로그인 세션도 정상이었다. 달라진 것은 표기였다.

```text
이전: 36% 사용됨
이후: 37%
```

`사용됨`이라는 글자가 두 가지 역할을 하고 있었다.

- **값을 찾는 표지** — 이 글자가 있는 곳의 퍼센트가 사용량이다
- **화면이 떴는지 판단하는 기준** — 이 글자가 없으면 아직 렌더링되지 않은 것이다

그래서 문구 하나가 사라지자 값을 못 읽는 데서 그치지 않고 실패 원인까지 틀리게 분류됐다. **화면 문구를 읽으면 그 문구가 인터페이스가 된다. API 필드와 달리 아무도 유지를 약속하지 않는다.**

## 화면을 읽어야 한다면

다른 경로가 없을 때 쓰는 방법이다. 내 모니터에도 예비 경로로 남아 있다.

| 화면의 글자 | 처리 |
|---|---|
| `36% 사용됨` | 사용량으로 읽는다 (옛 표기) |
| `37%` | 사용량으로 읽는다 (새 표기) |
| `최대 30% 할인` | 거른다 |

`사용됨` 조건을 그냥 없애면 할인 문구의 30까지 사용량으로 읽는다. 그래서 **줄 전체가 퍼센트일 때만** 읽는다. 그런 줄도 여러 개일 수 있어 `현재 세션`·`이번 주` 같은 제목 아래에서 처음 나오는 것을 고르고, 다음 제목은 넘지 않는다.

정규식은 실제 코드와 같고, 함수는 설명용으로 줄여 다시 쓴 것이다. 네 개의 `assert` 가 통과하는 것을 확인했다.

```python
import re

# 줄 전체가 퍼센트일 때만 읽는다. '사용됨'·'used' 는 있어도 되고 없어도 된다
USAGE_PERCENT = re.compile(
    r"^\s*(\d{1,3})%(?:\s*(?:used|사용됨))?\s*$", re.IGNORECASE | re.MULTILINE
)

def read_usage(text, label, all_labels, window=12):
    """label 아래에서 처음 나오는 사용량 줄을 읽는다. 다음 라벨은 넘지 않는다."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if label not in lines:
        return None
    start = lines.index(label) + 1
    for line in lines[start:start + window]:
        if line in all_labels:
            return None
        if m := USAGE_PERCENT.match(line):
            return int(m.group(1))
    return None

LABELS = {"현재 세션", "이번 주"}
assert read_usage("이번 주\n36% 사용됨", "이번 주", LABELS) == 36
assert read_usage("이번 주\n37%", "이번 주", LABELS) == 37
assert read_usage("이번 주\n최대 30% 할인", "이번 주", LABELS) is None
assert read_usage("현재 세션\n시작 전\n이번 주\n37%", "현재 세션", LABELS) is None
```

`window=12` 에는 이유가 있다. 12월 25일에 연말 행사 문구가 끼어들어 퍼센트가 제목 아래 6번째 줄로 밀렸다. 당시 코드는 5줄까지만 봐서 다시 매번 실패했다. 26일에 범위를 12줄로 늘렸고, 27일에 기본 경로를 위의 JSON 조회로 바꿨다.

실패 원인을 나누려면 제목이 보이는지를 따로 본다. 제목은 있는데 퍼센트가 없으면 표기 변경이고, 제목도 없으면 렌더링 실패다. 내 코드의 화면 경로는 아직 둘을 나누지 않는다.

테스트가 통과해도 지금 화면이 그 문자열을 보여 주는지는 알 수 없다. 12월 10일 수정 때는 테스트 21개를 통과시킨 뒤 데몬을 다시 띄우고, 실제 화면에서 37%를 3번 연속 읽는 것까지 확인했다.

## 정리

- 정해진 필드로 값을 주는 경로가 있으면 화면보다 그쪽을 먼저 쓴다
- 못 읽은 값을 0 으로 바꾸지 않는다. 조회 실패는 알림으로 드러나지만 틀린 숫자는 정상처럼 보인다
- 화면을 읽는 조건을 넓힐 때는 새로 읽을 입력과 걸러야 할 입력을 함께 정한다
