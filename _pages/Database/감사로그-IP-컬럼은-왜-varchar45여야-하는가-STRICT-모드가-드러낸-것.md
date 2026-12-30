---
title:  "MySQL STRICT 모드의 감사 로그 IPv6 저장 오류 대응"
subtitle: "IP 컬럼이 varchar(16)이면 긴 IPv6 주소가 잘리거나 ERROR 1406 으로 실패한다. 길이는 45로 잡고, 넣기 전에 신뢰하는 프록시가 붙인 주소만 골라 검증한다"
description: "IP 컬럼이 varchar(16)이면 긴 IPv6 주소가 잘리거나 ERROR 1406 으로 실패한다. 길이는 45로 잡고, 넣기 전에 신뢰하는 프록시가 붙인 주소만 골라 검증한다"
categories:
  - Database
tags:
  - MySQL
  - 스키마 마이그레이션
  - 입력 검증

date: 2026-09-15
last_modified_at: 2026-12-30
---
## 한 줄로

IP 주소를 문자열로 저장하는 컬럼은 `varchar(45)` 로 잡는다. IPv6 는 16진수 표기로 최대 39자이고, IPv4 를 섞은 표기까지 넣으면 최대 45자다. `varchar(16)` 이면 MySQL 의 STRICT 모드가 꺼진 환경에서는 조용히 잘리고, 켜진 환경에서는 `ERROR 1406` 으로 실패한다.

감사 로그의 IP 컬럼을 고치며 정리한 것은 셋이다.

- 컬럼은 45로 넓힌다
- 환경마다 `sql_mode` 를 맞추고, 연결이 새로 맺어진 뒤 확인한다
- 길이를 맞춰도 틀린 IP 는 막지 못한다. 신뢰하는 프록시가 붙인 주소만 쓴다

## STRICT 모드란?

MySQL의 `sql_mode` 설정값 중 하나다(`STRICT_TRANS_TABLES`). 트랜잭션 테이블에 잘못된 값이 들어올 때 어떻게 할지를 정한다.

- **꺼져 있으면**: `varchar(16)` 컬럼에 39자를 넣으면 앞 16자만 저장하고 warning 하나 남긴 뒤 INSERT는 성공한다. 애플리케이션 입장에서는 아무 일도 없었던 것처럼 보인다.
- **켜져 있으면**: 같은 INSERT가 `ERROR 1406`으로 실패한다.

즉 STRICT 모드 도입은 새 검증 규칙을 추가하는 일이 아니라, **이미 일어나고 있던 데이터 손실을 눈에 보이게 만드는 일**이다.

## 로컬에서만 에러가 나면 sql_mode부터 비교한다

MySQL 8 의 기본값에는 STRICT 가 들어 있다. 로컬을 기본 설정의 컨테이너로 띄우고 배포 환경의 파라미터에서 STRICT 가 빠져 있으면, 로컬에서 에러로 잡히는 값이 배포 환경에서는 조용히 잘린다. 내가 이 문제를 늦게 발견한 구조적 원인도 환경마다 값이 다른 것이었다.

환경마다 이 한 줄을 돌려 비교한다.

```sql
SELECT @@GLOBAL.sql_mode, @@SESSION.sql_mode;
```

`sql_mode` 는 재시작 없이 바꿀 수 있다. 하지만 [MySQL 문서](https://dev.mysql.com/doc/refman/8.4/en/sql-mode.html)가 적듯 GLOBAL 값은 **그 뒤에 새로 접속한 클라이언트부터** 적용된다. MySQL 8.4 컨테이너에서 연결 하나를 열어 둔 채 GLOBAL 을 바꿔 보니, 그 연결의 두 값이 갈라졌다.

```text
@@GLOBAL.sql_mode                            @@SESSION.sql_mode
STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION   NO_ENGINE_SUBSTITUTION
```

커넥션 풀이 들고 있는 연결도 마찬가지다. 풀의 연결이 새로 맺어지거나 애플리케이션을 다시 띄운 뒤에야 전체에 적용된다. 확인도 DB 클라이언트가 아니라 애플리케이션이 쓰는 연결에서 한다.

### AWS RDS·Aurora 에서 적용하고 되돌리기

파라미터 그룹에서 바꾼다. 기본 파라미터 그룹은 수정할 수 없어서, 쓰고 있다면 새 그룹을 만들어 붙인다. `sql_mode` 값만 바꿀 때와 달리 **그룹을 교체하면 재부팅이 필요하다.** 값에 쉼표가 들어가므로 JSON 으로 넘긴다.

```bash
# 적용: STRICT 를 넣는다
aws rds modify-db-parameter-group \
  --db-parameter-group-name <파라미터그룹> \
  --parameters '[{"ParameterName":"sql_mode","ParameterValue":"STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION","ApplyMethod":"immediate"}]'
```

```bash
# 되돌리기: STRICT 를 뺀 값으로 다시 넣는다
aws rds modify-db-parameter-group \
  --db-parameter-group-name <파라미터그룹> \
  --parameters '[{"ParameterName":"sql_mode","ParameterValue":"NO_ENGINE_SUBSTITUTION","ApplyMethod":"immediate"}]'
```

두 명령 모두 값 전체를 덮어쓴다. 기존 값에 다른 모드가 있으면 함께 적어야 빠지지 않는다.

## 켜기 전에 어떤 컬럼이 걸릴지 조사한다

STRICT 를 켜면 지금까지 잘리던 자리가 전부 에러가 된다. 그래서 varchar 컬럼 305개를 엔티티 매핑과 교차해 훑었다.

| 방어선 | 개수 | STRICT에서 |
|---|---|---|
| `@Size` 있음 | 168 | 요청 검증이 실행되면 DB 도달 전 거부 가능 |
| `@Size` 없음 | 105 | DB 제약 위반 가능. 응답 영향은 처리 경로에 따름 |
| 엔티티 매핑 없음 | 32 | Bean Validation 없음 |

`@Size`는 Bean Validation 어노테이션(값의 길이 제약을 선언하는 표시)이다. 다만 표시만 붙인다고 요청이 자동으로 400이 되는 것은 아니다. `@Valid` 등으로 요청 검증이 실제 실행되고 그 예외를 400으로 처리하는 경로여야 한다.

여기서 우선순위를 고르는 기준이 중요하다. 처음에는 "컬럼 폭과 실제 값의 최대 길이 차이"만 보고 안전하다고 판단했는데, 그 기준이 틀렸다. **지금까지 들어온 값이 아니라 앞으로 들어올 수 있는 값의 최대 길이로 봐야 한다.** 날짜 10자처럼 형식이 정해진 값은 여유가 0이어도 위험이 낮다. IP 컬럼은 지금 짧은 값만 있어도 16자를 넘는 IPv6 주소가 들어오면 넘친다. `0:0:0:0:0:0:0:1` 은 15자라 `varchar(16)` 에 들어가므로, 로컬 주소로만 시험하면 문제가 보이지 않는다.

## 고친 것: 컬럼은 45로, 넘치는 값은 잘라서 넣는다

```sql
-- 예시 이름이다
ALTER TABLE access_audit MODIFY ip_address VARCHAR(45);
```

`MODIFY` 는 컬럼 정의 전체를 다시 쓴다. 원래 `NOT NULL` 이나 `DEFAULT` 가 있었다면 같이 적는다. 개발 DB 를 먼저 넓히고 운영 DB 도 넓힌 뒤, 마지막에 운영의 STRICT 를 켰다.

애플리케이션에는 길이 상수 45 를 두고, 넘치는 값은 **예외 대신 잘라서** 넣게 했다. 일반적으로는 예외를 던지고 막는 쪽이 맞지만 여기서는 반대로 갔다. 감사 기록을 요청 처리가 **끝난 뒤**의 훅(Spring 의 `afterCompletion`)에서 남기면, 거기서 난 예외는 사용자 요청에 영향을 주지 않고 **감사 기록만 사라지게 한다.** 길이 하나 때문에 기록을 통째로 잃는 것보다는 잘린 값이라도 남는 쪽을 골랐다.

## 길이를 맞춰도 위조된 IP는 막지 못한다

자르기는 길이 초과 오류만 피한다. `X-Forwarded-For` 는 클라이언트도 보낼 수 있는 헤더라, 그대로 저장하면 아무 값이나 감사 기록에 남길 수 있다. 저장하기 전에 볼 것은 셋이다.

1. **요청을 보낸 상대가 신뢰하는 프록시인지 먼저 본다.** 아니면 헤더를 무시하고 소켓의 원격 주소를 쓴다
2. **헤더는 오른쪽에서 왼쪽으로 읽는다.** 프록시는 자기가 본 주소를 오른쪽에 덧붙인다. 신뢰하는 프록시 주소를 건너뛰고 처음 만나는 주소가 클라이언트다. 왼쪽 끝 값은 클라이언트가 지어낸 것일 수 있다
3. **고른 값이 IP 주소인지 파싱한다.** 파싱에 성공한 표준 표기는 45자를 넘지 않는다

직접 짜기 전에 서버의 기능부터 본다. Spring Boot 3.x~4.1 에서 내장 Tomcat 을 쓰면 아래 설정으로 [RemoteIpValve](https://tomcat.apache.org/tomcat-10.1-doc/config/valve.html) 가 1번과 2번을 처리한다. 코드는 `request.getRemoteAddr()` 를 읽고 3번만 확인하면 된다.

```yaml
server:
  forward-headers-strategy: native
```

이 설정의 전제는 애플리케이션에 프록시를 거쳐서만 닿을 수 있다는 것이다. 그것만으로 부족한 경우가 있다. Tomcat 은 기본으로 사설 대역 전체를 신뢰하는 프록시로 본다. 사설망의 클라이언트가 프록시를 거쳐 들어오면, 프록시가 덧붙인 그 클라이언트의 주소까지 건너뛰고 클라이언트가 지어낸 왼쪽 값을 고른다. 사설망에서 오는 요청이 있다면 `server.tomcat.remoteip.internal-proxies` 를 실제 프록시 주소로 좁힌다. 3.x 에서는 정규식으로 적고, 4.0 부터는 `10.0.1.0/24` 같은 CIDR 목록도 받는다.

위의 `server.forward-headers-strategy` 는 Spring Boot 4.1 까지의 이름이다. [4.2 부터는](https://docs.spring.io/spring-boot/4.2/how-to/webserver.html) `server.request.header.forwarded.strategy: web-server` 로 적는다.

3번은 Java 22 이상이면 [`InetAddress.ofLiteral`](https://docs.oracle.com/en/java/javase/22/docs/api/java.base/java/net/InetAddress.html#ofLiteral(java.lang.String)) 로 확인한다. IP 표기가 아니면 이름을 조회하지 않고 예외를 던진다. 다만 `12345` 같은 숫자도 줄여 쓴 IPv4 로 보고 `0.0.48.57` 로 바꾸므로, 콜론이 없으면 숫자 네 마디인지 먼저 본다.

```java
static String ipOrNull(String value) {
    if (value == null || value.contains("%")) return null;  // %eth0 같은 영역 표시가 붙으면 45자를 넘을 수 있다
    if (!value.contains(":") && !value.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return null;
    try {
        return InetAddress.ofLiteral(value).getHostAddress();
    } catch (IllegalArgumentException e) {
        return null;
    }
}
```

`null` 이면 IP 만 비우고 감사 기록은 남긴다. 컬럼이 `NOT NULL` 이면 `NULL` 을 넣을 때 INSERT 가 실패하므로, `NULL` 을 허용하도록 바꾸거나 `unknown` 같은 대체값을 정해 넣는다. 예외를 그대로 두면 앞에서 본 것처럼 기록이 사라진다. `InetAddress.getByName` 은 쓰지 않는다. IP 가 아닌 문자열을 호스트 이름으로 보고 DNS 를 조회하므로, 외부에서 온 값이 요청마다 조회를 일으킬 수 있다. Java 21 이하에서는 DNS 를 조회하지 않는 Guava 의 [`InetAddresses.forString`](https://guava.dev/releases/snapshot-jre/api/docs/com/google/common/net/InetAddresses.html) 을 쓴다.

## 남는 교훈

- STRICT 는 결함을 만들지 않는다. 잘려서 저장되던 것을 에러로 바꿀 뿐이다
- 컬럼 폭은 지금 들어 있는 값이 아니라 **들어올 수 있는 값**으로 정한다
- 설정을 바꾼 뒤에는 새 연결에서 `@@SESSION.sql_mode` 를 확인한다
- 길이 검증과 출처 검증은 다른 문제다. 감사 로그에는 둘 다 필요하다
