---
title:  "kubectl exec로 PostgreSQL 스키마를 적용할 때 중간 실패를 막는 방법"
subtitle: "psql은 SQL 오류가 나도 종료 코드 0으로 끝날 수 있다. ON_ERROR_STOP과 --single-transaction으로 묶고 비밀번호는 Secret으로 넘긴다"
description: "psql은 SQL 오류가 나도 종료 코드 0으로 끝날 수 있다. ON_ERROR_STOP과 --single-transaction으로 묶고 비밀번호는 Secret으로 넘긴다"
categories:
  - Docker
tags:
  - PostgreSQL
  - 스키마 마이그레이션
  - 비밀 관리

date: 2026-08-28
last_modified_at: 2026-12-29
thumbnail: "/assets/img/thumbnail/postgresql_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/postgresql_card.png"
---
## 한 줄로

파드 안의 PostgreSQL 에 스크립트로 테이블을 만들 때는 **SQL 파일 하나를 한 트랜잭션으로** 넣는다.

```bash
kubectl exec -i deploy/<DB 디플로이먼트> -- \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
           -v ON_ERROR_STOP=1 --single-transaction -f -' < schema.sql
```

- `ON_ERROR_STOP=1` — SQL 오류에서 멈추고 종료 코드 3 을 돌려준다
- `--single-transaction` — 하나라도 실패하면 전부 되돌린다
- `-i` 와 `-f -` — 로컬 파일을 표준 입력으로 넘긴다. 파드에 파일을 복사하지 않아도 된다

## 문제: 테이블을 `kubectl exec` 11번으로 만들고 있었다

Hyperledger Fabric 의 블록 탐색기(Explorer)는 블록을 읽어 PostgreSQL 에 다시 저장하고 화면에 보여준다. 그 DB 의 스키마를 설치 스크립트가 이렇게 만들었다.

```bash
kubectl exec -n ${NS} deploy/explorer-db -- env PGPASSWORD=... psql ... -c "
  CREATE TABLE ...
"
```

이런 호출이 **11번** 이어진다. 스크립트를 읽어 보니 약점이 셋이었다.

- **중간에 실패하면 절반만 만들어진다.** 되돌리는 코드가 없다
- 테이블 순서가 스크립트의 순서에만 들어 있다
- 비밀번호가 명령줄과 매니페스트에 평문으로 들어 있다. 명령줄 인자는 프로세스 목록에 보이고, 파일은 git 에 남는다

폐쇄망이라 파일을 옮기거나 이미지를 다시 만드는 것보다 간단해서 이렇게 된 것으로 보인다. 하지만 파일을 옮기지 않고도 위의 방법을 쓸 수 있다.

## psql 은 오류가 나도 성공으로 끝날 수 있다

여러 문장을 한 번에 넣을 때 가장 놓치기 쉬운 점이다. 아래는 설명용으로 만든 예시이고, 출력은 PostgreSQL 16 컨테이너의 것이다. 두 번째 문장이 없는 테이블 `block` 을 참조한다.

```sql
CREATE TABLE blocks (id bigint PRIMARY KEY);
CREATE TABLE transactions (id bigint PRIMARY KEY, block_id bigint REFERENCES block (id));
CREATE TABLE after_fail (id int);
```

옵션 없이 넣으면 이렇게 된다.

```
CREATE TABLE
ERROR:  relation "block" does not exist
CREATE TABLE
exit=0
```

**오류가 났는데 종료 코드가 0 이고, 테이블 셋 중 둘만 생겼다.** `set -e` 를 건 스크립트도 이 실패를 잡지 못한다. 두 옵션을 붙이면 달라진다.

```
CREATE TABLE
psql:<stdin>:2: ERROR:  relation "block" does not exist
exit=3
```

테이블은 하나도 남지 않았다. 종료 코드 3 과 롤백 동작은 [psql 문서](https://www.postgresql.org/docs/current/app-psql.html)에 있다. 문서가 밝히듯 SQL 파일 안에 `BEGIN`·`COMMIT` 이 들어 있으면 `--single-transaction` 이 뜻대로 동작하지 않는다. 트랜잭션 안에서 실행할 수 없는 `CREATE INDEX CONCURRENTLY` 같은 문장도 따로 빼야 한다.

## 비밀번호는 Secret 에서 환경변수로 넘긴다

DB 파드에 [Secret 을 환경변수로 연결](https://kubernetes.io/docs/tasks/inject-data-application/distribute-credentials-secure/)해 두면, 설치 스크립트가 비밀번호를 알 필요가 없다.

```yaml
env:
  - name: POSTGRES_PASSWORD
    valueFrom:
      secretKeyRef:
        name: explorer-db
        key: password
```

첫 명령을 `sh -c '...'` 로 감싸고 작은따옴표를 쓴 이유도 여기 있다. `$POSTGRES_USER` 가 내 셸이 아니라 **파드 안에서** 풀린다. 비밀번호를 요구하는 접속이라면 같은 자리에 `PGPASSWORD="$POSTGRES_PASSWORD"` 를 붙인다. 값은 파드 안에서만 풀리고 로컬 명령줄에는 변수 이름만 남는다.

## 다시 실행해도 되는지는 따로 정한다

한 트랜잭션으로 묶으면 "절반만 만들어진 상태" 는 없어진다. 하지만 이미 만들어진 DB 에 다시 실행하면 `already exists` 로 실패한다. 선택지는 둘이다.

- 설치 때 한 번만 만드는 조회용 DB — `CREATE TABLE IF NOT EXISTS` 로 충분하다. 단, 기존 테이블의 컬럼이 달라도 알려주지 않는다
- 스키마가 계속 바뀌는 DB — Flyway 같은 마이그레이션 도구로 버전을 기록한다

## 남겨둔 것

위의 방법은 약점을 정리하면서 적은 대안이다. 11번 호출과 평문 비밀번호가 있던 그 설치 스크립트에 적용한 결과가 아니다.

## 남는 교훈

**명령이 0 으로 끝났다는 것과 스키마가 다 만들어졌다는 것은 다르다.**

- psql 을 스크립트에서 부를 때는 `ON_ERROR_STOP=1` 을 기본으로 붙인다
- 여러 번 나눠 부르지 않고 한 파일을 한 트랜잭션으로 넣는다
- 자격증명은 명령줄 인자로 넘기지 않는다

같이 읽을 글:
[Fabric 상태 DB 고르는 기준](/Docker/couchdb-피어마다-붙는-상태-db.html) ·
[kubectl exec 타임아웃과 재시도](/Infra/kubectl-exec-타임아웃과-재시도.html)
