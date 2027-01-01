---
title:  "Kafka 6편 · 보존 기간·로그 압축·재처리"
subtitle: "retention 과 세그먼트로 지워지는 시점, compact 정책과 툼스톤, 오프셋 되감기, 티어드 스토리지, DLQ 를 제공하는 곳, 아웃박스 패턴을 Kafka 4.4 문서 기준으로 정리했다"
description: "retention 과 세그먼트로 지워지는 시점, compact 정책과 툼스톤, 오프셋 되감기, 티어드 스토리지, DLQ 를 제공하는 곳, 아웃박스 패턴을 Kafka 4.4 문서 기준으로 정리했다"

categories:
  - Messaging
tags:
  - Kafka
  - 아웃박스 패턴

date: 2026-12-17 16:06
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
## 결론부터

Kafka 4.4.0 기준이다.

- 지난 메시지를 다시 읽을 수 있는 기간은 토픽의 보존 설정이 정한다. `retention.ms` 기본값은 7일이다
- 삭제는 세그먼트(로그를 나눠 담는 파일) 단위로, 주기적인 확인 때 일어난다
- `cleanup.policy=compact` 로 바꾸면 시간 대신 키를 기준으로 남긴다. 키마다 마지막 값 이상은 남지만, 그 사이의 이력은 사라질 수 있다
- 다시 읽는 방법은 소비자 그룹의 오프셋을 되감는 것이다. `kafka-consumer-groups.sh --reset-offsets` 는 `--execute` 를 주지 않으면 아무것도 바꾸지 않는다
- 처리에 실패한 메시지를 따로 모으는 DLQ(Dead Letter Queue)는 Kafka Connect, Kafka Streams, 4.4 의 share group(KIP-932 의 큐 방식 소비자 그룹, [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)) 이 각각 제공한다. 일반 소비자 그룹용 DLQ 설정은 문서에서 찾지 못했다
- DB 저장과 Kafka 발행을 한 번에 묶는 일은 Kafka 트랜잭션이 맡지 않는다. 이 구간에는 아웃박스 패턴을 쓰고, 중복은 소비자가 거른다

토픽·파티션·오프셋이라는 말이 낯설면 [1편](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)을, 오프셋 커밋은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)을 먼저 보는 게 빠르다.

## 보존 기간은 retention.ms 와 retention.bytes 로 정한다

[토픽 설정 문서](https://kafka.apache.org/44/configuration/topic-configs/)의 `cleanup.policy` 기본값은 `delete` 이고, 설명은 이렇다.

> The "delete" policy (which is the default) will discard old segments when their retention time or size limit has been reached.

시간 한도와 크기 한도는 각각 설정이 따로 있다.

| 설정 | 기본값 | 뜻 |
|---|---|---|
| `retention.ms` | 604800000 (7일) | 이 시간이 지난 세그먼트를 지운다. `-1` 이면 시간 제한 없음 |
| `retention.bytes` | -1 (제한 없음) | **파티션 하나**가 이 크기를 넘으면 오래된 세그먼트부터 지운다 |

`retention.ms` 를 토픽에 따로 주지 않으면 브로커 설정이 쓰인다. 브로커 쪽은 `log.retention.ms` → `log.retention.minutes` → `log.retention.hours`(기본 168) 순서로 값이 있는 것을 쓴다 ([브로커 설정 문서](https://kafka.apache.org/44/configuration/broker-configs/)).

문서는 `retention.ms` 를 이렇게 설명한다.

> This represents an SLA on how soon consumers must read their data.

SLA(Service Level Agreement, 지켜야 할 수준을 약속한 값)라는 단어 그대로, 보존 기간은 소비자가 이 안에 읽어야 하는 기한이다. 소비자가 멈춘 채 복구가 늦어지면, 그 사이 메시지 가운데 먼저 들어온 것부터 지워져 읽지 못하게 된다. 어제 처리한 이벤트를 다시 처리해야 할 때도 같다. 다시 읽을 수 있는지는 그 이벤트가 로그에 아직 남아 있는지에 달려 있다. 크기 한도를 걸었다면 보존 기간 안에도 지워질 수 있다.

`retention.bytes` 는 이름과 달리 토픽 전체가 아니라 파티션 단위다.

> Since this limit is enforced at the partition level, multiply it by the number of partitions to compute the topic retention in bytes.

파티션이 12개인 토픽에 1 GiB 를 주면 토픽 전체 한도는 12 GiB 로 계산한다. 시간과 크기 한도를 둘 다 걸면 어느 한쪽만 넘어도 지운다 ([로그 구현 문서](https://kafka.apache.org/44/implementation/log/) "Deletes" 절).

## 삭제는 세그먼트 단위로, 주기적인 확인 때 일어난다

파티션의 로그는 파일 하나가 아니라 여러 세그먼트 파일로 나뉘어 있다. 새 메시지는 마지막 세그먼트(활성 세그먼트)에만 붙고, 이 세그먼트가 일정 크기나 시간에 닿으면 닫히고(롤링) 새 세그먼트가 열린다. [로그 구현 문서](https://kafka.apache.org/44/implementation/log/)는 삭제 단위를 이렇게 적는다.

> Data is deleted one log segment at a time.

그래서 `retention.ms` 가 지난 메시지가 그 순간 사라지지 않는다. 지워지기까지 걸리는 조건은 셋이다.

- 판단 기준 — 세그먼트 안 레코드 타임스탬프 중 **가장 큰 값**이 세그먼트 전체의 보존 시각을 정한다. 세그먼트 안의 다른 레코드가 보존 기간을 넘겼어도, 가장 늦은 레코드가 넘기기 전에는 세그먼트가 남는다
- 확인 주기 — 브로커는 `log.retention.check.interval.ms`(기본 300000, 5분)마다 지울 세그먼트를 찾는다
- 실제 파일 삭제 — 삭제 대상이 된 뒤에도 `file.delete.delay.ms`(기본 60000, 1분) 동안 기다렸다가 파일을 지운다

세그먼트 크기와 시간은 다음 두 설정이 정한다.

| 설정 | 기본값 | 뜻 |
|---|---|---|
| `segment.bytes` | 1073741824 (1 GiB) | 활성 세그먼트가 이 크기에 닿으면 롤링 |
| `segment.ms` | 604800000 (7일) | 크기에 못 미쳐도 이 시간이 지나면 롤링 |

문서는 `segment.bytes` 설명에서 "a larger segment size means fewer files but less granular control over retention" 이라고 쓴다. 세그먼트가 클수록 파일 수는 줄지만, 보존 기간을 넘긴 메시지가 같은 세그먼트의 늦은 메시지에 묶여 더 오래 남는다.

### 3.8 문서부터 바뀐 설명

예전 설명 중에 "보존 기간이 지나도 활성 세그먼트에 있으면 롤링될 때까지 지워지지 않는다" 는 것이 있다. 3.8 이후 문서 기준으로는 그대로 쓰면 맞지 않는다. 3.7 문서에는 없던 문장이 [3.8 문서](https://kafka.apache.org/38/generated/topic_config.html)의 `retention.ms` 설명부터 들어가 있다.

> Additionally, retention.ms configuration operates independently of "segment.ms" and "segment.bytes" configurations. Moreover, it triggers the rolling of new segment if the retention.ms condition is satisfied.

보존 조건이 차면 활성 세그먼트도 롤링을 일으킨다는 뜻이다. `retention.bytes` 설명에도 0 으로 설정하면 롤링을 일으킨다는 문장이 있다. 다만 3.8 에서 동작이 바뀐 것은 아니다. 1.1.0·2.8.0·3.7.0 소스에서도 활성 세그먼트까지 보존 시간이 지나면 새 세그먼트로 롤링한 뒤 지운다.

### CreateTime 과 시간 기준 삭제

레코드 타임스탬프는 `message.timestamp.type` 설정을 따른다. 기본값은 `CreateTime`(생산자가 만든 시각)이고, `LogAppendTime`(브로커가 받은 시각)으로 바꿀 수 있다. 앞의 "세그먼트 최대 타임스탬프" 기준과 합쳐 보면, 생산자가 시각을 잘못 넣은 레코드가 섞이면 삭제 시점이 예상과 어긋날 수 있다. 이건 문서가 직접 쓴 문장이 아니라 두 설정 설명을 합쳐 읽은 것이다.

## cleanup.policy=compact 는 키마다 마지막 값을 남긴다

`delete` 가 시간과 크기로 오래된 것을 지운다면, `compact`(로그 압축)는 같은 키의 옛 값을 지운다.

> The "compact" policy will enable log compaction, which retains the latest value for each key.

회원별 최신 주소, 상품별 현재 재고처럼 "지금 상태" 만 필요하고 키마다 마지막 값이 있으면 되는 데이터에 맞는다. 두 정책은 `delete,compact` 로 같이 쓸 수도 있다. 이때는 보존 기간과 크기에 따라 오래된 세그먼트를 지우고, 남은 세그먼트는 압축한다. 병행 지원은 KIP(Kafka Improvement Proposal, Kafka 변경 제안 문서) [KIP-71](https://cwiki.apache.org/confluence/display/KAFKA/KIP-71%3A+Enable+log+compaction+and+deletion+to+co-exist)로 0.10.1.0 에 들어왔다.

### 압축이 보장하는 네 가지

[설계 문서](https://kafka.apache.org/44/design/design/)의 "What guarantees does log compaction provide?" 절이 보장을 네 개로 적는다.

- 로그의 최근 구간(head, 로그 끝 쪽)을 따라 읽고 있는 소비자는 쓰인 메시지를 전부 본다. 오프셋도 연속이다
- 순서는 바뀌지 않는다. "Compaction will never re-order messages, just remove some."
- 메시지의 오프셋은 바뀌지 않는다. 압축으로 지워진 오프셋을 가리켜도 유효한 위치로 취급한다
- 처음부터 읽는 소비자는 모든 키의 **최소한 마지막 상태**를 쓰인 순서대로 본다. 지운 키의 삭제 표시까지 보려면 `delete.retention.ms` 안에 로그 끝까지 읽어야 한다(아래 툼스톤 절)

마지막 항목의 "최소한(at least)" 은 키마다 1건만 남는다는 뜻이 아니다. 압축은 백그라운드 스레드 풀(log cleaner)이 따로 돌리고, 아직 압축되지 않은 최근 구간(head)에는 같은 키의 값이 여러 건 남아 있다. 키당 정확히 1건을 기대하고 소비자를 짜면 안 된다.

### 활성 세그먼트는 압축하지 않는다

압축도 세그먼트 단위다. 설계 문서의 "Configuring The Log Cleaner" 절은 지금 쓰고 있는 세그먼트를 대상에서 뺀다.

> The active segment will not be compacted even if all of its messages are older than the minimum compaction time lag.

압축 시점을 조절하는 설정은 둘이다.

| 설정 | 기본값 | 뜻 | 도입 |
|---|---|---|---|
| `min.compaction.lag.ms` | 0 | 메시지가 압축되지 않고 남아 있는 최소 시간 | 0.10.1.0 ([KIP-58](https://cwiki.apache.org/confluence/display/KAFKA/KIP-58+-+Make+Log+Compaction+Point+Configurable)) |
| `max.compaction.lag.ms` | Long.MAX_VALUE | 메시지가 압축 대상이 되기까지 걸리는 최대 시간 | 2.3.0 (KIP-354, [KAFKA-7321](https://archive.apache.org/dist/kafka/2.3.0/RELEASE_NOTES.html)) |

활성 세그먼트를 압축하지 않기 때문에, 4.4 문서는 압축 토픽에서 `max.compaction.lag.ms` 가 롤링 시점에도 관여한다고 적는다. 시간 기준 롤링은 `segment.ms` 와 `max.compaction.lag.ms` 중 작은 값에서 일어난다. 오래된 값을 더 일찍 지우고 싶은 토픽이면 이 값을 줄인다. 다만 삭제 시한을 보장하지는 않는다. log cleaner 스레드가 밀리거나 압축이 오래 걸리면 실제 삭제는 더 늦어진다.

log cleaner 는 활성 세그먼트를 뺀 로그를 앞에서부터 다시 복사하면서 뒤에 같은 키가 또 나오는 레코드를 빼고, 새로 만든 세그먼트로 바로 바꿔 끼운다. 그래서 추가로 필요한 디스크는 로그 전체가 아니라 세그먼트 하나 크기라고 문서는 쓴다. 이 cleaner 를 켜고 끄던 `log.cleaner.enable` 은 4.1.0 에서 deprecated 됐고, 업그레이드 노트는 false 로 두지 말라고 적는다 (KIP-1148).

### 툼스톤과 delete.retention.ms

압축 토픽에서 키를 지우려면 그 키로 값이 `null` 인 메시지를 보낸다. 이걸 툼스톤(tombstone, 삭제 표시)이라고 부른다. 압축이 돌면 그 키의 이전 값이 지워지고, 툼스톤 자체도 일정 시간 뒤에 지워진다. 그 시간이 `delete.retention.ms` 이고 기본값은 86400000(1일)이다.

툼스톤까지 지워지면 그 키는 로그에 흔적이 없다. 그래서 설계 문서는 이렇게 경고한다.

> it is possible for a consumer to miss delete markers if it lags by more than delete.retention.ms.

압축 토픽을 읽어 다른 저장소에 상태를 복제하는 소비자가 `delete.retention.ms` 보다 오래 밀리면 툼스톤을 놓쳐, 원본에서 지운 키가 복제한 저장소에 남을 수 있다. 토픽 설정 문서도 이 값을 "처음부터 읽기 시작한 소비자가 마지막 상태의 온전한 스냅숏을 얻으려면 이 안에 읽기를 끝내야 하는 시간" 으로 설명한다.

## delete 정책이 맞는 데이터

압축 토픽을 처음부터 `delete.retention.ms` 안에 끝까지 읽으면 모든 키의 마지막 상태를 얻는다. 그렇다고 이벤트 토픽을 전부 압축으로 바꾸면 재처리가 안 되는 경우가 생긴다.

설계 문서가 압축 토픽에 대해 보장하는 것은 "모든 키의 마지막 값의 전체 스냅숏" 이다. 같은 예약 ID 로 "생성 → 변경 → 취소" 이벤트가 쌓였다면, 압축 뒤에는 "취소" 만 남을 수 있다. 중간 이벤트를 하나씩 다시 처리해야 하는 소비자(이력 집계, 감사 로그)에게 압축 토픽은 재처리 원본이 되지 못한다.

| 정책 | 남기는 것 | 맞는 데이터 |
|---|---|---|
| `delete` | 보존 기간·크기 안의 모든 메시지 | 이벤트 이력, 재처리 대상 |
| `compact` | 키마다 마지막 값(이상) | 현재 상태, 설정값, 조회용 스냅숏 |
| `delete,compact` | 보존 기간·크기 안에서 키마다 마지막 값(이상) | 오래된 키는 버려도 되는 상태 데이터 |

## 다시 읽으려면 소비자 그룹의 오프셋을 되감는다

메시지가 로그에 남아 있으면, 소비자 그룹의 커밋 오프셋을 옮겨 다시 읽게 할 수 있다. 명령줄 도구는 `kafka-consumer-groups.sh --reset-offsets` 다 ([운영 문서](https://kafka.apache.org/44/operations/basic-kafka-operations/)). 0.11.0.0 에 [KIP-122](https://cwiki.apache.org/confluence/display/KAFKA/KIP-122%3A+Add+Reset+Consumer+Group+Offsets+tooling)로 들어왔다.

문서가 붙인 전제는 둘이다.

- 한 번에 한 소비자 그룹만 다룬다
- 먼저 소비자 인스턴스를 멈춘다. "first make sure that the consumer instances are inactive."

실행 방식은 세 가지이고, **기본값은 `--dry-run`** 이다.

- `--dry-run` — 어떤 오프셋으로 바뀔지 보여주기만 한다 (기본)
- `--execute` — 실제로 바꾼다
- `--export` — 바꿀 내용을 CSV 로 낸다

다음은 문서의 예제다. `--execute` 가 없으므로 결과표만 출력하고 오프셋은 그대로다.

```bash
# my-group 이 topic1 을 맨 끝(latest)부터 읽게 바꾸면 어떻게 되는지 미리 본다
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 \
  --reset-offsets --group my-group --topic topic1 --to-latest
```

어제 0시 이후 메시지를 다시 처리하려면 시각으로 옮긴다. 같은 명령에 `--execute` 를 붙여야 실제로 바뀐다. **시각에 시간대를 적지 않으면 UTC 로 읽는다.** Kafka 가 값 끝에 `Z` 를 붙이기 때문이다 ([Utils.getDateTime](https://github.com/apache/kafka/blob/trunk/clients/src/main/java/org/apache/kafka/common/utils/Utils.java)). 한국 시각 0시를 뜻하고 `2026-12-17T00:00:00.000` 만 적으면 오전 9시부터 읽어 앞의 9시간이 재처리에서 빠진다.

```bash
# 한국 시각 12월 17일 0시로 옮긴다. --execute 가 있으므로 실제로 바뀐다
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 \
  --reset-offsets --group my-group --topic topic1 \
  --to-datetime 2026-12-17T00:00:00.000+09:00 --execute
```

UTC 로 바꿔 `2026-12-16T15:00:00.000` 이라고 적어도 같다. Kafka 3.9.0 컨테이너에서 메시지 두 건 사이의 한국 시각으로 `--dry-run` 을 돌려 보니, `+09:00` 을 붙이면 둘째 메시지의 오프셋이 나왔고 붙이지 않으면 맨 끝 오프셋이 나왔다.

옮길 위치를 고르는 옵션은 문서에 여덟 개가 있다.

| 옵션 | 위치 |
|---|---|
| `--to-earliest` / `--to-latest` | 남아 있는 맨 앞 / 맨 끝 |
| `--to-datetime` / `--by-duration` | 특정 시각 / 기간(`PnDTnHnMnS` 형식) |
| `--to-offset` / `--shift-by` | 특정 오프셋 / N 칸 이동(양수·음수 모두 가능) |
| `--to-current` / `--from-file` | 현재 위치 / CSV 파일에 적은 값 |

범위 밖 값을 주면 남아 있는 끝으로 맞춘다. 문서 예시로는 끝 오프셋이 10 인데 15 만큼 옮기라고 하면 10 이 된다. 이미 보존 기간으로 지워진 구간으로는 되감을 수 없다.

### 코드에서 시각으로 오프셋을 찾을 때

애플리케이션 안에서 시각으로 되감으려면 [KafkaConsumer](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)의 `offsetsForTimes` 로 시각에 해당하는 오프셋을 구한 뒤 `seek` 으로 옮긴다. 앞의 명령과 달리 `seek` 은 이 소비자가 다음에 읽을 위치만 바꾼다. 그룹의 커밋 오프셋은 다음 커밋 때 바뀐다. 자동 커밋(`enable.auto.commit`, 기본 true)이 켜져 있으면 이후 `poll` 을 부르는 동안 주기적으로 커밋되고, 꺼져 있으면 `commitSync` 같은 메서드로 직접 커밋해야 한다. 커밋되기 전에 재시작하면 예전 커밋 위치부터 읽는다. `offsetsForTimes` 가 돌려주는 값은 "주어진 타임스탬프보다 크거나 같은 타임스탬프를 가진 가장 이른 오프셋" 이고, 찾지 못한 파티션은 `null` 이다. `offsetsForTimes` 는 그 파티션이 할당돼 있지 않아도 호출할 수 있지만, `seek` 은 할당된 파티션에만 쓸 수 있고 아니면 `IllegalStateException` 이 난다. 시각 기준이므로 앞에서 본 `CreateTime` / `LogAppendTime` 설정에 따라 결과가 달라진다.

### 커밋 오프셋에도 보존 기간이 있다

되감을 기준인 커밋 오프셋도 그룹이 빈 뒤 `offsets.retention.minutes`(기본 7일)가 지나면 지워지고, 그 뒤 시작 위치는 `auto.offset.reset` 이 정한다. 자세한 조건은 [3편](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)에서 다룬다.

## 보존 기간을 길게 가져가려면 티어드 스토리지를 쓴다

보존 기간을 늘리면 브로커 디스크도 그만큼 필요하다. 티어드 스토리지(tiered storage, 저장소를 두 층으로 나누는 기능)는 닫힌 세그먼트를 HDFS·S3 같은 외부 저장소로 옮겨, 브로커 로컬 디스크에는 최근 구간만 두게 한다 ([티어드 스토리지 문서](https://kafka.apache.org/44/operations/tiered-storage/), KIP-405).

- 3.6.0 — 얼리 액세스. 운영 환경에는 권장하지 않는다고 업그레이드 노트에 적혀 있다
- 3.9.0 — "Tiered storage is now a production ready feature." ([3.9 업그레이드 노트](https://kafka.apache.org/39/getting-started/upgrade/)). 토픽 단위 비활성화(KIP-950)와 복사·조회 쿼터(KIP-956)도 이때 추가됐다
- 4.4.0 — `remote.copy.lag.ms` / `remote.copy.lag.bytes` 로 업로드를 늦춰, 로컬과 원격에 같은 데이터가 이중으로 있는 기간을 줄일 수 있다 (KIP-1241). 기본값은 `remote.copy.lag.ms` 가 0(즉시 업로드), `remote.copy.lag.bytes` 가 -1(`local.retention.bytes` 를 따름)이다. 둘 중 하나만 만족해도 업로드하므로, 크기로 늦추려면 `remote.copy.lag.ms` 도 -1(`local.retention.ms` 를 따름)이나 양수로 바꾼다

켜려면 브로커와 토픽에 모두 설정이 필요하다.

- 브로커 — `remote.log.storage.system.enable=true`(기본 false)를 주고, 원격 저장소 구현체를 `remote.log.storage.manager.class.name` 과 `remote.log.storage.manager.class.path` 로 지정한다. 기본 메타데이터 관리자를 쓰면 `remote.log.metadata.manager.listener.name` 도 필수다
- 토픽 — `remote.storage.enable=true`(기본 false)를 준다

보존 설정은 두 겹이 된다.

```properties
# 토픽 설정 예: 전체(로컬+원격)는 30일, 브로커 로컬 디스크에는 1일만 둔다
remote.storage.enable=true
retention.ms=2592000000
local.retention.ms=86400000
```

`local.retention.ms` / `local.retention.bytes` 기본값 -2 는 `retention.ms` / `retention.bytes` 값을 그대로 쓴다는 뜻이다. 로컬 값은 전체 보존보다 작거나 같아야 하고, 로컬 세그먼트는 원격에 업로드된 뒤에야 지울 수 있다. 소비자 코드는 바꿀 필요가 없다. 원격에 있는 구간을 읽으면 브로커가 대신 가져온다 (GA 릴리스 노트: "no changes are required in Kafka clients").

쓰기 전에 문서의 한계 항목을 확인한다.

- Kafka 는 원격 저장소 연동 구현(`RemoteStorageManager`)을 기본 제공하지 않는다. 테스트용 `LocalTieredStorage` 만 있다
- **압축 토픽은 지원하지 않는다.** "No support for compacted topics"
- 브로커에서 끄기 전에 켜 둔 토픽을 모두 먼저 꺼야 한다
- producer snapshot 파일이 없는 세그먼트는 지원하지 않는다. 문서는 2.8.0 이전에 만든 토픽에서 이런 경우가 생길 수 있다고만 쓴다 ("No support for log segments missing producer snapshot file")

## 처리에 실패한 메시지는 DLQ 토픽으로 보낸다

소비자가 처리하지 못하는 메시지를 계속 재시도하면, 같은 파티션의 뒤 메시지로 넘어가지 못한다. DLQ 는 이런 메시지를 별도 토픽에 옮겨 두고 다음으로 넘어가는 관례다. 옮겨 둔 메시지는 원인을 고친 뒤 다시 처리한다. Kafka 에서 이 기능은 어느 계층에서 쓰느냐에 따라 제공 여부가 다르다.

| 어디서 | 설정 | 도입 |
|---|---|---|
| Kafka Connect 싱크 커넥터 | `errors.deadletterqueue.topic.name` | 2.0.0 ([KIP-298](https://cwiki.apache.org/confluence/display/KAFKA/KIP-298%3A+Error+Handling+in+Connect)) |
| Kafka Streams | `errors.dead.letter.queue.topic.name` | 4.2.0 (KIP-1034) |
| share group | 그룹 설정 `errors.deadletterqueue.topic.name` | 4.4.0 ([KIP-1191](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1191%3A+Dead-letter+queues+for+share+groups)) |
| 일반 소비자 그룹 | 문서에서 찾지 못했다 | — |

일반 소비자 그룹에 대해서는 KIP-1191 본문이 현재 상태를 이렇게 요약한다. "Apache Kafka already has dead-letter queues for Kafka Connect and Kafka Streams." 일반 소비자 그룹은 언급하지 않는다. `KafkaConsumer` 를 직접 쓰는 애플리케이션이라면 DLQ 는 직접 만들거나 클라이언트 라이브러리 기능을 쓴다.

### 계층별 동작

- Connect — 기본 동작은 오류가 나면 바로 멈추는 것("fail fast")이다 ([Connect 사용자 가이드](https://kafka.apache.org/44/kafka-connect/user-guide/)). `errors.tolerance` 기본값은 `none` 이고, DLQ 토픽 이름도 기본은 비어 있어 아무것도 기록하지 않는다 ([Connect 설정](https://kafka.apache.org/44/configuration/kafka-connect-configs/)). DLQ 로 보내고 계속하려면 `errors.deadletterqueue.topic.name` 과 함께 `errors.tolerance=all` 을 준다. 토픽 이름만 주면 첫 오류에서 멈춘다
- Streams — 4.2.0 부터 이 설정을 주면 내장 예외 핸들러가 DLQ 레코드를 만든다. 다음 메시지로 넘어갈지는 오류 종류별 핸들러가 정한다. 직접 만든 핸들러를 쓰면 DLQ 레코드도 그 핸들러가 만든다 ([Streams 업그레이드 가이드](https://kafka.apache.org/44/streams/upgrade-guide/))
  - 역직렬화 오류와 처리 중 예외 — 기본 핸들러(`LogAndFail` 계열)는 멈춘다. 목록 아래 설정처럼 `LogAndContinue` 계열로 바꾸면 DLQ 로 보내고 계속한다
  - 결과를 토픽에 쓰다가 난 오류 — 기본 `DefaultProductionExceptionHandler` 는 재시도할 수 없는 오류에서 [DLQ 레코드를 만들면서 `FAIL` 을 돌려주므로](https://github.com/apache/kafka/blob/4.4.0/streams/src/main/java/org/apache/kafka/streams/errors/DefaultProductionExceptionHandler.java) 멈춘다. 계속하려면 `RESUME` 을 돌려주는 핸들러를 직접 만든다
- share group — 4.4.0 부터 최대 전달 횟수를 넘겨 해제됐거나 소비자가 거부한 레코드의 정보를 브로커가 DLQ 토픽에 쓴다. [기본값은 원본의 토픽·파티션·오프셋 같은 정보만 남기는 것](https://kafka.apache.org/44/operations/basic-kafka-operations/)이라, 원본이 보존 기간을 넘겨 지워지면 DLQ 만으로는 재처리할 수 없다. 키와 값까지 복사하려면 그룹에 `errors.deadletterqueue.copy.record.enable=true` 를 준다. DLQ 토픽 자동 생성도 기본으로 꺼져 있다. 직접 만든 토픽은 이름을 `dlq.`(기본 접두어)로 시작하게 하고 `errors.deadletterqueue.group.enable=true` 를 준다. 기능 버전 `share.version` 을 2 로 올려야 켜진다 ([4.4 업그레이드 노트](https://kafka.apache.org/44/getting-started/upgrade/)). 브로커가 DLQ 쓰기를 share group 상태 기록과 원자적으로 하지 않아서, 드물게 한 레코드에 대해 DLQ 레코드가 두 건 이상 생길 수 있다고 KIP-1191 이 적는다
- Spring Kafka (Kafka 프로젝트 밖, 보조 출처) — [`DeadLetterPublishingRecoverer`](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html)가 실패한 레코드를 기본적으로 `<원래 토픽>-dlt` 토픽의 **같은 파티션 번호**로 보낸다. 그래서 DLT(dead-letter topic, Spring Kafka 가 DLQ 토픽을 부르는 이름) 토픽의 파티션 수는 원래 토픽보다 적으면 안 된다. 이 recoverer 를 지정하지 않으면 기본 recoverer 는 재시도가 끝난 레코드를 로그로만 남긴다

Streams 에서 실패한 입력을 DLQ 로 보내고 계속하는 설정이다. 4.4.0 의 `TopologyTestDriver` 로 역직렬화 오류와 0 으로 나누는 예외를 하나씩 넣어 보니, 둘 다 `app-dlq` 에 한 건이 쌓이고 다음 레코드가 처리됐다.

```properties
errors.dead.letter.queue.topic.name=app-dlq
deserialization.exception.handler=org.apache.kafka.streams.errors.LogAndContinueExceptionHandler
processing.exception.handler=org.apache.kafka.streams.errors.LogAndContinueProcessingExceptionHandler
```

어느 계층에서 보내든 DLQ 로 뺀 메시지는 원래 토픽에서 그 뒤에 있던 메시지보다 늦게 처리된다. 같은 키의 뒤 메시지가 먼저 처리된 상태에서 앞 메시지가 나중에 들어올 수 있으니, 재처리하는 쪽이 이 순서를 견디는지 따로 봐야 한다.

## DB 저장과 Kafka 발행 사이의 유실은 아웃박스 패턴으로 막는다

재처리는 메시지가 Kafka 에 들어간 다음의 일이다. 그 전 단계, DB 에 저장한 뒤 Kafka 로 발행하기 전에 애플리케이션이 죽으면 메시지는 Kafka 에 아예 없다.

[5편](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)에서 본 대로 Kafka 트랜잭션이 exactly-once(정확히 한 번)를 보장하는 범위는 Kafka 토픽을 읽어 처리하고 Kafka 토픽에 쓰는 구간이고, 다른 저장소까지의 exactly-once 는 그 시스템의 협력이 필요하다. DB 커밋과 Kafka 발행을 한 트랜잭션으로 묶는 일은 Kafka 트랜잭션만으로 되지 않는다.

[microservices.io 의 트랜잭셔널 아웃박스](https://microservices.io/patterns/data/transactional-outbox.html)(보조 출처)는 이 문제를 이렇게 푼다.

1. 비즈니스 데이터를 바꾸는 DB 트랜잭션 안에서, 보낼 메시지를 같은 DB 의 아웃박스 테이블에 함께 INSERT 한다
2. 별도의 릴레이(relay) 프로세스가 아웃박스 테이블을 읽어 Kafka 로 발행한다

DB 트랜잭션이 커밋돼야 메시지가 아웃박스에 남고, 롤백되면 메시지도 없다. 같은 문서는 장점으로 "Messages are guaranteed to be sent if and only if the database transaction commits" 를 든다. 릴레이를 만드는 방법은 둘이다. 아웃박스 테이블을 주기적으로 조회하는 polling publisher, DB 트랜잭션 로그를 따라 읽는 transaction log tailing 이다.

### Debezium Outbox Event Router

transaction log tailing 방식의 구현 하나로 Debezium 이 있다 ([Outbox Event Router 문서](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), 보조 출처). Debezium 커넥터가 아웃박스 테이블의 변경을 읽고, outbox event router SMT(Single Message Transformation, Connect 에서 메시지 하나씩 변환하는 단계)가 행을 Kafka 메시지로 바꾼다. 기본 컬럼과 매핑은 다음과 같다.

| 아웃박스 컬럼 | Kafka 메시지에서 |
|---|---|
| `id` (uuid) | 헤더. 중복 제거에 쓸 수 있다 |
| `aggregatetype` | 토픽 이름의 일부 (기본 `outbox.event.<값>`) |
| `aggregateid` | 메시지 키. 파티션 수가 그대로면 같은 키는 같은 파티션으로 가서 순서가 유지된다 |
| `payload` | 메시지 값. 기본 설정에서는 이 값만 들어간다 |
| `type` | 기본으로는 전달되지 않는다. `transforms.outbox.table.fields.additional.placement=type:header` 를 주면 헤더로 간다 (`outbox` 는 SMT 에 붙인 이름) |

[Debezium 블로그의 예제](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/)는 아웃박스 행을 INSERT 한 뒤 같은 트랜잭션에서 바로 DELETE 한다. 릴레이가 테이블 내용이 아니라 트랜잭션 로그를 읽기 때문에 가능한 방식이고, 이 블로그 예제의 구현일 뿐 규칙은 아니다. 같은 글은 이때 DELETE 를 툼스톤으로 내보내지 않는 이유로 "아웃박스 테이블에서 지운 것이 Kafka 토픽의 보존에 영향을 주면 안 되고, 이벤트 토픽의 보존 기간은 Kafka 에서 따로 정한다" 는 취지를 적는다.
### 아웃박스 릴레이의 중복 발행과 소비자 멱등

릴레이는 같은 메시지를 두 번 이상 발행할 수 있다. microservices.io 문서의 문장이다.

> The Message relay might publish a message more than once. ... As a result, a message consumer must be idempotent

[Debezium FAQ](https://debezium.io/documentation/faq/)도 문제가 생기면 소비자가 이벤트를 at-least-once(최소 한 번)로 볼 수 있다고 쓴다. 그래서 아웃박스를 쓰는 구조에서도 소비자는 메시지 ID 로 이미 처리했는지 확인한다.

[멱등 소비자 글](/Messaging/Kafka-멱등-소비자란.html)의 골프 크롤러 예약 이벤트는 아웃박스 없이 발행했다. 오프셋을 되감는 재처리도 같은 메시지를 두 번 보내는 일이므로, 소비자가 멱등(같은 메시지를 여러 번 처리해도 결과가 한 번과 같음)이어야 부담 없이 할 수 있다.

## 확인하지 못한 것

- 3.8 문서부터 `retention.ms`·`retention.bytes` 설명에 롤링 문장이 들어간 변경이 어느 KIP·JIRA 인지
- KIP-1034 원문. Streams DLQ 동작은 업그레이드 가이드와 4.4.0 소스 기준으로 적었다
- share group DLQ(KIP-1191)에 별도의 운영 준비(production-ready) 표기가 있는지
- producer snapshot 파일이 무엇을 담는지. 티어드 스토리지 문서는 한계 항목에서 이름만 든다

## 정리

| 설정 | 4.4 기본값 | 정하는 것 |
|---|---|---|
| `retention.ms` | 7일 | 시간 기준으로 세그먼트를 지우는 조건 |
| `segment.bytes` | 1 GiB | 삭제·압축의 단위가 되는 파일 크기 |
| `delete.retention.ms` | 1일 | 압축 토픽의 툼스톤이 남는 기간 |
| `offsets.retention.minutes` | 7일 | 빈 그룹의 커밋 오프셋이 남는 기간 |
| `local.retention.ms` | -2 (`retention.ms` 를 따름) | 티어드 스토리지에서 로컬 디스크에 두는 기간 |

재처리할 수 있는지는 메시지가 로그에 남아 있는지에 달려 있다. 중간 이벤트까지 모두 다시 처리해야 한다면 `compact` 없이 `delete` 정책을 쓴다. 보존 기간은 세그먼트 단위로 적용되므로 설정값보다 늦게 지워질 수 있고, 압축 토픽은 키마다 마지막 값만 보장한다. 다시 읽을 때는 소비자를 멈추고 `--reset-offsets` 를 `--dry-run` 으로 먼저 확인한 뒤 `--execute` 한다.

계속 실패하는 메시지는 DLQ 토픽으로 빼는데, Connect·Streams·share group 은 설정으로 제공하고 일반 소비자 그룹은 애플리케이션이나 라이브러리가 만든다. Kafka 에 들어가기 전 DB 와 Kafka 사이의 유실은 아웃박스 패턴이 막는다. 재처리, DLQ 재투입, 아웃박스 릴레이 모두 같은 메시지를 두 번 보낼 수 있으므로 소비자는 멱등으로 만든다.

### 연재 목록

1. [Kafka 1편 · 브로커·토픽·파티션·오프셋의 구조](/Messaging/Kafka-브로커-토픽-파티션-오프셋의-구조.html)
2. [Kafka 2편 · 생산자의 파티션 선택·배치·acks 설정](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html)
3. [Kafka 3편 · 소비자 그룹의 오프셋 커밋과 리밸런싱](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html)
4. [Kafka 4편 · 복제·ISR·KRaft 와 내구성 설정](/Messaging/Kafka-복제-ISR-KRaft-와-내구성-설정.html)
5. [Kafka 5편 · 전달 보장 수준과 트랜잭션](/Messaging/Kafka-전달-보장-수준과-트랜잭션.html)
6. Kafka 6편 · 보존 기간·로그 압축·재처리 (이 글)
