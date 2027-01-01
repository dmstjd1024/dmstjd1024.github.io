---
title:  "Kafka 5편 · 전달 보장 수준과 트랜잭션"
subtitle: "세 가지 전달 보장의 공식 정의, 멱등 프로듀서와 트랜잭션이 각각 막는 범위, read_committed 소비자의 동작, 외부 DB 가 보장 범위 밖인 이유를 Kafka 4.4 문서로 정리했다"
description: "세 가지 전달 보장의 공식 정의, 멱등 프로듀서와 트랜잭션이 각각 막는 범위, read_committed 소비자의 동작, 외부 DB 가 보장 범위 밖인 이유를 Kafka 4.4 문서로 정리했다"

categories:
  - Messaging
tags:
  - Kafka
  - 트랜잭션
  - 멱등성

date: 2026-12-17 16:05
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
## 결론부터

Kafka 4.4.0 기준이다.

전달 보장 수준(delivery semantics, 메시지를 몇 번 전달하는지에 대한 보장) 가운데 exactly-once 는 구간마다 쓰는 기능과 보장 범위가 다르다. 아래 표로 정리한다.

| 구간 | 쓰는 기능 | 보장 범위 |
|---|---|---|
| 생산자 재시도로 생기는 중복 | 멱등 프로듀서 (3.0 부터 기본값) | 한 프로듀서 세션 안, 파티션별 |
| 여러 파티션 쓰기 + 입력 오프셋 커밋 | 트랜잭션 (`transactional.id`) | Kafka 토픽 안 |
| 소비자가 무엇을 읽는가 | `isolation.level=read_committed` | 파티션마다 첫 열린 트랜잭션 직전까지. 그 안에서 중단된 트랜잭션의 메시지는 뺀다 |
| 토픽 → 처리 → 토픽 전체 | Kafka Streams `exactly_once_v2` | 입력 오프셋·상태 저장소(state store, 상태가 있는 연산이 쓰는 저장소)·출력 토픽 |
| 외부 DB 쓰기 | 오프셋을 DB 에 조건부로 같이 저장하고 그 위치에서 재개, 멱등 소비자 | Kafka 트랜잭션 밖 |

Kafka 가 제공하는 exactly-once 는 Kafka 토픽에서 읽어 Kafka 토픽에 쓰는 구간의 보장이다. DB 처럼 Kafka 밖에 쓰는 순간 그 쓰기는 이 보장에 들어오지 않는다.

## 공식 문서가 정의하는 세 가지 보장 수준

[설계 문서의 Message Delivery Semantics 절](https://kafka.apache.org/44/design/design/)은 세 가지를 이렇게 정의한다.

- at-most-once — "Messages may be lost but are never redelivered." 잃을 수는 있지만 다시 보내지 않는다
- at-least-once — "Messages are never lost but may be redelivered." 잃지 않지만 다시 보낼 수 있다
- exactly-once — "Each message is processed once and only once." 각 메시지가 정확히 한 번 처리된다

같은 절은 이 문제를 둘로 나눈다. 메시지를 **발행할 때의 내구성 보장**과 **소비할 때의 보장**이다. 그리고 "exactly-once 를 제공한다는 시스템이 많지만 세부 조건(fine print)을 읽어야 한다"고 먼저 경고한다.

세 수준이 갈리는 출발점은 생산자 쪽 장면 하나다. 생산자가 메시지를 보냈는데 네트워크 오류로 응답을 받지 못하면, 그 메시지가 커밋됐는지 알 수 없다. 문서는 이것을 자동 증가 키를 쓰는 DB 테이블에 INSERT 하다 응답을 못 받은 상황에 빗댄다. 다시 보내면 중복이 생길 수 있고, 안 보내면 유실이 생길 수 있다.

- 0.11.0.0 이전에는 응답을 못 받으면 다시 보내는 것 외에 선택지가 없었다. 이것이 at-least-once 다
- 0.11.0.0 부터 멱등 전달 옵션이 생겼다. 브로커가 생산자마다 ID 를 주고, 생산자가 메시지마다 붙여 보내는 순번(sequence number)으로 중복을 걸러낸다

기본 동작에 대해서 설계 문서는 이렇게 쓴다.

> Otherwise, Kafka guarantees at-least-once delivery by default, and allows the user to implement at-most-once delivery by disabling retries on the producer and committing offsets in the consumer prior to processing a batch of messages.

기본은 at-least-once 이고, 생산자 재시도를 끄고 소비자가 처리 전에 오프셋을 커밋하면 at-most-once 가 된다는 뜻이다. 3.0 부터 생산자의 멱등성이 기본으로 켜졌지만, 이것은 생산자 → 브로커 구간의 중복만 다룬다. 소비자 쪽은 따로 봐야 한다.

## 소비자는 오프셋 저장 시점으로 at-most-once 와 at-least-once 가 갈린다

소비자가 "어디까지 읽었는지" 를 저장하는 것이 오프셋 커밋이다. 같은 설계 문서는 처리와 저장의 순서로 두 경우를 나눈다.

- 읽기 → **위치 저장** → 처리 — 저장한 뒤 처리 전에 죽으면, 새 소비자는 저장된 위치부터 읽는다. 저장과 처리 사이의 메시지는 처리되지 않는다. 문서는 이것을 at-most-once 라고 부른다
- 읽기 → 처리 → **위치 저장** — 처리한 뒤 저장 전에 죽으면, 새 소비자가 같은 메시지를 다시 처리한다. 문서는 이것을 at-least-once 라고 부른다

자동 커밋(`enable.auto.commit=true`, 4.4 기본값, 주기 `auto.commit.interval.ms=5000`)이 어느 쪽인지는 쓰는 방식에 달렸다. [KafkaConsumer javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html) 은 `poll()` 이 돌려준 데이터를 다음 `poll()` 이나 `close()` 전에 다 처리하면 자동 커밋으로도 at-least-once 가 된다고 쓴다. 그러지 않으면 커밋된 오프셋이 실제 처리 위치를 앞질러 레코드를 놓칠 수 있다.

설계 문서는 at-least-once 의 중복을 받아들이는 흔한 방법도 같이 적는다. 메시지에 기본 키가 있으면 같은 메시지를 두 번 받아도 같은 레코드를 같은 값으로 덮어쓸 뿐이라 결과가 같다. 이 블로그의 [멱등 소비자 글](/Messaging/Kafka-멱등-소비자란.html)이 `event_id` UNIQUE 제약으로 중복 저장을 막은 것이 이 방식이다.

자동 커밋과 수동 커밋의 세부 동작은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)에서 다뤘다.

## 멱등 프로듀서의 보장 범위: 세션·파티션·재전송·PID 만료

멱등 프로듀서(idempotent producer)는 생산자가 재시도할 때 같은 메시지가 로그에 두 번 쓰이는 것을 막는다. PID(producer ID)와 파티션별 순번으로 중복을 거르는 규칙, 설정 조건, `max.in.flight.requests.per.connection` 과의 관계, 3.0 기본값 변경(KIP-679)과 KAFKA-13598 버그 이력은 [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)에서 다뤘다. 여기서는 보장 범위만 본다.

멱등 프로듀서의 보장은 한 프로듀서 세션, 한 파티션 안으로 한정된다.

- 세션 — 프로듀서 인스턴스가 새로 뜨면 PID 도 새로 받는다. [KIP-98](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging)(KIP 는 Kafka Improvement Proposal, Kafka 의 기능 변경 제안서)은 "we can only guarantee idempotent production within a single producer session" 이라고 쓴다
- 파티션 — 여러 파티션에 걸친 쓰기는 보장하지 않는다. KIP-98 은 이것이 필요하면 "stronger transactional guarantees" 가 필요하다고 쓴다
- 애플리케이션 재전송 — 생산자 라이브러리가 아니라 애플리케이션 코드가 같은 메시지를 다시 `send()` 하면 걸러지지 않는다
- PID 만료 — 브로커 설정 `producer.id.expiration.ms` 기본값은 1일이다. [브로커 설정 문서](https://kafka.apache.org/44/configuration/broker-configs/)는 그 PID 의 마지막 쓰기가 보존 설정으로 삭제되면 더 일찍 만료될 수 있다고 쓴다

`acks=all` 의 확인 대상은 현재 ISR(동기화된 복제본 집합) 전원이다. 그래서 `min.insync.replicas` 와 같이 써야 하고, 이 내용은 [4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)에서 다뤘다.

## 트랜잭션은 여러 파티션 쓰기와 오프셋 커밋을 한 단위로 묶는다

KIP-98 은 트랜잭션이 필요한 경우를 consume-transform-produce(읽고 → 변환하고 → 쓰는) 파이프라인으로 설명한다. 한 입력 메시지를 처리해 여러 파티션에 결과를 쓰고, 입력 오프셋도 커밋해야 한다. 이 셋 중 일부만 반영되면 중복이나 유실이 생긴다. 트랜잭션은 이 쓰기들을 모두 반영되거나 모두 버려지는 한 단위로 만든다.

### 설정

[설계 문서의 Using Transactions 절](https://kafka.apache.org/44/design/design/)에 따르면 `transactional.id` 는 생산자에만 있는 설정이다. 소비자 쪽에는 `isolation.level` 과 `enable.auto.commit` 두 설정이 필요하다. `group.id` 는 아래 예제의 `subscribe()` 에 필요하고, `auto.offset.reset` 은 재시작 때문에 더했다.

```properties
# 생산자 — 재시작해도 같은 값을 쓴다. 동시에 도는 인스턴스끼리는 다른 값을 준다.
# 같으면 나중에 뜬 쪽이 먼저 뜬 쪽을 쓰지 못하게 막는다(펜싱). 이 값이 있으면 enable.idempotence 도 켜진 것으로 본다
transactional.id=order-processor-1

# 소비자 — 재시작해도 같은 그룹 ID 를 쓴다. 바뀌면 커밋된 오프셋을 찾지 못해 처음부터 다시 읽는다
group.id=order-processor
# 중단된 트랜잭션의 메시지를 거르고, 오프셋은 트랜잭션 안에서 커밋한다
isolation.level=read_committed
enable.auto.commit=false
# 커밋된 오프셋이 아직 없을 때 처음부터 읽는다. 기본값은 latest
auto.offset.reset=earliest
```

`transactional.id` 는 프로듀서 세션을 넘어서는 보장을 위한 값이다. [생산자 설정 문서](https://kafka.apache.org/44/configuration/producer-configs/)는 같은 `transactional.id` 를 쓰는 이전 트랜잭션이 끝난 뒤에야 새 트랜잭션을 시작하게 해 준다고 설명한다. 멱등 프로듀서의 세션 한계를 이 값이 메운다.

같이 알아 둘 기본값과 조건이다 (4.4 문서).

- `transaction.timeout.ms` (생산자) — 60000. 트랜잭션은 첫 파티션이 추가된 시점에 시작한 것으로 본다
- `transaction.max.timeout.ms` (브로커) — 900000(15분). 생산자 값이 이보다 크면 `InvalidTxnTimeoutException`
- 브로커 수 — 생산자 설정 문서는 "by default, transactions require a cluster of at least three brokers" 라고 쓴다
- 내구성 권고 — KafkaProducer javadoc 은 `replication.factor` 3 이상, `min.insync.replicas` 2 를 권한다
- 열린 트랜잭션 수 — 한 프로듀서에 열린 트랜잭션은 하나뿐이다

### 호출 순서

KIP-98 은 생산자에 메서드 다섯 개를 추가했다. KIP 문서의 `sendOffsets` 는 실제 API 에서 `sendOffsetsToTransaction` 이다.

1. `initTransactions()` — 시작할 때 한 번. 같은 `transactional.id` 의 이전 인스턴스가 열어 둔 트랜잭션이 있으면 중단시키고, 커밋 중이던 것은 끝날 때까지 기다린다
2. `beginTransaction()` — 트랜잭션 시작
3. `send()` — 결과를 여러 파티션에 쓴다
4. `sendOffsetsToTransaction(offsets, groupMetadata)` — 입력 오프셋을 이 트랜잭션의 일부로 커밋한다. 트랜잭션이 커밋돼야만 이 오프셋도 커밋된 것으로 친다
5. `commitTransaction()` 또는 `abortTransaction()`

주문을 읽어 바꿔 쓰는 처리 한 번을 코드로 옮기면 이렇다. `initTransactions()` 는 프로듀서를 만든 직후 한 번만 부른다.

```java
// 시작할 때 한 번: producer.initTransactions(); consumer.subscribe(List.of("orders-in"));
// TimeoutException·InterruptException 은 org.apache.kafka.common.errors 의 것이다. log 는 SLF4J Logger 다
static void processOnce(KafkaConsumer<String, String> consumer,
                        KafkaProducer<String, String> producer) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofSeconds(1));
    if (records.isEmpty()) return;

    boolean committing = false;
    producer.beginTransaction();
    try {
        Map<TopicPartition, OffsetAndMetadata> offsets = new HashMap<>();
        for (ConsumerRecord<String, String> r : records) {
            producer.send(new ProducerRecord<>("orders-out", r.key(), r.value().toUpperCase()));
            // 커밋할 값은 "다음에 읽을" 오프셋이다
            offsets.put(new TopicPartition(r.topic(), r.partition()),
                        new OffsetAndMetadata(r.offset() + 1));
        }
        producer.sendOffsetsToTransaction(offsets, consumer.groupMetadata());
        committing = true;
        producer.commitTransaction();
    } catch (ApplicationRecoverableException | OutOfOrderSequenceException
            | UnsupportedVersionException | AuthorizationException e) {
        throw e;   // 이 프로듀서로는 복구할 수 없다 (ProducerFencedException 도 여기 들어온다)
    } catch (RuntimeException e) {
        if (committing && (e instanceof TimeoutException || e instanceof InterruptException)) {
            throw e;   // 커밋됐는지 모른다. 여기서 abort 는 할 수 없다
        }
        log.warn("트랜잭션을 중단하고 되감는다", e);
        producer.abortTransaction();
        // 되감지 않으면 poll 위치가 이미 앞으로 가 있어 이 묶음을 건너뛴다
        for (TopicPartition tp : records.partitions()) {
            consumer.seek(tp, records.records(tp).get(0).offset());
        }
    }
}
```

`processOnce` 가 예외를 던지면 부르는 쪽은 프로듀서와 소비자를 닫고 새로 만든다. 새 소비자는 커밋된 오프셋부터 읽으므로 `seek` 가 필요 없다. 첫 커밋 전에 실패했다면 커밋된 오프셋이 없어 `auto.offset.reset` 을 따른다. 4.4.0 에서 첫 커밋 전에 소비자를 바꿔 보니, 기본값 `latest` 는 실패한 묶음을 건너뛰었고 `earliest` 는 다시 읽었다. `ApplicationRecoverableException` 이 없는 구버전 클라이언트에서는 그 자리에 `ProducerFencedException` 을 쓴다.

**중단할 때 `abortTransaction()` 만 부르면 같은 프로세스는 그 묶음을 다시 읽지 않는다.** 트랜잭션을 중단하면 이번에 보낸 오프셋은 커밋되지 않는다. 그런데 소비자 객체가 메모리에 든 읽기 위치는 이미 앞으로 간 채 남는다. 그래서 `seek` 로 직접 되감는다.

값이 null 인 레코드처럼 매번 실패하는 메시지가 있으면 이 코드는 같은 묶음을 끝없이 되풀이한다. 재시도 횟수 상한이나 DLQ([6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html))는 따로 만들어야 한다.

2026-12-30 에 kafka-clients 4.4.0 과 단일 브로커 4.4.0 으로 돌려 봤다(브로커가 하나라 `transaction.state.log` 의 복제 수와 min ISR 을 1로 낮췄다). 메시지 두 건을 넣고, 처음 두 번은 전송 뒤 일부러 예외를 던지고 세 번째에 커밋했다. 출력 토픽을 두 격리 수준으로 읽은 결과다. `오프셋:값` 형식이다.

```text
read_committed   [6:A, 7:B]
read_uncommitted [0:A, 1:B, 3:A, 4:B, 6:A, 7:B]
```

중단된 두 번의 메시지는 로그에 남아 있고, `read_committed` 만 그것을 걸러 냈다. 빠진 오프셋 2와 5가 아래에서 볼 중단 마커 자리다.

### 커밋이 타임아웃되면 중단할 수 없다

`commitTransaction()` 이 `max.block.ms` 안에 응답을 못 받으면 `TimeoutException` 이 난다. 이때 커밋은 브로커에서 이미 끝났을 수도 있다. [KafkaProducer javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html)은 다시 부르는 것은 안전하지만 `abortTransaction` 같은 다른 동작은 할 수 없고, 재시도하지 않는다면 "the only option is to close the producer" 라고 쓴다.

같은 환경에서 커밋 직전에 브로커 프로세스를 멈춰(`max.block.ms=5000`) 확인한 결과다.

```text
commitTransaction  → TimeoutException
abortTransaction   → IllegalStateException: Cannot attempt operation `abortTransaction`
                     because the previous call to `commitTransaction` timed out and must be retried
브로커를 다시 움직인 뒤
commitTransaction  → 성공. 출력 한 건, 입력 오프셋도 커밋됨
```

재시도 대신 프로듀서와 소비자를 닫고 같은 `transactional.id` 로 새로 만들어도 출력은 한 건만 남았다. 위 코드가 커밋 타임아웃을 그냥 던지는 이유다. 어느 단계에서 났는지 가리지 않고 `RuntimeException` 을 모두 중단으로 처리하면, 이 경우 `IllegalStateException` 이 나면서 원래 예외가 가려진다.

4번에 넘기는 오프셋은 "다음에 읽을 메시지" 의 오프셋이다. 4.0 에서 그룹 ID 문자열을 받던 구형 시그니처 `sendOffsetsToTransaction(Map, String)` 은 제거됐다 ([4.4 업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/)).

### 브로커 안에서 일어나는 일

KIP-98 은 트랜잭션 코디네이터(transaction coordinator)라는 브로커 쪽 역할을 새로 두었다. 소비자 그룹에 그룹 코디네이터가 배정되듯, 생산자마다 트랜잭션 코디네이터가 배정된다. 코디네이터의 상태는 내부 토픽 `__transaction_state` 에 저장된다. 이 토픽은 트랜잭션 API 를 처음 쓸 때 만들어진다.

KIP-98 의 Data Flow 절을 순서대로 줄이면 다음과 같다.

1. 생산자가 `FindCoordinatorRequest` 로 자기 코디네이터를 찾는다
2. `InitPidRequest` 로 `transactional.id` 와 PID 의 대응을 트랜잭션 로그에 기록한다. 같은 id 의 새 인스턴스가 오면 이전 에포크(epoch, 같은 id 안에서 인스턴스 세대를 구분하는 번호)의 인스턴스를 펜싱(fencing, 더는 쓰지 못하게 막음)한다
3. 트랜잭션에서 어떤 파티션에 처음 쓸 때 `AddPartitionsToTxnRequest` 를 보낸다
4. `sendOffsetsToTransaction` 은 `__consumer_offsets` 에 오프셋을 쓰되 트랜잭션의 일부로 표시한다. 그룹 코디네이터는 PID 와 에포크로 이 요청이 좀비(펜싱된 옛 인스턴스)가 아닌지 확인한다
5. `EndTxnRequest` 를 받은 코디네이터가 트랜잭션 로그에 `PREPARE_COMMIT`(또는 `PREPARE_ABORT`)을 쓴다
6. 참여한 각 파티션의 리더에 커밋(또는 중단) 마커를 쓴다
7. 트랜잭션 로그에 `COMMITTED`(또는 `ABORTED`)를 쓴다

4.4 브로커의 관련 기본값은 `transaction.state.log.num.partitions=50`, `transaction.state.log.replication.factor=3`, `transaction.state.log.min.isr=2`, `transactional.id.expiration.ms=604800000`(7일)이다. 진행 중인 트랜잭션의 id 는 만료되지 않는다.

### 커밋 마커가 오프셋을 하나 차지한다

6번의 마커는 일반 메시지가 아니라 컨트롤 레코드(control record)다. [메시지 형식 문서](https://kafka.apache.org/44/implementation/message-format/)에 따르면 레코드 배치 헤더의 `isControlBatch` 비트가 켜진 배치 안에 레코드 하나로 들어가고, 타입 0 이 ABORT, 1 이 COMMIT 이다. 문서는 "Control records should not be returned to applications" 라고 쓴다.

애플리케이션에는 돌려주지 않지만 로그에서 오프셋은 차지한다. 그래서 트랜잭션을 쓰는 토픽을 읽으면 오프셋 번호가 건너뛴다. KafkaConsumer javadoc 도 "offsets are not guaranteed to be consecutive" 라고 쓰고, 그 예로 압축된 토픽과 트랜잭션으로 쓴 레코드를 든다.

### 실패했을 때

설계 문서는 가장 단순한 정책으로 "생산자와 소비자 객체를 버리고 새로 만들어 처음부터 시작" 하는 것을 든다. 이미 커밋된 오프셋부터 다시 읽게 되므로 되감기를 직접 하지 않아도 된다. 첫 커밋 전이면 앞에서 본 `auto.offset.reset` 이 시작 위치를 정한다.

`TimeoutException` 은 난 자리에 따라 다르게 다룬다.

- `send()`·`sendOffsetsToTransaction()` 단계 — 트랜잭션을 중단하고 되감는다. 4.0 업그레이드 노트도 타임아웃을 진행 중인 트랜잭션을 중단할 이유로 다루라고 쓴다. KIP-890 에서 들어온 `TransactionAbortableException` 도 같은 쪽이다
- `commitTransaction()` 단계 — 앞 절에서 본 대로 중단할 수 없다. 커밋을 재시도하거나 프로듀서를 닫는다

4.4 설계 문서에는 트랜잭션 예외를 `RetriableException`, `RefreshRetriableException`, `AbortableException`, `ApplicationRecoverableException`, `InvalidConfigurationException`, `KafkaException` 으로 나눈 설명이 있다. 이 분류는 4.0 설계 문서에는 없고 4.1 문서부터 나타난다. 4.0 업그레이드 노트는 KIP-1050 을 근거로 언급한다.

## 소비자가 read_committed 를 켜지 않으면 중단된 트랜잭션도 읽는다

생산자가 트랜잭션을 써도 소비자 기본값은 그대로다. [소비자 설정 문서](https://kafka.apache.org/44/configuration/consumer-configs/)의 `isolation.level` 설명을 옮긴다.

- `read_committed` — `poll()` 이 트랜잭션 메시지 중에서는 커밋된 것만 돌려준다
- `read_uncommitted` (기본값) — 중단된 트랜잭션의 메시지까지 모두 돌려준다
- 트랜잭션 없이 쓴 메시지는 두 모드 모두에서 그대로 돌려준다

### 열린 트랜잭션이 뒤 메시지를 막는다

`read_committed` 소비자는 LSO(last stable offset) 까지만 읽는다. 문서의 표현은 "the one less than the offset of the first open transaction" 이고, 진행 중인 트랜잭션이 있으면 HW(high watermark, 복제가 끝나 소비자에게 보일 수 있는 끝)까지 읽지 못한다고 쓴다.

- 열린 트랜잭션에 속한 메시지 뒤에 있는 메시지는, 그 트랜잭션과 무관한 메시지라도 트랜잭션이 끝날 때까지 보류된다 ("will be withheld until the relevant transaction has been completed")
- 생산자가 죽거나 트랜잭션을 오래 열어 두면 그 파티션을 읽는 `read_committed` 소비자가 멈춘다
- 브로커의 `transaction.max.timeout.ms` 는 이것을 막으려는 상한이다. 설명이 "can stall consumers reading from topics included in the transaction" 이다

KIP-98 초안에는 "트랜잭션의 메시지를 다 볼 때까지 소비자에 버퍼링한다" 는 설계가 있었다. 현재 KafkaConsumer javadoc 은 "There is no client-side buffering in read_committed mode" 라고 쓴다. 클라이언트가 모아 두는 것이 아니라, 소비자가 읽을 수 있는 끝 오프셋 자체가 열린 트랜잭션의 첫 메시지에서 멈춘다.

### 소비자 쪽 보장은 생산자 쪽보다 약하다

KIP-98 은 "we cannot guarantee that all the messages of a committed transaction will be consumed all together" 라고 쓴다. 커밋된 트랜잭션이라도 소비자가 그 메시지를 한꺼번에 다 받는다는 보장이 없다. 이유로 네 가지를 든다.

- 압축(compaction)이 트랜잭션의 일부 메시지를 같은 키의 새 값으로 덮어쓸 수 있다
- 트랜잭션이 로그 세그먼트(segment, 로그를 나눠 저장하는 파일 단위) 경계에 걸칠 수 있다. 오래된 세그먼트가 지워지면 트랜잭션 앞부분이 사라질 수 있다
- 소비자가 트랜잭션 중간 오프셋으로 이동(seek)할 수 있다
- 소비자가 트랜잭션에 참여한 파티션 중 일부만 읽을 수 있다

앞의 두 가지는 보존 정책과 로그 압축에서 생기는 일이라 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)과 이어진다.

## 버전에 따라 바뀐 것: KIP-447 과 KIP-890

트랜잭션의 동작은 몇 번의 KIP 로 바뀌었다. 버전은 조사에서 직접 확인한 것만 적었다.

| KIP | 바뀐 것 | 버전 |
|---|---|---|
| [KIP-98](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging) | 멱등 프로듀서, 트랜잭션, 컨트롤 메시지 도입 | 0.11.0.0 |
| [KIP-447](https://cwiki.apache.org/confluence/display/KAFKA/KIP-447%3A+Producer+scalability+for+exactly+once+semantics) | 소비자 그룹 메타데이터로 펜싱 | 2.5.0 (브로커 2.5 이상 필요, Kafka Streams 적용은 2.6.0) |
| [KIP-890](https://cwiki.apache.org/confluence/display/KAFKA/KIP-890%3A+Transactions+Server-Side+Defense) Part 1 | 트랜잭션에 추가되지 않은 파티션으로의 쓰기 검증 | 3.6.0 |
| KIP-890 Part 2 | 트랜잭션마다 에포크 증가, 서버 쪽 파티션 추가 (트랜잭션 프로토콜 v2) | 4.0 |

### KIP-447: 입력 파티션마다 프로듀서를 두지 않아도 된다

KIP-447 이전에는 트랜잭션 코디네이터가 소비자 그룹을 몰랐다. 소비자 그룹에서는 리밸런싱으로 파티션의 주인이 바뀌는데, KIP 원문은 트랜잭션 프로듀서 쪽은 할당이 고정돼 있다고 가정했다고 쓴다("assignments are assumed to be static"). 그래서 입력 파티션마다 프로듀서를 따로 두는 구조가 쓰였고, KIP 는 이것이 "does not scale well as the number of input partitions increases" 라고 쓴다.

2.5.0 부터는 `sendOffsetsToTransaction(offsets, ConsumerGroupMetadata)` 로 그룹의 세대(generation) 정보까지 넘겨 펜싱한다. 설계 문서는 소비자 인스턴스 하나에 프로듀서 하나를 권한다. 이 펜싱은 오프셋을 Kafka 그룹 코디네이터에 저장할 때만 성립한다. KIP-447 은 펜싱을 위해 트랜잭션 오프셋을 다른 외부 시스템이 아니라 Kafka 에 저장해야 한다고 쓴다.

### KIP-890: 끝나지 않는 트랜잭션을 막는다

KIP-890 의 동기는 LSO 가 갱신되지 않아 `read_committed` 소비자가 멈추고, 압축 토픽이면 로그 정리도 멈추는 "hanging transaction" 이다. 늦게 도착한 메시지가 이미 중단된 트랜잭션 뒤의 다음 트랜잭션에 섞여 들어가는 경우가 원인으로 적혀 있다.

- 3.6.0 (Part 1) — 데이터 파티션 쪽에서 쓰기가 트랜잭션에 등록된 것인지 검증한다. 기본으로 켜져 있고, 4.4 브로커 설정 `transaction.partition.verification.enable` 기본값도 true 다 ([3.9 업그레이드 노트](https://kafka.apache.org/39/getting-started/upgrade/))
- 4.0 (Part 2) — 커밋·중단 마커마다 프로듀서 에포크를 올려 트랜잭션을 구분하고, `AddPartitionsToTxn` 호출 없이 첫 produce 요청에서 파티션을 트랜잭션에 넣는다

[운영 문서의 트랜잭션 프로토콜 절](https://kafka.apache.org/44/operations/transaction-protocol/)에 따르면 서버에서 `transaction.version=2` 로 새 프로토콜을 켜고, 4.0 이상 생산자 클라이언트는 서버에서 켜져 있으면 새 프로토콜을 쓴다. 구형 클라이언트는 Part 1 의 서버 쪽 검증만 받는다. 4.0 업그레이드 노트는 4.0 업그레이드를 finalize 하면 새 프로토콜이 켜진다고 쓰고, 운영 문서는 다운그레이드도 안전하다고 쓴다.

운영할 때 볼 것이 하나 더 있다. Kafka 4.2.1 노트에 트랜잭션 프로듀서를 쓰는 클러스터에서 클라이언트를 롤링 업그레이드할 때 `UnsupportedVersionException` 이 나던 문제(KAFKA-20322)가 고쳐졌다고 적혀 있다.

## 외부 DB 쓰기와 Kafka 트랜잭션의 보장 범위

설계 문서의 결론 문장이다.

> Kafka supports exactly-once delivery in Kafka Streams, and the transactional producer and the consumer using read-committed isolation level can be used generally to provide exactly-once delivery when reading, processing and writing data on Kafka topics. Exactly-once delivery for other destination systems generally requires cooperation with such systems, but Kafka provides the primitives which makes implementing this feasible (see also Kafka Connect).

Kafka 토픽에서 읽고 처리해 Kafka 토픽에 쓰는 구간은 트랜잭션 프로듀서와 `read_committed` 소비자로 exactly-once 를 만들 수 있다. 다른 대상 시스템까지 가려면 그 시스템의 협조가 필요하다는 뜻이다.

처리 결과를 DB 에 쓰는 소비자라면, 문서가 드는 방법은 오프셋을 결과와 같은 곳에 저장하는 것이다.

- 설계 문서 — 소비자 위치와 출력 사이에 2단계 커밋(two-phase commit)을 두는 고전적 방법 대신, 소비자가 오프셋을 출력과 같은 곳에 저장하는 편이 더 단순하다고 쓴다. 예로 HDFS 에 데이터와 읽은 오프셋을 함께 쓰는 Kafka Connect 커넥터를 든다
- KafkaConsumer javadoc 의 Storing Offsets Outside Kafka 절 — 결과와 오프셋을 DB 의 한 트랜잭션으로 함께 커밋하면 기본 at-least-once 보다 강한 exactly-once 를 얻는다고 쓴다. 이때 `enable.auto.commit=false` 로 두고, 재시작하면 DB 에 저장한 오프셋을 읽어 `seek()` 로 위치를 되돌려야 한다. 파티션을 자동으로 할당받는다면 `ConsumerRebalanceListener` 의 `onPartitionsAssigned` 에서도 같은 일을 한다. 파티션을 빼앗긴 소비자가 처리하던 묶음을 늦게 커밋하면 결과가 두 번 들어간다. DB 의 오프셋이 이 묶음을 읽기 시작한 위치 그대로일 때만 갱신하고, 아니면 결과까지 롤백한다

이 방식은 KIP-447 의 펜싱과는 다른 경로다. 앞에서 본 대로 Kafka 트랜잭션의 그룹 펜싱은 오프셋을 Kafka 에 저장할 때만 성립한다.

보조 출처 두 개가 같은 경계를 보여 준다.

- (보조) [Spring Kafka 문서](https://docs.spring.io/spring-kafka/reference/kafka/exactly-once.html)는 read → process → write 순서가 정확히 한 번 완료된다고 쓰면서, 괄호로 "The read and process have at least once semantics" 라고 덧붙인다. [트랜잭션 동기화 절](https://docs.spring.io/spring-kafka/reference/kafka/transactions.html)은 DB 트랜잭션이 커밋된 뒤 Kafka 트랜잭션이 커밋된다고 설명한다. 두 커밋 사이에서 실패하면 둘이 어긋날 수 있다는 것은 이 순서에서 나온 추론이다. 문서의 문장은 아니다
- (보조) [Debezium 블로그](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/)는 Kafka 가 분산(XA) 트랜잭션에 참여하지 않아서 서비스 DB 와 Kafka 를 한 트랜잭션으로 묶을 수 없다고 쓴다

DB 와 Kafka 의 이중 쓰기(dual write)를 다루는 [KIP-939](https://cwiki.apache.org/confluence/display/KAFKA/KIP-939%3A+Support+Participation+in+2PC) 는 상태가 Accepted 이고, 외부 트랜잭션 코디네이터가 Kafka 트랜잭션을 2단계 커밋에 참여시키는 내용이다. 관련 설정 `transaction.two.phase.commit.enable` (기본 false)은 4.0 문서에는 없고 4.1 문서에 처음 나타난다. 일반적인 생산자·소비자 설정만으로 쓰는 exactly-once 에는 DB 가 들어가지 않는다.

DB 쓰기와 이벤트 발행을 묶는 아웃박스 패턴은 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

## Kafka Streams 의 exactly_once_v2

Kafka Streams 는 읽기·처리·쓰기를 라이브러리 안에서 트랜잭션으로 묶는다. [core-concepts 문서](https://kafka.apache.org/44/streams/core-concepts/)는 입력 토픽 오프셋 커밋, 상태 저장소 갱신, 출력 토픽 쓰기를 원자적으로 끝낸다고 쓴다. 보장 범위도 같은 문서가 정한다. 소스 Kafka 토픽에서 읽은 레코드의 처리 결과가 출력 Kafka 토픽과 상태 저장소에 정확히 한 번 반영된다는 것이다.

[Streams 설정 문서](https://kafka.apache.org/44/configuration/kafka-streams-configs/)의 관련 값이다.

```properties
# 기본값은 at_least_once. exactly_once_v2 는 브로커 2.5 이상 필요
processing.guarantee=exactly_once_v2
# 지정하지 않으면 exactly_once_v2 일 때 100, 그 외에는 30000 (ms)
# commit.interval.ms=100
```

`processing.guarantee` 를 `exactly_once_v2` 로 바꾸는 한 줄이고, 주석의 `commit.interval.ms` 는 기본값이 보장 수준에 따라 달라진다는 것을 보이려고 적었다. 설정 문서는 exactly-once 처리에 기본적으로 브로커가 3대 이상 필요하다고도 쓴다. 커밋 때 출력이 함께 커밋되므로 `read_committed` 로 읽는 다운스트림 소비자는 커밋 주기만큼 늦게 본다고 추론할 수 있다.

이력은 core-concepts 문서와 [Streams 업그레이드 가이드](https://kafka.apache.org/44/streams/upgrade-guide/)에 있다.

- 2.6.0 — 개선된 구현 "exactly-once v2" 추가. 브로커 2.5.0 이상 필요
- 3.0 — KIP-732 로 첫 버전(`exactly_once`)을 deprecated 로 바꾸고, `exactly_once_beta` 를 `exactly_once_v2` 로 개명
- 4.0 — eos-v1 지원 제거. exactly-once 를 쓰려면 브로커가 2.5 이상이어야 한다

Streams 도 경계는 같다. [Streams 설정 문서의 예외 핸들러 절](https://kafka.apache.org/44/streams/developer-guide/config-streams/)은 프로세서 안에서 외부 시스템에 직접 쓴 것을 "side effects that are invisible to the Kafka Streams runtime library" 라고 부르고, 이 쓰기는 Streams 의 end-to-end 보장을 받지 못한다고 쓴다.

같은 업그레이드 가이드의 4.3.0 절은 상태 저장소를 트랜잭션으로 다루는 KIP-892 의 사전 작업(KIP-1035)을 언급하면서, 4.3 에서도 EOS(exactly-once semantics) 장애 시 상태 저장소를 지우고 changelog 토픽(상태 저장소를 다시 채울 때 읽는 변경 기록)에서 전부 복원하는 동작은 그대로라고 쓴다.

## at-least-once 와 멱등 소비자를 계속 쓰는 경우

- 처리 결과가 DB, 외부 API, 메일 발송처럼 Kafka 밖으로 나가면 Kafka 트랜잭션은 그 쓰기를 되돌리지 못한다. 이 구간의 중복은 소비자가 멱등하게 처리하거나, 오프셋을 결과와 같은 저장소에 조건부로 함께 커밋하고 그 위치에서 재개해야 막힌다
- 트랜잭션은 브로커 쪽 비용을 늘린다. 기본 조건이 브로커 3대이고, 코디네이터와 `__transaction_state` 토픽, 커밋 마커가 추가된다
- `read_committed` 소비자는 열린 트랜잭션 뒤의 메시지를 받지 못한다. 트랜잭션이 길어지면 소비 지연이 그만큼 늘어난다
- 트랜잭션을 쓰는 쪽은 생산자 하나가 아니라 생산자·소비자 설정, 예외 처리, 브로커 버전까지 맞춰야 한다

앞에서 본 멱등 소비자 글의 소비자도 결과를 DB 에 쓰는 경우다.

## 확인하지 못한 것

- 성능 — 위 예시는 동작만 확인했고 시간은 재지 않아 성능 수치는 넣지 않았다
- `transactional.id` 로 트랜잭션 코디네이터(`__transaction_state` 의 어느 파티션)가 정해지는 계산 규칙 — KIP-98 본문은 "each producer is assigned" 까지만 쓴다
- LSO 의 정확한 경계 — 문서 문장("one less than the offset of the first open transaction")을 그대로 옮겼고 더 풀어 쓰지 않았다
- KIP-939(2PC 참여)의 도입 버전 — 설정이 4.1 문서에 처음 나타나는 것까지만 확인했고, 릴리스 노트와 업그레이드 노트에서는 KIP-939 언급을 찾지 못했다
- KIP-1050(트랜잭션 예외 분류) — 4.0 업그레이드 노트의 언급만 확인했고 KIP 페이지는 열지 못했다
- KIP-129(Streams exactly-once) 의 세부 메커니즘 — KIP 본문을 읽지 않아 인용하지 않았다
- Streams EOS 에서 다운스트림이 보는 지연 — 커밋 주기와 연결한 것은 추론이고 재 보지 않았다

## 정리

- 공식 정의는 at-most-once(잃을 수 있고 다시 보내지 않음), at-least-once(잃지 않고 다시 보낼 수 있음), exactly-once(정확히 한 번 처리) 셋이다. 설계 문서가 말하는 기본은 at-least-once 다
- 소비자는 오프셋을 처리 전에 저장하면 at-most-once, 처리 뒤에 저장하면 at-least-once 가 된다
- 멱등 프로듀서는 생산자 재시도의 중복을 막는다. 범위는 한 프로듀서 세션·한 파티션이고, 애플리케이션이 직접 다시 보낸 것은 못 막는다. 기본값은 3.0(KIP-679)부터다
- 트랜잭션은 `transactional.id` 로 세션을 넘고, 여러 파티션 쓰기와 입력 오프셋 커밋을 한 단위로 묶는다. 커밋 마커가 오프셋을 차지해 오프셋 번호가 건너뛴다
- 소비자 기본값은 `read_uncommitted` 라 중단된 트랜잭션도 읽는다. `read_committed` 는 열린 트랜잭션 뒤의 메시지를 보류한다
- 2.5.0(KIP-447)부터 그룹 메타데이터로 펜싱하고, 4.0(KIP-890 Part 2)부터 새 트랜잭션 프로토콜을 쓰면 트랜잭션마다 에포크를 올린다
- 이 보장은 Kafka 토픽 → 처리 → Kafka 토픽 구간이다. 외부 DB 는 오프셋을 조건부로 같이 저장해 그 위치에서 재개하거나 멱등 소비자로 따로 막는다

### 연재 목록

1. [Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)
2. [Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)
3. [Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)
4. [Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)
5. Kafka 5편 · 전달 보장 수준과 트랜잭션 (이 글)
6. [Kafka 6편 · 보존 기간·로그 압축·재처리](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)
