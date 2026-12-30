---
title:  "같은 도식을 Mermaid 와 Archify 로 그려봤다"
subtitle: "노드 9개·화살표 8개짜리 같은 도식을 그렸다. 정보량은 같았고, Archify 는 선 겹침을 검사하는 대신 파일이 약 800KB 다"
description: "노드 9개·화살표 8개짜리 같은 도식을 그렸다. 정보량은 같았고, Archify 는 선 겹침을 검사하는 대신 파일이 약 800KB 다"
categories:
  - Develop
tags:
  - 기술 문서화

date: 2026-09-17
last_modified_at: 2026-12-30
mermaid: true
archify: true
thumbnail: "/assets/img/thumbnail/claude_card.png"
card_thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
---

[Archify](https://github.com/tt-a1i/archify)는 JSON 을 검증해 HTML 도식을 만드는 에이전트 스킬이다. `npx skills add tt-a1i/archify` 로 설치한다. 이 글의 도식은 2.17.0 으로 만들었고, 타입 수와 단축키는 버전에 따라 다르다. 2026-12-30 기준 최신인 3.5.0 은 ERD·class·tree·timeline·waterfall 을 더해 타입이 10종이고, `architecture` 는 자동 배치도 고를 수 있다.

## 결론부터

- 정보량은 **같았다** — 노드 9개, 화살표 8개
- 차이는 **검증**이다. Archify는 선이 겹치면 반려하고, Mermaid는 그냥 그린다
- 대신 Archify는 **약 800KB**, Mermaid는 2.4KB + CDN

아래에 같은 도식을 두 방식으로 나란히 놓았다. 직접 비교해보면 된다.

## 소재 — dotfiles 설치 스크립트의 분기

`install.sh` 에 다이어그램 도구를 설치하는 블록을 넣었다.
무인 실행(launchd)에서도 죽지 않아야 해서 가드를 세 겹 뒀다.

- 이미 설치돼 있으면 건너뛴다 — 매번 네트워크를 타지 않도록
- `npx` 가 PATH에 없으면 생략한다 — launchd 환경엔 nvm이 안 잡힌다
- 설치가 실패해도 `||` 로 받아 스크립트 전체를 죽이지 않는다

이 분기를 그림으로 그리면 아래와 같다.

### Mermaid로 그린 것

```mermaid
flowchart LR
    sync([dotfiles-sync<br/>launchd 무인 실행]) --> block["install.sh<br/>archify 블록"]
    block --> present{"이미 설치됨?"}

    present -->|있음| skip[/"건너뜀<br/>버전만 출력"/]
    present -->|없음| npxok{"npx 있음?"}

    npxok -->|없음| nonpx[/"npx 없음<br/>설치 생략"/]
    npxok -->|있음| install["npx skills add"]

    install -->|성공| ready[("스킬 사용 가능")]
    install -.->|"실패 시 || 로 흡수"| failed[/"설치 실패<br/>exit 0 유지"/]
```

코드 9줄이다. 텍스트라 글 고치듯 고친다.

### Archify로 그린 것

같은 9개 노드, 같은 8개 화살표다.

<div class="archify"
     data-src="/assets/diagrams/type-workflow.html"
     data-title="Archify workflow 도식 — dotfiles 설치 스크립트의 분기"
     style="--archify-h: 700px">
</div>

레인 4개로 나뉜다. <kbd>/</kbd> 로 노드를 찾고, 노드를 클릭하면 상·하류가 추적된다.
정보는 위 Mermaid와 같은데 읽는 방식이 다르다.

## 어떻게 그리나 — JSON을 쓰면 렌더러가 그린다

`workflow` 타입에서는 좌표를 직접 찍지 않는다. 격자 번호와 관계만 쓰면 배치는 렌더러가 맡는다.
아래에 나오는 「겹침 반려를 고쳐 통과하기까지」 도식의 실제 소스 일부다.

```json
{
  "schema_version": 2,
  "diagram_type": "workflow",
  "meta": { "title": "...", "quality_profile": "showcase" },
  "lanes": [
    { "id": "gate", "label": "검증 게이트" },
    { "id": "geo",  "label": "기하 조정 시도", "variant": "exception" }
  ],
  "nodes": [
    { "id": "validate", "lane": "gate", "col": 1,
      "type": "security", "label": "validate", "sublabel": "검사 9개" }
  ],
  "edges": [
    { "from": "validate", "to": "reject", "label": "실패", "variant": "security" }
  ]
}
```

- `lane` × `col` 이 격자다. 픽셀이 아니라 칸 번호다
- `type` 은 `frontend` `backend` `database` `cloud` `security` `messagebus` `external` 7종
- `variant` 로 강조·보안·점선을 준다
- 선이 어디로 돌아갈지는 **쓰지 않는다** — 렌더러가 정하고, 겹치면 반려한다

만든 뒤 두 명령을 거친다. 위 JSON 은 일부라 그대로는 통과하지 않는다. 스킬에 든 완성된 예제로 먼저 돌려 본다. `SKILL.md` 가 있는 스킬 폴더에서 실행한다. 위치는 에이전트마다 다르고, 전역으로 설치한 Codex 라면 `~/.agents/skills/archify` 다.

```bash
cd ~/.agents/skills/archify
node bin/archify.mjs validate workflow examples/agent-tool-call.workflow.json --quality showcase --json
node bin/archify.mjs deliver  workflow examples/agent-tool-call.workflow.json /tmp/foo.html --quality showcase --json
```

`validate` 가 통과해야 `deliver` 가 HTML을 내놓는다.
실패하면 이전 산출물이 그대로 남는다 — 깨진 그림으로 덮어쓰지 않는다.

## 이 글에서 쓴 타입 5종

타입마다 필드가 다르다. 격자를 주는 방식이 다르기 때문이다.

| 타입 | 좌표를 주는 법 | 쓰는 곳 |
|---|---|---|
| `workflow` | `lane` × `col` | 프로세스, 승인, CI/CD |
| `architecture` | `pos [x,y]` 절대좌표 | 시스템 구성, 인프라 |
| `sequence` | `y` (세로가 시간) | API 호출, 요청 생애주기 |
| `dataflow` | `stage` × `row` | 파이프라인, ETL, 계보 |
| `lifecycle` | `lane` × `col` + 상태 타입 | 상태 전이, 재시도 |

`workflow` 는 맨 위 설치 흐름도가 그 예다. 나머지 넷을 하나씩 그렸다.

### architecture — 배포 구조

<div class="archify"
     data-src="/assets/diagrams/type-architecture.html"
     data-title="Archify architecture 도식 — 블로그 배포 구조"
     style="--archify-h: 620px">
</div>

2.17.0 에서 절대좌표를 직접 줘 그렸다. `boundaries` 로 "GitHub 인프라" 같은 영역을 감쌀 수 있다.

### sequence — 독자가 글을 열 때

<div class="archify"
     data-src="/assets/diagrams/type-sequence.html"
     data-title="Archify sequence 도식 — 독자가 글을 열 때"
     style="--archify-h: 620px">
</div>

세로축이 시간이다. 지연 로드가 언제 일어나는지 이 타입이 가장 잘 보여준다.

### dataflow — 마크다운이 HTML이 되기까지

<div class="archify"
     data-src="/assets/diagrams/type-dataflow.html"
     data-title="Archify dataflow 도식 — 마크다운이 HTML이 되기까지"
     style="--archify-h: 520px">
</div>

`stage`(열) × `row`(행)로 준다. 변환 단계가 명확할 때 쓴다.

### lifecycle — 글 한 편의 상태

<div class="archify"
     data-src="/assets/diagrams/type-lifecycle.html"
     data-title="Archify lifecycle 도식 — 글 한 편의 상태"
     style="--archify-h: 560px">
</div>

`type` 이 `start` / `active` / `success` / `failure` 로 나뉜다.
**`failure` 에서 활성 상태로 돌아가는 전이가 있어야 "복구 가능"으로 읽힌다** —
빠뜨리면 막다른 길이 된다.

## 독자가 만질 수 있는 것

생성된 HTML에 뷰어가 들어 있다. 저자가 따로 만들지 않는다.

| 조작 | 키 |
|---|---|
| 노드 검색 | <kbd>/</kbd> |
| 경로 탐침 (A에서 B까지) | <kbd>R</kbd> |
| 역할 비교 렌즈 | <kbd>L</kbd> |
| 전체 지도 | <kbd>M</kbd> |
| 테마 전환 | <kbd>T</kbd> |
| 도식 안내 | <kbd>?</kbd> |

노드를 클릭하면 `Upstream` / `Downstream` 으로 상·하류가 추적된다.
**저자가 쓴 관계만 따라간다** — 없는 연결을 지어내지 않는다.

주소로도 상태를 고정할 수 있다. `#focus=<id>`, `#route=<a>~<b>`, `#view=<id>` 같은
프래그먼트가 붙으면 그 상태로 열린다. 글에서 특정 지점을 링크로 가리킬 수 있다는 뜻이다.

## 실측 비교

맨 위 흐름도를 두 방식으로 그렸을 때의 값이다. 브라우저에서 직접 쟀다.

| 구분 | Mermaid | Archify |
|---|---|---|
| 노드 / 화살표 | 9 / 8 | **9 / 8** |
| 소스 | 9줄 | JSON 약 90줄 |
| 렌더 크기 | 792 × 199 | 1390 × 924 |
| 파일 | 2.4KB | 약 800KB |
| 외부 의존 | mermaid CDN | **0개** |
| 겹침 검사 | 없음 | 있음 |

**정보량이 같다**는 게 핵심이다. Archify가 더 깊어 보이는 건
lane·phase·group 같은 배치 장치와 하단 카드 때문이지, 내용이 많아서가 아니다.

높이 차이도 같은 이유다. Mermaid는 `LR`로 한 줄에 늘어놓고,
Archify는 레인으로 층층이 쌓는다. 같은 9개 노드인데 세로가 4배 넘게 차이 난다.

## 겹침을 기계가 잡는다는 것

Archify로 그릴 때 1차에 반려당했다.

```
[composition/ambiguous-corridor] edges[3] "npx-install" 이
edges[6] "present-skip" 과 55px 회랑을 공유함 (최소 8px)
좌표 [486,385] -> [486,440]
```

두 화살표가 같은 `x=486` 세로줄로 내려가 시각적으로 합쳐진다는 뜻이다.
**픽셀 좌표까지 찍어준다.** 그 뒤 과정이 아래 도식이다.

<div class="archify"
     data-src="/assets/diagrams/archify-repair-loop.html"
     data-title="Archify 도식 — 겹침 반려를 고쳐 통과하기까지"
     style="--archify-h: 680px">
</div>

- 1차 — `bias` 조정 → 변화 없음. 이 라우트는 bias를 안 본다
- 2차 — `channelX` 조정 → 다른 에러로 이동
- 3차 — `fromSide`/`toSide` 추가 → 여전히 실패
- 4차 — **기하 조정을 포기**하고 노드를 `col 3`에서 `col 2`로 옮김 → 통과

배울 점은 4차에 있었다. 스킬 문서에 이런 규칙이 있다.

> 2라운드 연속으로 오류 수가 개선되지 않으면 멈추고 진단을 그대로 보고하라.

그 지점에서 원인이 드러났다. **선이 겹친 것은 증상이고, 원인은 배치였다.**
같은 레인의 두 노드가 나란히 예외 레인으로 떨어지는 배치였다. 기하를 만지는 세 번의 시도로는 풀리지 않았고, 노드를 옮기자 통과했다.

Mermaid였다면 이 겹침을 아무도 안 알려준다. 눈으로 보고 알아채야 한다.
글은 한 번 올리면 남는데, 겹친 채로 남는다.

## 자기 글에 붙이는 코드

산출물은 외부 의존이 없는 HTML 한 장이라 iframe 으로 넣는다. 문제는 **다크모드**다. 페이지가 `body` 의 클래스로 테마를 바꿔도 iframe 안쪽은 그 클래스를 볼 수 없다. 그대로 두면 뷰어가 OS 설정을 따라가 어두운 페이지에 흰 도식이 뜬다.

Archify 뷰어는 주소의 `?theme=` 를 저장된 값이나 OS 설정보다 먼저 본다. 그래서 테마가 바뀔 때 주소를 다시 준다.

```html
<iframe class="archify" title="설치 흐름도" loading="lazy" sandbox="allow-scripts"
        data-src="/foo.html" style="width:100%; height:640px; border:0"></iframe>

<script>
  function syncTheme() {
    const theme = document.body.classList.contains('dark-theme') ? 'dark' : 'light';
    document.querySelectorAll('iframe.archify').forEach((frame) => {
      frame.src = frame.dataset.src + '?theme=' + theme;
    });
  }
  document.getElementById('btn-theme').addEventListener('click', () => {
    document.body.classList.toggle('dark-theme');   // 이미 토글 코드가 있으면 이 줄은 뺀다
    syncTheme();
  });
  syncTheme();
</script>
```

- `dark-theme` 과 `btn-theme` 은 자기 페이지의 클래스와 버튼 이름으로 바꾼다. 기존 토글이 있으면 클래스가 바뀐 **뒤에** `syncTheme()` 이 불려야 한다
- 이 글의 도식 파일로 돌려 보니 버튼을 누를 때 `?theme=light` 가 `?theme=dark` 로 바뀌고 도식 배경도 함께 바뀌었다
- 파일이 약 800KB 라 `loading="lazy"` 로 화면에 가까워질 때 받게 한다
- 기본 색이 페이지와 안 맞으면 산출물에 `<style>` 을 덧대 색 변수를 덮어쓴다. 스킬을 직접 고치지 않으므로 업데이트와 부딪치지 않는다

## 그래서 언제 뭘 쓰나

이 블로그에 이미 있는 인라인 SVG 는 그대로 두고 용도를 나눴다.

| 쓰는 곳 | 도구 |
|---|---|
| 본문 중간의 짧은 설명 도식 | 인라인 SVG |
| 코드 펜스로 빠르게 | Mermaid |
| 독자가 탐색해야 하는 큰 도식 | Archify |

셋째 줄이 이번에 생겼다. 노드가 20개를 넘거나 경로를 따라가며 봐야 하는 도식,
그리고 **겹침을 기계가 잡아줘야 할 만큼 복잡한 것**에만 쓴다.

## 정리

- 같은 도식에서 **정보량은 동일**했다 — 9노드 8엣지
- 차이는 검증이다. Archify는 픽셀 단위로 겹침을 잡고 수정 가능한 항목을 같이 준다
- 대가는 크기(도식 하나에 약 800KB)와 작성 비용(JSON + 검증 루프)이다
- **기하를 만지기 전에 배치를 의심하라** — 세 번 헛발질하고 배웠다

Mermaid를 버릴 이유는 없다. 이 글의 첫 도식도 Mermaid다.
