---
title:  "readOnly 트랜잭션의 쓰기 SQL을 감지하는 테스트 만들기"
subtitle: "읽기 전용 트랜잭션의 쓰기 SQL 을 DataSource 프록시로 잡는다. JPA 변경 감지는 SQL 이 나가지 않아 이 방법으로 안 잡히므로 따로 확인한다"
description: "읽기 전용 트랜잭션의 쓰기 SQL 을 DataSource 프록시로 잡는다. JPA 변경 감지는 SQL 이 나가지 않아 이 방법으로 안 잡히므로 따로 확인한다"
categories:
  - Spring
tags:
  - 트랜잭션
  - 회귀 테스트

date: 2026-06-01
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
---
## 먼저 실패한 시도 — readOnly=true를 붙였다 떼기

2026-05-29 에 조회 성능을 개선하면서 읽기 전용 서비스 메서드에 `readOnly = true` 를 붙였다.

- 대상 — 그중 `getCutOffIoList`·`getFinalIoList` 두 메서드
- 충돌 — 이 메서드들이 내부적으로 호출하는 `updateStepAndSubStepOnly`가 쓰기 트랜잭션
- 결과 — 같은 날 두 메서드의 `readOnly = true`를 도로 제거하는 커밋

"조회 메서드니까 readOnly를 붙이면 되겠지"가 통하지 않았던 것이다.

<div class="diagram" role="img" aria-label="애노테이션으로 막는 방식과 테스트로 감시하는 방식의 차이">
{% include diagrams/readonly--guardrail.svg %}
</div>

- 실태: 조회 메서드 안에서 상태를 갱신하는 GET-in-write 패턴이 여러 곳 잔존
- 애노테이션 하나로 걷어낼 수 있는 범위 밖

- 해당 메서드에는 구조 설명 + TODO 주석 잔류
- 내용 — Read Replica 도입 시 별도 엔드포인트 분리가 선행돼야 함

즉 문제는 두 층:

1. 조회 경로에 write 혼입 (개별 수정 대상)
2. 혼입 여부를 **자동으로 알 방법 부재** (구조적 문제)

## 가드레일을 만들었다

- 6월 1일, 두 번째 시도에서 `ReadOnlyTxGuardConfig` 추가 (약 200줄)
- 목적 — readOnly 트랜잭션 안에서 write SQL 실행 시 테스트 실패

동작 방식:

- `BeanPostProcessor`로 `DataSource` 빈을 가로채 **JDK 동적 프록시**로 래핑
- Statement 실행 직전 `TransactionSynchronizationManager.isCurrentTransactionReadOnly()` 확인
- readOnly인데 SQL이 INSERT / UPDATE / DELETE / MERGE 중 하나면 `AssertionError`

### 줄여서 만든 전체 코드

원본이 아니라 이 글을 위해 줄인 예시다. Spring Boot 3.3.5 와 H2 에서 돌려 봤다. import 는 뺐다.

```java
@TestConfiguration
public class ReadOnlyTxGuardConfig {

    private static final Pattern NOISE = Pattern.compile("'(?:[^']|'')*'|--[^\\n]*|/\\*.*?\\*/", Pattern.DOTALL);
    private static final Pattern WRITE = Pattern.compile(
            "^\\s*(insert|update|delete|merge)\\b|^\\s*with\\b.*\\b(insert\\s+into|update\\s+\\S+\\s+set|delete\\s+from|merge\\s+into)\\b",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    @Bean
    static BeanPostProcessor readOnlyTxGuard() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                return bean instanceof DataSource ds ? wrap(DataSource.class, ds, null) : bean;
            }
        };
    }

    // DataSource -> Connection -> Statement 를 차례로 감싼다. preparedSql 은 prepareStatement 때 받은 SQL
    private static <T> T wrap(Class<T> type, T target, String preparedSql) {
        return type.cast(Proxy.newProxyInstance(target.getClass().getClassLoader(), interfacesOf(type, target), (proxy, method, args) -> {
            // 프록시끼리 비교되게 한다. 빠지면 @Sql 이 "다른 DataSource" 라며 실패한다
            if (method.getName().equals("equals") && args != null && args.length == 1) return proxy == args[0];
            if (method.getName().equals("hashCode") && args == null) return System.identityHashCode(proxy);

            String firstSql = args != null && args.length > 0 && args[0] instanceof String s ? s : null;
            if (target instanceof Statement && (method.getName().startsWith("execute") || method.getName().equals("addBatch"))) {
                check(firstSql != null ? firstSql : preparedSql);
            }
            Object result;
            try {
                result = method.invoke(target, args);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            }
            if (method.getName().equals("unwrap") || method.getName().equals("getConnection") && target instanceof Statement) return result;
            if (result instanceof Connection c) return wrap(Connection.class, c, null);
            if (result instanceof CallableStatement s) return wrap(CallableStatement.class, s, firstSql);
            if (result instanceof PreparedStatement s) return wrap(PreparedStatement.class, s, firstSql);
            if (result instanceof Statement s) return wrap(Statement.class, s, null);
            return result;
        }));
    }

    // 원본이 구현한 인터페이스를 모두 넘긴다. 연결 풀의 Closeable 이 빠지지 않게 한다
    private static Class<?>[] interfacesOf(Class<?> type, Object target) {
        Set<Class<?>> found = new LinkedHashSet<>(Set.of(type));
        for (Class<?> c = target.getClass(); c != null; c = c.getSuperclass()) {
            found.addAll(List.of(c.getInterfaces()));
        }
        return found.toArray(new Class<?>[0]);
    }

    private static void check(String sql) {
        if (sql != null && TransactionSynchronizationManager.isCurrentTransactionReadOnly() && isWriteStatement(sql)) {
            throw new AssertionError("readOnly 트랜잭션에서 쓰기 SQL 실행: " + sql);
        }
    }

    static boolean isWriteStatement(String sql) {
        return WRITE.matcher(NOISE.matcher(sql).replaceAll(" ")).find();
    }
}
```

막히기 쉬운 곳은 다섯 군데다. 뒤의 둘은 실제로 겪었다.

- **SQL 이 넘어오는 시점** — `PreparedStatement` 는 `prepareStatement(sql)` 때 SQL 을 받고, 실행할 때는 인자가 없음. 그래서 감쌀 때 `preparedSql` 로 들고 있다가 실행 시점에 꺼냄
- **쓰기 판정** — 첫 단어만 보면 `/* 주석 */ UPDATE` 와 `WITH ... INSERT` 를 놓침. 주석과 문자열 리터럴을 지운 뒤 판정. `SELECT ... FOR UPDATE` 는 쓰기로 보지 않음
- **예외 풀기** — `InvocationTargetException` 을 그대로 던지면 원래 `SQLException` 이 가려져 Spring 의 예외 변환이 깨짐
- **인터페이스 누락** — 처음에는 `DataSource` 하나만 가진 프록시를 만들었다. HikariCP 의 `Closeable` 이 빠져 컨텍스트를 닫을 때 `ClassCastException` 이 날 수 있다는 리뷰를 받고, 원본의 인터페이스를 모두 모으도록 고쳤다
- **`equals`** — 프록시가 `equals` 를 원본에 넘기면 자기 자신과 비교해도 `false` 다. `@Sql` 은 테스트의 `DataSource` 와 트랜잭션 매니저의 `DataSource` 가 같은지 이 비교로 확인하므로 실패한다

### 이 가드가 놓치는 것: JPA 변경 감지

**읽기 전용 트랜잭션에서 엔티티를 고치면 UPDATE 가 아예 나가지 않는다.** Spring 은 읽기 전용 JPA 트랜잭션을 열 때 Hibernate 의 자동 flush 를 끄고 세션을 읽기 전용으로 둔다. SQL 이 없으니 가드는 통과하고, 변경만 조용히 사라진다. 조회 메서드 안에서 상태를 갱신하는 코드가 바로 이 경우일 수 있다.

위 가드를 붙이고 `readOnly = true` 트랜잭션에서 하나씩 돌린 결과다(Spring Boot 3.3.5, H2).

| 한 일 | 가드 | DB 에 남은 값 |
|---|---|---|
| `JdbcTemplate` UPDATE·DELETE | **잡음** | 그대로 |
| JPQL 벌크 UPDATE | **잡음** | 그대로 |
| 조회한 엔티티의 필드 변경 | 못 잡음 | 그대로. 변경이 사라짐 |
| 필드 변경 뒤 `em.flush()` | 못 잡음 | 그대로. 변경이 사라짐 |
| 새 엔티티 `em.persist()` — ID 를 직접 넣음, 시퀀스 | 못 잡음 | 저장되지 않음 |
| 새 엔티티 `em.persist()` — `IDENTITY` | **잡음** | 그대로 |

`IDENTITY` 는 ID 를 DB 에서 받아야 해서 `persist` 하는 순간 INSERT 가 나간다. 가드를 빼고 돌리면 읽기 전용 트랜잭션인데도 **행이 실제로 저장됐다.** H2 결과다. 읽기 전용 커넥션의 쓰기를 거부하는 DB 나 드라이버라면 그 전에 예외가 난다.

"못 잡음"인 줄은 거꾸로 확인한다. 조회 메서드를 **쓰기 가능한 트랜잭션으로 감싸** 부르면 안쪽의 `readOnly = true` 는 바깥 트랜잭션에 합류하고, 숨어 있던 UPDATE 가 실제로 나간다. Hibernate 통계로 그 수를 센다.

```java
// spring.jpa.properties.hibernate.generate_statistics=true
@Test
void 조회가_엔티티를_바꾸지_않는다() {
    var stats = emf.unwrap(SessionFactory.class).getStatistics();
    stats.clear();
    new TransactionTemplate(txManager).executeWithoutResult(s -> queryService.view(1L));
    assertThat(stats.getEntityUpdateCount() + stats.getEntityInsertCount() + stats.getEntityDeleteCount()).isZero();
}
```

필드를 바꾸는 조회 메서드로 시험하니 그냥 부를 때는 갱신 수가 0, 감싸서 부를 때는 1이었다.

그 밖에 프로시저 호출(`CALL`)과 쓰기를 하는 함수는 SQL 문자열로 구분할 수 없다. MySQL 구문 중에는 `REPLACE INTO`, `TRUNCATE`, `#` 주석 뒤의 쓰기, 별칭을 쓴 `WITH ... UPDATE t a SET` 도 위 정규식이 놓친다. `HikariDataSource` 같은 구체 클래스로 빈을 주입받는 코드는 인터페이스 프록시로 바뀌면 주입에 실패한다.

### 가드가 실제로 실패시키는지 확인하는 테스트

장치를 붙였으면 일부러 써 보고 실패하는지부터 본다. 가드는 기존 테스트가 상속하는 공통 상위 클래스에 붙이고, 확인 테스트도 그 클래스를 상속한다.

```java
@SpringBootTest
@Import(ReadOnlyTxGuardConfig.class)
abstract class IntegrationTestBase {}

// 여기에는 @Import 를 달지 않는다. 달면 상위 클래스에서 가드가 빠져도 통과한다
class ReadOnlyTxGuardTest extends IntegrationTestBase {

    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager txManager;

    @BeforeEach
    void table() {
        jdbc.execute("create table if not exists step(id int, name varchar(20))");
    }

    @Test
    void readOnly_에서_쓰면_실패한다() {
        var tx = new TransactionTemplate(txManager);
        tx.setReadOnly(true);
        assertThatThrownBy(() -> tx.executeWithoutResult(
                s -> jdbc.update("update step set name = ? where id = ?", "a", 1)))
                .isInstanceOf(AssertionError.class);
    }
}
```

상위 클래스에서 `@Import` 를 빼니 이 테스트가 실패했다. 확인 테스트에 `@Import` 를 직접 달았을 때는 상위 클래스에 가드가 없어도 통과했다. 상위 클래스가 여럿이면 확인 테스트도 클래스마다 하나씩 둔다.

일반 `DELETE`, 읽기, 쓰기 트랜잭션의 INSERT 도 따로 돌렸다. 가드는 `DELETE` 를 막았고 나머지 둘은 통과시켰다.

## 설계에서 신경 쓴 것

**테스트 전용**

- `@TestConfiguration` 선언 → 프로덕션 컨텍스트 미적재
- 이유 — 운영 트래픽에 SQL 문자열 검사를 끼워 넣는 건 비용도 위험도 큼

**선택적 활성화**

- 전역 적용 아님. `@Import(ReadOnlyTxGuardConfig.class)`를 붙인 클래스와 그 하위 테스트에서만 활성화
- 이유 — GET-in-write 패턴 잔존 상태라 전부 켜면 기존 테스트 대량 실패
- 방식 — 정리된 영역부터 하나씩 확대

**선택적 활성화의 대가는 꺼져 있어도 아무도 모른다는 것이었다.** 실제로는 이렇게 흘러갔다.

| 날짜 | 한 일 | 상태 |
|---|---|---|
| 6월 1일 | 설정 클래스 추가 | `@Import` 한 곳이 없어 **어떤 테스트에서도 켜지지 않음** |
| 같은 날 | 리뷰 지적을 받아 H2·MySQL 테스트의 공통 상위 클래스에 `@Import` 추가 | 두 환경에서 켜짐 |
| 6월 10일 | API 응답을 개선하다 대시보드 조회 경로의 쓰기를 분리 | 가드 설정은 그대로 |
| 6월 15일 | `@Sql` 의 `DataSource` 비교와 충돌해 H2 쪽에서 제거 | MySQL 쪽에만 남음 |

6월 10일 건도 같은 유형이다. 대시보드의 배출원 조회가 `lcaStepService.updateStepOnly` 를 부수효과로 불러, 열 때마다 쓰기 트랜잭션이 생겼다. 조회 전용 메서드 `getGwpTotalForView` 를 만들고 계산만 공통화했다.

6월 15일의 충돌을 위 예시로 재현해 보니 원인은 `equals` 였다. 두 줄을 빼고 `@Sql` 테스트를 돌리면 `the configured DataSource ... is not the one associated with transaction manager` 로 실패하고, 넣으면 통과했다. 당시에는 원인을 좁히지 않고 가드를 뺐다. 앞 절처럼 기존 테스트의 상위 클래스를 상속한 확인 테스트를 가드와 같은 커밋에 넣었다면 첫 줄의 상태는 생기지 않았다.

**기존 래핑과 공존**

- 이 프로젝트의 `DataSource`는 이미 P6Spy(SQL 로깅)·HikariCP(커넥션 풀)로 다중 래핑 상태
- JDK 동적 프록시로 인터페이스 레벨에서 감싸면 두 계층의 구현 클래스에 기대지 않는다. 대신 원본의 인터페이스를 빠짐없이 넘겨야 한다

## 왜 SQL 레벨인가

readOnly 위반 감지 후보 — JPA 레벨 dirty checking 감시, AOP로 서비스 메서드 검사 등.

SQL 레벨을 택한 건 **이 DataSource를 쓰는 경로의 공통 관문이기 때문**이다.

- native query, QueryDSL 벌크 연산, JdbcTemplate 직접 호출 — SQL 이 나가는 경로는 모두 `Statement` 를 통과
- 상위 계층 감지 시 우회로 발생

| 감지 위치 | 잡히는 범위 | 우회 가능성 |
|---|---|---|
| 서비스 메서드 AOP | 애노테이션 붙은 호출 | 내부 호출·native 우회 |
| JPA dirty checking | 엔티티 변경 | 벌크·native 우회 |
| Statement 실행 직전 | 래핑된 DataSource를 통과하는 SQL | **flush 되지 않아 SQL 이 없는 JPA 변경**·SQL 분류가 놓치는 구문·별도 DataSource |

## 남는 교훈

- 이 작업의 핵심: 같은 문제를 두 번 다르게 처리

- 1차 시도(5월 29일) — `readOnly = true`를 붙여 "선언". 되돌려짐
- 2차 시도 — 위반을 **검출**하는 쪽으로 방향 전환

`readOnly = true`는 트랜잭션 매니저·드라이버가 참고하는 힌트이며, 그 자체로 모든 쓰기를 차단하지는 않는다. 기존 쓰기 경로에 붙이면 환경에 따라 오류가 나거나 쓰기가 반영되지 않을 수 있다. 검출 장치는 반대다 — 지키지 않는 곳이 어디인지 먼저 알려주고, 정리된 영역부터 규약을 확대할 수 있게 해준다.

- "조회 API가 write를 유발한다" — 코드 정독으로 알아내기 어려운 종류
- 호출 체인 서너 단계 아래의 부수효과는 육안 식별 불가
- 노출 조건: SQL 이 나가는 쓰기는 가드로, 나가지 않는 엔티티 변경은 쓰기 트랜잭션으로 감싼 테스트로 잡는다
