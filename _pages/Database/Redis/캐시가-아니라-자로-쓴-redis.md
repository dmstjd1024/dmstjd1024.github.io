---
title:  "Redis List를 이용한 통계 API 응답시간 표본 저장과 평균 집계"
subtitle: "서블릿 필터에서 응답시간을 측정하고, Redis List에 최근 표본을 저장해 평균을 계산했다"
description: "서블릿 필터에서 응답시간을 측정하고, Redis List에 최근 표본을 저장해 평균을 계산했다"
categories:
 - Database
tags:
  - 계측
  - Redis
  - 동시성 제어

date: 2026-08-26
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/redis_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/redis_card.png"
---
관리자 화면에 "통계 API 평균 응답시간" 을 띄워야 했다. 통계 API 는 집계 쿼리가 무거워
느려지면 먼저 티가 나는 쪽이라, 지금 얼마나 걸리는지를 화면에서 보고 싶었다.

APM 을 붙이는 선택지가 있었지만 그러지 않았다. 알고 싶은 것은 **특정 URL 접두사 하나의 평균**
이었고, 이미 Redis 가 떠 있었다. 필터에서 재고, 날짜별 List 에 쌓고, 읽을 때 평균을 냈다.

## 필터에서 재고 List 로 평균을 낸다

실제 구현을 줄이고, 뒤에서 설명할 결함까지 고쳐 다시 쓴 예시다. 모든 요청이 지나는 필터에서 걸린 시간을 잰다.

```java
@Component
@RequiredArgsConstructor
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ResponseTimeFilter extends OncePerRequestFilter {

    private final ApiResponseTimeTracker tracker;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        long start = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            tracker.record(request.getRequestURI(), (System.nanoTime() - start) / 1_000_000);
        }
    }
}
```

저장과 집계는 한 클래스가 맡는다. 키는 날짜별이라 `api:response-time:2026-08-26` 하나에 그날 표본이 쌓인다.

```java
@Slf4j
@Component
@RequiredArgsConstructor
public class ApiResponseTimeTracker {

    private static final int MAX_SAMPLES = 1000;
    private static final Duration TTL = Duration.ofDays(1);
    private static final String STATISTICS_API_PREFIX = "/api/v1/admin/statistics";

    private final StringRedisTemplate stringRedisTemplate;

    public record Summary(double averageMs, int sampleCount) {}

    public void record(String uri, long responseTimeMs) {
        if (!isStatisticsApi(uri)) {
            return;
        }
        try {
            String key = todayKey();
            Long size = stringRedisTemplate.opsForList().rightPush(key, String.valueOf(responseTimeMs));
            if (size != null && size > MAX_SAMPLES) {
                stringRedisTemplate.opsForList().trim(key, -MAX_SAMPLES, -1);
            }
            if (size != null && size == 1) {
                stringRedisTemplate.expire(key, TTL);
            }
        } catch (Exception e) {
            log.warn("응답시간 기록 실패: {}", e.getMessage());
        }
    }

    public Summary summary() {
        try {
            List<String> samples = stringRedisTemplate.opsForList().range(todayKey(), 0, -1);
            if (samples == null || samples.isEmpty()) {
                return new Summary(0.0, 0);
            }
            double average = samples.stream().mapToLong(Long::parseLong).average().orElse(0.0);
            return new Summary(average, samples.size());
        } catch (Exception e) {
            log.warn("응답시간 조회 실패: {}", e.getMessage());
            return new Summary(0.0, 0);
        }
    }

    private String todayKey() {
        return "api:response-time:" + LocalDate.now();
    }

    private boolean isStatisticsApi(String uri) {
        return uri != null && uri.startsWith(STATISTICS_API_PREFIX)
            && !uri.contains("data-collection-performance");
    }
}
```

Spring Boot 3.5.16 과 Redis 8.6.1 에서 돌려 봤다. 100·200·300ms 를 쉬는 통계 API 를 한 번씩 부르자 표본이 이렇게 쌓였고, 조회 API 는 평균 206.33ms 와 표본 수 3 을 돌려줬다. 두 번 조회해도 표본 수는 그대로였다.

```text
LRANGE api:response-time:<오늘> 0 -1   →  110, 203, 306
TTL    api:response-time:<오늘>        →  86400
```

## 어디에 쌓을 것인가

세 가지를 두고 골랐다.

| 방식 | 문제 |
|---|---|
| DB 테이블 | 매 요청 INSERT. 응답시간을 재기만 하려는데 DB 쓰기가 늘어난다 |
| 애플리케이션 메모리 | 서버가 여러 대면 각자 다른 값을 본다. 재시작하면 사라진다 |
| Redis List | 이미 떠 있고, 서버가 몇 대든 한 곳에 모인다 |

Redis 를 골랐지만 **캐시로 쓴 게 아니다.** 여기서 Redis 는 값을 빨리 돌려주는 저장소가 아니라
샘플을 담아두는 자다. 읽는 쪽은 관리자 한 명이고, 쓰는 쪽이 매 요청이다. 캐시와 정반대 비율이다.

자료구조는 List 를 썼다. 평균만 필요하면 합계는 `INCRBY`, 개수는 `INCR` 로 두 숫자만 굴려도 된다.
그런데 그러면 나중에 **분포를 볼 수 없다.** p95 가 궁금해지는 순간 다시 만들어야 한다.
샘플을 그대로 들고 있으면 평균이든 백분위든 나중에 정한다.

## 처음 코드는 만료가 안 걸릴 수 있었다

표본을 그대로 들고 있기로 했으면 **어디서 끊을지**를 정해야 한다. 처음 코드는 끝에 넣고, 길이를 다시 읽어, 넘치면 앞에서 하나 뺐다. 날짜가 지난 키는 만료 시간(TTL)으로 사라지게 했다.

```java
stringRedisTemplate.opsForList().rightPush(key, String.valueOf(responseTimeMs));

Long size = stringRedisTemplate.opsForList().size(key);
if (size != null && size > MAX_SAMPLES) {
    stringRedisTemplate.opsForList().leftPop(key);
}
if (size != null && size <= 1) {
    stringRedisTemplate.expire(key, TTL);   // 키가 새로 생긴 첫 요청에서만
}
```

`size <= 1` 은 "방금 이 키를 처음 만들었다" 는 뜻으로 쓴 조건이다.
그런데 이 코드는 서블릿 필터에서 **매 요청** 호출된다. 즉 동시에 들어온다.

날이 바뀌고 첫 두 요청이 겹치면 이렇게 된다.

```
요청 A: RPUSH → (아직 size 안 읽음)
요청 B: RPUSH → (아직 size 안 읽음)
요청 A: LLEN → 2   →  2 <= 1 이 아니므로 EXPIRE 안 함
요청 B: LLEN → 2   →  2 <= 1 이 아니므로 EXPIRE 안 함
```

**둘 다 남에게 미루고 아무도 안 건다.** 그날 키는 TTL 없이 영원히 남는다.

로컬 Redis 를 따로 띄워 이 순서를 그대로 재현했다.

```
=== 1) 순차 호출 (요청이 겹치지 않는 경우) ===
  LLEN=3  TTL=86400

=== 2) 첫 두 push 가 겹친 경우 ===
  A가 본 size=2, B가 본 size=2
  LLEN=2  TTL=-1        ← 만료가 걸리지 않았다
```

`TTL=-1` 은 만료 시각이 없다는 뜻이다. 순차로 부르면 `86400`(1일)이 정상으로 걸린다.
같은 코드가 **호출이 겹치느냐 아니냐로 갈린다.**

표본 수는 1000개 근처로 묶이므로 한 키가 폭증하지는 않는다. 하지만 TTL 없는 날짜별 키는
하루에 하나씩 계속 쌓일 수 있고, 지워질 근거가 없는 데이터가 남는 것은 맞다.

개수 제한에도 같은 틈이 있다. 여러 요청이 함께 초과를 보고 각자 `LPOP` 을 부르면 1000개보다 적게 남을 수 있다.

## 길이를 따로 읽지 않는다

값을 넣고 나서 길이를 다시 읽는 사이에 다른 요청이 끼어드는 것이 원인이다. 앞의 예시는 `RPUSH` 의 반환값을 쓴다.

`RPUSH` 는 넣은 뒤의 길이를 돌려준다. 그 값을 쓰면 **내가 넣은 결과**를 보게 되어,
정확히 한 요청만 `size == 1` 을 본다. `LLEN` 을 따로 부를 필요도 없어져 왕복도 하나 준다.

개수 제한은 `LPOP` 대신 [`LTRIM`](https://redis.io/docs/latest/commands/ltrim/) 으로 맞춘다. `LPOP` 은 부른 횟수만큼 지우지만 `LTRIM key -1000 -1` 은 "마지막 1000개만 남겨라"라서, **여러 요청이 겹쳐 불러도 1000개 밑으로 더 지워지지 않는다.** 별도 Redis 에서 1~7 을 넣고 `LTRIM k -5 -1` 을 불러 3~7 만 남는 것을 확인했다.

더 확실히 하려면 키를 만들 때 만료를 함께 정하는 방법도 있다. 다만 그건 스크립트를 하나
쓰게 된다. 위 수정은 동시 push가 모두 TTL 설정을 건너뛰는 문제를 없애지만, 첫 push 뒤 프로세스가 죽어 EXPIRE를 실행하지 못하는 경우까지 막지는 못한다.

이 수정은 실제 코드에 아직 반영하지 않았다.

## 자기 자신은 재지 않는다

이 지표를 보여주는 API 도 `/api/v1/admin/statistics` 아래에 있다. 그대로 두면
**조회할 때마다 자기 응답시간이 샘플에 섞인다.** 그래서 `isStatisticsApi` 가 그 주소를 뺀다.

관리자가 화면을 자주 새로고침할수록 평균이 그쪽으로 끌려간다. 측정 대상 안에 측정 도구가
들어가 있으면 재는 행위가 값을 바꾼다.

## 계측이 서비스를 막지 않게

기록도 조회도 전부 `try-catch` 로 감싸고, 실패하면 로그만 남긴다. 계측용 Redis 호출이 실패해도 본 API 는 실패하지 않고 이 지표만 비는 것이 맞다.

조회 실패 시에는 `0.0` 을 돌려준다. 이것은 **"0ms 였다" 와 "못 쟀다" 가 구분되지 않는** 선택이다.
그래서 표본 수를 함께 내려, 0 이면 데이터가 없는 것으로 읽게 했다.

## 안 한 것

- **p95·p99 를 계산하지 않았다.** 샘플을 그대로 들고 있으므로 나중에 List 를 정렬하면 된다.
  화면이 평균만 요구해서 거기까지만 만들었다.
- **URL 별로 나누지 않았다.** 키 하나에 통계 API 전체가 섞인다. 어느 API 가 느린지는 알 수 없다.
  접두사 단위로 "느려지고 있는가" 만 보는 것이 목적이었다.

## 남는 교훈

Redis 를 캐시로만 생각하면 "읽기가 빨라졌는가" 만 묻게 된다. 여기서는 **읽는 쪽이 하루 몇 번,
쓰는 쪽이 매 요청**이라 그 질문 자체가 맞지 않았다. 자료구조를 고르는 기준도 속도가 아니라
"나중에 다른 걸 묻고 싶어질까" 였다.

그리고 `쓰기 → 길이 읽기 → 판단` 을 여러 번의 왕복으로 나누면 그 사이는 항상 열려 있다.
이번 코드에서는 그 틈으로 TTL 이 빠질 수 있었다. 명령 하나가 이미 돌려주는 값이 있다면
**다시 물어보지 않는 편**이 짧고 안전하다.
