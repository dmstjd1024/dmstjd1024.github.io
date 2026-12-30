---
title:  "자동매매 봇 2편 · ML 설정 누락 수정과 백테스트 검증"
subtitle: "환경변수 전달 누락을 고치고 ML 을 켜도 되는지 백테스트로 확인했다. 수익률과 승률이 낮아져 기본값은 끔으로 뒀지만, .env 에 남은 true 가 전달돼 실전에서는 켜져 있던 기간이 있었다"
description: "환경변수 전달 누락을 고치고 ML 을 켜도 되는지 백테스트로 확인했다. 수익률과 승률이 낮아져 기본값은 끔으로 뒀지만, .env 에 남은 true 가 전달돼 실전에서는 켜져 있던 기간이 있었다"
categories:
  - Etc
tags:
  - 백테스트

date: 2026-07-29
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/ect_thumbnail.jpg"
---
## 발단: 단순한 설정 누락

- `docker-compose.yml`의 `environment` 항목 — 어떤 환경변수를 컨테이너에 넘길지 명시적으로 나열하는 방식
- 누락된 항목 — `HYBRID_ENABLE_ML`
- 결과 — `.env` 파일에 값을 뭐라고 적어두든 컨테이너까지 미전달
- 그래서 `enable_ml` — 항상 기본값 `false`로 결정
- 실질 영향 — 앙상블에서 가중치 0.15를 받은 ML 모델의 기여분이 항상 0
- 발견 시점 — 2026년 7월 28일 개장 점검 과정

## 고치는 건 간단했다, 그런데

- 조치 — `HYBRID_ENABLE_ML=${HYBRID_ENABLE_ML:-false}`를 목록에 추가해 전달 경로 복구
- 하지 않은 것 — "이제 .env 값대로 켜지겠지"로 종료
- 추가 결정 — **기본값을 `false`로 확정**. 기본값은 `.env` 에 값이 없을 때만 쓰임

- 이유: "그럼 ML을 켜는 게 실제로 더 나은가"라는 질문이 별도로 잔존
- 원칙: 버그 수정과, 수정 후 그 기능을 켤지 말지는 별개의 판단

<div class="diagram" role="img" aria-label="전달 경로 수정과 기능 활성화를 나눈 판단">
{% include diagrams/ml--fix-vs-enable.svg %}
</div>

## 세 방향에서 검증하고, 셋 다 기각했다

36개 종목 대상, 세 가지 방식으로 확인:

### 1) ML을 켰을 때와 껐을 때의 A/B 백테스트

| 기간 | 설정 | Sharpe | 평균수익률 | 승률 |
|---|---|---|---|---|
| OOS | OFF | -1.69 | -0.19% | 31.2% |
| OOS | ON | -1.25 | -0.31% | 27.9% |
| 2년 | OFF | -0.84 | +3.07% | 45.8% |
| 2년 | ON | -1.31 | +1.61% | 39.4% |

- 두 기간 공통 — ML을 켰을 때 승률과 수익률 모두 악화
- 반대 방향의 값 — OOS 의 Sharpe 는 ON(-1.25)이 OFF(-1.69)보다 덜 나쁨. 다만 둘 다 음수이고, 2년 구간에서는 ON 이 더 나쁨
- 두 기간 모두 늘어난 것 — 거래량 약 40%

### 2) 분류 타깃을 바꿔봐도 기저율을 못 넘었다

| 방식 | cv_acc | 기저율 |
|---|---|---|
| 3분류(현행, ±1%) | 0.442 | 0.485 |
| 클래스 가중 3분류 | 0.431 | 0.485 |
| 2분류(flat 제거) | 0.516 | 0.555 |

- 결과: 세 가지 분류 방식 어느 쪽도 "아무것도 안 하고 다수 클래스만 찍는 것" 대비 성능 우위 확보 실패

### 3) 회귀 타깃으로 바꿔서 더 엄격하게 재검증

- 방식 — 회귀로 전환 후 정보계수(IC) 측정
- walk-forward 엄격 측정 결과 — IC **+0.0051**
- 95% 신뢰구간 — [-0.033, +0.044]. 0을 포함
- 해석 — 통계적으로 예측력이 있다고 말할 수 없는 수준
- 백테스트 비교 — baseline이 수익(+2.91%), 승률(45.4%) 모두에서 회귀 ML(+2.33%, 43.1%)을 상회
- 주의 — 이 baseline 은 1)의 2년 OFF(+3.07%, 45.8%)와 값이 다름. 왜 다른지는 기록에 남아 있지 않음. 그래서 1)과 3)의 숫자는 서로 비교하지 않고 각 실험 안에서만 비교

## 스스로 잡아낸 함정

여기서 중요한 대목 하나:

- 진단 초기 `TimeSeriesSplit` 교차검증(CV) 결과 — IC +0.050
- 언뜻 보면 — 쓸만한 수치
- 취한 행동 — 그대로 믿지 않고 더 엄격한 walk-forward로 재측정
- 재측정 결과 — +0.050이 0과 통계적으로 구분되지 않는 수준으로 붕괴

> 진단 단계의 TimeSeriesSplit CV에서는 IC +0.050이 나왔으나, 엄격 walk-forward로 재측정하니 0과 구분되지 않았다. CV 방식의 낙관 편향이었다.

당시 커밋에는 이렇게 원인을 단정했지만, 지금 보면 **낙관 편향은 추정이다.** `TimeSeriesSplit` 도 과거로 학습하고 미래로 검증한다. 그 이름만으로는 무엇이 값을 부풀렸는지 알 수 없다.

- 먼저 의심한 것 — 라벨 기간의 겹침. 저장소에 남은 분류기는 종목별로 `TimeSeriesSplit(n_splits=3)` 을 쓰고 간격(`gap`)을 지정하지 않음. 라벨은 5거래일 뒤 수익률이라, 학습 구간 마지막 5일의 라벨이 검증 구간의 가격으로 계산됨
- 막는 방법 — `TimeSeriesSplit(n_splits=3, gap=5)` 처럼 라벨 기간만큼 띄움
- 확인하지 못한 것 — IC 를 잰 회귀 실험의 스크립트가 남아 있지 않아, 두 측정의 분할 간격과 재학습 주기를 비교할 수 없음

### 간격을 빼먹은 것만으로 +0.050이 나올까

예측력이 없는 데이터를 만들어 확인했다. 무작위로 움직이는 가격 36종목 × 520일에 과거 수익률과 변동성 피처 15개를 주고, 5일 뒤 수익률을 트리 모델로 맞히게 했다. 실제 실험의 모델과 데이터가 아니라 새로 만든 예시다. scikit-learn 1.10 에서 돌렸다.

```python
import numpy as np
from scipy.stats import spearmanr
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.model_selection import TimeSeriesSplit

SPANS = (1, 2, 3, 5, 10, 15, 20, 30)

def make_random_walk(rng, days=520, horizon=5):
    """무작위 가격에서 과거 피처 15개와 5일 뒤 수익률을 만든다"""
    daily = rng.normal(0, 0.02, days)
    price = np.cumsum(daily)                       # 로그 가격
    t = np.arange(max(SPANS), days - horizon)
    past = [price[t] - price[t - n] for n in SPANS]                     # 과거 수익률 8개
    vol = [[daily[i - n + 1:i + 1].std() for i in t] for n in SPANS[1:]]  # 변동성 7개
    return np.column_stack(past + vol), price[t + horizon] - price[t]

def mean_ic(gap, rng):
    ics = []
    for _ in range(36):                       # 종목마다 새 무작위 가격
        X, y = make_random_walk(rng)          # y 는 5일 뒤 수익률. 맞힐 수 있는 정보가 없다
        pred, true = [], []
        for train, test in TimeSeriesSplit(3, gap=gap).split(X):
            model = HistGradientBoostingRegressor(max_iter=60, max_depth=3, random_state=0)
            model.fit(X[train], y[train])
            pred += list(model.predict(X[test]))
            true += list(y[test])
        ics.append(spearmanr(pred, true)[0])
    return np.mean(ics)

for gap in (0, 5):                            # 난수를 바꿔 20번
    ic = [mean_ic(gap, np.random.default_rng(seed)) for seed in range(20)]
    print(f"gap={gap} 평균 {np.mean(ic):+.3f} 범위 {min(ic):+.3f} ~ {max(ic):+.3f}")
```

난수를 바꿔 20번 돌린 결과다.

| 설정 | 평균 IC | 20번의 범위 |
|---|---|---|
| `gap=0` | -0.001 | -0.042 ~ +0.021 |
| `gap=5` | -0.006 | -0.051 ~ +0.016 |

- 같은 난수끼리 비교하면 간격을 뺀 쪽이 평균 0.005 높다. 방향은 의심한 대로지만, +0.050과 +0.005의 차이를 설명하기에는 작다
- 예측력이 전혀 없는데도 36종목 평균 IC 가 **운만으로 -0.042에서 +0.021까지** 나왔다. 실제 종목은 함께 움직이므로 독립인 이 예시보다 더 크게 흔들릴 수 있다

**IC 하나가 좋아 보이면 같은 절차를 예측력 없는 데이터에 먼저 돌려 본다.** 거기서 나오는 폭 안에 있는 값은 근거로 쓰지 않는다. 라벨 간격은 간격대로 띄운다.

당시 처리도 같은 방향이었다. 두 측정이 어긋났으므로 좋은 쪽을 판단 근거로 쓰지 않았다.

## 남은 의심: 피처의 정보가 부족한가

세 검증 모두 ML 활성화를 기각. 단, 그 이유를 타깃(라벨) 정의의 문제로 보지 않았다. 다음으로 의심한 것은 **피처 쪽**이었다. 이 실험만으로 원인을 피처 하나로 확정할 수는 없다.

- 사용 중인 피처 — 15개
- \|IC\| 0.03 이상인 피처 — 단 2개 (`feat_atr` -0.055, `feat_volatility` -0.047)
- 함의 — 시험한 타깃·모델·검증 구간에서 뚜렷한 우위를 찾지 못함. 개별 피처의 낮은 IC만으로 비선형 관계나 조합의 정보까지 없다고 결론낼 수는 없음

- 피처를 살리는 데 필요한 것 — 재무 데이터, 수급 데이터, 뉴스 같은 완전히 새로운 정보원
- 그때까지의 결정 — ML 을 켜지 않음

## 검증

당시에는 이 출력을 보고 전달 경로가 복구됐다고 판단했다.

```
docker compose config | grep HYBRID_ENABLE_ML
→ HYBRID_ENABLE_ML: "false"
```

이것으로는 부족하다. 기본값도 `false` 라서 **`.env` 값이 전달되지 않아도 똑같이 나온다.** 기본값과 다른 값을 넣어야 구분된다.

```bash
HYBRID_ENABLE_ML=true docker compose config | grep HYBRID_ENABLE_ML
# HYBRID_ENABLE_ML: "true"    ← 전달된다
# 출력 없음                    ← environment 목록에 빠져 있다
```

같은 모양의 작은 compose 파일로 따로 재현한 결과다. `config` 는 설정을 펼쳐 보여줄 뿐 컨테이너를 만들지 않아 실거래 중에도 돌릴 수 있다. `.env` 파일까지 확인하려면 셸 변수 대신 임시 파일을 만들어 `--env-file` 로 넘긴다.

- 적용 시점 — 장 마감 후 `docker compose up -d` 로 컨테이너를 다시 만들 때로 연기. `docker compose restart` 는 바뀐 환경변수를 반영하지 않음
- 연기 이유 — 실거래 중인 시스템이라 장중에 컨테이너 미조작

### 기본값이 false 여도 .env 의 true 가 이긴다

기본값을 `false` 로 둔 것만으로는 꺼지지 않았다. 8월 20일에 확인하니 운영 `.env` 에는 `HYBRID_ENABLE_ML=true` 가 있었고 ML 이 실제로 예측하고 있었다. 늦어도 8월 14일 로그부터 ML 예측이 보인다. `.env` 가 언제 `true` 가 됐는지는 기록에서 찾지 못했다.

그날 30종목 2년치로 다시 비교하니 ML 을 켰을 때 나아진 종목이 9개, 나빠진 종목이 10개였다. MDD(최대 낙폭)는 -0.51%에서 -1.34%로 커졌다. 그래서 `.env` 와 그 원본 템플릿을 모두 `false` 로 바꾸고, 재시작 뒤 ML 예측 로그가 0건인 것까지 확인했다.

끊긴 전달 경로를 고칠 때는 **전달될 `.env` 에 무엇이 적혀 있는지** 함께 본다. 적용 뒤에는 실행 중인 컨테이너에서 값을 읽는다.

```bash
docker compose exec <서비스> printenv HYBRID_ENABLE_ML
```

## 남는 교훈

**설정 버그를 고치는 일과 그 기능을 켜는 일은 다른 판단이다. 그리고 끄기로 했다면 실제로 꺼졌는지까지 확인한다.**

- 좋아 보이는 첫 결과는 검증 방법을 바꿔 한 번 더 재고, 예측력 없는 데이터에서 나오는 값의 폭과 비교한다
- 기본값만 보지 않는다. `.env` 의 값이 기본값을 이긴다

### 연재 목록

1. [자동매매 봇 1편 · 실시간 매매의 MACD 필터 차단율 측정과 완화](/Etc/필터-기여도-계측으로-찾은-무거래-원인.html)
2. 자동매매 봇 2편 · ML 설정 누락 수정과 백테스트 검증 (이 글)
3. [자동매매 봇 3편 · 초당 85줄의 로그가 보존 한도를 넘겨 매도 체결 로그가 사라졌다](/Etc/로그-폭주가-지운-매매-기록.html)
4. [자동매매 봇 4편 · 체결 대조로 수수료율과 거래세 수정](/Etc/수수료율-4배-오차.html)
5. [자동매매 봇 5편 · Docker 포트를 127.0.0.1로 제한해 API와 DB 외부 노출 막기](/AI/Claude/Codex-교차-리뷰로-실주문-API-외부-노출을-막았다.html)
6. [자동매매 봇 6편 · Codex 리뷰로 찾은 백테스트의 미래 정보 누수](/AI/Claude/Codex가-짚은-미래-정보-누수로-백테스트가-뒤집혔다.html)
7. [자동매매 봇 7편 · 무인 코드 수정 루프의 권한을 PR 생성까지로 제한](/AI/Claude/Claude-자가개선-루프는-65번-중-5번만-반영됐다.html)
8. [자동매매 봇 8편 · KIS 모의투자 API 계좌 조회 오류 조사](/Develop/KIS-모의투자-API-토큰은-되는데-계좌가-막혔다.html)
9. [자동매매 봇 9편 · KIS 웹소켓 구독 거절 시 전 종목 폴링 전환](/Develop/KIS-웹소켓이-26종목-중-3종목만-받아줬다.html)
10. [자동매매 봇 10편 · KIS 새 실전 앱키에서 실시간 구독이 3건만 성공한 문제 조사](/Develop/KIS-새-실전-앱키는-실시간-구독을-3건만-받았다.html)
11. [자동매매 봇 11편 · 손절 주문 전용 경로 설계와 지연 상한 검토](/Develop/손절-전용-레인-설계-30초-약속은-49초였다.html)
12. [자동매매 봇 12편 · 비용을 0으로 가정해도 DSR 관문에 못 미쳤다](/Etc/비용이-0이어도-DSR-관문은-못-넘었다.html)
