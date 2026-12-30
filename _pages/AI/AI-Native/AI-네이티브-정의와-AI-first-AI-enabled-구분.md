---
title:  "AI 네이티브 1편 · 정의와 AI-first·AI-enabled 구분"
subtitle: "합의된 정의는 없고, 제품 정의 중 CRV·IBM 은 AI 를 빼면 제품이 성립하는지로 구분한다"
description: "합의된 정의는 없고, 제품 정의 중 CRV·IBM 은 AI 를 빼면 제품이 성립하는지로 구분한다"
categories:
  - AI

date: 2026-12-17 09:01
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/claude_card.png"
---
## 결론부터

- **"AI-native" 에는 합의된 정의가 없다.** Ericsson 백서는 개념이 "still does not have a clear definition" 이라고 쓰고, Splunk 블로그는 "yet to agree on a universally accepted definition" 이라고 쓴다. 통신망 쪽 ITU-T 보고서도 범위와 구성 요소에 "no consensus" 라고 적는다.
- 제품·기업 쪽에서 정의 문장을 낸 자료 가운데 CRV 와 IBM 은 같은 시험을 쓴다. **AI 를 빼도 제품이 성립하는가**.
- Intel Capital 은 AI-first 와 AI-native 를 기존 프로세스를 자동화하는지, 프로세스를 바꾸는지로 가른다. AI-first 가 어디에 놓이는지는 이 때문에 출처마다 갈린다.
- 두 기준은 같은 제품에 다른 답을 낸다. 자동완성 기능인 Cursor Tab 은 AI 를 빼면 남는 것이 없지만, 코드를 쓰는 절차를 바꾸지는 않는다. [아래에서 직접 적용해 봤다](#제품에-적용하면-기준마다-다른-칸에-들어간다).
- 같은 단어가 6G 네트워크 설계, 사람의 역량, 회사 전략도 가리킨다.
- 단어를 처음 쓴 사람은 이 글이 확인한 범위에서 찾지 못했다.

아래 제품·기업 쪽 정의는 전부 벤더나 투자사가 자기 입장에서 쓴 것이다. "X사는 이렇게 정의한다" 로 읽어야 하고, 업계 합의가 아니다.

## CRV 와 IBM 의 제품 정의는 "AI 를 빼면 남는가"로 모인다

**CRV 와 IBM 은 용어는 다르지만 같은 질문으로 선을 긋는다.**

CRV([What is AI-native](https://www.crv.com/content/what-is-ai-native), 2026-03-31)는 세 단계로 나눈다. 투자사 CRV 가 자사 사이트에 올린 가이드다.

- AI-native — "isn't a feature or an enhancement, but the architectural foundation on which the entire product depends." AI 가 기능이나 개선이 아니라 제품 전체가 기대는 구조적 토대라는 뜻이다. FAQ 는 "AI-native products break without AI" 라고 쓴다. AI 가 없으면 깨진다.
- AI-first — "made AI central to their product and decision-making," "but weren't necessarily founded on that architecture." AI 를 제품과 의사결정의 중심에 뒀지만 반드시 처음부터 그 구조 위에 세워진 것은 아니다. FAQ 는 "would degrade, but could still deliver some value" 라고 쓴다. 나빠지지만 가치는 일부 남는다.
- AI-enabled — "where the core value proposition existed before AI was added and would survive without it." 핵심 가치가 AI 를 붙이기 전부터 있었고 AI 를 빼도 살아남는다.

IBM([What is AI-native?](https://www.ibm.com/think/topics/ai-native), 2026-02-03)은 두 단계로 나눈다. IBM Think 의 설명 페이지다.

- "AI-augmented systems rely on AI as a supporting tool, whereas AI-native systems are AI-driven at their core." AI 를 보조 도구로 쓰는 시스템과 핵심이 AI 로 움직이는 시스템을 가른다.
- "designed from the ground up with AI as a core component, not bolted on later as a mere feature." 처음부터 AI 를 핵심 구성 요소로 설계했고, 나중에 기능으로 덧댄 것이 아니다.
- "The AI cannot be a removable component." AI 가 떼어낼 수 있는 부품이면 안 된다.

CRV 의 AI-enabled 와 IBM 의 AI-augmented 는 이름이 다르지만 가리키는 쪽이 같다. AI 를 빼도 제품이 돌아가는 쪽이다. IBM 은 이 구분을 "mobile native" 에 비유하기도 한다. 스마트폰용으로 설계된 앱과 데스크톱 앱을 가르던 말과 같은 방식이라는 것이다.

이 글이 확인한 자료 중에서는 이 두 곳이 가장 직접적으로 겹친다. 다만 투자사 한 곳과 벤더 한 곳이 각자 내린 정의라서, 두 곳이 겹친다는 사실이 업계 합의를 뜻하지는 않는다.

## Intel Capital 은 다른 축을 쓴다

**Intel Capital 은 AI-first 와 AI-native 를 프로세스가 바뀌는지로 가른다.**

Intel Capital([An investor's search for an AI-native company](https://www.intelcapital.com/an-investor-search-for-an-ai-native-company/), 2025-07-23, Assaf Araki)은 회사를 네 단계로 나눈다. AI 가 거의 없는 전통 회사, AI-enabled, AI-first, AI-native 순서다. AI-first 와 AI-native 는 이렇게 가른다.

> "while AI-First automates existing processes, AI-Native disrupts the process."

AI-first 는 기존 프로세스를 자동화하고, AI-native 는 프로세스 자체를 바꾼다는 뜻이다. AI-enabled 는 기존 사업의 일부에 AI 를 도입해 효율을 높이는 회사로 설명한다.

세 출처를 나란히 놓으면 이렇다.

| 출처 | AI-native | 그 아래 |
|---|---|---|
| CRV (2026-03-31) | AI 없이는 제품이 깨진다 | AI-first 는 나빠져도 일부 가치가 남고, AI-enabled 는 AI 를 빼도 산다 |
| IBM (2026-02-03) | AI 는 떼어낼 수 있는 부품이 아니다 | AI-augmented 는 AI 가 보조 도구다 |
| Intel Capital (2025-07-23) | 프로세스를 바꾼다 | AI-first 는 기존 프로세스를 자동화한다 |

CRV 와 IBM 은 "빼면 어떻게 되나" 를 묻고, Intel Capital 은 "프로세스가 바뀌나" 를 묻는다. 한 제품이 어느 칸에 들어가는지는 어느 축을 쓰느냐에 따라 달라질 수 있다.

## 제품에 적용하면 기준마다 다른 칸에 들어간다

[4편](/AI/AI-Native/제품-설계-패턴과-실패-사례.html)에서 다룬 두 제품에 기준을 대 봤다. 분류는 이 글의 해석이고, 두 회사나 인용한 출처가 이렇게 말한 것은 아니다.

| 대상 | AI 를 빼면 남나 (CRV·IBM) | 프로세스가 바뀌나 (Intel Capital) |
|---|---|---|
| Cursor Tab (자동완성 기능 하나) | 제안을 만드는 모델이 곧 기능이라 남는 것이 없다 → AI-native | 개발자가 코드를 쓰고 제안을 받아들이는 절차는 그대로다. 입력을 대신한다 → AI-first |
| Notion (문서 도구 전체) | 문서를 쓰고 정리하는 기능은 남는다 → AI-enabled | 에이전트가 기존 정리 작업을 대신하는 데 그치면 AI-first, 그 작업 단계를 없애면 AI-native. 공개된 글만으로는 정할 수 없다 |

**Cursor Tab 은 한 기준에서 AI-native 이고 다른 기준에서 AI-first 다.** 그래서 이름을 고르기 전에 어떤 기준을 쓰는지부터 밝혀야 한다.

자기 제품에 적용할 때는 이 순서로 묻는다.

1. **대상을 정한다** — 기능 하나인가, 제품 전체인가. Notion 도 AI 에이전트 기능만 떼어 보면 첫 번째 칸의 답이 달라진다
2. **AI 호출을 모두 실패시킨다** — 그 상태로 사용자가 제품을 쓰는 가장 중요한 이유를 끝까지 해낼 수 있는지 본다. 해낼 수 있으면 AI-enabled 쪽이다
3. **도입 전후의 사용자 단계를 적어 비교한다** — 같은 단계를 빨리 하면 자동화이고, 단계가 사라지거나 순서가 바뀌면 프로세스가 바뀐 것이다

2번의 결과는 설계에 바로 쓰인다. 해낼 수 있는 제품은 AI 가 멈췄을 때 보여 줄 기본 화면이 있고, 그렇지 않은 제품은 장애 때의 동작을 따로 만들어야 한다.

## AI-first 용례가 더 일찍 확인되고, 출처마다 다른 것을 가리킨다

**이 글이 확인한 용례 중에서는 AI-first 가 AI-native 보다 이르고, 같은 단어가 출처마다 다른 대상을 가리킨다.**

Google 의 Sundar Pichai 는 첫 Founders' Letter([2016-04-28](https://blog.google/alphabet/this-years-founders-letter/))에 "We will move from mobile first to an AI first world." 라고 썼다. 1년 뒤 Google I/O 2017 직후의 글([2017-05-17](https://blog.google/technology/ai/making-ai-work-for-everyone/))에는 "the move from a mobile-first to an AI-first world" 와 "There is still a long way to go before we are truly an AI-first world." 가 있다. 모바일 다음에 오는 컴퓨팅의 방향을 말한 것이고, 제품 구조를 정의한 문장은 아니다.

그 뒤 AI-first 는 이렇게 쓰인다.

- Google (2016·2017) — 컴퓨팅이 모바일 우선에서 AI 우선으로 넘어간다는 전략 방향
- CRV (2026) — AI 를 제품과 의사결정의 중심에 뒀지만 반드시 그 구조 위에 세워진 것은 아닌 회사
- Intel Capital (2025) — 기존 프로세스를 자동화하는 회사
- Tim O'Reilly ([2025-05-28](https://www.oreilly.com/radar/ai-first-puts-humans-first)) — 언론에서 "AI 로 사람을 대체한다" 는 뜻으로 쓰이게 됐다고 본다. 그는 자기 제품 개발 방식에는 "AI native" 를 선호하고, "AI native does not mean AI only" 라고 쓴다.

AI-first 하나에 네 가지 용법이 있다. 이것이 AI-first·AI-native 구분에 합의가 없다는 가장 직접적인 증거다.

## 처음 쓴 사람은 찾지 못했다

**이 글이 확인한 가장 이른 AI-native 용례는 2022-11 이고, 그것이 기원인지는 확인하지 못했다.**

- [ITU-R 보고서 M.2516-0](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-M.2516-2022-PDF-E.pdf) (2022-11) — 절 제목에 "AI-native air interface", "AI-native radio network" 가 있다. 본문에 "will evolve into an AI-native network architecture" 도 있다. 6G 기술 동향 문서다.
- [Ericsson 백서](https://ericsson.com/en/reports-and-papers/white-papers/ai-native) (페이지 메타데이터 2023-03-07) — "AI native is the concept of having intrinsic trustworthy AI capabilities".
- [Splunk 블로그](https://www.splunk.com/en_us/blog/learn/ai-native) (2024-07-15) — "intrinsic and trustworthy AI capabilities" 라는 표현이 Ericsson 문장과 거의 같다. 소프트웨어 쪽 정의 일부가 통신 쪽에서 흘러 들어왔을 가능성이 있지만, 직접 인용 관계는 확인하지 못했다.

"이 시점에 이미 쓰였다" 는 뜻이지 "이때 생겼다" 는 뜻이 아니다. 2018년 강연에서 썼다는 주장 같은 더 이른 후보는 원문을 열지 못해 근거로 쓰지 않는다.

cloud-native 에서 빌려 온 말이라고 명시한 문장도 찾지 못했다. 앞서 본 IBM 이 mobile native 에 비유한 것이 가장 가까운 문장이다. 정황은 있어도 직접 근거는 없으므로, "cloud-native 에서 왔다" 고 쓰지 않는다.

## 같은 단어가 가리키는 대상이 다르다

**제품, 6G 네트워크, 사람, 회사 전략이 모두 "AI-native" 또는 "AI 네이티브" 라고 불린다.**

| 대상 | 출처 | 묻는 것 |
|---|---|---|
| 제품·회사 | CRV, IBM | AI 를 빼도 성립하는가 |
| 6G 네트워크 | ITU-R, ITU-T, 3GPP | 어느 계층·수명주기까지 AI 를 전제로 설계하는가 |
| 사람 | 과학기술정보통신부 | AI 를 일상적으로 활용하는 인재인가 |
| 회사 전략 | SK텔레콤 | 조직·문화·인프라를 AI 중심으로 바꾸는가 |

6G 쪽은 표준 문서와 인터뷰에서 확인된다.

- [ITU-R M.2160-0](https://www.itu.int/dms_pubrec/itu-r/rec/m/R-REC-M.2160-0-202311-I!!PDF-E.pdf) (2023-11) — IMT-2030 이 "an appropriate AI-native new air interface" 를 "expected to consider" 한다고 쓴다. 고려할 것으로 기대한다는 문장이고, 필수 요구로 못 박은 문장은 아니다.
- [ITU-T FG-AINN 기술 보고서](https://www.itu.int/en/ITU-T/focusgroups/ainn/Documents/Concepts_characteristics_definitions_AINTN.pdf) (2025-09) — AI-native 네트워크를 서비스·애플리케이션·기능의 수명주기 전 단계를 AI 가 관리하는 네트워크로 정의하면서, 범위와 구성 요소에는 "no consensus" 라고 적는다. 기고자들이 쓴 보고서이고 ITU 의 공식 권고는 아니다.
- [3GPP 뉴스](https://www.3gpp.org/news-events/3gpp-news/calgary-videos) (기사 2026-11-30) — SA 의장이 인터뷰에서 "it can mean different things to different people", "it does not mean putting AI into every network function" 이라고 말한다. 개인 의견이다.

한국 쪽 용법도 둘로 갈린다.

- 과학기술정보통신부 — "AI를 스마트폰이나 인터넷처럼 일상적으로, 본능적으로 활용하는 인재" ([재게재 기사](https://dazabi.com/insurance_magazine/article.php?id=19813), 2026-05-06). 정책브리핑 원문은 열지 못했고, 이 문장은 2차 재게재 기준이다.
- SK텔레콤 — "AI Native" 혁신 전략을 발표하고 "we will transform our organizational culture to be AI Native" 라고 밝혔다 ([보도자료](https://news.sktelecom.com/en/2787), 2026-03-02).

제품 쪽 정의에 쓰는 "빼면 남는가" 는 6G 문서에서는 질문 자체가 아니다. 6G 쪽은 AI 를 어디까지 넣느냐를 묻고, 3GPP 의장은 "모든 기능에 AI 를 넣는 것" 이 아니라고 선을 긋는다. 같은 글자가 다른 질문에 답하고 있다.

## 내가 쓴 판별 기준과 같은 모양이다

앞서 쓴 [AI 코드 자동 배포 게이트에 예측력과 신호 수를 함께 넣은 이유](/AI/Claude/도구인가-일하는-방식이-바뀐-것인가.html)에서 나는 기능 개수가 아니라 하나의 질문으로 갈랐다. **그것을 껐을 때 예전 방식으로 돌아갈 수 있으면 도구이고, 돌아갈 곳이 없으면 일하는 방식이 바뀐 것이다.**

그 글에서 이 질문을 적용한 두 쪽은 이렇다.

- 쇼핑몰 재입고 알림 같은 크롤러 — 안 울려도 사이트에 직접 들어가면 되므로 도구였다
- 야간 자율 개선 루프 — 내가 매일 코드를 보고 고칠지 판단하던 단계가 없어졌으므로 선을 넘었다

CRV 의 "would survive without it", IBM 의 "cannot be a removable component" 와 모양이 같다. 둘 다 대상에서 한 요소를 빼고, 남는 것이 있는지를 본다.

다만 같은 주장을 하는 것은 아니다. 내 글의 질문은 내 업무 절차에 대한 것이었고 제품을 분류하려던 것이 아니었다. 이 모양이 겹친다는 것까지만 말할 수 있다.

## 그럼 AI-enabled 는 덜 된 단계인가

**제거 기준이 가르는 것은 등급이 아니라 구조의 차이다.**

단계로 읽기 쉬운 이유는 있다. Intel Capital 은 네 단계로 쓰고, CRV 는 세 용어를 "a spectrum of how deeply AI shapes a company's architecture and operations" 라고 부른다. AI 가 구조에 얼마나 깊이 들어가는지의 스펙트럼이라는 뜻이다. 그런데 CRV 페이지는 AI-enabled 가 더 낫다거나 못하다는 표현을 쓰지 않는다. 깊이를 말할 뿐 완성도를 말하지 않는다.

깊이와 완성도는 다르다. AI 를 빼도 사는 제품은 AI 가 틀리거나 멈췄을 때 돌아갈 곳이 있다. AI 를 빼면 깨지는 제품은 그 대가로 돌아갈 곳이 없다. 앞의 내 글이 이 대가를 보여준다. 야간 루프에서는 테스트와 백테스트 지표로 배포 여부를 판정하는 게이트가 사람을 대신했다. 게이트가 틀렸을 때 잡아줄 것이 없었고, 그래서 게이트를 무엇으로 삼는지가 그 시스템의 실질적인 한계가 됐다. 돌아갈 곳을 없앤 쪽이 더 앞선 것이 아니라, 다른 위험을 진 것이다.

그래서 어느 쪽이 맞는지는 제품이 무엇을 해야 하는지에 달려 있다. 이 글의 해석이고, 인용한 자료가 이렇게 말하는 것은 아니다.

## 한계

- 정의 문장을 직접 인용한 제품 쪽 자료는 CRV, IBM, Intel Capital 세 곳이다. a16z 와 Sequoia 의 글은 AI-native 를 쓰지만 정의 문장이 없어 인용하지 않았다.
- Gartner, Nokia 의 정의는 원문을 열지 못해 넣지 않았다.
- 제거 기준은 "핵심 가치가 무엇인가" 를 먼저 정해야 돌아간다. 정의 문장은 그 판단을 읽는 사람에게 넘긴다. 이 글의 해석이다.
- 날짜는 각 페이지가 표시한 발행일이다. Ericsson 은 페이지 메타데이터 기준이고, 이후 수정됐다.

## 정리

- AI-native 의 정의는 출처마다 다르고 합의는 없다. 벤더와 투자사의 정의라는 점을 같이 읽는다.
- 제품 쪽에서는 CRV 와 IBM 이 "AI 를 빼도 제품이 성립하는가" 로 가르고, Intel Capital 은 "프로세스를 바꾸는가" 로 가른다.
- 이 글이 확인한 용례 중에서는 AI-first 가 AI-native 보다 이르고, 출처마다 다른 것을 가리킨다.
- 같은 단어가 6G 네트워크, 사람, 회사 전략도 가리키므로, 읽을 때는 무엇의 정의인지를 먼저 본다.
- Cursor Tab 처럼 두 기준의 답이 다른 제품이 있다. 어떤 기준과 어떤 범위로 판단했는지를 같이 적는다.
- 제거 기준은 단계가 아니라 구조를 가른다.

### 연재 목록

1. AI 네이티브 1편 · 정의와 AI-first·AI-enabled 구분 (이 글)
2. [AI 네이티브 2편 · spec 주도 개발과 AI 네이티브 SDLC](/AI/AI-Native/spec-주도-개발과-AI-네이티브-SDLC.html)
3. [AI 네이티브 3편 · 생산성 실측 연구](/AI/AI-Native/AI-코딩-생산성-실측-연구-비교.html)
4. [AI 네이티브 4편 · 제품 설계 패턴과 실패 사례](/AI/AI-Native/제품-설계-패턴과-실패-사례.html)
5. [AI 네이티브 5편 · 조직·채용 주장의 근거](/AI/AI-Native/AI-네이티브-조직-채용-주장의-근거.html)
6. [AI 네이티브 6편 · Copilot 실험과 DORA 설문의 수치](/AI/AI-Native/Copilot-현장-실험과-DORA-설문의-수치.html)
7. [AI 네이티브 7편 · AI 가 쓴 코드의 보안·품질 연구](/AI/AI-Native/AI-가-쓴-코드의-보안-품질-연구.html)
