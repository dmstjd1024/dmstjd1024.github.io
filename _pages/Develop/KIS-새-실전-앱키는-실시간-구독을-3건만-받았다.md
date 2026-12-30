---
title:  "자동매매 봇 10편 · KIS 새 실전 앱키에서 실시간 구독이 3건만 성공한 문제 조사"
subtitle: "MAX SUBSCRIBE OVER 가 41건보다 먼저 나올 때 앱·접속·코드 원인을 제외하는 순서. 앱키를 재발급하면 신규로 간주돼 한도가 3건으로 줄고, KIS 문의로 풀렸다"
description: "MAX SUBSCRIBE OVER 가 41건보다 먼저 나올 때 앱·접속·코드 원인을 제외하는 순서. 앱키를 재발급하면 신규로 간주돼 한도가 3건으로 줄고, KIS 문의로 풀렸다"

categories:
  - Develop
tags:
  - WebSocket
  - 외부 API 연동

date: 2026-10-13
last_modified_at: 2026-12-30
---
## 한 줄로

KIS 웹소켓 구독 한도는 공식 자료에 [앱키당 최대 41건](https://github.com/koreainvestment/open-trading-api/blob/main/MCP/KIS%20Code%20Assistant%20MCP/src/prompts/prompt.py)으로 적혀 있다. 그보다 적은데 `MAX SUBSCRIBE OVER` 가 나오면 **내 프로그램과 무관한 최소 스크립트로 같은 앱키를 재 본다.** 거기서도 같으면 코드를 고쳐서 풀리는 문제가 아니므로 KIS 에 문의한다.

나는 재발급한 실전 앱키에서 26건 중 3건만 성공했다. 최소 스크립트로도 결과가 같았고, 모의 앱키는 26건이 모두 됐다. KIS 의 답은 **재발급한 앱키는 신규로 간주돼 한도가 3건으로 줄어든다**는 것이었다. KIS 가 한도를 41건으로 올렸고, 다음 날 26종목이 모두 구독됐다. 그동안 엔진은 폴링으로 돌렸다.

## 증상

- 구독한 것 — 국내주식 실시간체결가 `H0STCNT0`, 26종목
- 옛 실전 앱키 — 매일 26종목을 모두 구독했다
- 새 실전 앱키 — 처음 구독한 순간부터 3건 성공, 23건 거절

```text
MAX SUBSCRIBE OVER
```

## 원인 후보를 제외한 순서

| 의심 | 확인한 방법 | 결과 |
|---|---|---|
| 재시도가 쌓여 한도를 넘었다 | 첫 시도의 응답을 본다 | 첫 시도부터 23건이 거절됐다. 아니다 |
| 구독 코드가 바뀌었다 | 코드 변경 이력을 본다 | 두 달 가까이 바뀌지 않았다. 아니다 |
| 웹소켓을 여러 번 열었다 | 접속하는 코드와 `ALREADY IN USE` 로그를 찾는다 | 접속은 한 곳, 로그 0건. 근거가 없다 |
| 다른 프로그램이 같은 키를 쓴다 | 다른 프로세스의 환경 파일과 기록을 본다 | 새 키를 쓴 기록이 없다 |
| 내 프로그램의 문제다 | 구독만 하는 별도 스크립트로 잰다 | 실전 키 3/26, 모의 키 26/26 |

마지막 줄이 가장 강한 근거다. 엔진을 거치지 않았는데도 같은 3건에서 멈췄다. 다만 두 측정은 앱키뿐 아니라 실전·모의 환경도 다르다. 그래서 앱키 자체의 한도인지 실전 환경의 제한인지는 이 결과로 구분할 수 없었고, KIS 답변을 받고서야 앱키 쪽이라는 것을 알았다.

첫 줄은 **언제부터 거절됐는가**로 갈린다. 재시도가 원인이라면 처음에는 붙다가 나중에 막혀야 한다.

## 같은 증상이면 이렇게 확인한다

1. 새 접속을 하나만 열고 종목을 하나씩 등록하며 성공 응답을 센다
2. 같은 앱키를 쓰는 다른 프로그램을 모두 끄고 다시 센다
3. 모의 앱키로 같은 종목을 등록해 비교한다
4. 1~3의 숫자와 시각을 적어 KIS 에 문의한다

1번에 쓸 스크립트다. 운영 코드에서 접속과 구독만 떼어 줄인 예시이고, 그때 쓴 스크립트 원본은 아니다. 응답을 흉내 낸 로컬 서버로 세는 부분만 확인했고 KIS 서버에는 접속하지 않았다.

```python
# count_subs.py — 체결가를 한 종목씩 구독하며 성공 응답을 센다
import json, os, sys
import requests, websocket            # pip install requests websocket-client

REAL = ("https://openapi.koreainvestment.com:9443", "ws://ops.koreainvestment.com:21000")
PAPER = ("https://openapivts.koreainvestment.com:29443", "ws://ops.koreainvestment.com:31000")
rest, ws_url = PAPER if os.environ.get("KIS_PAPER") == "1" else REAL

resp = requests.post(f"{rest}/oauth2/Approval", timeout=10, json={
    "grant_type": "client_credentials",
    "appkey": os.environ["KIS_APP_KEY"],
    "secretkey": os.environ["KIS_APP_SECRET"],   # 필드 이름이 appsecret 이 아니다
})
resp.raise_for_status()
approval_key = resp.json()["approval_key"]

ws = websocket.create_connection(ws_url, timeout=10)
ok = 0
for code in sys.argv[1:]:
    ws.send(json.dumps({
        "header": {"approval_key": approval_key, "custtype": "P",
                   "tr_type": "1", "content-type": "utf-8"},
        "body": {"input": {"tr_id": "H0STCNT0", "tr_key": code}},
    }))
    while True:                                  # 체결 데이터를 건너뛰고 이 종목의 응답을 기다린다
        raw = ws.recv()
        if not raw.startswith("{"):
            continue
        msg = json.loads(raw)
        if msg["header"].get("tr_id") == "PINGPONG":
            ws.send(raw)
            continue
        if "body" in msg:
            break
    ok += msg["body"]["rt_cd"] == "0"
    print(code, msg["body"]["rt_cd"], msg["body"]["msg1"])
print(f"성공 {ok}/{len(sys.argv) - 1}")
ws.close()
```

```bash
# KIS_APP_KEY, KIS_APP_SECRET 은 환경변수로 미리 넣는다
# 한도가 3건인지 보려면 4종목 이상이어야 한다. 실제로는 필요한 종목을 모두 넣는다
python count_subs.py 005930 000660 035420 005380              # 실전
KIS_PAPER=1 python count_subs.py 005930 000660 035420 005380  # 모의 — 키도 모의용으로 바꾼다
```

- 성공 조건은 `rt_cd` 가 `"0"` 인 응답이다. 거절되면 `msg1` 에 `MAX SUBSCRIBE OVER` 가 찍힌다
- 한 건을 보내고 **그 응답을 받은 뒤** 다음 건을 보낸다. 몰아서 보내면 몇 번째부터 거절됐는지 알기 어렵다
- 운영 프로그램이 같은 앱키로 붙어 있으면 결과가 섞인다. 끄고 잰다

문의에는 앱키를 발급받은 날, TR 이름, 성공 건수와 거절 문구, 모의 앱키의 결과를 넣는다. 앱키와 시크릿 값은 넣지 않는다. 문의 경로는 [KIS Developers](https://apiportal.koreainvestment.com/intro) 에 있다.

## 답을 받기 전까지 쓸 수 있는 방법

- **전 종목 폴링** — 내가 쓴 방법이다. 거절이 한 건이라도 있으면 넘어가게 했다. 구현은 [9편](/Develop/KIS-웹소켓이-26종목-중-3종목만-받아줬다.html)에 있다
- **성공한 건수만큼만 실시간** — 손절가에 가까운 보유 종목처럼 급한 것부터 넣는다. 검토만 하고 적용하지 않았다

폴링은 REST 호출을 늘린다. KIS 의 [공식 안내](https://github.com/koreainvestment/open-trading-api#readme)에서 초당 거래건수 초과 오류는 `EGW00201` 이다. 내 로그에서도 이 경고가 늘었다.

| 기간 | 하루 `EGW00201` 건수 |
|---|---|
| 폴링 전 나흘 | 0~1건 |
| 새 앱키로 바꾼 날 오후 | 56건 |
| 다음 날 | 273건 |

KIS 는 구독 한도와 함께 REST 한도도 초당 18건으로 올렸다고 답했다. 그러니 그동안 REST 한도도 낮았던 것으로 보인다. 내 코드에도 줄일 호출이 있었다. 폴링 한 번마다 보유 목록과 잔고를 따로 불러 **같은 잔고 조회를 두 번** 보내고 있었고, 273건이 나온 다음 날 한 번으로 합쳤다. 폴링, 중복 호출, 낮은 한도가 각각 얼마나 영향을 줬는지는 가리지 못했다. 자동 재시도로 주문 실패는 없었다.

## 남는 교훈

**한도 오류는 문서의 숫자보다 내 앱키에서 잰 숫자를 먼저 본다.**

- 앱키를 새로 받으면 필요한 종목 수만큼 구독되는지 장이 열리기 전에 잰다. 모자라면 KIS 에 상향을 요청한다
- 재는 스크립트는 본 프로그램과 분리해 둔다. 그래야 코드 문제와 앱키 문제를 나눌 수 있다
- 환경이 두 가지 이상 다르면 원인을 하나로 확정하지 않는다

### 연재 목록

1. [자동매매 봇 1편 · 실시간 매매의 MACD 필터 차단율 측정과 완화](/Etc/필터-기여도-계측으로-찾은-무거래-원인.html)
2. [자동매매 봇 2편 · ML 설정 누락 수정과 백테스트 검증](/Etc/ML을-껐다-켜봤더니.html)
3. [자동매매 봇 3편 · 초당 85줄의 로그가 보존 한도를 넘겨 매도 체결 로그가 사라졌다](/Etc/로그-폭주가-지운-매매-기록.html)
4. [자동매매 봇 4편 · 체결 대조로 수수료율과 거래세 수정](/Etc/수수료율-4배-오차.html)
5. [자동매매 봇 5편 · Docker 포트를 127.0.0.1로 제한해 API와 DB 외부 노출 막기](/AI/Claude/Codex-교차-리뷰로-실주문-API-외부-노출을-막았다.html)
6. [자동매매 봇 6편 · Codex 리뷰로 찾은 백테스트의 미래 정보 누수](/AI/Claude/Codex가-짚은-미래-정보-누수로-백테스트가-뒤집혔다.html)
7. [자동매매 봇 7편 · 무인 코드 수정 루프의 권한을 PR 생성까지로 제한](/AI/Claude/Claude-자가개선-루프는-65번-중-5번만-반영됐다.html)
8. [자동매매 봇 8편 · KIS 모의투자 API 계좌 조회 오류 조사](/Develop/KIS-모의투자-API-토큰은-되는데-계좌가-막혔다.html)
9. [자동매매 봇 9편 · KIS 웹소켓 구독 거절 시 전 종목 폴링 전환](/Develop/KIS-웹소켓이-26종목-중-3종목만-받아줬다.html)
10. 자동매매 봇 10편 · KIS 새 실전 앱키에서 실시간 구독이 3건만 성공한 문제 조사 (이 글)
11. [자동매매 봇 11편 · 손절 주문 전용 경로 설계와 지연 상한 검토](/Develop/손절-전용-레인-설계-30초-약속은-49초였다.html)
12. [자동매매 봇 12편 · 비용을 0으로 가정해도 DSR 관문에 못 미쳤다](/Etc/비용이-0이어도-DSR-관문은-못-넘었다.html)
