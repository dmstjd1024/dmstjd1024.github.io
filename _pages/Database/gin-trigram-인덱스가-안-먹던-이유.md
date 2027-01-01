---
title:  "GIN trigram 인덱스를 사용하도록 ILIKE 적용"
subtitle: "LOWER() 로 감싼 검색 조건은 컬럼에 만든 인덱스를 타지 못해 13일 동안 풀스캔이 돌았다. 쿼리를 ILIKE 로 바꿔 해결했다"
description: "LOWER() 로 감싼 검색 조건은 컬럼에 만든 인덱스를 타지 못해 13일 동안 풀스캔이 돌았다. 쿼리를 ILIKE 로 바꿔 해결했다"

categories:
  - Database
tags:
  - PostgreSQL
  - 인덱스
  - 쿼리 최적화

date: 2026-03-25
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/postgresql_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/postgresql_card.png"
---
## 인덱스를 만들고 13일 뒤에야 검색 쿼리가 쓰도록 고쳤다

- 2026-03-12 — GIN trigram 인덱스 추가
- 2026-03-25 — 검색 조건을 인덱스에 맞게 수정
- 그 사이 13일 동안 목록 검색은 이 인덱스를 쓰지 못함

## 문제

- 환경: Spring Boot 3.2 + PostgreSQL 15
- 도메인: B2B 산업용 관리 시스템
- 화면: 장비 목록
- 검색 대상: 장비번호 · 고객명 · 관리번호
- 방식: 부분일치 검색

- 부분일치 검색의 기본 형태(실제 매퍼는 여기에 대소문자 처리를 더했고, 그 부분이 뒤에서 문제가 된다)

```sql
WHERE d.device_no LIKE '%' || #{keyword} || '%'
```

- 아래 예시는 전부 장비번호(`device_no`) 기준. 고객명·관리번호 검색도 같은 모양의 조건절

- 앞에 `%`가 붙은 LIKE는 B-tree 인덱스 사용 불가
- 이유: 선행 문자열이 고정돼야 범위 스캔 가능
- 결과: 매 검색이 풀스캔

<div class="diagram" role="img" aria-label="선행 와일드카드가 B-tree 를 무력화하고 trigram 이 이를 푸는 방식">
{% include diagrams/gin-trgm--leading-wildcard.svg %}
</div>

## 1차 시도: pg_trgm + GIN 인덱스

- PostgreSQL이 제공하는 도구

- `pg_trgm` 확장 — 문자열을 3글자 단위(trigram)로 분해
- `gin_trgm_ops` 연산자 클래스 — GIN 인덱스로 `%keyword%` 지원

- 해당 마이그레이션 — 확장 활성화 후 인덱스 생성

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_device_no_trgm
    ON tb_device USING GIN (device_no gin_trgm_ops)
    WHERE is_deleted = FALSE AND removal_date IS NULL;
```

- 부분 인덱스(`WHERE` 절) 채택은 의도적

- 목록 조회는 항상 삭제되지 않은 행만 조회
- 죽은 행 제외 시 인덱스 크기 감소
- 갱신 비용도 감소

- 대신 **쿼리에 같은 조건이 있어야 쓰인다**
- `is_deleted = FALSE AND removal_date IS NULL` 이 빠진 쿼리는 이 인덱스를 못 탄다

같은 계열 작업:

- 후속 마이그레이션 — 주소 · 장비 식별자 컬럼에 GIN 인덱스 추가
- LATERAL JOIN이 매 행마다 실행되던 구간에 커버링 인덱스 추가

- 여기까지 작업 후 커밋
- 당시 전제 — 인덱스를 만들었으니 빨라졌을 것

## 그런데 안 빨라졌다

13일 뒤 다시 들여다봤을 때, 실행 계획에 여전히 Seq Scan이 찍히고 있었다. 인덱스는 분명히 존재하는데 옵티마이저가 쓰지 않았다. 당시 실행 계획 원문은 남아 있지 않아, 아래에 따로 재현한 결과를 싣는다.

- 원인 위치: 쿼리 쪽
- 매퍼 XML의 조건절 모양

```sql
LOWER(d.device_no) LIKE LOWER('%' || #{keyword} || '%')
```

- 목적: 대소문자 구분 없는 검색
- 방식: 양쪽에 `LOWER()` 래핑
- 흔한 패턴이고, 그 자체로 틀린 코드도 아님

- 문제의 핵심 — **인덱스는 `device_no`에 존재, `LOWER(device_no)`에는 부재**

- PostgreSQL 입장에서 `device_no`와 `LOWER(device_no)`는 전혀 다른 표현식
- 이 조건을 인덱스로 검색하려면 인덱스가 쿼리의 `LOWER(device_no)` 표현식에 대응해야 함
- 함수를 한 번 감싸는 순간 인덱스는 없는 것과 동일

<div class="diagram" role="img" aria-label="함수로 감싸면 인덱스 표현식과 달라져 사용되지 않는 구조">
{% include diagrams/gin-trgm--function-wrap.svg %}
</div>

- 선택지 둘

| 방법 | 내용 | 판단 |
|---|---|---|
| 표현식 인덱스로 맞추기 | `GIN (LOWER(device_no) gin_trgm_ops)` 로 재생성 | 검색 표현식에 맞춘 인덱스 재생성·관리 필요 |
| 쿼리를 인덱스에 맞추기 | `LOWER(x) LIKE LOWER(y)` → `x ILIKE y` | 인덱스 그대로 사용 가능 |

- `ILIKE` — PostgreSQL의 대소문자 무시 LIKE
- 일반적인 ASCII 검색에서는 `LOWER() LIKE LOWER()`와 같은 결과를 기대할 수 있지만, 로케일에 따른 차이는 아래처럼 별도 확인 필요
- trigram GIN 인덱스가 지원하는 연산자

- 채택: 후자

## 어떻게 고쳤나

13일 뒤 커밋에서 일괄 전환.

- 대상 패턴: `LOWER(...) LIKE LOWER(...)` → `ILIKE`
- 변경 규모: 조건절 164줄
- 조직 관련 매퍼 하나의 diff 는 추가 186줄, 삭제 187줄(조건절이 아닌 줄 포함)

- 기계적 치환처럼 보이나 함정 하나 존재

- `LOWER(a) LIKE LOWER(b)`와 `a ILIKE b`는 ASCII 범위에서 동일
- 로케일에 따라 특수 문자에서 결과가 갈릴 수 있음
- 검색 대상이 장비번호 · 고객명 수준이라 실질 위험은 없다고 판단하고 진행

### 재현: 같은 인덱스, 조건절만 다른 실행 계획

운영 환경의 결과가 아니다. 2026-12-30 에 PostgreSQL 15.20 에 임의의 20만 행을 넣고 위의 부분 인덱스를 만들어 따로 돌렸다. 병렬 조회는 껐다.

`LOWER()` 로 감싼 쿼리는 전부 읽는다.

```text
WHERE is_deleted = FALSE AND removal_date IS NULL
  AND LOWER(device_no) LIKE LOWER('%a1b2c%')

Seq Scan on tb_device (actual rows=6 loops=1)
  Rows Removed by Filter: 199994
Execution Time: 66.411 ms
```

`ILIKE` 로 바꾸면 인덱스가 플랜에 나온다.

```text
WHERE is_deleted = FALSE AND removal_date IS NULL
  AND device_no ILIKE '%a1b2c%'

Bitmap Heap Scan on tb_device (actual rows=6 loops=1)
  Rows Removed by Index Recheck: 1
  ->  Bitmap Index Scan on idx_device_no_trgm (actual rows=7 loops=1)
Execution Time: 0.173 ms
```

`ILIKE` 로 바꿔도 Seq Scan 이 남는 경우가 둘 있었다.

| 바꾼 것 | 플랜 | 이유 |
|---|---|---|
| `removal_date IS NULL` 을 뺌 | Seq Scan | 부분 인덱스의 조건이 쿼리에 없다 |
| 검색어를 `%b2%` 두 글자로 줄임 | Seq Scan | 추출할 trigram 이 없다 |

두 번째는 trigram 인덱스의 한계다. [PostgreSQL 문서](https://www.postgresql.org/docs/15/pgtrgm.html)는 추출할 trigram 이 없는 패턴은 인덱스 전체 스캔이 된다고 적는다. 두 글자 이름처럼 짧은 검색어가 흔한 화면이라면 최소 글자 수를 정하거나 앞부분 일치 검색으로 바꾸는 방법을 따로 검토한다.

### 덤: trigram 인덱스가 필요 없어진 케이스

- 같은 커밋에서 제조사 검색 UI 수정

- 기존: 제조사명 텍스트 입력 → 부분일치 검색
- 변경: 드롭다운 선택
- 추가 작업: 제조사 목록 엔드포인트 신설

그 결과:

- 조건절 `ILIKE '%...%'` → `= '...'` 로 강등
- 정확매칭은 일반 B-tree 인덱스로 충분
- trigram GIN 불필요

**가장 빠른 부분일치 검색은 부분일치를 하지 않는 것이다.**

- 적용 조건: 검색어 후보 집합이 유한 + 사용자가 그중에서 선택 가능
- 그 경우 자유 텍스트 입력 고수의 근거 없음

## 남는 교훈

이 일에서 실제로 배운 건 인덱스 문법이 아니다.

**인덱스를 만든 것과 인덱스가 쓰이는 것은 별개의 사건이다.** 그리고 그 둘 사이에는 아무런 자동 연결이 없다.

- `CREATE INDEX`는 성공 여부만 통보
- "이 인덱스는 아무 쿼리도 타지 않습니다"는 알려주지 않음
- 13일 동안 조용했던 이유

DDL을 커밋하기 전에 `EXPLAIN`으로 대상 쿼리가 실제로 그 인덱스를 타는지 확인했다면 바로 알 수 있었다.

- 인덱스 작업의 완료 조건: "인덱스 생성"이 아니라 "플랜에 인덱스가 등장"

<div class="diagram" role="img" aria-label="인덱스를 만든 날과 검색 조건을 고친 날이 13일 떨어져 있던 흐름">
{% include diagrams/gin-trgm--create-vs-used.svg %}
</div>

- 부수 시사점 — 함수로 감싼 조건절의 조용한 인덱스 무력화

- 주의 대상: `LOWER()`, `CAST()`, `COALESCE()`
- 조건절 좌변에 쓰고 있다면 그 컬럼의 인덱스는 대체로 미사용 상태
