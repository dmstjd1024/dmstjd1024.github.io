---
title:  "토큰 만료 시 Zustand 인증 상태 초기화와 로그인 렌더 가드 수정"
subtitle: "토큰이 만료된 뒤에도 persist로 저장한 isAuthenticated가 true로 남아 로그인 화면이 로딩 상태에 머물렀다"
description: "토큰이 만료된 뒤에도 persist로 저장한 isAuthenticated가 true로 남아 로그인 화면이 로딩 상태에 머물렀다"
categories:
  - React
tags:
  - 상태 관리
  - 세션 관리

date: 2026-05-09
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 문제: 로그인 페이지가 "로딩 중..."에서 안 넘어간다

사용자 포털 버그 리포트

- 한동안 안 쓰다가 다시 진입하면 로그인 화면이 "로딩 중..."만 표시한 채 정지
- 폼 미표시 → 로그인 경로 없음
- localStorage 비우면 정상 복귀

localStorage를 비워야 풀린다 → 원인은 지속된 상태

## 원인: persist된 인증 상태와 토큰 수명이 어긋난다

- 인증 저장 방식 — Zustand `persist` 미들웨어로 localStorage 저장
- 저장 대상에 `isAuthenticated` 불리언 포함
- 토큰의 실제 만료와 이 불리언은 무연결 → 토큰이 만료돼도 `isAuthenticated`는 계속 `true`

<div class="diagram" role="img" aria-label="저장된 인증 플래그와 실제 토큰 만료가 연결되어 있지 않은 구조">
{% include diagrams/persist--stale-flag.svg %}
</div>

이 어긋남의 정리 담당 — 앱 부팅 시 도는 `checkAuth()`. 그 코드는 아래와 같음

```ts
// 토큰 유효성 검사
if (!isTokenValid(token)) {
  // 토큰이 만료되었고 리프레시 토큰이 있으면 갱신 시도
  if (refreshToken) {
    await get().refreshAuth();
  } else {
    // 리프레시 토큰도 없으면 로그아웃
    get().logout();
  }
  set({ isLoading: false });
  return;
}
```

- 논리 자체는 자연스러움 — 만료 시 리프레시 시도, 리프레시 토큰 없으면 로그아웃
- 실제 문제 — `refreshAuth()`가 아무것도 갱신하지 않는 껍데기
- 구조상 이 시스템은 토큰 갱신을 서버 필터에 위임 → 클라이언트 `refreshAuth()`는 이름만 남고 stale 인증 상태 미정리

결과적으로 이 경로를 타면 `isAuthenticated: true`가 그대로 살아남는다. 만료된 토큰과 참인 인증 플래그가 공존하는 상태로 앱이 부팅된다.

그리고 `LoginForm`의 렌더 가드가 여기서 막힘

```tsx
if (isAnyLoading || userLoading || isAuthenticated) {
  return <div className="p-4 text-white">로딩 중...</div>;
}
```

세 조건 중 두 개가 문제

- `isAuthenticated` — `true`. persist된 stale 값 그대로
- `userLoading` — `true`. `useUser` 쿼리가 만료 토큰으로 사용자 정보를 요청하고 실패한 뒤 재시도 중이라 계속 로딩

재시도가 끝나 `userLoading`이 내려가더라도 `isAuthenticated`가 참으로 남으면 가드는 풀리지 않는다. 당시에는 리다이렉트도 일어나지 않아 로그인 폼으로 돌아갈 경로가 없었다.

## 어떻게 고쳤나

수정 지점 두 군데

### 1. 클라이언트 만료 판정이면 즉시 로그아웃

```ts
if (!isTokenValid(token)) {
  // 클라이언트 측 토큰 만료 → 즉시 로그아웃하여 stale 인증 상태 제거
  // (refreshAuth는 실제 갱신 없이 서버 필터에 위임하므로 여기서 정리)
  get().logout();
  set({ isLoading: false });
  return;
}
```

- 분기 제거
- 클라이언트가 토큰 만료 확인 시 `refreshToken` 유무와 무관하게 로그아웃

`refreshAuth()`가 상태를 정리하지 않는 이상 — 그쪽으로 보내는 건 정리 없이 통과시키는 것과 동일

이 수정에는 대가가 있다. 앱이 켜질 때 `checkAuth()` 가 서버 요청보다 먼저 로그아웃시키므로, 리프레시 토큰이 아직 유효해도 서버 필터가 토큰을 갱신할 기회가 없다. **액세스 토큰이 만료된 뒤 다시 들어온 사용자는 로그인을 한 번 더 해야 한다.**

| 선택지 | 만료 후 재진입 | 필요한 것 |
|---|---|---|
| 이번 수정 — 만료면 로그아웃 | 다시 로그인 | 없음 |
| 갱신을 실제로 시도 | 성공하면 로그인 유지, 실패하면 로그아웃 | 새 토큰을 돌려주는 요청, 동시에 여러 번 갱신하지 않게 막는 처리 |

로그인 화면에 갇히는 문제를 먼저 끊으려면 위쪽으로 충분하다. 액세스 토큰 수명이 짧아 재로그인이 잦다면 아래쪽을 구현해야 한다. 어느 쪽이든 실패하면 반드시 로그아웃으로 끝나야 같은 교착이 생기지 않는다.

### 2. 렌더 가드에서 리다이렉트 책임 분리

```tsx
// userLoading(useUser 재시도 대기)은 로그인 폼 표시를 막지 않음
// isAuthenticated는 useEffect에서 리다이렉트 처리하므로 여기서는 제외
if (isAnyLoading) {
  return <div className="p-4 text-white">로딩 중...</div>;
}
```

- 잔존 조건은 `isAnyLoading` 하나
- 정의 — `isLoading || loginMutation.isPending`. 앱을 켤 때의 인증 확인이나 방금 누른 로그인 요청이 진행 중일 때 참. 둘 다 끝나는 시점이 정해져 있다
- `isAuthenticated` 제외 — 이미 인증된 사용자를 로그인 페이지에서 내보내는 건 `useEffect` 리다이렉트의 역할

같은 상태를 렌더 가드에서도 처리 시 — 책임이 둘로 분산

## 이 화면은 왜 실패 후 로딩에 머물렀나

이 화면에서는 두 책임을 함께 둔 결과 실패 시 로그인 폼으로 돌아갈 경로가 없었다. 렌더 가드와 리다이렉트를 함께 쓰는 모든 구현이 교착되는 것은 아니다.

- `useEffect` 리다이렉트와 렌더 가드는 실행 순서가 다름 — 렌더가 먼저, 이펙트가 나중
- `isAuthenticated`가 참 → 렌더 가드가 로딩 화면 반환 → 그 렌더에서는 아무것도 안 보이고 이펙트가 리다이렉트 시작
- 정상 경로에서는 한 프레임이라 무감지

문제 상황 — `isAuthenticated`가 참인데 리다이렉트가 미실행 또는 실패

- 화면에 남는 것 — 렌더 가드가 반환한 로딩 화면뿐
- 그 화면의 구성 — 상태를 바꿀 수 있는 요소 전무

사용자에게는 탈출구가 없다.

`userLoading`도 같은 함정

- 쿼리 실패 후 재시도 대기 중인 `isLoading` — 사용자 행위와 무관하게 길어질 수 있음
- 인증이 깨진 상황에서도 재시도는 설정에 따라 종료된다. 영구 차단의 핵심은 정리되지 않은 `isAuthenticated`
- 이 화면의 기준 — 사용자 조회가 실패해도 로그인 폼으로 돌아갈 경로를 둠

| 조건 | 해제 조건 | 이 화면의 처리 |
|---|---|---|
| `loginMutation.isPending` | 로그인 요청 종료 | 요청 중 로딩 표시 |
| `userLoading` (재시도 포함) | 요청·재시도 설정에 따름 | 실패 후 폼 복귀 경로 필요 |
| `isAuthenticated` | 인증 상태 정리 | 로딩 가드에서 제외, 리다이렉트가 담당 |

## 남는 교훈

`persist`는 편하지만, 지속되는 값 중에 **외부 수명에 묶인 것**이 있으면 위험하다.

- `isAuthenticated`의 정체 — 토큰 수명에 종속된 파생값인데 원본과 별도 저장
- 원본 만료 시 — 사본은 그대로
- 예방책 — persist 대상에서 제외하고 토큰에서 매번 계산

이번 수정 두 군데에는 이 예방책이 들어 있지 않다. 적용한다면 아래 모양이다. Zustand 5 에서 저장 내용과 만료 판정만 따로 돌려 본 설명용 예시다.

```ts
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      refreshToken: null,
      logout: () => set({ token: null, refreshToken: null }),
    }),
    {
      name: "auth",
      // 토큰만 저장한다. isAuthenticated 는 상태에도 저장소에도 두지 않는다
      partialize: (s) => ({ token: s.token, refreshToken: s.refreshToken }),
    },
  ),
);

// 필요할 때마다 토큰에서 계산한다
export const useIsAuthenticated = () => useAuthStore((s) => isTokenValid(s.token));
```

만료된 토큰이 저장소에 남아 있어도 `isTokenValid` 가 거짓을 돌려주므로 "로그인됨"으로 보이지 않는다. 다만 시간이 지났다고 화면이 저절로 다시 그려지지는 않는다. 켜 둔 채 만료되는 경우는 401 응답에서 따로 처리한다.

이 화면에서는 리다이렉트가 처리할 인증 상태를 로딩 가드에서 제외했다.

- 이유 — 리다이렉트가 안 도는 순간 그 렌더 가드가 사용자를 가둠
