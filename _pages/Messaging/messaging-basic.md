---
title:  "비동기 메시징과 동기 API 호출의 차이"
subtitle: "동기 호출은 응답을 기다리고 비동기 메시징은 브로커에 맡긴다. 큐와 발행-구독, 전달 보장, 언제 쓰고 쓰지 않는지를 함께 정리했다"
description: "동기 호출은 응답을 기다리고 비동기 메시징은 브로커에 맡긴다. 큐와 발행-구독, 전달 보장, 언제 쓰고 쓰지 않는지를 함께 정리했다"
categories:
 - Messaging
tags:
  - 비동기 처리
  - Kafka
  - 멱등성

date: 2026-08-22
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/kafka_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kafka_card.png"
---
비동기 메시징 이란
=====
-----
**서비스끼리 직접 부르지 않고, 중간에 둔 저장소에 메시지를 넣어 주고받는 방식**
- 보내는 쪽은 메시지를 넣고 바로 자기 일을 끝낸다. 받는 쪽이 지금 살아 있는지 신경 쓰지 않는다
- 받는 쪽은 자기 속도로 꺼내서 처리한다
- 중간에서 메시지를 맡아 두는 것을 **브로커(Broker)** 라고 한다. Kafka, RabbitMQ, AWS SQS 같은 것들이다

이름에 "비동기"가 들어가서 오해받는데, 자바의 `CompletableFuture` 같은 **한 프로세스 안의 비동기와는 다른 이야기다.** 그건 한 애플리케이션 안에서 스레드를 놀리지 않는 기법이고, 여기서는 서비스와 서비스 사이를 어떻게 잇느냐를 말한다.

## 왜 필요한가
주문을 받으면 재고를 줄이고 확인 메일을 보내는 흐름을 생각해 본다.

직접 호출로 짜면 주문 서비스가 재고 서비스를 부르고, 그 응답을 받은 뒤 메일 서비스를 부른다. 여기서 세 가지가 걸린다.

- **기다린다** — 재고와 메일이 끝날 때까지 주문 서비스의 스레드가 묶여 있다. 사용자는 그 합만큼 기다린다
- **같이 죽는다** — 메일 서버가 응답하지 않으면 주문까지 실패한다. 메일이 주문보다 덜 중요한데도 그렇다
- **부를 곳이 늘어난다** — 주문 완료 시 통계도 쌓기로 하면 주문 서비스 코드를 또 고친다

비동기 메시징은 이 셋을 "직접 부르지 말고 가운데에 맡겨라"는 한 가지 원칙으로 푼다.

동기 호출과 무엇이 다른가
=====
-----
가장 큰 차이는 **응답을 기다리는가**다.

| 구분 | 동기 호출 (REST 등) | 비동기 메시징 |
|---|---|---|
| 호출한 쪽 | 응답이 올 때까지 기다린다 | 넣고 바로 돌아온다 |
| 상대가 죽어 있으면 | 호출이 실패한다 | 메시지가 브로커에 남는다 |
| 결과를 아는 시점 | 즉시 | 나중에, 또는 모른다 |
| 받는 쪽을 늘리려면 | 부르는 쪽 코드를 고친다 | 구독만 추가한다 |
| 순간 부하 | 그대로 전달된다 | 브로커에 쌓였다가 처리된다 |

## 결합도가 낮아진다는 말
자주 나오는 표현인데, 정확히는 **세 가지가 분리된다**는 뜻이다.

- **시간** — 보내는 쪽과 받는 쪽이 동시에 살아 있지 않아도 된다
- **대상** — 보내는 쪽은 누가 받는지 모른다. 받는 쪽이 늘어도 코드가 안 바뀐다
- **속도** — 초당 1000건이 몰려도 받는 쪽은 자기 속도로 꺼낸다. 브로커가 완충 역할을 한다

세 번째를 **백프레셔 완충** 또는 버퍼링이라고 부른다. 소비 속도와 한 번에 받는 양을 조절하면 트래픽이 튈 때 뒤쪽 서비스가 무너질 위험을 줄여 준다.

<div class="diagram" role="img" aria-label="동기 호출은 응답을 받을 때까지 기다리고 뒤쪽이 죽으면 앞까지 실패하는 반면 비동기 메시징은 브로커에 맡기고 바로 돌아오는 구조">
{% include diagrams/messaging--sync-vs-async.svg %}
</div>

## 그럼 동기 호출은 이제 안 쓰나
그렇지 않다. 바뀌는 건 문제의 종류지 난이도가 아니다.

- 동기 호출이 공짜로 주던 것들(즉시 결과 확인, 실패 시 바로 에러, 디버깅 시 스택 추적)을 메시징에서는 직접 챙겨야 한다
- 기다리지 않는 대신, **언제 처리됐는지 알 수 없는 구간**이 생긴다

언제 쓰고, 언제 쓰지 않나
=====
-----
기준은 하나로 정리된다. **부르는 쪽이 결과를 지금 알아야 하는가.**
알아야 한다면 메시징은 그 요구를 더 어렵게 만든다.

## 메시징이 값을 하는 경우
- **결과를 기다릴 이유가 없다** — 메일 발송, 알림, 통계 집계처럼 사용자가 응답에서 확인하지 않는 일이다. 이걸 동기로 붙들고 있으면 사용자 응답이 불필요하게 늦어질 수 있다
- **받는 쪽이 계속 늘어난다** — 주문 완료 하나에 메일·통계·추천·정산이 붙는 식이다. 부르는 쪽을 매번 고치고 있다면 그 수정이 메시징이 없애주는 작업이다
- **트래픽이 튄다** — 이벤트나 배치 시작 시점에 몰리는 구조. 브로커가 완충하고 소비 속도를 조절하면 뒤쪽 서비스가 무너질 위험이 준다
- **뒤쪽 장애가 앞쪽을 죽이면 안 된다** — 메일 서버 때문에 주문을 못 받는 상황을 막는다
- **처리에 시간이 걸린다** — 영상 인코딩, 리포트 생성처럼 초 단위를 넘는 작업

## 동기 호출이 나은 경우
- **결과를 즉시 보여줘야 한다** — 조회가 대표적이다. 사용자가 화면에서 기다리는 값을 메시징으로 받아오는 건 왕복만 늘린다
- **즉시 일관성이 필요하다** — 잔액 확인 후 차감처럼 순간의 정확함이 중요한 일. 메시징은 기본이 **최종 일관성(Eventual Consistency, 언젠가는 맞아지는 것)** 이다
- **호출이 한 곳뿐이고 늘어날 계획이 없다** — 바뀌지 않는 것에 유연함을 사면 비용만 남는다
- **운영할 사람이 없다** — 브로커는 애플리케이션이 아니라 **인프라**다. 디스크·파티션·랙 모니터링·버전 업그레이드가 따라온다. 관리형 서비스를 쓰더라도 장애 시 판단은 팀이 한다
- **팀에 경험이 없고 일정이 촉박하다** — 중복 처리·순서·실패 메시지 보관은 나중에 배우는 게 아니라 처음부터 필요하다. 없이 붙이면 조용히 틀린 데이터가 쌓인다
- **디버깅 난이도를 감당하기 어렵다** — 요청 하나가 여러 서비스를 거쳐 흐르므로 스택 추적이 끊긴다. 분산 추적(Distributed Tracing)을 같이 준비해야 한다

## 정리하면

| 구분 | 동기 호출 | 비동기 메시징 |
|---|---|---|
| 결과 확인 | 지금 필요하다 | 나중이어도 된다 |
| 받는 쪽 | 하나, 고정 | 여럿, 계속 는다 |
| 일관성 | 즉시 반영이 필요한 흐름에 맞다 | 반영 지연을 허용하는 흐름에 맞다 |
| 트래픽 | 고르다 | 튄다 |
| 운영 | 추가 없음 | 브로커가 운영 대상이 된다 |
| 팀 상황 | 경험 유무 무관 | 학습 시간이 필요 |

## 둘 중 하나만 골라야 하는 건 아니다
실무에서는 한 서비스 안에서 섞어 쓴다.

- 조회와 결제 승인처럼 **결과가 바로 필요한 것**은 동기 호출로 두고
- 메일·통계·추천처럼 **곁가지로 붙는 것**만 메시징으로 뺀다

이미 동기 호출로 돌아가는 서비스라면 이 방식이 현실적이다. 전부 바꾸지 않고 **가장 느리거나 가장 자주 같이 죽는 구간 하나**부터 옮겨보면 값을 하는지 직접 확인할 수 있다.

큐와 발행-구독
=====
-----
브로커에 메시지를 어떻게 두느냐에 따라 두 가지 모양이 있다. 이름은 달라도 **"한 메시지를 몇 명이 받느냐"** 하나로 갈린다.

## 큐 - 한 명만 받는다
**큐(Queue)** 에 넣은 메시지는 여러 소비자가 붙어 있어도 **그중 한 명만** 가져간다.

- 목적은 **일을 나누는 것**이다. 소비자를 3대로 늘리면 메시지를 분담하지만, 처리량이 반드시 세 배가 되는 것은 아니다
- 주문 처리처럼 일을 분담할 때 쓴다. 장애 시 재전달로 중복될 수 있으므로, 두 번 처리하면 안 되는 부수효과는 멱등성으로 별도 보호한다
- 이 모양을 **경쟁 소비자(Competing Consumers)** 패턴이라고 부른다

## 발행-구독 - 모두가 받는다
**토픽(Topic)** 에 발행한 메시지는 구독 중인 **모두가 각자 하나씩** 받는다.

- 목적은 **알리는 것**이다. "주문이 완료됐다"를 메일·통계·추천이 각자 듣는다
- 구독자를 늘려도 발행하는 쪽 코드는 그대로다. 앞에서 말한 "부를 곳이 늘어난다" 문제가 여기서 사라진다
- **발행-구독(Publish-Subscribe, Pub/Sub)** 이라고 부른다

<div class="diagram" role="img" aria-label="큐는 메시지 하나를 소비자 중 한 명만 받고 발행-구독은 구독하는 모두가 각자 받는 구조">
{% include diagrams/messaging--queue-vs-pubsub.svg %}
</div>

## 카프카는 둘을 한 구조로 만든다
Kafka 에는 큐와 토픽이 따로 있지 않다. **토픽 하나에 컨슈머 그룹(Consumer Group)** 개념을 얹어 둘 다 표현한다.

- **같은 그룹 안의 소비자들** — 메시지를 나눠 갖는다. 큐처럼 동작한다
- **서로 다른 그룹들** — 같은 메시지를 각자 다 받는다. 발행-구독처럼 동작한다

그래서 메일 그룹과 통계 그룹은 같은 주문 메시지를 각자 받고, 메일 그룹 안에서 서버를 3대로 늘리면 그 셋이 일을 나눈다.

메시지가 사라지지 않게 하는 법
=====
-----
"넣고 바로 돌아온다"는 건 **넣은 뒤에 무슨 일이 생겼는지 모른다**는 뜻이기도 하다. 메시징에서 가장 많은 고민이 여기에 몰려 있다.

<div class="diagram" role="img" aria-label="정상 흐름은 소비자가 처리 후 ack 을 보내면 브로커가 메시지를 지우고, ack 이 오지 않으면 브로커가 다른 소비자에게 다시 주어 중복이 생기며 그 중복을 멱등성이 받아내는 구조">
{% include diagrams/messaging--ack-flow.svg %}
</div>

아래 세 절이 이 그림의 각 부분이다. ack 이 정상 흐름을, 전달 보장이 재전달을,
멱등성이 마지막 칸을 설명한다.

## ack - 처리했다는 신호
소비자가 메시지를 꺼내 갔다고 해서 브로커가 바로 지우면 안 된다. 처리 도중에 소비자가 죽으면 그 메시지는 사라진다.

그래서 소비자는 처리를 마친 뒤 **ack(acknowledgement, 처리 완료 신호)** 를 보낸다. 브로커는 ack 을 받은 뒤에야 그 메시지를 끝난 것으로 본다.

- ack 이 오지 않으면 브로커는 **다시 준다**. 다른 소비자에게 줄 수도 있다
- Kafka에서는 처리 진행 위치를 **오프셋(Offset)** 커밋으로 관리한다. 커밋한다고 메시지를 삭제하지는 않으며, 로그 삭제는 보존 정책을 따른다

## 세 가지 전달 보장
"메시지가 몇 번 도착하는가"에 대한 약속이다. 브로커마다 지원 범위가 다르다.

| 보장 | 뜻 | 언제 |
|---|---|---|
| at-most-once | 최대 한 번. 유실될 수 있다 | 로그 수집처럼 몇 건 빠져도 되는 일 |
| at-least-once | 최소 한 번. 중복될 수 있다 | **대부분의 실무 기본값** |
| exactly-once | 정확히 한 번 | 비싸고 제약이 많다 |

현실에서 대부분 **at-least-once** 를 쓴다. 처리는 끝냈는데 ack 을 보내기 직전에 죽으면, 브로커는 못 받은 것으로 알고 다시 주기 때문이다. **중복은 막을 수 없고, 받는 쪽이 감당하는 쪽으로 설계한다.**

## 멱등성 - 중복을 감당하는 법
**멱등성(Idempotency, 여러 번 해도 결과가 한 번 한 것과 같은 성질)** 을 소비자 쪽에 만들어 둔다.

- 메시지마다 고유 ID 를 넣고, 처리한 ID 를 저장해 두었다가 이미 있으면 건너뛴다
- "재고를 9로 만든다" 같은 결과 지정은 같은 명령을 반복할 때 멱등적이다. 다만 오래된 이벤트가 최신 값을 덮지 않도록 버전·순서 확인도 필요하다
- DB 유니크 제약으로 두 번째 삽입이 실패하게 두는 것도 방법이다

메시징을 처음 붙일 때 가장 자주 빠뜨리는 부분이다. **중복은 장애가 아니라 정상 동작이라고 보고 시작하는 게 맞다.**

Spring Kafka 로 만들어보기
=====
-----
개념을 코드로 확인해 본다. Kafka 를 고른 이유는 예제가 많고 컨슈머 그룹으로 큐와 발행-구독을 한 번에 볼 수 있어서다. 아래 설정과 클래스는 Spring Boot 3.5.16 과 `apache/kafka:3.9.0` 에서 돌려 두 소비자가 같은 메시지를 받는 것까지 확인했다. Spring Boot 4 에서는 돌려 보지 않았다.

## 의존성
```gradle
dependencies {
    implementation 'org.springframework.boot:spring-boot-starter'
    implementation 'org.springframework.boot:spring-boot-starter-json'   // JsonSerializer 가 쓰는 Jackson
    implementation 'org.springframework.kafka:spring-kafka'
}
```
- `spring-kafka` 는 Jackson 을 [선택 의존성으로만 선언한다](https://github.com/spring-projects/spring-kafka/blob/main/build.gradle). JSON 스타터를 빼면 시작할 때 `NoClassDefFoundError: com/fasterxml/jackson/core/type/TypeReference` 로 실패한다
- `spring-boot-starter-web` 을 이미 쓰고 있다면 Jackson 이 함께 들어온다
- **Boot 3.5 기준이다.** Boot 4 는 자동 설정을 모듈로 나눠, Kafka 는 `spring-kafka` 대신 `spring-boot-starter-kafka` 를 넣어야 한다. 기본 JSON 라이브러리도 Jackson 3 으로 바뀌었으니 아래 `JsonSerializer` 설정도 같이 확인한다([4.0 마이그레이션 가이드](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide))

## 브로커 띄우기
로컬에서는 도커로 띄우는 게 가장 간단하다.

```yaml
# docker-compose.yml
services:
  kafka:
    image: apache/kafka:3.9.0
    ports:
      - "9092:9092"          # 애플리케이션이 붙는 포트
    environment:
      # 브로커를 구분하는 번호. 1대만 띄우므로 1
      KAFKA_NODE_ID: 1
      # 한 프로세스가 브로커와 컨트롤러를 겸한다.
      # 예전에는 주키퍼가 하던 일을 카프카가 직접 한다(KRaft 모드)
      KAFKA_PROCESS_ROLES: broker,controller
      # 실제로 열어 둘 포트. 9092 는 클라이언트용, 9093 은 컨트롤러끼리 쓰는 통로
      KAFKA_LISTENERS: PLAINTEXT://:9092,CONTROLLER://:9093
      # 클라이언트에게 "나한테 오려면 이 주소로 와라"라고 알려 줄 주소.
      # 컨테이너 밖에서 붙으므로 localhost 다 — 여기를 잘못 쓰면 연결이 안 된다
      KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://localhost:9092
      # 컨트롤러 투표에 참여할 노드 목록. {노드번호}@{주소} 형식이고 지금은 자기 자신뿐
      KAFKA_CONTROLLER_QUORUM_VOTERS: 1@localhost:9093
      # 위 리스너 중 어느 것이 컨트롤러용인지 지정
      KAFKA_CONTROLLER_LISTENER_NAMES: CONTROLLER
      # 각 리스너가 쓸 보안 방식. PLAINTEXT 는 암호화 없음 — 로컬이라 그냥 둔다
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: PLAINTEXT:PLAINTEXT,CONTROLLER:PLAINTEXT
      # 내부 오프셋 토픽을 몇 벌 복제할지. 브로커가 1대라 1 이어야 한다.
      # 기본값 3 이면 내부 오프셋 토픽을 만들지 못해 그룹 소비가 동작하지 않는다
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
```

## 설정
```yaml
# application.yml
spring:
  kafka:
    # 처음 접속할 브로커 주소. 나머지 브로커 목록은 여기서 받아 온다
    bootstrap-servers: localhost:9092
    consumer:
      # 컨슈머 그룹 이름. 이 값이 같으면 메시지를 나눠 갖고, 다르면 각자 다 받는다
      group-id: order-mail
      # 읽은 기록이 없을 때 어디부터 읽을지. earliest 는 맨 앞부터
      auto-offset-reset: earliest
      # 받은 바이트를 객체로 되돌리는 방법. 실제 변환은 아래 JsonDeserializer 가 하고,
      # ErrorHandlingDeserializer 는 변환 실패를 붙잡아 에러 핸들러로 넘긴다
      value-deserializer: org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
      properties:
        spring.deserializer.value.delegate.class: org.springframework.kafka.support.serializer.JsonDeserializer
        # 역직렬화를 허용할 패키지. 아무 클래스나 만들어지지 않게 막는 장치다
        spring.json.trusted.packages: "com.example"
    producer:
      # 보낼 때 키·값을 바이트로 바꾸는 방법. 키는 문자열, 값은 JSON 으로 보낸다
      key-serializer: org.apache.kafka.common.serialization.StringSerializer
      value-serializer: org.springframework.kafka.support.serializer.JsonSerializer
```
- `group-id` 가 앞에서 본 컨슈머 그룹이다. 이 값이 같은 인스턴스끼리 메시지를 나눠 갖는다
- `auto-offset-reset: earliest` 는 "읽은 기록이 없으면 맨 앞부터"라는 뜻이다. `latest` 로 두면 붙기 전 메시지는 건너뛴다
- **`value-deserializer` 를 빼먹으면 안 된다.** 스프링 부트의 기본값은 `StringDeserializer` 라서, 지정하지 않으면 객체로 받지 못하고 실행 중에 깨진다
- **`JsonDeserializer` 를 `value-deserializer` 에 바로 넣지 않는다.** 그러면 깨진 메시지가 `poll()` 안에서 예외를 내서 에러 핸들러가 건너뛰지 못한다([Spring Kafka 문서](https://docs.spring.io/spring-kafka/reference/kafka/serdes.html)). JSON 이 아닌 메시지를 하나 넣고 돌려 보니, 바로 넣은 쪽은 같은 오프셋에서 오류만 되풀이했고 위 설정은 그 한 건을 건너뛰고 다음 메시지를 받았다
- `trusted.packages` 는 역직렬화를 허용할 패키지다. 기본은 `java.util`·`java.lang` 뿐이라 내 클래스를 넣어 줘야 한다

## 메시지 정의
```java
public record OrderCompleted(
        String orderId,
        String email,
        int amount
) {}
```

## 보내기 - 생산자
```java
@Service
public class OrderService {

    private final KafkaTemplate<String, OrderCompleted> kafkaTemplate;

    public OrderService(KafkaTemplate<String, OrderCompleted> kafkaTemplate) {
        this.kafkaTemplate = kafkaTemplate;
    }

    public void complete(String orderId, String email, int amount) {
        // 주문 저장 등 본래 할 일을 먼저 끝낸다
        kafkaTemplate.send("order-completed", orderId, new OrderCompleted(orderId, email, amount));
        // 여기서 메일을 기다리지 않고 바로 반환된다
    }
}
```
- 두 번째 인자 `orderId` 가 **키(Key)** 다. 기본 분배 방식에서 파티션 수가 그대로면 같은 키는 같은 파티션으로 가서 **순서가 보장된다**
- 키를 안 주면 여러 파티션에 흩어져 순서가 섞일 수 있다

## 받기 - 소비자
```java
@Component
public class MailConsumer {

    private static final Logger log = LoggerFactory.getLogger(MailConsumer.class);   // org.slf4j

    @KafkaListener(topics = "order-completed", groupId = "order-mail")
    public void handle(OrderCompleted event) {
        log.info("메일 발송 대상: 주문 {}", event.orderId());   // 실제 발송 코드가 들어갈 자리
    }
}
```
- `@KafkaListener` 하나면 끝난다. 스프링이 폴링 루프와 오프셋 커밋을 대신 해 준다
- 커밋 시점은 `poll()` 로 가져온 묶음을 다 처리했을 때다. 레코드 하나마다가 아니다 (기본값 `AckMode.BATCH`)
- 기본 `DefaultErrorHandler`는 일반적인 재시도 대상 예외에 대해 **최초 실행 포함 10회(재시도 9회)** 시도한다. 역직렬화 오류처럼 재시도 없이 바로 건너뛰는 예외도 있다. 역직렬화 오류가 여기까지 오는 것은 위 설정처럼 `ErrorHandlingDeserializer` 로 감쌌을 때다
- **그런데 재시도를 다 쓰면 기본 설정은 로그만 남기고 건너뛴 뒤 오프셋을 커밋한다.** 즉 그 그룹의 정상 처리 경로에서는 건너뛴다. Kafka 로그에서는 보존 정책에 따라 남아 있으므로 오프셋을 되돌려 재생할 수 있지만, "예외를 던지면 계속 안전하게 재시도한다"는 뜻은 아니다. `DefaultErrorHandler` 에 `DeadLetterPublishingRecoverer` 를 끼우면 실패한 메시지를 별도 토픽(DLQ)에 모아 확인할 수 있다

## 구독자 추가하기
통계를 붙인다고 해 보자. 생산자 코드는 **한 줄도 고치지 않는다.**

```java
@Component
public class StatsConsumer {

    private static final Logger log = LoggerFactory.getLogger(StatsConsumer.class);

    @KafkaListener(topics = "order-completed", groupId = "order-stats")
    public void handle(OrderCompleted event) {
        log.info("통계 반영: {}원", event.amount());   // 실제 집계 코드가 들어갈 자리
    }
}
```
- `groupId` 가 다르므로 메일 소비자와 **각자 같은 메시지를 받는다**
- 앞에서 본 발행-구독이 이렇게 나온다. 이게 결합도가 낮다는 말의 실체다

입문 다음에 만나는 것들
=====
-----
실제로 붙이면 곧 만나는 문제들이다. 여기서는 한 줄로만 적고, 자세한 설명은 연재의 해당 편으로 잇는다.

| 문제 | 한 줄 답 | 자세히 |
|---|---|---|
| 순서 | 파티션(토픽을 나눠 담는 단위) 안에서만 지켜진다. 순서가 중요한 것끼리 같은 키를 준다 | [생산자의 파티션 선택](/Messaging/Kafka-생산자의-파티션-선택-배치-acks-설정.html) |
| 중복 | 소비자가 메시지 ID 로 거른다. `enable.idempotence` 는 생산자 재시도의 중복만 막는다 | [멱등 소비자 구현](/Messaging/Kafka-멱등-소비자란.html) |
| 계속 실패하는 메시지 | 몇 번 재시도한 뒤 DLQ(Dead Letter Queue, 실패 메시지를 따로 모으는 토픽)로 옮긴다. 쌓인 것을 누가 언제 볼지도 정한다 | [재처리와 DLQ](/Messaging/Kafka-보존-기간-로그-압축-재처리.html) |
| 밀림(컨슈머 랙) | 로그 끝과 커밋한 위치의 차이를 본다. 소비자를 파티션 수보다 늘리면 노는 소비자가 생긴다 | [소비자 그룹](/Messaging/Kafka-소비자-그룹의-오프셋-커밋과-리밸런싱.html) |
| DB 저장과 발행의 어긋남 | 같은 DB 트랜잭션에서 아웃박스 테이블에 적고, 별도 프로세스가 발행한다 | [아웃박스 패턴](/Messaging/Kafka-보존-기간-로그-압축-재처리.html) |

정리
=====
-----
- 비동기 메시징은 **직접 부르지 않고 브로커에 맡기는** 통신 방식이다. 한 프로세스 안의 비동기와는 다른 층의 이야기다
- 큐는 한 명만 받아 일을 나누고, 발행-구독은 모두가 받아 알린다. **Kafka 는 컨슈머 그룹으로 둘을 한 구조에서 만든다**
- 실무 기본값은 **at-least-once** 다. 중복은 막는 게 아니라 **멱등성으로 감당한다** ([멱등 소비자 구현](/Messaging/Kafka-멱등-소비자란.html))
- 순서는 파티션 안에서만 지켜진다. 같은 키를 주면(파티션 수가 그대로일 때) 순서가 지켜지고, 대신 병렬 처리가 줄어든다
- 기다리지 않게 되는 대신 **결과를 즉시 알 수 없고, 브로커라는 운영 대상이 하나 는다.** 더 쉬워지는 게 아니라 문제의 종류가 바뀐다

용어 정리
=====
-----

| 용어 | 한 줄 정의 |
|---|---|
| 브로커(Broker) | 메시지를 맡아 두는 중간 서버. Kafka, RabbitMQ 등 |
| 생산자(Producer) | 메시지를 보내는 쪽 |
| 소비자(Consumer) | 메시지를 꺼내 처리하는 쪽 |
| 큐(Queue) | 메시지 하나를 한 소비자만 가져가는 구조 |
| 토픽(Topic) | 메시지를 구분하는 이름표. Kafka 에서는 컨슈머 그룹마다 같은 메시지를 받고, 그룹 안에서는 나눠 받는다 |
| 발행-구독(Pub/Sub) | 구독 중인 모두가 같은 메시지를 각자 받는 방식 |
| 컨슈머 그룹(Consumer Group) | 메시지를 나눠 갖는 소비자 묶음. Kafka 가 큐를 만드는 방법 |
| 파티션(Partition) | 토픽을 나눠 담는 단위. 순서는 이 안에서만 지켜진다 |
| 오프셋(Offset) | 소비자가 어디까지 읽었는지 표시하는 번호 |
| ack | 처리를 마쳤다고 브로커에 보내는 신호 |
| at-least-once | 최소 한 번 도착 보장. 중복될 수 있다 |
| 멱등성(Idempotency) | 여러 번 처리해도 결과가 한 번과 같은 성질 |
| DLQ | 계속 실패한 메시지를 따로 모아 두는 토픽 |
| 컨슈머 랙(Lag) | 로그 끝과 커밋한 위치의 차이. 밀림 정도 |
| 최종 일관성 | 지금은 달라도 언젠가는 맞아지는 상태 |
| 아웃박스 패턴 | DB 저장과 메시지 발행을 어긋나지 않게 맞추는 방법 |
