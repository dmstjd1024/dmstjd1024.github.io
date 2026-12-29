---
title:  "SES 반송 알림을 dev와 운영으로 나누는 Configuration Set 분리"
subtitle: "두 환경이 같은 Configuration Set과 발신 주소를 쓰고 환경을 식별할 태그도 없으면 Lambda가 반송 출처를 구분할 수 없다. 환경별 Configuration Set을 만들고 이벤트의 태그로 웹훅을 고르게 했다"
description: "두 환경이 같은 Configuration Set과 발신 주소를 쓰고 환경을 식별할 태그도 없으면 Lambda가 반송 출처를 구분할 수 없다. 환경별 Configuration Set을 만들고 이벤트의 태그로 웹훅을 고르게 했다"
categories:
  - AWS
tags:
  - 로깅·모니터링
  - 비밀 관리
  - 권한 관리

date: 2026-12-16
last_modified_at: 2026-12-29
---
## 한 줄로

SES 반송 알림을 환경별 채널로 나누려면 **웹훅 주소만 바꿔서는 안 되고, 반송 이벤트에 어느 환경의 메일인지가 실려 있어야 한다.** 그래야 알림을 보내는 쪽이 채널을 고를 수 있다. 여기서는 Configuration Set 을 환경별로 나눠 그 이름으로 구분했다. 발송할 때 [메시지 태그](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-send-email.html)를 직접 붙여 구분하는 방법도 있다.

## 문제: dev 반송이 운영 예외 채널로 들어갔다

알림 경로는 이랬다.

```
SES → SNS → Lambda → Slack 웹훅
```

Lambda 는 시크릿에서 웹훅 주소를 읽어 반송 알림을 보낸다. 알림 키를 정리하다가 dev 시크릿의 반송 웹훅이 운영 시크릿의 예외 알림 웹훅과 같은 값이라는 것을 알았다. 값을 화면에 띄우지 않고 해시를 비교해 확인했다.

## 웹훅 값만 바꾸면 안 되는 이유

dev 시크릿의 값을 dev 웹훅으로 바꾸는 것으로는 풀리지 않았다.

- dev 서버와 운영 서버가 **같은 Configuration Set** 과 **같은 발신 주소**로 메일을 보냈다
- 그래서 두 환경의 반송이 같은 SNS 토픽을 거쳐 같은 Lambda 에 들어왔다
- Lambda 에는 이 반송이 어느 환경의 메일인지 가릴 단서가 없었다

값을 dev 웹훅으로 바꾸면 운영 반송까지 dev 채널로 가고, 그대로 두면 dev 반송이 계속 운영 채널로 간다.

## 이벤트에 실리는 Configuration Set 이름을 쓴다

Configuration Set 은 메일을 보낼 때 지정하는 규칙 묶음이다. 여기에 이벤트 대상을 붙이면 [반송 같은 이벤트를 SNS 등으로 내보낼 수 있다](https://docs.aws.amazon.com/ses/latest/dg/using-configuration-sets.html). SNS 로 오는 이벤트에는 발송 때 쓴 이름이 `mail.tags` 안에 들어 있다. 아래는 [공식 예시](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-examples.html)에서 필요한 부분만 남긴 것이다.

```json
{
  "mail": {
    "tags": {
      "ses:configuration-set": ["ConfigSet"]
    }
  }
}
```

## 어떻게 고쳤나

### 1. dev 전용 Configuration Set 을 만들었다

이름은 `ConfigSet-dev` 로 했다. dev 메일을 이 이름으로 보내면 반송 이벤트에 환경이 드러난다.

### 2. Lambda 가 이름을 보고 시크릿을 고른다

- 이름이 `-dev` 로 끝나면 dev 시크릿
- 그 밖이거나 태그가 없으면 운영 시크릿

규칙을 코드로 옮기면 아래와 같다. 설명용으로 새로 쓴 예시이며 실제 Lambda 소스가 아니다.

```python
def pick_env(event):
    tags = event.get("mail", {}).get("tags", {})
    names = tags.get("ses:configuration-set") or [""]
    return "dev" if names[0].endswith("-dev") else "prod"
```

태그가 없을 때 운영으로 보내는 것은 의도한 선택이다. 판단이 안 서는 반송을 dev 로 보내면 운영 반송을 놓칠 수 있다.

### 3. IAM 두 군데를 고쳤다

- Lambda 실행 역할 — 두 환경의 시크릿을 모두 읽을 수 있어야 한다
- 메일을 보내는 서버의 역할 — SES 정책의 리소스에 새 Configuration Set 을 추가한다. 리소스를 이름으로 제한해 둔 정책이라면 이걸 빠뜨렸을 때 발송이 `AccessDenied` 로 실패한다

### 4. 애플리케이션 설정은 마지막에 바꾼다

dev 설정에서 Configuration Set 이름을 `ConfigSet-dev` 로 바꿨다. 순서가 중요하다. 권한과 Lambda 를 먼저 적용하고 이 설정을 나중에 배포해야 발송이 끊기지 않는다. 설정이 배포되기 전까지 dev 반송은 여전히 운영 쪽으로 간다.

## 확인한 것과 확인하지 않은 것

- 확인함 — 테스트 메시지가 dev 알림 채널에 도착했다
- 확인하지 않음 — 애플리케이션 설정까지 배포된 뒤 dev 에서 실제로 반송된 메일

## 남는 교훈

**알림을 나누는 기준은 받는 쪽 주소가 아니라 이벤트 안에 있어야 한다.**

- 여러 환경이 한 파이프라인을 공유하면, 보내는 시점에 환경을 식별할 값을 붙인다
- 값이 없거나 잘못됐을 때 어디로 갈지 미리 정한다. 여기서는 운영 알림을 놓치지 않는 쪽으로 정했다
- 같은 이유로 "새 웹훅 키가 없으면 옛 키로 보낸다" 는 폴백(대체 값으로 물러나는 처리)은 넣지 않았다. 운영 키를 빠뜨려도 알림이 옛 채널로 가서 아무도 눈치채지 못한다
