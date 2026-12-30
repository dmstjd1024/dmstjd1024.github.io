---
title:  "PostgreSQL 바인드 파라미터 한도에 맞춘 배치 분할"
subtitle: "PostgreSQL 바인드 파라미터의 65,535개 한도에 맞춰 행당 파라미터 수로 배치 크기를 계산했다"
description: "PostgreSQL 바인드 파라미터의 65,535개 한도에 맞춰 행당 파라미터 수로 배치 크기를 계산했다"
categories:
  - Database
tags:
  - 배치 처리
  - PostgreSQL

date: 2026-03-21
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/postgresql_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/postgresql_card.png"
---
## 문제

- 기능: 엑셀로 장비 매핑 정보 일괄 업로드
- 수백 행 → 정상 동작
- 실제 현장 데이터 수만 행 → 배치 INSERT에서 터짐

- 구현: MyBatis `<foreach>` 멀티 로우 INSERT
- 행이 늘수록 SQL 하나의 바인드 파라미터 개수도 선형 증가
- 그 개수에 상한 존재

당시의 오류 문구는 남아 있지 않다. `postgres:16` 에서 멀티 로우 INSERT 의 행 수를 늘려 따로 재현하면 드라이버 버전에 따라 다르게 실패한다.

```text
# pgJDBC 42.7.4, 65,536개
PreparedStatement can have at most 65,535 parameters. Please consider using arrays,
or splitting the query in several ones, or using COPY. Given query has 65,536 parameters

# pgJDBC 42.3.9, 32,768개
An I/O error occurred while sending to the backend.
Caused by: java.io.IOException: Tried to send an out-of-range integer as a 2-byte value: 32768
```

- 옛 드라이버의 문구는 파라미터 얘기를 하지 않고 연결까지 끊어서, 네트워크 장애로 오해하기 쉬움

## 원인

- PostgreSQL 확장 쿼리 프로토콜의 Bind 메시지 → 파라미터 개수를 **int16**으로 표현
- 부호 없는 16비트, 최대 **65,535개**
- 서버 설정으로 늘릴 수 있는 값이 아님 — 와이어 프로토콜 자체의 구조적 한계
- **pgJDBC 42.4.0 미만은 32,767개가 한도** — [42.4.0 에서 65,535개로 늘어남](https://jdbc.postgresql.org/changelogs/2022-06-09-42.4.0-release/). 아래 청크 크기는 42.4.0 이상일 때의 값

- 한도가 걸리는 지점 — **행 수가 아니라 파라미터 수**

```
파라미터 총수 = 행 수 × 행당 파라미터 수
```

- 같은 65,535라도 행당 컬럼 수에 따라 허용 행 수가 완전히 달라짐
- 따라서 "배치 사이즈 1000" 같은 고정 매직넘버는 답이 될 수 없음
- 어떤 쿼리에서는 과하게 보수적, 어떤 쿼리에서는 여전히 터짐

<div class="diagram" role="img" aria-label="행당 파라미터 수에 따라 고정 배치 사이즈가 통하지 않는 이유">
{% include diagrams/bind-param--limit.svg %}
</div>

## 어떻게 고쳤나

- 각 배치 쿼리마다 행당 파라미터 수를 세고, 거기서 청크 크기를 역산

| 배치 쿼리 | 행당 파라미터 | 청크 크기 | 청크당 파라미터 |
|---|---|---|---|
| 이력 INSERT | 7 | 8,000 | 56,000 |
| 장비-고객 UPDATE | 2 | 20,000 | 40,000 |
| 장비-측정기 UPDATE | 4 | 10,000 | 40,000 |

- 전부 65,535 아래에 여유를 두고 떨어짐
- 딱 맞춘 값 65,535 ÷ 7 = 9,362 대신 8,000으로 끊은 건 의도적
- 이유: 나중에 컬럼이 하나 추가돼도 즉시 터지지 않을 마진

- 청킹 — 헬퍼 하나로 공통화

```java
/**
 * PostgreSQL PreparedStatement 파라미터 한도(65,535) 초과 방지용 청킹 헬퍼.
 */
private <T> List<List<T>> partition(List<T> list, int chunkSize) { ... }
```

- 호출부

```java
private void insertMeterCustomerHistoryInChunks(List<Map<String, Object>> histories) {
    if (histories == null || histories.isEmpty()) return;
    for (List<Map<String, Object>> chunk : partition(histories, 8_000)) {
        mappingDao.insertMeterCustomerHistoryBatch(chunk);
    }
}
```

헬퍼의 Javadoc에 한도 숫자를 적어둔 게 이 변경에서 제일 중요한 부분일지도 모른다. 나중에 이 코드를 보는 사람이 "왜 8,000이지?"라고 물었을 때 답이 코드 옆에 있어야 하기 때문이다.

### IN 절도 같은 문제를 갖는다

- 파라미터를 쓰는 건 INSERT/UPDATE만이 아님
- `WHERE id IN (...)` 조회도 원소마다 파라미터 하나씩 소비
- 같은 커밋에서 조회 쪽도 500개 단위로 청킹

```java
int chunkSize = 500;
```

- 여기만 500이라는 훨씬 작은 값
- 근거가 다르기 때문
- 프로토콜 한도가 아니라, 원소가 많으면 실행 계획이 무거워질 것을 걱정해 정한 숫자
- **500 은 재지 않고 보수적으로 고른 값**

나중에 별도로 재 봤다. 20만 행 테이블의 기본키를 `IN` 으로 조회하고 `EXPLAIN ANALYZE` 를 한 번씩 돌린 값이다. 파라미터가 아니라 값을 직접 적은 쿼리다.

| 원소 수 | 실행 계획 | 계획 시간 | 실행 시간 |
|---|---|---|---|
| 500 | Index Scan | 0.9ms | 0.3ms |
| 5,000 | Index Scan | 3.9ms | 2.9ms |
| 20,000 | Seq Scan | 16.0ms | 14.2ms |
| 60,000 | Seq Scan | 52.9ms | 16.7ms |

이 표에서는 5,000개까지도 인덱스를 탔고, 계획 시간이 실행 시간보다 늘 길었다. 500 은 지나치게 작았을 수 있다. 테이블 크기와 인덱스에 따라 바뀌므로 자기 테이블에서 재고 정한다.

- 정리: 같은 "청킹"이나 상한의 근거가 다르고, 따라서 숫자도 다름

## 남는 교훈

**배치 크기는 상수가 아니라 계산 결과다.**

```
청크 크기 = (드라이버의 한도 ÷ 행당 파라미터 수) 에서 마진을 뺀 값
```

- 이 식을 모른 채 1000 같은 숫자를 넣을 때의 두 가지 오류

- 행당 파라미터 2개인 쿼리 → 필요 이상으로 왕복을 늘려 느려짐
- 행당 파라미터 70개인 쿼리 → 1000행에서 그대로 한도 초과
- 우연히 안 터지고 있을 뿐

그리고 이 종류의 버그는 **테스트 데이터 규모가 작으면 절대 안 보인다.**

- 개발용 샘플 엑셀 50행 → 파라미터 350개
- 한도의 0.5%
- 프로덕션에서 처음 만나게 되는 전형적인 형태

대량 업로드 기능을 만들 때는 실제 최대 규모에 가까운 데이터로 한 번은 돌려봐야 한다.

- pgJDBC 버전부터 확인 — 42.4.0 미만이면 위의 56,000개, 40,000개 청크도 실패. 올려도 65,535개를 넘을 수는 없음
- 수십만 행을 자주 밀어넣어야 한다면 `COPY` 검토

### 파라미터 수를 줄이는 방법: unnest

컬럼마다 배열 하나를 바인딩하면 행이 몇 개든 파라미터는 컬럼 수만큼이다. 아래 형태로 10만 행이 파라미터 2개로 들어가는 것을 재현으로 확인했다.

```java
String sql = "INSERT INTO t (id, name) SELECT * FROM unnest(?::bigint[], ?::text[])";
try (PreparedStatement ps = conn.prepareStatement(sql)) {
    ps.setArray(1, conn.createArrayOf("bigint", ids));    // Long[]
    ps.setArray(2, conn.createArrayOf("text", names));    // String[], 길이가 같아야 한다
    ps.executeUpdate();
}
```

- 배열 길이가 다르면 오류 없이 짧은 쪽이 `NULL` 로 채워짐 — 넣기 전에 길이를 비교
- MyBatis 에서는 배열용 `TypeHandler` 가 필요
