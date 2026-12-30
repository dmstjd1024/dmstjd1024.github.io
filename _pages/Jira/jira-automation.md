---
title:  "Jira JQL 쿼리 모음과 이슈 자동화 규칙 작성법"
subtitle: "3일 넘게 멈춘 이슈, 담당자 없는 이슈, 마감 임박 이슈를 찾는 JQL과 이를 예약 규칙으로 알리는 방법"
description: "3일 넘게 멈춘 이슈, 담당자 없는 이슈, 마감 임박 이슈를 찾는 JQL과 이를 예약 규칙으로 알리는 방법"
categories:
  - Jira

date: 2026-08-20
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/jira_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/jira_card.png"
---
## 결론부터

3일 넘게 상태가 바뀌지 않은 "진행 중" 이슈는 이렇게 찾는다.

```sql
status = "In Progress" AND created <= -3d AND NOT (status CHANGED AFTER -3d)
ORDER BY updated ASC
```

`updated` 만 보면 댓글 하나에도 갱신돼서 놓친다. **상태가 언제 바뀌었는지는 `CHANGED` 로 묻는다.** 이 쿼리를 예약 자동화 규칙에 넣으면 매일 알림으로 받을 수 있다.

JQL(Jira Query Language)은 이슈를 조건으로 거르는 검색 문법이다. 검색창을 **JQL** 모드로 바꾸면 직접 입력할 수 있다. Jira Cloud 를 기준으로 썼다. 지금 [공식 문서](https://support.atlassian.com/cloud-automation/docs/jira-automation-triggers/)는 이슈를 *work item*, 자동화 규칙을 *flow*, 프로젝트를 *space* 로 부른다. 이 글은 익숙한 이슈·규칙·프로젝트로 쓴다.

## 기본 구조

```
필드  연산자  값  [AND/OR  ...]  [ORDER BY  필드  ASC/DESC]
```

- 필드명과 값에 **공백이 있으면 큰따옴표**로 감싼다 → `status = "In Progress"`
- 대소문자는 구분하지 않지만, 값에 한글이 들어가면 따옴표를 쓰는 편이 안전하다

## 연산자

| 연산자 | 의미 | 예시 |
|---|---|---|
| `=` / `!=` | 같다 / 다르다 | `status = Done` |
| `>` `<` `>=` `<=` | 크다 / 작다 (날짜, 숫자) | `created >= -7d` |
| `IN` / `NOT IN` | 목록에 포함됨 / 포함되지 않음 | `status IN (Done, Closed)` |
| `~` / `!~` | 포함한다 / 포함하지 않는다 (텍스트) | `summary ~ "결제"` |
| `IS EMPTY` / `IS NOT EMPTY` | 비어 있다 / 값이 있다 | `assignee IS EMPTY` |
| `WAS` / `WAS NOT` | 현재나 과거에 그 값이었던 적이 있다 / 없다 | `status WAS "Rejected"` |
| `CHANGED` | 값이 바뀐 적 있다 | `status CHANGED AFTER -1d` |

`~`는 텍스트 검색 연산자다. 단순한 문자열 포함 검사와 같지 않으며, 토큰화·어간 분석 등 검색 규칙을 따른다. `summary ~ "결제"`도 제목에 그 문자열이 든 모든 이슈를 반드시 찾는다는 뜻은 아니다. [Atlassian 텍스트 검색 문서](https://support.atlassian.com/jira-software-cloud/docs/search-for-issues-using-the-text-field/)

`WAS`와 `CHANGED`는 **이력**까지 검색한다. `WAS`는 지금 그 값인 이슈도 함께 찾는다. 모든 필드에 쓸 수 있는 것은 아니고 담당자·상태·우선순위·보고자·해결·수정 버전 같은 [일부 필드에서만 된다](https://support.atlassian.com/jira-software-cloud/docs/jql-operators/).

```sql
-- 한 번이라도 반려된 적 있는 이슈 (지금은 완료여도 잡힌다)
status WAS "Rejected"

-- 어제 이후 담당자가 바뀐 이슈
assignee CHANGED AFTER -1d
```

## 날짜 표현

상대적인 시간을 문자로 쓴다.

| 표기 | 의미 |
|---|---|
| `-1d` | 1일 전 |
| `-1w` | 1주 전 |
| `-30m` | 30분 전 |
| `startOfDay()` | 오늘 0시 |
| `startOfWeek()` | 이번 주 시작 |
| `endOfMonth()` | 이번 달 말 |

```sql
-- 오늘 생성된 이슈
created >= startOfDay()

-- 이번 주에 완료된 이슈
resolutiondate >= startOfWeek()

-- 마감일이 지났는데 아직 안 끝난 이슈
duedate < startOfDay() AND statusCategory != Done
```

## 자주 쓰는 함수

| 함수 | 의미 |
|---|---|
| `currentUser()` | 지금 로그인한 사용자 |
| `openSprints()` | 진행 중인 스프린트 |
| `closedSprints()` | 종료된 스프린트 |
| `futureSprints()` | 아직 시작 안 한 스프린트 |
| `membersOf("그룹명")` | 특정 그룹에 속한 사용자들 |
| `linkedIssues("KEY")` | 특정 이슈에 연결된 이슈들 |
| `now()` | 현재 시각 |

`currentUser()`를 쓰면 **필터 하나를 팀 전체가 공유**할 수 있다. `assignee = currentUser()` 라고 쓰면 각자 자기 담당 이슈만 보이기 때문이다.

## 자주 쓰는 쿼리 10개

프로젝트 키와 상태 이름을 바꿔 쓴다. `--` 로 시작하는 줄은 설명이므로 빼고 붙여 넣는다. 한글 상태 이름으로 조회하면 오류 없이 틀린 결과가 나올 수 있다. 내 경우 `검토 중` 을 이름으로 조회하면 0건, 상태 ID 로 조회하면 23건이었다. 그럴 때는 `status = 10014` 처럼 [이름 대신 숫자 ID](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/) 를 따옴표 없이 쓴다. ID 는 로그인한 브라우저에서 `https://<사이트>.atlassian.net/rest/api/3/status` 를 열면 이름과 함께 나온다.

```sql
-- 1. 진행 중인 스프린트에서 내가 맡은 미완료 이슈
assignee = currentUser() AND statusCategory != Done AND sprint IN openSprints()
ORDER BY priority DESC

-- 2. 다른 담당자의 리뷰 대기 이슈
status = "In Review" AND assignee != currentUser()
AND sprint IN openSprints()

-- 3. 담당자가 없어서 방치된 이슈
project = SHOP AND assignee IS EMPTY AND status = "To Do"
ORDER BY created ASC

-- 4. 3일 넘게 진행 중인 이슈 (막혀 있을 가능성)
status = "In Progress" AND created <= -3d AND NOT (status CHANGED AFTER -3d)
ORDER BY updated ASC

-- 5. 진행 중인 스프린트에 속하며 이번 주 생성된 이슈
sprint IN openSprints() AND created >= startOfWeek()

-- 6. 이번 릴리스에 포함될 미완료 이슈
fixVersion = "v2.1.0" AND statusCategory != Done

-- 7. 최근 일주일간 생성된 버그
project = SHOP AND issuetype = Bug AND created >= -1w
ORDER BY priority DESC

-- 8. 오래 방치된 백로그 (한 달 넘게 업데이트 없음)
project = SHOP AND sprint IS EMPTY AND statusCategory != Done AND updated <= -30d

-- 9. 내가 보고했는데 아직 안 끝난 이슈
reporter = currentUser() AND resolution = Unresolved

-- 10. 우리 팀 이슈 중 마감 임박 (이미 지난 것 제외)
assignee IN membersOf("backend-team") AND duedate >= startOfDay() AND duedate <= 3d AND statusCategory != Done
```

4번 쿼리는 생성된 지 3일 이상 지났고, 현재 진행 중이면서 최근 3일 동안 상태 변경이 없던 이슈를 찾는다. `status CHANGED BEFORE -3d`만 쓰면 과거의 오래된 변경 이력 때문에 오늘 다시 진행 중이 된 이슈도 포함될 수 있다.

자주 쓰는 쿼리는 필터로 저장한다.

## 자동화 규칙으로 만들기

반복 작업은 자동화(Automation) 규칙으로 옮긴다. 프로젝트 설정의 *Automation* 에서 [*Create flow*](https://support.atlassian.com/cloud-automation/docs/create-and-edit-jira-automation-rules/) 로 만든다.
### 규칙의 3단 구조

<div class="diagram" role="img" aria-label="자동화 규칙이 트리거, 조건, 액션 세 단계로 흐르는 구조">
{% include diagrams/jira--automation-rule.svg %}
</div>

그림은 아래 규칙 예시 4번을 세 단계로 나눈 것이다.

- **트리거**: 규칙이 실행되는 시점 (이슈 생성됨, 상태 변경됨, 매일 오전 9시 ...)
- **조건**: 실행할지 말지 판단 (이슈 타입이 버그일 때만, 우선순위가 High일 때만 ...)
- 조건은 **생략 가능**하다. 트리거되면 무조건 실행한다는 뜻이다
- **액션**: 실제 수행 (필드 변경, 댓글 달기, 하위 이슈 생성, Slack 알림 ...)

### 주요 트리거

| 트리거 | 언제 실행되나 |
|---|---|
| 이슈 생성됨(Work item created) | 새 이슈가 만들어질 때 |
| 이슈 전환됨(Work item transitioned) | 상태가 바뀔 때 |
| 필드 값 변경됨(Field value changed) | 특정 필드가 수정될 때 |
| 예약(Scheduled) | 정해진 시각·주기마다 |
| 이슈에 댓글 달림(Work item commented) | 댓글이 추가될 때 |
| 수동 트리거(Manual trigger from work item) | 사용자가 버튼을 눌렀을 때 |

**예약 트리거**는 JQL과 함께 쓴다. "매일 9시에 이 JQL에 걸리는 이슈들에 대해 실행" 형태다.

### 규칙 예시

#### 1. 하위 작업이 모두 끝나면 부모 이슈 완료

```
트리거: 이슈 전환됨 (→ 완료)
조건: 이슈 타입 = 서브태스크
분기: 관련 이슈 → 부모
  조건: 부모의 모든 서브태스크가 완료 상태
  액션: 현재 분기의 이슈(부모)를 완료로 전환
```

서브태스크를 다 끝내고도 부모 이슈를 안 닫아서 보드에 남아 있는 상황을 막는다.

#### 2. 작업 시작하면 담당자 자동 지정

```
트리거: 이슈 전환됨 (→ 진행 중)
조건: 담당자가 비어 있음
액션: 담당자를 = 방금 상태를 바꾼 사람
```

#### 3. 막힌 이슈 매일 알림

```
트리거: 예약 (매일 오전 10시)
       JQL: status = "In Progress" AND created <= -3d AND NOT (status CHANGED AFTER -3d)
액션: Slack 메시지 전송
{% raw %}      "3일 넘게 진행 중: {{issue.key}} {{issue.summary}}"{% endraw %}
```

앞의 4번 JQL에서 `ORDER BY` 를 뺀 조건이다. 검색창에서 결과를 먼저 확인한 뒤 규칙에 넣는다.

예약 트리거의 [*Only include issues that have changed since the last time this rule executed*](https://support.atlassian.com/automation/kb/Only-include-issues-that-have-changed-since-the-last-time-this-rule-executed/)(지난 실행 이후 바뀐 이슈만 포함) 옵션은 **끈다.** 켜져 있으면 아무도 건드리지 않은 이슈가 다음 실행부터 빠진다. 아래 5번 규칙도 같다.

#### 4. 긴급 버그는 담당자 자동 지정 + 팀 알림

```
트리거: 이슈 생성됨
조건: 이슈 타입 = Bug AND 우선순위 = Highest
액션: 담당자를 QA 리드로 지정
액션: 댓글 추가 "긴급 버그로 등록되었습니다."
액션: Slack #alert 채널로 전송
```

#### 5. 마감일 임박 알림

```
트리거: 예약 (매일 오전 9시)
       JQL: duedate >= startOfDay() AND duedate <= 2d AND statusCategory != Done
액션: 담당자에게 이메일 발송
```

스프린트가 끝날 때 남은 이슈를 옮기는 규칙은 만들 필요가 없다. 스프린트를 완료하는 화면에서 [백로그, 다음 스프린트, 새 스프린트 중 어디로 옮길지 고른다](https://support.atlassian.com/jira-software-cloud/docs/complete-a-sprint/). 규칙까지 만들면 화면에서 다음 스프린트로 보낸 이슈를 규칙이 다시 백로그로 옮길 수 있다.

### 스마트 값(Smart Values)

{% raw %}액션 안에서 `{{ }}` 문법으로 이슈 정보를 꺼내 쓴다. 템플릿 변수라고 생각하면 된다.{% endraw %}

| 스마트 값 | 의미 |
|---|---|
{% raw %}| `{{issue.key}}` | 이슈 키 (SHOP-101) |{% endraw %}
{% raw %}| `{{issue.summary}}` | 제목 |{% endraw %}
{% raw %}| `{{issue.assignee.displayName}}` | 담당자 이름 |{% endraw %}
{% raw %}| `{{issue.status.name}}` | 현재 상태 |{% endraw %}
{% raw %}| `{{issue.url}}` | 이슈 링크 |{% endraw %}
{% raw %}| `{{now}}` | 현재 시각 |{% endraw %}
{% raw %}| `{{initiator.displayName}}` | 규칙을 발동시킨 사람 |{% endraw %}

### 자동화 만들 때 주의할 점

- **규칙이 규칙을 부르는 무한 루프**를 조심한다. 기본값에서는 [규칙이 바꾼 내용이 다른 규칙을 발동시키지 않는다](https://support.atlassian.com/automation/kb/rules-dont-get-triggered-if-the-trigger-came-from-another-rule/). 규칙 상세의 *Allow rule trigger*(규칙에 의한 발동 허용) 옵션을 켜면 "이슈가 수정되면 → 필드를 수정한다" 같은 규칙이 반복 실행될 수 있다
- **감사 로그(Audit log)** 를 먼저 본다. 규칙이 안 도는 것 같으면 여기에 실행 이력과 실패 원인이 남는다
- **실행 횟수 제한**이 요금제별로 있다. 예약 규칙을 너무 잦은 주기로 만들면 금방 소진된다
- **처음엔 알림만 하는 규칙부터** 만든다. 상태를 바꾸거나 이슈를 옮기는 규칙은 잘못 만들면 되돌리기 번거롭다

## 커밋 메시지로 이슈를 갱신한다

Git 호스팅과 Jira 가 연결돼 있으면 커밋 메시지로 댓글·작업 시간·상태를 바꿀 수 있다.

### 스마트 커밋(Smart Commits)

커밋 메시지에 **명령어를 넣어 JIRA를 조작**할 수 있다.

```
<이슈키> #<명령어> <인자>
```

| 명령어 | 동작 |
|---|---|
| `#comment` | 이슈에 댓글 추가 |
| `#time` | 작업 시간 기록 |
| `#<전환이름>` | 상태 전환 (예: `#done`) |

```bash
git commit -m "SHOP-101 #comment PG사 연동 완료, 테스트 대기 #time 3h"

git commit -m "SHOP-102 #time 2h 30m #comment 리팩터링 완료 #done"
```

- 여러 명령어를 한 줄에 이어 쓸 수 있다
- 상태 전환 이름에 공백이 있으면 하이픈으로 바꾼다 (`In Review` → `#in-review`)
- **동작하려면 커밋에 기록된 이메일(`git config user.email`)이 JIRA 계정 이메일과 같아야 한다.** 안 되면 이것부터 확인한다 ([공식 문서](https://support.atlassian.com/jira-software-cloud/docs/process-issues-with-smart-commits/))

### 이슈 키 강제하기

팀에서 이슈 키 붙이기를 깜빡하는 경우가 많다. Git 훅으로 막을 수 있다.

`.git/hooks/commit-msg` 파일:

```bash
#!/bin/sh
# 커밋 메시지에 이슈 키(예: SHOP-123)가 있는지 검사. SHOP|PAY 는 실제 프로젝트 키로 바꾼다

# 병합 커밋("Merge branch 'x'")은 통과시킨다
git rev-parse -q --verify MERGE_HEAD >/dev/null && exit 0

# Git 이 넣은 # 주석(브랜치 이름 등)은 빼고 본다
if ! git stripspace --strip-comments < "$1" |
    grep -qE '(^|[^A-Za-z0-9_])(SHOP|PAY)-[0-9]+([^A-Za-z0-9_]|$)'; then
  echo "커밋 메시지에 JIRA 이슈 키가 없습니다. (예: SHOP-101 결제 연동)"
  exit 1
fi
```

```bash
chmod +x .git/hooks/commit-msg
```

- `exit 1`로 종료하면 커밋이 취소된다
- 프로젝트 키를 `[A-Z]+` 처럼 넓게 잡으면 `UTF-8 인코딩 수정` 이나 `SHA-256` 도 이슈 키로 통과한다
- `commit-msg` 는 [`git merge` 가 만드는 커밋에도 실행된다](https://git-scm.com/docs/githooks). `MERGE_HEAD` 줄이 없으면 자동 병합 메시지에 이슈 키가 없어 병합이 멈춘다
- `.git/hooks/`는 git으로 공유되지 않으므로, 팀 전체 적용은 husky 같은 도구나 서버 훅을 쓴다

## 정리

- 멈춘 이슈는 `updated` 가 아니라 `status CHANGED` 로 찾는다
- JQL 은 검색창에서 결과를 확인한 뒤 자동화 규칙에 넣는다
- 처음에는 알림만 보내는 규칙으로 시작한다. 상태를 바꾸는 규칙은 대상이 맞는지 확인한 다음에 만든다
- 규칙이 동작하지 않으면 감사 로그부터 본다

같이 읽을 글:
[Jira 차트 읽는 법과 WIP 제한](/Jira/jira-team.html) ·
[Claude Code 에 Jira MCP 연결하기](/Jira/jira-ai.html)
