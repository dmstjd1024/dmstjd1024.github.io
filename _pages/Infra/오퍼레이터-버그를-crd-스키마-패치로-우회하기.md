---
title:  "hlf-operator 1.9.2 체인코드가 FAILED 에 머무는 원인과 재조정"
subtitle: "hlf-operator 1.9.2 의 체인코드가 정상인데 FAILED 로 남으면 애노테이션으로 재조정을 일으킨다. 당시 쓴 CRD 필수 필드 패치는 재현해 보니 새 배포를 FAILED 에 멈추게 했다"
description: "hlf-operator 1.9.2 의 체인코드가 정상인데 FAILED 로 남으면 애노테이션으로 재조정을 일으킨다. 당시 쓴 CRD 필수 필드 패치는 재현해 보니 새 배포를 FAILED 에 멈추게 했다"
categories:
  - Infra
tags:
  - 쿠버네티스 오브젝트

date: 2026-05-08
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/kubernetes_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kubernetes_card.png"
---
## 한 줄로

hlf-operator 1.9.2 에서는 체인코드 파드가 정상인데 `FabricChaincode` 리소스가 계속 `FAILED` 일 수 있다. **CRD(쿠버네티스에 새 리소스 종류를 등록하는 정의)를 고치지 말고, 오퍼레이터가 리소스를 다시 처리하게 한다.** 애노테이션을 바꾸면 재조정(리소스를 읽고 실제 상태를 맞추는 처리)이 시작된다.

```bash
NAME=my-chaincode NS=fabric

for i in 1 2 3 4 5; do
  state=$(kubectl get fabricchaincode "$NAME" -n "$NS" -o jsonpath='{.status.status}')
  echo "${i}: ${state:-비어 있음}"
  [ "$state" = RUNNING ] && break
  kubectl annotate fabricchaincode "$NAME" -n "$NS" \
    example.com/reconcile-at="$(date +%s)" --overwrite
  sleep 5
done
```

한 번에 안 될 수 있어서 반복한다. 다섯 번 뒤에도 그대로면 아래 표의 다른 경우다.

| 지금 상태 | 할 일 |
|---|---|
| `FAILED`, `status.message` 가 비어 있음 | 위 반복문을 돌린다 |
| `FAILED`, `status.message` 에 오류가 있음 | 그 원인을 없앤 뒤 위 반복문을 돌린다 |
| `status` 가 비었고 오퍼레이터 로그에 `status.conditions: Required value` | [status 를 한 번 채운다](#status-가-비어-있을-때) |
| CRD 의 필수 필드를 이미 풀었음 | [되돌린 뒤](#crd-를-이미-패치했다면) 위 반복문을 돌린다 |

당시에는 마지막 줄의 CRD 패치로 이 문제를 풀려고 했다. 글을 고치며 재현해 보니 그 패치는 새 배포를 오히려 `FAILED` 에 멈추게 했다.

## 확인한 방법

쿠버네티스 1.31 의 etcd 와 API 서버만 로컬에 띄우고, v1.9.2 소스의 체인코드 컨트롤러를 그대로 빌드해 붙였다. kubelet 이 없어 파드는 뜨지 않는다. 이 컨트롤러는 파드를 보지 않고 상태를 기록하므로 상태가 바뀌는 과정은 볼 수 있다. TLS 인증서를 발급하는 설정은 넣지 않았다.

| 체인코드 20개를 새로 배포 | 15초 뒤 상태 |
|---|---|
| CRD 를 고치지 않음 | `RUNNING` 20개 |
| 필수 필드를 푼 CRD | `FAILED` 20개 |

필수 필드를 푼 쪽의 20개는 애노테이션을 한 번 바꾸자 모두 `RUNNING` 이 됐다.

## 원인: 정상 처리도 FAILED 로 적고, 다시 보지 않는다

[v1.9.2 소스](https://github.com/hyperledger-bevel/bevel-operator-fabric/blob/v1.9.2/controllers/chaincode/chaincode_controller.go)는 Deployment 나 Service 를 새로 만든 회차를 성공했더라도 `FAILED` 로 적고 끝낸다. 다음 회차가 돌아야 `RUNNING` 이 된다. 다음 회차는 **리소스에 변경이 있어야** 시작된다. 같은 내용을 다시 적으면 변경 이벤트가 생기지 않는다. 오퍼레이터를 재시작하거나 10시간인 기본 재동기화 주기가 돌아오면 그때 다시 본다.

<div class="diagram" role="img" aria-label="CRD 를 고치지 않으면 message 가 바뀌며 3회차까지 이어지고, 필수 필드를 풀면 2회차에서 바뀐 것이 없어 FAILED 로 멈추는 과정">
{% include diagrams/crd--schema-workaround.svg %}
</div>

CRD 를 고치지 않은 쪽이 끝까지 간 것은 검증 오류 덕분이다. CRD 는 `status` 아래의 `conditions` 와 `message` 를 필수로 정하는데, 오퍼레이터는 먼저 `status.status` 값만 보내 거부당한다. 그 오류가 `message` 에 적혔다가 2회차에 지워지면서 변경이 한 번 더 생긴다. 필수 필드를 풀면 이 변경이 사라져 2회차에서 멈춘다.

외부 원인으로 실패한 경우도 같다. 이름이 같은 다른 Deployment 를 미리 만들어 실패시킨 뒤 그것을 지웠다. 원인이 없어져도 상태는 `FAILED` 그대로였고, 애노테이션을 두 번 바꾸고서야 `RUNNING` 이 됐다. 한 번 바꾸면 Deployment 와 Service 가 차례로 만들어지지만, Service 를 만든 회차가 같은 내용의 `FAILED` 를 적어 거기서 멈춘다.

Deployment 가 이미 있으면 애노테이션을 바꿔 다시 처리해도 Deployment 의 `generation` 은 그대로였다. 파드를 다시 만들지 않는다는 뜻이다.

### status 가 비어 있을 때

Deployment 와 Service 가 남아 있는데 `status` 만 빈 리소스는 다르다. 첫 회차에 바로 `RUNNING` 을 적으려 하지만 값 하나만 보내므로 필수 필드가 없어 거부된다. 성공 경로는 경고만 남기고 다시 쓰지 않는다. 애노테이션을 바꿔도 같은 거부가 되풀이된다.

```
Failed to update status to RUNNING: FabricChaincode.hlf.kungfusoftware.es "b" is invalid:
[status.conditions: Required value, status.message: Required value]
```

리소스를 지우면 오퍼레이터가 Deployment 도 함께 지우므로 흔한 상태는 아니다. finalizer(삭제 전에 정리할 일이 남았다는 표시)를 떼고 지웠다가 같은 이름으로 다시 만들어 재현했다. 필수 필드를 한 번 채우면 그 변경으로 재조정이 시작돼 `RUNNING` 이 됐다. `--subresource` 는 kubectl 1.24 부터 쓸 수 있다.

```bash
kubectl patch fabricchaincode "$NAME" -n "$NS" --subresource=status --type=merge \
  -p '{"status":{"status":"PENDING","message":"","conditions":[]}}'
```

## 당시에는 CRD 를 패치했다

운영에서 본 증상은 정상 체인코드가 화면에 계속 `FAILED` 로 나오는 것이었다. 로그의 필수 필드 오류를 원인으로 보고, 오퍼레이터를 설치한 직후 CRD 의 필수 필드를 푸는 명령을 설치 스크립트에 넣었다. 폐쇄망이라 오퍼레이터를 고쳐 이미지를 새로 반입하는 것보다 간단했다.

패치한 뒤 상태값이 바뀌었는지, 그때의 `FAILED` 가 무엇 때문이었는지는 기록에 없다.

### CRD 를 이미 패치했다면

필수 필드를 되돌리고, 설치 스크립트에서도 패치를 뺀다. 그다음 `FAILED` 로 남은 리소스마다 처음의 반복문을 돌린다.

```bash
kubectl patch crd fabricchaincodes.hlf.kungfusoftware.es --type=json -p='[
  {"op": "replace",
   "path": "/spec/versions/0/schema/openAPIV3Schema/properties/status/required",
   "value": ["conditions", "message", "status"]}
]'
```

버전을 올릴 수 있으면 1.10.0 이상을 시험한다. [v1.10.0 소스](https://github.com/hyperledger-bevel/bevel-operator-fabric/blob/v1.10.0/controllers/chaincode/chaincode_controller.go)는 Deployment 를 만든 회차를 실패로 적지 않고, 성공했을 때도 필수 필드를 채운 전체 갱신을 보낸다. 소스로만 확인했고 실행해 보지는 않았다.

## 준비 여부는 파드에 묻는다

`RUNNING` 도 파드가 준비됐다는 뜻은 아니다. 위 시험에서는 준비된 파드가 하나도 없는데 `RUNNING` 이 기록됐다. 원래 배포 스크립트는 `sleep 20` 뒤에 확인 없이 넘어갔다. 이것을 파드의 준비 상태를 보는 것으로 바꿨다.

```bash
# NAME 과 NS 는 맨 위 명령에서 정한 값이다
# app 은 모든 체인코드가 같은 값이고, 리소스 이름은 chaincode 라벨에 있다
CC_LABEL="app=fabric-chaincode,chaincode=$NAME"
for i in $(seq 1 30); do    # 파드가 만들어질 때까지. 2초 간격으로 30번
  [ -n "$(kubectl get pods -n "$NS" -l "$CC_LABEL" -o name)" ] && break
  sleep 2
done
if ! kubectl wait --for=condition=ready pod \
    -l "$CC_LABEL" -n "$NS" --timeout=120s; then
  echo "체인코드 파드가 준비되지 않았다" >&2
  kubectl get pods -n "$NS" -l "$CC_LABEL"
  kubectl logs -n "$NS" -l "$CC_LABEL" --tail=30 || true
  exit 1
fi
```

- 실패한 자리에서 파드 목록과 로그를 남긴다. 나중에 보면 파드가 이미 다시 떠 있을 수 있다
- `kubectl wait` 는 라벨에 맞는 파드가 하나도 없으면 120초를 기다리지 않고 바로 실패한다. 그래서 파드가 생길 때까지 먼저 기다린다. `kubectl get` 은 파드가 0개여도 종료 코드가 0이므로 **출력이 비어 있는지**로 판단한다
- 체인코드가 채널에 커밋됐는지는 따로 확인한다

## 정리

- 정상 파드가 `FAILED` 로 남으면 CRD 를 고치지 말고 재조정을 일으킨다
- 우회 조치를 넣었으면 오류 로그가 아니라 고치려던 값이 바뀌었는지 본다
- 배포 성공은 오퍼레이터의 상태값이 아니라 파드의 준비 상태로 판단한다

같이 읽을 글:
[Fabric 피어의 채널 가입 확인과 설치 순서](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) ·
[kubectl exec 무한 대기에 타임아웃과 재시도 적용하기](/Infra/kubectl-exec-타임아웃과-재시도.html)
