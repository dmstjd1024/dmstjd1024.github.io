---
title:  "에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인"
subtitle: "VAPID 키는 푸시 서버가 발신자를 구분하는 서명 키 쌍이다. 만드는 명령, 키를 바꾸면 기존 구독이 끊기는 이유, 아이폰에 알림이 안 올 때 볼 순서를 정리했다"
description: "VAPID 키는 푸시 서버가 발신자를 구분하는 서명 키 쌍이다. 만드는 명령, 키를 바꾸면 기존 구독이 끊기는 이유, 아이폰에 알림이 안 올 때 볼 순서를 정리했다"

categories:
  - Infra
tags:
  - 웹 푸시
  - 비밀 관리

date: 2026-09-11
last_modified_at: 2026-12-29
---
## 한 줄로

VAPID(Voluntary Application Server Identification)는 **웹 푸시를 보내는 서버가 서명 키 쌍으로 자기를 증명하는 방식**이다. 서버는 비밀 키로 서명하고, 브라우저는 공개 키로 구독한다. 자체 호스팅 앱에서 "VAPID 키가 구성되지 않았다"는 오류가 나면 키를 만들어 서버에 넣고 서비스를 재시작하면 된다. 이미 구독한 기기가 있다면 키를 다시 만들지 않는다.

## 키 두 개가 쓰이는 곳이 다르다

| 값 | 두는 곳 | 하는 일 |
|---|---|---|
| 공개 키 | 브라우저 코드 | 구독할 때 `applicationServerKey` 로 넘긴다 |
| 비밀 키 | 서버의 비밀 설정 | 푸시를 보낼 때마다 서명한다 |
| subject | 서버 설정 | 푸시 서비스가 연락할 주소(`mailto:` 또는 `https:`) |

브라우저에서는 [`PushManager.subscribe()`](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe) 에 공개 키를 넘긴다. 이때 구독이 그 키에 묶인다. 이후 푸시 서비스는 다른 키로 서명한 요청을 거절한다.

## 키를 만드는 명령

Node.js 라면 [web-push](https://github.com/web-push-libs/web-push) 라이브러리로 만들 수 있다.

```bash
npx web-push generate-vapid-keys
```

공개 키와 비밀 키가 한 번에 출력된다. 비밀 키는 저장소에 커밋하지 않고, 서버에서 실행 계정만 읽을 수 있는 파일(권한 600)이나 비밀 저장소에 둔다.

subject 는 [RFC 8292 §2.1](https://www.rfc-editor.org/rfc/rfc8292.html#section-2.1)에서 필수가 아니다. 다만 web-push 문서는 `localhost` 를 subject 로 쓰면 애플 푸시 서버가 `BadJwtToken` 으로 거절할 수 있다고 적는다. 실제로 연락받을 수 있는 주소를 넣는 편이 안전하다.

## 내 경우: 앱이 키를 만들어 주지 않았다

아이폰에서 맥의 에이전트 세션을 조작하려고 collie 라는 웹앱을 붙였다. 알림 자리에 이 문구가 떴다.

```text
서버에 VAPID 키가 구성되지 않아 푸시 알림이 비활성화되었습니다
```

collie 는 키를 기본으로 만들지 않는다. 다음 순서로 켰다.

1. VAPID 키 쌍을 만들어 collie 의 `.env` 에 넣었다 (권한 600)
2. subject 에 `mailto:` 주소를 넣었다
3. 서비스를 재시작했다. 재시작해야 키를 읽는다
4. 로그에서 `[push] enabled` 를 확인했다
5. `collie push-test` 로 시험 발송하고, **아이폰에 알림이 온 것까지** 확인했다

로그를 볼 때 헷갈린 점이 하나 있다. 키를 넣기 전에 쌓인 `[push] disabled` 줄이 그대로 남아 있다. 마지막 재시작 뒤의 줄만 봐야 한다.

## 키를 다시 만들면 기존 구독이 모두 끊긴다

알림이 안 온다고 키부터 다시 만들면 문제가 커진다. 구독은 만들 때 쓴 공개 키에 묶여 있다. [RFC 8292](https://www.rfc-editor.org/rfc/rfc8292.html)도 서명 키를 바꾸려면 구독을 새로 만들어야 한다고 설명한다.

collie 의 `--force` 도 키를 새로 만드는 옵션이다. 쓰고 나면 등록한 모든 기기가 알림을 다시 켜야 한다. 키를 잃어버렸거나 유출됐을 때만 쓴다.

## 아이폰에 알림이 안 올 때 보는 순서

1. **홈 화면에 추가한 앱으로 열었는가** — iOS·iPadOS 는 16.4 부터 [홈 화면 웹 앱에서만 웹 푸시를 지원한다](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). 사파리 탭에서는 권한을 켤 수 없다
2. **버튼을 눌러 권한을 허용했는가** — 사용자가 직접 누른 동작에서만 권한 창이 뜬다
3. **설정 → 알림에서 그 앱이 허용돼 있는가**
4. **집중 모드가 켜져 있지 않은가**

홈 화면에 추가하고 구독하는 자세한 순서는 [iOS 웹 푸시 글](/Etc/iOS-웹푸시란.html)에 있다.

## 남는 교훈

**발송 성공과 수신 성공은 따로 확인한다.**

- 발송 로그는 푸시 서비스가 요청을 받았다는 뜻이다. 기기에 알림이 떴다는 뜻이 아니다
- 서버 쪽은 키·subject·재시작 뒤의 로그를 본다
- 기기 쪽은 홈 화면 앱·권한·집중 모드를 본다
- 키 재생성은 마지막에 한다

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · Herdr의 비대화식 SSH를 위한 원격 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. 에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인 (이 글)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. [에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
