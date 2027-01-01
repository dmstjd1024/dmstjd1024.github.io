---
title:  "Kubernetes 설치 스크립트에서 istiod 준비를 기다린 뒤 다음 단계로 넘어가기"
subtitle: "설치 명령이 끝나도 파드는 아직 뜨는 중일 수 있다. 리소스 생성, Deployment Available, 파드 Ready를 순서대로 기다리게 고쳤다"
description: "설치 명령이 끝나도 파드는 아직 뜨는 중일 수 있다. 리소스 생성, Deployment Available, 파드 Ready를 순서대로 기다리게 고쳤다"
categories:
  - Kubernetes
tags:
  - 쿠버네티스 오브젝트
  - 셸 스크립트

date: 2026-08-28
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/istio_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/istio_card.png"
---
## 한 줄로

`kubectl apply` 가 0 으로 끝났다는 것은 **요청이 접수됐다는 뜻**이다. 설치 CLI 가 0 으로 끝나도 그 뒤에 만들어질 리소스까지 준비됐다는 뜻은 아니다. 다음 컴포넌트가 앞의 것에 기대고 있다면, 스크립트가 준비 상태를 직접 기다려야 한다.

```bash
kubectl -n istio-system wait --for=create deployment/istiod --timeout=180s || exit 1
kubectl -n istio-system wait --for=condition=Available deployment/istiod --timeout=600s || exit 1
kubectl -n istio-system wait --for=condition=Ready pod --all --timeout=300s || exit 1
```

## 문제: Istio 가 뜨기 전에 다음 설치가 시작됐다

클러스터를 만들면 스크립트가 부가 컴포넌트를 순서대로 깔았다. Istio 다음이 Ingress 컨트롤러였다.

```
istioctl operator init   → 오퍼레이터만 준비되면 반환
   ↓  (istiod 는 아직 없거나 뜨는 중)
Ingress 설치 시작        → Istio 가 준비되지 않은 상태에서 진행
```

`istioctl operator init` 은 [오퍼레이터만 설치한다](https://istio.io/v1.20/docs/setup/install/operator/). `istiod`(Istio 의 컨트롤 플레인)는 IstioOperator 리소스를 적용한 뒤에 오퍼레이터가 따로 설치한다. 그래서 명령이 끝난 시점에는 `istiod` 가 아직 없을 수 있고, IstioOperator 리소스를 적용하지 않았다면 기다려도 생기지 않는다.

## 세 단계로 나눠 기다린다

기존 대기는 두 단계뿐이었고 시간도 짧았다. 가운데 단계를 새로 넣고 나머지는 늘렸다.

| 단계 | 확인하는 것 | 제한 시간 |
|---|---|---|
| 파드 등장 | 리소스가 생기기는 했는가 | 60초 → 180초 |
| `istiod` Available | 컨트롤 플레인이 요청을 받을 수 있는가 | 신규, 최대 10분 |
| 네임스페이스 전체 파드 Ready | 나머지도 준비됐는가 | 180초 → 300초 |

표의 첫 단계는 당시 스크립트가 파드를 기준으로 본 것이다. 맨 위 명령은 같은 자리에서 `istiod` Deployment 가 생겼는지를 본다. 마지막 단계의 `pod --all` 은 실행한 순간에 있는 파드만 기다린다. 나중에 생길 Deployment 가 더 있다면 `istiod` 처럼 이름을 적어 따로 기다린다.

**첫 단계를 빼면 안 된다.** `kubectl wait --for=condition=...` 은 대상이 아직 없으면 기다리지 않고 `no matching resources found` 나 `NotFound` 로 바로 실패한다. 그래서 "생길 때까지" 와 "준비될 때까지" 를 나눈다.

최근 kubectl 은 [`--for=create`](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_wait/) 로 생성을 기다릴 수 있다. 이 옵션이 없는 버전이면 직접 반복한다. 아래는 예시다.

```bash
wait_created() {   # wait_created <네임스페이스> <리소스> <초>
  local deadline=$(( $(date +%s) + $3 ))
  until kubectl -n "$1" get "$2" >/dev/null 2>&1; do
    [ "$(date +%s)" -ge "$deadline" ] && { echo "$2 가 생기지 않았다" >&2; return 1; }
    sleep 2
  done
}

wait_created istio-system deployment/istiod 180 || exit 1
```

## Running 이 아니라 Available 을 본다

- `Running` — 컨테이너 프로세스가 시작됐다. 안에서 아직 초기화 중일 수 있다
- `Ready` — 그 파드의 readiness 검사가 통과했다
- `Available` — Deployment 가 필요한 만큼의 파드를 준비 상태로 유지하고 있다

다음 컴포넌트가 기대는 것이 특정 서비스라면, 전체 파드보다 **그 Deployment 의 Available** 을 먼저 기다리는 편이 뜻이 분명하다. 실패했을 때도 무엇이 안 떴는지 바로 보인다.

readiness 검사가 없는 컨테이너는 시작하자마자 Ready 가 된다. 이런 대상은 `wait` 이 통과해도 안심할 수 없다.

## 시간 초과를 무시하지 않는다

기다리는 코드를 넣어도 결과를 버리면 소용이 없다. 내가 본 상위 스크립트는 부가 컴포넌트의 설치 실패를 경고로만 남기고 계속 진행했다.

```bash
bash install-istio.sh || echo "non-critical, continuing..."
```

다음 단계가 이 컴포넌트에 기댄다면 멈춰야 한다. 정말 없어도 되는 것만 넘어가고, **왜 없어도 되는지**를 주석으로 남긴다. 이 부분은 고치지 않았다.

## 트래픽이 Istio 를 지나지 않아도 필드는 채워야 했다

이 구성에서 Fabric 트래픽은 Istio 를 지나지 않았다. 그래도 피어 리소스의 `spec.istio.hosts` 와 `port` 는 비워 둘 수 없었다. **앵커 피어**(조직을 대표해 다른 조직과 통신하는 피어)를 등록하는 hlf-operator CLI 의 `kubectl hlf channel addanchorpeer` 가 이 값에서 주소를 읽기 때문이다. 이름만 보고 안 쓰는 설정이라 여겨 지우면 앵커 피어 등록이 깨질 수 있다.

## istioctl operator init 은 이제 쓰지 않는다

Istio 의 클러스터 내 오퍼레이터는 [1.23 에서 폐기 예정이 됐고, 1.24 이상으로 올리려면 다른 설치 방식으로 옮겨야 한다](https://istio.io/latest/blog/2024/in-cluster-operator-deprecation-announcement/). `istioctl install` 과 IstioOperator YAML 파일을 쓰는 방식은 영향을 받지 않는다. 설치 방식이 달라도 다음 단계 전에 준비 상태를 확인하는 원칙은 같다.

## 남는 교훈

**설치 순서를 지킨 것과 준비된 순서를 지킨 것은 다르다.**

- 다음 단계가 무엇을 필요로 하는지 정하고, 그 조건을 기다린다
- 생성, Available, 전체 Ready 를 나눠서 기다리면 어디서 막혔는지 로그로 알 수 있다
- 이미지를 처음 받는 환경에서는 제한 시간을 넉넉하게 잡는다

같이 읽을 글:
[kubectl exec 타임아웃과 재시도](/Infra/kubectl-exec-타임아웃과-재시도.html) ·
[회사별로 kind 클러스터를 분리하는 구성](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html)
