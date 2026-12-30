---
title:  "navigator.clipboard의 보안 컨텍스트와 복사 폴백"
subtitle: "HTTP 배포에서는 navigator.clipboard 가 undefined 다. HTTPS 에서도 쓰기가 거부될 수 있어, 두 경우를 모두 execCommand 폴백으로 넘긴다. 모달 안에서는 폴백도 실패해 textarea 를 붙이는 위치까지 정리했다"
description: "HTTP 배포에서는 navigator.clipboard 가 undefined 다. HTTPS 에서도 쓰기가 거부될 수 있어, 두 경우를 모두 execCommand 폴백으로 넘긴다. 모달 안에서는 폴백도 실패해 textarea 를 붙이는 위치까지 정리했다"

categories:
  - React
tags:
  - 예외 처리

date: 2026-04-20
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 복사해서 쓸 함수

```ts
export async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 권한·포커스 문제로 거부되면 아래 폴백으로 넘어간다
    }
  }
  execCommandCopy(text);
}

function execCommandCopy(text: string): void {
  const previous = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.left = "-999999px";
  textarea.style.top = "-999999px";
  // 모달 안의 버튼이면 모달 안에 붙인다. 밖에 붙이면 포커스 트랩이 포커스를 되가져간다
  const container =
    previous?.closest('[role="dialog"]') ??
    visibleDialog() ?? // 누른 버튼이 disabled 가 되면 포커스가 모달 바깥 틀로 옮겨 간다
    document.body;
  container.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    if (!document.execCommand("copy")) {
      throw new Error("execCommand('copy') failed");
    }
  } finally {
    textarea.remove();
    // 포커스를 가진 textarea 가 사라졌으니 누르던 버튼으로 돌려놓는다
    if (previous instanceof HTMLElement) previous.focus();
  }
}

// 닫힌 채 DOM 에 남은 모달은 빼고, 겹쳐 있으면 마지막 것을 고른다
function visibleDialog(): Element | undefined {
  return [...document.querySelectorAll('[role="dialog"]')]
    .filter((d) => d.checkVisibility({ visibilityProperty: true }))
    .at(-1);
}
```

- HTTP 주소 — `navigator.clipboard` 가 없으므로 바로 폴백으로 간다
- localhost·HTTPS — 표준 API 를 먼저 쓰고, 거부되면 폴백으로 간다
- 모달 안의 버튼 — textarea 를 모달 안에 붙인다. 이걸 빼면 HTTP 에서 폴백도 실패한다
- 둘 다 실패하면 throw 한다. 부르는 쪽은 `await` 하고 성공했을 때만 "복사되었습니다"를 띄운다

관리 화면에서 고친 커밋들을 합치고 Promise 를 돌려주게 정리한 형태라, 당시 코드와 글자까지 같지는 않다. 모달 처리와 포커스 복원은 아래 "모달 안에서만 폴백이 실패했다" 절에서 재현했다.

## 문제: 복사 버튼이 아무 반응이 없다

- 화면 — 관리 화면의 값 복사 버튼
- 로컬 — 정상 동작
- HTTP 배포 — 버튼을 눌러도 무반응, 에러 토스트도 없음

원인은 코드가 아니라 접속 주소에 있었다. `navigator.clipboard` 는 secure context(브라우저가 안전하다고 보는 접속. HTTPS 또는 localhost)에서만 노출된다. HTTP 에서는 속성 자체가 `undefined` 다. HTTPS 에서도 권한·포커스·사용자 동작 조건이 맞지 않으면 `writeText()` 가 거부될 수 있는데, 이건 별개의 원인이다([Clipboard 명세](https://www.w3.org/TR/clipboard-apis/#navigator-interface)).

원래 코드는 이랬다. 반환된 Promise 를 아무도 받지 않는다.

```ts
const copyToken = () => {
  navigator.clipboard.writeText(dashboardToken);
  showSnackbar({ message: "토큰이 복사되었습니다.", type: "success" });
};
```

같은 코드라도 두 경로에서 보이는 것이 다르다. Chromium 160 으로 따로 재현했다.

| 경로 | 화면 | 콘솔 |
|---|---|---|
| HTTP — `navigator.clipboard` 없음 | 아무 반응 없음. 스낵바 줄까지 가지 못한다 | `TypeError: Cannot read properties of undefined (reading 'writeText')` |
| localhost·HTTPS — 쓰기 거부 | 복사가 안 됐는데 "복사되었습니다"가 뜬다 | 처리되지 않은 rejection `Write permission denied.` |

배포 환경의 "무반응"은 첫 줄에 해당한다.

<div class="diagram" role="img" aria-label="secure context 여부에 따라 clipboard API 가 갈리는 구조">
{% include diagrams/clipboard--secure-context.svg %}
</div>

## 네 번에 나눠 고쳤다

| 순서 | 바꾼 것 | 남은 문제 |
|---|---|---|
| 1 | `async`/`await` 와 `try/catch` 로 실패를 스낵바에 띄웠다 | 여전히 복사되지 않는다 |
| 2 | `execCommand("copy")` 폴백을 넣었다. textarea 는 `opacity: 0` 으로 숨겼다 | 반환값을 보지 않아, 폴백이 실패해도 성공으로 뜬다 |
| 3 | 숨김을 화면 밖 좌표로 바꾸고 `focus()` 와 반환값 검사를 넣었다 | 모달 안의 버튼에서는 폴백이 실패한다 |
| 4 | textarea 를 열린 모달 안에 붙였다 | — |

`execCommand` 는 폐기 예정 API 다. secure context 를 요구하지 않아서, HTTP 환경을 지원하려고 고른 호환성 폴백이다. 예외를 던지지 않고 `false` 를 돌려주기 때문에 반환값 검사가 빠지면 1번에서 넣은 `try/catch` 도 소용이 없다.

## 모달 안에서만 폴백이 실패했다

3번 수정의 핵심 줄이다. 숨김 방식, 포커스, 반환값 검사를 한꺼번에 바꿨다.

```diff
  textarea.style.position = "fixed";
- textarea.style.opacity = "0";
+ textarea.style.left = "-999999px";
+ textarea.style.top = "-999999px";
  document.body.appendChild(textarea);
+ textarea.focus();
  textarea.select();
- document.execCommand("copy");
+ const result = document.execCommand("copy");
```

이때는 숨김 방식을 의심해 투명도를 좌표로 바꿨다. 그런데 원인은 숨김 방식이 아니라 **textarea 를 붙인 위치**였다. `execCommand("copy")` 는 지금 선택된 영역을 복사한다. 그런데 복사 버튼이 MUI `Dialog` 안에 있었고, 모달의 포커스 트랩(포커스가 모달 밖으로 나가면 되가져오는 기능)이 `body` 에 붙인 textarea 의 포커스를 바로 가져갔다. 4번 수정은 textarea 를 `[role="dialog"]` 안에 붙였고, 숨김은 다시 `opacity: 0` 으로 돌아갔다.

글을 고치며 위치와 숨김 방식을 따로 떼어 확인했다. MUI 9.6.0 의 `Dialog` 와 HTTP 주소, 헤드리스 Chrome 159 에서 버튼을 눌러, `execCommand` 를 부르는 순간의 포커스와 복사 가능 여부(`document.queryCommandEnabled("copy")`)를 봤다. 실제 클립보드에는 쓰지 않았다.

| 버튼 위치 | textarea 를 붙인 곳 | 숨김 | 그 순간의 포커스 | 복사 가능 |
|---|---|---|---|---|
| 일반 화면 | `body` | 화면 밖 좌표 | textarea | 예 |
| 일반 화면 | `body` | `opacity: 0` | textarea | 예 |
| 모달 안 | `body` | 화면 밖 좌표 | 모달 | **아니요** |
| 모달 안 | 모달 | 화면 밖 좌표 | textarea | 예 |
| 모달 안 | 모달 | `opacity: 0` | textarea | 예 |
| 모달 안, 누른 뒤 `disabled` | `closest` 로만 찾아 `body` | 화면 밖 좌표 | 모달 바깥 틀 | **아니요** |
| 모달 안, 누른 뒤 `disabled` | 보이는 모달을 다시 찾아 모달 | 화면 밖 좌표 | textarea | 예 |
| 일반 화면, 닫힌 모달이 DOM 에 남음 | 첫 번째 `role="dialog"` 인 닫힌 모달 | 화면 밖 좌표 | 누른 버튼 | **아니요** |
| 일반 화면, 닫힌 모달이 DOM 에 남음 | 보이는 모달이 없어 `body` | 화면 밖 좌표 | textarea | 예 |

`disabled` 두 줄은 누르자마자 버튼을 `disabled` 로 바꾸고 300ms 뒤에 복사한 경우다. 토큰을 받아 온 뒤 복사하는 화면이 이렇다. 포커스가 `role="dialog"` 보다 바깥 요소로 옮겨 가서, 조상만 찾는 `closest` 는 모달을 놓친다. 그래서 맨 위 함수는 문서에서 모달을 한 번 더 찾는다. 이때 `querySelector` 로 첫 번째를 고르면 마지막 두 줄의 차이가 난다. `keepMounted` 로 닫힌 모달이 DOM 에 남아 있으면 숨은 모달에 붙어 실패하므로 **보이는 모달만** 고른다.

투명도는 결과를 바꾸지 않았다. `display: none` 처럼 선택 자체를 막는 숨김만 피하면 된다.

같은 재현에서 하나가 더 나왔다. textarea 를 지우고 나면 포커스가 `body` 로 떨어진다. 키보드로 버튼을 누른 사용자는 보던 위치를 잃는다. 그래서 맨 위 함수는 `finally` 에서 원래 요소로 포커스를 돌려놓는다. 이 줄은 당시 커밋에는 없던 것이다.

모달을 찾는 기준은 `role="dialog"` 다. `alertdialog` 를 쓰거나 role 이 없는 직접 만든 모달이면 두 곳의 선택자를 그 모달에 맞춘다.

## 남는 교훈

**동작 조건을 코드가 아니라 접속 주소가 정하는 API 가 있다.** localhost 는 secure context 로 취급되므로 로컬 개발에서는 제약이 보이지 않는다. HTTPS 를 쓸 수 없는 배포 환경이라면 아래는 처음부터 확인할 대상이다.

- `navigator.clipboard`
- `navigator.geolocation`
- Service Worker
- `crypto.subtle`

그리고 한 번에 세 가지를 바꾸면 무엇이 고쳤는지 알 수 없다. 3번 수정이 그랬고, 진짜 원인은 네 번째에야 나왔다. `execCommand` 를 부르기 직전에 `document.activeElement` 를 한 번 찍어 봤다면 포커스가 모달에 있다는 것이 바로 보였을 것이다.
