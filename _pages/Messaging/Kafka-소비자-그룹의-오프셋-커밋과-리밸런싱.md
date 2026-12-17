---
title:  "Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱"
subtitle: "소비자 그룹의 파티션 할당, __consumer_offsets 에 저장되는 커밋 오프셋, 자동·수동 커밋, auto.offset.reset, 리밸런스를 일으키는 조건과 할당 전략, KIP-848 새 프로토콜과 share group 을 Kafka 4.4 문서 기준으로 정리했다"
description: "소비자 그룹의 파티션 할당, __consumer_offsets 에 저장되는 커밋 오프셋, 자동·수동 커밋, auto.offset.reset, 리밸런스를 일으키는 조건과 할당 전략, KIP-848 새 프로토콜과 share group 을 Kafka 4.4 문서 기준으로 정리했다"

categories:
  - Messaging
tags:
  - Kafka
  - 비동기 처리

date: 2026-12-17 16:03
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
## 결론부터

Kafka 4.4.0 기준이다.

- 소비자 그룹 안에서 파티션 하나는 한 번에 소비자 하나에게만 할당된다
- 소비자가 커밋하는 값은 "다음에 읽을 오프셋"이고, 브로커의 내부 토픽 `__consumer_offsets` 에 저장된다
- 자동 커밋은 기본으로 켜져 있고(`enable.auto.commit=true`), 5초마다 커밋한다
- 커밋 오프셋이 없거나 범위를 벗어나면 `auto.offset.reset` 이 시작 위치를 정한다. 기본값은 `latest` 다
- 리밸런스(rebalance, 그룹 안에서 파티션을 다시 나누는 과정)는 멤버의 가입·이탈·장애와 파티션 추가로 일어난다. 장애 감지는 `session.timeout.ms` 와 `max.poll.interval.ms` 두 축으로 한다
- 4.4 클라이언트의 기본 할당 전략은 목록상 `[RangeAssignor, CooperativeStickyAssignor]` 이지만, 실제로 쓰이는 것은 `RangeAssignor` 다
- 새 리밸런스 프로토콜(KIP-848, KIP 는 Kafka Improvement Proposal 로 Kafka 의 변경 제안 문서)은 4.0 에서 GA(정식 출시)가 됐다. 그래도 4.4 클라이언트의 `group.protocol` 기본값은 아직 `classic` 이다

## 소비자 그룹은 파티션 하나를 소비자 하나에게만 준다

[설계 문서](https://kafka.apache.org/44/design/design/)는 토픽의 파티션이 "each of which is consumed by exactly one consumer within each subscribing consumer group at any given time" 이라고 쓴다. 같은 그룹 안에서 두 소비자가 한 파티션을 나눠 읽지 않는다는 뜻이다. 그룹이 다르면 사정이 다르다. [KafkaConsumer Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)은 한 토픽에 소비자 그룹을 몇 개든 붙일 수 있고, 데이터를 복제하지 않는다고 설명한다. 그룹마다 각자의 위치에서 같은 데이터를 읽는다.

그 위치는 파티션마다 정수 하나다. 설계 문서의 표현으로는 "the offset of the next message to consume" 이다. 파티션과 오프셋 자체의 구조는 [1편](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)에 있다.

### 오프셋은 그룹 코디네이터가 `__consumer_offsets` 에 적는다

그룹 코디네이터(group coordinator)는 그룹의 멤버와 커밋 오프셋을 관리하는 브로커다. [구현 문서의 Consumer Offset Tracking 절](https://kafka.apache.org/44/implementation/distribution/)이 커밋 경로를 이렇게 설명한다.

- 그룹은 이름에 따라 코디네이터에 배정된다. 소비자는 아무 브로커에나 `FindCoordinatorRequest` 를 보내 자기 코디네이터를 찾는다
- 코디네이터가 다른 브로커로 옮겨가면 소비자가 다시 찾아야 한다
- 코디네이터는 `OffsetCommitRequest` 를 받으면 압축(compacted) 토픽 `__consumer_offsets` 에 덧붙인다
- **오프셋 토픽의 복제본이 모두 받은 뒤에야 커밋 성공 응답을 보낸다.** 정해진 시간 안에 복제되지 않으면 커밋은 실패하고, 소비자는 잠시 뒤 다시 시도할 수 있다
- 빠른 조회를 위해 코디네이터는 오프셋을 메모리 테이블에도 캐시한다. 캐시를 읽어 들이는 중이면 오프셋 조회는 `CoordinatorLoadInProgressException` 으로 실패하고, 소비자가 다시 시도할 수 있다

내부 토픽과 관련된 브로커 설정의 4.4 기본값은 다음과 같다([브로커 설정](https://kafka.apache.org/44/configuration/broker-configs/)).

| 설정 | 기본값 | 문서의 설명 |
|---|---|---|
| `offsets.topic.num.partitions` | 50 | 배포 뒤에는 바꾸지 말라고 적혀 있다 |
| `offsets.topic.replication.factor` | 3 | 클러스터 크기가 이 값에 못 미치면 내부 토픽 생성이 실패한다 |
| `offsets.commit.timeout.ms` | 5000 | 복제본이 모두 받거나 이 시간이 지날 때까지 커밋 응답을 미룬다 |
| `offsets.retention.minutes` | 10080 (7일) | 그룹이 빈 뒤 이 기간이 지나면 커밋 오프셋을 버린다 |

`offsets.topic.replication.factor` 의 기본값 3 은 브로커 한 대로 띄운 개발 환경에서 걸린다. 문서는 "Internal topic creation will fail until the cluster size meets this replication factor requirement." 라고 쓴다.

4.0 에서는 `offsets.commit.required.acks` 설정이 없어졌다([업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/)). [KIP-1041](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1041%3A+Drop+%60offsets.commit.required.acks%60+config+in+4.0+%28deprecate+in+3.8%29)이 든 이유는 그 기본값(-1)을 바꾸지 말라고 문서에 이미 적혀 있었다는 것이다. 같은 4.0 에서 그룹 코디네이터 구현도 새로 바뀌었고, `group.coordinator.` 접두사 설정으로 조정한다.

### 그룹 상태는 CLI 로 본다

아래 명령은 그룹의 파티션별 커밋 위치를 보여 준다([운영 문서](https://kafka.apache.org/44/operations/basic-kafka-operations/)).

```bash
# my-group 이 각 파티션에서 어디까지 커밋했는지 출력한다
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group my-group
```

출력의 `CURRENT-OFFSET` 은 커밋 오프셋, `LOG-END-OFFSET` 은 파티션 끝, `LAG` 은 그 차이다. 4.4 의 `kafka-groups.sh --list` 는 consumer·share·streams 그룹을 함께 나열하고, 출력의 `TYPE`·`PROTOCOL` 열로 종류를 구분한다.

## 커밋하는 값은 마지막으로 처리한 오프셋의 다음 번호다

[Javadoc 의 `commitSync(Map)` 설명](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)은 커밋 값을 "the next message your application will consume" 으로 정의한다. 오프셋 41 번 레코드까지 처리했다면 42 를 커밋한다. 커밋 값이 "마지막으로 처리한 오프셋" 이라고 알고 있으면 재시작할 때마다 한 건씩 다시 읽는 코드가 나온다.

커밋 오프셋은 Kafka 에만 저장된다. Javadoc 은 오프셋을 Kafka 밖에 저장하려면 이 API 를 쓰지 말라고 적는다. 오프셋을 DB 에 결과와 함께 저장하는 방식은 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 다룬다.

## 자동 커밋과 수동 커밋은 장애가 난 시점에 따라 결과가 다르다

[소비자 설정](https://kafka.apache.org/44/configuration/consumer-configs/)의 기본값은 다음과 같다.

- `enable.auto.commit=true` — 오프셋을 백그라운드에서 주기적으로 커밋한다
- `auto.commit.interval.ms=5000` — 그 주기

Javadoc 의 "Manual Offset Control" 절은 자동 커밋의 위험을 DB 적재 예시로 설명한다. 자동 커밋에서는 `poll()` 이 레코드를 돌려준 시점에 그 레코드가 소비된 것으로 취급된다. 그래서 레코드를 모아 둔 뒤 DB 에 넣기 전에 프로세스가 죽으면, 넣지 못한 레코드를 건너뛸 수 있다.

수동 커밋으로 바꾸면 반대쪽 위험이 생긴다. DB 에 넣은 뒤 커밋하기 전에 죽으면, 파티션을 넘겨받은 소비자가 마지막 커밋 위치부터 읽어 같은 배치를 다시 넣는다. 커밋을 처리 앞에 두면 at-most-once(최대 한 번), 뒤에 두면 at-least-once(최소 한 번)가 된다. 설계 문서가 이 순서를 전달 보장 수준과 어떻게 연결하는지, 트랜잭션으로 묶는 방법은 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 다룬다. 다시 받는 레코드를 소비자 쪽에서 거른 사례는 [멱등 소비자 글](/Messaging/Kafka-멱등-소비자란.html)에 있다.

### 수동 커밋은 `enable.auto.commit` 을 끄고 시작한다

```properties
# 자동 커밋을 끄고, 애플리케이션이 처리 후 직접 커밋한다
enable.auto.commit=false
```

수동 커밋 API 는 둘이다. 차이는 기다리느냐다.

- `commitSync()` — 커밋이 성공하거나, 복구할 수 없는 오류가 나거나, `default.api.timeout.ms`(기본 60000)가 지날 때까지 블록한다. 그룹에서 이미 빠진 경우 `CommitFailedException`, 리밸런스가 진행 중이면 `RebalanceInProgressException`, 정적 멤버 ID 가 겹치면 `FencedInstanceIdException` 을 던진다
- `commitAsync()` — 블록하지 않는다. 오류는 콜백으로 넘어가거나, 콜백이 없으면 버려진다. 여러 번 호출하면 호출한 순서대로 전송된다. 이 API 로 보낸 커밋은 뒤이은 `commitSync()` 가 반환하기 전에 끝난다

`commitSync()` 가 앞선 `commitAsync()` 의 콜백을 먼저 호출해 준다는 보장은 `group.protocol=consumer` 일 때만 있다고 Javadoc 이 적는다.

자동 커밋은 소비자를 닫을 때도 돈다. `close()` 는 자동 커밋이 켜져 있으면 기본 타임아웃(30초) 안에서 현재 오프셋을 커밋하려 한다. `assign()` 으로 파티션을 직접 바꿀 때도, 자동 커밋이 켜져 있으면 새 할당으로 바뀌기 전에 이전 할당 기준으로 비동기 커밋을 한다.
## 커밋 오프셋이 없으면 auto.offset.reset 이 시작 위치를 정한다

[`auto.offset.reset`](https://kafka.apache.org/44/configuration/consumer-configs/)은 두 경우에 쓰인다. Kafka 에 처음 읽을 오프셋이 없을 때, 그리고 커밋 오프셋이 가리키는 데이터가 서버에서 지워졌을 때다.

| 값 | 동작 |
|---|---|
| `latest` (기본) | 파티션의 끝으로 간다 |
| `earliest` | 파티션의 처음으로 간다 |
| `none` | 그룹의 이전 오프셋이 없으면 소비자에게 예외를 던진다 |
| `by_duration:<ISO8601 기간>` | 기간으로 시작 위치를 지정한다 |

유효한 커밋 오프셋이 있는 파티션에는 이 설정이 영향을 주지 않는다. 문서는 "The reset applies only to partitions whose offset is missing or out of range" 라고 쓴다. `earliest` 로 두었다고 재시작할 때마다 처음부터 읽지는 않는다.

### 파티션을 늘릴 때 `latest` 는 메시지를 놓칠 수 있다

같은 설정 설명에 `latest` 로 시작한 소비자가 레코드를 건너뛰는 경우가 나온다. 토픽의 파티션 수를 늘리면, 소비자가 새 파티션을 알아채기 전에 생산자가 그 파티션에 레코드를 쓰기 시작할 수 있다. 소비자가 그 파티션을 처음 읽을 때는 커밋 오프셋이 없으므로 `latest` 가 로그 끝으로 위치를 옮긴다. 그 사이에 쓰인 레코드는 읽히지 않고, 오류도 나지 않는다. 문서는 이것을 "silent message loss" 라고 부른다.

새 파티션을 알아채는 데 걸리는 시간은 프로토콜마다 다르다.

- classic 프로토콜 — `metadata.max.age.ms`(기본 300000)에 리밸런스 시간이 더해진다
- consumer 프로토콜(KIP-848) — 다음 하트비트(heartbeat, 소비자가 살아 있음을 알리려 주기적으로 보내는 신호, 서버 기본 5000ms)에 새 파티션을 받는다

### 커밋 오프셋은 7일이 지나면 지워진다

`offsets.retention.minutes` 기본값은 10080(7일)이다. 2.0.0 에서 1일에서 7일로 늘었다(KIP-186, [3.0 문서의 업그레이드 노트](https://kafka.apache.org/30/getting-started/upgrade/)). 커밋 오프셋이 지워지는 조건은 [브로커 설정 설명](https://kafka.apache.org/44/configuration/broker-configs/) 기준으로 이렇다.

- 그룹의 소비자가 모두 빠져 그룹이 빈 뒤, 보존 기간이 지났을 때
- 그룹이 해당 토픽을 더 이상 구독하지 않고, 그 파티션의 마지막 커밋 뒤 보존 기간이 지났을 때
- 그룹이나 토픽을 삭제했을 때 — 보존 기간 없이 바로 지워진다
- `assign()` 으로 파티션을 직접 고른 소비자 — 마지막 커밋 뒤 보존 기간이 지났을 때

2.1.0 부터는 그룹에 활성 소비자가 있고 토픽을 구독하는 동안에는 오프셋이 지워지지 않는다. 그룹을 7일 넘게 멈춰 두었다가 다시 띄우면 커밋 오프셋이 없으므로 `auto.offset.reset` 이 적용된다. 문서가 이 둘을 한 문장으로 잇지는 않는다. 보존 설정 설명과 `auto.offset.reset` 의 적용 조건을 같이 읽으면 그렇게 된다. 오프셋을 직접 되감는 `--reset-offsets` 도구는 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

## 리밸런스는 멤버 변화와 파티션 추가로 일어난다

[Javadoc](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)이 드는 리밸런스 조건은 다음과 같다.

- 소비자가 그룹에 들어오거나 나간다
- 소비자가 장애로 응답하지 않는다
- 구독 중인 토픽에 파티션이 추가된다
- 정규식으로 구독할 때, 그 정규식에 맞는 새 토픽이 생긴다

파티션과 토픽 추가는 소비자가 주기적으로 메타데이터를 갱신하면서 알아챈다.

### 장애 감지는 하트비트와 poll 간격 두 가지로 한다

Javadoc 의 "Detecting Consumer Failures" 절은 두 종류의 장애를 나눈다. 프로세스가 죽었거나 하트비트를 못 보내는 경우가 하나다. 하트비트는 보내는데 처리가 진행되지 않는 라이브락(livelock)이 다른 하나다.

| 설정 | 4.4 기본값 | 잡는 것 |
|---|---|---|
| `session.timeout.ms` | 45000 | 이 시간 동안 하트비트가 없으면 죽은 것으로 보고 파티션을 재할당한다 |
| `heartbeat.interval.ms` | 3000 | 하트비트 주기. 보통 `session.timeout.ms` 의 1/3 이하로 둔다 |
| `max.poll.interval.ms` | 300000 | 이 간격 안에 `poll()` 을 다시 부르지 않으면 소비자가 스스로 그룹을 떠난다 |

버전에 따른 변경은 이렇다.

- `max.poll.interval.ms` — 0.10.1.0 에서 하트비트를 백그라운드 스레드로 분리하면서 들어왔다([KIP-62](https://cwiki.apache.org/confluence/display/KAFKA/KIP-62%3A+Allow+consumer+to+send+heartbeats+from+a+background+thread))
- `session.timeout.ms` — 3.0.0 에서 기본값이 10초에서 45초로 늘었다([KIP-735](https://cwiki.apache.org/confluence/display/KAFKA/KIP-735%3A+Increase+default+consumer+session+timeout))
- 위 표의 `session.timeout.ms` 와 `heartbeat.interval.ms` 는 `group.protocol=classic` 에서만 쓴다. consumer 프로토콜에서는 서버 설정으로 옮겨 갔다(아래 KIP-848 절)

브로커는 세션 타임아웃의 허용 범위를 `group.min.session.timeout.ms`(6000)와 `group.max.session.timeout.ms`(1800000)로 제한한다. `poll()` 한 번에 맡는 작업량은 `max.poll.records` 로 줄일 수 있다. 처리가 `max.poll.interval.ms` 를 넘기면 이 값부터 본다.

그룹을 처음 만들 때는 브로커가 바로 리밸런스하지 않는다. `group.initial.rebalance.delay.ms`(기본 3000, 0.11.0.0 도입) 동안 다른 소비자가 더 들어오기를 기다린다.

### classic 프로토콜은 그룹 전체 동기화 장벽에 의존한다

[KIP-848 의 동기 절](https://cwiki.apache.org/confluence/display/KAFKA/KIP-848%3A+The+Next+Generation+of+the+Consumer+Rebalance+Protocol)은 classic 프로토콜의 구조적 약점을 이렇게 적는다. "The protocol relies on a group-wide synchronization barrier." 소비자 하나가 들어오거나 나가거나 죽을 때마다 그룹 전체가 리밸런스에 참여해야 한다. 그룹 전체의 소비가 멈추는 것은 eager 할당기를 쓸 때다. eager 는 리밸런스 전에 모든 파티션을 회수하고, 협력 할당기는 가진 파티션을 유지한 채 리밸런스한다(아래 "eager 와 협력 리밸런싱의 차이" 절). 같은 KIP 절은 협력 리밸런싱도 이 장벽에 의존한다고 쓴다.

## 기본 할당 전략은 Range 이고 협력 리밸런싱은 따로 켜야 한다

4.4 의 `partition.assignment.strategy` 기본값은 `[RangeAssignor, CooperativeStickyAssignor]` 다(3.0 부터). [설정 설명](https://kafka.apache.org/44/configuration/consumer-configs/)은 이 목록이 기본으로는 `RangeAssignor` 를 쓰고, 롤링 재시작(소비자를 한 대씩 차례로 다시 띄우는 것) 한 번으로 목록에서 `RangeAssignor` 를 빼면 `CooperativeStickyAssignor` 로 올라갈 수 있게 해 둔 것이라고 설명한다. **기본 설정 그대로면 협력 리밸런싱은 켜져 있지 않다.**

| 할당기 | 나누는 방식 | 리밸런스 방식 |
|---|---|---|
| [`RangeAssignor`](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/RangeAssignor.html) | 토픽마다 파티션을 번호순, 소비자를 사전순으로 나눈다. 나누어떨어지지 않으면 앞쪽 소비자가 하나씩 더 받는다 | eager |
| [`RoundRobinAssignor`](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/RoundRobinAssignor.html) | 전체 파티션을 돌아가며 배정한다. 구독이 같으면 개수 차이가 1 이내다 | eager |
| [`StickyAssignor`](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/StickyAssignor.html) | 최대한 균형을 맞추고, 그다음 기존 할당을 최대한 유지한다 | eager |
| [`CooperativeStickyAssignor`](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/CooperativeStickyAssignor.html) | `StickyAssignor` 와 같은 할당 논리 | 협력(cooperative) |

`RangeAssignor` 는 토픽 단위로 나누기 때문에 여러 토픽을 구독하면 쏠림이 쌓인다. Javadoc 의 예시는 소비자 2개가 파티션 3개짜리 토픽 2개를 구독하는 경우다. 첫 소비자가 4개, 둘째가 2개를 받는다.

### eager 와 협력 리밸런싱의 차이

eager 프로토콜은 리밸런스 전에 소비자가 가진 파티션을 모두 회수한다("always revokes all partitions before rebalancing"). 협력 리밸런싱([KIP-429](https://cwiki.apache.org/confluence/display/KAFKA/KIP-429%3A+Kafka+Consumer+Incremental+Rebalance+Protocol), 2.4.0)은 소비자가 리밸런스 동안 가진 파티션을 유지하고, 다른 소비자에게 옮겨야 할 파티션만 마지막에 회수한다. 회수한 소비자는 후속 리밸런스를 한 번 더 일으켜, 그 파티션이 새 주인에게 안전하게 넘어가게 한다.

- 리밸런스 중에도 `poll()` 은 계속 가진 파티션의 데이터를 돌려줄 수 있다([3.0 문서에 실린 2.5.0 업그레이드 노트](https://kafka.apache.org/30/getting-started/upgrade/))
- 협력 모드에서 `commitSync()` 는 `RebalanceInProgressException` 을 던질 수 있다. 치명적인 `CommitFailedException` 과 구분하려는 것이고, 리밸런스를 마친 뒤 아직 가진 파티션의 오프셋을 다시 커밋하라는 뜻이다(2.5.0)
- 협력 모드를 켜려면 그룹의 모든 소비자가 이 할당기를 써야 한다

eager 프로토콜은 3.1 에서 deprecated 됐다(KAFKA-13439, [다운로드 페이지](https://kafka.apache.org/community/downloads/)의 3.1.0 항목).

```properties
# 협력 리밸런싱만 쓰도록 할당기 목록을 하나로 줄인다 (롤링 재시작 한 번)
partition.assignment.strategy=org.apache.kafka.clients.consumer.CooperativeStickyAssignor
```

3.5 부터는 내장 할당기가 랙 인지 할당(소비자와 같은 랙, 즉 같은 물리 위치·가용 영역에 복제본이 있는 파티션을 그 소비자에게 주는 할당)을 지원한다(KIP-881, [3.5 릴리스 글](https://kafka.apache.org/blog/2023/06/15/apache-kafka-3.5.0-release-announcement/)). 소비자의 `client.rack` 과 파티션 복제본의 랙 정보가 모두 있을 때 쓰이고, Javadoc 은 랙 맞춤보다 균형을 우선한다고 적는다.

## 정적 멤버십은 재시작 때 생기는 리밸런스를 줄인다

동적 멤버는 다시 시작할 때마다 새 멤버 ID 를 받는다. 그룹은 이것을 이전 멤버가 나가고 새 멤버가 들어온 것으로 보고 리밸런스한다. 정적 멤버십([KIP-345](https://cwiki.apache.org/confluence/display/KAFKA/KIP-345%3A+Introduce+static+membership+protocol+to+reduce+consumer+rebalances), 2.3.0)은 인스턴스에 고정 ID 를 붙여 이 리밸런스를 피한다. [설계 문서의 Static Membership 절](https://kafka.apache.org/44/design/design/)은 브로커와 클라이언트 모두 2.3 이상이어야 한다고 적는다.

```properties
# 인스턴스마다 다른 값을 준다. 같은 그룹에 같은 ID 는 한 번에 하나만 허용된다
group.instance.id=order-consumer-1
```

- 정적 멤버는 종료할 때 그룹 탈퇴 요청(LeaveGroup)을 보내지 않는다. 리밸런스는 `session.timeout.ms` 가 지나야 일어난다
- 그래서 KIP-345 는 세션 타임아웃을 충분히 크게 잡으라고 권한다. 그 안에 돌아오면 리밸런스 없이 같은 파티션을 다시 받는다
- 같은 ID 로 두 인스턴스가 붙으면 브로커가 `FencedInstanceIdException` 으로 중복 쪽을 바로 종료시킨다
- 정적 멤버와 동적 멤버는 한 그룹에 섞여 있어도 된다
- 3.2 에서는 정적 멤버십일 때 리더가 할당 계산을 건너뛰도록 바뀌었다(KIP-814)

정적 멤버십이 리밸런스를 없애지는 않는다. 세션 타임아웃 안에 돌아오지 못하면 재할당된다. [소비자 설정](https://kafka.apache.org/44/configuration/consumer-configs/)은 정적 멤버가 `max.poll.interval.ms` 를 넘기면 하트비트를 멈추고, 세션 타임아웃이 지난 뒤 파티션이 재할당된다고 쓴다. 정적 멤버가 종료했을 때와 같은 동작이다.

## 소비자를 파티션 수보다 늘리면 남는 소비자는 파티션을 받지 못한다

파티션 하나는 그룹 안의 소비자 하나에게만 가므로, 한 그룹의 병렬 소비 수는 파티션 수를 넘지 못한다. 공식 문서가 이 경우를 한 문장으로 설명하는 곳은 찾지 못했다. 근거는 다음 셋을 함께 읽은 것이다.

- 파티션은 그룹 안에서 정확히 한 소비자에게 할당된다([설계 문서](https://kafka.apache.org/44/design/design/))
- [운영 문서](https://kafka.apache.org/44/operations/basic-kafka-operations/)의 `--describe --members` 출력 예시에 `#PARTITIONS` 가 0 인 멤버가 나온다. 문서가 이유를 설명하지는 않는다
- [KIP-932](https://cwiki.apache.org/confluence/display/KAFKA/KIP-932%3A+Queues+for+Kafka)는 동기에서 그룹의 소비자 수와 파티션 수가 묶여 있어 사용자가 병렬 소비를 위해 파티션을 일부러 많이 만든다("over-partition")고 적는다

파티션을 나중에 늘릴 수는 있다. 그룹은 메타데이터 갱신으로 새 파티션을 알아채고 재할당한다. 이때 `auto.offset.reset=latest` 면 앞에서 본 대로 새 파티션의 초기 레코드를 건너뛸 수 있다. 키가 같은 레코드가 같은 파티션으로 가는 생산자 쪽 규칙은 [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)에서 다뤘다.

## KIP-848 은 리밸런스 계산을 브로커로 옮겼다

[KIP-848](https://cwiki.apache.org/confluence/display/KAFKA/KIP-848%3A+The+Next+Generation+of+the+Consumer+Rebalance+Protocol)은 3.7 에서 얼리 액세스로 들어왔고([3.7 릴리스 글](https://kafka.apache.org/blog/2024/02/27/apache-kafka-3.7.0-release-announcement/)), 4.0 에서 GA 가 됐다([4.0 릴리스 글](https://kafka.apache.org/blog/2025/03/18/apache-kafka-4.0.0-release-announcement/)). [4.4 업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/)는 4.0 으로 업그레이드를 확정(finalize)하면 서버에서 이 프로토콜이 자동으로 켜진다고 쓴다.

KIP 가 내건 설계 목표는 다음과 같다.

- 그룹 전체 동기화 장벽에 의존하지 않는, 진짜 점진적이고 협력적인 프로토콜
- 복잡도를 소비자에서 그룹 코디네이터로 옮긴다
- 보장 수준은 최악의 경우 at-least-once, 멤버 사이 인계가 깔끔하면 exactly-once

동작 방식도 바뀌었다. 소비자가 하트비트(`ConsumerGroupHeartbeat` API)를 보내면, 코디네이터는 응답에 그 소비자가 가져야 할 할당을 실어 보낸다. 소비자는 받은 목표 할당에 맞춰 파티션을 회수하거나 받는다. 할당 계산은 기본적으로 브로커 쪽 할당기가 한다.

### 클라이언트에서 켜야 쓴다

서버에서는 켜져 있어도, 4.4 클라이언트의 `group.protocol` 기본값은 `classic` 이다([소비자 설정](https://kafka.apache.org/44/configuration/consumer-configs/)). [리밸런스 프로토콜 운영 문서](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/)도 "the protocol is not enabled by default" 라고 쓴다.

```properties
# 새 프로토콜로 그룹에 참여한다. 할당기는 브로커 쪽 이름으로 고른다
group.protocol=consumer
group.remote.assignor=uniform
```

같은 문서에 실린 타임라인(KIP-1274)은 5.0 에서 소비자 기본값을 consumer 프로토콜로 바꾸고 classic 은 계속 지원하며, 6.0 에서는 consumer 프로토콜만 남긴다고 적는다.

consumer 프로토콜로 바꾸면 설정이 옮겨 간다.

| classic 에서 쓰던 것 | consumer 프로토콜에서 |
|---|---|
| `session.timeout.ms`, `heartbeat.interval.ms` (소비자 설정) | 쓸 수 없다. 브로커 설정 `group.consumer.session.timeout.ms`(45000), `group.consumer.heartbeat.interval.ms`(5000) |
| `partition.assignment.strategy` | 쓸 수 없다. 클라이언트는 `group.remote.assignor` 로 고르고, 브로커의 `group.consumer.assignors`(기본 `uniform,range`, 첫 항목이 기본) 중에서 정한다 |
| `RangeAssignor` | `range` |
| `CooperativeStickyAssignor`, `StickyAssignor`, `RoundRobinAssignor` | `uniform` |
| `enforceRebalance()` | 쓸 수 없다 |

정규식 구독은 서버 쪽에서 RE2J(Google RE2 문법을 따르는 Java 정규식 라이브러리)로 평가한다(`subscribe(SubscriptionPattern)`). 소비자 내부 스레딩 모델도 같이 바뀌었다.

### 기존 그룹을 옮기는 방법

- 빈 그룹은 자동으로 변환된다
- 운영 중인 그룹은 소비자를 `group.protocol=consumer` 로 롤링 배포한다. 첫 consumer 멤버가 들어올 때 그룹이 classic 에서 consumer 로 바뀌고, 마지막 consumer 멤버가 나가면 다시 classic 으로 돌아간다
- 이 전환 정책은 브로커 설정 `group.consumer.migration.policy`(기본 `bidirectional`)가 정한다
- 커스텀 메타데이터를 넣는 할당기를 쓰는 classic 그룹은 온라인 변환이 안 된다
- 새 프로토콜을 한 번 쓴 클러스터는 3.4.1 이상으로만 다운그레이드할 수 있다

## classic 프로토콜을 계속 쓰는 경우

- 클라이언트 기본값이 `classic` 이다. 설정을 바꾸지 않은 소비자는 모두 classic 으로 붙는다
- [운영 문서](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/)는 클라이언트 쪽 할당기를 지원하지 않는다고 쓴다. 직접 만든 할당기를 쓰는 그룹은 옮길 수 없다. KIP-848 본문은 클라이언트 쪽 할당 모드를 설계에 넣었지만, 4.4 문서 기준으로는 미지원이다
- 랙 인지 할당도 아직 완전히 지원하지 않는다(KAFKA-19387 진행 중)
- KIP-848 은 Kafka Connect 를 대상으로 하지 않는다

새로 만드는 그룹이라도 위 제약에 걸리면 classic 에 `CooperativeStickyAssignor` 와 정적 멤버십을 조합하는 쪽이 4.4 에서 고를 수 있는 길이다.

## share group 은 파티션 수 제한 없이 레코드 단위로 확인응답하고 순서는 보장하지 않는다

소비자 그룹이 파티션 수에 묶이는 문제를 다른 방식으로 푸는 것이 share group([KIP-932](https://cwiki.apache.org/confluence/display/KAFKA/KIP-932%3A+Queues+for+Kafka), Queues for Kafka)이다. 단계는 이렇게 밟았다.

- 4.0 — 얼리 액세스([4.0 릴리스 글](https://kafka.apache.org/blog/2025/03/18/apache-kafka-4.0.0-release-announcement/))
- 4.1 — preview. 프로덕션용은 아니라고 명시했다([4.1 릴리스 글](https://kafka.apache.org/blog/2025/09/04/apache-kafka-4.1.0-release-announcement/)). `kafka-features.sh` 로 `share.version=1` 로 올려 켰다
- 4.2 — "production-ready"([업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/) 4.2.0). 4.2.1 에서 share group 경로의 데드락을 고쳤다(KAFKA-20505)

[설계 문서의 The Share Consumer 절](https://kafka.apache.org/44/design/design/)이 드는 소비자 그룹과의 차이는 넷이다.

- 한 파티션을 여러 소비자에게 할당할 수 있다
- 소비자 수가 파티션 수를 넘어도 된다
- 레코드 단위로 확인응답(acknowledge)한다
- 레코드마다 전달 시도 횟수를 센다

소비자는 받은 레코드를 수락(Acknowledge), 반환(Release), 거부(Reject), 잠금 연장(Renew)하거나, 아무것도 하지 않아 잠금이 풀리게 둘 수 있다. [그룹 설정](https://kafka.apache.org/44/configuration/group-configs/)의 기본값은 잠금 시간 `share.record.lock.duration.ms` 30000, 전달 횟수 한도 `share.delivery.count.limit` 5, 시작 위치 `share.auto.offset.reset` `latest` 다.

share group 은 레코드 순서를 보장하지 않는다. 4.2 업그레이드 노트는 "Use share groups in cases where records are processed one at a time, rather than as part of an ordered stream." 이라고 쓴다. 파티션 안 순서가 필요한 처리에는 맞지 않는다.

운영 쪽에서 알아 둘 것도 있다. share group 의 상태는 `__consumer_offsets` 가 아니라 별도 내부 토픽 `__share_group_state` 에 저장된다. 기본 설정은 복제본 3개를 쓰고 브로커가 최소 3대 있어야 한다. 브로커가 그보다 적으면 `share.coordinator.state.topic.replication.factor` 와 `share.coordinator.state.topic.min.isr` 를 낮춰야 한다. 관리 도구는 `kafka-share-groups.sh` 다. 4.0 얼리 액세스의 share 소비자는 4.1 브로커에 붙지 못한다(RPC 버전 변경).

## 자주 헷갈리는 설정

| 흔한 이해 | 4.4 문서 기준 |
|---|---|
| 4.0 부터 KIP-848 이 기본이다 | 서버는 4.0 부터 켜져 있지만 클라이언트 기본값은 `classic` 이다 |
| 기본 할당 전략은 협력 스티키다 | 목록 첫 항목인 `RangeAssignor` 가 쓰인다 |
| 커밋 오프셋은 마지막으로 처리한 오프셋이다 | 다음에 읽을 오프셋이다 |
| 하트비트 설정은 어느 프로토콜에서나 소비자 설정이다 | consumer 프로토콜에서는 브로커 설정 `group.consumer.*` 이다 |
| `max.poll.interval.ms` 는 하트비트 주기와 비슷하다 | 세션 타임아웃은 하트비트 생존을, `max.poll.interval.ms` 는 `poll()` 진행을 본다 |
| `earliest` 면 재시작마다 처음부터 읽는다 | 커밋 오프셋이 없거나 범위를 벗어난 파티션에만 적용된다 |
| 정적 멤버십이면 리밸런스가 안 일어난다 | 세션 타임아웃 안에 돌아올 때만 억제된다 |
| 소비자를 늘리면 처리량이 계속 는다 | 그룹의 병렬 소비 수는 파티션 수를 넘지 못한다 |

## 확인하지 못한 것

- 그룹 이름에서 코디네이터를 정하는 계산식. 공식 문서는 "based on their group names" 까지만 말한다
- 자동 커밋이 4.x 에서 `poll()` 호출 안에서 실행되는지 별도 스레드에서 실행되는지. 4.4 설정 설명은 "periodically committed in the background" 라고만 쓴다
- `auto.offset.reset` 의 `by_duration` 이 몇 버전에 어느 KIP 로 들어왔는지
- eager 프로토콜이 완전히 제거된 버전
- KIP-1274 원문. 위 타임라인은 4.4 운영 문서의 인용으로만 확인했다
- share group 이 4.2 이후 기본으로 켜져 있는지, 켜는 방법이 바뀌었는지

## 정리

이 글에서 다룬 4.4 기본값을 한곳에 모은다.

| 설정 | 기본값 | 어디 설정 |
|---|---|---|
| `enable.auto.commit` / `auto.commit.interval.ms` | `true` / 5000 | 소비자 |
| `auto.offset.reset` | `latest` | 소비자 |
| `session.timeout.ms` / `heartbeat.interval.ms` | 45000 / 3000 (classic 전용) | 소비자 |
| `max.poll.interval.ms` | 300000 | 소비자 |
| `partition.assignment.strategy` | `[RangeAssignor, CooperativeStickyAssignor]` | 소비자 |
| `group.protocol` | `classic` | 소비자 |
| `group.consumer.session.timeout.ms` / `group.consumer.heartbeat.interval.ms` | 45000 / 5000 | 브로커 |
| `group.consumer.assignors` | `uniform,range` | 브로커 |
| `group.initial.rebalance.delay.ms` | 3000 | 브로커 |
| `offsets.retention.minutes` | 10080 (7일) | 브로커 |

소비자 쪽 선택은 세 갈래로 나뉜다. 커밋을 처리 앞에 두느냐 뒤에 두느냐가 유실과 중복 중 무엇을 감수할지를 정한다. 리밸런스 비용은 classic 에서는 협력 할당기와 정적 멤버십으로 줄이고, 4.0 이후에는 `group.protocol=consumer` 로 브로커 쪽 프로토콜을 쓸 수 있다. 파티션 수보다 많은 소비자가 필요하고 순서가 상관없는 작업이면 share group 이 있다.

커밋한 오프셋과 처리 결과를 하나로 묶는 트랜잭션은 [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html), 보존 기간과 오프셋 되감기를 이용한 재처리는 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

### 연재 목록

1. [Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)
2. [Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)
3. Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱 (이 글)
4. [Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)
5. [Kafka 5편 · 전달 보장 수준과 트랜잭션](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)
6. [Kafka 6편 · 보존 기간·로그 압축·재처리](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)
