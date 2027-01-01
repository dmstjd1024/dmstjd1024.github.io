---
title:  "GitHub Actions와 CodePipeline의 구성·과금 비교"
subtitle: "GitHub Actions는 러너 실행 시간, CodePipeline V1은 활성 파이프라인 수, V2는 액션 실행 시간을 기준으로 과금한다"
description: "GitHub Actions는 러너 실행 시간, CodePipeline V1은 활성 파이프라인 수, V2는 액션 실행 시간을 기준으로 과금한다"
categories:
  - Git
tags:
  - GitHub Actions
  - CI/CD

date: 2025-05-27
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/github_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/github_card.png"
---
## 결론부터

- **GitHub Actions** — 저장소 안의 YAML 하나로 빌드·테스트까지 끝낼 때 맞다. 러너(작업을 실행하는 서버)가 돈 시간만큼 낸다
- **CodePipeline** — AWS 안에서 소스·빌드·승인·배포 단계를 이어야 할 때 맞다. 파이프라인 요금과 빌드 요금(CodeBuild)이 따로 나온다
- **비용 비교에서 빠뜨리기 쉬운 것** — CodePipeline은 단계를 잇는 서비스다. 빌드를 CodeBuild에 맡기면 그 실행 시간도 더해야 GitHub Actions와 같은 범위가 된다

요금은 모두 2026-12-29에 공식 문서에서 확인한 값이다. 바뀔 수 있으니 계산하기 전에 아래 링크를 다시 본다.

## 구성 요소는 이렇게 대응된다

| 역할 | GitHub Actions | CodePipeline |
|---|---|---|
| 전체 흐름 | Workflow | Pipeline |
| 묶음 | Job | Stage |
| 실제 작업 | Step (셸 명령 또는 Action) | Action |
| 실행 장소 | Runner | CodeBuild, CodeDeploy 등 연결한 서비스 |
| 정의 위치 | 저장소의 `.github/workflows/*.yml` | AWS 쪽 파이프라인 설정 |

이름이 같은 Action이 서로 다른 뜻이다. GitHub에서는 step이 불러 쓰는 재사용 작업이고, CodePipeline에서는 단계 안의 작업 하나다.

<div class="diagram" role="img" aria-label="Workflow, Job, Step 의 포함 관계">
{% include diagrams/gha--concepts.svg %}
</div>

GitHub Actions의 Job은 기본적으로 서로 의존하지 않고 병렬로 실행된다. 순서가 필요하면 `needs`로 묶는다. 한 Job 안의 Step은 같은 러너에서 기본적으로 차례대로 실행된다([GitHub Actions 이해하기](https://docs.github.com/en/actions/get-started/understand-github-actions)).

다음은 push와 PR에서 Node.js 프로젝트를 빌드하는 최소 예시다.

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm        # package-lock.json 기준으로 npm 캐시를 재사용한다
      - run: npm ci
      - run: npm test
      - run: npm run build
```

## 과금 기준이 다르다

| 항목 | 과금 기준 | 단가 | 무료 제공 |
|---|---|---|---|
| GitHub Actions | Job 실행 시간(분 단위 올림) | Linux 2코어 x64 분당 $0.006 | Free 플랜 월 $12, Team 플랜 월 $18 상당 |
| CodePipeline V1 | 활성 파이프라인 수 | 개당 월 $1.00 | 월 1개 |
| CodePipeline V2 | 액션 실행 시간(분 단위 올림) | 분당 $0.002 | 월 100분 |
| CodeBuild | 빌드 시간(분 단위 올림) | `general1.small` 예시 분당 $0.005 | 월 100분 |
| CodeDeploy | EC2·Lambda·ECS 배포 | 추가 요금 없음 | 해당 없음 |

표를 읽을 때 걸리는 조건이 있다.

- GitHub Actions 요금은 비공개 저장소 기준이다. 공개 저장소의 표준 러너와 직접 운영하는 러너(self-hosted)는 무료로 안내돼 있다
- GitHub의 무료 제공량은 분이 아니라 **금액**이다. 단가가 높은 macOS 러너를 쓰면 같은 금액으로 돌릴 수 있는 시간이 줄어든다
- V1의 활성 파이프라인은 만든 지 30일이 지났고 그달에 코드 변경이 한 번 이상 지나간 것이다
- V2는 수동 승인과 커스텀 액션에는 요금을 매기지 않는다
- 파이프라인 종류를 지정하지 않으면 V1으로 만들어진다

출처는 [GitHub Actions 과금](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [러너 단가](https://docs.github.com/en/billing/reference/actions-runner-pricing), [CodePipeline 요금](https://aws.amazon.com/codepipeline/pricing/), [CodeBuild 요금](https://aws.amazon.com/codebuild/pricing/), [CodeDeploy 요금](https://aws.amazon.com/codedeploy/pricing/)이다.

## 월 100회 배포로 계산하면

실제 청구서가 아니라 위 단가를 넣은 **계산 예시**다. 한 번에 빌드 5분이 걸리고, CodePipeline은 소스 1분·빌드 5분·배포 2분짜리 액션 3개로 구성했다고 가정한다. 저장 공간과 로그, 배포 대상 서버 요금은 뺐다.

| 구성 | 계산 | 월 비용 |
|---|---|---|
| GitHub Actions (비공개, Free) | 500분 × $0.006 = $3.00, 무료 $12 안 | $0 |
| CodePipeline V1 + CodeBuild | 파이프라인 1개 무료 + (500 − 100)분 × $0.005 | $2.00 |
| CodePipeline V2 + CodeBuild | (800 − 100)분 × $0.002 + (500 − 100)분 × $0.005 | $3.40 |

V1은 실행 횟수가 늘어도 파이프라인 요금이 그대로다. V2는 액션 수와 실행 시간에 비례한다. 자주 도는 파이프라인 몇 개라면 V1이, 가끔 도는 파이프라인이 여러 개라면 V2가 싸지기 쉽다.

## V1과 V2는 요금만 다른 것이 아니다

V2에만 있는 기능이 필요하면 요금과 상관없이 V2를 골라야 한다. [공식 비교표](https://docs.aws.amazon.com/codepipeline/latest/userguide/pipeline-types-planning.html)에서 자주 걸리는 것은 다음과 같다.

- Git 태그·PR·브랜치·파일 경로로 트리거 거르기
- 파이프라인 변수
- 단계 롤백과 실패 시 자동 재시도
- `QUEUED`, `PARALLEL` 실행 모드

## 정리

- 코드가 GitHub에 있고 빌드·테스트가 중심이면 GitHub Actions로 시작한다
- AWS 배포 단계와 승인·롤백을 AWS 안에서 관리하려면 CodePipeline을 쓴다
- 비용은 월 실행 횟수, 실행당 분, 액션 수를 먼저 적고 CodeBuild까지 더해 비교한다
- CodePipeline을 만들 때는 V1과 V2를 직접 지정한다
