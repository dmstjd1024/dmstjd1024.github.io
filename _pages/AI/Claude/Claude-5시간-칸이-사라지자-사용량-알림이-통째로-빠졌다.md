---
title:  "Claude 사용량 화면에서 '현재 세션' 칸이 사라지는 이유와 알림 처리"
subtitle: "검증된 Ultra 계정에는 5시간 한도가 없어 현재 세션 칸이 나오지 않는다. 그 칸에 의존하던 알림은 주간 사용량까지 함께 빠뜨렸고, 있는 값만으로 줄을 만들게 고쳤다"
description: "검증된 Ultra 계정에는 5시간 한도가 없어 현재 세션 칸이 나오지 않는다. 그 칸에 의존하던 알림은 주간 사용량까지 함께 빠뜨렸고, 있는 값만으로 줄을 만들게 고쳤다"

categories:
  - AI
tags:
  - 로깅·모니터링

date: 2026-11-02
last_modified_at: 2026-12-30
---
## 한 줄로

Claude 의 Settings > Usage 화면에 '현재 세션'(Current session, 5시간 한도) 칸이 없다면 오류가 아닐 수 있다. Anthropic 도움말은 **검증된 Ultra 계정에는 5시간 한도가 없고, 이 칸이 보이지 않으면 계정이 검증된 것**이라고 설명한다([What is the Ultra plan?](https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan)). 주간 한도는 그대로 있다.

이 화면을 읽는 스크립트를 쓴다면 5시간 값을 없을 수도 있는 값으로 다뤄야 한다. 내 사용량 알림은 그러지 않아서, 칸이 사라진 날 Claude 줄이 통째로 빠졌다.

## 어떤 계정에 5시간 한도가 있나

도움말 기준으로 정리하면 이렇다(2026-12-29 확인).

| 계정 | 5시간 한도 | 주간 한도 |
|---|---|---|
| Max | 있다 | 있다 |
| Ultra, 검증됨 | 없다 | 있다 |
| Ultra, 검증 전 | 임시 한도가 있다 | 있다 |

- **Ultra 의 주간 한도는 둘이다.** 전체 모델에 걸리는 한도와 Fable 에만 걸리는 한도가 따로 있다. 화면을 읽는 스크립트라면 어느 쪽 값인지 구분해서 읽는다
- 기존 Max 20x 요금제의 이름이 Ultra 로 바뀌었고, 기존 가입자는 자동으로 옮겨졌다
- 검증은 계정과 결제 이력 등을 보고 자동으로 된다. 결제할 때 하는 전화번호 인증과는 별개다
- 주간 한도는 계정마다 정해진 요일과 시각에 초기화된다([사용량 한도 문서](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work))

## 문제: 칸 하나가 없어지자 알림 줄이 통째로 빠졌다

나는 Claude 와 Codex 의 사용량을 읽어 알림으로 보내는 스크립트를 쓴다. 11월 1일부터 화면에 '현재 세션' 칸이 없어졌고, 알림에는 Codex 줄만 찍혔다.

주간 값은 화면에 그대로 있었다. 그런데 스크립트가 세션 값으로 줄을 먼저 만들고 주간 값을 그 뒤에 붙였다. 세션 줄이 만들어지지 않으니 거기 붙던 주간 값도 함께 빠졌다.

**필수가 아닌 값에 다른 값을 매달아 두면, 하나가 없어질 때 멀쩡한 값까지 사라진다.**

## 어떻게 고쳤나: 있는 값만으로 줄을 만든다

세 가지를 바꿨다.

- 5시간 값이 없으면 주간 사용량이 5% 단위를 넘을 때 알린다. 5시간 값이 다시 나오면 원래 기준으로 돌아간다
- 주간 사용량 옆에 이번 주가 얼마나 지났는지를 함께 표시한다
- 리셋 시각을 읽지 못하면 그 표시만 빼고 사용량은 그대로 보낸다

같은 원리를 줄인 예시 코드다. 내 스크립트의 코드는 아니다. `weekly` 는 전체 모델 주간 사용량이다. Fable 주간 값도 알리려면 `None` 일 수 있는 인자를 하나 더 받아 같은 방식으로 붙인다.

```python
from datetime import datetime, timedelta


def usage_line(session, weekly, next_reset=None, now=None):
    """읽지 못한 값은 None 이다. 있는 값만으로 한 줄을 만든다."""
    parts = []
    if session is not None:
        parts.append(f"5시간 {session}%")
    if weekly is not None:
        text = f"주간 {weekly}%"
        if next_reset is not None:
            now = now or datetime.now(next_reset.tzinfo)
            elapsed = now - (next_reset - timedelta(days=7))
            text += f" / 경과 {elapsed / timedelta(days=7):.0%}"
        parts.append(text)
    return "Claude " + " · ".join(parts) if parts else "Claude 사용량을 읽지 못함"


reset, now = datetime(2026, 1, 8), datetime(2026, 1, 4, 12)
assert usage_line(26, 55) == "Claude 5시간 26% · 주간 55%"
assert usage_line(None, 27, reset, now) == "Claude 주간 27% / 경과 50%"
assert usage_line(None, None) == "Claude 사용량을 읽지 못함"
```

마지막 경우가 중요하다. 둘 다 읽지 못했을 때 아무것도 보내지 않으면, 사용량이 적은 것과 읽기에 실패한 것을 구분할 수 없다.

경과율은 다음 리셋 시각에서 7일을 뺀 시점부터 흐른 시간을 7일로 나눈 값이다. 사용량 27%, 경과 45% 라면 시간보다 사용량이 적은 상태다. 나는 이 값을 표시에만 쓰고 알림 조건에는 넣지 않았다.

## 남는 교훈

**남의 화면을 읽는 스크립트는 칸이 없어지는 경우를 정상 입력으로 다룬다.**

- 값마다 따로 읽고, 하나가 없다고 다른 값을 버리지 않는다
- 부가 정보를 못 구하면 부가 정보만 뺀다
- 전부 읽지 못했으면 읽지 못했다고 알린다
