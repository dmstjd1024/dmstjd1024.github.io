---
title:  "RTK Query 요청 흐름을 개선하고 캐시 갱신 누락을 찾았다"
subtitle: "lazy 훅과 effect 로 이어지던 요청을 skip 과 렌더 파생값으로 평탄화했다. 다른 탭에서는 캐시를 120초로 늘리면서, 갱신 경로가 없어 다시 열 때 재요청을 함께 넣었다"
description: "lazy 훅과 effect 로 이어지던 요청을 skip 과 렌더 파생값으로 평탄화했다. 다른 탭에서는 캐시를 120초로 늘리면서, 갱신 경로가 없어 다시 열 때 재요청을 함께 넣었다"
categories:
  - React
tags:
  - 캐시 전략
  - 상태 관리
  - 렌더링 최적화
  - React Hooks

date: 2026-06-12
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 문제

제품별 LCA(전과정평가, 제품의 환경영향 계산) 결과를 보여 주는 대시보드 탭이다. 탭 하나를 여는 데 요청이 직렬로 연결됐다.

```
summary 조회
  → 첫 제품이나 첫 LCA 결과 자동 선택
    → 그 대상의 상세 데이터 호출
```

- 각 단계가 앞 단계의 응답을 기다린 뒤에야 시작 — 전형적인 워터폴

<div class="diagram" role="img" aria-label="요청이 직렬로 이어지는 워터폴 구조">
{% include diagrams/rtk--waterfall.svg %}
</div>

## 원인: lazy 훅 + useEffect 체인

```tsx
const { data: gwpData, isSuccess } = useGetGwpByProductsQuery({});
const [getGwpByProductIoByProductId] = useLazyGetGwpByProductIoByProductIdQuery();

const [selectedItem, setSelectedItem] = useState<any>(null);
const [instIOList, setInstIOList] = useState<any[]>([]);

useEffect(() => {
  if (isSuccess && gwpData?.data?.length > 0) {
    setSelectedItem(gwpData.data[0]);
  }
}, [gwpData?.data, isSuccess]);

useEffect(() => {
  if (selectedItem?.id) {
    (async () => {
      const res = await getGwpByProductIoByProductId({ productId: selectedItem.id });
      if (res.isSuccess) {
        setInstIOList(res.data?.data?.gwpIoTypeList ?? []);
      }
    })();
  }
}, [selectedItem]);
```

문제는 두 개다.

첫째, **effect가 상태를 거쳐 다음 effect를 깨우는 구조** — 렌더 사이클이 한 번씩 더 삽입:

- `gwpData` 도착 → 렌더 → effect 1 → `setSelectedItem` → 렌더 → effect 2 → 요청
- 요청 순서가 뒤인 건 불가피, 그 사이 불필요한 렌더 왕복이 문제

둘째, `selectedItem`과 `instIOList`가 **서버 상태의 복사본**:

- 원본 변경 시 복사본이 stale해질 창 발생

## 어떻게 고쳤나

- 방향: lazy 훅과 effect 체인을 일반 query + `skip` + 렌더 파생값으로 평탄화

```tsx
const { data: gwpData } = useGetGwpByProductsQuery({});
const [selectedId, setSelectedId] = useState<number | null>(null);

const products = useMemo(() => gwpData?.data ?? [], [gwpData?.data]);
// 고른 제품이 지금 목록에 없으면 첫 제품으로 돌아간다
const selectedItem = useMemo(
  () => products.find((p: any) => p.id === selectedId) ?? products[0] ?? null,
  [products, selectedId],
);
const activeId = selectedItem?.id ?? null;

// currentData 는 지금 넘긴 productId 의 결과만 담는다. 아래에서 data 와 비교한다
const { currentData: ioRes, isFetching } = useGetGwpByProductIoByProductIdQuery(
  { productId: activeId as number },
  { skip: activeId == null },
);
const instIOList = useMemo<any[]>(() => ioRes?.data?.gwpIoTypeList ?? [], [ioRes]);
```

- 핵심 — `selectedItem` 을 목록에서 찾고, `activeId` 는 거기서 꺼낸다
- "사용자가 고른 게 목록에 있으면 그것, 없으면 첫 번째"를 effect 동기화 대신 렌더 시점 계산으로 대체
- 효과 — `selectedItem`을 상태로 보유할 이유 소멸. 두 번째 요청은 `skip`이 풀리는 순간 RTK Query가 자동 발사

단계마다 바뀐 것과 남은 것을 나누면 이렇다.

| 단계 | 이전 | 이후 |
|---|---|---|
| summary 조회 | 요청 | 그대로 |
| 첫 제품 자동 선택 | effect → `setSelectedItem` → 렌더 | 같은 렌더에서 `selectedItem` 계산 |
| 다른 카드의 첫 LCA 선택 | effect 로 첫 값을 넣음 | effect 가 남았다 |
| 고른 LCA 의 첫 영향 지표 선택 | 응답을 받은 뒤 `setSelectedItem` | 같은 렌더에서 계산 |
| 상세 데이터 호출 | effect 안에서 lazy 호출 → `setInstIOList` → 렌더 | `skip` 이 풀리면 호출. 제품 ID 를 기다리는 것은 그대로 |

**위 코드에서 줄어든 것은 요청 수가 아니라 요청 사이에 낀 렌더 왕복이다.** 요청은 여전히 순서대로 나간다. 다른 카드에서는 상세 목록 호출의 `skip` 에 "차트를 그리지 않는 화면이면 부르지 않는다"는 조건(`!hasChart`)을 렌더 시점에 바로 넣었다. 전후의 렌더 횟수나 시간은 재지 않았다. 요청까지 줄이려면 서버가 summary 응답에 첫 제품의 상세를 함께 넣어야 한다.

### data 대신 currentData 를 쓴다

내가 처음 옮긴 코드는 `data: ioRes` 였다. 이러면 어긋남이 하나 남는다. [RTK Query 문서](https://redux-toolkit.js.org/rtk-query/usage/queries)에 따르면 둘은 이렇게 다르다.

| 값 | 인자가 바뀌고 새 응답이 오기 전 (새 인자의 캐시가 없을 때) | 맞는 화면 |
|---|---|---|
| `data` | **이전 인자의 결과**를 유지한다 | 페이지 넘김처럼 이전 목록을 흐리게 두고 싶을 때 |
| `currentData` | `undefined` | 제목과 내용의 대상이 반드시 같아야 할 때 |

제품을 바꾸면 `selectedItem` 은 바로 새 제품이 되는데 `data` 는 이전 제품의 목록이다. 새 이름 아래에 옛 목록이 잠깐 보인다. 위 코드는 글을 고치며 `currentData` 로 바꾼 것이고, 실제 화면 코드에 반영한 기록은 없다. `activeId` 를 구하는 순서도 이때 바꿨다. 처음 코드의 `selectedId ?? products[0]?.id` 는 고른 제품이 목록에서 사라져도 옛 ID 를 유지해, 이름은 비고 옛 상세만 남는다. `isFetching` 이 참이고 `ioRes` 가 없으면 로딩 표시를 보이면 된다.

이관할 때 틀리기 쉬운 곳:

- **lazy trigger의 반환 객체와 훅에서 꺼낸 `data`는 한 겹 차이가 난다**
- lazy — `res.data.data`로 한 겹 더 진입
- 일반 훅 — 훅 결과에서 꺼낸 `data`가 API 응답 본문이므로 `data.data`
- 응답 본문 모양은 동일하다. 위의 `ioRes`는 이미 훅 결과에서 `currentData`를 꺼낸 값이라 `ioRes.data`로 접근한다. lazy trigger에서 `.unwrap()`을 쓰면 같은 응답 본문을 직접 받을 수 있다.

- 그대로 옮길 시 — 조용히 `undefined` → 차트가 빈 채로 렌더

## 배출량 탭: 캐시를 늘리기 전에 갱신 경로를 확인했다

여기부터는 다른 화면이다. 같은 날 온실가스 배출량 탭의 API 슬라이스(엔드포인트 묶음)도 고쳤다. 위 LCA 탭의 슬라이스에는 이 설정이 없다.

- 이전 — `keepUnusedDataFor: 0`. 탭을 떠나면 캐시가 사라져 재진입마다 처음부터 다시 받음
- 변경 — **0 → 120초**. 재진입 시 즉시 표시

그런데 이 값만 늘리면 **저장 후 재진입했을 때 옛날 데이터가 보일 수 있다.**

- 원인 — 이 슬라이스는 조회용 캐시 태그를 정의만 해놓고, **이 태그를 invalidate하는 mutation이 하나도 없음**
- 배경 — 데이터를 바꾸는 저장 로직이 다른 API 슬라이스에 존재해 태그 미연결
- 0초일 때는 재진입마다 재요청하므로 이 빈틈이 보이지 않음

선택지:

1. 저장이 그 태그를 invalidate하도록 배선. `invalidatesTags` 는 [같은 API 슬라이스 안에서만 작동](https://redux-toolkit.js.org/rtk-query/api/createApi)하므로, 저장 성공 뒤 조회 슬라이스의 `dispatch(조회Api.util.invalidateTags([...]))` 를 부르거나 두 슬라이스를 합쳐야 함
2. 마운트 시 재요청에 의존

- 1번이 정석. 다만 저장 경로가 여러 슬라이스에 분산돼 배선 누락 위험이 큼
- 2번의 이득은 캐시 데이터를 즉시 보여주면서 최신 데이터를 다시 받는 것. 재마운트 시 네트워크 요청을 없애는 방법은 아님
- 조치 — 같은 변경에서 관련 훅 4개(`by-scope`, `by-month`, `by-branch`, `scope3`)에 `refetchOnMountOrArgChange: true`
- `refetchOnFocus`는 비활성 — 창 전환할 때마다 쏘는 건 과함

- 성격 — 절충안
- 잔존 부채: 태그 배선 부재 자체는 그대로
- 재검토 시점: 저장 경로가 늘어날 때

## 부수 작업: 차트 memo와 빠진 의존성

- 컴포넌트 3개에 `React.memo` 적용
- 전량 적용이 아니라 **부모가 넘기는 props가 안정적인 쪽만** 선별
- 이유 — props가 매 렌더 새로 생성되는 컴포넌트에 memo를 걸면 비교 비용만 증가

한 차트는 `options` 를 만드는 `useMemo` 의 의존성에 `barData` 가 빠져 있었다. 이러면 `barData` 만 바뀌었을 때 막대가 옛값에 머문다. memo 를 붙이는 변경에서 함께 채웠다. 실제 화면에서 옛 막대를 봤다는 기록은 없다.

## 남는 교훈

하나는 **effect로 상태를 미러링하는 코드는 대부분 렌더 파생값으로 바꿀 수 있다는 것**이다.

- 사례: `selectedItem` 상태 + effect 동기화 → 목록과 `selectedId` 로 렌더할 때 계산
- 줄어든 것: effect·상태를 거치는 렌더 왕복과 복사본의 desync 위험 (목록은 `currentData` 로 읽을 때). 제품 ID를 먼저 받아야 하는 데이터 의존성은 남음

다른 하나는 **캐시나 memo 를 켜기 전에 갱신 경로부터 확인한다는 것**이다.

- 캐시 — 이 데이터를 바꾸는 저장이 어떤 태그를 invalidate 하는지 찾는다. 없으면 배선하거나 마운트 때 재요청한다
- `useMemo` — 안에서 읽는 값이 의존성에 다 있는지 본다
