---
title:  "JPA N+1 조회와 집계 처리 최적화"
subtitle: "배치 조회, IN 조건 집계, SQL SUM, EntityGraph를 적용한 네 가지 사례를 정리했다"
description: "배치 조회, IN 조건 집계, SQL SUM, EntityGraph를 적용한 네 가지 사례를 정리했다"
categories:
  - Spring
tags:
  - N+1
  - JPA
  - 쿼리 최적화

date: 2026-06-12
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
---
## N+1은 하나의 문제가 아니다

- 기간: 한 달 반
- 작업: 대시보드 조회 성능 개선
- N+1 조우 횟수: 여러 번, 매번 처방이 상이

- "N+1이면 fetch join" 반사가 통하지 않는 경우: 절반 이상

## (a) fetch join을 못 쓸 때 — @BatchSize

- 첫 케이스

- 위치: 제품 목록 조회
- 증상: `product.getLcaList()` 지연 로딩으로 제품당 1쿼리
- 시도: fetch join
- 결과: `MultipleBagFetchException`

원인:

- `Product`의 컬렉션 2개 — `lcaList`, `productUnitProcesses`
- **둘 다 bag (List, 순서 보장 없음)**
- Hibernate는 bag 2개 동시 fetch join 시 카테시안 곱 구분 불가 → 거부

<div class="diagram" role="img" aria-label="컬렉션 두 개를 동시에 fetch join 할 수 없는 이유">
{% include diagrams/n1--multiple-bag.svg %}
</div>

- 대안: `@BatchSize(100)`
- 효과: 지연 로딩 유지, N번 나가던 쿼리를 IN 절 배치 조회로 통합

```java
@BatchSize(size = 100)
private List<Lca> lcaList;
```

- 다른 조회 경로에서도 동일 판단

- 임계 경로 `cfResults` → fetch join
- 두 번째 컬렉션 `lciaCfMonthlyMetaList` → `@BatchSize(100)`
- 둘 다 fetch join 시 역시 `MultipleBagFetchException`
- 직전 커밋에 월별 메타를 fetch join으로 시도했다 되돌린 흔적 잔존

- 이 사례의 선택: **두 bag 중 하나만 fetch join + 나머지 @BatchSize**. 컬렉션 개수만으로 항상 같은 처방을 정할 수는 없다

## (b) 루프 안의 집계 쿼리 — 집합을 넓혀 1회 호출

- 최대 효과 구간 — 커밋 2개에 걸친 작업

- 유형: 엔티티 연관관계 N+1 아님
- 실제 형태: **애플리케이션 코드가 루프를 돌며 집계 쿼리 반복 호출**
- 사업장 목록 API — 사업장마다 집계 쿼리 2개 호출. 사업장별 LCA 목록 조회 1개까지 더하면 사업장마다 3개
- 제품 목록 API — 제품마다 2개씩 호출

- 처방: 새 repository 메서드 신설이 아니라 **기존 IN 쿼리의 집합 확대**

- 전 사업장의 대상 id를 합집합으로 수집
- 쿼리는 1회씩만 실행
- 결과를 `groupingBy`로 사업장별 · 제품별 재분배

<div class="diagram" role="img" aria-label="루프 안 쿼리를 IN 집합으로 합치고 메모리에서 재분배하는 방식">
{% include diagrams/n1--in-widening.svg %}
</div>

| 경로 | 이전 | 이후 |
|---|---|---|
| 사업장 집계 전체 | 3N 쿼리 (집계 2N + 목록 N) | 첫 커밋 2 + N, 둘째 커밋까지 3 고정 |
| └ 그중 사업장 LCA 목록 | N 쿼리 | 1 |
| 제품 집계 | 2P 쿼리 | 2 고정 |

첫 커밋 메시지에는 "3N → ~3 고정" 이라고 적었지만, 그 커밋은 집계 두 개만 루프 밖으로 뺐다. 사업장별 LCA 목록 조회는 루프에 남아 있었고 같은 날 둘째 커밋에서 한 번으로 합쳤다. **줄었다고 적은 숫자는 루프 안에 남은 조회까지 세어 확인해야 한다.**

이름을 바꿔 새로 쓴 예시다. 사업장마다 부르던 집계를 id 목록으로 한 번 부른다.

```java
// 수정 전 — 사업장 수만큼 집계 쿼리가 나간다
for (Long siteId : siteIds) {
    result.put(siteId, emissionRepository.sumBySite(siteId));
}
```

```java
// 수정 후 — 한 번 조회하고 메모리에서 사업장별로 나눈다
@Query("""
    select new demo.SiteSum(e.siteId, e.type, sum(e.amount))
    from Emission e
    where e.siteId in :ids
    group by e.siteId, e.type
    """)
List<SiteSum> sumBySiteIds(@Param("ids") Collection<Long> ids);

Map<Long, List<SiteSum>> result = emissionRepository.sumBySiteIds(siteIds).stream()
    .collect(Collectors.groupingBy(SiteSum::siteId));
```

행이 없는 사업장은 `Map` 에 키가 없다. 꺼낼 때 `getOrDefault(siteId, List.of())` 를 쓴다. Spring Boot 3.5.6 과 H2 로 사업장 5개를 넣어 돌리니 SQL 이 5번에서 1번으로 줄었고 사업장별 결과는 같았다.

### 결과가 변하지 않음을 논증하기

- 이 방식의 성격: "쿼리를 합치고 메모리에서 나눈다" → 합계 변동 가능성 확인 필요
- 근거 기록 위치: 커밋 메시지

- 행 단위 연산(변환 · 곱셈 · 나눗셈)은 개별 행에만 적용 → 집합을 넓혀도 각 행의 결과 동일
- **중간 반올림 없이 `BigDecimal.add`로 정확히 더하면** 수치상 결합법칙 · 교환법칙을 만족 → 묶는 순서가 달라도 합계 동일
- `MathContext`로 정밀도를 제한하거나 중간에 반올림하면 `BigDecimal`도 덧셈 순서에 따라 결과가 달라질 수 있음

이 성질이 없었다면 "쿼리 하나로 합치기"는 값이 미세하게 달라질 수 있는 변경이었다. 성능 최적화가 **결과 불변임을 논증할 수 있는 변경**인지 확인하는 건 리뷰어 입장에서 가장 알고 싶은 부분이라고 본다.

유지한 기존 동작:

- 빈 사업장 제외 규칙
- `TreeMap` 출력 정렬

## (c) 전체 로드 후 Java 합산 — SQL SUM

- (a)의 첫 케이스 커밋에 포함된 또 하나의 사례

- 증상: 기간별 총량 메서드가 해당 기간 행을 전부 엔티티로 로드 후 Java에서 합산
- 조치: `SUM` 집계 쿼리로 전환 (아래는 필드 이름을 바꾼 예시)
- null 처리: `ZERO`

```java
// 대상 행이 없으면 SUM 은 null 이라 coalesce 로 0 을 돌려준다
@Query("select coalesce(sum(e.amount), 0) from Emission e where e.usedOn between :from and :to")
BigDecimal sumAmount(@Param("from") LocalDate from, @Param("to") LocalDate to);
```

행이 늘어날수록 격차가 커지는 종류의 문제라, 지금 당장 느리지 않아도 고칠 가치가 있다.

## (d) DTO 매퍼가 유발한 N+1 — @EntityGraph 배치 조회

- 조금 다른 형태

- 위치: 사용자 목록 조회
- 증상: DTO 매퍼가 `rg.getRoleGroup().getName()`으로 LAZY 프록시를 **목록 사용자 수만큼** 접근
- 특이점: 서비스 계층 쿼리는 정상, 매퍼가 N+1 유발

조치:

- `@EntityGraph(roleGroup)` 적용한 조회 메서드 추가
- 서비스에서 `Map<Long, List<String>>`으로 일괄 배치 조회 후 매퍼에 주입
- 매퍼는 3인자 오버로드로 확장
- 기존 2인자 호출부는 위임으로 유지 → 호환성 보존

```java
// 매핑 행과 역할 그룹을 한 쿼리로 가져온다
@EntityGraph(attributePaths = "roleGroup")
List<UserRoleGroup> findWithRoleGroupByUserIdIn(Collection<Long> userIds);

Map<Long, List<String>> roleNames = repository.findWithRoleGroupByUserIdIn(userIds).stream()
    .collect(Collectors.groupingBy(
        m -> m.getUser().getId(),
        Collectors.mapping(m -> m.getRoleGroup().getName(), Collectors.toList())));
```

같은 예시 환경에서 사용자 5명과 서로 다른 역할 그룹 5개로 비교했다. `@EntityGraph` 없이 이름을 읽으면 SQL 6번, 붙이면 1번이었다.

## 곁들여 — dev 로깅 끄기

- (b)의 최대 효과 구간 커밋에 포함된 성능 수정 하나 추가

- 조치: dev 환경 P6Spy SQL 로깅 비활성화
- 이유: 요청당 10여 개 쿼리를 전부 문자열 포매팅해 로깅하는 고정 오버헤드
- 유지 대상: prod / stg / local

측정 환경 자체가 느리면 최적화 효과를 제대로 볼 수 없다. 성능 작업을 할 때 계측 도구가 오버헤드를 만들고 있지 않은지 먼저 확인할 필요가 있다.

## 남는 교훈

이 사례들에서 고른 처방:

| 증상 | 이 사례의 선택 |
|---|---|
| bag 2개 — 제품 목록 | 둘 다 지연 로딩으로 두고 `@BatchSize` |
| bag 2개 — 다른 조회 경로 | 1개 fetch join + 나머지 `@BatchSize` |
| 루프 안 집계 쿼리 반복 | IN 집합 확대 + groupingBy 재분배 |
| 전체 로드 후 Java 집계 | SQL 집계 함수 |
| DTO 매퍼의 프록시 접근 | @EntityGraph + Map 배치 주입 |

**페이징이 필요한 목록에는 컬렉션 fetch join 을 쓰지 않는다.** 조인으로 행이 불어나 DB 의 `LIMIT` 을 쓸 수 없고, Hibernate 는 전체를 읽은 뒤 메모리에서 자른다. 예시로 돌렸을 때도 `HHH90003004: firstResult/maxResults specified with collection fetch; applying in memory` 경고가 찍혔다. 이때는 부모만 페이징하고 컬렉션은 `@BatchSize` 로 가져온다.

N+1은 원인이 여러 갈래인데 증상이 같아서 하나의 처방으로 뭉뚱그리기 쉽다. 쿼리 로그를 보고 "N번 나간다"까지만 확인한 뒤 fetch join을 붙이면, `MultipleBagFetchException`을 만나거나 (b)처럼 애초에 엔티티 연관관계 문제가 아니어서 붙일 곳조차 없다.

**어디서 N이 발생하는지 — 연관 로딩인지, 애플리케이션 루프인지, DTO 매퍼인지 — 를 먼저 구분하는 게 처방보다 앞선다.**

<div class="diagram" role="img" aria-label="N 이 발생하는 세 갈래와 각각의 처방">
{% include diagrams/n1--where-n-happens.svg %}
</div>
