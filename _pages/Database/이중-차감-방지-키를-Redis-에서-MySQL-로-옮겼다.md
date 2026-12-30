---
title:  "중복 요청 방지 키를 Redis 대신 MySQL 트랜잭션에 저장하기"
subtitle: "Redis setIfAbsent 키는 DB 트랜잭션과 함께 커밋되지 않아 이중 차감이 남는다. 차감과 같은 트랜잭션에서 키를 INSERT 하고 중복이면 409 를 돌려준다"
description: "Redis setIfAbsent 키는 DB 트랜잭션과 함께 커밋되지 않아 이중 차감이 남는다. 차감과 같은 트랜잭션에서 키를 INSERT 하고 중복이면 409 를 돌려준다"

categories:
  - Database
tags:
  - 멱등성
  - 트랜잭션
  - Redis
  - MySQL

date: 2026-12-08
last_modified_at: 2026-12-30
---
## 한 줄로

같은 요청이 두 번 처리되지 않게 막는 멱등 키는 **막으려는 쓰기와 같은 DB 트랜잭션에 저장한다.** 키를 유니크 열에 INSERT 하고, 중복 키 오류가 나면 409 를 돌려준다. Redis `setIfAbsent` 는 간단하지만 DB 커밋과 따로 움직여서 막지 못하는 경우가 남는다.

크레딧을 직접 상쇄하는 API 에서 같은 요청으로 크레딧이 두 번 차감되는 결함을 고치며 정한 방식이다.

## 멱등 키란

멱등 키(idempotency key)는 클라이언트가 요청마다 붙여 보내는 고유값이다. 서버는 처음 받은 키만 처리한다. 네트워크가 끊겨 같은 요청을 다시 보내도 결과는 한 번만 반영된다.

그러려면 키 저장과 실제 처리가 함께 성공하고 함께 실패해야 한다.

## Redis setIfAbsent 로는 무엇이 남나

처음에는 Redis `setIfAbsent` 로 막았다. 키가 없을 때만 값을 쓰는 연산이라 두 번째 요청은 막힌다. 그런데 차감은 DB 트랜잭션 안에서, 키는 그 밖에서 저장된다. 두 가지가 남았다.

1. **커밋됐는데 실패로 판단할 수 있다** — DB 커밋 직후 연결이 끊기면 애플리케이션은 응답을 받지 못해 실패로 본다. 재시도를 허용하려고 Redis 키를 지우면, 이미 차감된 요청이 다시 통과한다
2. **키가 만료된다** — 24시간 뒤에 같은 키가 오면 막을 근거가 없다

만료 시간을 늘려도 첫 번째는 그대로다. 키를 저장한 곳과 차감을 저장한 곳이 다르기 때문이다.

## 키를 차감과 같은 트랜잭션에 넣는다

아래 코드는 구조를 보여 주는 예시다. 이름과 열은 실제와 다르고, SQL 만 MySQL 8.4 에서 실행해 봤다.

```sql
CREATE TABLE offset_request (
  request_key VARCHAR(64) NOT NULL PRIMARY KEY,
  created_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

```java
@Transactional
public void offset(String requestKey, long creditId, int amount) {
    try {
        jdbcTemplate.update(
            "INSERT INTO offset_request (request_key) VALUES (?)",
            requestKey.toLowerCase(Locale.ROOT));
    } catch (DuplicateKeyException e) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리한 요청입니다", e);
    }
    creditService.deduct(creditId, amount);   // 같은 트랜잭션에서 차감한다
}
```

- **커밋되면** 키와 차감이 함께 남는다
- **롤백되면** 키도 사라져 같은 키로 다시 시도할 수 있다
- 만료가 없다. 쌓이는 행은 따로 정리 기준을 정해야 한다

### 409 는 중복 키일 때만 낸다

[`DuplicateKeyException`](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/dao/DuplicateKeyException.html) 만 잡는다. 다른 DB 예외까지 409 로 바꾸면 처리되지 않은 요청이 "이미 처리됨"으로 보인다.

첫 요청이 아직 처리 중이면 두 번째 `INSERT` 는 바로 실패하지 않고 첫 요청의 커밋이나 롤백을 기다린다. `innodb_lock_wait_timeout` 을 넘기면 다른 예외가 난다. Spring Boot 3.5.16 과 MySQL 9.6 에서는 `CannotAcquireLockException` 이었다. 처리 여부가 정해지지 않은 상태이므로 409 가 아니라 **같은 키로 다시 시도하라**고 응답한다.

### 키는 소문자로 맞춰 저장한다

MySQL 8.4 의 기본 정렬 규칙은 대소문자를 구분하지 않는다. `abc-1` 을 넣고 `ABC-1` 을 넣으면 이렇게 막힌다.

```text
ERROR 1062 (23000): Duplicate entry 'ABC-1' for key 'offset_request.PRIMARY'
```

저장 전에 소문자로 바꾸면 정렬 규칙이 달라져도 판정이 흔들리지 않는다.

## 클라이언트와 약속해야 하는 것

키를 언제 새로 만들지는 클라이언트가 정한다. 서버만 고쳐서는 동작하지 않는다.

- 키는 UUID 로 만든다
- 같은 시도를 다시 보낼 때는 **같은 키**를 쓴다
- 새 작업을 시작할 때는 **새 키**를 만든다
- 409 를 받고 새 키로 자동 재전송하지 않는다. 서버가 막은 이중 차감을 클라이언트가 다시 만들게 된다
- **재전송에서 받은 409 는 실패로 표시하지 않는다.** 첫 요청은 커밋됐는데 응답만 잃은 경우다. 현재 잔액이나 처리 내역을 다시 조회해 화면에 보여 준다

## 테이블을 코드보다 먼저 배포한다

이 프로젝트는 `ddl-auto=validate` 라서 엔티티와 테이블이 맞지 않으면 서버가 뜨지 않는다. 그래서 테이블을 만드는 SQL 을 코드보다 먼저 적용했다.

## 실제 MySQL 테스트는 컨텍스트가 뜨기 전에 막는다

이 작업의 테스트는 실제 MySQL 에서 돈다. 여기서 위험한 구멍을 하나 찾았다. `@BeforeEach` 안의 assume(조건이 맞지 않으면 건너뛰기)은 `ddl-auto=create` 가 테이블을 지운 **뒤에** 실행된다. 접속 주소가 잘못되면 데이터가 있는 스키마가 지워진 다음에야 테스트를 건너뛴다.

실행 조건을 클래스 애노테이션으로 옮겼다. 로컬 호스트이고 스키마 이름에 `test` 가 들어갈 때만 Spring 컨텍스트가 뜬다.

## 결과

함께 고친 다른 결함들과 합쳐 테스트 1777개가 통과했고(23개는 건너뜀), 개발 서버에 배포했다.

## 남는 교훈

**중복을 막는 기록은 중복되면 안 되는 데이터 옆에 둔다.**

- 저장소가 둘이면 한쪽만 성공하는 순간이 반드시 생긴다
- 커밋은 됐는데 응답만 잃는 경우를 설계할 때 꼭 따져 본다
- 외부 API 호출처럼 DB 트랜잭션에 묶을 수 없는 작업은 이 방법만으로 막을 수 없다
