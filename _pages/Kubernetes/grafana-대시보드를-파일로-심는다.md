---
title:  "Grafana 대시보드를 ConfigMap으로 등록하고 하위 경로 로그인 반복 해결하기"
subtitle: "라벨을 붙인 ConfigMap을 사이드카가 읽어 대시보드로 등록한다. 하위 경로에서 로그인이 반복될 때는 root_url을 실제 외부 주소로 맞춘다"
description: "라벨을 붙인 ConfigMap을 사이드카가 읽어 대시보드로 등록한다. 하위 경로에서 로그인이 반복될 때는 root_url을 실제 외부 주소로 맞춘다"
categories:
  - Kubernetes
tags:
  - 로깅·모니터링
  - 쿠버네티스 오브젝트
  - 타임아웃·재시도

date: 2026-08-28
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/grafana_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/grafana_card.png"
---
## 한 줄로

- **대시보드 자동 등록** — 대시보드 JSON 을 ConfigMap 으로 만들고 `grafana_dashboard=1` 라벨을 붙인다
- **로그인하면 다시 로그인 화면** — Grafana 의 `root_url` 을 브라우저가 쓰는 실제 주소로 바꾼다
- **라이브 화면의 값이 멈춤** — 경로에 있는 모든 프록시의 WebSocket 유휴 제한을 확인한다

## 대시보드를 화면에서 만들면 클러스터와 함께 사라진다

화면에서 만든 대시보드는 기본적으로 Grafana 의 내부 DB 에 저장된다. 나는 [회사마다 클러스터를 따로 띄우는](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html) 환경이라 같은 대시보드를 클러스터 수만큼 다시 만들어야 하고, 클러스터를 다시 만들면 사라진다. 그래서 JSON 파일로 두고 설치할 때 넣었다.

## ConfigMap 에 라벨을 붙이면 사이드카가 읽는다

`kube-prometheus-stack` 으로 깐 Grafana 에는 사이드카(같은 파드에 붙는 보조 컨테이너)가 있다. [Grafana 차트 문서](https://github.com/grafana-community/helm-charts/blob/main/charts/grafana/README.md)에 따르면 이 컨테이너가 ConfigMap 을 지켜보다가 지정한 라벨이 붙은 것을 골라 대시보드 폴더에 쓴다.

```bash
name=overview
file=./overview.json      # Grafana 에서 내보낸 대시보드 JSON

kubectl create configmap "grafana-dashboard-${name}" \
  --from-file="${name}.json=${file}" \
  --namespace monitoring --dry-run=client -o yaml | \
kubectl label --local -f - grafana_dashboard="1" -o yaml | \
kubectl apply -f -
```

`kubectl create configmap` 에는 라벨 옵션이 없다. 그래서 YAML 만 만들고(`--dry-run=client`), 서버에 묻지 않고 라벨을 붙인 뒤(`--local`) 적용한다. 다시 실행해도 같은 결과가 된다.

Grafana API 토큰이 필요 없고 Grafana 가 먼저 떠 있지 않아도 된다. 대신 Kubernetes 에 ConfigMap 을 만들 권한이 필요하다.

### 대시보드가 안 보이면

```bash
kubectl -n monitoring get configmap -l grafana_dashboard=1        # 라벨이 붙었는가
kubectl -n monitoring get pod -l app.kubernetes.io/name=grafana \
  -o jsonpath='{.items[0].spec.containers[*].name}'                # 사이드카 이름
kubectl -n monitoring logs <grafana 파드> -c <사이드카 이름>        # 파일을 썼는가
```

- **네임스페이스** — 차트 값에 따라 사이드카가 자기 네임스페이스만 볼 수 있다. Grafana 와 같은 곳에 만들거나 검색 범위를 설정한다
- **`metadata.annotations: Too long`** — `kubectl apply` 는 매니페스트 전체를 [애노테이션에 복사해 둔다](https://kubernetes.io/docs/reference/labels-annotations-taints/#kubectl-kubernetes-io-last-applied-configuration). 애노테이션 한도(262144바이트)를 넘는 큰 대시보드는 여기서 실패한다. 마지막 줄을 `kubectl apply --server-side -f -` 로 바꾸면 이 복사본을 만들지 않는다
- **경고만 찍고 넘어가는 스크립트** — 내가 쓴 설치 스크립트는 대시보드 폴더가 없으면 `Dashboard directory not found` 경고만 남기고 설치를 성공으로 끝낸다. ConfigMap 이 하나도 없다면 설치 로그에서 이런 경고부터 찾는다
- **화면에서 고친 내용** — 파일로 등록한 대시보드는 화면에서 고쳐도 [원본 파일에 자동으로 저장되지 않는다](https://grafana.com/docs/grafana/latest/administration/provisioning/). 원본 JSON 을 고친다

## 로그인하면 다시 로그인 화면으로 돌아왔다

Ingress 뒤의 `/grafana` 경로에 붙였더니 로그인이 계속 반복됐다. 비밀번호 오류는 뜨지 않았다. Grafana 가 아는 주소와 브라우저의 주소가 달랐다.

```
브라우저가 쓰는 주소  : http://<서버>:20001/grafana
Grafana 가 아는 주소  : localhost 기준
```

`root_url` 은 [브라우저에서 Grafana 에 접근하는 전체 주소](https://grafana.com/docs/grafana/latest/setup-grafana/configure-grafana/)다. 하위 경로로 노출하면 그 경로까지 적어야 한다.

프록시가 경로를 떼는지에 따라 [설정이 달라진다](https://grafana.com/tutorials/run-grafana-behind-a-proxy/).

| 프록시가 넘기는 경로 | `root_url` | `serve_from_sub_path` |
|---|---|---|
| `/grafana` 를 떼고 넘김 | 하위 경로까지 포함한 외부 주소 | `false` (기본값) |
| `/grafana` 를 그대로 넘김 | 하위 경로까지 포함한 외부 주소 | `true` |

Ingress 가 경로를 떼는 구성이라면 첫 번째 줄이고, Helm 값으로는 이렇게 쓴다(예시).

```yaml
grafana:
  grafana.ini:
    server:
      root_url: "http://grafana.example.com:20001/grafana/"
```

내가 바꾼 것은 `root_url` 뿐이다. `localhost` 대신 환경별 설정에 적은 외부 주소를 설치 스크립트까지 넘기도록 고쳤고, 로그인 반복이 사라졌다. 내 구성은 Ingress 가 경로를 떼면서 `serve_from_sub_path` 도 `true` 인 상태로 남아 있어 위 표의 조합과는 다르다. 새로 만든다면 표를 따른다. 쿠키와 리다이렉트 중 어느 쪽이 직접 원인이었는지는 따로 나눠 확인하지 않았다.

## 라이브 대시보드의 값이 조용히 멈췄다

화면은 그대로인데 숫자만 바뀌지 않고 에러도 없다면, 프록시가 유휴 WebSocket 을 끊었는지 본다. Ingress 만이 아니라 **경로에 있는 모든 프록시**의 제한 시간을 확인하고, 목표보다 짧은 곳을 늘린다. 겪은 과정과 설정 값은 [Ingress 글](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html)에 적었다.

## 정리

- 대시보드는 JSON 파일을 원본으로 두고 라벨 붙은 ConfigMap 으로 넣는다
- 하위 경로에 붙일 때는 `root_url` 을 브라우저 주소와 맞추고, 프록시가 경로를 떼는지 확인한다
- 로그인 반복과 멈춘 화면은 둘 다 에러가 뜨지 않는다. 앱보다 **앞단 프록시와 앱이 아는 주소**를 먼저 본다

같이 읽을 글:
[kube-prometheus-stack 을 폐쇄망에 설치하기](/Kubernetes/모니터링은-한-덩어리로-깔린다.html) ·
[Ingress 하위 경로로 Prometheus·Grafana 노출하기](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html)
