---
title:  "iOS 홈 화면 웹 앱에서 웹 푸시 설정하기"
subtitle: "iOS 16.4 이상에서 홈 화면에 추가한 웹 앱만 푸시를 받을 수 있다. iOS 26 에서 달라진 조건, 켜는 순서, 구독이 0개일 때 확인할 것을 정리했다"
description: "iOS 16.4 이상에서 홈 화면에 추가한 웹 앱만 푸시를 받을 수 있다. iOS 26 에서 달라진 조건, 켜는 순서, 구독이 0개일 때 확인할 것을 정리했다"

categories:
  - Etc
tags:
  - 웹 푸시

date: 2026-09-13
last_modified_at: 2027-01-01
---
## 한 줄로

iOS 의 웹 푸시는 사파리 탭에서 켤 수 없다. **홈 화면에 추가한 아이콘으로 실행한 뒤, 앱 안의 버튼을 눌러 알림을 허용해야** 구독이 생긴다. 구독이 없으면 서버 설정이 다 맞아도 보낼 곳이 0개다.

## 먼저 갖춰야 하는 조건

[WebKit 의 iOS 16.4 발표 글](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)이 드는 조건이다. iOS 26 부터는 첫째 줄이 달라졌다.

| 조건 | iOS 16.4 ~ 18 | iOS 26 이후 |
|---|---|---|
| 홈 화면 아이콘이 웹 앱으로 열린다 | manifest 의 `display` 가 `standalone` 또는 `fullscreen` 이거나 `apple-mobile-web-app-capable` 메타 태그가 있어야 한다 | manifest 가 없어도 된다. 추가할 때 **Open as Web App** 이 켜져 있어야 한다 |
| 권한 요청 | 사용자가 직접 누른 동작 안에서 | 같다 |

[Safari 26.0 소개 글](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)에 따르면 iOS 26 은 홈 화면에 추가한 모든 사이트를 기본으로 웹 앱으로 연다. 사용자가 그 스위치를 끄면 북마크가 된다. 그 전 버전에서는 manifest 의 `display` 나 `apple-mobile-web-app-capable` 메타 태그로 웹 앱이라고 밝히지 않은 사이트가 북마크처럼 열렸다.

두 범위를 모두 지원하려면 manifest 를 그대로 둔다. 이름과 아이콘도 여기서 정한다.

```json
{
  "name": "내 웹 앱",
  "start_url": "/",
  "display": "standalone",
  "icons": [{ "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" }]
}
```

페이지가 열리자마자 권한을 요청하지 않고 버튼의 클릭 안에서 요청한다. 서비스 워커를 이미 등록했다고 가정한 설명용 예시이고, 실행해 본 코드는 아니다.

```js
enableButton.addEventListener('click', async () => {
  if ((await Notification.requestPermission()) !== 'granted') return;

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: VAPID_PUBLIC_KEY, // 서버의 비밀 키와 짝인 공개 키
  });
  // 이 구독 정보를 서버에 저장해야 보낼 곳이 생긴다
  await fetch('/api/push/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription),
  });
});
```

VAPID 는 서버가 자기를 증명하는 서명 키 쌍이다. 만드는 법과 키를 바꾸면 안 되는 이유는 [VAPID 글](/Infra/VAPID-란.html)에 있다.

## 아이폰에서 켜는 순서

1. 사파리에서 해당 페이지를 연다
2. 공유 → **홈 화면에 추가**. iOS 26 이후라면 **Open as Web App** 스위치가 켜져 있는지 본다
3. 추가된 **아이콘으로 실행**한다. 탭에서 열면 안 된다
4. **앱 안의** 알림 설정에서 알림을 켠다. 내가 쓴 도구(collie)는 앱 화면의 Settings → notifications 였다. 아이폰의 설정 앱이 아니다
5. iOS 가 띄우는 권한 창에서 허용한다

같은 웹 앱을 서버 두 대에 띄워 따로 추가하면 아이콘이 똑같다. 홈 화면에 추가할 때 이름을 다르게 붙인다.

## 내 경우: 기기 등록이 끝났는데 구독이 0개였다

[collie](/AI/Claude/collie-폰에서-에이전트-조종.html) 라는 웹 앱을 폰에 붙이면서 확인한 것이다. 기기를 신뢰 목록에 등록하는 페어링을 마쳤는데 푸시 구독은 없었다. **앱에 로그인하거나 기기를 등록하는 일과, 브라우저가 푸시를 구독하는 일은 별개다.**

위 순서로 알림을 켠 뒤 시험 발송을 하니 이렇게 나왔다.

```bash
collie push-test
# ✓ sent "맥미니 테스트" to 1 device(s)
```

`to 1 device(s)` 는 보낼 구독이 하나 생겼다는 뜻이다. 폰에 알림이 온 것도 따로 확인했다. 알림을 켜기 전의 `push-test` 출력은 기록하지 않았다.

서버 로그에는 이런 줄도 남아 있었다.

```text
[push] disabled (no VAPID keys configured)
```

VAPID 키를 만들기 **전**에 찍힌 과거 기록이었다. 로그로 상태를 볼 때는 마지막 재시작 뒤의 줄만 본다.

## 알림이 안 오면 이 순서로 가른다

| 확인할 것 | 아니라면 |
|---|---|
| 홈 화면 아이콘으로 열었나 | 홈 화면에 추가하고 그 아이콘으로 다시 연다 |
| 앱 안에 알림을 켜는 버튼이 보이고 권한 창이 뜨나 | iOS 16.4 이상인지, iOS 18 까지는 manifest 의 `display` 나 `apple-mobile-web-app-capable` 메타 태그, iOS 26 이후는 추가할 때의 Open as Web App 스위치, 그리고 클릭 안에서 요청하는지 본다 |
| 서버에 저장된 구독이 1개 이상인가 | 앱 안에서 알림을 다시 켜고, 구독을 서버로 보내는 요청을 확인한다 |
| 시험 발송이 성공했나 | 서버의 VAPID 키와 재시작 뒤 로그를 본다 |
| 발송한 알림이 폰에 뜨나 | 아이폰 설정의 알림 권한과 집중 모드를 본다 |
