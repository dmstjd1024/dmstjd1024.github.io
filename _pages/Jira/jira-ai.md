---
title:  "Claude Code에 Jira MCP 연결하기와 REST API 이슈 검색·생성"
subtitle: "공식 MCP 서버를 등록하는 명령과, REST API v3에서 검색 주소와 description 형식 때문에 막히는 부분을 정리했다"
description: "공식 MCP 서버를 등록하는 명령과, REST API v3에서 검색 주소와 description 형식 때문에 막히는 부분을 정리했다"
categories:
  - Jira
tags:
  - MCP
  - 외부 API 연동

date: 2026-08-20
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/jira_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/jira_card.png"
---
## 결론부터

- AI 도구에서 대화하며 이슈를 읽고 쓰려면 **Atlassian 공식 MCP 서버**를 연결한다
- 정해진 작업을 스크립트로 반복하려면 **REST API** 를 쓴다
- REST API v3 에서 자주 막히는 곳은 둘이다. 검색 주소가 `/search/jql` 로 바뀌었고, `description` 은 문자열이 아니라 ADF 라는 JSON 구조다

## Claude Code 에 MCP 서버 등록하기

MCP(Model Context Protocol)는 AI 도구가 외부 시스템에 접근하는 표준 규격이다.

```bash
claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp
```

등록한 뒤 Claude Code 세션에서 `/mcp` 를 실행하면 브라우저에서 로그인한다. 주소는 [Atlassian 시작 가이드](https://developer.atlassian.com/cloud/rovo-mcp/guides/getting-started/), 등록 명령은 [Claude Code 문서](https://code.claude.com/docs/en/mcp)를 기준으로 했다. 다른 글에서 본 주소와 다르면 시작 가이드에 적힌 주소를 쓴다.

<div class="diagram" role="img" aria-label="개발 도구가 MCP 서버를 거쳐 지라 이슈를 읽고 쓰는 연결 구조">
{% include diagrams/jira--mcp-flow.svg %}
</div>

연결되면 이런 요청을 할 수 있다.

```
"SHOP-101 이슈를 읽고 관련 코드를 찾아줘"
"fixVersion 이 v2.1.0 인 완료 이슈로 릴리스 노트 초안을 써줘"
```

### 연결이 안 될 때 볼 것

- **로그인 창이 안 뜬다** — `/mcp` 에서 서버 상태를 보고 다시 인증한다
- **권한 오류가 난다** — MCP 는 로그인한 사용자의 기존 권한을 그대로 따른다. 브라우저에서 그 이슈가 보이는지 먼저 확인한다
- **브라우저를 못 쓰는 환경이다** — 조직 관리자가 허용했다면 API 토큰 인증을 쓸 수 있다

### 쓰기 전에 확인한다

AI 가 **내 권한으로** 이슈를 만들고 고친다. Atlassian 도 최소 권한을 쓰고, 영향이 큰 변경은 확인하고, 감사 로그를 보라고 안내한다. 여러 이슈를 한꺼번에 바꾸는 요청이라면 대상 목록을 먼저 출력하게 한 뒤 승인한다.

## REST API 로 이슈 검색하기

인증은 이메일과 API 토큰을 쓰는 Basic 방식이 가장 간단하다. 사이트가 `example.atlassian.net` 이면 `JIRA_SITE=example` 로 둔다. [Atlassian 문서](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/)는 이 방식을 간단한 스크립트와 수동 호출에 권한다.

```bash
curl -sS --get "https://$JIRA_SITE.atlassian.net/rest/api/3/search/jql" \
  --user "$JIRA_EMAIL:$JIRA_API_TOKEN" \
  --header 'Accept: application/json' \
  --data-urlencode 'jql=project = SHOP AND created >= -7d ORDER BY created DESC' \
  --data-urlencode 'fields=summary,status' \
  --data-urlencode 'maxResults=50'
```

`--get` 과 `--data-urlencode` 를 쓰면 JQL 의 공백과 `=` 를 직접 인코딩하지 않아도 된다.

옛 예제가 동작하지 않는다면 주소를 확인한다.

| 구분 | 예전 | 지금 |
|---|---|---|
| 주소 | `/rest/api/3/search` | `/rest/api/3/search/jql` |
| 다음 페이지 | `startAt` | 응답의 `nextPageToken` 을 다음 요청에 넣는다 |
| 전체 개수 | 응답의 `total` | `POST /rest/api/3/search/approximate-count` 로 추정치를 따로 조회 |

예전 주소는 지금 `410 Gone` 을 돌려준다. 2026-12-30 에 Atlassian 의 공개 Jira Cloud 사이트에 로그인 없이 호출해 받은 응답이다. 줄바꿈을 넣고 메시지 뒷부분(`...`)은 줄였다.

```text
HTTP/2 410
{"errorMessages":["The requested API has been removed.
  Please migrate to the /rest/api/3/search/jql API. ..."],"errors":{}}
```

같은 사이트의 `/rest/api/3/search/jql` 은 200 을 돌려줬다. [공식 API 문서](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/)도 예전 주소인 `/rest/api/3/search` 를 제거 중으로 표시한다.

## 이슈를 만들 때 description 이 거부되면

v3 에서는 설명과 댓글 본문이 [ADF(Atlassian Document Format)](https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/) 라는 구조여야 한다. 문자열을 그대로 넣으면 요청이 거부된다.

```json
{
  "fields": {
    "project": { "key": "SHOP" },
    "summary": "카드 결제 연동",
    "issuetype": { "name": "Task" },
    "description": {
      "type": "doc",
      "version": 1,
      "content": [
        {
          "type": "paragraph",
          "content": [{ "type": "text", "text": "본문 내용" }]
        }
      ]
    }
  }
}
```

서식이 필요 없으면 v2 주소(`POST /rest/api/2/issue`)를 쓴다. v2 는 같은 작업을 제공하면서 `description` 을 문자열로 받는다.

```bash
curl -sS -X POST "https://$JIRA_SITE.atlassian.net/rest/api/2/issue" \
  --user "$JIRA_EMAIL:$JIRA_API_TOKEN" \
  --header 'Content-Type: application/json' \
  --data '{"fields":{"project":{"key":"SHOP"},"summary":"카드 결제 연동",
           "issuetype":{"name":"Task"},"description":"본문을 문자열로"}}'
```

## AI 에게 맡기지 않는 것

- **스토리 포인트 추정** — 추정의 목적은 숫자보다 팀이 이슈를 서로 다르게 이해한 곳을 찾는 데 있다
- **완료 판정** — 완료 조건을 채웠는지는 사람이 확인한다
- **검토 없는 이슈 생성** — 그대로 두면 백로그만 늘어난다

## 정리

- 대화형 작업은 MCP, 반복 작업은 REST API 로 나눈다
- MCP 의 권한은 내 계정 권한과 같다. 쓰기 작업은 대상을 보고 승인한다
- 검색은 `/search/jql` 과 `nextPageToken`, 생성은 ADF 또는 v2 의 문자열을 쓴다

같이 읽을 글:
[Jira JQL 쿼리 모음과 이슈 자동화 규칙](/Jira/jira-automation.html)
