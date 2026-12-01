---
title:  "JPA Account 엔티티의 필드와 매핑 설정"
subtitle: "Account 엔티티를 두고 한 고민"
description: "Account 엔티티를 두고 한 고민"
categories:
  - Spring
tags:
  - Spring
  - JPA
  - entity
  - TICKET-EXPEDITIONARY-FORCE

date: 2023-01-06
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
redirect_from:
  - /spring/SETTING-ACCOUNT-ENTITY/
---
## 고민

과연 Account 객체를 생성할 때 필요한 column명을 찾아서 적어봤다.

---

### Account

~~~
@Getter
@Builder
@Entity
@NoArgsConstructor
@AllArgsConstructor
public class Account {

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name="account_id")
    private Long id;

    @NotEmpty
    @Column(unique = true)
    private String publicIp;

    @Column(unique = true)
    private String loginId;

    @NotEmpty
    private String password;

    private String name;

    @Column(unique = true)
    private String nickname;

    @Column(unique = true)
    private String email;

    @Lob
    private String profileImage;

    private LocalDateTime createDate;

    private LocalDateTime modifyDate;

    @Enumerated(EnumType.STRING)
    private Role role;

}
~~~

## 주요 어노테이션

일단 DB Diagram을 그려야 하는데 아직 모여서 정확하게 테이블 컬럼들을 정리하지 않아
 내가 블로그에서 봤던 기준으로 간단하게 Account를 정의해봤다.

@GeneratedValue(strategy = GenerationType.IDENTITY)
  
전적으로 db에게 기본키 생성을 위임한다. (아직 db쪽이 약해서 설명을 자세하게 쓰지 못했는데
좀더 알아보고 수정해서 적어봐야겠다.)

@Lob

LOB은 Large Object로 큰 데이터를 저장하는 매핑이다. 위 예제의 `String profileImage`에 붙이면 문자 LOB(CLOB)으로 매핑되며, 이미지 파일을 자동으로 DB에 넣어 주지는 않는다. 문자열이 파일 경로라면 실제 파일 삭제 문제도 그대로 남는다. 이미지 바이너리를 DB에 저장하려면 `byte[]` 같은 바이너리 타입과 LOB 매핑을 사용해야 한다.

@Enumerated(EnumType.STRING)

Entity에선 enum을 db에 저장할 땐 default로 EnumType.ORDINAL로 지정되있다. 이때 ORDINAL로 저장하면
DB에 enum의 순서를 0부터 시작하는 정수로 저장하는데 이는 나중에 db를 볼때 0, 1, 2 등등으로 저장되기에
식별하기가 어려워 enum의 이름을 직접 저장하도록 string을 사용했다.

<div class="diagram" role="img" aria-label="EnumType ORDINAL 과 STRING 의 저장 방식 차이">
{% include diagrams/account-entity--enumerated.svg %}
</div>

---

### 내 생각

일단 기본적으로 내가 아는 것들에 대해서 써놓았고 팀원들과 코드리뷰를 통해 Ticket이나 다른 테이블들의
컬럼과 연관관계를 짓는 작업을 진행해야겠다.
