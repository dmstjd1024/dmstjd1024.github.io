---
title:  "JWT에서 Spring Session으로 전환한 뒤 겪은 세션 관리 문제"
subtitle: "배포 뒤 SerializationException 으로 로그인이 500 이 된 문제, 동시 요청 레이스, 권한 변경 뒤 캐시가 남던 문제를 고쳤다. 당시에는 Redis 인덱스 키만 지워 로그인을 풀었고, 옛 세션 본문까지 지우는 코드를 따로 적었다"
description: "배포 뒤 SerializationException 으로 로그인이 500 이 된 문제, 동시 요청 레이스, 권한 변경 뒤 캐시가 남던 문제를 고쳤다. 당시에는 Redis 인덱스 키만 지워 로그인을 풀었고, 옛 세션 본문까지 지우는 코드를 따로 적었다"
categories:
  - Spring
tags:
  - 세션 관리
  - Redis

date: 2026-05-13
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
---
## 전환 자체는 하루였다

- 내용: JWT 기반 인증 → Redis 기반 Spring Session
- 삭제: `JwtFilter`, `JwtProvider` 등 JWT 관련 파일 7개, 325줄
- 같은 날 커밋 두 개로 종료

- 정작 내용이 있는 구간: 그다음 일주일
- 이 글의 주제: 세션 전환 후 드러난 문제들

## (a) API 호출을 세션 갱신 신호로 쓰기

- 세션 기반 전환 → 만료 관리 필요
- 후속 작업에서 `SessionSyncResponseAdvice` 신설

- 핵심 아이디어: **별도의 갱신 엔드포인트를 두지 않는 것**

- 전제: 사용자가 API를 호출한다는 사실 자체가 "활동 중" 신호
- 구현: `ResponseBodyAdvice`로 모든 응답을 가로채 세션 타이머 갱신
- 남은 시간은 `X-Session-Remaining` 헤더로 전달

만료 시각을 미루는 일만 필요하다면 이 어드바이스는 없어도 된다. Spring Session 은 [요청에서 세션을 꺼낼 때 마지막 접근 시각을 갱신한다](https://github.com/spring-projects/spring-session/blob/main/spring-session-core/src/main/java/org/springframework/session/web/http/SessionRepositoryFilter.java). **어드바이스가 추가로 하는 일은 남은 시간을 화면에 알려 주는 것과 동기화 상태를 Redis 에 기록하는 것이다.** 타이머까지 여기서 다시 갱신한 이유는 기록에 남아 있지 않다. 새로 만든다면 갱신은 Spring Session 에 맡기고 어드바이스에는 헤더만 남긴다.

- 프런트엔드가 이 헤더를 읽으려면 CORS 노출 헤더 등록 필요
- 기본 동작: 브라우저는 안전 목록에 없는 응답 헤더를 JS에 미노출
- 증상: 서버가 헤더를 보내도 프런트에서 `undefined`
- 조치: `exposedHeaders`에 추가

폴링용 keep-alive 엔드포인트를 만드는 방식보다 나은 점은, 주기적으로 도는 요청이 없는 화면에서 **유휴 상태를 유휴로 판정한다**는 것이다.

- 탭만 열어두고 아무것도 안 하는 사용자 — 폴링 방식에서는 세션 무한 유지
- 이 방식에서는 정상 만료
- 한계: 서버는 사람의 클릭과 화면의 자동 재조회를 구분하지 못한다. 목록을 주기적으로 다시 받는 화면을 열어 두면 활동 중으로 잡힌다. 그런 화면은 탭이 가려졌을 때 재조회를 멈추거나, 로그인 후 최대 유지 시간을 따로 둔다

<div class="diagram" role="img" aria-label="폴링 방식과 API 호출을 신호로 쓰는 방식의 차이">
{% include diagrams/session--renew-signal.svg %}
</div>

## (b) 동시 요청과 Redis 장애

- 한 커밋에서 수정한 두 가지

**원자적 연산으로 전환**

- 문제: 세션 동기화 상태를 Redis에 기록할 때 "읽고 → 없으면 쓰기" → 동시 요청에서 레이스
- 브라우저의 병렬 API 호출은 흔한 상황이라 실제로 걸림
- 조치: `setIfAbsent`(Redis `SETNX`) → 한 번의 원자적 연산

**Redis 장애 가드**

- 이 응답 어드바이스의 세션 갱신·안내는 부가 기능
- Redis 다운 → 응답 어드바이스에서 예외 → **모든 API 응답 실패**
- 부가 기능이 주 기능을 죽이는 구조
- 조치: 예외를 잡아 갱신만 건너뛰는 가드 추가
- 이 가드는 어드바이스의 실패만 격리한다. Spring Session의 인증 세션 조회·저장 자체가 Redis 장애로 실패하는 것까지 막지는 않는다

- 응답 후처리에 무언가를 얹을 때의 필수 확인: 그 실패가 응답 전체를 막는지 여부

<div class="diagram" role="img" aria-label="부가 기능 실패가 응답 전체를 막는 구조와 가드">
{% include diagrams/session--redis-guard.svg %}
</div>

## (c) 배포하니 로그인이 500

- 가장 고전적인 함정

- Redis 저장 세션 = 자바 객체의 직렬화 결과
- 배포로 세션에 담기는 클래스 구조 변경 → **이전 버전이 만든 세션은 역직렬화 실패**
- 기존 세션 정리 로직(`invalidateExistingSessions()`)이 역직렬화를 시도하다 `SerializationException` 발생
- 결과: **로그인 시 500**

<div class="diagram" role="img" aria-label="배포로 클래스가 바뀌어 이전 세션을 역직렬화하지 못하는 구조">
{% include diagrams/session--deserialization.svg %}
</div>

- 로그인 불가 → 새 세션 생성도 불가
- 구조: 낡은 세션이 새 로그인을 막는 교착

- 해결: 예외를 잡아 **역직렬화 없이 Redis 인덱스 키를 직접 삭제**
- 근거: 세션 내용을 읽을 수 없어도 키는 삭제 가능
- 요점: 객체로 복원하지 않고 키 레벨에서 처리. 다만 이것만으로는 세션 본문이 남는다

### 어떤 키를 지워야 하나

사용자 이름으로 세션을 찾으려면 `RedisIndexedSessionRepository` 를 쓴다. Spring Boot 3 의 기본 저장소에는 이 인덱스가 없으므로 `spring.session.redis.repository-type=indexed` 를 켜야 한다. 현재 문서(Spring Boot 4)의 속성 이름은 `spring.session.data.redis.repository-type` 이다. 이 저장소는 세션 하나를 [여러 키에 나눠 둔다](https://docs.spring.io/spring-session/reference/api.html). 기본 네임스페이스 기준이다.

| 키 | 담긴 것 | 읽을 때 역직렬화 |
|---|---|---|
| `spring:session:sessions:<세션 ID>` | 세션 본문. 속성에 도메인 객체가 들어 있다 | **실패하는 곳** |
| `spring:session:sessions:expires:<세션 ID>` | 만료 시점을 알려 주는 빈 키 | 없음 |
| `spring:session:index:…PRINCIPAL_NAME_INDEX_NAME:<사용자>` | 그 사용자의 세션 ID 목록 | 문자열만 |

`deleteById()` 로는 지울 수 없다. 이 메서드도 [먼저 세션 본문을 읽기](https://github.com/spring-projects/spring-session/blob/main/spring-session-data-redis/src/main/java/org/springframework/session/data/redis/RedisIndexedSessionRepository.java) 때문에 같은 예외가 난다. 인덱스에서 ID 만 꺼내 키를 직접 지운다.

```java
// 예시: 세션 본문을 읽지 않고 한 사용자의 세션 키를 지운다
void deleteSessionsOf(RedisIndexedSessionRepository sessions, String username) {
    RedisOperations<String, Object> redis = sessions.getSessionRedisOperations();
    String indexKey = "spring:session:" + "index:"
            + FindByIndexNameSessionRepository.PRINCIPAL_NAME_INDEX_NAME + ":" + username;

    for (Object id : redis.opsForSet().members(indexKey)) {   // 세션 ID 문자열만 읽는다
        redis.delete(List.of("spring:session:sessions:" + id, "spring:session:sessions:expires:" + id));
        redis.opsForSet().remove(indexKey, id);   // 인덱스에서는 방금 지운 ID 만 뺀다
    }
}
```

인덱스 키를 통째로 지우면, ID 를 읽은 뒤에 로그인한 새 세션도 인덱스에서 빠진다. 그 세션은 살아 있는데 사용자 이름으로는 찾아 끊을 수 없다.

이 코드는 실제 프로젝트 코드가 아니다. Spring Boot 3.5.3 이 관리하는 버전과 로컬 Redis 로 따로 재현했다. 세션에 담은 클래스의 `serialVersionUID` 를 바꾼 뒤 실행한 결과다.

| 한 일 | 결과 |
|---|---|
| `findByPrincipalName()` | `SerializationException` |
| `deleteById()` | `SerializationException` |
| 인덱스 키만 삭제 | 사용자 이름 조회는 풀린다. **세션 본문과 만료 키는 남는다** |
| 위 코드로 삭제 | 세 종류의 키가 모두 없어진다 |

**인덱스 키만 지우면 로그인은 되지만 옛 세션 본문은 만료될 때까지 남는다.** 옛 쿠키를 가진 브라우저가 요청을 보내면 그 본문을 읽다가 다시 실패한다. 당시 수정이 이 방식이었다. 위의 삭제 코드는 글을 고치며 보완한 것이다.

- 세션에 도메인 객체를 담을 경우: 배포마다 이 위험 동반
- 안전한 방향: 담는 것 최소화 + 정리 경로를 역직렬화 비의존으로 구성

## (d) WebSocket과 권한 변경

HTTP는 요청마다 세션을 확인하지만 **WebSocket은 연결이 한 번 맺어지면 계속 살아있다.**

- 즉 연결 시점의 인증만으로는 불충분

- 조치: STOMP `SUBSCRIBE` 시점에 세션 재검증
- 근거: 구독은 특정 주제의 데이터를 받겠다는 요청 → 그 시점에 세션이 남아 있고 만료되지 않았는지 확인

이미 연결된 화면에는 이벤트를 보낸다:

- 세션 종료 — 강제 로그아웃 이벤트. 받은 화면이 연결을 끊고 로그인 화면으로 이동
- 권한 변경 — 권한 변경 이벤트. 받은 화면이 권한을 다시 조회
- 범위: 재검증은 새 구독부터 걸리고, 이벤트는 화면이 받아 처리해야 효과가 있다. 이미 맺은 구독을 확실히 끊으려면 서버가 그 연결을 직접 닫아야 한다

다시 조회한 권한이 옛값이면 소용이 없다. 권한 캐시 무효화에서 버그를 하나 고쳤다.

- 기존 동작: 권한 변경 시 Spring `CacheManager`의 사용자 캐시만 삭제
- 누락: **Redis에 따로 둔 권한 캐시 키**

- 원칙: 캐시가 두 곳이면 무효화도 두 곳 — 한쪽만 지우면 어긋난 상태 잔류

## (e) 쿠키 속성 정합성

- 세션 쿠키 속성: `SameSite`, `Secure`, 도메인
- 환경별로 맞춰야 함 — HTTPS 운영은 `Secure` 사용. 로컬도 HTTPS에서는 사용할 수 있고, localhost는 브라우저의 예외 처리도 있다
- yml에 흩어져 있으면 조합이 어긋나기 쉬움

- 대표 사례: `SameSite=None` + `Secure=false`
- 브라우저가 이 쿠키를 거부
- 증상: **로그인이 되는 것처럼 보이다가 다음 요청에서 인증이 풀린다**
- 서버 로그에는 에러가 없어서 원인 찾기가 오래 걸리는 종류

- 조치: `@ConfigurationProperties`로 쿠키 설정을 한 클래스에 통합
- 부팅 시 불일치 조합이면 경고 로그
- 부팅은 막지 않음 — 로컬 개발 편의를 위해 의도적으로 어긋나게 두는 경우가 있기 때문

## 남는 교훈

| 영역 | 증상 | 처방 |
|---|---|---|
| 세션 만료 안내 | 화면이 남은 시간을 모름 | API 응답 헤더로 전달. 자동 재조회는 활동과 구분 못 함 |
| 동시성 | 병렬 요청 레이스 | setIfAbsent 원자 연산 |
| Redis 장애 | 전체 API 실패 | 부가 기능 예외 격리 |
| 배포 | 로그인 500 | 당시에는 인덱스 키만 삭제. 본문·만료 키까지 지우는 편이 낫다 |
| WebSocket | 연결 뒤 세션이 끝나도 모름 | 새 구독은 SUBSCRIBE 때 재검증, 기존 연결에는 로그아웃 이벤트 전송 |
| 권한 캐시 | 권한 변경 뒤 옛값이 남음 | 두 곳의 캐시를 함께 삭제 |
| 쿠키 | 조용한 인증 실패 | 설정 통합 + 불일치 경고 |

JWT에서 세션으로 옮기는 건 흔히 "상태를 서버로 되가져오는" 선택으로 설명된다.

- 맞는 설명이지만 실제 비용이 든 지점: 그 상태를 **어디에 두고, 언제 갱신하고, 실패하면 어떻게 되는가**

- JWT — 검증이 자족적이라 이런 질문이 적음. 대신 무효화가 어려움
- 세션 — 무효화가 쉬움. 대신 저장소가 단일 장애점, 직렬화가 배포와 결합, 갱신 정책을 직접 결정

- 이 과정에서 확인한 것: 어느 쪽이 낫다기보다 **비용이 나타나는 위치가 다르다**
