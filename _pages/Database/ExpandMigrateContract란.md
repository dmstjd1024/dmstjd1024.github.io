---
title:  "Expand/Migrate/Contract 컬럼 이관과 무중단 배포 조건 검토"
subtitle: "컬럼 하나를 둘로 나누는 이관 계획을 검토했다. 무중단이 되려면 배포 구조와 함께, 이관 중 옛 앱이 쓴 값을 놓치지 않을 이중 쓰기나 쓰기 차단이 필요했다"
description: "컬럼 하나를 둘로 나누는 이관 계획을 검토했다. 무중단이 되려면 배포 구조와 함께, 이관 중 옛 앱이 쓴 값을 놓치지 않을 이중 쓰기나 쓰기 차단이 필요했다"
categories:
  - Database
tags:
  - 스키마 마이그레이션
  - 점진적 마이그레이션
  - 무중단 배포
  - 헬스체크·롤백
  - MySQL

date: 2026-09-28
last_modified_at: 2027-01-01
---
## 한 줄로

Expand/Migrate/Contract는 스키마 변경을 세 단계로 쪼개는 방식이다. 새 구조를 추가하고(Expand), 데이터를 옮긴 뒤(Migrate), 옛 구조는 한참 뒤에 지운다(Contract). 회사 프로젝트의 이관 계획을 검토해 보니 DDL 순서는 이 방식대로였지만 그것만으로 무중단이 되지는 않았다. 걸리는 것은 둘이다.

- **배포 구조** — 인스턴스 1대를 한꺼번에 교체하면 스키마를 어떻게 바꾸든 그동안 서비스가 빈다
- **이관 틈** — 이중 쓰기나 쓰기 차단이 없으면, 이관 뒤 배포가 끝날 때까지 옛 앱이 쓴 값이 새 컬럼에 없다

## 세 단계로 나눈다

컬럼 하나를 둘로 나누는 작업이 이번 사례다.

| 단계 | 하는 일 | 이번 작업에서 |
|---|---|---|
| Expand | 새 구조를 옛 구조 옆에 추가한다 | `ADD COLUMN file VARCHAR(512), ADD COLUMN reason VARCHAR(255)` |
| Migrate | 옛 데이터를 새 구조로 옮긴다 | File·Reason 이관 `UPDATE` 두 개 |
| Contract | 옛 구조를 지운다 | `DROP COLUMN data` |

핵심은 Expand와 Contract 사이에 옛 구조가 살아 있다는 점이다. 옛 앱이 이해할 수 있는 데이터도 유지하는 동안에는 앱을 이전 버전으로 되돌리기 쉽다. 새 구조에만 쓴 데이터가 있다면 역이관 없이 컬럼을 지워서는 안 된다.

## 실제로 겪은 것: 컬럼 하나를 둘로 나누기

기존 `data` 컬럼 하나에 `type`에 따라 파일 경로나 사유가 섞여 들어 있었다. 이것을 `file`·`reason` 두 컬럼으로 나누는 작업이다.

### 사전 검사

운영 DB에서 먼저 확인한 것은 다음과 같다.

- 오분류 검사 3개가 모두 0이다. `type`을 기준으로 이관해도 된다는 뜻이다.
- 대상은 78건이다(File 36 / Reason 42). 값은 최장 94자라 새 컬럼 길이에 들어간다.
- File 쪽 빈 문자열 25건은 원래 그런 데이터라 정상이다.
- `file`·`reason` 컬럼은 아직 없다.

### 순서: DDL 먼저, 배포 나중

1. `ADD COLUMN file VARCHAR(512), ADD COLUMN reason VARCHAR(255)`
2. File·Reason 이관 `UPDATE` 두 개
3. 이관 결과 검증
4. 새 컬럼을 쓰는 앱 배포 (`data` 가 기본값 없는 `NOT NULL` 이면 그 전에 [기본값을 준다](#instant-그리고-틀린-주석))
5. `DROP COLUMN data`

1~3단계를 일반화한 SQL 이다. 테이블과 값의 이름은 바꿨고, MySQL 8.0.42 에 예시 4행을 넣어 따로 돌려 봤다.

```sql
-- 1. Expand
ALTER TABLE attachment
  ADD COLUMN file VARCHAR(512),
  ADD COLUMN reason VARCHAR(255),
  ALGORITHM=INSTANT;

-- 2. Migrate. 새 컬럼보다 긴 값이 없는지 먼저 센다 (0 이어야 한다)
SELECT COUNT(*) FROM attachment
 WHERE (type = 'FILE'   AND CHAR_LENGTH(data) > 512)
    OR (type = 'REASON' AND CHAR_LENGTH(data) > 255);
UPDATE attachment SET file = data WHERE type = 'FILE';
UPDATE attachment SET reason = data WHERE type = 'REASON';

-- 3. 검증. total 은 전체 행 수, 나머지 넷은 0 이어야 한다
SELECT COUNT(*) AS total,
  SUM(type IS NULL OR type NOT IN ('FILE', 'REASON')) AS unknown_type,
  SUM(type = 'FILE'   AND NOT (file   <=> data))      AS file_mismatch,
  SUM(type = 'REASON' AND NOT (reason <=> data))      AS reason_mismatch,
  SUM((type = 'FILE' AND reason IS NOT NULL)
      OR (type = 'REASON' AND file IS NOT NULL))      AS wrong_column
FROM attachment;
```

`<=>` 는 양쪽이 `NULL` 이어도 같다고 보는 MySQL 비교 연산자다. `=` 로 비교하면 `NULL` 이 섞인 행이 불일치에서 빠진다. 예시 4행의 결과는 `4 / 0 / 0 / 0 / 0` 이었다.

배포가 DDL보다 앞서면 안 된다. 앱이 `ddl-auto: validate`로 떠서, 엔티티에는 있는데 테이블에는 없는 컬럼을 만나면 검증에 실패하고 앱이 아예 뜨지 않는다. 컬럼을 먼저 만들어 두면 옛 앱은 새 컬럼을 무시하고 계속 돌고, 새 앱은 뜰 때 컬럼을 찾는다.

이 순서에는 틈이 하나 있다. 2단계 이관 뒤 4단계 배포가 끝날 때까지 옛 앱이 `data`에 쓴 값은 새 컬럼에 들어가지 않는다. 배포 뒤 이관 `UPDATE`를 다시 돌리면 새 앱이 이미 새 컬럼에 쓴 값을 덮을 수 있다. 이번 기록에는 이 틈을 어떻게 다뤘는지가 없다. 인스턴스를 2대 이상으로 늘려 순서대로 교체하면 신·구 앱이 함께 떠 있으므로 이 틈은 오히려 더 중요해진다.

메우는 방법은 둘이다.

- **쓰기를 막는다** — 이관부터 배포가 끝날 때까지 해당 기능의 쓰기를 멈춘다. 쓰기가 드물고 잠깐 멈춰도 되면 이쪽이 싸다
- **이중 쓰기 버전을 먼저 배포한다** — 멈출 수 없으면 배포를 나눈다

이중 쓰기의 순서는 이렇다.

1. 새 컬럼을 추가한다
2. `data` 와 새 컬럼에 **둘 다 쓰고**, 읽기는 `data` 로 하는 앱을 배포한다. 모든 인스턴스가 바뀔 때까지 기다린다
3. 그 전에 쌓인 행을 이관하고 검증한다
4. 읽기를 새 컬럼으로 바꾼 앱을 배포한다. 쓰기는 아직 둘 다 한다. 문제가 생기면 앱만 되돌린다
5. `data` 가 기본값 없는 `NOT NULL` 이면 먼저 [기본값을 준다](#instant-그리고-틀린-주석). 그대로 두면 다음 배포의 `INSERT` 가 실패한다
6. `data` 쓰기를 멈춘 앱을 배포한다
7. 관측 기간을 둔 뒤 `data` 를 지운다

원복 시에는 새 컬럼에만 기록된 데이터를 `data`로 역이관한 뒤, 앱을 옛 컬럼을 쓰는 버전으로 되돌린다. 순서가 바뀌면 옛 앱이 낡은 `data`를 읽는다. 원복에도 같은 틈이 있다. **역이관부터 원복 배포가 끝날 때까지 쓰기를 막는다.** 막을 수 없으면 둘 다 쓰는 버전(4번)으로 먼저 되돌린 뒤 역이관한다. 추가 컬럼은 맨 마지막에 지운다.

```sql
ALTER TABLE <대상_테이블> DROP COLUMN file, DROP COLUMN reason;
```

`DROP COLUMN data` 전까지는 `data`가 남아 있다. 다만 새 앱이 `file`·`reason`만 갱신한다면 `data`는 낡을 수 있으므로, 무손실 원복에는 이중 쓰기나 역이관이 필요하다. 이것이 Contract를 맨 뒤로 미루는 이유다. 그래서 `DROP COLUMN data`는 관측 기간을 충분히 둔 뒤에 한다.

실제 이관의 검증 결과와 실행 여부는 이 글에 담지 않았다.

## DDL 순서를 지켜도 배포 구조에서 끊긴다

스키마 변경과 무관하게, 아래 조건이면 배포 중에 서비스가 끊긴다.

- **인스턴스가 1대다.** 한꺼번에 교체하는 방식(`AllAtOnce`)이면 그 1대가 바뀌는 동안 요청을 받을 곳이 없다
- **자동 롤백이 없다.** 새 앱이 뜨지 못하면 사람이 되돌릴 때까지 멈춰 있다
- **헬스체크가 복귀를 늦춘다.** 로드밸런서는 정해진 횟수만큼 연속 성공해야 비정상 타깃을 다시 넣는다. 다만 ALB 에서 새로 등록한 타깃은 첫 성공 검사로 정상 판정을 받으므로, 간격 × 횟수를 그대로 배포 시간으로 계산하면 틀린다

배포 직후 앱이 정말 떴는지 확인하는 단계도 배포 과정 안에 둔다. 확인에 실패하면 배포가 실패로 끝나야 자동 롤백이 걸린다.

## INSTANT, 그리고 틀린 주석

DDL 파일에는 컬럼 추가·삭제라 테이블 재구성이 일어난다는 취지의 주석이 있었다. 이 주석은 단정이 지나쳤다. 컬럼 추가·삭제라는 이유만으로 재구성이 일어난다고 볼 수는 없다. MySQL 8.0 은 조건을 만족하는 컬럼 추가를 8.0.12 부터, 컬럼 삭제를 8.0.29 부터 INSTANT로 처리한다([문서](https://dev.mysql.com/doc/refman/8.0/en/innodb-online-ddl-operations.html)). 관리형 DB 라면 자기 엔진 버전이 어느 MySQL 버전에 대응하는지 확인한다. 테이블 속성이나 컬럼 제약에 따라 지원되지 않을 수도 있다. INSTANT는 테이블을 다시 만들지 않고 메타데이터만 바꾸는 방식이다.

반대로 `NOT NULL` 컬럼을 `NULL` 허용으로 바꾸는 것은 INSTANT 로 되지 않고 테이블을 다시 만든다. 옛 컬럼에 쓰기를 멈추기 전에는 기본값을 주는 쪽이 가볍다. MySQL 9.6 에서 아래 문장은 INSTANT 로 끝났고, `NULL` 허용은 1845 오류로 거절됐다.

```sql
ALTER TABLE attachment ALTER COLUMN data SET DEFAULT '', ALGORITHM=INSTANT;
```

`TEXT`·`BLOB` 컬럼에는 이렇게 리터럴로 기본값을 줄 수 없다(1101 오류). MySQL 8.0.13 부터는 괄호로 감싼 식으로 기본값을 줄 수 있다. 다만 MySQL 9.6 에서 돌려 보니 `ALTER COLUMN data SET DEFAULT ('')` 는 같은 1101 오류가 났고, `MODIFY data TEXT NOT NULL DEFAULT (''), ALGORITHM=INSTANT` 처럼 컬럼 정의를 다시 적어야 들어갔다. 8.0.13 보다 낮은 버전이면 재구성 시간을 감안해 `NULL` 을 허용한다.

## 권고

이런 조건이라면 할 일을 시간 축에 따라 셋으로 나눈다.

- **지금 할 것**: 컬럼 추가·삭제 DDL에 `ALGORITHM=INSTANT`를 명시한다. 이관 틈을 쓰기 차단으로 막을지 이중 쓰기로 메울지 정한다. 배포 직전에 수동 스냅샷을 뜨고, 트래픽이 적은 시간대에 배포한다.
- **따로 할 것**: 자동 롤백을 켠다. 헬스체크 간격과 정상 복귀 횟수 축소를 검토한다. 실제 복귀 시간은 타깃 등록 방식과 앱 기동 시간까지 측정해 판단한다.
- **구조 과제**: 인스턴스를 2대 이상으로 늘리고 한 대씩(`OneAtATime`) 배포한다. 이때부터는 신·구 앱이 함께 떠 있으므로, 쓰기를 멈추지 않으려면 이중 쓰기가 전제가 된다.

`ALGORITHM=INSTANT`를 명시해 두면 INSTANT로 처리할 수 없는 경우에 테이블 재구성으로 조용히 넘어가지 않고 그 자리에서 실패한다. 주석이 틀렸던 것처럼 사람의 예상과 실제 동작이 어긋날 때 그 차이가 드러난다.

## 정리

- Expand/Migrate/Contract는 옛 구조를 살려 둔 채 새 구조를 붙이는 방식이다. 원복이 쉬운 것은 그 덕분이다.
- `ddl-auto: validate`를 쓰는 앱은 순서가 강제된다. 컬럼 추가 DDL을 먼저 하고 배포는 나중에 하며, 옛 컬럼 삭제는 맨 뒤에 한다.
- 스키마를 표준대로 바꿔도 인스턴스 1대에 `AllAtOnce`라면 무중단은 되지 않는다. 먼저 배포 구조를 봐야 한다.
- 배포 구조를 고쳐도 이관 틈은 남는다. 그 구간의 쓰기를 막거나 이중 쓰기 버전을 먼저 배포한다.
