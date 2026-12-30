---
title:  "Ingress 하위 경로로 Grafana·Prometheus 노출하고 리다이렉트 반복 해결하기"
subtitle: "Grafana·Prometheus·Kubernetes Dashboard를 한 포트로 노출하고, Prometheus의 routePrefix를 제거해 리다이렉트 루프를 해결했다"
description: "Grafana·Prometheus·Kubernetes Dashboard를 한 포트로 노출하고, Prometheus의 routePrefix를 제거해 리다이렉트 루프를 해결했다"
categories:
  - Kubernetes
tags:
  - 쿠버네티스 오브젝트
  - Prometheus
  - 타임아웃·재시도

date: 2026-08-28
last_modified_at: 2026-12-30
redirect_from:
  - /Kubernetes/쿠버네티스-대시보드란.html
thumbnail: "/assets/img/thumbnail/nginx_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/nginx_card.png"
---
## 한 줄로

**회사마다 포트를 10개만 쓰는 구성에서, 관측 도구 3종을 포트 하나의 하위 경로로 모았다.**

하위 경로로 앱을 노출할 때는 **요청 경로의 접두어를 프록시가 뗄지 앱이 직접 처리할지 하나만 고른다.** 둘 다 하면 리다이렉트가 끝없이 반복되거나 404 가 난다. Ingress 가 떼면 Prometheus 의 `routePrefix` 는 `/` 로 둔다. 링크를 만드는 데 쓰는 바깥 주소는 이와 별개다. Prometheus 는 `externalUrl`, Grafana 는 `root_url` 로 알려준다.

## 회사마다 포트를 10개씩 나눠 쓴다

[클러스터 구성 글](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html)에서 봤듯, 이 시스템은 회사마다
쿠버네티스 클러스터를 통째로 하나씩 띄운다. 서버는 한 대다.

그래서 회사마다 **포트를 10개씩** 떼어준다. 서비스마다 포트를 열면 이 10개가 금방 찬다.

| 용도 | 노출 방식 |
|---|---|
| Kubernetes Dashboard · Grafana · Prometheus | Ingress 포트 하나에 `/grafana` 같은 경로를 붙인다 |
| 블록체인 RPC 와 탐색기 | 서비스마다 별도 포트 |

관측 도구 3종에도 번호는 잡아 뒀지만 그 포트로는 들어갈 수 없다. 이 글은 첫 줄을 다룬다.

## NodePort 대신 Ingress

쿠버네티스에서 서비스를 밖으로 여는 방법은 크게 둘이다.

| 구분 | NodePort | Ingress |
|---|---|---|
| 방식 | 서비스마다 포트 하나 | **경로로 갈라 하나의 포트 공유** |
| 3종 노출 시 | 포트 3개 | **포트 1개** |
| 필요한 것 | 없음 | Ingress 컨트롤러 |

Ingress 는 **HTTP 레벨에서 경로를 보고 뒤로 넘겨주는** 문지기다. Besu RPC도 HTTP·WebSocket을
지원하므로 프로토콜상 불가능한 것은 아니다. 여기서는 관측 도구 3종에만 적용했다.

결과적으로 이렇게 들어간다.

```
{Ingress포트}/grafana      → grafana-svc:80
{Ingress포트}/prometheus   → prometheus-svc:9090
{Ingress포트}/kube-dashboard/
```

**관측 도구를 보려고 열어야 하는 포트가 3개에서 1개로 줄었다.**

## 앱이 하위 경로를 모르면 Ingress 에서 떼어 준다

경로로 갈라 보내기만 해서는 화면이 열리지 않을 수 있다.

`{포트}/grafana/foo` 로 요청이 오면 Ingress 는 Grafana 에게 넘긴다. 그런데 **경로를 그대로**
넘기면 Grafana 는 `/grafana/foo` 라는 주소를 받는다. 하위 경로를 처리하도록 설정하지 않은
Grafana 에 그런 경로는 없다. 404 다.

방법은 둘이다. 앱이 하위 경로를 직접 처리하게 설정하거나, 넘기기 전에 Ingress 가 떼어 준다.
여기서는 Ingress 가 떼는 쪽을 썼다.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: grafana
  namespace: monitoring
  annotations:
    nginx.ingress.kubernetes.io/rewrite-target: /$2
spec:
  ingressClassName: nginx
  rules:
  - http:
      paths:
      - path: /grafana(/|$)(.*)
        pathType: ImplementationSpecific
        backend:
          service:
            name: grafana-svc
            port:
              number: 80
```

이름과 네임스페이스는 예시다. Ingress 는 서비스와 같은 네임스페이스에 만든다. Prometheus 는 이름과 경로를 바꾸고 서비스를 `prometheus-svc`, 포트를 9090 으로 적은 Ingress 를 따로 만든다.

정규식 괄호가 두 개다.

| 괄호 | 잡는 것 | 예 (`/grafana/d/abc`) |
|---|---|---|
| `(/|$)` — `$1` | 구분자 | `/` |
| `(.*)` — `$2` | **나머지 전부** | `d/abc` |

`rewrite-target: /$2` 는 **두 번째 괄호만 남긴다**는 뜻이다. `/grafana/d/abc` 가
`/d/abc` 로 바뀌어 Grafana 에 도착한다.

`(/|$)` 가 `/` 뿐 아니라 **문자열 끝**(`$`)도 허용하는 게 포인트다. 이게 없으면
`/grafana` (뒤에 슬래시 없이)로 들어온 요청이 매칭되지 않는다.

`pathType: ImplementationSpecific` 인 이유도 여기 있다. 표준 타입인 `Prefix` 나 `Exact` 는
**정규식을 해석하지 않는다.** 정규식을 쓰려면 "구현체(nginx)에 맡긴다" 고 선언해야 한다.

## 양쪽이 경로를 다루면 리다이렉트가 반복된다

Prometheus 화면이 열리지 않고 리다이렉트만 반복됐다. `routePrefix=/prometheus` 설정과 Ingress 의 `rewrite-target: /$2` 가 충돌했다.

원인이 명확하다. **Ingress 와 Prometheus 가 둘 다 경로를 손대고 있었다.**

Prometheus 에는 `routePrefix` 라는 설정이 있다. "나는 `/prometheus` 아래에 있다" 고
알려주는 값이다. 하위 경로에 앱을 붙일 때 흔히 쓴다.

그런데 Ingress 도 같은 일을 하고 있었다. 접두어를 **떼어내서** 넘기고 있었으니, 앱은
접두어가 없는 요청을 받는다. 그 상태에서 앱이 "나는 `/prometheus` 아래 있어야 해" 라고
믿으면 이렇게 된다.

```
브라우저 → /prometheus
Ingress  → 접두어 떼고 / 로 전달
Prometheus → "접두어가 빠졌네" → /prometheus 로 리다이렉트
브라우저 → /prometheus        ← 처음으로 돌아옴
```

**끝나지 않는다.** 브라우저는 리다이렉트를 계속 따라가다 결국 에러를 낸다.
당시 수정 기록에는 `/prometheus/graph` 가 반복된다고 적었지만, 실제 응답 코드와 `Location` 헤더로 확인하지는 않았다.
Prometheus 가 접두어를 붙여 돌려보내는 것은 [루트 경로 `/` 뿐이다](https://github.com/prometheus/prometheus/blob/main/web/web.go). `/graph` 처럼 접두어가 빠진 다른 경로는 404 가 난다. 그래서 위 흐름은 루트 경로로 그렸다.

해법은 둘 중 하나를 포기하는 것이다. Ingress 가 떼어내든지, 앱이 접두어를 알든지.
여기서는 **`routePrefix=/prometheus` 를 없애고 Ingress 쪽에 맡겼다.**

### routePrefix 와 externalUrl 은 다른 값이다

`routePrefix` 를 지우는 것으로 리다이렉트는 멈춘다. 그런데 Prometheus 가 만드는 링크까지 맞으려면 바깥 주소도 알려 줘야 한다. 두 값은 [Prometheus Operator 문서](https://github.com/prometheus-operator/prometheus-operator/blob/main/Documentation/api-reference/api.md)에서 이렇게 나뉜다.

| 설정 | 뜻 | Ingress 가 접두어를 뗄 때 |
|---|---|---|
| `externalUrl` | 밖에서 접근하는 주소. 링크를 만들 때 쓴다 | `http://<서버>:<Ingress포트>/prometheus` |
| `routePrefix` | Prometheus 가 실제로 요청을 받는 경로 | `/` |

`kube-prometheus-stack` 의 값으로 쓰면 이렇다(예시).

```yaml
prometheus:
  prometheusSpec:
    externalUrl: "http://monitoring.example.com:20001/prometheus"
    routePrefix: /
```

**Prometheus 를 직접 실행한다면 `--web.route-prefix` 를 비워 두면 안 된다.** [`--web.route-prefix` 의 기본값은 `--web.external-url` 의 경로](https://prometheus.io/docs/prometheus/latest/command-line/prometheus/)라서, 바깥 주소에 `/prometheus` 를 적는 순간 같은 충돌이 다시 생긴다. `/` 를 직접 적는다. 이 Helm 차트는 기본값이 이미 `/` 다.

내 구성은 `externalUrl` 을 `/prometheus` 로 둔 채 `routePrefix` 만 지웠다. 위 예시는 이 값을 전체 주소로 적은 형태다.

배운 것은 이거다. **프록시가 넘기는 경로와 앱이 아는 경로가 맞아야 한다.** 프록시와 앱이 각자 옳은 일을
해도, 서로 어긋나면 순환이 된다. 여기서는 Ingress 가 접두어를 떼고 Prometheus 는 `/` 에서 요청을 받게 했다.

이때 Grafana 의 로그인 반복도 함께 고쳤다. 고친 곳은 `root_url` 이고, 설정 방법은 [Grafana 글](/Kubernetes/grafana-대시보드를-파일로-심는다.html)에 적었다.

**하위 경로에 앱을 붙일 때는 그 앱이 "자기 주소" 를 어떻게 아는지 확인해야 한다.**
Prometheus 는 `externalUrl` 과 `routePrefix`, Grafana 는 `root_url` 이다.

## WebSocket 제한 시간은 경로 위의 모든 프록시를 본다

Grafana 라이브 대시보드는 **WebSocket**(연결을 열어둔 채 서버가 값을 밀어주는 방식)으로 갱신된다. 이 연결이 끊겨서 프록시의 제한 시간을 1시간으로 늘렸다. Ingress 에는 이 두 줄을 넣었다.

```yaml
nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
```

Ingress 앞에 nginx 가 한 겹 더 있어서 두 곳을 함께 고쳤다. [`proxy_read_timeout`](https://nginx.org/en/docs/http/websocket.html) 은 백엔드에서 이 시간 동안 아무것도 오지 않으면 연결을 닫는 값이다. 프록시가 여러 겹이면 **가장 짧은 제한이 먼저 연결을 끊는다.**

| 프록시 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 앞단 nginx | 120초 | 3600초 |
| Ingress | 지정하지 않음(기본 60초) | 3600초 |

당시 수정 기록에는 유휴 연결이 끊긴다고 적었지만, **끊긴 정확한 원인은 확인하지 못했다.** Grafana Live 는 지표가 바뀌지 않아도 25초마다 핑을 보낸다. 당시 쓴 9.5.5 는 [핑 간격을 따로 정하지 않고](https://github.com/grafana/grafana/blob/v9.5.5/pkg/services/live/live.go#L285-L290), 라이브러리의 [기본값이 25초다](https://github.com/centrifugal/centrifuge/blob/v0.25.0/handler_websocket.go#L74-L78). 핑이 정상으로 오면 60초 제한도 차지 않는다.

그래서 같은 증상이면 값을 늘리기 전에 두 가지를 먼저 본다.

- 각 프록시의 에러 로그에 `upstream timed out` 이 있는가 — 있으면 그 프록시의 제한 시간에 걸린 것이다
- 브라우저 개발자 도구의 네트워크 탭에서 WebSocket 메시지가 25초 안팎으로 계속 오는가 — 오다가 멈췄다면 제한 시간보다 핑이 멈춘 이유를 찾는다

## HTTPS 로 뜨는 백엔드는 프로토콜을 따로 알려준다

Kubernetes Dashboard(v2 계열)는 앞의 둘과 달리 **자기 자신이 HTTPS 로 뜬다.** ingress-nginx 는 백엔드에 기본으로 HTTP 를 쓰므로 그대로 붙이면 통신이 되지 않는다. [`backend-protocol`](https://kubernetes.github.io/ingress-nginx/user-guide/nginx-configuration/annotations/#backend-protocol) 을 지정한다.

```yaml
nginx.ingress.kubernetes.io/backend-protocol: "HTTPS"
nginx.ingress.kubernetes.io/rewrite-target: /$2
```

자체 서명 인증서를 쓰는 백엔드여도 `proxy-ssl-verify` 의 기본값이 off 라서 연결은 된다. 검증까지 하려면 CA 를 함께 지정해야 한다.

대시보드 로그인에는 ServiceAccount 의 토큰을 쓴다. **브라우저 주소가 `https://` 여야 로그인된다.** [HTTP 는 `localhost` 와 `127.0.0.1` 만 허용된다](https://github.com/kubernetes/dashboard/blob/v2.7.0/docs/user/accessing-dashboard/README.md#login-not-available). 위의 `backend-protocol` 은 Ingress 와 대시보드 사이에만 적용되므로, 서버 주소로 접속하려면 브라우저 쪽에도 TLS 가 필요하다. 노드의 80번에 연결한 호스트 포트로는 TLS 가 되지 않는다. HTTPS 는 노드의 443번에 연결한 호스트 포트로 받고 Ingress 에 인증서를 설정한다. 이 프로젝트는 443번도 회사별 대역의 다른 포트에 연결해 두었다(클러스터 글의 설정 예시에는 이 줄을 생략했다). 앞단 nginx 에서 TLS 를 종료하고 80번으로 넘겨도 된다. 어느 쪽이든 `externalUrl` 과 `root_url` 도 실제로 접속하는 `https://` 주소와 포트로 맞춘다. 예제에 흔한 `cluster-admin` 은 시크릿 읽기와 삭제까지 되는 전권이다. 보기만 할 용도면 기본 역할 `view` 를 연결한다.

```bash
kubectl -n kubernetes-dashboard create token <서비스 계정>
```

Kubernetes Dashboard 는 이제 [보관(archived) 상태로 더 이상 유지보수되지 않는다](https://github.com/kubernetes/dashboard). 저장소는 대안으로 Headlamp 를 권한다.

## Ingress 컨트롤러 자체는 어떻게 깔리나

Ingress 는 규칙일 뿐이고, 그 규칙을 실행할 **컨트롤러**가 따로 필요하다. 여기서는 nginx 를 쓴다.

```bash
--set controller.image.registry=localhost:5001
--set controller.image.image=ingress-nginx/controller
--set controller.image.tag=v1.9.4
--set controller.image.digest=""
--set controller.admissionWebhooks.patch.image.registry=localhost:5001
--set controller.admissionWebhooks.patch.image.digest=""
--set controller.kind=DaemonSet
--set controller.hostNetwork=true
--set controller.dnsPolicy=ClusterFirstWithHostNet
--set controller.service.type=ClusterIP
```

뒤의 네 줄은 접속 경로 때문에 필요하다. 클러스터 글의 구성은 호스트 포트를 kind 노드의 80번에 연결한다. 그래서
`hostNetwork` 를 켜 컨트롤러가 노드의 80번에서 직접 듣게 한다. 차트 기본값은 `hostNetwork: false` 에 `LoadBalancer` 서비스라, 그대로 두면 노드의 80번에서 듣는 것이 없다.

앞의 여섯 줄은 폐쇄망이라 이미지 출처를 로컬 레지스트리로 바꾸는 설정이다. `digest` 를 비우는 줄도 필요하다.
이 차트(4.8.3)는 이미지 주소 뒤에 원본의 다이제스트(이미지 내용의 해시)를 붙인다. 로컬 레지스트리에 다시 올린
이미지의 다이제스트가 원본과 다르면 받아 오지 못한다. 웹훅 인증서를 만드는 이미지도 따로 바꿔야 한다.

ingress-nginx 는 [2026년 3월까지만 유지보수하고 그 뒤로는 새 버전을 내지 않는다](https://www.kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/)고 밝혔다. 새로 고른다면 다른 컨트롤러나 Gateway API 구현을 본다. 애노테이션 이름은 컨트롤러마다 다르지만, 접두어를 한쪽만 다뤄야 한다는 점은 같다.

## 여기서 걸린 것 — 실패해도 넘어간다

설치 호출부가 이렇게 돼 있다.

```bash
bash "$SCRIPT_DIR/12-install-ingress-controller.sh" ... || {
  echo "⚠️ ... non-critical, continuing..."
}
```

**Ingress 컨트롤러가 안 깔려도 클러스터는 `ACTIVE` 로 기록된다.**

그런데 이건 다른 부가 컴포넌트가 실패한 것과 무게가 다르다. Ingress 가 없으면
**Grafana·Prometheus·대시보드 3개가 전부 접근 불가**가 된다. 이 셋은 자기 포트로는 접근할 수 없기 때문이다.

셋을 포트 하나에 몰았더니, **그 하나가 무너지면 셋이 같이 무너지는** 구조가 됐다.
그래서 Ingress 컨트롤러 설치 실패는 경고로 넘기지 말고, 최소한 클러스터 상태에 남겨야 한다.

## 정리

- 관측 도구 3종은 자기 포트 대신 **Ingress 경로로 접근한다** — 여는 포트 3개 → 1개
- Besu RPC도 HTTP·WebSocket을 지원하지만, 이 프로젝트에서는 별도 포트로 노출했다
- 앱이 하위 경로를 모르면 **Ingress 에서 경로를 재작성한다.** 앱이 직접 처리하게 설정했다면 떼지 않는다
- `(/|$)` 로 **슬래시 없는 요청**까지 받고, `pathType: ImplementationSpecific` 이라야
  정규식이 해석된다
- ⚠️ **프록시가 넘기는 경로와 앱의 경로 설정이 맞아야 한다.** Ingress 와 Prometheus 가 둘 다 손대서
  **무한 리다이렉트**가 났다 (`routePrefix` 제거로 해결). 바깥 주소는 `externalUrl` 에 따로 적는다
- Grafana WebSocket 이 끊겨 **앞단 nginx 와 Ingress 의 제한 시간을 함께** 3600초로 늘렸다. 끊긴 정확한 원인은
  확인하지 못했다. 같은 증상이면 프록시 로그와 WebSocket 메시지부터 본다
- ⚠️ 실패해도 `ACTIVE` 다. 그런데 Ingress 는 **혼자 죽으면 셋이 같이 죽는다**

같이 읽을 글:
[kube-prometheus-stack 을 폐쇄망에 설치하기](/Kubernetes/모니터링은-한-덩어리로-깔린다.html) ·
[Grafana 대시보드를 ConfigMap 으로 등록하기](/Kubernetes/grafana-대시보드를-파일로-심는다.html) ·
[회사별로 kind 클러스터를 분리하는 구성](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html)
