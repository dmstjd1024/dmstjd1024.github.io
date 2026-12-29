---
title:  "JPA enum을 @Enumerated(EnumType.STRING)으로 매핑하기"
subtitle: "@Enumerated의 기본값 ORDINAL은 선언 순서를 숫자로 저장해, enum 중간에 값을 넣으면 기존 데이터의 뜻이 바뀐다"
description: "@Enumerated의 기본값 ORDINAL은 선언 순서를 숫자로 저장해, enum 중간에 값을 넣으면 기존 데이터의 뜻이 바뀐다"
categories:
  - Spring
tags:
  - JPA

date: 2023-01-06
last_modified_at: 2026-12-29
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
redirect_from:
  - /spring/SETTING-ACCOUNT-ENTITY/
---
## 결론부터

JPA 엔티티의 enum 필드에는 `EnumType.STRING`을 직접 지정한다.

```java
@Enumerated(EnumType.STRING)
private Role role;
```

지정하지 않으면 기본값은 `ORDINAL`이다. [Jakarta Persistence 3.1 명세](https://jakarta.ee/specifications/persistence/3.1/jakarta-persistence-spec-3.1.html)는 `@Enumerated`를 생략하거나 종류를 적지 않으면, 변환기(converter)를 적용하지 않는 한 `ORDINAL`로 본다고 정한다.

## ORDINAL과 STRING은 DB에 다르게 저장된다

- `ORDINAL` — enum에 선언한 순서를 0부터 세어 숫자로 저장한다
- `STRING` — enum 상수의 이름을 그대로 저장한다

<div class="diagram" role="img" aria-label="EnumType ORDINAL 과 STRING 의 저장 방식 차이">
{% include diagrams/account-entity--enumerated.svg %}
</div>

티켓 프로젝트에서 회원 엔티티 `Account`의 권한 필드를 정할 때 `STRING`을 골랐다. DB를 직접 볼 때 0, 1, 2로 보이면 어떤 권한인지 알아보기 어렵기 때문이다.

저장된 값과 매핑의 자세한 동작은 [Hibernate 사용자 가이드](https://docs.hibernate.org/orm/6.6/userguide/html_single/)의 `@Enumerated` 항목에 SQL 예시와 함께 나온다.

## 더 큰 문제는 순서가 바뀔 때다

읽기 불편한 것보다 위험한 것은 값의 뜻이 바뀌는 경우다. 다음은 JPA 없이 순서 번호만 확인하는 예시다.

```java
enum Before { USER, ADMIN }
enum After  { GUEST, USER, ADMIN }   // 맨 앞에 GUEST 를 추가했다

int saved = Before.USER.ordinal();          // DB 에 0 으로 저장된 셈이다
System.out.println(After.values()[saved]);  // GUEST
```

`USER`로 저장한 회원이 enum을 고친 뒤에는 `GUEST`로 읽힌다. 컴파일 오류도 예외도 없다. 권한 필드라면 권한이 조용히 바뀐다.

이름으로 저장하면 순서를 바꾸거나 중간에 값을 넣어도 `USER`는 그대로 `USER`다.

## STRING도 이름을 바꾸면 깨진다

`STRING`은 상수 이름에 묶인다. `USER`를 `MEMBER`로 바꾸면 DB에 남은 `USER`를 대응할 상수가 없다. 자바의 `Enum.valueOf`는 없는 이름을 받으면 이런 예외를 던진다.

```text
java.lang.IllegalArgumentException: No enum constant ...
```

그래도 값이 조용히 바뀌는 `ORDINAL`보다 문제를 찾기 쉽다. 이름을 바꿀 때는 기존 행의 값도 같은 배포에서 함께 바꾼다.

## 이미 ORDINAL로 운영 중이라면

애너테이션만 `STRING`으로 바꾸면 안 된다. 기존 열에는 숫자가 들어 있고 열 타입도 정수다.

1. 문자열 열을 새로 만든다
2. **지금 enum의 선언 순서**를 기준으로 숫자를 이름으로 옮긴다
3. 대응하지 않는 값이 없는지 센다
4. 엔티티가 새 열을 보게 바꾼다

옮기기 전까지는 enum의 순서를 바꾸지 않고, 새 값은 맨 뒤에만 추가한다.

## 정리

- enum 필드에는 `@Enumerated(EnumType.STRING)`을 직접 적는다
- `ORDINAL`은 선언 순서가, `STRING`은 상수 이름이 DB와의 약속이 된다
- 상수 이름을 바꾸는 일은 코드 수정이 아니라 데이터 마이그레이션으로 다룬다
