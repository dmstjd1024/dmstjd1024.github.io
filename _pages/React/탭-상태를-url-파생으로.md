---
title:  "URL에서 탭 상태를 직접 읽어 화면과 주소의 불일치 해결하기"
subtitle: "useState 초기값은 마운트 때 한 번만 쓰여 옛 탭 값이 새 주소를 덮어썼다. 탭 값을 searchParams 에서 바로 계산해 사이드 메뉴로 이동해도 탭이 안 바뀌던 문제를 고쳤다"
description: "useState 초기값은 마운트 때 한 번만 쓰여 옛 탭 값이 새 주소를 덮어썼다. 탭 값을 searchParams 에서 바로 계산해 사이드 메뉴로 이동해도 탭이 안 바뀌던 문제를 고쳤다"
categories:
  - React
tags:
  - 상태 관리
  - React Hooks
  - Next.js

date: 2026-04-19
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 문제: 사이드 메뉴로 이동하면 탭이 안 바뀐다

관리자 포털의 여러 목록 화면이 탭 보유

- 탭 상태 위치 — `?tab=` 쿼리 파라미터
- 그 덕에 되는 것 — 링크 공유, 새로고침
- 담당 훅 — `useTabQuery` 하나

QA에서 올라온 증상

- 사이드 메뉴 구성 — `?tab=code` 링크와 `?tab=codeGroup` 링크가 나란히 위치
- 한 화면에서 다른 탭 링크 클릭 시 — **화면의 탭이 그대로**

아래 코드를 따로 재현해 보면 주소도 새 탭으로 바뀌었다가 곧바로 이전 탭으로 되돌아온다

<div class="diagram" role="img" aria-label="옛 state 가 새 URL 을 덮어쓰는 양방향 동기화와 URL 에서 바로 계산하는 방식의 차이">
{% include diagrams/tab-url--derived-state.svg %}
</div>

## 원인: 양방향 동기화

기존 훅

```ts
export const useTabQuery = (initialValue: string) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();

  // URL에서 tab 파라미터를 읽어와서 초기값 설정
  const initialTabValue = useMemo(() => {
    return searchParams.get("tab") || initialValue;
  }, [searchParams, initialValue]);

  const [value, setValue] = useState(initialTabValue);

  // value가 변경될 때 URL 업데이트
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) {
      params.set("tab", value);
    } else {
      params.delete("tab");
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [value, router, pathname, searchParams]);

  return { pathname, value, setValue /* ... */ };
};
```

같은 정보의 저장 위치 둘 — URL의 `tab` 파라미터, `useState`의 `value`. 그리고 둘 사이를 두 방향으로 잇는 배선

- URL → state — `useState(initialTabValue)`의 초기값. **초기값의 사용 횟수는 딱 한 번**
- state → URL — `useEffect` 안의 `router.replace`

둘이 겹치면 **옛 state 가 새 URL 을 덮어쓴다**

1. 링크 클릭 — URL이 `?tab=codeGroup` 으로 바뀜
2. 리렌더 — `initialTabValue` 는 `codeGroup` 으로 재계산되지만, `useState` 는 두 번째 렌더부터 그 값을 무시. `value` 는 여전히 `code`
3. effect 재실행 — 의존성에 `searchParams` 가 있으므로 URL이 바뀌면 다시 돈다. 옛 `value` 로 `router.replace("?tab=code")` 호출
4. URL이 이전 탭으로 복귀 — 이제 URL과 `value` 가 같아 멈춤

Next.js App Router는 같은 페이지에서 쿼리만 바뀌면 컴포넌트를 다시 마운트하지 않는다. 그래서 2번에서 초기값이 다시 쓰일 기회가 없다.

위 훅을 Next.js 15.5.4 새 프로젝트에 옮겨 링크를 눌러 보면 effect 의 호출이 이렇게 찍힌다. 별도로 만든 재현이고 당시 화면의 로그가 아니다.

```text
replace tab=code (그때 URL: tab=code)        ← 첫 마운트
replace tab=code (그때 URL: tab=codeGroup)   ← 링크 클릭 직후. 옛 값으로 덮는다
replace tab=code (그때 URL: tab=code)        ← 되돌아온 뒤 멈춤
```

이 글의 처음 판에는 "URL은 바뀌는데 탭만 그대로이고 새로고침하면 맞는다"고 적었다. 위 코드로는 URL도 되돌아가므로 새로고침해도 이전 탭이 나온다. 재현 결과에 맞춰 고쳤다.

덤으로 딸린 위험 요소

- `useEffect` 의존성 배열 — `searchParams`와 `value`가 함께 포함
- 이펙트 본문 — `router.replace`로 `searchParams`를 변경
- 구조 — 이펙트가 자기 의존성을 갱신
- 현재 상태 — `replace`한 값이 현재 URL과 같으면 멈춤

애초에 무한 루프 위험을 자기 안에 안고 있는 배선

## 어떻게 고쳤나

동기화를 고치는 대신 동기화할 대상 자체를 제거 — `useState`, `useEffect`, `useMemo` 전부 삭제

```ts
"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";

export const useTabQuery = (initialValue: string) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();

  // value는 항상 URL에서 파생 — 사이드 메뉴 이동 시 즉시 반영됨
  const value = searchParams.get("tab") || initialValue;

  const setValue = (newValue: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (newValue) {
      params.set("tab", newValue);
    } else {
      params.delete("tab");
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return { pathname, value, setValue /* ... */ };
};
```

핵심은 한 줄

```ts
const value = searchParams.get("tab") || initialValue;
```

- 단일 진실 공급원 — URL
- `value`의 성격 — 렌더마다 URL에서 계산되는 순수 파생값
- `setValue`의 성격 — 상태를 바꾸는 setter가 아니라 URL을 바꾸는 **액션**
- 리렌더 발생 시점 — `searchParams`가 바뀔 때 React가 자동 처리

바뀐 부분을 나란히 놓으면 아래와 같음

| 항목 | before | after |
|---|---|---|
| 진실 공급원 | URL + useState (둘) | URL (하나) |
| URL → 화면 | 마운트 시 1회 | 매 렌더 |
| 화면 → URL | useEffect 부수효과 | setValue 직접 호출 |
| 훅 라인 수 | 32줄 | 25줄 |
| 무한 replace 위험 | 있음 | 구조적으로 없음 |

## 남는 교훈

`useState`에 담을 값과 담으면 안 되는 값의 기준 — **다른 곳에서 이미 관리되는 값이면 담지 않는다.**

- URL·props·서버 응답에서 계산 가능한 값을 state에 복사 시 — 원본과 사본을 맞추는 코드 발생
- 그 코드의 운명 — 언젠가 어긋남

증상만 보면 "URL 변화를 감지해 state를 갱신하는 useEffect 추가"가 자연스러운 수정처럼 보인다. 하지만 그 선택의 결과는 반대였다.

- 결과 — 배선 하나 추가
- 그때부터 — state → URL과 URL → state가 서로를 트리거하는 진짜 루프
- 판단 기준 — 동기화 코드를 추가하고 싶어지는 시점이 대체로 동기화 자체를 없앨 시점

useState/useEffect/useMemo를 셋 다 지웠는데 기능이 늘었다는 게 이 수정에서 제일 마음에 드는 부분이다.
