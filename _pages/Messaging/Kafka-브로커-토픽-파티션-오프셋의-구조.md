---
title:  "Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조"
subtitle: "Kafka 4.4.0 문서를 기준으로 레코드가 토픽의 파티션에 덧붙고 오프셋으로 읽히는 구조, 세그먼트 단위 보존, 클라이언트가 리더 브로커를 찾는 과정을 정리했다"
description: "Kafka 4.4.0 문서를 기준으로 레코드가 토픽의 파티션에 덧붙고 오프셋으로 읽히는 구조, 세그먼트 단위 보존, 클라이언트가 리더 브로커를 찾는 과정을 정리했다"

categories:
  - Messaging
tags:
  - Kafka

date: 2026-12-17 16:01
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
## 결론부터

기준 버전은 [Kafka 4.4.0](https://kafka.apache.org/community/downloads/) 이다. 다운로드 페이지에 2026-10-22 릴리스로 적혀 있다.
인용과 기본값은 4.4 공식 문서, KIP, 4.4.0 소스에서 가져왔고, 디스크에 쌓인 모습은 `apache/kafka:4.4.0` 컨테이너를 로컬에 띄워 직접 봤다.
버전에 따라 바뀐 값은 바뀐 버전과 KIP(Kafka Improvement Proposal, Kafka 의 변경 제안 문서) 번호를 같이 적었다.

| 용어 | 무엇인가 |
|---|---|
| 브로커 | 레코드를 저장하고 클라이언트 요청을 받는 서버. 문서는 브로커를 저장 계층(storage layer)이라고 부른다 |
| 토픽 | 레코드를 묶는 이름. 여러 생산자가 쓰고 여러 소비자가 읽는다 |
| 파티션 | 토픽을 나눈 단위. 레코드는 파티션 하나의 끝에 덧붙고, 순서는 파티션 안에서만 보장된다 |
| 세그먼트 | 파티션을 디스크에 나눠 담은 파일. 보존 기간이 지난 데이터는 세그먼트 단위로 지운다 |
| 오프셋 | 파티션 안에서 레코드마다 매기는 64비트 순번 |

- 레코드는 토픽마다 정한 보존 기간(기본 7일)이 지나면 세그먼트 단위로 지워진다
- 소비자가 어디까지 읽었는지는 파티션마다 정수 하나(다음에 읽을 오프셋)로 기록한다
- 클라이언트는 아무 브로커에나 메타데이터를 물어 파티션의 리더 브로커(그 파티션의 읽기·쓰기를 받는 복제본을 가진 브로커)를 알아내고, 요청을 그 리더에게 직접 보낸다. 생산은 리더만 받고, 소비는 설정하면 팔로워에서도 읽는다

## 레코드 한 건은 key·value·timestamp·headers 로 이루어진다

공식 문서는 이벤트(event), 레코드(record), 메시지(message)를 같은 뜻으로 섞어 쓴다. 이 글은 레코드라고 부른다.
[소개 문서](https://kafka.apache.org/44/getting-started/introduction/)는 레코드의 구성을 이렇게 적는다.

> Conceptually, an event has a key, value, timestamp, and optional metadata headers.

- key — 파티션을 고를 때 쓰인다. 기본 파티션 선택 방식이고 파티션 수가 그대로면 같은 key 는 같은 파티션으로 간다 (다음다음 절)
- value — 레코드의 내용
- timestamp — 생산자가 따로 정하지 않으면 생산자가 자기 현재 시각을 찍는다. 토픽 설정 `message.timestamp.type` 의 기본값은 `CreateTime`(생산자가 찍은 값을 쓴다)이고, `LogAppendTime` 으로 바꾸면 브로커가 로그에 덧붙이는 시각으로 덮어쓴다 ([ProducerRecord Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [토픽 설정](https://kafka.apache.org/44/configuration/topic-configs/))
- headers — 선택 항목. 헤더의 key 는 null 이 될 수 없고 value 는 null 이 될 수 있다. 헤더 순서는 생산할 때와 소비할 때 같다 ([메시지 형식 문서](https://kafka.apache.org/44/implementation/message-format/))

## 토픽은 파티션으로 나뉘어 여러 브로커에 저장된다

Kafka 는 서버와 클라이언트가 TCP 위의 이진 프로토콜로 통신하는 분산 시스템이다. 서버 가운데 데이터를 저장하는 쪽이 브로커다.

> Some of these servers form the storage layer, called the brokers.
> — [소개 문서](https://kafka.apache.org/44/getting-started/introduction/)

토픽은 레코드를 묶는 이름이다. 소개 문서는 토픽을 파일시스템의 폴더에, 레코드를 그 폴더 안의 파일에 빗대어 설명한다.
한 토픽에 여러 생산자가 쓰고, 여러 소비자가 읽을 수 있다.

토픽은 다시 파티션으로 나뉘고, 파티션들은 여러 브로커에 나뉘어 놓인다.
생산자가 토픽에 레코드를 보내면, 레코드는 그 토픽의 파티션 가운데 하나의 끝에 덧붙는다(append).

> When a new event is published to a topic, it is actually appended to one of the topic's partitions.

복제도 파티션 단위로 한다("This replication is performed at the level of topic-partitions").
문서는 운영 환경에서 흔한 복제 계수(replication factor, 같은 파티션을 몇 벌 둘지)로 3을 든다.
리더·팔로워와 ISR(In-Sync Replicas, 리더를 따라잡고 있는 복제본 집합)은 [4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)에서 다룬다.

## 순서는 같은 파티션 안에서만 보장된다

> Events with the same event key (e.g., a customer or vehicle ID) are written to the same partition, and Kafka guarantees that any consumer of a given topic-partition will always read that partition's events in exactly the same order as they were written.
> — [소개 문서](https://kafka.apache.org/44/getting-started/introduction/)

문서가 순서를 보장하는 대상은 topic-partition 이다.
서로 다른 파티션에 들어간 레코드 사이의 순서는 보장 대상이 아니다.
그래서 순서를 지켜야 하는 레코드끼리는 같은 key 를 준다. 문서의 예로는 같은 고객 ID, 같은 차량 ID 다.

기본 설정에서 key 가 있는 레코드는 key 해시를 파티션 개수로 나눈 나머지로 파티션을 고른다. 계산 코드는 [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)에서 본다.

어느 파티션에 쓸지는 클라이언트가 정한다. [프로토콜 문서](https://kafka.apache.org/44/design/protocol/)는 브로커가 어떤 레코드를 어느 파티션에 둬야 하는지 강제하지 않는다고 적는다.

> Kafka clients directly control this assignment, the brokers themselves enforce no particular semantics of which messages should be published to a particular partition.

key 가 없는 레코드를 생산자가 어떻게 나누는지는 [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)에서 다룬다.

## 파티션은 디스크에서 디렉터리 하나와 세그먼트 파일들이다

[로그 구현 문서](https://kafka.apache.org/44/implementation/log/)가 설명하는 디스크 구조는 이렇다.

- 파티션 하나가 디렉터리 하나다. 이름은 `<토픽>-<파티션 번호>` 다. `my-topic` 의 파티션 두 개는 `my-topic-0`, `my-topic-1` 이 된다
- 디렉터리 안의 로그는 여러 세그먼트(segment) 파일로 나뉜다. 파일 이름은 그 파일에 든 첫 레코드의 오프셋이다. 그래서 처음 만들어지는 파일은 `00000000000000000000.log` 다
- 새 레코드는 항상 마지막 파일(활성 세그먼트)에 덧붙는다. 그 파일이 정해진 크기에 닿으면 새 파일로 넘어간다. 이것을 롤(roll)이라고 한다

아래는 문서 예시를 디렉터리 모양으로 옮긴 것이다.

```text
my-topic-0/
  00000000000000000000.log    # 첫 세그먼트. 이름 = 이 파일의 첫 오프셋
  ...                         # 롤할 때마다 새 파일. 이름은 역시 그 파일의 첫 오프셋
my-topic-1/
  00000000000000000000.log
```

### 실제 파일을 열어 보면

파티션 2개짜리 토픽을 만들고 `car-1:start`, `car-2:start`, `car-1:stop` 을 한 번에, `car-1:park` 를 따로 보냈다. 콜론 앞이 key 다.

```bash
# 컨테이너 안 /opt/kafka/bin 에서 실행했다. 4.1 이하에서는 --reader-property 대신 --property 를 쓴다
./kafka-topics.sh --bootstrap-server localhost:9092 --create --topic my-topic --partitions 2 --replication-factor 1
printf 'car-1:start\ncar-2:start\ncar-1:stop\n' | ./kafka-console-producer.sh --bootstrap-server localhost:9092 \
  --topic my-topic --reader-property parse.key=true --reader-property key.separator=:
printf 'car-1:park\n' | ./kafka-console-producer.sh --bootstrap-server localhost:9092 \
  --topic my-topic --reader-property parse.key=true --reader-property key.separator=:
ls /tmp/kraft-combined-logs/my-topic-1
./kafka-dump-log.sh --print-data-log --files /tmp/kraft-combined-logs/my-topic-1/00000000000000000000.log
```

파티션 1의 파일 목록과 덤프다. 덤프는 이 글에서 보는 필드만 남겼다.

```text
00000000000000000000.index  00000000000000000000.log  00000000000000000000.timeindex
leader-epoch-checkpoint  partition.metadata

baseOffset: 0 lastOffset: 1 count: 2 position: 0  size: 94
| offset: 0 key: car-1 payload: start
| offset: 1 key: car-1 payload: stop
baseOffset: 2 lastOffset: 2 count: 1 position: 94 size: 77
| offset: 2 key: car-1 payload: park
```

- `car-1` 세 건은 모두 파티션 1에 있고, `car-2` 는 파티션 0에 들어갔다
- 한 번에 보낸 두 건은 배치 하나(`count: 2`)로 묶였다. 둘째 레코드의 오프셋 1은 `baseOffset` 0에 차이 1을 더한 값이다
- 다음 배치는 파일의 94바이트 위치(`position`)에 있지만 오프셋은 2다. 오프셋이 바이트 위치가 아니라 순번이라는 것이 여기서 보인다
- `.index` 는 오프셋을, `.timeindex` 는 타임스탬프를 찾는 인덱스 파일이고 `.log` 와 이름이 같다

### 세그먼트와 인덱스 설정

롤 기준은 `segment.bytes`(기본 1 GiB)와 `segment.ms`(기본 7일)이고, 보존과의 관계까지 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다. 인덱스를 정하는 토픽 설정은 다음과 같다 ([토픽 설정](https://kafka.apache.org/44/configuration/topic-configs/)).

| 설정 | 4.4 기본값 | 뜻 |
|---|---|---|
| `segment.index.bytes` | 10485760 | 오프셋을 파일 안 위치로 바꾸는 인덱스의 크기 |
| `index.interval.bytes` | 4096 | 대략 이 바이트마다 인덱스 항목을 하나 남긴다 |

`segment.bytes` 의 최솟값은 4.0.0 에서 14 바이트에서 1 MiB 로 올라갔다 ([KIP-1030](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1030%3A+Change+constraints+and+default+values+for+various+configurations), [업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/)).

특정 오프셋을 읽을 때는 세그먼트부터 찾는다. 문서에 따르면 브로커는 파일마다 오프셋 범위를 메모리에 들고 있고, 그 범위를 이진 탐색해 세그먼트를 고른 뒤 파일 안 위치를 계산해 읽는다.

쓰기는 매번 fsync(파일 내용을 디스크에 강제로 내려쓰는 시스템 호출)하지 않고 커널의 페이지 캐시로 넘긴다. 플러시 설정과 내구성의 관계는 [4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)에서 다룬다.

브로커는 생산자가 보낸 형식 그대로 저장하고 그 형식 그대로 소비자에게 보낸다. 그래서 `sendfile`(커널이 파일 내용을 소켓으로 바로 넘기는 시스템 호출)로 전송할 수 있다.
단 SSL 을 켜면 `sendfile` 을 쓰지 않는다("sendfile is not used when SSL is enabled").
압축된 배치도 로그에 압축된 채 남고, 소비자에게도 압축된 채 간다. 브로커는 검증할 때만 압축을 푼다.

## 오프셋은 파티션 안에서 레코드에 매기는 순번이다

오프셋을 파일 안의 바이트 위치로 설명하는 글이 있다. 4.4 로그 구현 문서 안에서도 두 표현이 함께 나온다.

- 같은 페이지 첫 문단 — "giving the byte position of the start of this message in the stream"
- 같은 페이지 Reads 절 — "Reads are done by giving the 64-bit logical offset of a message"

[메시지 형식 문서](https://kafka.apache.org/44/implementation/message-format/)를 보면 오프셋이 논리적 순번이라는 쪽이 맞다.

- 레코드는 항상 배치(record batch)로 묶여서 쓰인다("Messages (aka Records) are always written in batches.")
- 배치 헤더에 기준 오프셋 `baseOffset`(int64)이 있다
- 배치 안의 각 레코드는 오프셋 전체가 아니라 기준과의 차이 `offsetDelta` 만 들고 있다

레코드의 오프셋은 `baseOffset + offsetDelta` 로 정해지는 순번이고, 바이트 위치로 바꾸는 일은 앞 절의 인덱스가 맡는다.
[로그 구현 문서](https://kafka.apache.org/44/implementation/log/)도 오프셋을 메시지 ID 로 쓰는 것이 흔한 선택은 아니라고 적는다("The use of the message offset as the message id is unusual.").

배치 헤더에는 오프셋 말고도 여러 필드가 있다. 연재 뒤편과 이어지는 것만 골랐다.

| 필드 | 담는 것 | 이어지는 편 |
|---|---|---|
| `baseOffset`, `lastOffsetDelta` | 배치가 차지하는 오프셋 범위 | 이 글 |
| `baseTimestamp`, `maxTimestamp` | 배치 안 레코드의 시간 범위 | [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html) 보존 |
| `producerId`, `producerEpoch`, `baseSequence` | 브로커가 멱등 프로듀서의 재시도 중복을 가려내는 값 | [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html) |
| `attributes` | 압축 코덱(bit 0~2), 트랜잭션 배치 여부(bit 4), 제어 배치 여부(bit 5) | [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html), [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html) |
| `crc` | CRC-32C 체크섬 | — |

압축 코덱 값은 0 none, 1 gzip, 2 snappy, 3 lz4, 4 zstd 다. 제어 배치(control batch)는 트랜잭션 커밋·중단 마커 같은 것을 담는데, 문서는 애플리케이션에 반환하지 않는다고 적는다("Control records should not be returned to applications.").
배치 하나의 최대 크기는 토픽 설정 `max.message.bytes` 로 정하고 기본값은 1048588 바이트다. 압축을 쓰면 압축한 뒤의 크기로 잰다.

## 보존 기간이 지난 세그먼트를 지우는 규칙

레코드는 소비 여부와 관계없이 토픽 설정 `retention.ms`(기본 7일)가 지나면 지워지고, 지우는 단위는 세그먼트 하나다([로그 구현 문서](https://kafka.apache.org/44/implementation/log/) "Data is deleted one log segment at a time.").
크기 기준 `retention.bytes`, 확인 주기, 세그먼트의 보존 시각을 정하는 규칙은 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

보존 시간은 세그먼트 안 레코드 타임스탬프로 판단한다([6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)).
4.0.0 에서 `message.timestamp.after.max.ms` 기본값이 Long 최댓값에서 1시간으로 바뀌었다 ([KIP-1030](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1030%3A+Change+constraints+and+default+values+for+various+configurations)).
`CreateTime` 토픽에서 레코드 타임스탬프가 브로커 시각보다 이 값을 넘게 앞서(미래) 있으면 브로커가 레코드를 거부한다([토픽 설정](https://kafka.apache.org/44/configuration/topic-configs/)). 과거 쪽 차이는 별도 설정 `message.timestamp.before.max.ms` 가 다룬다.
로그 압축(compaction)도 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

## 소비 위치는 파티션마다 오프셋 하나로 기록한다

소비자가 어디까지 읽었는지는 소비자 쪽 정보다. [설계 문서](https://kafka.apache.org/44/design/design/)는 이 위치를 파티션마다 정수 하나라고 적는다.

> This means that the position of a consumer in each partition is just a single integer, the offset of the next message to consume.

이 위치는 Kafka 내부 토픽에 메시지로 저장된다("The consumer's position is stored as a message in an internal topic").
위치가 정수 하나이므로 소비자는 일부러 예전 오프셋으로 되돌아가 다시 읽을 수 있다. 문서는 이것이 큐의 일반적인 계약과 어긋난다고 인정한다.

> A consumer can deliberately rewind back to an old offset and re-consume data. This violates the common contract of a queue, but turns out to be an essential feature for many consumers.

남아 있는 범위를 벗어난 오프셋을 요청하면 소비자는 `auto.offset.reset` 에 따라 위치를 초기화한다. 이 값이 `none` 이면 자바 클라이언트는 `OffsetOutOfRangeException` 을 던진다(4.4.0 에서 확인). [로그 구현 문서](https://kafka.apache.org/44/implementation/log/)에는 `OutOfRangeException` 이라고 적혀 있다.
오프셋을 커밋하는 방식과 되감기 명령은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)과 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

## 소비자 그룹 하나가 논리적 구독자 하나로 동작한다

[KafkaConsumer Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)은 소비자 그룹을 이렇게 설명한다.

> Conceptually you can think of a consumer group as being a single logical subscriber that happens to be made up of multiple processes.

- 그룹 안 — 파티션 하나는 그룹 안에서 소비자 한 명에게만 배정된다. 그룹 안 소비자들은 파티션을 나눠 읽는다
- 그룹 사이 — 그룹마다 토픽 전체를 따로 읽는다

그래서 같은 토픽으로 두 가지 전달 모양을 만든다.

| 원하는 동작 | 구성 |
|---|---|
| 큐처럼 — 레코드 하나를 소비자 하나만 처리 | 모든 소비자를 한 그룹에 넣는다 |
| 발행-구독처럼 — 레코드 하나를 모든 소비자가 받음 | 소비자마다 그룹을 따로 둔다 |

Javadoc 은 이것을 기존 메시징 시스템 기능의 "slight generalization"(약간 일반화한 것)이라고 부른다.

소비자는 브로커가 밀어주기를 기다리지 않고 직접 가져간다(pull). 읽고 싶은 파티션의 리더 브로커에 fetch 요청을 보내면서 오프셋을 지정한다.
[설계 문서](https://kafka.apache.org/44/design/design/)는 pull 방식의 장점으로, 소비자가 뒤처지면 뒤처진 채로 있다가 여유가 생길 때 따라잡을 수 있다는 점을 든다("the consumer simply falls behind and catches up when it can").

## 소비자 그룹은 메시지마다 확인하는 큐와 다르게 동작한다

기존 메시지 큐는 소비자가 메시지마다 확인(ack)을 보내고, 브로커가 메시지별 처리 상태를 들고 있는 방식이 흔하다.
[설계 문서](https://kafka.apache.org/44/design/design/)는 이 방식에서 브로커가 메시지마다 상태를 관리해야 하는 부담을 짚고, Kafka 는 그 대신 파티션마다 정수 하나만 기록한다고 설명한다.

그 대가로 그룹 안 병렬 처리가 파티션 수에 묶인다. 파티션 하나는 그룹 안 소비자 한 명에게만 가기 때문이다.
이 제약을 다른 방식으로 푸는 share group(KIP-932, 한 파티션을 여러 소비자가 함께 읽고 레코드마다 확인응답을 보내는 그룹)은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)에서 다룬다.

메시지를 아예 보관하지 않는 방식과의 비교는 [Redis Pub/Sub, List, Streams 비교](/Database/Redis/redis-pubsub은-메시지를-보관하지-않는다.html)에 정리해 두었다.
at-most-once·at-least-once 같은 전달 보장 용어가 낯설면 [비동기 메시징 입문](/Messaging/messaging-basic.html)을 먼저 보면 된다.

## 클라이언트는 메타데이터로 리더 브로커를 찾아 직접 보낸다

[프로토콜 문서](https://kafka.apache.org/44/design/protocol/)의 "Partitioning and bootstrapping" 절이 이 과정을 설명한다.

- 생산·소비 요청은 그 파티션의 리더 브로커에게 보낸다. 다른 브로커에 보내면 `NOT_LEADER_OR_FOLLOWER` 오류가 온다. 예외로 소비는 설정하면 팔로워에서도 읽는다([4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html))
- 어느 브로커든 메타데이터 요청에 답한다. 메타데이터에는 토픽 목록, 토픽별 파티션, 파티션마다의 리더 브로커, 브로커의 호스트와 포트가 들어 있다
- 그래서 클라이언트에는 브로커 전체 목록이 아니라 처음 접속할 주소 몇 개만 준다. 문서는 2~3개를 권한다

```properties
# 클라이언트 설정 예시. 주소는 자리표시자다
bootstrap.servers=<broker-1>:<port>,<broker-2>:<port>,<broker-3>:<port>
```

여기 적은 주소 가운데 한 곳에만 연결돼도, 그 브로커가 메타데이터로 나머지 브로커를 알려준다.

문서가 정리한 클라이언트의 절차는 세 단계다.

1. 부트스트랩 주소를 차례로 시도해 연결되는 브로커에서 클러스터 메타데이터를 받는다
2. 생산·소비 요청을 각 파티션의 리더 브로커로 보낸다
3. 해당하는 오류를 받으면 메타데이터를 다시 받아 재시도한다

클라이언트는 메타데이터를 요청할 때마다 묻지 않고 캐시해 둔다. 갱신하는 계기는 다음과 같다.

| 계기 | 내용 |
|---|---|
| 소켓 오류 | 브로커와 연결이 끊겼다 |
| `NOT_LEADER_OR_FOLLOWER` (코드 6) | 리더가 아닌 브로커에 리더 전용 요청을 보냈다 |
| `LEADER_NOT_AVAILABLE` (코드 5) | 리더 선출이 진행 중이라 리더가 없다 |
| `metadata.max.age.ms` 경과 | 리더 변경이 없어도 이 주기(기본 300000, 5분)마다 강제로 갱신한다 ([생산자 설정](https://kafka.apache.org/44/configuration/producer-configs/)) |

두 오류 코드는 프로토콜 문서의 오류표에서 재시도 가능(retriable)으로 표시돼 있다.

알고 있던 브로커가 모두 사라졌을 때 부트스트랩부터 다시 할지는 `metadata.recovery.strategy` 가 정한다. 기본값이 3.9 문서에서는 `none`, 4.0 문서부터는 `rebootstrap` 이다. 이 변경을 제안한 문서는 [KIP-1102](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1102%3A+Enable+clients+to+rebootstrap+based+on+timeout+or+error+code) 다.

클라이언트는 데이터가 있는 브로커마다 연결을 따로 유지한다. 한 TCP 연결 안에서는 요청이 보낸 순서대로 처리되고 응답도 그 순서로 돌아온다.

앞에서 예외로 든 팔로워 읽기는 [설계 문서](https://kafka.apache.org/44/design/design/)가 적는다("reads can go to the leader or the followers"). 켜는 방법과 복제 구조, 4.0.0 에서 ZooKeeper(메타데이터를 맡던 외부 코디네이션 서비스) 모드를 제거하고 KRaft(Kafka 자체 Raft 쿼럼으로 메타데이터를 관리하는 모드)만 남긴 변화는 [4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)에서 다룬다.

## 파티션 수를 정할 때와 4.x 로 올릴 때 주의할 것

- 파티션 수는 줄일 수 없다. [운영 문서](https://kafka.apache.org/44/operations/basic-kafka-operations/): "Kafka does not currently support reducing the number of partitions for a topic."
- 파티션 수를 늘리면 같은 key 가 다른 파티션으로 갈 수 있다. key → 파티션 계산식에 파티션 개수가 들어 있기 때문이다([2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)). 이미 쌓인 레코드는 옮겨지지 않는다. [운영 문서](https://kafka.apache.org/44/operations/basic-kafka-operations/): "Kafka will not attempt to automatically redistribute existing data." 그래서 늘리기 전후로 같은 key 의 레코드가 두 파티션에 나뉘면 그 사이의 순서는 보장되지 않는다
- 4.0 으로 올리려면 클라이언트(Streams·Connect 포함)가 2.1 이상이어야 한다. 4.0 에서 오래된 프로토콜 API 버전이 제거됐다 ([업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/))
- 오래된 글에는 `NotLeaderForPartition` 이라는 이름이 나온다. 4.0 에서 `NotLeaderForPartitionException` 클래스가 제거됐고, 오류표의 이름은 `NOT_LEADER_OR_FOLLOWER` 다. 4.4 프로토콜 문서 본문 한 군데에는 아직 옛 이름이 남아 있다
- SSL 을 켜면 브로커가 `sendfile` 전송을 쓰지 않는다

## 확인하지 못한 것

- 인덱스 파일의 내부 형식 — 4.4 로그 구현 문서 본문에 설명이 없다. 파일 이름은 위 실행에서 봤고, 역할은 토픽 설정 설명을 근거로 적었다
- 토픽 전체의 순서를 보장한다는 문장 — 4.4 공식 문서에서 찾지 못했다. 보장 대상은 topic-partition 이다

## 정리

| 구성 요소 | 이 글에서 확인한 것 | 더 다루는 편 |
|---|---|---|
| 브로커 | 저장 계층. 어느 브로커든 메타데이터 요청에 답한다 | [4편](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html) 복제·KRaft |
| 토픽 | 레코드를 묶는 이름. 저장·복제는 파티션 단위 | — |
| 파티션 | 디렉터리 하나. 순서 보장의 단위. key 해시를 파티션 수로 나눈 나머지로 고른다 | [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html) 생산자 |
| 세그먼트 | 이름이 첫 오프셋인 파일. 기본 1 GiB 또는 7일마다 롤. 삭제 단위 | [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html) 보존 |
| 오프셋 | 파티션 안 64비트 순번. 배치의 `baseOffset` + 레코드의 `offsetDelta` | — |
| 소비 위치 | 파티션마다 정수 하나. 되감아 다시 읽을 수 있다 | [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html) 소비자 그룹 |

생산자는 key 가 있으면 key 로 파티션을 고른다. 브로커는 그 파티션의 활성 세그먼트 끝에 배치를 덧붙이고, 덧붙은 레코드는 파티션 안 순번인 오프셋으로 가리킨다.
소비자는 기본으로 리더 브로커에 오프셋을 지정해 가져가고, 다음에 읽을 오프셋 하나를 기록한다.
레코드는 보존 기준(기본 7일)에 걸린 세그먼트 단위로 지워진다.

### 연재 목록

1. Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조 (이 글)
2. [Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)
3. [Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)
4. [Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)
5. [Kafka 5편 · 전달 보장 수준과 트랜잭션](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)
6. [Kafka 6편 · 보존 기간·로그 압축·재처리](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)
