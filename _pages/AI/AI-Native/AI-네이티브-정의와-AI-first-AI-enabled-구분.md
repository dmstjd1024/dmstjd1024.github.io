---
title:  "AI 네이티브 1편 · 정의와 AI-first·AI-enabled 구분"
subtitle: "합의된 정의는 없고, 제품 정의 중 CRV·IBM 은 AI 를 빼면 제품이 성립하는지로 구분한다"
description: "합의된 정의는 없고, 제품 정의 중 CRV·IBM 은 AI 를 빼면 제품이 성립하는지로 구분한다"
categories:
  - AI

date: 2026-12-17 09:01
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/claude_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/claude_card.png"
---
## 결론부터

- **"AI-native" 에는 합의된 정의가 없다.** [Ericsson 백서](https://ericsson.com/en/reports-and-papers/white-papers/ai-native)는 개념이 "still does not have a clear definition" 이라고 쓰고, [Splunk 블로그](https://www.splunk.com/en_us/blog/learn/ai-native)는 "yet to agree on a universally accepted definition" 이라고 쓴다. 통신망 쪽 ITU-T 보고서도 범위와 구성 요소에 "no consensus" 라고 적는다.
- 제품·기업 쪽에서 정의 문장을 낸 자료 가운데 CRV 와 IBM 은 같은 시험을 쓴다. **AI 를 빼도 제품이 성립하는가**.
- Intel Capital 은 AI-first 와 AI-native 를 기존 프로세스를 자동화하는지, 프로세스를 바꾸는지로 가른다. AI-first 가 어디에 놓이는지는 이 때문에 출처마다 갈린다.
- 두 기준은 같은 제품에 다른 답을 낸다. 자동완성 기능인 Cursor Tab 은 AI 를 빼면 남는 것이 없지만, 코드를 쓰는 절차를 바꾸지는 않는다. [판정 순서와 적용 예](#제품에-적용하면-기준마다-다른-칸에-들어간다)를 바로 아래에 적었다.
- 같은 단어가 6G 네트워크 설계, 사람의 역량, 회사 전략도 가리킨다.
- 단어를 처음 쓴 사람은 이 글이 확인한 범위에서 찾지 못했다.

아래 제품·기업 쪽 정의는 전부 벤더나 투자사가 자기 입장에서 쓴 것이다. "X사는 이렇게 정의한다" 로 읽어야 하고, 업계 합의가 아니다.

## 제품에 적용하면 기준마다 다른 칸에 들어간다

자기 제품을 분류할 때는 이 순서로 묻는다. 출처의 정의를 판정용으로 옮긴 이 글의 해석이다.

1. **대상을 정한다** — 기능 하나인가, 제품 전체인가. 같은 회사 제품도 어디까지 보느냐에 따라 답이 달라진다
2. **AI 호출이 모두 실패한다고 놓는다** — 그 상태로 사용자가 제품을 쓰는 가장 중요한 이유를 해낼 수 있는지 본다
3. **도입 전후의 사용자 단계를 적어 비교한다** — 같은 단계를 대신하거나 빨리 하면 자동화이고, 단계가 사라지거나 순서가 바뀌면 프로세스가 바뀐 것이다

2번의 답은 세 갈래다. CRV 는 셋으로, IBM 은 둘로 나눈다.

| AI 를 모두 껐을 때 | CRV | IBM |
|---|---|---|
| 가장 중요한 일을 전혀 못 한다 | AI-native | AI-native |
| 되지만 눈에 띄게 나빠진다 | AI-first | 따로 이름 붙이지 않는다 |
| 끝까지 해낸다. 핵심 가치가 AI 를 붙이기 전부터 있었다 | AI-enabled | AI-augmented |

3번은 Intel Capital 의 기준이고, 묻기 전에 볼 조건이 둘 있다. AI 가 주력 제품에 의미 있게 들어 있어야 하고, 그 AI 가 여러 모델·데이터·외부 도구를 묶은 복합 시스템(compound AI systems)이어야 한다. 원문은 LLM API 를 단순히 한 번 부르는 것과 구분한다. 주력 제품이 아니라 기존 업무에 AI 를 전략적으로 들인 단계는 AI-enabled 이고, 웹사이트 챗봇처럼 사소한 일에만 쓰면 AI 가 거의 없는 전통 회사로 본다. 두 조건을 넘은 제품만 3번으로 가른다. 기존 프로세스를 자동화하면 AI-first, 프로세스 자체를 바꾸면 AI-native 다.

[4편](/AI/AI-Native/제품-설계-패턴과-실패-사례.html)에서 다룬 두 제품과 가상의 예 하나에 대 봤다. 분류는 이 글의 해석이고, 두 회사나 인용한 출처가 이렇게 말한 것은 아니다. 두 제품의 AI 가 복합 시스템인지는 확인하지 않았다. 그래서 Intel Capital 열은 이 조건을 넘었다고 놓은 결과다.

| 대상 | AI 를 빼면 남나 (CRV) | AI 가 주력 제품에 들어 있고, 프로세스가 바뀌나 (Intel Capital, 복합 시스템이라고 놓음) |
|---|---|---|
| Cursor Tab (자동완성 기능 하나) | 제안을 만드는 모델이 곧 기능이라 남는 것이 없다 → AI-native | AI 가 곧 기능이다. 개발자가 코드를 쓰고 제안을 받아들이는 절차는 그대로다 → AI-first |
| Notion (문서 도구 전체) | 문서를 쓰고 정리하는 기능은 남는다 → AI-enabled | 공개된 글만으로는 정할 수 없다. AI 가 주력 제품에 의미 있게 들어 있지 않다고 보면 AI-first 도 AI-native 도 아니다. 들어 있다고 보면, 에이전트가 기존 정리 작업을 대신하면 AI-first, 그 단계를 없애면 AI-native |
| 가상의 상담 도구. AI 가 문의를 분류하고, 멈추면 사람이 직접 분류한다 | 상담은 되지만 밀린다 → AI-first | AI 가 주력 제품인 상담 도구 안에 들어 있고, 분류 단계를 대신할 뿐이다 → AI-first |

**Cursor Tab 은 한 기준에서 AI-native 이고 다른 기준에서 AI-first 다.** 그래서 이름을 고르기 전에 어떤 기준을 쓰는지부터 밝혀야 한다.

2번의 결과는 설계에도 쓰인다. 끝까지 해내는 제품은 AI 가 멈췄을 때 보여 줄 기본 화면이 있다. 나머지 둘은 장애 때의 동작을 따로 만들어야 한다.

## CRV 와 IBM 의 제품 정의는 "AI 를 빼면 남는가"로 모인다

**CRV 와 IBM 은 용어는 다르지만 같은 질문으로 선을 긋는다.**

CRV([What is AI-native](https://www.crv.com/content/what-is-ai-native), 2026-03-31)는 세 단계로 나눈다. 투자사 CRV 가 자사 사이트에 올린 가이드다.

- AI-native — "isn't a feature or an enhancement, but the architectural foundation on which the entire product depends." AI 가 기능이나 개선이 아니라 제품 전체가 기대는 구조적 토대라는 뜻이다. AI 를 뺐을 때 "Not degrade, not lose a nice feature, but stop working entirely" 여야 한다고 쓴다. 나빠지는 정도가 아니라 아예 멈춘다는 뜻이다.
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

Intel Capital([An Investor Search for an AI-Native Company](https://www.intelcapital.com/an-investor-search-for-an-ai-native-company/), 2025-07-23, Assaf Araki)은 회사를 네 단계로 나눈다. AI 가 거의 없는 전통 회사, AI-enabled, AI-first, AI-native 순서다. AI-first 와 AI-native 는 이렇게 가른다.

> "while AI-First automates existing processes, AI-Native disrupts the process."

AI-first 는 기존 프로세스를 자동화하고, AI-native 는 프로세스 자체를 바꾼다는 뜻이다. AI-enabled 는 기존 사업의 일부에 AI 를 도입해 효율을 높이는 회사로 설명한다.

세 출처를 나란히 놓으면 이렇다.

| 출처 | AI-native | 그 아래 |
|---|---|---|
| CRV (2026-03-31) | AI 없이는 제품이 깨진다 | AI-first 는 나빠져도 일부 가치가 남고, AI-enabled 는 AI 를 빼도 산다 |
| IBM (2026-02-03) | AI 는 떼어낼 수 있는 부품이 아니다 | AI-augmented 는 AI 가 보조 도구다 |
| Intel Capital (2025-07-23) | 프로세스를 바꾼다 | AI-first 는 기존 프로세스를 자동화한다 |

## AI-first 용례가 더 일찍 확인되고, 출처마다 다른 것을 가리킨다

**이 글이 확인한 용례 중에서는 AI-first 가 AI-native 보다 이르고, 같은 단어가 출처마다 다른 대상을 가리킨다.**

- Google (Sundar Pichai, [2016-04-28](https://blog.google/alphabet/this-years-founders-letter/)) — "We will move from mobile first to an AI first world." 컴퓨팅이 넘어가는 방향을 말한 것이고, 제품 구조를 정의한 문장은 아니다
- CRV (2026) — AI 를 제품과 의사결정의 중심에 뒀지만 반드시 그 구조 위에 세워진 것은 아닌 회사
- Intel Capital (2025) — 기존 프로세스를 자동화하는 회사
- Tim O'Reilly ([2025-05-28](https://www.oreilly.com/radar/ai-first-puts-humans-first)) — 언론에서 "AI 로 사람을 대체한다" 는 뜻으로 쓰이게 됐다고 본다. 그는 자기 제품 개발 방식에는 "AI native" 를 선호하고, "AI native does not mean AI only" 라고 쓴다.

AI-first 하나에 네 가지 용법이 있다. 두 단어의 구분에 합의가 없다는 말은 이런 뜻이다.

## 6G·사람·회사 전략도 같은 단어를 쓴다

**제품 이야기가 아닌 문서에서 "AI-native" 를 만나면 앞의 기준을 대지 않는다.**

| 대상 | 출처 | 묻는 것 |
|---|---|---|
| 제품·회사 | CRV, IBM | AI 를 빼도 성립하는가 |
| 6G 네트워크 | [ITU-R](https://www.itu.int/dms_pubrec/itu-r/rec/m/R-REC-M.2160-0-202311-I!!PDF-E.pdf), [ITU-T](https://www.itu.int/en/ITU-T/focusgroups/ainn/Documents/Concepts_characteristics_definitions_AINTN.pdf), [3GPP](https://www.3gpp.org/news-events/3gpp-news/calgary-videos) | 어느 계층·수명주기까지 AI 를 전제로 설계하는가 |
| 사람 | 과학기술정보통신부 ([재게재 기사](https://dazabi.com/insurance_magazine/article.php?id=19813), 2026-05-06. 원문은 열지 못했다) | AI 를 일상적으로 활용하는 인재인가 |
| 회사 전략 | SK텔레콤 ([보도자료](https://news.sktelecom.com/en/2787), 2026-03-02) | 조직·문화·인프라를 AI 중심으로 바꾸는가 |

6G 쪽에는 "빼면 남는가" 라는 질문 자체가 없다. 3GPP 의 SA 의장은 인터뷰에서 "it does not mean putting AI into every network function" 이라고 선을 긋는다.

이 글이 확인한 가장 이른 AI-native 용례도 통신 쪽이다. 2022년 11월의 [ITU-R 보고서 M.2516-0](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-M.2516-2022-PDF-E.pdf) 절 제목에 "AI-native air interface" 가 있다. 이때 이미 쓰였다는 뜻이고, 이것이 기원인지는 확인하지 못했다.

## 내가 쓴 판별 기준과 같은 모양이다

앞서 쓴 [AI 코드 자동 배포 게이트에 예측력과 신호 수를 함께 넣은 이유](/AI/Claude/도구인가-일하는-방식이-바뀐-것인가.html)에서 나는 자동화를 이렇게 갈랐다. **껐을 때 그동안의 판단을 이어받을 수 있으면 도구고, 이어받을 수 없으면 일하는 방식이 바뀐 것이다.**

쇼핑몰 재입고 알림은 멈춰도 사이트에 직접 들어가면 되므로 도구였다. 야간 자율 개선 루프는 내가 코드를 보고 고칠지 정하던 단계를 없앴으므로 뒤쪽이었다. CRV·IBM 처럼 한 요소를 빼고 남는 것을 보는 질문이다. 다만 내 업무 절차를 두고 한 질문이고 제품을 분류하려던 것은 아니었다.

## 그럼 AI-enabled 는 덜 된 단계인가

**제거 기준이 가르는 것은 등급이 아니라 구조의 차이다.**

단계로 읽기 쉬운 이유는 있다. Intel Capital 은 네 단계로 쓰고, CRV 는 세 용어를 "a spectrum of how deeply AI shapes a company's architecture and operations" 라고 부른다. AI 가 구조에 얼마나 깊이 들어가는지의 스펙트럼이라는 뜻이다. 그런데 CRV 가 세 용어를 정의한 문단은 깊이를 말할 뿐 낫다거나 못하다고 하지 않는다. 다만 같은 페이지의 맺음말은 AI-native 를 택하면 겉에만 AI 를 얹어서는 따라 할 수 없는 구조적 우위가 생긴다고 쓴다. 이것은 투자사의 평가다.

깊이와 완성도는 다르다. AI 를 빼도 사는 제품은 AI 가 틀리거나 멈췄을 때 돌아갈 곳이 있다. AI 를 빼면 깨지는 제품은 그 대가로 돌아갈 곳이 없다. 앞의 내 글이 이 대가를 보여준다. 야간 루프에서는 테스트와 백테스트 지표로 배포 여부를 판정하는 게이트가 사람을 대신했다. 게이트가 틀렸을 때 잡아줄 것이 없었고, 그래서 게이트를 무엇으로 삼는지가 그 시스템의 실질적인 한계가 됐다. 돌아갈 곳을 없앤 쪽이 더 앞선 것이 아니라, 다른 위험을 진 것이다.

그래서 어느 쪽이 맞는지는 제품이 무엇을 해야 하는지에 달려 있다. 이 글의 해석이고, 인용한 자료가 이렇게 말하는 것은 아니다.

## 한계

- 정의 문장을 직접 인용한 제품 쪽 자료는 CRV, IBM, Intel Capital 세 곳이다. a16z 와 Sequoia 의 글은 AI-native 를 쓰지만 정의 문장이 없어 인용하지 않았다.
- Gartner, Nokia 의 정의는 원문을 열지 못해 넣지 않았다.
- 제거 기준은 "핵심 가치가 무엇인가" 를 먼저 정해야 돌아간다. 정의 문장은 그 판단을 읽는 사람에게 넘긴다. 이 글의 해석이다.
- 날짜는 각 페이지가 표시한 발행일이다.

## 정리

- AI-native 의 정의는 출처마다 다르고 합의는 없다. 벤더와 투자사의 정의라는 점을 같이 읽는다.
- 제품 쪽에서는 CRV 와 IBM 이 "AI 를 빼도 제품이 성립하는가" 로 가르고, Intel Capital 은 "프로세스를 바꾸는가" 로 가른다.
- 이 글이 확인한 용례 중에서는 AI-first 가 AI-native 보다 이르고, 출처마다 다른 것을 가리킨다.
- 같은 단어가 6G 네트워크, 사람, 회사 전략도 가리키므로, 읽을 때는 무엇의 정의인지를 먼저 본다.
- Cursor Tab 처럼 두 기준의 답이 다른 제품이 있다. 어떤 기준과 어떤 범위로 판단했는지를 같이 적는다.
- 제거 기준이 가르는 것은 등급이 아니라 구조의 차이다.

### 연재 목록

1. AI 네이티브 1편 · 정의와 AI-first·AI-enabled 구분 (이 글)
2. [AI 네이티브 2편 · spec 주도 개발과 AI 네이티브 SDLC](/AI/AI-Native/spec-주도-개발과-AI-네이티브-SDLC.html)
3. [AI 네이티브 3편 · 생산성 실측 연구](/AI/AI-Native/AI-코딩-생산성-실측-연구-비교.html)
4. [AI 네이티브 4편 · 제품 설계 패턴과 실패 사례](/AI/AI-Native/제품-설계-패턴과-실패-사례.html)
5. [AI 네이티브 5편 · 조직·채용 주장의 근거](/AI/AI-Native/AI-네이티브-조직-채용-주장의-근거.html)
6. [AI 네이티브 6편 · Copilot 실험과 DORA 설문의 수치](/AI/AI-Native/Copilot-현장-실험과-DORA-설문의-수치.html)
7. [AI 네이티브 7편 · AI 가 쓴 코드의 보안·품질 연구](/AI/AI-Native/AI-가-쓴-코드의-보안-품질-연구.html)
