---
title:  "Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정"
subtitle: "acks=all 쓰기가 성공하는 조건과 3.7 부터 바뀐 소비자 노출 조건을 브로커 3대로 재현하고, 리더 선출·ELR·KRaft·fsync 기본값을 Kafka 4.4 문서로 정리했다"
description: "acks=all 쓰기가 성공하는 조건과 3.7 부터 바뀐 소비자 노출 조건을 브로커 3대로 재현하고, 리더 선출·ELR·KRaft·fsync 기본값을 Kafka 4.4 문서로 정리했다"

categories:
  - Messaging
tags:
  - Kafka
  - 고가용성

date: 2026-12-17 16:04
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
## 결론부터

Kafka 4.4.0 기준이다.

- 쓰기는 파티션 리더가 받고, 팔로워가 리더에서 가져가 복제한다. 리더를 따라잡은 복제본의 목록을 ISR(in-sync replicas)이라 한다
- `acks=all` 쓰기는 ISR 크기가 `min.insync.replicas`(복제 계수보다 크면 복제 계수) 이상이고 현재 ISR 전원이 받아야 성공한다
- `min.insync.replicas` (쓰기를 받는 데 필요한 ISR 최소 크기) 기본값은 1이다. 이 값 그대로면 ISR 이 리더 하나로 줄어도 `acks=all` 쓰기가 성공한다. 문서가 예로 드는 조합은 replication factor 3, `min.insync.replicas=2`, `acks=all` 이다
- 3.7.0 부터는 ISR 크기가 이 하한보다 작으면 acks 설정과 무관하게 high watermark(HW, 소비자에게 보여도 되는 끝 오프셋)가 오르지 않는다. 그래서 `acks=1` 쓰기는 성공하는데 소비자에게는 안 보이는 상태가 생긴다. 설계 문서에는 4.0 판부터 적혀 있다. 아래에서 4.4.0 브로커 3대로 재현했다
- 새 리더는 컨트롤러(클러스터 메타데이터와 리더 선출을 맡는 노드)가 ISR 에서 고르고, ISR 이 비면 ELR(Eligible Leader Replicas, ISR 밖이지만 HW 까지의 데이터가 보장된 복제본)에서 고른다. 데이터가 보장되지 않은 복제본을 리더로 세우는 unclean 선출은 0.11.0.0 부터 기본으로 꺼져 있다. ELR 은 4.0 에서 선택 기능으로 들어왔고, 4.1 부터 새 클러스터에서 기본으로 켜진다
- 4.0 부터 ZooKeeper 모드가 없다. 클러스터 메타데이터는 KRaft(ZooKeeper 대신 Kafka 자체 Raft 쿼럼으로 메타데이터를 관리하는 모드) 컨트롤러 쿼럼이 관리한다
- 기본 설정은 쓰기마다 fsync(파일 내용을 디스크에 강제로 내려쓰는 시스템 호출) 하지 않는다(`log.flush.interval.messages`·`log.flush.scheduler.interval.ms` 기본값이 Long 최댓값)

## 파티션마다 리더 하나와 팔로워들이 복제본을 나눠 갖는다

복제 단위는 토픽이 아니라 파티션이다(파티션 구조는 [1편](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)). [설계 문서](https://kafka.apache.org/44/design/design/)의 정의는 이렇다.

> Under non-failure conditions, each partition in Kafka has a single leader and zero or more followers. The total number of replicas including the leader constitute the replication factor. All writes go to the leader of the partition, and reads can go to the leader or the followers of the partition.

- replication factor(복제 계수) — 리더를 포함한 복제본 수. 복제하지 않는 토픽은 복제 계수가 1인 복제 토픽으로 구현돼 있다
- 팔로워는 일반 소비자처럼 리더에게서 가져온다(pull). 문서 표현으로 "Followers consume messages from the leader just as a normal Kafka consumer would"
- 브로커 설정 `default.replication.factor` 의 기본값은 1이다. 자동 생성 토픽 등에 쓰이는 값이다 ([브로커 설정](https://kafka.apache.org/44/configuration/broker-configs/))
- 오프셋을 저장하는 내부 토픽의 `offsets.topic.replication.factor` 기본값은 3이다. 브로커가 1대인 환경에서는 이 값을 조정해야 한다

읽기는 기본적으로 리더가 받는다. 소비자의 `client.rack` 과 브로커의 `replica.selector.class` 를 설정하면 가까운 팔로워에서 읽을 수 있다([KIP-392](https://cwiki.apache.org/confluence/display/KAFKA/KIP-392%3A+Allow+consumers+to+fetch+from+closest+replica). KIP 는 Kafka Improvement Proposal, Kafka 의 변경 제안 문서다). `replica.selector.class` 의 기본값은 null 이고, 이때는 리더를 고르는 구현이 쓰인다.

## ISR 에 남는 조건은 세션 유지와 뒤처진 시간 두 가지다

Kafka 는 과반 투표 대신 ISR 을 쓴다.

> Instead of majority vote, Kafka dynamically maintains a set of in-sync replicas (ISR) that are caught-up to the leader. Only members of this set are eligible for election as leader. A write to a Kafka partition is not considered committed until all in-sync replicas have received the write.
> — [설계 문서, Replication](https://kafka.apache.org/44/design/design/)

ELR 을 켠 클러스터에서는 ISR 이 비었을 때 ISR 밖의 복제본도 리더가 될 수 있다. 아래 ELR 절에서 다룬다.

설계 문서가 꼽는 "in sync" 의 조건은 둘이다.

- **컨트롤러와의 세션** — KRaft 에서는 브로커가 주기적으로 하트비트를 보낸다. `broker.session.timeout.ms` 안에 하트비트가 오지 않으면 컨트롤러가 그 노드를 오프라인으로 본다
- **뒤처짐** — 팔로워가 `replica.lag.time.max.ms` 동안 페치 요청을 보내지 않거나 리더의 로그 끝(log end offset)까지 따라오지 못하면 리더가 ISR 에서 뺀다

그래서 ISR 에서 빠지는 경로도 두 가지다. 팔로워가 죽으면 컨트롤러가 세션 상실로 빼고, 세션은 살아 있지만 너무 뒤처지면 리더가 뺀다.

| 설정 | 4.4 기본값 | 메모 |
|---|---|---|
| `replica.lag.time.max.ms` | 30000 | [2.5.0 에서 10초 → 30초](https://kafka.apache.org/30/getting-started/upgrade/) |
| `broker.session.timeout.ms` | 9000 | 컨트롤러가 브로커를 오프라인으로 보는 시간 |
| `broker.heartbeat.interval.ms` | 2000 | 브로커 → 컨트롤러 하트비트 주기 |
| `replica.fetch.wait.max.ms` | 500 | 문서는 이 값을 `replica.lag.time.max.ms` 보다 항상 작게 두라고 한다 |
| `num.replica.fetchers` | 1 | 복제용 페치 스레드 수 |

리더는 팔로워의 뒤처짐을 `replica.lag.time.max.ms`(시간)로 판정한다. 메시지 개수 기준 설정은 0.9.0.0 에서 없어졌다.

> Configuration parameter replica.lag.max.messages was removed. Partition leaders will no longer consider the number of lagging messages when deciding which replicas are in sync.
> — [0.9.0.0 업그레이드 노트](https://kafka.apache.org/30/getting-started/upgrade/)

`replica.fetch.wait.max.ms` 를 `replica.lag.time.max.ms` 보다 작게 두라는 이유도 문서에 있다. 처리량이 낮은 토픽에서 ISR 이 자주 줄어드는 것을 막기 위해서다.

ISR 이 바뀌면 그 내용은 클러스터 메타데이터에 저장된다. 리더가 ISR 을 바꿀 때는 컨트롤러에 요청하는 브로커 간 API 를 쓴다([KIP-497](https://cwiki.apache.org/confluence/display/KAFKA/KIP-497%3A+Add+inter-broker+API+to+alter+ISR), 원문 명칭 AlterIsr). 이 KIP 의 동기는 ZooKeeper 시절 컨트롤러와 리더가 같은 znode(ZooKeeper 가 데이터를 저장하는 트리의 노드)를 함께 고치던 문제였다.

ISR 에서 빠졌던 팔로워가 다시 들어오는 조건은 설계 문서가 "before rejoining, it must fully re-sync again" 까지만 적는다.

## 소비자는 커밋된 메시지까지만 읽는다

Kafka 에서 커밋(committed)은 소비자의 오프셋 커밋과 다른 말이다. 여기서는 복제 조건을 채워 소비자에게 보여도 되는 상태를 가리킨다. 메시지가 ISR 전원에게 복제돼야 하고, 3.7.0 부터는 ISR 크기도 `min.insync.replicas`(복제 계수보다 크면 복제 계수) 이상이어야 한다(바로 아래 절). 오프셋 커밋은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)에서 다뤘다.

> Only committed messages are ever given out to the consumer. This means that the consumer need not worry about potentially seeing a message that could be lost if the leader fails.
> — [설계 문서](https://kafka.apache.org/44/design/design/)

위 문장의 "커밋된 메시지" 경계를 표시하는 값이 high watermark(HW)다. [KIP-966](https://cwiki.apache.org/confluence/display/KAFKA/KIP-966%3A+Eligible+Leader+Replicas)은 HW 를 각 서버가 커밋된 것으로 아는 가장 높은 오프셋이라고 설명한다. 브로커는 `replica.high.watermark.checkpoint.interval.ms`(기본 5000) 주기로 HW 를 디스크에 적는다.

### 3.7 부터 HW 가 오르는 조건에 min.insync.replicas 가 들어갔다

4.4 설계 문서에는 이 문장이 있다.

> Regardless of the acks setting, the messages will not be visible to the consumers until all the following conditions are met: The messages are replicated to all the in-sync replicas. The number of the in-sync replicas is no less than the min.insync.replicas setting.

이 문장은 [4.0 설계 문서](https://kafka.apache.org/40/design/design/)에는 있고 [3.9 설계 문서](https://kafka.apache.org/39/design/design/)에는 없다. 3.9 설계 문서 본문에는 `min.insync.replicas` 라는 문자열 자체가 없다.

변화의 이유는 KIP-966 에 있다. 그전까지 `min.insync.replicas` 는 `acks=all` 요청을 받을지 말지에만 쓰였고, `acks=0`·`acks=1` 요청이나 HW 전진과는 관계가 없었다. KIP-966 은 ISR 크기가 `min.insync.replicas` 이상일 때만 HW 가 오르도록 바꾸자고 제안했다. 이 변경은 문서보다 먼저 3.7.0 에 들어갔다([KAFKA-15583](https://issues.apache.org/jira/browse/KAFKA-15583)). 3.6.2 의 `Partition.scala` 에는 HW 를 올리기 전에 ISR 크기를 보는 검사가 없고, 3.7.0 에는 있다. [4.4 운영 문서](https://kafka.apache.org/44/operations/eligible-leader-replicas/)는 이 규칙을 "strict min ISR" 이라 부르고 일반 적용됐다고 적는다.

### HW 기준 로그 절단에서 메시지가 사라지던 경우와 KIP-101

[KIP-101](https://cwiki.apache.org/confluence/display/KAFKA/KIP-101+-+Alter+Replication+Protocol+to+use+Leader+Epoch+rather+than+High+Watermark+for+Truncation)이 다룬 시나리오다. 팔로워가 재시작하면서 자기 HW 를 기준으로 로그를 잘라내고, 그 팔로워가 곧바로 리더가 되면 메시지가 사라질 수 있다. KIP 제목대로 잘라낼 기준을 HW 에서 leader epoch(리더 세대 번호)로 바꿨고, 0.11.0.0 업그레이드 노트가 이 변경을 "improved replication fault tolerance (see KIP-101)" 로 언급한다.

트랜잭션을 쓰는 `read_committed` 소비자는 HW 가 아니라 LSO(last stable offset)까지만 읽는다. HW 와는 다른 값이고, [5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 다룬다. KRaft 쿼럼 자체에도 high watermark 지표가 있는데, 이것도 데이터 파티션의 HW 와 다른 값이다.

## acks·min.insync.replicas·replication factor 는 같이 정한다

생산자의 `acks` 기본값은 3.0 부터 `all` 이다([KIP-679](https://cwiki.apache.org/confluence/display/KAFKA/KIP-679%3A+Producer+will+enable+the+strongest+delivery+guarantee+by+default)). 이 설정의 세부는 [2편](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)에 있고, 여기서는 브로커 쪽 설정과 맞물리는 부분만 본다.

`acks=all` 의 "all" 은 현재 ISR 전부를 가리킨다.

> Note that "acknowledgement by all replicas" does not guarantee that the full set of assigned replicas have received the message. By default, when acks=all, acknowledgement happens as soon as all the current in-sync replicas have received the message. For example, if a topic is configured with only two replicas and one fails (i.e., only one in sync replica remains), then writes that specify acks=all will succeed. However, these writes could be lost if the remaining replica also fails.
> — [설계 문서, Availability and Durability Guarantees](https://kafka.apache.org/44/design/design/)

`min.insync.replicas` 는 이 상황의 하한을 정한다. 정의는 "`acks=all` 쓰기가 성공하는 데 필요한 ISR 의 최소 수(리더 포함)"이고, 기본값은 1이다([브로커 설정](https://kafka.apache.org/44/configuration/broker-configs/), [토픽 설정](https://kafka.apache.org/44/configuration/topic-configs/)). 같은 설정 설명에 이런 예가 있다.

> E.g., if a topic has replication.factor of 3 and the ISR set includes all three replicas, then all three replicas must acknowledge an acks=all write for it to succeed, even if min.insync.replicas happens to be less than 3.

`min.insync.replicas=2` 는 "두 개만 응답하면 된다" 는 뜻이 아니다. ISR 이 그 아래로 줄었을 때 쓰기를 거부하는 하한이다. 실제 하한은 이 값과 복제 계수 중 작은 쪽이다([4.4.0 Partition.scala](https://github.com/apache/kafka/blob/4.4.0/core/src/main/scala/kafka/cluster/Partition.scala)의 `effectiveMinIsr`). 복제 계수가 1이면 2로 설정해도 리더 혼자 받고 성공하므로, 복제 계수도 같이 올려야 한다. 거부될 때 생산자는 `NotEnoughReplicas` 또는 `NotEnoughReplicasAfterAppend` 예외를 받는다.

위 문서 문장들을 `acks=all` 쓰기에 대입하면 이렇게 갈린다.

| 복제 계수 | `min.insync.replicas` | 현재 ISR | `acks=all` 결과 |
|---|---|---|---|
| 3 | 2 | 3개 | 3개 모두 받아야 성공 |
| 3 | 2 | 2개 | 2개가 받으면 성공 |
| 3 | 2 | 1개 | `NotEnoughReplicas` 로 거부 |
| 2 | 1 (기본값) | 1개 | 리더 혼자 받고 성공. 남은 복제본마저 죽으면 유실 가능 |

문서가 예로 드는 구성은 첫 세 줄이다.

> A typical scenario would be to create a topic with a replication factor of 3, set min.insync.replicas to 2, and produce with acks of "all". This ensures that a majority of replicas must persist a write before it's considered successful by the producer and it's visible to consumers.
> — [브로커 설정, min.insync.replicas](https://kafka.apache.org/44/configuration/broker-configs/)

### 브로커를 하나씩 끄며 확인한 결과

로컬 도커에서 `apache/kafka:4.4.0` 으로 컨트롤러 1대와 브로커 3대를 띄워 재현했다(2026-12-30). 컨트롤러를 따로 둔 것은, 브로커와 겸하면 두 대를 끌 때 쿼럼 과반도 사라져 ISR 이 갱신되지 않기 때문이다. 띄운 스크립트는 이렇다(네트워크와 컨테이너 이름만 짧게 바꿨다). 컨트롤러는 `ctl`, 브로커는 `b1`~`b3` 이고 서로 컨테이너 이름으로 찾는다.

```bash
#!/bin/bash
docker network create kafka-test
run() {   # 이름, node.id, 역할, 리스너, 추가 옵션
  docker run -d --name $1 --network kafka-test \
    -e KAFKA_NODE_ID=$2 -e KAFKA_PROCESS_ROLES=$3 -e KAFKA_LISTENERS=$4 $5 \
    -e KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER \
    -e KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT \
    -e KAFKA_CONTROLLER_QUORUM_VOTERS=9@ctl:9093 -e CLUSTER_ID=4L6g3nShT-eMCtK--X86sw \
    -e KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1 -e KAFKA_HEAP_OPTS="-Xmx256m -Xms128m" \
    apache/kafka:4.4.0
}
run ctl 9 controller CONTROLLER://:9093 ""
for i in 1 2 3; do
  run b$i $i broker PLAINTEXT://:9092 "-e KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://b$i:9092"
done
```

아래 명령은 `docker exec -it b1 bash` 로 들어가 `/opt/kafka/bin` 에서 실행한다. 브로커를 끄고 켜는 것은 호스트에서 `docker stop b2`, `docker start b2` 로 한다.

```bash
# weak 토픽은 min.insync.replicas=1 로 똑같이 만든다
./kafka-topics.sh --bootstrap-server b1:9092 --create --topic safe \
  --replica-assignment 1:2:3 --config min.insync.replicas=2

# b2 와 b3 을 차례로 끄고, 그때마다 쓰기와 ISR 을 본다
echo m-3 | ./kafka-console-producer.sh --bootstrap-server b1:9092 --topic safe \
  --command-property acks=all --command-property enable.idempotence=false
./kafka-topics.sh --bootstrap-server b1:9092 --describe --topic safe

# b1 만 남았을 때 acks=1 로도 써 보고, 브로커를 다시 켜기 전과 후에 각각 읽는다
echo m-4 | ./kafka-console-producer.sh --bootstrap-server b1:9092 --topic safe \
  --command-property acks=1 --command-property enable.idempotence=false
./kafka-console-consumer.sh --bootstrap-server b1:9092 --topic safe \
  --partition 0 --offset earliest --timeout-ms 5000
```

`--command-property` 는 4.2 에서 들어온 이름이다. 4.1 이하에서는 `--producer-property` 를 쓴다.

| 켜진 브로커 | `safe` 의 ISR | 쓰기 | 결과 |
|---|---|---|---|
| 3대 | 1,2,3 | `safe`, `acks=all` | 성공 |
| 2대 | 1,3 | `safe`, `acks=all` | 성공 |
| 1대 | 1 | `safe`, `acks=all` | `NotEnoughReplicasException` |
| 1대 | 1 | `safe`, `acks=1` | 쓰기는 성공. **소비자에게 안 보임** |
| 1대 | 1 | `weak`, `acks=all` | 성공. 소비자에게도 보임 |

네 번째 줄의 메시지는 브로커 하나를 다시 켜 ISR 이 1,2 가 된 뒤에야 읽혔다. 브로커 1대만 남았을 때 `safe` 의 `Elr` 에는 3 이 적혔고, `weak` 의 `Elr` 은 비어 있었다.

거부될 때 생산자에 찍힌 메시지는 이렇다.

```text
org.apache.kafka.common.errors.NotEnoughReplicasException: Messages are rejected since there are fewer in-sync replicas than required.
```

설정으로 옮기면 아래와 같다. 세 줄은 넣는 곳이 다르다.

```properties
# 생산자: 현재 ISR 전원이 받아야 성공 (3.0 부터 기본값)
acks=all
# 토픽: ISR 이 2 미만이면 acks=all 쓰기를 거부
min.insync.replicas=2
# 브로커: 자동 생성 토픽의 복제 계수 (기본값 1)
default.replication.factor=3
```

`min.insync.replicas` 의 기본값을 토픽마다 적지 않고 한 번에 바꾸려면 **브로커가 아니라 클러스터 레벨 설정**으로 둔다. 4.1 이후 새 클러스터처럼 ELR 이 켜져 있으면 브로커 레벨 값은 제거되고 바꿀 수도 없다([ELR 운영 문서](https://kafka.apache.org/44/operations/eligible-leader-replicas/)).

설계 문서가 내구성을 우선할 때 쓰라고 드는 설정은 둘이다. unclean 선출을 끄는 것과 최소 ISR 크기를 정하는 것이다. 대가도 같이 적혀 있다. ISR 이 최소 크기 아래로 떨어지면 그 파티션의 `acks=all` 쓰기는 거부된다.

## 리더가 죽으면 컨트롤러가 ISR 에서 새 리더를 고른다

> If the controller detects the failure of a broker, it is responsible for electing one of the remaining members of the ISR to serve as the new leader.
> — [설계 문서, Replica Management](https://kafka.apache.org/44/design/design/)

ISR 이 하나라도 살아 있으면 커밋된 메시지는 남는다. 설계 문서의 보장 문장은 "a committed message will not be lost, as long as there is at least one in sync replica alive, at all times" 이다.

ISR 이 전부 죽었을 때, ELR 을 쓰지 않는다면 둘 중 하나를 고른다. ELR 을 쓰는 경우는 아래 절에서 본다.

- ISR 복제본이 돌아올 때까지 기다린다 — 그동안 파티션을 쓸 수 없다. 문서 표현으로 "If such replicas were destroyed or their data was lost, then we are permanently down."
- ISR 밖 복제본을 리더로 세운다 — unclean leader election(비정상 리더 선출). 그 복제본에 없던 커밋된 메시지는 사라진다

`unclean.leader.election.enable` 의 기본값은 브로커·토픽 모두 false 다. 0.11.0.0 에서 바뀌었다.

> Unclean leader election is now disabled by default. The new default favors durability over availability.
> — [0.11.0.0 업그레이드 노트](https://kafka.apache.org/30/getting-started/upgrade/)

KRaft 에서 이 설정을 동적으로 켜면 주기적으로 도는 스레드가 처리한다. 브로커 설정 문서 기준으로 그 주기의 기본값은 5분이다. 바로 적용하려면 `kafka-leader-election.sh` 에 `--election-type unclean` 을 준다.

선출과 별개로, 브로커가 돌아온 뒤 리더를 원래 자리로 되돌리는 기능도 있다. 복제본 목록의 첫 번째가 선호 리더(preferred replica)다. `auto.leader.rebalance.enable` 기본값 true, 점검 주기 `leader.imbalance.check.interval.seconds` 기본값 300 이다. 이걸 끄면 `kafka-leader-election.sh --election-type preferred` 로 직접 돌린다([기본 운영](https://kafka.apache.org/44/operations/basic-kafka-operations/)).

### ISR 이 비어도 ELR 에서 unclean 선출 없이 리더를 고른다

[KIP-966](https://cwiki.apache.org/confluence/display/KAFKA/KIP-966%3A+Eligible+Leader+Replicas)은 이런 시나리오에서 출발한다. ISR 이 리더 하나로 줄었다. 그 리더 노드가 비정상 종료로 로컬 데이터를 잃은 채 다시 리더가 됐다. 팔로워들이 그 리더를 따라 로그를 잘라내면서 클러스터 전체에서 데이터가 사라진다. KIP 는 이를 "last replica standing" 문제라 부른다.

ELR(Eligible Leader Replicas)은 ISR 에는 없지만 HW 까지의 데이터를 갖고 있다고 보장되는 복제본 목록이다. 컨트롤러가 파티션 메타데이터에 저장하고, 비정상 종료로 등록된 멤버는 목록에서 뺀다. 이 KIP 와 함께 ISR 이 비어 있는 상태도 허용됐다("The ISR can be empty now.").

[4.4 운영 문서](https://kafka.apache.org/44/operations/eligible-leader-replicas/)의 선출 순서는 이렇다.

> If ISR is not empty, select one of them. If ELR is not empty, select one that is not fenced. Select the last known leader if it is unfenced.

fenced 는 컨트롤러가 그 브로커를 활동 중으로 인정하지 않아 리더로 세우지 않는 상태이고, unfenced 는 그 반대다.

ELR 에서 고르는 것은 unclean 선출이 아니다. HW 까지의 데이터가 보장된 복제본을 고르는 것이라 커밋된 메시지를 잃지 않는다.

| 버전 | ELR 상태 |
|---|---|
| 4.0 | 사용 가능. `eligible.leader.replicas.version=1` 로 켜야 한다. 0 으로 되돌릴 수 있다 |
| 4.1 | 새로 만든 클러스터에서는 기본으로 켜진다 |

ELR 을 켜면 `min.insync.replicas` 를 다루는 규칙도 바뀐다. 운영 문서 기준으로 브로커 레벨 값이 없어지고 클러스터 레벨로 설정하며, 토픽 값을 바꾸면 그 토픽의 ELR 상태가 초기화된다. ELR 조회는 `DescribeTopicPartitions` API 로 한다.

## KRaft 는 메타데이터를 컨트롤러 쿼럼의 로그로 관리한다

앞 절의 "컨트롤러" 는 KRaft 컨트롤러다. [KIP-500](https://cwiki.apache.org/confluence/display/KAFKA/KIP-500%3A+Replace+ZooKeeper+with+a+Self-Managed+Metadata+Quorum)은 ZooKeeper 의존을 없애고 메타데이터를 Kafka 자신 안에 두자는 제안이었다.

> We would like to remove this dependency on ZooKeeper. This will enable us to manage metadata in a more scalable and robust way, enabling support for more partitions. It will also simplify the deployment and configuration of Kafka.

- 쿼럼(quorum, 과반이 동의해야 결정이 나는 노드 묶음) — 컨트롤러 여러 대 중 하나가 활성 컨트롤러다. 나머지는 활성 컨트롤러의 기록을 복제하는 대기 노드다. 모두 최신 상태를 따라가고 있어서 장애 전환 때 긴 재적재가 필요 없다고 KIP-500 은 설명한다
- 대수 — 과반이 살아 있어야 동작한다. KIP-500 의 예로 3대 쿼럼은 1대, 5대 쿼럼은 2대 장애를 견딘다. [운영 문서](https://kafka.apache.org/44/operations/kraft/)도 컨트롤러를 보통 3대 또는 5대로 둔다고 쓴다
- 역할 — `process.roles` 에 `broker`, `controller`, `broker,controller`(combined) 중 하나를 준다. 운영 문서는 "Combined mode is not recommended in critical deployment environments." 라고 쓴다
- 메타데이터 로그 — `__cluster_metadata-0` 토픽에 이벤트로 쌓이고, 스냅샷은 `.checkpoint` 파일이다. `kafka-dump-log.sh --cluster-metadata-decoder` 로 열어볼 수 있다
- 포맷 — 저장소를 자동으로 포맷하지 않는다. `kafka-storage.sh format` 을 직접 돌리고, 쿼럼 구성은 `--standalone` 또는 `--initial-controllers` 로 정한다

자동 포맷을 하지 않는 이유는 운영 문서에 있다.

> If a majority of the controllers were able to start with an empty log directory, a leader might be able to be elected with missing committed data.

쿼럼 접속 설정은 3.9 에서 바뀌었다. [3.9 부터 KIP-853 동적 쿼럼](https://kafka.apache.org/39/getting-started/upgrade/)을 쓸 수 있고, 이때는 `controller.quorum.bootstrap.servers` 를 쓴다. 예전의 `controller.quorum.voters` 는 정적 쿼럼용이고, [운영 문서](https://kafka.apache.org/44/operations/kraft/) 표현으로 "KRaft version 1 deprecated the controller.quorum.voters property" 다. 쿼럼 타이밍 기본값은 `controller.quorum.election.timeout.ms` 1000, `controller.quorum.fetch.timeout.ms` 2000 이다.

### ZooKeeper 에서 KRaft 로 넘어간 버전

| 버전 | 변화 | 근거 |
|---|---|---|
| 2.8 | KRaft 얼리 액세스 | [KIP-833](https://cwiki.apache.org/confluence/display/KAFKA/KIP-833%3A+Mark+KRaft+as+Production+Ready) |
| 3.0 | 프리뷰 | KIP-833 |
| 3.3 | 새 클러스터용 프로덕션 준비 완료 | KIP-833, [3.3.1 노트](https://kafka.apache.org/39/getting-started/upgrade/) |
| 3.5 | ZooKeeper deprecated | [3.5.0 릴리스 글](https://kafka.apache.org/blog/2023/06/15/apache-kafka-3.5.0-release-announcement/) |
| 3.6 | ZooKeeper → KRaft 마이그레이션 프로덕션 사용 가능(JBOD 제외) | [3.7.0 릴리스 글](https://kafka.apache.org/blog/2024/02/27/apache-kafka-3.7.0-release-announcement/) |
| 4.0 | ZooKeeper 모드 제거 | [4.x 업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/) |

4.0 업그레이드 노트의 문장은 "Apache Kafka 4.0 only supports KRaft mode - ZooKeeper mode has been removed." 이다. 4.0 이상으로 올리려면 이미 KRaft 모드여야 하고, 소프트웨어와 메타데이터 버전이 3.3.x 이상이어야 한다. ZooKeeper 클러스터는 먼저 KRaft 로 마이그레이션하고, 3.3 미만 KRaft 클러스터는 3.9.x 를 거쳐 올리라고 노트가 권한다.

KIP-833 의 일정은 참고만 한다. KIP 스스로 타임라인을 "very rough and subject to change" 라고 적었다. 본문 안에서도 ZooKeeper deprecated 시점이 3.5 와 3.4 로 엇갈리게 적혀 있는데, 실제 릴리스는 3.5 였다.

KRaft 로 오면서 없어진 설정도 있다. `zookeeper.*`, `inter.broker.protocol.version`(대신 `metadata.version` 을 `kafka-features.sh` 로 다룬다), `control.plane.listener.name`, `controlled.shutdown.max.retries`, `controlled.shutdown.retry.backoff.ms`, `leader.imbalance.per.broker.percentage` 등이다([ZooKeeper 와 KRaft 차이](https://kafka.apache.org/44/getting-started/zk2kraft/)).

## broker.rack 으로 복제본을 랙마다 나눠 둔다

복제 계수가 3이어도 세 복제본이 같은 랙에 있으면 랙 하나가 나갈 때 함께 사라진다. `broker.rack`(기본값 null)은 이 경우를 위한 설정이다.

> The rack awareness feature spreads replicas of the same partition across different racks. This extends the guarantees Kafka provides for broker-failure to cover rack-failure
> — [기본 운영, Balancing Replicas Across Racks](https://kafka.apache.org/44/operations/basic-kafka-operations/)

- 한 파티션의 복제본은 min(랙 수, 복제 계수)개의 서로 다른 랙에 놓인다
- 랙마다 브로커 수가 다르면 복제본이 고르게 퍼지지 않는다. 문서는 랙마다 같은 수의 브로커를 두라고 권한다
- 설정 문서의 예시값에는 `RACK1` 과 함께 가용 영역 이름 `us-east-1d` 가 있다

소비자 쪽의 `client.rack` 은 브로커의 `broker.rack` 과 짝을 이루는 설정이고, 앞에서 본 가까운 팔로워 읽기에 쓰인다. 소비자 내장 할당기의 랙 인지(KIP-881)는 [3.5](https://kafka.apache.org/blog/2023/06/15/apache-kafka-3.5.0-release-announcement/)부터다.

## 기본 설정은 쓰기마다 fsync 하지 않는다

fsync 는 파일 내용을 디스크에 강제로 내려쓰는 시스템 호출이다. Kafka 의 쓰기는 파일시스템에 바로 기록되지만 디스크 동기화까지 기다리지 않는다. 설계 문서 표현으로 "it is transferred into the kernel's pagecache", 즉 커널의 페이지 캐시(메모리에 잡힌 파일 버퍼)로 넘어간 상태다.

```properties
# 4.4 브로커 기본값 — 애플리케이션 단의 fsync 가 사실상 꺼져 있다
log.flush.interval.messages=9223372036854775807
log.flush.scheduler.interval.ms=9223372036854775807
# log.flush.interval.ms 는 기본 미설정(null)이라 log.flush.scheduler.interval.ms 를 따른다
```

두 값은 Java `Long` 의 최댓값이다. 메시지 수로도 시간으로도 플러시 조건에 닿지 않는다. 토픽 설정 `flush.messages`·`flush.ms` 도 같은 최댓값이 기본이다.

이렇게 둔 근거는 운영 문서와 설계 문서에 있다.

> Note that durability in Kafka does not require syncing data to disk, as a failed node will always recover from its replicas.
> — [하드웨어와 OS, Application vs. OS Flush Management](https://kafka.apache.org/44/operations/hardware-and-os/)

> we do not want to require the use of fsync on every write for our consistency guarantees as this can reduce performance by two to three orders of magnitude. Our protocol for allowing a replica to rejoin the ISR ensures that before rejoining, it must fully re-sync again even if it lost unflushed data in its crash.
> — [설계 문서](https://kafka.apache.org/44/design/design/)

크래시로 플러시되지 않은 데이터를 잃은 복제본은 ISR 에 다시 들어오기 전에 다른 복제본에서 전부 다시 맞춘다. 설계 문서는 "Kafka does not require that crashed nodes recover with all their data intact." 라고 쓴다. 크래시 뒤 fsync 여부를 모르는 로그 세그먼트는 메시지마다 CRC 를 검사하고 오프셋 인덱스를 다시 만든다([하드웨어와 OS](https://kafka.apache.org/44/operations/hardware-and-os/)).

그래서 앞 절의 `min.insync.replicas` 와 복제 계수를 fsync 설정보다 먼저 정한다.

## fsync 를 켜는 선택지는 남아 있고, 복제로 못 막는 경우도 있다

기본값이 꺼져 있다고 fsync 설정을 쓰지 말라는 뜻은 아니다. 운영 문서는 기본값을 권하면서도 다른 선택을 열어 둔다.

> We generally feel that the guarantees provided by replication are stronger than sync to local disk, however the paranoid still may prefer having both

같은 문서가 대가도 적는다. 디스크 사용 패턴이 덜 효율적이고, 대부분의 리눅스 파일시스템에서 fsync 가 파일 쓰기를 막아 지연이 생길 수 있다. 토픽 설정 문서도 "In general we recommend you not set this" 라고 쓴다.

복제가 막지 못하는 경우는 KIP-966 이 적어 두었다.

> A partition replica can experience local data loss in unclean shutdown scenarios where unflushed data in the OS page cache is lost - such as an availability zone power outage or a server error.

가용 영역 정전처럼 여러 복제본이 동시에 페이지 캐시를 잃으면, 다른 복제본에서 다시 맞추는 전제가 성립하지 않는다. 이때는 `broker.rack` 으로 복제본을 가용 영역마다 나눠, 함께 꺼질 확률을 줄인다.

앞 절의 "last replica standing" 은 이와 다른 경우다. 마지막으로 남은 ISR 하나가 데이터를 잃는 문제이고, ELR 이 다루는 것은 이쪽이다. ELR 을 켜도 모든 복제본이 동시에 데이터를 잃는 경우까지 막지는 못한다.

문서끼리 어긋나는 곳이 하나 있다. [구현 문서의 Log 절](https://kafka.apache.org/44/implementation/log/)은 플러시 설정 두 개(메시지 수 M, 시간 S)를 설명하면서 "losing at most M messages or S seconds of data" 를 보장한다고 쓴다. 기본값이 둘 다 사실상 무한이라, 이 보장은 값을 직접 설정했을 때만 해당한다.

## 복제가 정상인지는 브로커 지표로 확인한다

[모니터링 문서](https://kafka.apache.org/44/operations/monitoring/)에 있는 복제 관련 지표다. 정상값은 문서에 적힌 것만 옮겼다.

| 지표 | 의미 | 문서의 정상값 |
|---|---|---|
| `UnderReplicatedPartitions` | 복제가 덜 된 파티션 수 | 0 |
| `UnderMinIsrPartitionCount` | ISR 이 실제 하한(`min.insync.replicas` 와 복제 계수 중 작은 값)보다 작은 파티션 수 | 0 |
| `AtMinIsrPartitionCount` | ISR 이 실제 하한과 같은 파티션 수 | 0 |
| `IsrShrinksPerSec` / `IsrExpandsPerSec` | ISR 이 줄고 느는 빈도 | 브로커가 내려간 때 말고는 0 |
| `UncleanLeaderElectionsPerSec` | unclean 선출 빈도 | 0 |
| `ElectionFromEligibleLeaderReplicasPerSec` | ELR 에서 리더를 고른 빈도 | 0 |

`UnderMinIsrPartitionCount` 가 0이 아니면 그 수만큼의 파티션이 `acks=all` 쓰기를 거부하는 상태이고, 3.7.0 이후로는 새 메시지가 소비자에게도 보이지 않는다. `AtMinIsrPartitionCount` 는 그 직전 상태다. 복제본 하나가 더 빠지면 거부가 시작된다.

## 확인하지 못한 것

- 가까운 팔로워 읽기(KIP-392)가 들어온 버전
- ISR 에서 빠졌던 팔로워가 정확히 어느 오프셋까지 따라와야 재합류하는지
- KIP-966 Part 2(unclean 복구 개선)가 들어간 릴리스. KIP 상태가 "Accepted" 인 것까지만 확인했다
- 랙 인지 복제본 배치가 처음 들어온 버전

## 정리

| 설정 | 4.4 기본값 | 정할 때 볼 것 |
|---|---|---|
| `acks`(생산자) | `all` (3.0 부터) | ISR 전원이지 할당된 복제본 전원이 아니다 |
| `min.insync.replicas` | 1 | 기본값이면 ISR 이 리더 하나여도 쓰기 성공. 문서 예시는 2 |
| `default.replication.factor` | 1 | 문서 예시는 3 |
| `replica.lag.time.max.ms` | 30000 | 뒤처짐 판정은 시간 기준 (2.5.0 에서 10초 → 30초) |
| `unclean.leader.election.enable` | false (0.11.0.0 부터) | 켜면 가용성을 얻고 커밋된 메시지를 잃을 수 있다 |
| ELR | 4.0 선택, 4.1 새 클러스터 기본 | 켜면 `min.insync.replicas` 설정 규칙이 바뀐다 |
| `broker.rack` | null | 복제본이 min(랙 수, 복제 계수)개 랙에 나뉜다 |
| `log.flush.*` | 사실상 무한 | 크래시한 복제본은 다른 복제본에서 다시 맞춘다. 동시 정전은 복제로 못 막는다 |

브로커가 죽었을 때 쓴 메시지가 남는지는 세 값의 조합으로 정해진다. 생산자의 `acks=all`, 토픽의 `min.insync.replicas`, 복제 계수다. `acks=all` 과 복제 계수만 올리고 `min.insync.replicas` 를 기본값 1로 두면, ISR 이 리더 하나로 줄어든 상태의 쓰기도 성공한다. `min.insync.replicas` 를 복제 계수보다 크게 잡아도 하한은 복제 계수까지만 올라간다. 3.7.0 부터는 같은 하한이 소비자에게 메시지가 보이는 조건에도 들어간다. 리더 선출에는 ELR 이 4.0 에서 선택 기능으로, 4.1 부터 새 클러스터 기본으로 들어왔다. 메타데이터는 ZooKeeper 없이 KRaft 컨트롤러 쿼럼이 관리한다.

보존 기간과 로그 압축, 재처리는 [6편](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)에서 다룬다.

### 연재 목록

1. [Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)
2. [Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)
3. [Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)
4. Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정 (이 글)
5. [Kafka 5편 · 전달 보장 수준과 트랜잭션](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)
6. [Kafka 6편 · 보존 기간·로그 압축·재처리](/Messaging/Kafka-보존-기간-로그-압축-재처리.html)
