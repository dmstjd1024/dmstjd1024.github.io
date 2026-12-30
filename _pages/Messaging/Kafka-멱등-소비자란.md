---
title:  "Kafka 멱등 소비자 구현 · event_id UNIQUE 제약과 중복 무시"
subtitle: "같은 메시지를 두 번 받아도 한 번만 반영되게 하는 SQL 과 오프셋 커밋 순서를 정리했다. 발행 쪽 유실은 이 방법으로 막지 못한다"
description: "같은 메시지를 두 번 받아도 한 번만 반영되게 하는 SQL 과 오프셋 커밋 순서를 정리했다. 발행 쪽 유실은 이 방법으로 막지 못한다"
categories:
  - Messaging
tags:
  - 멱등성
  - Kafka

date: 2026-10-01
last_modified_at: 2026-12-30
---
## 한 줄로

Kafka 소비자는 같은 메시지를 두 번 받을 수 있다. 메시지마다 고유한 `event_id` 를 넣고, DB 의 UNIQUE 제약과 `ON CONFLICT DO NOTHING` 으로 두 번째를 무시하면 된다. 오프셋은 **DB 커밋이 끝난 뒤에** 커밋한다.

이 방법은 중복만 막는다. 생산자가 보내지 못한 이벤트까지 살리지는 못한다.

## 왜 같은 메시지를 다시 받나

소비자가 하는 일은 둘이다. 메시지를 처리하고, 어디까지 읽었는지(오프셋)를 저장한다. 그 사이에 죽으면 다시 뜬 소비자는 처리한 메시지를 또 받는다.

[Kafka 설계 문서](https://kafka.apache.org/44/design/design/)도 이 순서를 최소 한 번(at-least-once) 전달로 설명한다. 메시지에 기본 키가 있어 같은 갱신을 다시 해도 결과가 같다면 문제가 없다고 덧붙인다. 순서를 뒤집어 오프셋을 먼저 저장하면 이번에는 메시지를 잃을 수 있다.

## 이벤트를 저장하는 소비자: UNIQUE 제약 하나로 끝난다

아래 SQL 은 PostgreSQL 16 에서 실행해 본 예시다.

```sql
CREATE TABLE booking_event (
  event_id   uuid PRIMARY KEY,
  booking_id text NOT NULL,
  event_type text NOT NULL
);

INSERT INTO booking_event (event_id, booking_id, event_type)
VALUES ('6f1c0d1e-0000-4000-8000-000000000001', 'b1', 'CREATED')
ON CONFLICT (event_id) DO NOTHING;
-- 첫 번째 실행: INSERT 0 1
-- 두 번째 실행: INSERT 0 0
```

두 번째 실행은 오류 없이 0행으로 끝난다. 행은 하나만 남는다. 대상 열 `(event_id)` 를 적어 두면 다른 제약을 어긴 것까지 조용히 무시하지 않는다.

`event_id` 는 **생산자가 이벤트를 만들 때 한 번** 정해야 한다. 소비자가 받을 때마다 새로 만들면 중복을 알아볼 수 없다.

### 소비자 쪽: 자동 커밋을 끄고, DB 다음에 오프셋을 커밋한다

[자동 커밋](https://kafka.apache.org/40/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)이 켜져 있으면 DB 에 넣기 전에 오프셋이 저장될 수 있다. `enable.auto.commit=false` 로 끄고 직접 커밋한다. 아래는 설명용 예시다. 아래에서 말하는 골프 예약 소비자의 코드는 아니다. 반복문의 순서와 실패했을 때 커밋하지 않는 것은 kafka-clients 3.9.1 의 `MockConsumer` 로 확인했다.

```java
props.put("enable.auto.commit", "false");

try (var consumer = new KafkaConsumer<String, String>(props)) {
    consumer.subscribe(List.of("booking-events"));
    while (true) {
        ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
        if (records.isEmpty()) continue;

        saveInOneTransaction(records);  // 위 INSERT 를 실행하고 DB 커밋까지 끝낸다
        consumer.commitSync();          // 그다음에 오프셋을 커밋한다
    }
}
```

- DB 저장이 실패하면 예외가 그대로 나가 소비자가 멈춘다. 다시 뜨면 커밋한 자리부터 같은 메시지를 받는다. 새 그룹이 첫 커밋 전에 실패하면 돌아갈 자리가 없고, 기본값 `latest` 는 그 메시지를 건너뛸 수 있다. 처음부터 받아야 하면 [`auto.offset.reset=earliest`](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html) 로 둔다
- **예외를 잡고 다음 `poll` 로 넘어가면 안 된다.** 읽는 위치는 이미 앞으로 갔으므로, 다음 묶음의 `commitSync()` 가 실패한 메시지까지 처리한 것으로 만든다
- DB 커밋 뒤, `commitSync()` 전에 죽으면 메시지를 다시 받는다. 이 중복을 `ON CONFLICT DO NOTHING` 이 막는다

## 집계나 상태 변경이 있으면 처리 기록을 문지기로 쓴다

`count = count + 1` 처럼 두 번 실행하면 결과가 달라지는 작업은 이벤트 저장만으로 막히지 않는다. 처리 기록을 먼저 넣고, **실제로 들어갔을 때만** 나머지를 실행한다.

```sql
CREATE TABLE processed_event (event_id uuid PRIMARY KEY);
CREATE TABLE booking_count (booking_id text PRIMARY KEY, n int NOT NULL);
INSERT INTO booking_count VALUES ('b1', 0);

WITH first AS (
  INSERT INTO processed_event (event_id)
  VALUES ('6f1c0d1e-0000-4000-8000-000000000001')
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id
)
UPDATE booking_count SET n = n + 1
WHERE booking_id = 'b1' AND EXISTS (SELECT 1 FROM first);
-- 첫 번째: UPDATE 1, 두 번째: UPDATE 0
```

`event_id` 의 기본 키가 중복을 막는다. 이 제약 없이 `ON CONFLICT DO NOTHING` 만 쓰면 충돌이 생기지 않아 오류 없이 두 번 집계된다. 위처럼 대상 열을 적어 두면 제약이 빠졌을 때 SQL 이 오류로 멈춘다.

`RETURNING` 은 [실제로 들어간 행만 돌려준다](https://www.postgresql.org/docs/16/sql-insert.html). 그래서 중복이면 `first` 가 비고 갱신도 일어나지 않는다. 처리 기록과 갱신은 같은 트랜잭션 안에 있어야 한다. 이메일 발송이나 외부 API 호출은 DB 와 함께 롤백되지 않으므로 이 방법으로 막을 수 없다.

이 SQL 은 `booking_count` 에 `b1` 행이 **이미 있을 때만** 맞다. 행이 없으면 첫 실행도 `UPDATE 0` 인데 처리 기록은 남아서, 다시 받아도 집계가 빠진 채로 끝난다. 행이 없을 수 있으면 `UPDATE` 를 아래로 바꾼다.

```sql
INSERT INTO booking_count (booking_id, n)
SELECT 'b1', 1 FROM first
ON CONFLICT (booking_id) DO UPDATE SET n = booking_count.n + 1;
-- 첫 번째: INSERT 0 1, 두 번째: INSERT 0 0
```

## 실제로 적용한 것: 골프 예약 이벤트

Kafka 를 연습하려고 골프 예약 크롤러에 이벤트를 붙였다. 소비자는 `event_id` UNIQUE 와 `ON CONFLICT DO NOTHING` 으로 첫 번째 형태를 그대로 썼다. 배포한 뒤 약 7천 건을 다시 흘려보내는 재생 연습도 했다. 중복을 무시하는 소비자라서 부담 없이 할 수 있었다.

### 생산자는 유실을 감수했다

연습용 Kafka 때문에 원래 돌던 크롤러가 멈추면 안 됐다. 그래서 이렇게 정했다.

- 브로커 주소 환경변수가 없으면 이벤트를 발행하지 않는다. 크롤러는 전과 똑같이 돈다
- 아웃박스(보낼 이벤트를 DB 에 함께 저장해 두고 나중에 보내는 방식)는 쓰지 않았다

대가는 유실이다. 생산자의 재시도와 버퍼가 감당하지 못하는 장애나, 발행 전에 프로세스가 죽는 경우에는 이벤트가 사라진다. 짧은 장애라고 유실이 없다고 보장할 수도 없다.

## 정리

| 막으려는 것 | 방법 | 이번 적용 |
|---|---|---|
| 같은 메시지의 중복 저장 | `event_id` UNIQUE + `ON CONFLICT DO NOTHING` | 적용 |
| 중복 집계·상태 변경 | 처리 기록과 같은 트랜잭션 | 이벤트 저장만 하므로 쓰지 않음 |
| 발행 전 유실 | 아웃박스 패턴 등 | 쓰지 않음, 유실 감수 |

이벤트가 하나라도 빠지면 안 되는 업무라면 멱등 소비자만으로는 부족하다. 생산자 쪽에도 아웃박스나 CDC(DB 변경 로그를 읽어 이벤트를 발행하는 방식)처럼 발행 전 유실을 막는 장치가 있어야 한다.
