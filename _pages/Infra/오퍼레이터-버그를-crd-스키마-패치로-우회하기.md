---
title:  "hlf-operator 상태 갱신 오류를 CRD 패치로 우회"
subtitle: "hlf-operator 1.9.2 는 배포 성공을 상태값만 보내 기록하므로, status 가 빈 리소스에서는 거부된다. CRD 생성을 기다린 뒤 required 를 푸는 명령과, 준비 여부를 파드로 확인하는 방법을 정리했다"
description: "hlf-operator 1.9.2 는 배포 성공을 상태값만 보내 기록하므로, status 가 빈 리소스에서는 거부된다. CRD 생성을 기다린 뒤 required 를 푸는 명령과, 준비 여부를 파드로 확인하는 방법을 정리했다"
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

hlf-operator 1.9.2 로 체인코드를 배포하면 파드는 정상인데 `FabricChaincode` 리소스에 **배포 성공이 기록되지 않을 수 있다.** 오퍼레이터 로그에 `Failed to update status` 와 `status.conditions: Required value` 가 보이면 이 문제다. CRD(쿠버네티스에 새 리소스 종류를 등록하는 정의)의 필수 필드를 풀면 기록된다.

```bash
CRD=crd/fabricchaincodes.hlf.kungfusoftware.es

kubectl wait --for=create "$CRD" --timeout=60s || exit 1                  # kubectl 1.31 이상
kubectl wait --for=condition=established "$CRD" --timeout=30s || exit 1

kubectl patch "$CRD" --type=json -p='[
  {"op": "replace",
   "path": "/spec/versions/0/schema/openAPIV3Schema/properties/status/required",
   "value": ["status"]}
]' || exit 1
```

오퍼레이터를 설치한 직후에 실행한다. 업그레이드로 CRD 가 다시 적용되면 패치가 사라지므로 설치 스크립트에 넣어 둔다. 버전을 올릴 수 있으면 1.10.0 이상을 먼저 시험한다. [v1.10.0 소스](https://github.com/hyperledger-bevel/bevel-operator-fabric/blob/v1.10.0/controllers/chaincode/chaincode_controller.go)부터는 성공했을 때도 필수 필드를 채운 전체 갱신을 한 번 더 보낸다. 소스로 확인했고 실행해 보지는 않았다.

## 원인: 필수 필드 없이 상태값만 보낸다

CRD 는 `status` 아래의 `conditions` 와 `message` 를 필수로 정한다. 그런데 [v1.9.2 소스](https://github.com/hyperledger-bevel/bevel-operator-fabric/blob/v1.9.2/controllers/chaincode/chaincode_controller.go)는 상태를 바꿀 때 `status.status` 값만 담은 patch 를 보낸다. 성공과 실패의 기록 경로도 다르다.

```
배포 성공 → status.status 만 담은 patch → 여기서 끝
배포 실패 → status.status 만 담은 patch → message·conditions 를 채운 전체 갱신
```

`status` 가 빈 리소스에 상태값만 보내면 필수 필드 둘이 없어서 API 서버가 거부한다. 성공 경로는 경고 로그만 남기고 다시 쓰지 않는다. 실패 경로는 뒤이은 전체 갱신이 필수 필드를 채우므로 저장된다. **`status` 가 비어 있으면 성공은 기록되지 못하고 실패는 기록되는 비대칭이다.**

다만 1.9.2 는 Deployment 나 Service 를 새로 만든 회차에도 실패 경로를 탄다. 이때는 `FAILED` 와 필수 필드가 먼저 저장된다. 성공 기록이 거부되는 것은 둘이 이미 있는데 `status` 만 빈 경우다.

<div class="diagram" role="img" aria-label="필수 필드가 없는 status 갱신을 API 서버가 거부해 배포 성공이 기록되지 않는 구조">
{% include diagrams/crd--schema-workaround.svg %}
</div>

### 오퍼레이터 없이 재현한다

오퍼레이터 없이 v1.9.2 의 CRD 만 넣은 쿠버네티스 1.31 에서, 오퍼레이터가 보내는 것과 같은 patch 를 직접 보냈다. CRD 는 패치하지 않은 상태여야 한다. 먼저 `status` 가 빈 리소스를 하나 만든다.

```bash
kubectl apply -f - <<'EOF'
apiVersion: hlf.kungfusoftware.es/v1alpha1
kind: FabricChaincode
metadata:
  name: a
spec:
  image: example/chaincode:1.0
  imagePullPolicy: IfNotPresent
  packageId: "example:1"
  replicas: 1
EOF

kubectl patch fabricchaincode a --subresource=status --type=merge \
  -p '{"status":{"status":"RUNNING"}}'
```

```
The FabricChaincode "a" is invalid:
* status.conditions: Required value
* status.message: Required value
```

| 리소스의 상태 | 상태값만 담은 patch |
|---|---|
| `status` 가 빈 새 리소스 | 거부된다 |
| 필수 필드가 한 번 채워진 리소스 | 통과한다 |
| CRD 를 패치한 뒤의 새 리소스 | 통과한다 |

운영에서 처음 본 증상은 정상 체인코드가 화면에 계속 `FAILED` 로 나오는 것이었다. 둘째 줄이 보여 주듯, 필수 필드 누락만으로는 이미 `FAILED` 인 리소스가 바뀌지 않은 이유까지 설명되지 않는다. 그 부분의 기록은 남아 있지 않다. 이 패치로 해결된다고 말할 수 있는 것은 **성공이 기록되지 않는 문제**까지다.

이미 `FAILED` 로 남은 리소스는 오퍼레이터가 다시 처리해야 바뀐다.

## CRD 가 생길 때까지 먼저 기다린다

Helm 설치가 끝났다고 CRD 를 바로 쓸 수 있다고 가정하지 않는다. 당시 스크립트는 등록을 기다린다고 이렇게 썼다.

```bash
# 잘못된 예: 대기에 실패해도 넘어간다
kubectl wait --for=condition=established --timeout=30s "$CRD" 2>/dev/null || true
```

**CRD 가 아직 없으면 이 명령은 30초를 기다리지 않는다.** 바로 `NotFound` 로 끝나고 `|| true` 가 그 실패를 숨긴다. 다음 patch 도 같은 이유로 실패한다. 당시 스크립트는 patch 의 실패까지 "건너뜀"으로 출력하고 계속 진행했으므로, 패치가 빠진 채 설치가 끝날 수 있었다.

5초 뒤에 CRD 가 나타나는 가짜 API 서버를 만들어 kubectl 1.36.1 로 확인했다.

| 명령 | 결과 |
|---|---|
| `wait --for=condition=established` | 0초 만에 `NotFound`, 종료 코드 1 |
| `wait --for=create` | 5초 기다린 뒤 성공 |

`--for=create` 가 없는 1.31 미만에서는 시간 제한을 둔 폴링을 쓴다.

```bash
deadline=$((SECONDS + 60))
until kubectl get "$CRD" >/dev/null 2>&1; do
  (( SECONDS < deadline )) || { echo "CRD 가 60초 안에 생기지 않았다" >&2; exit 1; }
  sleep 2
done
```

## 준비 여부는 파드에 묻는다

상태 기록을 믿을 수 없다면 다른 판단 기준이 필요하다. 원래 스크립트는 체인코드 파드를 `sleep 20` 으로 기다리고, 떴는지 확인하지 않은 채 넘어갔다. 이것도 파드의 준비 상태를 보는 것으로 바꿨다.

```bash
# app 은 모든 체인코드가 같은 값이고, 리소스 이름은 chaincode 라벨에 있다
CC_LABEL="app=fabric-chaincode,chaincode=${CC_RESOURCE_NAME}"
if ! kubectl wait --for=condition=ready pod \
    -l "$CC_LABEL" -n "${K8S_NAMESPACE}" --timeout=120s; then
  echo "체인코드 파드가 준비되지 않았다" >&2
  kubectl get pods -n "${K8S_NAMESPACE}" -l "$CC_LABEL"
  kubectl logs -n "${K8S_NAMESPACE}" -l "$CC_LABEL" --tail=30 || true
  exit 1
fi
```

- 실패한 자리에서 파드 목록과 로그를 남긴다. 나중에 보면 파드가 이미 다시 떠 있을 수 있다
- 여기에도 같은 함정이 있다. 라벨에 맞는 파드가 아직 하나도 없으면 120초를 기다리지 않고 바로 실패한다. 오퍼레이터가 파드를 늦게 만든다면 `kubectl get pods -n "${K8S_NAMESPACE}" -l "$CC_LABEL" -o name` 의 **출력이 비어 있지 않을 때까지** 먼저 기다린다. 라벨로 조회하면 파드가 0개여도 종료 코드가 0이라, 위의 폴링처럼 종료 코드로 판단하면 바로 통과한다
- 파드가 준비됐다는 것은 컨테이너의 준비 검사를 통과했다는 뜻이다. 체인코드가 채널에 커밋됐는지는 따로 확인한다

## 왜 CRD 패치를 골랐나

| 선택지 | 장점 | 단점 |
|---|---|---|
| 오퍼레이터를 포크해 고친다 | 근본 수정이고 상류에 기여할 수 있다 | 폐쇄망이라 이미지 빌드와 반입 절차를 새로 만들어야 하고, 릴리스마다 따라가야 한다 |
| 버전을 1.10.0 이상으로 올린다 | 소스 기준으로 성공 경로가 고쳐져 있다 | 새 이미지를 폐쇄망에 반입하고, 전체 배포를 다시 검증해야 한다 |
| 버전을 낮춘다 | 간단하다 | 다른 기능을 잃을 수 있고, 전체 배포를 다시 검증해야 한다 |
| CRD 스키마를 패치한다 | 명령 몇 줄이고 이미지는 그대로다 | 검증이 느슨해지고, CRD 가 갱신되면 다시 적용해야 한다 |

당시에는 마지막을 골랐다. 오퍼레이터가 지키지 못하는 조건을 걷어내는 것이라 영향 범위가 상태 기록 하나로 좁다.

우회 조치에는 **걷어낼 조건**을 함께 적는다. 설치 스크립트 주석에 버전(v1.9.2)과 증상을 남겼다. 1.10.0 이상으로 올릴 때는 시험 클러스터에서 패치 없이 체인코드를 배포해 `RUNNING` 이 기록되는지 확인한 뒤 제거한다. 새 버전의 CRD 도 필수 필드는 그대로라, 위의 재현 명령만으로는 고쳐졌는지 알 수 없다.

같이 읽을 글:
[Fabric 피어의 채널 가입 확인과 설치 순서](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) ·
[kubectl exec 무한 대기에 타임아웃과 재시도 적용하기](/Infra/kubectl-exec-타임아웃과-재시도.html)
