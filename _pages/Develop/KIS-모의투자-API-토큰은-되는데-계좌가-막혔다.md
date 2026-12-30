---
title:  "자동매매 봇 8편 · KIS 모의투자 API 계좌 조회 오류 조사"
subtitle: "실전 계좌의 APTR0058 은 앱키를 새로 받아 풀었다. 모의 계좌의 'ID와 사용자정보가 상이' 오류는 계좌와 키를 다시 맞춘 뒤 주문까지 됐지만 어느 변경이 풀었는지는 가리지 못했다"
description: "실전 계좌의 APTR0058 은 앱키를 새로 받아 풀었다. 모의 계좌의 'ID와 사용자정보가 상이' 오류는 계좌와 키를 다시 맞춘 뒤 주문까지 됐지만 어느 변경이 풀었는지는 가리지 못했다"

categories:
  - Develop
tags:
  - 외부 API 연동
  - 비밀 관리

date: 2026-10-10
last_modified_at: 2026-12-30
---
## 한 줄로

한국투자증권(KIS) API 에서 토큰은 발급되는데 계좌 조회나 주문이 아래 문구로 거절되면, 먼저 도메인·TR ID·계좌번호 형식을 보고, 맞다면 **앱키와 계좌의 짝**을 의심한다. 아래 스크립트가 주문 없이 이 단계까지 확인한다.

```text
모의투자 처리계좌의 ID와 사용자정보가 상이하여 처리 불가능 합니다.
INVALID_CHECK_ACNO
APTR0058 처리계좌의 ID와 사용자정보가 상이
```

- **실전 계좌의 `APTR0058`** — 실전 앱키를 새로 받아 교체하자 매수가능수량 조회에서 사라졌다. 그 앱키로 실제 주문까지 됐는지는 따로 확인하지 않았다
- **모의 계좌의 첫 번째 오류** — 이틀 뒤 모의 계좌를 다시 신청하고 계좌와 앱키를 여러 번 바꿔 넣은 끝에 모의 매수 주문까지 성공했다. 여러 값을 함께 바꿔서 어느 변경이 풀었는지는 모른다

## 오류별로 먼저 볼 것

| 오류 | 내가 만난 상황 | 먼저 볼 것 |
|---|---|---|
| `INVALID_CHECK_ACNO` | 홈페이지 모의투자 대회 계좌번호를 넣었다 | API 앱에 연결된 모의 계좌번호인가 |
| `모의투자 처리계좌의 ID와 사용자정보가 상이…` | 연결된 모의 계좌가 맞는데도 거절됐다 | 앱키가 그 계좌로 신청한 키인가 |
| `APTR0058 처리계좌의 ID와 사용자정보가 상이` | 모의 계좌를 다시 신청한 뒤 실전 주문이 막혔다 | 앱키를 다시 발급받아야 하는가 |
| `EGW02004 실전투자 도메인은 모의투자 앱키로 호출하실 수 없습니다` | 실전 주소에 모의 앱키를 넣었다 | 도메인과 앱키 종류가 같은가 |

뒤의 두 오류는 이틀 뒤 실전 계좌에서 만났다. 과정은 [9편](/Develop/KIS-웹소켓이-26종목-중-3종목만-받아줬다.html)에 있다.

## 주문 없이 짝을 확인하는 요청

토큰이 나왔다면 앱키와 시크릿 값은 정상이다. **계좌가 맞는지는 아직 확인되지 않은 상태다.** 계좌번호는 조회나 주문을 호출할 때 처음 검사된다. 그래서 토큰을 받은 뒤 매수가능조회를 한 번 부른다.

[공식 예제](https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_stock/inquire_psbl_order/inquire_psbl_order.py)를 줄인 것이다. KIS 서버에는 보내지 않았고, 응답을 흉내 낸 로컬 서버로 정상과 거절이 갈리는 것만 확인했다.

```python
# check_account.py — 모의 앱키와 계좌의 짝을 매수가능조회로 확인한다. 주문은 내지 않는다
import os
import requests

BASE = "https://openapivts.koreainvestment.com:29443"   # 모의투자 도메인
KEY = {"appkey": os.environ["KIS_APP_KEY"], "appsecret": os.environ["KIS_APP_SECRET"]}
cano, product = os.environ["KIS_ACCOUNT"].split("-")    # 12345678-01 처럼 8자리-2자리

token = requests.post(f"{BASE}/oauth2/tokenP", timeout=10,
                      json={"grant_type": "client_credentials", **KEY}).json()
if "access_token" not in token:
    raise SystemExit(f"토큰 발급 실패: {token}")

body = requests.get(
    f"{BASE}/uapi/domestic-stock/v1/trading/inquire-psbl-order", timeout=10,
    headers={**KEY, "authorization": f"Bearer {token['access_token']}",
             "tr_id": "VTTC8908R", "custtype": "P"},     # 실전은 TTTC8908R
    params={"CANO": cano, "ACNT_PRDT_CD": product, "PDNO": "005930",
            "ORD_UNPR": "55000", "ORD_DVSN": "01",       # 01 = 시장가
            "CMA_EVLU_AMT_ICLD_YN": "N", "OVRS_ICLD_YN": "N"},
).json()
print(body.get("rt_cd"), body.get("msg_cd"), body.get("msg1"))   # 거절 사유가 여기 온다
raise SystemExit(body.get("rt_cd") != "0")
```

```bash
# KIS_APP_KEY, KIS_APP_SECRET, KIS_ACCOUNT 는 환경변수로 미리 넣는다
python check_account.py
```

이 스크립트는 돌릴 때마다 토큰 발급을 요청한다. KIS [공식 저장소 README](https://github.com/koreainvestment/open-trading-api/blob/main/README.md)는 토큰 재발급이 1분당 1회라고 적는다. 값을 바꿔 다시 돌릴 때는 1분을 기다린다. 그 전에 돌려 나온 `토큰 발급 실패` 는 앱키 문제가 아니라 이 제한 때문일 수 있다.

| 값 | 모의 | 실전 |
|---|---|---|
| 도메인 | `openapivts.koreainvestment.com:29443` | `openapi.koreainvestment.com:9443` |
| 매수가능조회 TR ID | `VTTC8908R` | `TTTC8908R` |
| 계좌번호 | 앞 8자리 `CANO`, 뒤 2자리 `ACNT_PRDT_CD` | 같다 |

`rt_cd` 가 `"0"` 이면 앱키와 계좌의 짝이 맞는 것이고, 아니면 `msg1` 에 거절 사유가 온다. 조회가 통과해도 주문까지 된다는 뜻은 아니다. 주문 권한은 평일 장중에 지정가 주문을 내고 취소해 확인한다.

## 계좌가 맞는데도 거절될 때

위 요청의 값이 모두 맞는데도 거절되면 아래 둘을 본다. 첫날 남긴 원인 후보다. 앱에 연결된 모의 계좌번호는 [KIS Developers](https://apiportal.koreainvestment.com/intro) 의 API 신청 화면에서 확인한다. 홈페이지 모의투자 대회 계좌는 API 앱키와 연결돼 있지 않았다.

- **앱키가 다른 신청에서 나온 키다** — 신청 화면에서 앱키를 복사해 설정 파일의 값과 앞자리를 대조한다. 모의 계좌를 여러 번 신청했다면 옛 키가 남아 있을 수 있다
- **신청이 아직 반영되지 않았다** — 신청한 날이 토요일이었다. 반영에 시간이 걸리는지는 확인하지 못했다

이틀 뒤 모의 계좌를 다시 신청하고 계좌와 앱키를 여러 번 바꿔 넣은 끝에 모의 매수 주문이 성공했다. 그 사이 시간도 지나고 값도 바뀌어서 두 후보 중 어느 쪽이었는지는 갈리지 않는다. 같은 오류라면 **신청 화면에 나란히 표시된 계좌와 앱키를 한 쌍으로 다시 넣는 것**부터 해 본다.

그날 비슷한 문구를 실전 계좌에서 만났다. 모의 계좌를 다시 신청한 뒤 운영 앱키로 조회는 되는데 주문이 막혔고, 매수가능수량 조회도 `APTR0058` 로 거절됐다. 실전 앱키를 새로 받아 교체하자 매수가능수량 조회가 통과했다. 모의 계좌 재신청이 원인이라는 것은 시점에 근거한 추정이다.

## 앱키를 붙여넣을 때 남는 기록

AI 도구의 대화창에 붙여넣은 값은 대화 기록과 그 내보내기 파일에 평문으로 남을 수 있다. 값은 대화창이 아니라 Git 이 추적하지 않는 환경 파일에 직접 넣는다. 모의투자 키라도 평문으로 남았으면 노출된 것으로 보고 다시 발급받는다.

## 남는 교훈

**토큰 발급, 계좌 조회, 주문을 따로 확인한다.** 앞 단계의 성공은 뒤 단계를 보장하지 않는다.

- 오류 문구에 "계좌"나 "ID"가 있으면 앱키를 다시 입력하기 전에 신청 화면에서 짝을 본다
- 모의 계좌를 다시 신청하기 전에는 운영 중인 앱키에 영향이 있을 수 있다고 본다. 신청 뒤 조회와 매수가능수량을 바로 확인한다

### 연재 목록

1. [자동매매 봇 1편 · 실시간 매매의 MACD 필터 차단율 측정과 완화](/Etc/필터-기여도-계측으로-찾은-무거래-원인.html)
2. [자동매매 봇 2편 · ML 설정 누락 수정과 백테스트 검증](/Etc/ML을-껐다-켜봤더니.html)
3. [자동매매 봇 3편 · 초당 85줄의 로그가 보존 한도를 넘겨 매도 체결 로그가 사라졌다](/Etc/로그-폭주가-지운-매매-기록.html)
4. [자동매매 봇 4편 · 체결 대조로 수수료율과 거래세 수정](/Etc/수수료율-4배-오차.html)
5. [자동매매 봇 5편 · Docker 포트를 127.0.0.1로 제한해 API와 DB 외부 노출 막기](/AI/Claude/Codex-교차-리뷰로-실주문-API-외부-노출을-막았다.html)
6. [자동매매 봇 6편 · Codex 리뷰로 찾은 백테스트의 미래 정보 누수](/AI/Claude/Codex가-짚은-미래-정보-누수로-백테스트가-뒤집혔다.html)
7. [자동매매 봇 7편 · 무인 코드 수정 루프의 권한을 PR 생성까지로 제한](/AI/Claude/Claude-자가개선-루프는-65번-중-5번만-반영됐다.html)
8. 자동매매 봇 8편 · KIS 모의투자 API 계좌 조회 오류 조사 (이 글)
9. [자동매매 봇 9편 · KIS 웹소켓 구독 거절 시 전 종목 폴링 전환](/Develop/KIS-웹소켓이-26종목-중-3종목만-받아줬다.html)
10. [자동매매 봇 10편 · KIS 새 실전 앱키에서 실시간 구독이 3건만 성공한 문제 조사](/Develop/KIS-새-실전-앱키는-실시간-구독을-3건만-받았다.html)
11. [자동매매 봇 11편 · 손절 주문 전용 경로 설계와 지연 상한 검토](/Develop/손절-전용-레인-설계-30초-약속은-49초였다.html)
12. [자동매매 봇 12편 · 비용을 0으로 가정해도 DSR 관문에 못 미쳤다](/Etc/비용이-0이어도-DSR-관문은-못-넘었다.html)
