---
title:  "JPA 순번 조회에 비관적 잠금을 걸어 번호 중복 발급 막기"
subtitle: "순번 행을 잠그지 않고 읽으면 두 트랜잭션이 같은 번호를 받는다. PESSIMISTIC_WRITE 로 같은 행을 잠그고, DB 를 함께 쓰는 다른 서비스도 같은 잠금을 쓰는지 확인한다"
description: "순번 행을 잠그지 않고 읽으면 두 트랜잭션이 같은 번호를 받는다. PESSIMISTIC_WRITE 로 같은 행을 잠그고, DB 를 함께 쓰는 다른 서비스도 같은 잠금을 쓰는지 확인한다"

categories:
  - Database
tags:
  - 동시성 제어
  - JPA
  - 트랜잭션
  - MySQL

date: 2026-12-15
last_modified_at: 2026-12-30
---
## 한 줄로

순번 테이블에서 값을 읽고 1을 더해 저장하는 코드는 **읽을 때 행을 잠가야 한다.** JPA 라면 조회 메서드에 `@Lock(LockModeType.PESSIMISTIC_WRITE)` 를 붙인다. DB 를 여러 서비스가 함께 쓴다면 한쪽만 잠가서는 소용이 없다. 같은 행을 읽고 고치는 모든 경로가 같은 잠금을 써야 한다.

내 경우는 두 서비스 중 한쪽만 잠그고 있었다.

## 문제: 두 요청이 같은 주문번호를 받을 수 있었다

- 서비스 두 개가 DB 하나를 같이 쓴다
- 주문번호는 순번 테이블의 현재 값을 읽어 만들고, 값을 1 늘려 저장한다
- 한 서비스는 순번 행을 `PESSIMISTIC_WRITE` 로 잠그고 읽었다
- 다른 서비스는 같은 행을 잠금 없이 읽었다

잠그는 서비스의 요청끼리만 동시에 실행되면 안전하다. 잠그지 않는 쪽이 끼면 그쪽은 기다리지 않고 옛 값을 읽는다. 그래서 같은 번호가 두 번 나올 수 있다. 한쪽 코드만 봐서는 이 구멍이 보이지 않는다.

## 잠그지 않으면 어떻게 겹치나

아래는 이 글을 위해 만든 예시다. MySQL 8.4 컨테이너에서 세션 두 개를 겹쳐 실행했다.

```sql
CREATE TABLE sequence_number (type VARCHAR(20) PRIMARY KEY, value INT NOT NULL);
INSERT INTO sequence_number VALUES ('ORDER', 1);

-- 두 세션이 각각 실행한다
START TRANSACTION;
SELECT value INTO @v FROM sequence_number WHERE type = 'ORDER';            -- 잠금 없음
SELECT SLEEP(1);
UPDATE sequence_number SET value = @v + 1 WHERE type = 'ORDER';
COMMIT;
SELECT @v AS issued;
```

`SELECT` 끝에 `FOR UPDATE` 를 붙였을 때만 결과가 갈린다.

| 조회 방식 | 세션 1이 받은 번호 | 세션 2가 받은 번호 |
|---|---|---|
| `SELECT value ...` | 1 | **1** |
| `SELECT value ... FOR UPDATE` | 1 | 2 |

[MySQL 매뉴얼](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)도 카운터를 예로 들어, 일반 조회나 공유 잠금으로 현재 값을 읽지 말라고 적는다. 두 사용자가 같은 값을 볼 수 있기 때문이다. 공유 잠금(`FOR SHARE`)은 둘 다 값을 고치려 할 때 교착 상태가 된다.

## 어떻게 고쳤나

잠그지 않던 서비스의 순번 조회에도 같은 잠금을 걸고, 번호 발급을 `REQUIRES_NEW` 트랜잭션으로 분리했다. 형태는 다음과 같다. 클래스 이름은 예시로 바꿨다.

```java
public interface SequenceNumberRepository extends JpaRepository<SequenceNumber, Long> {

    // MySQL 에서는 SELECT ... FOR UPDATE 로 나간다
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<SequenceNumber> findByType(String type);
}

@Service
@RequiredArgsConstructor
public class OrderNumberService {

    private final SequenceNumberRepository repository;

    // 번호 발급만 따로 커밋해 잠금을 짧게 잡는다
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public long next(String type) {
        SequenceNumber sequence = repository.findByType(type).orElseThrow();
        return sequence.issueNext();   // 현재 값을 돌려주고 1 늘린다
    }
}
```

`@Lock` 을 조회 메서드에 붙이는 방법은 [Spring Data JPA 문서](https://docs.spring.io/spring-data/jpa/reference/jpa/locking.html)에 있다.

### REQUIRES_NEW 를 쓸 때 따라오는 것

`REQUIRES_NEW` 는 바깥 트랜잭션과 별개로 커밋한다. 안쪽 트랜잭션이 끝나면 잠금도 바로 풀린다. 대신 두 가지를 감수한다.

- **번호가 빌 수 있다** — 바깥 주문이 롤백돼도 발급한 번호는 이미 커밋됐다. 빈 번호가 있으면 안 되는 업무라면 쓰지 않는다
- **커넥션을 하나 더 쓴다** — [Spring 문서](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)는 풀이 부족하면 교착 상태까지 갈 수 있다고 경고한다. 풀 크기가 동시 스레드 수보다 최소 1은 커야 한다

## 테스트는 수정 전 코드에서 먼저 실패해야 한다

동시성 테스트는 우연히 통과하기 쉽다. 그래서 새 테스트를 수정 전 코드에도 돌렸다.

| 대상 | 결과 |
|---|---|
| 새 동시성 테스트, 수정 전 코드 | 4개 중 3개 실패 |
| 새 동시성 테스트, 수정 후 코드 | 4개 모두 통과 |
| 실제 MySQL 테스트를 포함한 전체 | 2254개, 실패 0건 |

4개 중 수정 전에도 통과한 1개가 무엇을 검사했는지는 기록에 남아 있지 않다.

테스트의 골격은 이렇다. 실제 테스트가 아니라 설명용으로 새로 쓴 것이다.

```java
@Test
void 동시에_발급해도_번호가_겹치지_않는다() throws Exception {
    List<Long> issued = issueConcurrently(2, () -> service.next("ORDER"));
    assertThat(issued).doesNotHaveDuplicates();
}

private List<Long> issueConcurrently(int threads, Callable<Long> issue) throws Exception {
    ExecutorService pool = Executors.newFixedThreadPool(threads);
    CyclicBarrier start = new CyclicBarrier(threads);   // 모두 모인 뒤 한꺼번에 출발한다
    try {
        List<Future<Long>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit(() -> { start.await(); return issue.call(); }));
        }
        List<Long> issued = new ArrayList<>();
        for (Future<Long> future : futures) {
            issued.add(future.get(10, TimeUnit.SECONDS));
        }
        return issued;
    } finally {
        pool.shutdownNow();
    }
}
```

테스트 메서드에는 `@Transactional` 을 붙이지 않는다. 준비한 순번 행이 커밋되지 않아 다른 스레드에서 보이지 않기 때문이다. H2 에서 5번씩 돌려 보니 잠금이 없는 조회는 5번 모두 두 스레드가 1을 받았고, 잠금을 건 조회는 5번 모두 1과 2를 받았다. MySQL 의 잠금 동작까지 확인하려면 실제 MySQL 에 붙여 돌린다.

수정 전에 실패했으므로 원래 테스트가 구멍을 재현한다고 볼 수 있다. 여기까지가 확인한 범위다. 운영에서 중복 번호가 실제로 나왔다는 기록은 없다.

## 남는 교훈

**공유 DB 의 동시성은 서비스 하나만 보고 판단할 수 없다.**

- 잠금은 모두가 지킬 때만 동작한다. 잠그지 않고 읽는 경로 하나가 나머지의 잠금을 무력하게 만든다
- 테이블 이름으로 모든 서비스의 코드를 검색해, 읽고 고치는 경로를 나란히 놓고 비교한다
- 같은 작업에서 수량 차감도 대조했다. 그쪽은 두 서비스가 같은 부모 행을 먼저 잠그고 있어 안전했다
