# 프론트매터

## 형태

`title` 뒤에 **공백 두 칸**이 들어간다. 140편 중 108편이 그렇고,
**최근 글은 예외 없이 두 칸**이다 (한 칸짜리 32편은 `Text_Book_*` 같은 옛 글).
`categories` 와 `tags` 사이, `tags` 와 `date` 사이에 **빈 줄**이 있다.

```yaml
---
title:  "TOCTOU 한 건을 고치는 대신 버그 클래스를 없앴다"
subtitle: "SFTP 한 건이 아니라 check-then-act 패턴 전체를"

categories:
  - Spring
tags:
  - 동시성 제어
  - 트랜잭션
  - JPA

date: 2026-05-10
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
---
```

- `subtitle` 은 **제목에서 덜어낸 구체적 사실**을 담는다. 선택이지만 새 글에는 넣는다 — 제목을 40자 안에 묶는 대신 잘려나간 정보가 여기로 온다. 목록 카드와 글 머리 양쪽에 회색으로 붙는다. **제목에 이미 있는 말을 되풀이하지 않고, 은유 없이 평서문으로 쓴다.**
- `description` 은 **`subtitle` 과 같은 값을 그대로 적는다.** 검색결과 스니펫에 쓰인다.

  ⚠️ **이걸 빠뜨리면 본문 첫 H2 가 검색 설명으로 나간다.** `jekyll-seo-tag` 는
  `page["description"] || page["excerpt"]` 순으로만 보고 태그 인자는 받지 않는다
  (`drop.rb:107`). 이 블로그 글은 대개 `## 문제:` 같은 H2 로 시작하므로,
  없으면 `"한 줄로"`, `"문제의 코드"` 같은 토막이 스니펫이 된다 (실측 2026-10).

  구글이 이 값을 반드시 쓴다는 보장은 없다 — 본문보다 더 정확하다고 판단할 때만
  쓴다고 [공식 문서](https://developers.google.com/search/docs/appearance/snippet)가
  밝힌다. 그래도 잘린 H2 보다는 낫다.
- `categories` 는 **하나만** 쓴다. 디렉토리 이름과 일치해야 한다.
- `date` 는 작성일. 파일명에 날짜를 넣지 않는다 (옛 글 일부만 `2023-01-06-` 형식).

  ⚠️ **날짜가 목록에서 글의 자리를 가른다.** `2026-01-01` 이전이면 목록 아래쪽
  "학습 노트" 묶음으로 내려간다 (`_includes/post-list.html`). 새 글은 당연히
  위 묶음이지만, **옛 글의 날짜를 임의로 올리면 노트가 실무 글 사이로 섞인다.**
- 도식에 Mermaid 를 쓰면 `mermaid: true`, Archify 산출물을 넣으면 `archify: true` 를 추가한다.

## 카테고리

디렉토리가 곧 카테고리다. 파일은 `_pages/<카테고리>/<제목>.md` 에 놓는다.
파일명은 한글 제목을 하이픈으로 이은 형태를 쓴다 — `gin-trigram-인덱스가-안-먹던-이유.md`.

| 카테고리 | 글 수 | 쓰는 주제 |
|---|---|---|
| AI | 26 | Claude Code, 에이전트, AI 도구 |
| Spring | 16 | Spring Boot, JPA, 동시성 |
| React | 15 | 프론트엔드, 상태관리 |
| Java | 12 | 언어, 스터디 (하위 폴더 있음) |
| Database | 11 | PostgreSQL, 쿼리 튜닝, 마이그레이션 |
| Docker | 9 | 컨테이너, 이미지, 레지스트리 |
| Kubernetes | 8 | 클러스터, 오퍼레이터 |
| Etc | 8 | 어디에도 안 맞는 것 |
| BlockChain | 6 | Hyperledger Fabric, Besu |
| Infra | 5 | 배포, 서버, 자동화 |
| Develop | 5 | 도구, 워크플로우, 방법론 |
| Jira / Git | 4 | |
| AWS | 3 | |
| Sap / Linux / CI | 2 | |
| Messaging / GraphQL | 1 | |

총 140편 (2026-09 기준). 일부 카테고리는 하위 폴더를 쓴다
(`_pages/Java/Live-Study/`, `_pages/Sap/sapui5/`) — 새 글은 하위 폴더 없이
`_pages/<카테고리>/` 바로 아래 놓는 게 최근 관행이다.

`_pages/글/` 은 비어 있다.

## 태그

**`_data/tags.yml` 에 있는 이름만 쓴다.** 글마다 **0~5개** — 맞는 용어가 없으면(기초·개요 글) 가까운 용어로 채우지 말고 `tags:` 를 비운다. 어휘에 없는 태그는
`script/check-frontmatter.py` 가 빌드를 세운다. 표기는 어휘의 것 그대로다
(대소문자·띄어쓰기 포함: `Claude Code`, `CI/CD`, `타임아웃·재시도`).

```bash
cat _data/tags.yml    # 그룹 9개, 102개 — 이 안에서만 고른다
```

붙이는 규칙:

- 글 안에 그 개념·패턴·기술로 **실제로 무언가를 한 흔적**(코드·설정·명령·측정·장애 원인)이
  있을 때만 붙인다. 비교 대상, 지나가는 언급, "다음에 해볼 것"은 붙이지 않는다.
- 개발 용어는 **그 개념이 글의 문제나 해법의 중심**일 때 붙인다.
- **AI 도구(Claude Code·Codex·MCP 등)는 그 도구 자체가 글의 주제일 때만** 붙인다.
  Claude Code 로 작업했다는 사실만으로는 붙이지 않는다.
- **카테고리 이름**(AWS·Docker·Git·Java·Kubernetes·Spring 등)은 태그로 쓰지 않는다 —
  카테고리가 이미 보여준다.
- 기술을 다루지 않는 글(기획·일반론)은 **방법론** 그룹(PRD·JTBD·애자일 등)에서 고른다.
  같은 규칙 — 글이 그 방법을 실제로 적용·설명할 때만. "자동화·협업·개발문화·트러블슈팅"
  같은 막연한 주제어와 "자동매매·폐쇄망" 같은 도메인어는 어휘에 없고, 만들지도 않는다.
- 순서는 **글의 중심에 가까운 순**이다. 이 순서가 글 머리 칩 순서로 그대로 나가고,
  5개가 넘으면 뒤에서 자른다.
- 맞는 어휘가 없으면 새 태그를 만들지 말고 먼저 어휘를 늘릴지 묻는다
  (`_data/tags.yml` 에 그룹 하나를 골라 넣고, `_includes/tag-hue.html` 의 색 목록에도 같은 이름을 넣는다).

## 썸네일

`assets/img/thumbnail/` 에 있는 것만 쓴다. **없는 파일을 지어내지 않는다.**
대부분 `<이름>_thumbnail.<확장자>` + `<이름>_card.<확장자>` 쌍이다.
확장자가 제각각(`.png` / `.webp` / `.jpg` / `.jpeg`)이므로 반드시 실물을 확인한다.

```bash
ls assets/img/thumbnail/
```

주제별로 쓰던 것:

| 주제 | 파일 |
|---|---|
| PostgreSQL · DB | `postgresql_thumbnail.png` / `postgresql_card.png` |
| Spring · Java | `spring_thumbnail.webp` / `spring_card.webp` |
| Git · GitHub · 배포 | `github_thumbnail.png` / `github_card.png` |
| Claude Code · AI 도구 | `claude_thumbnail.png` / `claude_card.png` |
| Docker | `docker_thumbnail.png` / `docker_card.png` |
| Kubernetes | `kubernetes_thumbnail.png` / `kubernetes_card.png` |
| React | `react_thumbnail.webp` / `react_card.webp` |
| Jira | `jira_thumbnail.png` / `jira_card.png` |
| 맞는 게 없을 때 | `ect_thumbnail.jpg` |

⚠️ `card_thumbnail` 은 필수가 아니다 — 140편 중 상당수에 없다.
다만 **최근 글은 대체로 쌍으로 넣는다.** 쓰려는 이름의 `_card` 파일이
실제로 없으면 `thumbnail` 만 쓴다 (`로그-폭주가-지운-매매-기록` 이 그 예).
