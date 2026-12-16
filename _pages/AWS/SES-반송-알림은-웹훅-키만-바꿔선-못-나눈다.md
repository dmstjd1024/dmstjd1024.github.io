---
title:  "SES 반송 알림은 웹훅 키만 바꿔선 못 나눈다"
subtitle: "dev 와 운영이 같은 ConfigSet·발신 주소를 써서 Lambda 가 반송 출처를 구분할 수 없었다 — ConfigSet-dev 를 만들어 갈랐다"
description: "dev 와 운영이 같은 ConfigSet·발신 주소를 써서 Lambda 가 반송 출처를 구분할 수 없었다 — ConfigSet-dev 를 만들어 갈랐다"

categories:
  - AWS
tags:
  - AWS SES
  - Lambda
  - SNS
  - IAM
  - Slack

date: 2026-12-16
---
## 한 줄로

dev 의 SES 반송 알림 웹훅이 운영 예외 채널 웹훅과 같은 값이었다. 키 값만 dev 웹훅으로 바꾸면 될 것 같았지만, dev 와 운영이 같은 Configuration Set 과 같은 발신 주소를 쓰고 있어서 알림을 보내는 Lambda 는 반송이 어느 환경의 메일인지 알 수 없었다. 그래서 dev 전용 Configuration Set(`ConfigSet-dev`)을 만들고, Lambda 가 그 이름을 보고 어느 환경의 시크릿을 읽을지 고르게 했다.

## Configuration Set 과 반송 알림 경로

SES 의 Configuration Set 은 메일을 보낼 때 붙이는 이름 있는 규칙 묶음이다. 발송할 때 지정하면, 그 메일에서 생긴 반송 같은 이벤트를 SNS 같은 대상으로 내보낼 수 있다. 이벤트 기록에는 메일을 보낼 때 쓴 Configuration Set 이름이 같이 실린다.

이번에 다룬 알림 경로는 이렇다.

```
SES → SNS ses-bounce-alerts → Lambda → Slack 웹훅
```

Lambda 는 시크릿에서 `SLACK_SES_BOUNCE_WEBHOOK` 을 읽어 그 웹훅으로 반송 알림을 보낸다.

## 발견: dev 키가 운영 웹훅을 가리키고 있었다

Slack 알림 키를 정리하다가, dev 시크릿의 `SLACK_SES_BOUNCE_WEBHOOK` 이 운영 시크릿의 `SLACK_EXCEPTION_WEBHOOK` 과 같은 값이라는 것을 알았다. 값을 직접 보지 않고 해시를 비교해 확인했다. dev 쪽 반송 알림이 운영 예외 채널로 들어가고 있었다는 뜻이다.

## 키만 바꾸면 안 되는 이유

가장 쉬운 방법은 dev 시크릿의 그 키를 dev 웹훅으로 바꾸는 것이다. 하지만 그것으로는 풀리지 않았다.

- dev 서버와 운영 서버가 **같은 `ConfigSet`** 과 **같은 발신 주소**로 메일을 보낸다.
- 그래서 반송 이벤트는 dev 메일이든 운영 메일이든 같은 SNS 토픽을 거쳐 같은 Lambda 에 들어온다.
- Lambda 입장에서는 이 반송이 어느 환경에서 보낸 메일인지 가릴 단서가 없다.

어느 시크릿을 읽든 Lambda 는 하나의 웹훅으로만 보낸다. 키 값만 dev 웹훅으로 바꾸면 운영 반송까지 dev 채널로 가고, 그대로 두면 dev 반송이 계속 운영 채널로 간다. 이벤트 자체에 환경 정보가 실려 있어야 나눌 수 있다.

## 적용한 것

### 1. SES 에 `ConfigSet-dev` 를 만들었다

dev 메일은 이 Configuration Set 으로 보내게 해서, 반송 이벤트에 환경이 드러나게 했다.

### 2. Lambda 가 ConfigSet 이름으로 시크릿을 고른다

- ConfigSet 이름이 `-dev` 로 끝나면 → dev 시크릿을 읽는다
- 그 밖이거나 태그가 없으면 → 운영 시크릿을 읽는다

태그가 없을 때 운영으로 보내는 것은 의도한 선택이다. 판단이 안 서는 반송을 dev 로 보내면 운영 반송을 놓칠 수 있다. 잘못 분류됐을 때 잃는 쪽이 운영이 되지 않게 기본값을 운영에 뒀다.

### 3. 시크릿 값을 정리했다

- 운영 시크릿에 `SLACK_SES_BOUNCE_WEBHOOK` 을 새로 넣었다. 값은 기존 예외 채널 웹훅이라서 운영 동작은 바뀌지 않는다.
- dev 시크릿의 같은 키는 dev 웹훅으로 바꿨다.

### 4. IAM 두 군데를 고쳤다

- Lambda 실행 역할이 운영 시크릿도 읽을 수 있게 했다. 이제 Lambda 가 환경에 따라 두 시크릿 중 하나를 읽기 때문이다.
- 애플리케이션 서버의 EC2 인스턴스 프로파일에 붙은 SES 정책에 `ConfigSet-dev` 를 추가했다. 이걸 빠뜨리면 yml 을 배포한 뒤 dev 메일 발송이 `AccessDenied` 로 실패한다. 새 Configuration Set 으로 보내는 것도 권한이 필요하다.

### 5. 애플리케이션 설정을 바꿨다

두 백엔드 서비스의 `application-dev.yml` 에서 `ses.configuration-set` 을 `ConfigSet-dev` 로 바꿨다. 서비스마다 PR 을 하나씩, 모두 두 건 올렸고 둘 다 병합을 기다리고 있다.

## 검증

15:47:56 에 dev 알림 채널로 테스트 메시지가 도착했다.

## 아직 남은 것

- **PR 병합 전까지 dev 반송은 계속 운영 예외 채널로 간다.** AWS 쪽(Configuration Set·Lambda·시크릿·IAM)은 이미 적용했지만, dev 서버가 실제로 `ConfigSet-dev` 로 보내기 시작하는 시점은 yml 이 배포될 때다.
- **Lambda 소스가 어느 레포에도 없다.** 확인용으로 받아 둔 로컬 임시 폴더에만 있다.

## 같은 날 비슷한 이유로 버린 안

같은 Slack 알림 재설계에서, 새 웹훅 키가 없으면 옛 키로 폴백(대체 값으로 물러남)하는 코드를 넣는 안이 있었다. 이 안은 버렸다. 운영 키를 빠뜨려도 알림이 옛 채널로 조용히 새어 나가서 아무도 눈치채지 못하기 때문이다.

SES 반송 건에서 태그가 없으면 운영으로 보내기로 한 것과 같은 생각이다. 설정이 잘못됐을 때 어디로 가는지를 미리 정해 두고, 그 결과가 운영 알림을 놓치는 쪽이 되지 않게 한다.
