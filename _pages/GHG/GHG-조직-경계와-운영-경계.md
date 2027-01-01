---
title:  "온실가스 배출량 산정 2편 · 조직 경계와 운영 경계"
subtitle: "지분 50% 인 가상의 합작공장을 더하면 부품 회사의 Scope 1·2 합계는 지분 할당과 재무 통제에서 1,008.9 t CO₂e, 운영 통제에서 1,146.9 t 이 된다. 산정 프로그램을 처음 만든다면 지분율과 통제 여부, 산정할 때의 Scope 를 어디에 저장하면 좋은지도 적는다"
description: "지분 50% 인 가상의 합작공장을 더하면 부품 회사의 Scope 1·2 합계는 지분 할당과 재무 통제에서 1,008.9 t CO₂e, 운영 통제에서 1,146.9 t 이 된다. 산정 프로그램을 처음 만든다면 지분율과 통제 여부, 산정할 때의 Scope 를 어디에 저장하면 좋은지도 적는다"

categories:
  - GHG
tags:

date: 2027-01-01
thumbnail: "/assets/img/thumbnail/ghg_thumbnail.jpg"
---
## 결론부터

회사 배출량을 계산하기 전에 경계를 두 번 정한다. 조직 경계는 어느 사업의 배출을 몇 % 넣을지이고, 운영 경계는 넣은 배출을 Scope 1·2·3 가운데 어디로 나누고 간접 배출을 어디까지 계산할지다.

- 세 방식 — 조직 경계는 지분 할당, 재무 통제, 운영 통제 가운데 하나로 정한다
- 결과 — 지분이 같은 합작공장도 방식에 따라 0%, 지분만큼, 100% 로 달라진다. Scope 가 바뀌는 배출원도 있다
- 기록 — 배출량에는 어느 방식으로 계산했는지를 함께 적는다

[1편](/GHG/GHG-회사-배출량과-제품-배출량의-차이-산정-절차.html)의 부품 회사를 이어서 쓴다. 앞부분은 코드를 몰라도 읽을 수 있고, 뒷부분 "개발자 관점"은 산정 프로그램을 처음 만든다면 경계를 어떻게 저장하면 좋은지 적는다.

## 조직 경계는 세 방식 가운데 하나로 정한다

공장을 모두 100% 소유한 회사라면 어느 방식을 골라도 조직 경계가 같다. 차이는 다른 회사와 함께 소유한 사업, 빌린 자산, 지분 없이 운영만 맡은 사업에서 생긴다. GHG Protocol [기업 표준](https://ghgprotocol.org/sites/default/files/standards/ghg-protocol-revised.pdf) 3장은 세 방식을 둔다.

| 방식 | 넣는 비율 | 판단 기준 |
|---|---|---|
| 지분 할당 | 지분만큼. 영향력도 재무 통제도 없는 소수 지분은 0% | 그 사업의 경제적 이익과 위험을 얼마나 갖는가. 보통 지분율과 같다 |
| 재무 통제 | 통제하면 100%, 아니면 0%. 공동 재무 통제면 지분만큼 | 이익을 얻으려고 그 사업의 재무·운영 정책을 지휘할 수 있는가 |
| 운영 통제 | 통제하면 100%, 아니면 0% | 자기 운영 정책을 그 사업에 도입하고 실행할 전적인 권한이 있는가 |

- 재무 통제는 지분율만 보고 판단하지 않는다. 지분이 50% 보다 적어도 재무 통제가 있을 수 있다. 모회사의 재무제표에 전부 합쳐(연결) 적는 자회사면 재무 통제가 있는 것으로 본다
- 공동 재무 통제는 합작 상대와 함께 재무 통제를 가진 경우다
- 운영 통제가 있다고 모든 결정을 혼자 한다는 뜻은 아니다. 큰 설비 투자는 합작 상대의 승인이 필요할 수 있다
- 합작회사가 스스로 자기 운영 정책을 정해 실행하면, 공동 재무 통제만 가진 회사들은 운영 통제 방식에서 그 배출을 Scope 1·2 에 넣지 않는다

<div class="diagram">
{% include diagrams/ghg--boundary-two-steps.svg %}
</div>

그림의 비율은 아래 예제의 합작공장 값이다.

### 지분이 많아도 0% 가 될 수 있다

기업 표준 3장의 표 2 는 Holland Industries 라는 가상 회사로 세 방식을 비교한다. 네 사업만 옮겼다.

| 사업 | 관계 | 지분 할당 | 재무 통제 | 운영 통제 |
|---|---|---|---|---|
| Kahuna | 공동 재무 통제, 운영은 Holland | 33.3% | 33.3% | 100% |
| QuickFix | 지분 43%, 회계에서 자회사로 처리 | 43% | 100% | 100% |
| Nallo | 지분 56%, 회계에서 관계회사(영향력은 있지만 통제하지는 않는 회사)로 처리 | 56% | 0% | 0% |
| BGB | 83% 자회사가 50% 보유, 운영은 상대 회사 | 41.5% | 50% | 0% |

지분이 절반을 넘는 Nallo 는 통제 방식에서 0% 이고, 43% 인 QuickFix 는 100% 다.

BGB 는 자회사를 거쳐 가진 사업이다. 지분 할당에서는 지분을 곱해 내려간다. 재무 통제에서는 자회사를 100% 로 연결하므로 아래 단계의 50% 만 남는다.

```calc
지분 할당
  83(%) × 50(%) = 41.5%
재무 통제
  100(%) × 50(%) = 50%
```

### 그룹 전체가 같은 방식을 쓰고, 쓴 방식을 밝힌다

- 모든 단계에 같은 방식 — 모회사가 방식을 정하면 그룹의 모든 단계에 적용해야 한다(기업 표준 3장). 자회사마다 방식이 다르면 일관된 합계가 나오지 않는다
- 모든 Scope 에 같은 방식 — 문서마다 표현의 세기가 다르다. [Scope 3 표준](https://ghgprotocol.org/sites/default/files/standards/Corporate-Value-Chain-Accounting-Reporing-Standard_041613_2.pdf) 5.2절은 Scope 1·2·3 에 같은 방식을 쓰라고 권고하고(should), [Scope 2 지침](https://ghgprotocol.org/sites/default/files/2023-03/Scope%202%20Guidance.pdf) 5.2절은 정한 방식을 전체 배출량 목록에 일관되게 적용해야 한다고 적는다(shall)
- 공개 — 기업 표준에 따른 공개 보고서는 조직 경계의 개요와 고른 방식을 적어야 한다(기업 표준 9장)

기업 표준은 자발적으로 공개하는 보고에 어느 방식이 낫다고 권하지 않는다. 지분 할당과 통제 방식으로 각각 계산해 보라고 권장한다.

## 운영 경계는 넣은 배출을 Scope 로 나누는 일이다

조직 경계를 정한 다음, 그 안의 배출원을 직접 배출과 간접 배출로 나눈다. 기업 표준 4장은 무엇이 직접이고 간접인지가 앞에서 고른 방식에 따라 달라진다고 적는다. 그래서 두 경계를 따로 정할 수 없다.

### 빌린 건물과 차량은 방식에 따라 Scope 가 바뀐다

기업 표준의 [부록 F](https://ghgprotocol.org/sites/default/files/standards_supporting/Categorizing%20GHG%20Emissions%20from%20Leased%20Assets.pdf)는 빌려 쓰는 회사의 배출을 아래처럼 나눈다. 금융리스는 자산을 소유한 것과 비슷한 이익과 위험을 빌린 쪽이 갖는 계약이고, 운용리스는 그렇지 않은 계약이다.

| 계약 | 지분 할당·재무 통제 | 운영 통제 |
|---|---|---|
| 금융리스 | 연료는 Scope 1, 전기는 Scope 2 | 연료는 Scope 1, 전기는 Scope 2 |
| 운용리스 | 연료와 전기 모두 Scope 3 | 연료는 Scope 1, 전기는 Scope 2 |

운용리스로 빌린 사무실의 전기는 운영 통제에서는 Scope 2, 지분 할당과 재무 통제에서는 Scope 3 이다. 운용리스라도 운영 통제가 없다고 보일 수 있으면 Scope 3 으로 보고할 수 있고, 그때는 이유를 보고서에 적어야 한다.

빌려준 회사는 반대로 나눈다. 두 회사가 같은 조직 경계 방식을 쓰면, 같은 전기를 빌린 쪽이 Scope 2 로 셀 때 빌려준 쪽은 Scope 3 으로 센다.

### 조직 경계에서 빠진 배출은 Scope 3 에서 다시 본다

운영 통제를 골라 합작공장이 0% 가 되었다고 배출이 없어진 것은 아니다. Scope 3 표준 5.2절은 소유하지만 통제하지 않는 자산의 배출을 Scope 3 에 넣으라고 권고한다. 같은 표준의 표 5.9 에 따르면 Scope 1·2 에 넣지 않은 지분 투자는 15번 항목(투자)에서 지분에 비례해 계산한다. 15개 항목은 5편에서 다룬다.

## 합작공장을 더하면 방식마다 합계가 달라진다

1편의 부품 회사에 합작공장을 하나 더한다. **합작공장과 그 사용량, 지분율은 가상의 값이다.** 계수와 GWP 는 1편의 첫 계산과 같다.

- 지분 — 부품 회사 50%, 상대 회사 50%
- 통제 — 두 회사가 공동으로 재무 통제하고, 공장 운영은 부품 회사가 맡는다
- 2026년 사용량 — 도시가스 50,000 Nm³, 전기 400 MWh

먼저 합작공장 전체의 배출량을 100% 로 계산한다. 1편에서 도시가스 100,000 Nm³ 는 218.441 t, 전기 1,000 MWh 는 417.3 t 이었다.

```calc
합작공장 보일러(Scope 1)
  218.441(t) × 50,000 ÷ 100,000 = 109.2 t CO₂e
합작공장 전기(Scope 2)
  417.3(t) × 400 ÷ 1,000 = 166.9 t CO₂e
합작공장 합계
  109.2 + 166.9 = 276.1 t CO₂e
```

여기에 방식마다 정해진 비율을 곱해 기존 870.8 t 에 더한다.

```calc
지분 할당, 재무 통제(공동이므로 지분만큼)
  870.8 + 276.1 × 50(%) = 1,008.9 t CO₂e
운영 통제
  870.8 + 276.1 × 100(%) = 1,146.9 t CO₂e
```

| 방식 | 합작공장 비율 | Scope 1 | Scope 2 | Scope 1·2 합계 (t CO₂e) |
|---|---|---|---|---|
| 지분 할당 | 50% | 299.5 | 709.3 | 1,008.9 |
| 재무 통제 | 50% | 299.5 | 709.3 | 1,008.9 |
| 운영 통제 | 100% | 354.1 | 792.8 | 1,146.9 |

표의 합계는 반올림하기 전의 값을 더한 것이라 끝자리가 0.1 다를 수 있다. 강판의 Scope 3 은 세 방식 모두 400.0 t 이다.

### 같은 50% 라도 계약이 다르면 결과가 다르다

지분율은 50% 로 두고 통제 관계만 바꿔 다시 계산했다. 단위는 Scope 1·2 합계 t CO₂e 다.

| 합작공장의 관계 | 지분 할당 | 재무 통제 | 운영 통제 |
|---|---|---|---|
| 공동 재무 통제, 부품 회사가 운영 | 1,008.9 | 1,008.9 | 1,146.9 |
| 공동 재무 통제, 상대 회사가 운영 | 1,008.9 | 1,008.9 | 870.8 |
| 부품 회사의 자회사로 연결, 부품 회사가 운영 | 1,008.9 | 1,146.9 | 1,146.9 |

지분 할당 열은 모두 같고 통제 방식의 두 열만 바뀐다. 지분율만 저장해서는 통제 방식의 배출량을 계산할 수 없다는 뜻이다.

두 회사가 서로 다른 방식을 쓰면 같은 배출이 겹칠 수 있다. 첫째 줄에서 부품 회사가 운영 통제로 100% 를 넣고 상대 회사가 지분 할당으로 50% 를 넣으면 합작공장의 배출은 150% 로 세어진다. 기업 표준 3장은 자발적 공개에서는 쓴 방식을 충분히 밝히면 문제가 되지 않을 수 있지만, 배출권거래제 같은 제도에서는 이중 계산을 피해야 한다고 설명한다.

## 국내 배출권거래제는 세 방식 가운데 고르게 하지 않는다

국내 제도는 회사와 사업장을 기준으로 경계를 정한다. [배출량 보고 및 인증에 관한 지침](https://www.law.go.kr/LSW/admRulLsInfoP.do?admRulSeq=2100000257748) 제2조는 조직경계를 "업체의 지배적인 영향력 아래에서 발생되는 활동" 의 배출량을 산정하고 보고하는 기준이 되는 조직의 범위로 정의한다.

- 지배적인 영향력 — 지분율이 아니라 조직 변경, 투자, 인사, 회계 같은 주요 의사결정이나 온실가스 감축 등의 업무집행에 영향력을 행사하는지로 정의한다(제2조 제40호)
- 운영통제 범위 — [별표 4](https://www.law.go.kr/LSW/flDownload.do?flSeq=151023917)는 지리적·물리적·업무활동 경계를 고려해 운영통제 범위를 정하게 한다. 지분 할당, 재무 통제, 운영 통제 가운데 고르라는 문장은 지침 본문과 별표 4 에서 찾지 못했다
- 공장 안의 다른 회사 — 할당대상업체(배출권을 할당받는 회사)가 그 회사의 운영통제권을 가지면 넣어야 한다. 운영통제권이 없고 그 회사의 시설 정보와 사용량을 파악할 수 있으면 뺄 수 있으며, 이유를 배출량 산정 계획에 적어야 한다(별표 4)
- 빌린 차량 — 여객자동차운수사업자에게 일정 기간 빌려 실질적으로 지배하고 통제하면 빌린 회사의 소유로 본다([별표 22](https://www.law.go.kr/LSW/flDownload.do?flSeq=151024723))
- 작은 사업장 — 연평균 3,000 t CO₂e 미만인 소량배출사업장이라고 그냥 빼는 것이 아니다. 주유소나 영업점처럼 목적과 배출활동이 비슷하면 여러 곳을 하나로 묶어 보고할 수 있고, 먼저 가능 여부를 통보받아야 한다(제2조 제46호, 별표 4)

그래서 공개 보고서의 배출량과 국내 제도에 내는 배출량은 같은 회사, 같은 해라도 범위가 다를 수 있다. 명세서는 7편에서 다룬다.

## 공시 기준은 방식을 정해 주지 않고 쓴 방식을 밝히게 한다

국제 기후 공시 기준인 [IFRS S2](https://www.ifrs.org/content/dam/ifrs/publications/html-standards-issb/english/2026/issued/issbs2.html)는 기업 표준 2004년판을 쓰는 회사에 지분 할당이나 통제 방식 가운데 무엇을 썼는지와 고른 이유를 공시하게 한다(B27 문단). 또 Scope 1·2 를 두 묶음으로 나누게 한다(29(a)(iv) 문단).

- 연결실체 — 모회사와 재무제표에서 연결하는 자회사
- 그 밖의 피투자자 — 연결하지 않는 관계회사와 합작회사 등

합작공장의 배출량을 회사 전체 합계에만 섞어 두면 이 구분을 나중에 할 수 없다. 사업마다 배출량을 나눠 볼 수 있어야 한다.

## 지분 할당을 없애는 안은 아직 확정되지 않았다

GHG Protocol 의 기업 표준 개정에서 실무그룹은 지분 할당을 없애기로 권고했다. [2026년 11월 24일 회의록](https://ghgprotocol.org/sites/default/files/2026-12/CS-Meeting12-Minutes-20261124.pdf)은 이 권고를 12월에 독립표준위원회에 올린다고 적는다. [앞선 10차 회의 의향 투표(indicative poll)의 최종 집계](https://ghgprotocol.org/sites/default/files/2026-11/CS-Meeting11-Minutes-20261027.pdf)는 47명 중 폐지 35명, 유지 11명, 기권 1명이다.

빌린 자산을 나누는 규칙도 논의 중이다. 11월 24일 회의에는 사용권(자산을 쓸 권리)을 가진 쪽이 Scope 1·2 로, 다른 쪽이 Scope 3 으로 보고하는 안과, 재무 통제와 운영 통제마다 다른 기준을 쓰는 안이 남아 있다. 개정 표준이 나오기 전까지는 세 방식과 부록 F 를 담은 지금의 기업 표준이 유효하다.

## 개발자 관점: 소유와 통제는 기간과 함께 저장하고, 실행마다 Scope 와 비율을 남긴다

처음 만든다면 배출원에 Scope 와 지분율을 한 칸씩 두는 구성이 먼저 떠오른다. 앞의 예제에서는 이 구성으로 세 방식을 함께 계산할 수 없다. 비율은 방식, 지분, 통제에 따라 바뀌고, 지분은 해가 지나면 달라질 수 있기 때문이다.

### 표를 만들기 전에 답할 질문

| 질문 | 답에 따라 정해지는 것 |
|---|---|
| 100% 소유하지 않은 사업이 있는가, 자회사가 가진 사업도 있는가 | 지분율을 사업장에 둘지, 관계로 둘지 (결정 1) |
| 지분이나 운영 주체가 바뀌어도 이전 보고의 값을 다시 볼 수 있어야 하는가 | 실행에 무엇을 복사할지 (결정 2) |
| 같은 해를 두 방식 이상으로 계산하는가 | 방식을 설정에 둘지, 실행에 둘지 (결정 2) |
| 빌린 건물이나 차량이 있는가 | 방식마다 다른 Scope 를 둘지 (결정 3) |

이 글은 네 질문에 모두 "그렇다" 로 답하고 구상했다. 모든 사업장을 100% 소유하고 직접 운영하며 빌린 자산도 없는 회사라면 결정 2 의 복사만 있어도 된다.

<div class="diagram">
{% include diagrams/ghg--boundary-snapshot.svg %}
</div>

1편의 표에 있는 열은 고치지 않고 표 다섯 개와 열 세 개를 더한다. `operation` 은 회사, 자회사, 합작사업의 이름을 적는 표다.

```sql
ALTER TABLE site ADD COLUMN operation_id INTEGER REFERENCES operation(id);
ALTER TABLE run  ADD COLUMN company_id   INTEGER REFERENCES operation(id);
ALTER TABLE run  ADD COLUMN approach     TEXT
  CHECK (approach IN ('equity', 'financial', 'operational'));
```

`site.operation_id` 는 사업장이 속한 사업, `run.company_id` 는 누구의 보고서인지, `run.approach` 는 어느 방식으로 계산했는지를 적는다.

### 결정 1. 지분율은 모회사와 사업의 관계마다, 운영 통제는 사업마다 기간과 함께 저장한다

- 맥락: 지분율은 사업 하나의 성질이 아니라 두 회사 사이의 값이다. BGB 처럼 자회사를 거치면 단계마다 지분이 있다. 운영 통제는 누가 그 사업을 운영하는지로 정해지므로 지분 관계와 따로 움직인다
- 결정: `ownership` 에 모회사, 사업, 지분율, 재무 통제의 종류, 적용 기간을 적는다. `operational_control` 에는 사업마다 우리 그룹이 운영하는지를 기간과 함께 적는다

```sql
CREATE TABLE ownership (                              -- 모회사와 사업의 관계
  parent_id    INTEGER NOT NULL REFERENCES operation(id),
  operation_id INTEGER NOT NULL REFERENCES operation(id),
  valid_from   TEXT NOT NULL,
  valid_to     TEXT CHECK (valid_to > valid_from),    -- 이 날부터 적용하지 않는다. 비우면 계속
  equity       REAL NOT NULL CHECK (equity BETWEEN 0 AND 1),  -- 지분 할당에서 넣을 비율
  financial    TEXT NOT NULL CHECK (financial IN ('sole', 'joint', 'none')),
  PRIMARY KEY (parent_id, operation_id, valid_from),
  CHECK (parent_id <> operation_id)
);
CREATE TABLE operational_control (                    -- 우리 그룹이 운영하는가
  operation_id INTEGER NOT NULL REFERENCES operation(id),
  valid_from   TEXT NOT NULL,
  valid_to     TEXT CHECK (valid_to > valid_from),
  controlled   INTEGER NOT NULL CHECK (controlled IN (0, 1)),
  PRIMARY KEY (operation_id, valid_from)
);
```

`financial` 은 단독 통제(`sole`), 공동 통제(`joint`), 통제 없음(`none`)이다. 부품 회사 예제에는 `(부품 회사, 합작회사, 2020-01-01, 비움, 0.5, joint)` 한 줄이 들어간다.

- 이유: 지분율 하나와 통제 여부 둘을 저장하면 세 방식의 비율을 모두 계산할 수 있다. 지분이 바뀌면 이전 줄의 `valid_to` 를 채우고 새 줄을 더한다. 영향력도 재무 통제도 없는 소수 지분은 기업 표준 3장의 표 1 에서 지분 할당으로도 0% 다. 이 표에는 `equity` 0, 통제 없음으로 넣는다. 줄을 아예 넣지 않으면 뒤의 계산이 보고 회사까지 올라가지 못해 오류로 멈춘다
- 버린 대안:

| 대안 | 얻는 것 | 버린 이유 |
|---|---|---|
| 사업장에 지분율 열 하나를 둔다 | 표가 늘지 않는다 | 자회사를 거친 지분과 기간을 적을 곳이 없고, 통제 방식의 비율을 계산할 수 없다 |
| 방식마다 계산한 비율 세 개를 입력받는다 | 계산이 필요 없다 | 위 단계의 지분이 바뀌면 아래 사업의 비율을 모두 사람이 고쳐야 한다 |
| 운영 통제도 `ownership` 에 둔다 | 표가 하나 줄어든다 | 모회사가 둘이면 같은 사실을 두 줄에 적어 서로 어긋날 수 있다 |

- 대가: 재무 통제와 운영 통제의 판단은 사람이 계약과 회계 처리를 보고 입력해야 한다. 이 표는 기간이 겹치는 두 줄을 막지 못하고, 겹친 두 줄이 모두 같은 사용량에 적용되면 지분이 두 번 더해진다. 저장할 때 프로그램에서 겹침을 검사해야 한다. 한 사업 안에서 공장마다 운영 주체가 다르면 사업을 나눠 등록해야 한다

### 결정 2. 실행에 방식을 적고, 활동자료마다 그때의 Scope 와 비율을 복사한다

- 맥락: 1편의 합계 조회는 배출원의 지금 Scope 를 읽는다. 그래서 Scope 를 고치면 이전 실행의 합계도 바뀌었다. 지분율도 지금 값을 읽으면 같은 일이 생긴다
- 결정: 실행을 만들 때 방식을 고르고, `run_line` 에 활동자료마다 그때의 Scope 와 비율을 적는다. `run_emission` 의 가스별 질량은 비율을 곱하지 않은 100% 값으로 둔다

```sql
CREATE TABLE run_line (                               -- 실행 당시의 Scope 와 비율
  run_id      INTEGER NOT NULL REFERENCES run(id),
  activity_id INTEGER NOT NULL REFERENCES activity(id),
  scope       INTEGER NOT NULL CHECK (scope IN (1, 2, 3)),
  share       REAL NOT NULL CHECK (share BETWEEN 0 AND 1),
  PRIMARY KEY (run_id, activity_id)
);

-- Scope 별 합계. 1편의 조회에서 Scope 를 읽는 곳을 바꾸고 비율을 곱한다
SELECT l.scope, SUM(e.kg * g.value * l.share) / 1000 AS t_co2e
FROM run_emission e
JOIN run_line l ON l.run_id = e.run_id AND l.activity_id = e.activity_id
JOIN gwp g      ON g.set_id = :gwp_set AND g.gas = e.gas
WHERE e.run_id = :run
GROUP BY l.scope;
```

- 이유: 배출원의 Scope 나 지분을 고쳐도 이전 실행은 바뀌지 않는다. 운영 통제로 계산한 뒤 납품을 운송 회사에 맡겼다고 가정하고 트럭의 Scope 를 1 에서 3 으로 고쳐 비교했다

| 조회한 것 | 고치기 전 (Scope 1·2, t CO₂e) | 고친 뒤 |
|---|---|---|
| 1편의 표와 조회로 본 이전 실행(합작공장 없음) | 870.8 | 844.3 |
| `run_line` 을 쓰는 이전 실행 | 1,146.9 | 1,146.9 |
| `run_line` 을 쓰는 새 실행 | | 1,120.4 |

1편의 결정 3 이 남긴 문제가 이렇게 풀린다. 비율이 0 인 줄도 지우지 않고 남기므로, 어떤 사업장이 경계에서 빠졌는지도 실행마다 볼 수 있다.

- 버린 대안:

| 대안 | 얻는 것 | 버린 이유 |
|---|---|---|
| 조회할 때 관계 표에서 비율을 계산한다 | 복사가 필요 없다 | 관계를 잘못 넣어 고치면 이미 보고한 실행의 합계도 바뀐다 |
| 비율을 곱한 질량을 저장한다 | 조회가 간단하다 | 운영 통제가 없는 공장은 0 만 남아, 공장의 배출량이 얼마였는지 알 수 없다 |
| 회사 설정에 방식을 하나 둔다 | 실행할 때 고르지 않는다 | 설정을 바꾸면 이전 실행이 어느 방식이었는지 알 수 없고, 두 방식을 나란히 볼 수 없다 |

- 대가: 활동자료마다 한 줄이 늘어난다. 배출원의 Scope 를 잘못 넣은 경우에도 이전 실행은 틀린 채로 남으므로 새로 실행해야 한다. 1편의 표로 만든 실행이 이미 있으면 `run_line` 이 비어 합계가 나오지 않는다. 옮길 때 그 시점의 Scope 와 비율 1 을 채워야 한다. 사업장은 지분을 곱하지 않은 100% 사용량을 입력해야 한다는 규칙도 화면에 적어야 한다

### 결정 3. 방식마다 Scope 가 다른 배출원만 예외로 등록한다

- 맥락: 배출원 대부분은 어느 방식에서나 Scope 가 같다. 운용리스로 빌린 건물과 차량은 방식에 따라 바뀐다
- 결정: `source.scope` 를 기본값으로 두고, 달라지는 경우만 `scope_exception` 에 적는다. 실행은 예외가 있으면 예외를, 없으면 기본값을 `run_line` 에 복사한다

```sql
CREATE TABLE scope_exception (                        -- 방식에 따라 Scope 가 달라지는 배출원만
  source_id INTEGER NOT NULL REFERENCES source(id),
  approach  TEXT NOT NULL CHECK (approach IN ('equity', 'financial', 'operational')),
  scope     INTEGER NOT NULL CHECK (scope IN (1, 2, 3)),
  PRIMARY KEY (source_id, approach)
);
```

부품 회사가 운용리스로 빌린 창고에서 전기 100 MWh(가상)를 썼다고 하고 확인했다. 기본값은 Scope 2 로 두고, 지분 할당과 재무 통제에 Scope 3 을 예외로 넣었다.

| 방식 | 창고 전기 41.7 t 의 위치 | Scope 1·2 합계 (t CO₂e) |
|---|---|---|
| 지분 할당, 재무 통제 | Scope 3 (400.0 → 441.7) | 1,008.9 |
| 운영 통제 | Scope 2 (792.8 → 834.5) | 1,188.7 |

- 이유: 배출원을 방식마다 세 번 등록하지 않아도 되고, 예외 목록만 보면 방식에 따라 바뀌는 배출원을 알 수 있다
- 버린 대안:

| 대안 | 얻는 것 | 버린 이유 |
|---|---|---|
| 배출원마다 Scope 열을 세 개 둔다 | 예외 표가 필요 없다 | 대부분 같은 값을 세 번 입력하게 된다 |
| 리스 종류를 저장하고 규칙으로 계산한다 | 입력이 적다 | 운영 통제가 없다고 보고 Scope 3 으로 보내는 경우가 따로 있고, 리스 규칙은 개정이 논의되고 있다 |

- 대가: 예외를 빠뜨려도 오류가 나지 않고 기본값으로 계산된다. 빌린 자산인지 묻는 항목을 배출원 등록 화면에 두는 편이 좋다

### 비율은 사업장에서 보고 회사까지 올라가며 계산한다

`run_line` 은 아래 문장 하나로 채운다. `WITH RECURSIVE` 는 앞 단계의 결과로 다음 단계를 반복해 찾는 SQL 문법이다. 사업장이 속한 사업에서 시작해 모회사로 한 단계씩 올라가며 비율을 곱한다.

```sql
WITH RECURSIVE path(activity_id, node, d1, d2, equity, financial) AS (
  SELECT a.id, si.operation_id, a.period_start, a.period_end, 1.0, 1.0
  FROM run r
  JOIN activity a ON CAST(substr(a.period_start, 1, 4) AS INTEGER) = r.year
  JOIN source s   ON s.id = a.source_id
  JOIN site si    ON si.id = s.site_id
  WHERE r.id = :run
  UNION ALL
  SELECT p.activity_id, o.parent_id, p.d1, p.d2,
         p.equity * o.equity,
         p.financial * CASE o.financial WHEN 'sole' THEN 1 WHEN 'joint' THEN o.equity ELSE 0 END
  FROM path p
  JOIN ownership o ON o.operation_id = p.node
   AND o.valid_from <= p.d1 AND (o.valid_to IS NULL OR o.valid_to > p.d2)
)
INSERT INTO run_line (run_id, activity_id, scope, share)
SELECT r.id, a.id, COALESCE(x.scope, s.scope),
       CASE r.approach WHEN 'equity'      THEN SUM(p.equity)
                       WHEN 'financial'   THEN SUM(p.financial)
                       WHEN 'operational' THEN c.controlled END
FROM run r
JOIN path p     ON p.node = r.company_id
JOIN activity a ON a.id = p.activity_id
JOIN source s   ON s.id = a.source_id
JOIN site si    ON si.id = s.site_id
LEFT JOIN scope_exception x ON x.source_id = s.id AND x.approach = r.approach
LEFT JOIN operational_control c ON c.operation_id = si.operation_id
  AND c.valid_from <= p.d1 AND (c.valid_to IS NULL OR c.valid_to > p.d2)
WHERE r.id = :run
GROUP BY a.id;
```

날짜 조건은 사용량 기간 전체에 같은 관계가 적용되는 경우만 통과시킨다. 통과하지 못한 사용량은 `run_line` 에서 빠지므로, 실행을 만드는 함수는 `run_emission` 에는 있고 `run_line` 에는 없는 줄을 찾아 하나라도 있으면 오류를 내고 실행을 되돌린다. 운영 통제 방식으로 계산할 때 `operational_control` 의 기간이 맞지 않으면 비율이 비어 `run_line` 의 `NOT NULL` 검사에서 멈춘다.

2026년 7월 1일에 지분이 50% 에서 70% 로 바뀌었다고 하고 1년 치 사용량을 그대로 계산하면 아래 오류가 난다.

```text
사용량 기간 전체에 맞는 소유 관계가 없다: [('합작공장', '보일러'), ('합작공장', '전기')]
```

사용량을 상반기와 하반기로 나눠 같은 양씩 넣으면 50% 와 70% 가 따로 적용되고, 지분 할당의 Scope 1·2 합계는 1,036.5 t 이 된다. 기간을 나눠 비율을 적용하는 것은 이 글이 고른 계산 방법이고, 기업 표준의 문장을 옮긴 것이 아니다.

### 예제로 확인한다

- 세 방식의 합계가 앞의 손 계산과 같다
- Holland Industries 의 네 사업을 `ownership` 과 `operational_control` 에 넣으면 기업 표준 표 2 의 비율과 같다
- 배출원의 Scope 를 고쳐도 이전 실행의 합계는 바뀌지 않는다
- 사용량 기간 중간에 합작공장의 지분이 바뀌면 실행이 남지 않는다
- 지분 0, 통제 없음으로 등록한 사업은 지분 할당과 재무 통제에서 0%, 우리가 운영하면 운영 통제에서 100% 가 된다

### 정하지 않은 것

- 경계가 바뀐 해와 그 전 해의 비교 — 공장을 사고팔았을 때 이전 해를 다시 계산할지는 6편에서 다룬다
- 경계에서 빠진 사업의 Scope 3 계산 — `run_line` 의 비율이 0 인 줄로 대상은 찾을 수 있다. 지분 투자의 계산 방법은 Scope 3 표준 5.5절에 있고, 이 연재에서는 계산 예제를 만들지 않는다
- 두 자회사를 거쳐 가진 사업 — 한 자회사의 지분만 사용량 기간 중간에 바뀌면 다른 자회사를 거친 줄이 남아 위의 검사가 찾지 못한다. 30% 와 20% 로 나눠 갖다가 20% 쪽만 40% 로 바뀐 경우를 돌려 보니 오류 없이 30% 로 계산됐다. 기간이 일부만 겹치는 관계가 있는지 따로 검사해야 한다
- 서로 지분을 가진 회사 — 두 회사가 서로의 모회사로 등록되면 위의 반복 조회가 끝나지 않는다. 등록할 때 막아야 한다
- 공시용 구분 — 연결실체와 그 밖의 피투자자를 나누는 조회는 만들지 않았다

## 확인하지 못한 것

- 국제회계기준 IFRS 16 을 쓰는 회사의 운용리스 — 부록 F 는 2006년 문서라 금융리스와 운용리스를 나눈다. [11월 24일 회의 자료](https://ghgprotocol.org/sites/default/files/2026-12/CS-Meeting12-Presentation-20261124.pdf)는 재무회계의 리스 개념이 바뀌었다고 적지만, 재무 통제 방식에서 빌린 사무실을 어느 Scope 에 넣는지 직접 답하는 현행 문서를 찾지 못했다
- 지분 할당 폐지안의 12월 처리 결과 — 독립표준위원회가 어떻게 결정했는지 적은 공개 자료를 찾지 못했다. 위의 내용은 11월 24일 회의록 기준이다
- 국내 공시 기준의 세부 문단 — 한국회계기준원의 [KSSB 제2호 안내 페이지](https://www.kasb.or.kr/front/board/View3012.do?siteCd=002000000000000&gubun=3012&list_link=sstnb_stndrAllList&accstdSeq=3749)에는 "자발적용가능" 으로 표시돼 있다. 의무공시가 시작되는 해는 확인하지 못했다
- 국내 지침과 운영 통제의 관계 — 별표 4 의 운영통제 범위가 GHG Protocol 의 운영 통제와 같은 뜻이라고 적은 문장은 찾지 못했다

## 정리

| 정할 것 | 묻는 것 | 부품 회사 예제 | 저장하는 곳 |
|---|---|---|---|
| 조직 경계 | 어느 사업을 몇 % 넣는가 | 합작공장 50% 또는 100% | `ownership`, `operational_control` |
| 운영 경계 | 넣은 배출이 어느 Scope 인가 | 빌린 창고의 전기는 Scope 2 또는 3 | `source`, `scope_exception` |
| 보고한 값 | 그때 어떤 방식과 비율을 썼는가 | 1,008.9 t 또는 1,146.9 t | `run`, `run_line` |

조직 경계는 지분 할당, 재무 통제, 운영 통제 가운데 하나로 정하고 그룹 전체에 같은 방식을 쓴다. 방식에 따라 합작공장의 비율과 빌린 자산의 Scope 가 바뀐다. 프로그램에서는 지분과 통제를 기간과 함께 저장하고, 실행마다 방식, Scope, 비율을 남긴다.

### 연재 목록

1. [온실가스 배출량 산정 1편 · 회사 배출량과 제품 배출량의 차이, 산정 절차](/GHG/GHG-회사-배출량과-제품-배출량의-차이-산정-절차.html)
2. 온실가스 배출량 산정 2편 · 조직 경계와 운영 경계 (이 글)
3. [온실가스 배출량 산정 3편 · Scope 1: 연료 연소, 공정, 탈루 배출](/GHG/GHG-Scope-1-연료-연소-공정-탈루-배출.html)
4. [온실가스 배출량 산정 4편 · Scope 2: 지역 기반과 시장 기반](/GHG/GHG-Scope-2-지역-기반과-시장-기반.html)
5. [온실가스 배출량 산정 5편 · Scope 3: 15개 카테고리와 산정 방법](/GHG/GHG-Scope-3-15개-카테고리와-산정-방법.html)
6. [온실가스 배출량 산정 6편 · 월 마감, 기준연도, 재산정](/GHG/GHG-월-마감-기준연도-재산정.html)
7. [온실가스 배출량 산정 7편 · 배출권거래제 명세서와 감축 목표](/GHG/GHG-배출권거래제-명세서와-감축-목표.html)

대표 이미지는 [Zheng 외, Scope3Trace 논문의 그림 1](https://arxiv.org/abs/2607.17122)([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ko))에서 Scope 1·2·3 카드 부분만 잘라 크기와 여백을 맞춘 것이다.
