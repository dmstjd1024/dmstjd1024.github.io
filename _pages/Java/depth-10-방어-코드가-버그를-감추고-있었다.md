---
title:  "자바 조직 트리 조회의 순환 감지와 깊이 제한 분리"
subtitle: "depth < 10 으로 멈추는 루프는 조상 12개 중 2개를 조용히 버렸다. 순환·깊이 초과·없는 부모를 구분해 돌려주는 자바 코드와 다섯 경우의 실행 결과를 정리했다"
description: "depth < 10 으로 멈추는 루프는 조상 12개 중 2개를 조용히 버렸다. 순환·깊이 초과·없는 부모를 구분해 돌려주는 자바 코드와 다섯 경우의 실행 결과를 정리했다"
categories:
  - Java
tags:
  - 예외 처리
  - 로깅·모니터링

date: 2026-03-25
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/java_thumbnail.png"
---
## 한 줄로

부모를 따라 올라가는 루프에 `depth < 10` 같은 제한만 두면, 잘린 목록과 정상 목록을 호출한 쪽이 구분할 수 없다. **순환은 방문한 ID 로 감지하고, 깊이 제한은 따로 두고, 어떻게 끝났는지를 결과에 함께 담는다.**

조직 트리에서 조상 조직 ID 를 모으는 코드가 이런 모양이었다.

```java
while (currentId != null && depth < 10) {
    ancestorIds.add(0, currentId);
    OrganizationDto parent = organizationDao.selectOrganizationById(currentId);
    if (parent == null) break;
    currentId = parent.getParentOrgId();
    depth++;
}
```

순환 참조가 있어도 무한히 돌지 않는다. 대신 10개를 모으면 아무 말 없이 멈춘다. 예외도 로그도 없고 반환값은 평범한 `List<Long>` 이다.

<div class="diagram" role="img" aria-label="깊이 제한이 문제를 감지하지 않고 조용히 잘라내는 구조">
{% include diagrams/depth10--concealment.svg %}
</div>

## 어떻게 끝났는지를 함께 돌려준다

숫자 10 하나가 서로 다른 두 질문에 답하고 있었다.

- **순환이 있는가** — 데이터가 망가진 것이다. 고쳐야 한다
- **얼마나 깊을 수 있는가** — 정상 범위의 문제다. 조직이 12단계인 것은 버그가 아니다

둘을 나누고 끝난 이유를 결과에 담으면 이렇게 된다. DAO 대신 `Map` 을 쓴 예시이고, JDK 16 이상에서 그대로 돌아간다.

```java
static final int MAX_DEPTH = 50;

enum End { ROOT, CYCLE, TOO_DEEP, MISSING_PARENT }

record Ancestors(List<Long> ids, End end) {
    List<Long> requireComplete() {
        if (end != End.ROOT) throw new IllegalStateException("조상 목록이 완전하지 않다: " + end);
        return ids;
    }
}

// parentOf: 조직 ID → 부모 ID. 루트의 부모는 null
static Ancestors find(Map<Long, Long> parentOf, long orgId) {
    if (!parentOf.containsKey(orgId)) throw new IllegalArgumentException("없는 조직: " + orgId);
    LinkedList<Long> ids = new LinkedList<>();
    Set<Long> visited = new HashSet<>(Set.of(orgId));   // 시작 조직도 넣어야 자기에게 돌아오는 순환을 바로 잡는다
    Long cur = parentOf.get(orgId);
    while (cur != null) {
        if (!visited.add(cur)) return new Ancestors(ids, End.CYCLE);
        if (!parentOf.containsKey(cur)) return new Ancestors(ids, End.MISSING_PARENT);
        if (ids.size() == MAX_DEPTH) return new Ancestors(ids, End.TOO_DEEP);
        ids.addFirst(cur);
        cur = parentOf.get(cur);
    }
    return new Ancestors(ids, End.ROOT);
}
```

`Set.add()` 는 이미 있는 값이면 `false` 를 돌려준다. 그것이 곧 방문했던 조직으로 되돌아왔다는 뜻이다. 첫 줄은 없는 조직 ID 를 루트 조직으로 착각하지 않게 한다. `Map.get()` 은 둘 다 `null` 을 돌려준다.

### 다섯 경우를 돌려 본 결과

고치기 전 방식과 나란히 돌렸다. 조직 ID 는 루트가 1이고 아래로 갈수록 커진다.

| 경우 | `depth < 10` 이 돌려준 것 | 고친 뒤 |
|---|---|---|
| 조상 5개 | 1~5, 정상 | 5개, `ROOT` |
| 조상 12개 | 3~12. **루트 쪽 1·2가 빠짐** | 12개, `ROOT` |
| 조상 60개 | 51~60 | 50개, `TOO_DEEP` |
| 1과 2가 서로 부모 | 1과 2가 번갈아 열 번 | `CYCLE` |
| 부모 99가 존재하지 않음 | 99. 없는 조직이 조상으로 들어감 | 0개, `MISSING_PARENT` |

왼쪽 열은 다섯 경우 모두 정상처럼 보이는 목록이다. 이 목록으로 권한 범위를 계산하면 보여야 할 데이터가 안 보여도 원인을 찾을 단서가 없다. 무한루프는 요청이 끝나지 않으니 누군가 알아챈다. 조용히 틀린 답은 그렇지 않다.

## 호출하는 쪽에서 정한다

| 쓰는 곳 | 불완전한 목록을 받으면 |
|---|---|
| 권한 계산, 데이터 접근 범위 | `requireComplete()` 로 멈춘다. 잘린 목록으로 권한을 정하지 않는다 |
| 화면의 경로 표시 | 있는 만큼 보여 주고 불완전하다는 표시를 붙인다 |
| 어느 쪽이든 | `CYCLE` 과 `MISSING_PARENT` 는 조직 ID 와 함께 경고 로그를 남긴다. 고칠 데이터다 |

깊이 제한은 순환을 막는 역할에서 벗어났으므로 넉넉하게 잡아도 된다. 실제 조직의 최대 깊이보다 충분히 큰 값을 두고, 걸리면 이상 신호로 본다.

## 실제로 고친 범위

운영 코드에서는 `visited` 로 순환을 감지하고 깊이 제한을 50으로 분리했다. 두 경우의 경고 로그도 나눴다. 반환 타입은 `List<Long>` 그대로 두었다. 그래서 **로그를 보는 사람은 알 수 있지만 호출한 코드는 여전히 모른다.** 위의 `Ancestors` 는 이 부족한 점을 메우는 대안으로, 이 글을 고치며 새로 썼다.

이 루프에 들어갈 일도 줄였다. 원래 조상 목록은 `"/1/5/12"` 형태의 경로 컬럼에서 바로 얻고, 경로가 비어 있을 때만 부모를 따라 올라간다. 같은 커밋에서 비어 있던 경로를 채우는 마이그레이션을 함께 넣었다. 다시 비는 일이 없다고 보장할 수 없으므로 루프는 남겨 두었다.

조상 하나마다 조회가 한 번씩 나가는 것도 이 루프의 비용이다. DB 에서 한 번에 구할 수 있다면 재귀 CTE 를 쓰는 방법도 있다. PostgreSQL 14 이상은 [`CYCLE` 절](https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-CYCLE)로 순환을 감지한다.

## 정리

- 루프 한도를 보면 그 숫자가 비정상을 막는지, 정상 범위를 정하는지 묻는다. 둘 다라면 나눈다
- 중간에 멈춘 결과는 정상 결과와 구분되게 돌려준다
- 경계 바로 바깥의 입력으로 시험한다. 한도가 10이면 조상 12개짜리를 넣는다
