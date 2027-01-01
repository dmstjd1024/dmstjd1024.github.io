---
title:  "TanStack Query 에서 mutation 후 목록이 안 바뀐다"
subtitle: "invalidateQueries 를 불러도 refetchOnMount: false 인 비활성 쿼리는 다시 들어가도 갱신되지 않는다. 설정별로 돌려 본 결과와 공통 핸들러의 누락을 정리했다"
description: "invalidateQueries 를 불러도 refetchOnMount: false 인 비활성 쿼리는 다시 들어가도 갱신되지 않는다. 설정별로 돌려 본 결과와 공통 핸들러의 누락을 정리했다"
categories:
  - React
tags:
  - TanStack Query
  - 캐시 전략

date: 2026-05-07
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 먼저 볼 것: 그 쿼리의 staleTime 과 refetchOnMount

mutation 이 성공했는데 화면이 그대로면, 무효화 코드보다 **그 쿼리의 옵션**을 먼저 본다. 같은 `invalidateQueries` 도 옵션에 따라 결과가 다르다.

화면을 떠난(비활성) 쿼리의 서버 값을 바꾸고, 처리한 뒤 다시 들어갔을 때 보이는 값이다. `@tanstack/query-core` 5.109.0 으로 돌렸다.

| 쿼리 옵션 | 아무것도 안 함 | `invalidateQueries` | `refetchQueries` |
|---|---|---|---|
| 기본값 (`staleTime` 0) | 새 값 | 새 값 | 새 값 |
| `staleTime` 5분 | **옛 값** | 새 값 | 새 값 |
| `refetchOnMount: false` | **옛 값** | **옛 값** | 새 값 |
| 둘 다 | **옛 값** | **옛 값** | 새 값 |

- 기본값이면 무효화를 빼먹어도 다시 들어갈 때 갱신된다. [기본 동작 문서](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)대로 캐시를 곧바로 stale(낡음)로 보고, 새로 마운트될 때 다시 받기 때문이다
- `staleTime` 을 두면 무효화 누락이 드러난다. 시간이 지나기 전까지 옛 값이 나온다
- `refetchOnMount: false` 면 무효화를 제대로 불러도 다시 들어갈 때 받지 않는다. stale 표시만 남고, 창 포커스나 네트워크 재연결 같은 다른 계기가 있을 때까지 옛 값이 보인다

`invalidateQueries({ queryKey, refetchType: 'all' })` 도 비활성 쿼리까지 바로 받으므로 `refetchQueries` 열과 같은 결과가 나왔다.

증상에서 거꾸로 찾을 때는 이렇게 본다.

| 증상 | 의심할 것 | 고칠 곳 |
|---|---|---|
| 다시 들어가면 바뀐다 | 비활성 쿼리의 정상 동작 | 바로 바뀌어야 할 때만 `refetchType: 'all'` 이나 `refetchQueries` |
| 다시 들어가도 그대로인데, 몇 분 뒤에는 바뀐다 | `staleTime` 이 남았고 무효화가 그 쿼리에 닿지 않았다 | 쿼리 키, 핸들러의 조건 분기 |
| 다시 들어가도 그대로인데, 새로고침하거나 창을 벗어났다 돌아오면 바뀐다. 5분(`gcTime` 기본값) 넘게 떠났다 들어가도 바뀐다 | `refetchOnMount: false` | 그 옵션을 지우거나, 바로 다시 받게 한다 |

## 문제: mutation 후 목록이 즉시 안 바뀐다

관리자 포털과 사용자 포털 양쪽에서 반복된 QA 피드백이다.

- 증상 — 항목을 삭제하거나 생성했는데 목록이 그대로다. 대개 탭을 옮겼다 오거나 새로고침한 뒤에야 바뀌었다
- 전제 — mutation 성공 후 `invalidateQueries` 를 부르고 있었다

관리자 포털의 설정은 위 표에서 가장 나쁜 줄이었다. 전역 `staleTime` 이 5분이었고, 목록·상세 쿼리 여러 개에 `refetchOnMount: false` 가 붙어 있었다.

`invalidateQueries` 는 쿼리를 stale 로 표시한 뒤 상태에 따라 갈린다.

- **활성(active)** 쿼리 — 화면에 떠 있으면 바로 다시 받는다
- **비활성(inactive)** 쿼리 — 표시만 하고 끝난다. 다음에 마운트될 때 받는다. 단 `refetchOnMount: false` 면 그때도 받지 않는다

<div class="diagram" role="img" aria-label="활성 쿼리와 비활성 쿼리에서 invalidate 동작이 갈리는 구조">
{% include diagrams/invalidate--active-inactive.svg %}
</div>

탭 화면에서는 작업하는 탭과 결과를 볼 탭이 다르다. 결과를 볼 탭이 언마운트돼 있으면 그 쿼리는 비활성이다.

## 1차 수정: 목록은 refetchQueries 로 바꿨다

공통 핸들러의 목록 갱신을 바꿨다. 커밋 메시지에 적은 이유는 "staleTime/refetchOnMount 설정과 무관하게" 목록을 다시 받게 하려는 것이었다.

```diff
- queryClient.invalidateQueries({ queryKey: keys.lists() });
+ queryClient.refetchQueries({ queryKey: keys.lists() });
```

이건 트레이드오프다. 메서드 교체만이 해법도 아니다.

| 방법 | 얻는 것 | 치르는 것 |
|---|---|---|
| `refetchQueries` | `staleTime`(`'static'` 제외)·`refetchOnMount` 와 관계없이 지금 갱신된다 | 안 보는 목록까지 요청한다 |
| `refetchOnMount: false` 를 지운다 | `invalidateQueries` 만으로 충분해진다 | 쿼리마다 옵션을 붙인 이유를 확인해야 한다 |

목록 규모가 작았고 QA 중이라 첫 번째를 골랐다. 지금 새로 짠다면 두 번째부터 본다. 재요청을 줄이려는 목적이면 `staleTime` 으로 충분하고, `staleTime` 은 무효화를 막지 않는다(`'static'` 은 예외다). [QueryClient 문서](https://tanstack.com/query/latest/docs/framework/react/reference/QueryClient)에 따르면 `refetchQueries` 도 `enabled: false` 쿼리와 `staleTime: 'static'` 쿼리는 다시 받지 않는다. 돌려 보니 이 제외는 화면에 떠 있는 쿼리에만 적용됐다. 한 번 받은 적이 있는 비활성 쿼리는 두 옵션이 있어도 다시 받는다.

## 2차 수정: 상세는 핸들러의 조건 분기 때문에 건너뛰고 있었다

목록을 고친 뒤에도 상세 화면에는 수정 전 데이터가 남았다. mutation 훅들은 공통 팩토리 `createSuccessHandler` 로 `onSuccess` 를 만들었고, 그 안에 이런 분기가 있었다.

```ts
if (keys.lists) {
  queryClient.refetchQueries({ queryKey: keys.lists() });
}
if (keys.detail && data?.id) {
  queryClient.refetchQueries({ queryKey: keys.detail(data.id) });
}
```

이 프로젝트의 mutation 응답에는 성공 여부와 메시지만 있고 리소스의 id 가 없었다. `data?.id` 가 `undefined` 라 상세 갱신이 **에러도 경고도 없이 건너뛰어졌다.** 전역 `staleTime` 이 5분이라 다시 들어가도 옛 값이 나온다. 위 표의 "아무것도 안 함" 열이다.

수정은 id 에 기대지 않고 상세 전체를 가리키는 상위 키를 쓰는 것이다.

```diff
- if (keys.detail && data?.id) {
-   queryClient.refetchQueries({ queryKey: keys.detail(data.id) });
+ if (keys.details) {
+   queryClient.invalidateQueries({ queryKey: keys.details() });
  }
```

상세에 `refetch` 대신 `invalidate` 를 쓴 이유는 요청 수다. 캐시에 남은 상세를 전부 다시 받을 필요는 없고, 떠 있는 상세만 바로 받고 나머지는 열어볼 때 받으면 된다.

**다만 이 수정에는 빈틈이 남는다.** 수정할 때 떠 있던 상세는 바로 갱신된다. 하지만 `refetchOnMount: false` 가 붙은 상세가 비활성이었다면, 표의 셋째 줄처럼 다시 열어도 옛 값이 나온다. 글을 고치며 돌려 보고 알았다. 상세를 이 방식으로 무효화하려면 그 옵션도 같이 지워야 한다.

## 팩토리로 감싼 코드는 아무도 안 본다

같은 커밋에서 mutation 훅들을 훑다가 나온 것들:

- `useSignUp` — `onSuccess`가 사실상 비어 있음. 주석 처리된 죽은 코드 여덟 줄만 있고 실행 문장 0개
- `useCreateNotification` — `onSuccess`와 `onError` 자체가 부재. `mutationFn`만 있는 훅
- `useRefreshToken` — 토큰 저장 로직이 통째로 주석 처리. 갱신에 성공해도 새 토큰을 아무 데도 저장 안 함
- `useUpdateMenuGroup` — `onSuccess`만 있고 `onError` 없음

공통점:

- 겉보기 — 다른 훅들과 동일한 모양
- 파일 구성 — `useMutation({ mutationFn, onSuccess: createSuccessHandler(...) })` 패턴이 열 몇 개 나열
- 결과 — 그중 하나만 `onSuccess`가 없다는 걸 눈으로 잡아내기 어려움
- 리뷰에서도 안 걸리는 이유 — 팩토리로 감싸면 각 훅의 실제 동작이 호출부에 안 보임

`data?.id` 조건도 동일 문제.

- 팩토리 내부 조건부 분기 → 각 호출부에서 참/거짓 판별 불가
- 실패해도 무음

**공통화는 중복을 줄이지만 동시에 실패를 안 보이게 만든다.**

## 안티패턴 하나

1차 수정 다음 날에는 탭 전환 갱신을 화면 쪽에서도 풀었다. 탭 값이 바뀔 때 `useEffect` 로 `refetch()` 를 부르는 코드를 다섯 개 페이지에 복사했다.

```tsx
useEffect(() => {
  if (value === "codeGroup") refetchCodeGroupList();
  if (value === "code") refetchCodeList();
}, [value]);
```

- 당장의 동작 — 정상
- 책임 이동 — 캐시 갱신이 mutation 쪽에서 화면 쪽으로 이전
- 확산 비용 — 탭이 있는 페이지마다 이 블록 복사
- 새 탭 추가 시 — `if`가 증가, 빠뜨리면 그 탭만 갱신 누락

무효화의 올바른 위치 — 데이터를 바꾼 쪽

## 남는 교훈

- 갱신이 안 될 때는 무효화 호출보다 쿼리 옵션을 먼저 본다. `staleTime` 은 누락을 드러내고, `refetchOnMount: false` 는 무효화를 제대로 불러도 다시 들어갈 때 받지 않게 한다
- 비활성 쿼리를 지금 받을지 열 때 받을지는 화면 구조와 데이터 크기로 정한다. 탭이 많고 목록이 작으면 지금 받는 쪽이 간단하다
- **공통 핸들러 안의 조건 분기는 거짓일 때 아무 흔적도 남기지 않는다.** 팩토리에는 항상 실행되는 것만 두고, 분기가 필요하면 팩토리를 둘로 나눈다
