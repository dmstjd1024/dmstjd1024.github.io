---
title:  "ddl-auto: update가 처리하지 못하는 스키마 변경을 SQL로 자동 적용하기"
subtitle: "인덱스 교체·열 삭제·뷰·데이터 백필은 ddl-auto: update 로 되지 않는다. 여러 번 실행해도 안전한 SQL 과 시작 시 실행기, 접속 DB 확인을 함께 정리했다"
description: "인덱스 교체·열 삭제·뷰·데이터 백필은 ddl-auto: update 로 되지 않는다. 여러 번 실행해도 안전한 SQL 과 시작 시 실행기, 접속 DB 확인을 함께 정리했다"
categories:
  - Database
tags:
  - 스키마 마이그레이션
  - JPA
  - 멱등성
  - MySQL

date: 2026-07-30
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/postgresql_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/postgresql_card.png"
---
## 한 줄로

Hibernate 의 `ddl-auto: update` 는 테이블과 열을 **추가하는** 용도다. 인덱스 교체, 열 삭제, 뷰, 데이터 채우기는 따로 SQL 이 필요하다. 이 SQL 을 여러 번 실행해도 안전하게 쓰면 애플리케이션이 시작할 때마다 자동으로 적용할 수 있다.

새로 시작하는 프로젝트라면 Flyway 같은 마이그레이션 도구가 먼저다. [Spring Boot 문서](https://docs.spring.io/spring-boot/how-to/data-initialization.html)도 스키마 생성 방식은 하나만 쓰라고 권한다. 우리는 [Flyway 를 도입했다가 걷어낸 뒤](/Database/flyway를-도입하고-3주-만에-걷어낸-이야기.html)라서 이 방식을 골랐다.

## update 가 손으로 쓴 SQL 을 대신할 수 있나

자동화하기 전에 이것부터 확인했다. 손으로 적용하던 SQL 34개를 모두 대조했고, **`update` 로 대체할 수 있는 파일은 0개였다.**

<div class="diagram" role="img" aria-label="ddl-auto update 가 하는 일과 하지 않는 일">
{% include diagrams/ddl-auto--add-only.svg %}
</div>

| 작업 | ddl-auto: update | 별도 SQL |
|---|---|---|
| 새 테이블·열 추가 | 된다 | 불필요 |
| 열 타입·길이 변경 | 버전·방언에 따라 다르다 | 따로 검증 |
| ENUM 값 확장, nullable·DEFAULT 변경 | 안 된다 | 필요 |
| 인덱스 교체, 열 삭제 | 안 된다 | 필요 |
| 뷰 생성·갱신, 데이터 백필 | 안 된다 | 필요 |

그래서 둘을 같이 쓴다. local·dev·stg 는 `update` 와 SQL 자동 적용을 함께 쓰고, 운영은 `validate` 로 두고 사람이 적용한다.

## 여러 번 실행해도 안전한 SQL 로 쓴다

MySQL 의 [`ALTER TABLE`](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html) 에는 `ADD COLUMN IF NOT EXISTS` 가 없다. 쓰면 1064 문법 오류가 난다. 대신 `information_schema` 로 열이 있는지 보고 실행할 문장을 고른다. 아래는 MySQL 8.4 에서 두 번 연속 실행해 본 예시다.

```sql
SET @ddl = (
  SELECT IF(COUNT(*) = 0,
            'ALTER TABLE orders ADD COLUMN memo VARCHAR(100) NULL',
            'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'orders' AND column_name = 'memo'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
```

두 번째 실행은 `SELECT 1` 로 끝난다.

인덱스 교체도 같은 틀을 쓴다. 새 인덱스를 먼저 만들고 옛 인덱스를 지운다. 각각 `information_schema.statistics` 에 이름이 있는지로 가른다.

```sql
SET @ddl = (
  SELECT IF(COUNT(*) = 0,
            'ALTER TABLE orders ADD INDEX idx_orders_member_created (member_id, created_at)',
            'SELECT 1')
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'orders' AND index_name = 'idx_orders_member_created'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
-- 옛 인덱스는 COUNT(*) > 0 일 때 DROP INDEX 를 고르게 한다
```

데이터 백필은 **아직 채우지 않은 행만** 고르는 조건을 넣는다.

```sql
UPDATE orders o
JOIN members m ON m.id = o.member_id
SET o.grade = m.grade
WHERE o.grade IS NULL          -- 이미 채운 행과 사용자가 고친 값은 건너뛴다
  AND m.grade IS NOT NULL;
```

같은 MySQL 8.4 에서 두 번 돌리니 바뀐 행이 2건, 0건이었고, 미리 다른 값을 넣어 둔 행은 그대로였다. `NULL` 이 정상값인 열이라면 이 조건으로 "채웠음" 을 구분할 수 없다. `SET amount = amount * 1.1` 처럼 실행할 때마다 값이 달라지는 변경도 마찬가지다. 그런 작업은 이력을 남기는 도구로 한 번만 실행한다.

모든 파일이 이렇게 되어 있으면 어디까지 적용했는지 적어 두는 이력 테이블이 없어도 된다.

## 시작할 때 실행한다

`ApplicationRunner` 는 애플리케이션 컨텍스트가 준비된 뒤에 돈다. `ddl-auto` 는 그보다 앞서 EntityManagerFactory 를 만들 때 끝난다. 그래서 SQL 이 고칠 테이블이 먼저 존재한다.

아래는 구조를 줄인 예시다. 컴파일해서 돌려 본 코드는 아니다.

```java
@Component
@Profile({"local", "dev", "stg"})
@RequiredArgsConstructor
@Slf4j
public class ManualSqlRunner implements ApplicationRunner {

    private final DataSource dataSource;
    @Value("${app.manual-sql.expected-schema}")
    private String expectedSchema;

    @Override
    public void run(ApplicationArguments args) throws Exception {
        Resource[] files = new PathMatchingResourcePatternResolver()
            .getResources("classpath:db/manual/*.sql");
        Arrays.sort(files, Comparator.comparing(Resource::getFilename));

        List<String> failed = new ArrayList<>();
        for (Resource file : files) {
            // 파일 하나는 같은 커넥션에서 실행해야 SET @ddl 이 유지된다
            try (Connection conn = dataSource.getConnection()) {
                if (!expectedSchema.equals(conn.getCatalog())) {
                    throw new IllegalStateException("예상과 다른 스키마: " + conn.getCatalog());
                }
                ScriptUtils.executeSqlScript(conn, file);
            } catch (Exception e) {
                failed.add(file.getFilename());
                log.error("보완 SQL 실패: {}", file.getFilename(), e);
            }
        }
        log.info("보완 SQL {}/{} 적용, 실패 {}", files.length - failed.size(), files.length, failed);
    }
}
```

- **파일을 `;` 로 직접 자르지 않는다** — 주석과 여러 줄 문장은 `ScriptUtils` 가 처리한다
- **커넥션은 직접 닫는다** — [`ScriptUtils`](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/jdbc/datasource/init/ScriptUtils.html) 는 받은 커넥션을 닫지 않는다

### 여러 대가 동시에 뜨면 잠금이 필요하다

위 실행기는 **한 번에 한 대만 시작한다**고 가정한다. 존재 확인과 `ALTER` 는 한 동작이 아니다. 두 대가 동시에 뜨면 둘 다 "없음" 을 보고, 늦은 쪽이 중복 오류로 실패할 수 있다.

여러 대라면 실행기 전체를 MySQL 의 [`GET_LOCK`](https://dev.mysql.com/doc/refman/8.4/en/locking-functions.html) 으로 감싼다.

```sql
SELECT GET_LOCK('manual-sql', 60);   -- 1 이면 획득, 0 이면 60초 안에 못 얻음
-- 보완 SQL 전체 실행
SELECT RELEASE_LOCK('manual-sql');
```

이 잠금은 커넥션에 묶인다. 파일마다 커넥션을 새로 여는 위 예시라면 잠금용 커넥션을 하나 더 열어 끝까지 쥐고 있어야 한다. 다른 세션이 쥔 동안 대기 시간 0으로 부르면 0이 나오는 것까지 확인했고, 실행기에 붙여 두 대로 시험하지는 않았다.

## 파일 하나의 실패로 서버가 멈추지 않게 한다

`ApplicationRunner` 에서 예외가 나가면 애플리케이션 시작이 실패한다. 다른 초기화 코드에서 같은 일이 일어나 배포가 연달아 실패한 적이 있었다.

유니크 인덱스를 추가하는 SQL 이 특히 위험하다. 기존 데이터에 중복이 있으면 실패하도록 만든 파일이기 때문이다. 그래서 파일마다 예외를 잡고 다음 파일로 넘어간다. 원인을 고친 뒤 다시 시작하면 전체를 재실행해도 된다.

대신 "서버는 떴는데 스키마는 덜 바뀐" 상태가 생긴다. 시작 로그 끝에 성공 수와 실패한 파일 이름을 요약해 남긴다.

## 연결된 DB 가 맞는지 먼저 확인한다

실행기는 설정된 `DataSource` 로 DDL 을 그대로 보낸다. 접속 설정이 엉뚱한 DB 를 가리키면 거기에 적용된다. MySQL 의 DDL 은 [암묵적으로 커밋](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html)되어 롤백할 수 없다.

예시처럼 스키마 이름을 확인한 뒤 실행하는 단계는 선택이 아니라 전제다. 개발과 운영의 스키마 이름이 같다면 호스트까지 비교해야 한다.

다만 예시의 확인은 보완 SQL 만 막는다. `ddl-auto: update` 는 실행기보다 먼저 끝나므로, 접속 설정이 틀렸다면 Hibernate 는 이미 엉뚱한 DB 에 테이블과 열을 추가했을 수 있다. 이것까지 막으려면 EntityManagerFactory 를 만들기 전에 접속 DB 를 확인해야 한다.

## 남는 교훈

**자동화로 사라지는 확인 절차도 함께 적어 둔다.**

- 손으로 적용할 때는 유니크 인덱스가 실패하면 그 자리에서 중복 데이터를 확인했다. 자동화한 뒤에는 누군가 로그를 읽어야만 안다
- `update` 를 켜면 SQL 이 좀 줄 거라고 짐작했지만 34개를 대조하니 0개였다. 도구가 해 주는 범위는 실제 파일로 확인한다
