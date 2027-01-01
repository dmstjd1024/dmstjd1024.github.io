---
title:  "Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정"
subtitle: "Kafka 4.4.0 기준으로 프로듀서가 파티션을 고르는 순서, 배치와 압축 설정, acks 값별 응답 시점, 재시도에서 생기는 중복·순서 문제와 멱등 프로듀서를 정리했다"
description: "Kafka 4.4.0 기준으로 프로듀서가 파티션을 고르는 순서, 배치와 압축 설정, acks 값별 응답 시점, 재시도에서 생기는 중복·순서 문제와 멱등 프로듀서를 정리했다"

categories:
  - Messaging
tags:
  - Kafka
  - 멱등성

date: 2026-12-17 16:02
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
## 결론부터

Kafka 4.4.0 기준이다.

- 파티션은 `명시한 파티션 → 사용자 정의 파티셔너 → 키 해시 → 키가 없으면 sticky` 순서로 정해진다
- 키가 없는 레코드는 2.4.0 부터 한 파티션에 붙여 보내는 sticky 방식으로 나뉜다. 3.3.0 부터는 보낸 양이 `batch.size` 바이트가 됐는지를 기준으로 파티션을 바꾼다
- 배치는 `batch.size`(바이트 상한)가 차거나 `linger.ms`(대기 시간 상한)가 지나면 전송 대상이 된다. `linger.ms` 기본값은 4.0.0 부터 5 다(이전 0)
- `acks` 기본값은 3.0.0 부터 `all` 이다. `all` 은 현재 ISR(In-Sync Replicas, 리더를 따라잡고 있는 복제본 집합) 전원의 확인을 뜻한다
- 멱등(같은 요청을 여러 번 보내도 결과가 한 번 보낸 것과 같음) 프로듀서(`enable.idempotence`)도 3.0 부터 기본값이 `true` 다. 3.0.0 과 3.1.0 에서는 버그로 이 기본값이 적용되지 않았다. 또 `acks=1` 같은 충돌 설정을 넣고 멱등을 명시하지 않으면 예외 없이 꺼진다

`acks=all` 과 `enable.idempotence=true` 는 KIP-679(KIP 는 Kafka Improvement Proposal, 변경 제안 문서)가 "the strongest delivery guarantee" 를 기본으로 두려고 3.0 에서 바꾼 값이다.

## send() 호출부터 리더 응답까지의 다섯 단계

[KafkaProducer Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html) 은 `send()` 를 이렇게 설명한다.

> The send() method is asynchronous. When called, it adds the record to a buffer of pending record sends and immediately returns.

`send()` 가 반환됐다고 브로커에 쓰인 것은 아니다. 레코드는 다음 순서로 지나간다.

1. 키와 값을 바이트로 직렬화한다
2. 보낼 파티션을 고른다 — 아래 "파티션은 네 단계 순서로 정해진다"
3. 파티션별 배치 버퍼에 쌓는다 — 아래 "배치는 batch.size 가 차거나 linger.ms 가 지나면 전송 대상이 된다"
4. 백그라운드 I/O 스레드가 전송 가능한 배치를 모아 요청을 만들고 그 파티션의 리더 브로커로 보낸다. 리더를 찾는 메타데이터 흐름은 [1편](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)에 있다
5. 리더가 `acks` 설정에 맞는 시점에 응답하고, 결과는 콜백이나 `Future` 로 돌아온다

브로커가 쓰는 데 실패했는지는 5번에서야 알 수 있고, `acks=0` 이면 그마저 알 수 없다. 파티셔너가 잘못된 번호를 돌려주거나 버퍼가 가득 차는 실패는 그 전에 클라이언트에서 난다. 재시도와 그 부작용은 뒤의 두 섹션에서 다룬다.

## 파티션은 네 단계 순서로 정해진다

4.4.0 태그의 [KafkaProducer.java](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/producer/KafkaProducer.java) 에서 `partition()` 메서드가 파티션을 고르는 순서는 다음과 같다.

| 순서 | 조건 | 결정 방식 |
|---|---|---|
| 1 | 레코드에 파티션 번호를 직접 넣었다 | 그 번호를 쓴다 |
| 2 | `partitioner.class` 에 사용자 정의 파티셔너를 지정했다 | 그 파티셔너가 고른다. 음수를 돌려주면 `IllegalArgumentException` |
| 3 | 키가 있고 `partitioner.ignore.keys` 가 `false`(기본값) | 키 바이트의 해시로 고른다 |
| 4 | 그 밖의 경우(키 없음 등) | 프로듀서 내장 sticky 로직이 고른다 |

3번의 해시는 [BuiltInPartitioner.java](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/producer/internals/BuiltInPartitioner.java) 에 이렇게 들어 있다.

```java
return Utils.toPositive(Utils.murmur2(serializedKey)) % numPartitions;
```

직렬화한 키에 murmur2 해시를 적용하고, 양수로 바꾼 뒤 파티션 수로 나눈 나머지를 파티션 번호로 쓴다는 뜻이다. [설정 문서](https://kafka.apache.org/44/configuration/producer-configs/) 본문은 "choose a partition based on a hash of the key" 까지만 쓰고 murmur2 라는 이름은 소스에만 나온다.

이 식에서 두 가지가 따라 나온다.

- 같은 키는 같은 파티션으로 간다. 그래서 소비자는 같은 키의 레코드를 로그에 쓰인 순서대로 읽는다(파티션 안에서만 순서가 보장되는 구조는 [1편](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html) 참고). 재시도로 쓰이는 순서 자체가 바뀌는 경우는 뒤에서 다룬다
- 이 성질은 **파티션 수가 그대로일 때만** 성립한다. 식이 `% numPartitions` 이므로 파티션을 늘리면 같은 키가 다른 파티션으로 갈 수 있다. [운영 문서](https://kafka.apache.org/44/operations/basic-kafka-operations/)도 파티션 수를 늘리면 "messages with the same key may be routed to different partitions after the expansion" 이라고 적는다

### 키가 없는 레코드: 라운드로빈에서 sticky 로

키 없는 레코드를 나누는 방식은 세 번 바뀌었다.

| 버전 | 변경 | 근거 |
|---|---|---|
| 2.4 이전 | 레코드마다 라운드로빈 | [KIP-480](https://cwiki.apache.org/confluence/display/KAFKA/KIP-480%3A+Sticky+Partitioner) Motivation |
| 2.4.0 | 새 배치를 만들 때까지 한 파티션에 붙는 sticky 방식 | KIP-480 (KAFKA-8601) |
| 3.3.0 | `batch.size` 바이트를 보낼 때마다 전환하고, 느린 브로커의 파티션에는 덜 보내는 적응형 방식 | [KIP-794](https://cwiki.apache.org/confluence/display/KAFKA/KIP-794%3A+Strictly+Uniform+Sticky+Partitioner) (KAFKA-10888) |
| 4.0.0 | `DefaultPartitioner`·`UniformStickyPartitioner` 클래스 제거. 로직은 KafkaProducer 안에 있고 `partitioner.class` 기본값은 null | [4.x 업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/) |

KIP-480 이 라운드로빈을 버린 이유는 배치 크기다. 레코드마다 파티션을 바꾸면 파티션별 배치가 잘게 쪼개진다. 한 파티션에 붙어 배치를 채우면 더 큰 배치가 만들어지고 지연도 줄어든다고 KIP 는 쓴다.

> By "sticking" to a partition until the batch is full (or is sent when linger.ms is up), we can create larger batches and reduce latency in the system compared to the default partitioner.

KIP-794 는 KIP-480 방식의 결함을 고쳤다. 새 배치를 만들 때마다 파티션을 바꾸는 방식을 두고 KIP 는 이렇게 적는다.

> it actually distributes more records to slower brokers and can cause "runaway" problems

그래서 3.3.0 부터는 배치 생성 시점이 아니라 `batch.size` 바이트를 보낸 시점에 파티션을 바꾼다. 4.4.0 소스(`BuiltInPartitioner.updatePartitionInfo`)를 보면 `batch.size` 바이트가 쌓였을 때 배치가 아직 전송 준비 전이면 전환을 미루고, `batch.size` 의 2배에서 강제로 바꾼다. 리더가 없는 파티션은 후보에서 빠진다.

관련 설정은 넷이다.

| 설정 | 4.4 기본값 | 하는 일 |
|---|---|---|
| `partitioner.adaptive.partitioning.enable` | `true` | 빠른 브로커의 파티션에 더 많이 보낸다 |
| `partitioner.availability.timeout.ms` | `0` | 0 이면 꺼져 있다. 이 글에서는 동작을 다루지 않는다 |
| `partitioner.ignore.keys` | `false` | `true` 면 키가 있어도 해시를 쓰지 않는다. 사용자 정의 파티셔너에는 효과가 없다 |
| `partitioner.rack.aware` | `false` | 4.4.0 신규(KIP-1123, [KAFKA-19193](https://issues.apache.org/jira/browse/KAFKA-19193)). 같은 rack(브로커가 놓인 물리 위치·가용 영역 단위)에 리더가 있는 파티션을 우선한다. 하나도 없으면 사용 가능한 전체 파티션에서 고른다. `client.rack` 을 비워 두고 켜면 프로듀서 생성 시 `KafkaException`(원인은 `ConfigException`)이 난다 |

`partitioner.rack.aware` 는 앞의 선택 순서 표에서 4번에만 적용된다. 파티션을 직접 넣지 않았고 사용자 정의 파티셔너가 없으면서, 키가 없거나 `partitioner.ignore.keys=true` 인 경우다. KIP-1123 은 프로듀서와 파티션 리더가 가용 영역(availability zone)마다 고르게 퍼져 있어야 불균형이 생기지 않는다는 전제를 단다.

예전의 `UniformStickyPartitioner` 처럼 키가 있어도 sticky 로 나누고 싶다면 KIP-794 가 대체 방법을 적어 두었다.

```properties
# partitioner.class 는 지정하지 않는다
partitioner.ignore.keys=true
```

키를 무시하고 내장 sticky 로직으로 나누라는 설정이다. 이렇게 하면 같은 키의 순서 보장은 사라진다.

레코드마다 돌아가며 나누는 동작이 꼭 필요하면 `partitioner.class` 에 `RoundRobinPartitioner` 를 직접 지정해야 한다. 설정 문서는 이 클래스에 새 배치가 생길 때 분포가 고르지 않아지는 알려진 문제가 있다고 적는다(KAFKA-9965).

## 배치는 batch.size 가 차거나 linger.ms 가 지나면 전송 대상이 된다

프로듀서는 같은 파티션으로 가는 레코드를 배치로 묶고, 한 요청에 파티션별 배치를 여러 개 담아 브로커로 보낸다.

| 설정 | 4.4 기본값 | 의미 |
|---|---|---|
| `batch.size` | 16384 (바이트) | 파티션별 배치 크기의 상한. 레코드 개수가 아니다 |
| `linger.ms` | 5 | 배치가 덜 찼을 때 더 기다리는 시간의 상한 |
| `buffer.memory` | 33554432 (32 MiB) | 전송 대기 레코드를 담는 버퍼 전체 크기 |
| `max.block.ms` | 60000 | 버퍼가 가득 찼을 때 `send()` 가 막혀 기다리는 최대 시간. 넘으면 예외 |
| `max.request.size` | 1048576 | 요청 하나의 최대 크기. 압축 전 배치 크기의 상한 역할도 한다 |

`batch.size` 는 고정 크기가 아니라 상한이다. 설정 문서는 "This setting gives the upper bound of the batch size to be sent." 라고 쓰고, 0 으로 두면 배치를 아예 하지 않는다고 적는다. 너무 크게 잡으면 배치마다 그 크기의 버퍼를 미리 잡으므로 메모리가 낭비될 수 있다.

`linger.ms` 도 상한이다. 설정 문서의 설명은 이렇다.

> once we get batch.size worth of records for a partition it will be sent immediately regardless of this setting, however if we have fewer than this many bytes accumulated for this partition we will 'linger' for the specified time waiting for more records to show up.

배치가 먼저 차면 `linger.ms` 를 기다리지 않고 바로 나간다. 그래서 `linger.ms` 를 늘리는 것이 모든 레코드의 지연을 그만큼 늘리지는 않는다. Javadoc 도 부하가 높으면 `linger.ms` 와 관계없이 배치가 만들어진다고 쓴다. 반대 방향의 주의도 있다. 설정 문서는 브로커 쪽 역압(backpressure) 때문에 실제 대기 시간이 `linger.ms` 보다 길어질 수 있다고 적는다.

### linger.ms 기본값은 4.0.0 에서 0 에서 5 로 바뀌었다

[KIP-1030](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1030%3A+Change+constraints+and+default+values+for+various+configurations) 의 동기는 0 일 때의 작은 요청이다.

> When linger.ms is set to 0, Kafka effectively sends one message per batch in these cases, leading to a significant increase in the number of small requests.

4.0 업그레이드 노트는 이 변경을 "the efficiency gains from larger batches typically result in similar or lower producer latency despite the increased linger" 라고 설명한다. 배치가 커져서 얻는 효율 때문에, 기다리는 시간이 늘어도 프로듀서 지연은 비슷하거나 낮아지는 경우가 보통이라는 설명이다.
### 배치가 전송 가능해지는 조건

4.4.0 소스 [RecordAccumulator.java](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/producer/internals/RecordAccumulator.java) 의 판정식이다.

```java
boolean sendable = full || expired || exhausted || closed || flushInProgress() || transactionCompleting;
```

앞의 두 조건 말고도 네 가지가 더 있다. 하나라도 참이면 전송 대상이 된다.

- `full` — 배치가 `batch.size` 만큼 찼다
- `expired` — `linger.ms` 가 지났다
- `exhausted` — 버퍼 풀(`buffer.memory`)이 바닥났다
- `closed` — 프로듀서를 닫는 중이다
- `flushInProgress()` — `flush()` 를 호출했다
- `transactionCompleting` — 트랜잭션을 끝내는 중이다

### 압축은 배치 단위로 한다

`compression.type` 의 기본값은 `none` 이고 `gzip`, `snappy`, `lz4`, `zstd` 를 고를 수 있다. 압축은 레코드 하나씩이 아니라 배치 전체에 적용된다. 설정 문서의 문장이다.

> Compression is of full batches of data, so the efficacy of batching will also impact the compression ratio (more batching means better compression).

배치가 클수록 압축률이 좋아지므로 `batch.size`·`linger.ms` 와 압축은 같이 정하게 된다. 레벨은 `compression.gzip.level`(기본 -1), `compression.lz4.level`(기본 9), `compression.zstd.level` 로 정한다. `zstd` 는 2.1.0 에서 추가됐고(KIP-110), 업그레이드 노트는 2.1.0 이전 소비자가 `zstd` 로 압축된 토픽을 읽지 못한다고 적는다.

토픽 설정의 `compression.type` 기본값은 `producer` 로, 프로듀서가 정한 코덱을 그대로 유지한다는 뜻이다.

## acks 는 리더가 언제 응답할지를 정한다

| 값 | 리더가 응답하는 시점 | 4.4 문서가 적은 결과 |
|---|---|---|
| `0` | 기다리지 않는다 | 실패를 알 수 없어 `retries` 가 효과가 없다. 돌려받는 오프셋은 항상 -1 |
| `1` | 리더가 자기 로그에 쓴 뒤 | 팔로워가 복제하기 전에 리더가 죽으면 레코드를 잃는다 |
| `all` (`-1`과 같다) | 현재 ISR 전원이 확인한 뒤 | ISR 중 하나라도 살아 있으면 레코드를 잃지 않는다 |

기본값은 3.0.0 에서 `1` 에서 `all` 로 바뀌었다([KIP-679](https://cwiki.apache.org/confluence/display/KAFKA/KIP-679%3A+Producer+will+enable+the+strongest+delivery+guarantee+by+default)). KIP 는 이전 기본값을 두고 "the data loss can happen if the partition leader shutdown" 이라고 적었다.

`all` 이 기다리는 대상은 현재 ISR 이라서, ISR 이 줄면 기다리는 대상도 준다. 그 하한은 토픽 설정 `min.insync.replicas`(기본 1)와 복제 계수 중 작은 값이다. 설계 문서의 관련 문장, [토픽 설정의 `min.insync.replicas` 설명](https://kafka.apache.org/44/configuration/topic-configs/)이 예로 드는 조합(복제 계수 3, `min.insync.replicas=2`, `acks=all`), 그 조합의 대가는 [4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)에서 다룬다.

## 실패하면 delivery.timeout.ms 안에서 재시도한다

| 설정 | 4.4 기본값 | 의미 |
|---|---|---|
| `retries` | 2147483647 | 재시도 횟수 상한 (`Integer.MAX_VALUE`) |
| `delivery.timeout.ms` | 120000 | `send()` 반환 뒤 성공·실패를 알려줄 때까지의 시간 상한 |
| `request.timeout.ms` | 30000 | 요청 하나의 응답을 기다리는 시간 |
| `retry.backoff.ms` | 100 | 재시도 간격의 시작값. 실패할 때마다 지수로 늘어난다 |
| `retry.backoff.max.ms` | 1000 | 재시도 간격의 상한 |

`retries` 는 사실상 무제한이고, 재시도를 끊는 것은 시간이다. 설정 문서는 `retries` 를 직접 정하지 말라고 권한다.

> Users should generally prefer to leave this config unset and instead use delivery.timeout.ms to control retry behavior.

`delivery.timeout.ms` 는 2.1.0 에서 [KIP-91](https://cwiki.apache.org/confluence/display/KAFKA/KIP-91+Provide+Intuitive+User+Timeouts+in+The+Producer) 로 들어왔다. 설정 문서의 정의는 "An upper bound on the time to report success or failure after a call to send() returns." 다. 재시도를 몇 번 하든 이 시간이 지나면 실패로 보고된다. 설정 문서는 이 값이 `request.timeout.ms` 와 `linger.ms` 의 합보다 크거나 같아야 한다고 적는다. 4.4 기본값(30000 + 5 ≤ 120000)은 이 조건을 만족한다.

`request.timeout.ms` 설명에는 브로커 설정 `replica.lag.time.max.ms` 보다 크게 잡아야 불필요한 재시도로 인한 중복 가능성이 줄어든다는 문장이 있다. 두 설정의 기본값은 모두 30000 이다.

## 재시도는 중복과 순서 뒤바뀜을 만들 수 있다

재시도는 두 가지 부작용을 낳는다.

- **중복** — `enable.idempotence` 설명에 따르면 멱등이 꺼져 있을 때 "producer retries due to broker failures, etc., may write duplicates of the retried message in the stream." 재시도한 레코드가 로그에 두 번 쓰일 수 있다
- **순서 뒤바뀜** — `retries` 설명의 예시다. 같은 파티션으로 배치 두 개를 보냈는데 첫 번째가 실패해 재시도하고 두 번째가 먼저 성공하면, 두 번째 배치의 레코드가 먼저 기록된다

순서 쪽은 `max.in.flight.requests.per.connection`(기본 5, 응답을 받기 전에 한 연결로 보낼 수 있는 요청 수)과 얽혀 있다. 설정 문서의 문장이다.

> if this configuration is set to be greater than 1 and enable.idempotence is set to false, there is a risk of message reordering after a failed send due to retries (i.e., if retries are enabled); if retries are disabled or if enable.idempotence is set to true, ordering will be preserved.

멱등을 끄고 재시도를 켠 상태에서 순서를 지키려면 이 값을 1 로 둬야 한다. 4.4.0 소스에서는 값이 1 일 때만 전송 스레드가 파티션별로 한 번에 요청 하나만 보내도록 막는다. 멱등을 켜면 5 이하의 어떤 값이어도 순서가 유지된다. 이때 순서를 지키는 방법은 아래의 시퀀스 번호다.

### 브로커는 PID 와 시퀀스 번호로 멱등 프로듀서의 중복을 거른다

멱등 프로듀서는 0.11.0.0 에서 [KIP-98](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging) 로 들어왔다. KIP-98 의 설계는 이렇다.

- 프로듀서가 초기화될 때 고유한 PID(Producer ID)를 받는다. 사용자에게는 드러나지 않는다
- PID 마다, 그리고 보내는 파티션마다 시퀀스 번호가 0 부터 하나씩 올라간다
- 브로커는 PID·파티션 쌍마다 받은 시퀀스 번호를 메모리에 둔다. 새 요청의 번호가 그 쌍에서 마지막으로 커밋된 메시지의 번호보다 정확히 1 크지 않으면 거절한다
  - 더 작으면 중복 오류다
  - 더 크면 순서 오류(`OutOfOrderSequenceException`)다. 중간 레코드가 사라졌다는 뜻이고, KIP-98 은 이를 치명적(fatal) 오류로 설계했다. 4.4 Javadoc 이 적는 현재 동작은 아래 "멱등 프로듀서의 보장 범위: 내부 재시도·한 세션" 끝에 있다

4.4.0 브로커의 판정은 이 설계와 다르다([UnifiedLog.java](https://github.com/apache/kafka/blob/4.4.0/storage/src/main/java/org/apache/kafka/storage/internals/log/UnifiedLog.java), [ProducerStateEntry.java](https://github.com/apache/kafka/blob/4.4.0/storage/src/main/java/org/apache/kafka/storage/internals/log/ProducerStateEntry.java), [ProducerAppendInfo.java](https://github.com/apache/kafka/blob/4.4.0/storage/src/main/java/org/apache/kafka/storage/internals/log/ProducerAppendInfo.java)). 같은 PID·파티션에서 세대 번호(`producerEpoch`)가 같고, 기억해 둔 최근 배치와 첫 번호·끝 번호도 모두 같으면 중복으로 보고, 다시 쓰지 않고 기존 오프셋을 돌려준다. 세대는 같은데 일치하는 배치가 없고 번호도 이어지지 않으면, 번호가 작아도 `OutOfOrderSequenceException` 이다.

PID 와 시퀀스 번호는 배치 헤더의 `producerId`, `producerEpoch`, `baseSequence` 필드에 실려 간다. 같은 배치를 재시도하면 같은 시퀀스 번호로 가므로 중복으로 걸러진다.

`max.in.flight.requests.per.connection` 이 5 이하여야 하는 이유도 여기서 나온다. 설정 문서의 설명이다.

> enabling idempotence requires the value of this configuration to be less than or equal to 5, because broker only retains at most 5 batches for each producer.

브로커가 프로듀서마다 최근 배치 5개까지만 기억하므로, 그보다 많이 날려 두면 중복 판정에 쓸 기록이 밀려날 수 있다.

### 멱등 프로듀서의 보장 범위: 내부 재시도·한 세션

[KafkaProducer Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html) 의 문장이다.

> In particular producer retries will no longer introduce duplicates.

막는 것은 **프로듀서 내부 재시도로 생기는 중복**이다. 같은 Javadoc 이 한계 두 가지를 적는다.

- 애플리케이션이 직접 다시 보내는 것은 거르지 못한다 — "it is imperative to avoid application level re-sends since these cannot be de-duplicated." 새로 `send()` 를 부르면 새 시퀀스 번호가 붙는다
- 한 세션 안에서만 보장한다 — "the producer can only guarantee idempotence for messages sent within a single session." 프로듀서를 다시 만들면 PID 가 새로 발급된다

세션을 넘는 보장은 `transactional.id` 를 설정하는 트랜잭션 프로듀서가 맡는다. `transactional.id` 를 주면 멱등도 함께 켜진다. 트랜잭션은 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 다룬다.

무한 재시도 중에도 실패가 돌아오는 경우(버퍼에서 기다리다 `delivery.timeout.ms` 를 넘긴 경우 등)에 대해 Javadoc 은 프로듀서를 닫고 마지막으로 보낸 레코드가 중복되지 않았는지 확인하라고 권한다. 멱등이 켜져 있어도 `OutOfOrderSequenceException` 뒤에 계속 보내면 대기 중인 레코드의 순서가 어긋날 수 있으니 프로듀서를 새로 만들라고도 적는다.

## 멱등 프로듀서가 꺼져 있는 세 경우

3.0.0 부터 기본값이 `true` 라고 해서 항상 켜져 있지는 않다.

### 3.0.0·3.1.0 에서는 기본값이 적용되지 않았다

3.x 업그레이드 노트에 따르면 3.0.0 과 3.1.0 에는 버그가 있어서, 사용자가 `enable.idempotence=true` 를 직접 적지 않으면 멱등이 꺼진 채였다([KAFKA-13598](https://issues.apache.org/jira/browse/KAFKA-13598)). 3.0.1, 3.1.1, 3.2.0 에서 고쳐졌다. 같은 노트는 `acks=all` 기본값 변경에는 이 버그의 영향이 없었다고 적는다.

### 멱등을 명시하지 않고 `acks`·`retries` 를 충돌하는 값으로 바꾸면 꺼진다

멱등을 켜려면 `max.in.flight.requests.per.connection` 5 이하, `retries` 0 초과, `acks=all` 이 필요하다. 이 조건과 충돌하는 값을 넣었을 때의 규칙이 설정 문서에 있다.

> Idempotence is enabled by default if no conflicting configurations are set. If conflicting configurations are set and idempotence is not explicitly enabled, idempotence is disabled. If idempotence is explicitly enabled and conflicting configurations are set, a ConfigException is thrown.

두 설정 조각으로 비교하면 이렇다.

```properties
# 예 1. acks 만 1 로 바꾸고 enable.idempotence 는 적지 않았다
acks=1
```

예외 없이 기동하고 멱등만 꺼진다. 처리량 때문에 `acks` 를 낮춘 설정이 재시도 중복 방지까지 같이 끄는 경우다.

```properties
# 예 2. 같은 설정에 멱등을 명시했다
acks=1
enable.idempotence=true
```

설정이 충돌하므로 프로듀서 생성 시 `ConfigException` 이 난다.

2.7 문서는 충돌하는 값이 있으면 `ConfigException` 을 던진다고만 적었다. 명시하지 않은 경우 조용히 끄는 규칙은 3.0 문서부터 보인다.

4.0 업그레이드 노트에는 이 항목도 있다.

> The enable.idempotence configuration will no longer automatically fall back when the max.in.flight.requests.per.connection value exceeds 5.

멱등이 꺼지는 대신 예외가 난다. 4.4.0 의 [ProducerConfig.java](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/producer/ProducerConfig.java) 는 멱등을 명시하지 않았어도 이 값이 5 를 넘으면 `ConfigException` 을 던진다(4.0.0 소스도 같다). `kafka-clients` 4.4.0 으로 `ProducerConfig` 만 만들어 본 결과다.

| 바꾼 설정 | 결과 |
|---|---|
| `acks=1` | 예외 없음, 멱등 꺼짐 |
| `retries=0` | 예외 없음, 멱등 꺼짐 |
| `max.in.flight.requests.per.connection=6` | `ConfigException` |
| `max.in.flight.requests.per.connection=6`, `enable.idempotence=false` | 예외 없음, 멱등 꺼짐 |

예외 메시지는 이렇다.

```text
To use the idempotent producer, max.in.flight.requests.per.connection must be set to at most 5. Current value is 6.
```

위에 인용한 설정 문서의 규칙("명시하지 않으면 꺼진다")은 4.x 에서 `acks` 와 `retries` 에만 맞는다. 3.x 에서 이 값을 5 보다 크게 두고 멱등을 명시하지 않은 프로듀서는 4.x 클라이언트로 올리면 생성 단계에서 실패한다.

### Kafka Connect 는 자기 프로듀서의 멱등을 끈다

3.x 업그레이드 노트는 Kafka Connect 가 다양한 브로커 버전을 지원하려고 자기 프로듀서의 멱등을 기본으로 끈다고 적는다. 4.4.0 의 [Worker.java](https://github.com/apache/kafka/blob/4.4.0/connect/runtime/src/main/java/org/apache/kafka/connect/runtime/Worker.java) 도 기본 프로듀서 설정에 `enable.idempotence=false`, `acks=all`, `max.in.flight.requests.per.connection=1` 을 넣는다. exactly-once 소스 태스크의 프로듀서는 기본으로 멱등을 켠다. 커넥터가 만든 중복을 볼 때는 애플리케이션 프로듀서의 기본값이 아니라 이 값을 기준으로 삼는다.

## 소비자 쪽 중복 처리가 필요한 경우

- 애플리케이션이 실패를 보고 `send()` 를 다시 부른 경우
- 프로듀서 프로세스가 재시작해 PID 가 바뀐 경우
- 소비자가 오프셋을 커밋하기 전에 죽어 같은 레코드를 다시 읽는 경우. 소비 쪽 커밋은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html), 전달 보장 수준은 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 다룬다

소비자 쪽 처리 방법과 이 블로그의 적용 사례는 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에 있다.

발행 쪽 유실은 멱등 프로듀서의 범위 밖이다. `send()` 전에 프로세스가 죽으면 레코드는 브로커에 닿지 않는다. `delivery.timeout.ms` 를 넘겨 실패로 보고된 레코드는 브로커에 쓰였는지 알 수 없다. 요청은 갔는데 응답만 받지 못했을 수도 있기 때문이다. 발행 쪽 유실을 다루는 아웃박스 패턴은 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

## 공식 문서끼리 어긋나는 곳

4.4 문서 안에는 서로 맞지 않는 서술이 둘 있다. 왼쪽 문장은 이전 버전의 동작을 적은 채 남아 있다.

| 문서 | 낡은 서술 | 현재 동작 |
|---|---|---|
| [ProducerRecord Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) | 키도 파티션도 없으면 "round-robin fashion" 으로 배정 | 2.4.0 부터 sticky, 3.3.0 부터 적응형 sticky |
| KafkaProducer Javadoc | "By default a buffer is available to send immediately" 등 `linger.ms=0` 시절 설명 | 4.0.0 부터 `linger.ms` 기본값 5 |

설계 문서의 "Kafka guarantees at-least-once delivery by default" 는 이 표에 넣지 않았다. 소비까지 포함한 기본 동작으로는 지금도 맞는 문장이고, 프로듀서 구간만 보면 멱등 기본값이 적용되는 버전(3.0.1·3.1.1·3.2.0 부터)에서 재시도 중복이 막힌다. 이 문장은 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 다룬다.

## 확인하지 못한 것

- `linger.ms` 나 압축 코덱을 바꿨을 때의 처리량·지연 차이 — 재보지 않았다. 4.0 업그레이드 노트가 말하는 "비슷하거나 낮은 지연" 도 마찬가지다
- 비트랜잭션 멱등 프로듀서가 PID 를 어느 브로커에서 받는지 — KIP-98 은 트랜잭션 코디네이터 기준으로만 적고 있어 4.4 기준 경로를 확인하지 못했다
- 토픽 `compression.type` 을 프로듀서와 다른 코덱으로 두었을 때 브로커가 다시 압축하는 동작의 상세 — 설정 설명까지만 읽었다
- `retry.backoff.max.ms`, 압축 레벨 설정이 들어온 KIP 번호 — 찾지 못했다
- `max.in.flight.requests.per.connection` 이 5 를 넘을 때 예외를 던지게 바꾼 KIP 번호 — 업그레이드 노트에 없다

## 정리

| 설정 | 4.4 기본값 | 바뀐 버전 | 정하는 것 |
|---|---|---|---|
| `partitioner.class` | null (내장 로직) | 4.0.0 기본 클래스 제거 | 파티션 선택. 명시 파티션 → 사용자 정의 → 키 해시 → sticky |
| `partitioner.ignore.keys` | `false` | 3.3.0 신규 (KIP-794) | 키가 있어도 sticky 로 나눌지 |
| `batch.size` | 16384 바이트 | — | 파티션별 배치 크기 상한 |
| `linger.ms` | 5 | 4.0.0 (KIP-1030), 이전 0 | 덜 찬 배치의 대기 시간 상한 |
| `compression.type` | `none` | — | 배치 단위 압축 코덱 |
| `acks` | `all` | 3.0.0 (KIP-679), 이전 1 | 리더가 응답하는 시점. `all` 은 현재 ISR 전원 |
| `delivery.timeout.ms` | 120000 | 2.1.0 신규 (KIP-91) | 재시도를 포함한 전송 시간 상한 |
| `max.in.flight.requests.per.connection` | 5 | — | 응답 전 보낼 수 있는 요청 수. 멱등이면 5 이하 |
| `enable.idempotence` | `true` | 3.0.0 (KIP-679), 실제 적용은 3.0.1·3.1.1·3.2.0 | PID·시퀀스 번호로 재시도 중복 제거 |

- 기본 설정에서 같은 키는 같은 파티션으로 간다. 파티션 수가 바뀌면 이 대응도 바뀔 수 있다
- 키가 없으면 `batch.size` 단위로 파티션을 바꾸는 sticky 방식으로 나뉜다
- 배치는 보통 `batch.size` 가 차거나 `linger.ms` 가 지나면 전송 대상이 되고, 압축은 그 배치 단위로 한다
- `acks=all` 이 기다리는 대상은 현재 ISR 이다. 하한은 `min.insync.replicas`(기본 1)와 복제 계수 중 작은 값이다
- 멱등 프로듀서는 한 세션 안의 내부 재시도 중복만 막는다. `acks`·`retries` 를 바꿀 때는 `enable.idempotence=true` 를 같이 적어야, 충돌 시 조용히 꺼지는 대신 `ConfigException` 으로 드러난다. `max.in.flight.requests.per.connection` 은 4.0 부터 멱등을 명시하지 않아도 5 를 넘으면 `ConfigException` 이 난다

### 연재 목록

1. [Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)
2. Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정 (이 글)
3. [Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)
4. [Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)
5. [Kafka 5편 · 전달 보장 수준과 트랜잭션](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)
6. [Kafka 6편 · 보존 기간·로그 압축·재처리](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)
