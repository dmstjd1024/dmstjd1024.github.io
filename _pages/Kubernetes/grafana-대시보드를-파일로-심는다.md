---
title:  "블록체인 인프라 10편 · Grafana 대시보드 파일 등록과 하위 경로의 로그인 반복 문제 해결"
subtitle: "Grafana 를 코드로 관리하기"
description: "Grafana 를 코드로 관리하기"
categories:
  - Kubernetes
tags:
  - 로깅·모니터링
  - 쿠버네티스 오브젝트

date: 2026-08-28
thumbnail: "/assets/img/thumbnail/grafana_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/grafana_card.png"
---
## 한 줄로

**Grafana 에 API 를 한 번도 호출하지 않고 대시보드를 등록한다.**

JSON 파일을 ConfigMap 으로 만들고 **라벨 하나(`grafana_dashboard=1`)** 를 붙이면 끝이다.
나머지는 Grafana 옆에 붙은 보조 컨테이너가 알아서 한다.

## 왜 손으로 만들면 안 되나

Grafana 대시보드는 화면에서 클릭으로 만들 수 있다. 문제는 **어디에 저장되느냐**다.

기본 설정에서 대시보드는 Grafana 내부 DB 에 들어간다. 이 시스템에서는 그게 곤란하다.

- 회사마다 클러스터가 따로 뜬다 → **회사 수만큼 똑같은 대시보드를 손으로 만들어야 한다**
- 클러스터를 지우고 다시 만드는 일이 잦다 → **그때마다 사라진다**

그래서 대시보드를 **코드처럼 파일로** 두고 설치할 때 같이 심는다. 지금 2개가 들어 있다 —
파드 개요, 컨테이너 자원.

## 사이드카가 감시한다

`kube-prometheus-stack` 으로 깔린 Grafana 에는 **사이드카**(같은 파드에 붙는 보조 컨테이너)가
하나 따라온다. 이 컨테이너가 하는 일이 딱 하나다.

> 특정 라벨이 붙은 ConfigMap 을 감시하다가, 발견하면 그 내용을 대시보드 폴더에 써준다.

그 라벨이 `grafana_dashboard=1` 이다. 그래서 이렇게만 하면 된다.

```bash
kubectl create configmap "grafana-dashboard-${name}" \
  --from-file="${name}.json=${file}" \
  --namespace monitoring --dry-run=client -o yaml | \
kubectl label --local -f - grafana_dashboard="1" -o yaml | \
kubectl apply -f -
```

파이프가 세 단계인 게 눈에 띈다. **`--dry-run=client` 로 YAML 만 만들고 → 라벨을 붙이고 →
그제야 적용한다.**

`kubectl create configmap` 에는 라벨을 붙이는 옵션이 없어서, 만들어진 YAML 을 중간에서
가로채 라벨을 주입하는 방식이다. `--local` 은 "서버에 묻지 말고 이 파일만 고쳐라" 는 뜻이다.

## 왜 API 호출이 아니라 이 방식인가

Grafana 에는 대시보드를 등록하는 REST API 가 있다. 그걸 안 쓴 이유가 있다.

| 구분 | API 호출 | ConfigMap + 사이드카 |
|---|---|---|
| 필요한 것 | Grafana 주소·인증 토큰 | **없음** |
| 순서 | Grafana 가 **먼저 떠 있어야** | 순서 무관 |
| 재설치 | 스크립트를 다시 돌려야 | **ConfigMap 이 남아 있으면 자동** |
| 상태 | Grafana DB 안 (안 보임) | **쿠버 리소스로 보임** |

핵심은 **선언적**이라는 점이다. "이 ConfigMap 이 존재한다" 는 상태만 선언하면, Grafana 가
언제 뜨든 그걸 따라온다. 순서를 맞출 필요가 없다.

Grafana 인증 토큰은 필요 없다. 쿠버네티스 인증과 리소스를 만들 권한은 필요하다. **비밀번호를 스크립트에 넣지
않아도 되는 것**이 폐쇄망 환경에서는 특히 값지다.

## 이미 있으면 replace 로 간다

같은 스크립트에 이런 대비가 있다.

```bash
kubectl apply -f - 2>/dev/null || {
  echo "  ⚠️  ConfigMap ${configmap_name} already exists, updating..."
  ... | kubectl replace -f -
}
```

`apply` 가 실패하면 `replace` 로 다시 시도한다. 재설치할 때 기존 ConfigMap 과 충돌하는
경우를 넘기려는 것이다.

다만 `2>/dev/null` 로 **에러 메시지를 버린다**는 게 아쉽다. 권한 문제로 실패한 것과
이미 존재해서 실패한 것을 구분하지 않고 똑같이 `replace` 를 시도한다.

## 재시작을 시킨다

마지막 줄이 흥미롭다.

```bash
kubectl rollout restart deployment -n monitoring -l app.kubernetes.io/name=grafana
```

사이드카가 알아서 감지한다면서 **Grafana 를 재시작한다.**

사이드카의 감지에는 주기가 있다. 설치 스크립트가 끝난 직후 사용자가 접속했는데 대시보드가
아직 안 보이면 "안 깔렸다" 고 오해할 수 있다. 그걸 피하려고 즉시 반영시키는 것으로 보인다.

절충이 하나 있다. **이미 Grafana 를 보고 있던 사용자는 이 순간 연결이 끊긴다.**
설치 직후에만 도는 코드라 실제 피해는 거의 없겠지만, 재설치 상황에서는 얘기가 다르다.

주석에 "즉시 반영을 위해" 같은 한 줄이 있었으면 좋았을 대목이다. 지금은 왜 재시작하는지
코드만 봐서는 알 수 없다.

## 겪은 이슈 ① — 로그인하면 다시 로그인 화면으로

Grafana 를 하위 경로(`/grafana`)에 붙였더니 **로그인이 안 됐다.** 정확히는 되는데
계속 로그인 화면으로 돌아왔다.

```
fix(monitoring): Prometheus 무한 리다이렉트 및 Grafana 로그인 루프 수정   (2026-04-19)

Grafana root_url: %(domain)s(localhost) 템플릿 대신 실제 외부 접근 URL 사용
  external-base-url 프로퍼티를 파라미터 체인으로 전달
```

원인은 **Grafana 가 자기 주소를 몰랐다**는 것이다.

Grafana 에는 `root_url` 이라는 설정이 있다. "내가 밖에서 어떤 주소로 보이는가" 를 알려주는
값이고, 기본값이 `%(domain)s` 라는 템플릿이라 대개 `localhost` 로 풀린다.

혼자 돌 때는 문제가 없다. 그런데 앞에 프록시를 두고 하위 경로에 붙이면 어긋난다.

```
사용자 실제 주소 : http://서버:10001/grafana
Grafana 가 아는 주소 : http://localhost:3000
```

로그인은 **쿠키**로 유지되며, 리다이렉트 주소와 쿠키 경로가 외부 접근 경로에 맞아야 한다. 다만 `root_url`이 `localhost`라는 사실만으로 쿠키의 Domain도 `localhost`였다고 단정할 수는 없다. 여기서 확인된 것은 외부 URL 전달로 로그인 루프를 고쳤다는 점이다.

**로그인은 성공하는데 그 사실이 유지되지 않는 상태**다. 비밀번호가 틀렸다는 메시지가
안 뜨니 원인을 찾기 어렵다.

해법은 실제 외부 주소를 Grafana 에게 알려주는 것이다. 다만 그 주소는 **회사마다 다르다** —
포트가 회사별로 다르게 할당되기 때문이다. 그래서 설정을 하드코딩하지 않고 체인으로 넘겼다.

```
application-custom.yml → KubeContextService → 01-install-cluster → 04-install-monitoring
```

자바 설정에서 시작해 셸 스크립트까지 **네 단계**를 거쳐 전달된다. 회사마다 값이 달라야 하니
어쩔 수 없지만, 중간 한 곳만 빠뜨려도 조용히 기본값으로 돌아간다.

**하위 경로에 앱을 붙일 때는 그 앱이 "자기 주소" 를 어떻게 아는지 반드시 확인해야 한다.**
같은 커밋에서 Prometheus 도 같은 종류의 문제를 겪었다 —
[Ingress 편](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html)에 정리했다.

## 겪은 이슈 ② — 화면이 조용히 멈춰 있었다

에러가 안 나는 종류의 문제가 하나 더 있었다.

```
fix(proxy): Grafana WebSocket 장시간 연결 끊김 방지   (2026-04-19)

nginx proxy_read/send_timeout과 Ingress proxy-read/send-timeout을
120s → 3600s로 변경하여 Grafana 라이브 대시보드(/api/live/ws)
WebSocket 연결이 유휴 시 끊기는 문제 수정.
```

Grafana 라이브 대시보드는 WebSocket 으로 값을 받는다. 그런데 **지표가 안 변하는 동안에는
데이터가 안 흐른다.** 프록시는 그걸 "놀고 있는 연결" 로 보고 120초 뒤 끊는다.

화면은 그대로 떠 있고 숫자만 안 바뀐다. 새로고침하면 잠깐 되살아난다.
**"가끔 이상한데" 로 넘기기 딱 좋은 증상**이다.

타임아웃을 1시간으로 늘려 해결했고, 자세한 내용은
[Ingress 편](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html)에 적었다.

## 대시보드 폴더가 없으면 조용히 넘어간다

```bash
if [ -d "${DASHBOARD_DIR}" ]; then
  ... 대시보드 등록 ...
fi
```

`else` 가 없다. 폴더가 없으면 **아무 말 없이 넘어간다.**

앞의 [Prometheus 편](/Kubernetes/모니터링은-한-덩어리로-깔린다.html)에서 본 차트 파일 확인은
`exit 1` 로 명확히 실패했는데, 여기는 다르다.

Grafana 는 떴는데 대시보드만 비어 있는 상태가 되고, 로그에는 단서가 없다. 대시보드가 없다는
걸 사람이 화면을 보고 알아채야 한다.

**"없으면 안 하고 넘어간다" 는 판단 자체는 맞다** — 대시보드가 없다고 설치를 실패시킬 이유는
없다. 다만 `echo "대시보드 폴더 없음, 건너뜀"` 한 줄이면 나중에 원인을 찾는 시간이 크게 줄어든다.

## 정리

- 대시보드를 **JSON 파일로 두고** 설치 때 심는다. 클러스터가 회사마다 뜨고 자주 재생성되기 때문
- 방식은 **ConfigMap + 라벨 `grafana_dashboard=1`**. Grafana 사이드카가 감시하다 읽어간다
- **Grafana API를 직접 호출하지 않는 선언적 방식**이라, Grafana 인증 토큰이 필요 없고 기동 순서와도 무관하다
- `kubectl create` 에 라벨 옵션이 없어 **`--dry-run` → `label --local` → `apply`** 로 우회한다
- 사이드카 감지 주기를 기다리지 않으려고 **Grafana 를 롤아웃 재시작**한다.
  보고 있던 사용자는 끊긴다
- ⚠️ 대시보드 폴더가 없으면 **아무 메시지 없이 넘어간다.** 빈 Grafana 의 원인을 찾기 어렵다
- ⚠️ **로그인 루프**를 겪었다. `root_url` 이 실제 외부 주소와 달랐다.
  회사마다 주소가 달라 설정을 **네 단계 체인**으로 넘겨 해결
- ⚠️ **라이브 대시보드가 조용히 멈췄다.** WebSocket 이 유휴로 판정돼 120초에 끊겼다.
  둘 다 **에러가 안 떠서** 진단이 오래 걸리는 종류다

같이 읽을 글:
[Prometheus 는 한 덩어리로 깔린다](/Kubernetes/모니터링은-한-덩어리로-깔린다.html) ·
[Ingress 로 포트 3개를 1개로 줄였다](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html) ·
[쿠버네티스 대시보드란](/Kubernetes/쿠버네티스-대시보드란.html)

### 연재 목록

1. [블록체인 인프라 1편 · kind로 회사별 Kubernetes 클러스터 생성](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html)
2. [블록체인 인프라 2편 · 폐쇄망 kind 클러스터의 레지스트리 주소 매핑 수정](/Docker/registry-2-자기-자신을-담고-있는-레지스트리.html)
3. [블록체인 인프라 3편 · Fabric용 Istio 설치와 kind 포트 매핑](/Kubernetes/istio를-깔지만-쓰지-않는다.html)
4. [블록체인 인프라 4편 · Hyperledger Fabric 설치에 채널 가입 검증 추가](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html)
5. [블록체인 인프라 5편 · Fabric 상태 DB로 CouchDB를 선택하면 피어마다 DB가 필요하다](/Docker/couchdb-피어마다-붙는-상태-db.html)
6. [블록체인 인프라 6편 · Fabric Explorer 조회용 PostgreSQL 구성](/Docker/postgres-explorer-전용-db.html)
7. [블록체인 인프라 7편 · Besu의 Helm 배포 절차와 QBFT 검증자 설정 점검](/BlockChain/Infra/besu-네트워크는-어떻게-생기나.html)
8. [블록체인 인프라 8편 · BusyBox 초기화 컨테이너로 Besu 볼륨의 소유권 바꾸기](/Docker/busybox-1초-살고-사라지는-컨테이너.html)
9. [블록체인 인프라 9편 · kube-prometheus-stack으로 모니터링 도구를 함께 설치하고 자원 배분하기](/Kubernetes/모니터링은-한-덩어리로-깔린다.html)
10. 블록체인 인프라 10편 · Grafana 대시보드 파일 등록과 하위 경로의 로그인 반복 문제 해결 (이 글)
11. [블록체인 인프라 11편 · 관측 도구의 Ingress 포트 통합과 경로 재작성](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html)
12. [블록체인 인프라 12편 · Kubernetes Dashboard로 클러스터 상태 확인하고 리소스 관리하기](/Kubernetes/쿠버네티스-대시보드란.html)
13. [블록체인 인프라 13편 · kind 클러스터의 포트 범위 할당과 서비스 포트 충돌 점검](/BlockChain/Backend/포트-할당-함수를-네-번-고쳤다.html)
14. [블록체인 인프라 14편 · hlf-operator 상태 갱신 오류를 CRD 패치로 우회](/Infra/오퍼레이터-버그를-crd-스키마-패치로-우회하기.html)
15. [블록체인 인프라 15편 · kind 클러스터 삭제 시 Docker 익명 볼륨 정리](/BlockChain/Infra/클러스터를-지웠는데-디스크가-안-줄어든다.html)
16. [블록체인 인프라 16편 · kubectl exec 무한 대기에 타임아웃과 재시도 적용하기](/Infra/kubectl-exec-타임아웃과-재시도.html)
