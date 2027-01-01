---
title:  "Flyway 제거 후 DB 덤프로 로컬 DB 구성"
subtitle: "Flyway 를 도입 14일 뒤에 끄고 22일 뒤에 코드를 지웠다. 로컬 DB 는 기준 환경의 DB 덤프로 구성했다"
description: "Flyway 를 도입 14일 뒤에 끄고 22일 뒤에 코드를 지웠다. 로컬 DB 는 기준 환경의 DB 덤프로 구성했다"
categories:
  - Database
tags:
  - Flyway
  - 스키마 마이그레이션

date: 2026-07-31
last_modified_at: 2027-01-01
---
## 한 줄로

이미 테이블이 있는 DB 에 Flyway 를 붙일 때는 두 가지를 먼저 정한다.

- **기준점** — 기존 스키마가 어느 버전인지 [baseline](https://documentation.red-gate.com/fd/baselines-273973441.html) 으로 표시한다
- **실행 순서** — 모듈이 여럿이어도 Flyway 인스턴스는 하나로 두고, `spring.flyway.locations` 에 [경로를 쉼표로 나열한다](https://docs.spring.io/spring-boot/how-to/data-initialization.html)

우리는 모듈마다 인스턴스를 나눴다가 실행 순서가 깨졌다. 순서를 맞추는 코드까지 직접 만들었지만, 같은 날 Flyway 실행을 껐다. 도입한 지 14일 만이다.

## 기존 DB 에 붙이는 최소 설정

당시 설정이 아니라 이 글을 위해 만든 예시다. Spring Boot 3.5.16 과 MySQL 9.6 에서 실행했다. Flyway 의존성은 `flyway-core` 와 `flyway-mysql` 둘이다.

```yaml
spring:
  flyway:
    locations: classpath:db/migration/base,classpath:db/migration/feature_a,classpath:db/migration/platform
    baseline-on-migrate: true   # 이력 테이블이 없고 테이블은 있는 DB 면 기준점을 찍는다
    baseline-version: 1         # 기존 스키마를 V1 로 본다
```

`base` 에는 기존 스키마를 담은 `V1`, `feature_a` 에는 `V20260515`, `platform` 에는 `V20260522` 를 뒀다.

| 시작 상태 | `V1` | `V20260515` (feature_a) | `V20260522` (platform) |
|---|---|---|---|
| 빈 DB | 실행 | 실행 | 실행 |
| 테이블이 이미 있는 DB | 건너뜀 (`BASELINE` 으로 기록) | 실행 | 실행 |

폴더가 나뉘어 있어도 두 경우 모두 버전 순서로 실행됐다.

- baseline 은 기존 스키마가 `V1` 과 같은지 비교하지 않는다. 먼저 직접 확인한다
- `baseline-on-migrate` 를 켜 두면 접속 주소를 잘못 적었을 때 엉뚱한 DB 에도 기준점을 찍는다. 기존 DB 에 한 번 적용한 뒤에는 끈다

## 도입부터 삭제까지

- 도입 — 2026년 5월 13일
- 모듈별 분리 — 5월 19일
- 실행 중단 — 5월 27일. 설정 클래스를 `spring.flyway.enabled=true` 일 때만 켜지게 바꿨고, 기본값은 `false` 였다
- 코드 삭제 — 6월 4일. 221줄까지 커진 FlywayConfig 를 지웠다

## 왜 도입했나

프로젝트 구조:

- 빌드 — Gradle 멀티모듈 7개 (common / shared / platform / feature_a / feature_b / integration / app)
- 모듈 간 의존 — 단방향
- JPA `ddl-auto`의 한계 — 이 프로젝트 환경에서는 컬럼 타입 변경과 제약 교체를 반영하지 못함
- 그래서 필요했던 것 — 스키마 변경을 코드로 관리할 도구

Flyway는 자연스러운 선택으로 보였다. 그런데 전제가 어긋나 있었다.

- 이번 도입에서 택한 방식 — **빈 DB에서도 마이그레이션 전량 실행으로 스키마 재현**
- 이 프로젝트의 실제 — 이미 81개 테이블이 존재하는 레거시 스키마
- Flyway 자체는 기존 DB의 `baseline`도 지원한다. 충돌한 것은 도구의 필수 전제가 아니라 이번에 구성한 초기 스키마·모듈별 실행 방식이었다

<div class="diagram" role="img" aria-label="빈 DB 재현이라는 도입 목표와 레거시 기준점 정리 과제">
{% include diagrams/flyway--premise-mismatch.svg %}
</div>

## 무엇이 계속 터졌나

### 1. 베이스라인 만들기부터 쉽지 않았다

기존 스키마 덤프를 추출해 `V1__initial_schema.sql` 생성. 덤프를 그대로 넣는 것으로는 불충분:

- 멱등성 확보 — `CREATE TABLE IF NOT EXISTS`로 변환
- 제외 대상 — 뷰로 교체된 3개 테이블
- 추가 제외 — 후속 마이그레이션과 충돌하는 컬럼
- 추가 포함 — 반대로 참조되는 컬럼
- `baselineVersion` 조정 — "1"에서 "0"으로. baseline이 적용된 환경에서도 V1을 실행 대상으로 남기려는 설정
- 빈 스키마에 `migrate`만 실행하는 경우에는 `baselineVersion`만으로 V1이 스킵되지는 않음

### 2. 모듈별로 쪼개자 실행 순서가 깨졌다

마이그레이션을 platform / feature_a / feature_b 모듈로 분리했다. 베이스라인을 만든 날과 같은 날, 그보다 먼저 한 일이다:

- Spring Boot 자동 Flyway — 비활성화
- 대체 — 모듈별 인스턴스 수동 등록, 독립 history 테이블 각각 배치

그런데 모듈별로 순차 실행하면 **날짜 순서와 실행 순서가 어긋난다.**

- 사례 — feature_a의 `V20260515`가 platform의 `V20260522`보다 날짜상 먼저
- "platform 전체 → feature_a 전체" 순 실행 시 — 나중에 실행됨
- 결과 — MySQL 1054 (Unknown column)

앞 버전이 읽을 열을 뒤 버전이 먼저 지운 것이다. 당시에는 뷰를 만드는 마이그레이션이 실패했고, 아래는 `UPDATE` 로 줄인 설명용 예시다. MySQL 9.6 에서 순서를 바꿔 실행해 같은 오류를 냈다.

```sql
-- 먼저 실행됨: platform / V20260522 — 옛 열을 지운다
ALTER TABLE orders DROP COLUMN old_code;

-- 나중에 실행됨: feature_a / V20260515 — 옛 열의 값을 새 열로 옮긴다
ALTER TABLE orders ADD COLUMN code VARCHAR(20);
UPDATE orders SET code = old_code;
-- ERROR 1054 (42S22): Unknown column 'old_code' in 'field list'
```

| 실행 순서 | 1번째 | 2번째 | 결과 |
|---|---|---|---|
| 전역 버전순 | feature_a `V20260515` | platform `V20260522` | 성공 |
| 모듈별 | platform `V20260522` | feature_a `V20260515` | 1054. 읽을 열이 이미 지워졌다 |

두 모듈의 버전이 서로의 결과에 기대는 순간 모듈 경계는 의미가 없다. history 테이블을 모듈마다 나누면 Flyway 는 자기 모듈의 순서만 안다.

그래서 세 모듈의 pending 마이그레이션을 **글로벌 버전순으로 정렬해 하나씩 적용하는 인터리브 로직**을 FlywayConfig에 직접 구현.

- 의미: 프레임워크가 해주지 않는 일을 설정 클래스가 떠안기 시작한 지점

### 3. collation 불일치

같은 커밋에서 터진 collation 문제:

- 발단 — 한 마이그레이션이 테이블을 `utf8mb4_unicode_ci`로 변환
- 결과 — 다른 마이그레이션의 `UPDATE ... JOIN` 비교에서 1267 (Illegal mix of collations) 발생
- 처음 고른 방법 — 다수(381개 컬럼)에 맞춰 소수(13개)를 변환하는 마이그레이션을 추가
- 최종 — 같은 날 그 마이그레이션을 지우고, 로컬 DB 의 기본 collation 을 `utf8mb4_unicode_ci` 로 바꿨다

### 4. FK 이름이 환경마다 달랐다

- Hibernate 자동 생성 FK 이름 — `FKr19hq...` 형태, 환경마다 상이
- 증상 — 하드코딩한 `DROP FOREIGN KEY`가 fresh DB에서만 실패
- 조치 — `information_schema`로 FK 존재 확인 후 동적 실행
- 파급 — 이게 이후 팀 규칙이 됨

## 결정적이었던 것

이 문제들의 공통점 — **기존 DB에서는 무사, fresh DB에서만 발생**:

- 로컬 DB(점진 적용) — 멀쩡히 동작
- 처음부터 전부 실행 시 — 부팅 실패
- 버전 충돌 수정 커밋 — 5건 이상 누적

- 즉 Flyway 사용 중임에도 "마이그레이션 전량 재실행 시 스키마 재현" 보장 부재
- 상태: Flyway의 핵심 가치 붕괴
- 그럼에도 그 상태를 유지하는 비용은 계속 발생 중

## 걷어낸 뒤

코드를 지운 날 정리한 것:

- FlywayConfig 221줄 — 삭제
- Gradle 의존성, yml 설정 — 주석 처리
- 마이그레이션 SQL 파일 — 이력·참고용으로 보존
- 대체 방식 — **DB 덤프 import**. 로컬 환경은 기준 환경의 덤프(구조와 데이터)로 구성

| 항목 | Flyway | DB 덤프 import |
|---|---|---|
| 로컬 스키마 구성 | 마이그레이션 전량 재생 | DB 덤프 import |
| 실행 순서 관리 | 모듈 인터리브 직접 구현 | 불필요 |
| fresh DB 재현성 | 보장 실패 | 덤프에 담긴 구조를 그대로 복제 |
| 스키마 변경 이력 | 파일로 추적 | 추적 약화 |

- 이력 추적 약화: 명백한 손실
- 후속 처리: 이후 [ddl-auto 의 빈틈을 메우는 SQL 자동 적용](/Database/ddl-auto-update의-빈틈을-보완-ddl-자동화로-메우기.html)에서 다시 다뤘다

### 스키마만 덤프해 빈 DB 에 넣는 방법

당시에는 데이터까지 함께 덤프해 로컬에 넣는 스크립트를 썼다. 아래는 구조만 옮기는 일반 예시로 당시 명령과 다르고, MySQL 8.4 컨테이너에서 테이블·뷰·트리거·프로시저가 옮겨지고 행은 옮겨지지 않는 것을 확인했다. 기준 DB 에서 구조만 뽑고, 덤프가 성공하면 로컬에 새 DB 를 만들어 넣는다. 같은 이름이 이미 있으면 생성이 실패하고 복원도 하지 않는다. 비밀번호는 `-p` 뒤에 붙이지 않고 물어볼 때 입력한다.

```bash
mysqldump -h <기준 DB> -u <계정> -p --no-data --routines --triggers \
  --single-transaction --skip-comments app > schema.sql &&
  mysql -u root -p -e 'CREATE DATABASE app_new' &&
  mysql -u root -p app_new < schema.sql
```

- `--no-data` — 행을 빼고 구조만 뽑는다. 코드 테이블처럼 행이 있어야 뜨는 애플리케이션이면 그 테이블만 따로 덤프한다
- 이미 쓰던 로컬 DB — 덤프에는 `DROP TABLE IF EXISTS` 가 들어 있다. **쓰던 DB 에 바로 넣으면 로컬 데이터가 지워진다.** 새 이름으로 만든 뒤 접속 설정을 바꾸고, 필요한 데이터를 옮긴 다음 옛 DB 를 지운다
- `DEFINER` — 뷰·트리거·프로시저에는 만든 계정이 적힌다. 로컬에 그 계정이 없으면 실행할 때 실패할 수 있다
- 갱신 시점 — 기준 DB 의 스키마를 바꾼 사람이 덤프를 다시 뽑아 저장소에 올리면, 변경 내용이 diff 로 남아 약해진 이력을 일부 메운다. 이건 권장이고 당시 그렇게 했다는 뜻은 아니다

## 남는 교훈

Flyway가 나쁜 도구여서가 아니다. **"멀티모듈 + 이미 존재하는 레거시 스키마"라는 조합에서 비용이 특히 비쌌다.**

- 이번 구성은 모듈별 Flyway 인스턴스·history를 나눠 단일 버전 순서를 잃었다. 멀티모듈 자체가 원인은 아니다
- 순서 보장을 직접 구현하는 시점 = 이미 도구의 범위 이탈

되짚어보면 신호는 일찍부터 있었다.

- 신호 발생 시점: FlywayConfig에 커스텀 로직이 붙기 시작한 때 (모듈별 분리 시점)
- 그때 했어야 할 질문: "이 도구가 이 구조에 맞는가"
- 실제 선택: 모듈을 나눈 뒤 8일 동안 문제가 생길 때마다 설정 클래스를 키웠다
