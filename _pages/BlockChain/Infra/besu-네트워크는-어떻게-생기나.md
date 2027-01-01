---
title:  "Besu Helm 배포의 QBFT 검증자 수 불일치 원인과 삭제 지연 해결"
subtitle: "검증자 4개를 요청해 파드 4개가 떠도 제네시스(초기 체인 설정)의 값이 2면 체인에 등록되는 검증자는 2개다. 등록된 검증자 수를 확인하는 방법과, Helm 의 대기가 finalizer 정리를 늦춘 삭제 문제를 적었다"
description: "검증자 4개를 요청해 파드 4개가 떠도 제네시스(초기 체인 설정)의 값이 2면 체인에 등록되는 검증자는 2개다. 등록된 검증자 수를 확인하는 방법과, Helm 의 대기가 finalizer 정리를 늦춘 삭제 문제를 적었다"
categories:
  - BlockChain
tags:
  - Hyperledger Besu
  - Helm
  - 헬스체크·롤백

date: 2026-08-28
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/besu_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/besu_card.png"
---
## 결론

- **파드 수는 합의에 참여하는 검증자 수가 아니다.** QBFT 검증자는 제네시스(모든 노드가 공유하는 초기 체인 설정)가 정한다. 우리 설정은 여기가 2 로 고정돼 있어, 4개를 요청해도 오류 없이 2개만 합의에 참여한다
- 요청한 수를 제네시스 설치에 넘기고, 설치가 끝나면 `qbft_getValidatorsByBlockNumber` 로 센다
- **삭제가 길어진 것은 Helm 의 대기가 스크립트 뒤쪽의 정리를 늦췄기 때문이다.** 대기를 정리 뒤로 옮긴다

## 검증자 4개를 요청해도 2개만 일한다

### 설치 순서

[Fabric](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) 은 `kubectl hlf` 로 20단계를 밟았는데, Besu 는 공개된 [quorum-kubernetes](https://github.com/Consensys-inc-archive/quorum-kubernetes) 차트를 바탕으로 한 Helm 설치 묶음 5개로 끝난다. 이 저장소는 지금 보관용 조직으로 옮겨져 있다.

```text
1. genesis      제네시스와 검증자 키를 만든다 (한 번 돌고 끝나는 Job)
2. bootnode     노드가 서로를 찾게 해 준다
3. validator    블록을 만든다
4. rpc          조회 요청을 받는다
5. blockscout   블록 탐색기
```

검증자 키는 1번에서 만들어지고, 검증자 파드는 3번에서 뜬다. **개수를 정하는 곳이 두 군데다.**

### 원인

API 는 검증자를 1~4개 받고, 그 수만큼 3번 설치를 반복한다. 그런데 1번이 읽는 values 파일에는 숫자가 고정돼 있었다.

```yaml
rawGenesisConfig:
  blockchain:
    nodes:
      count: 2
```

설치 스크립트에는 이 값을 덮어쓰는 줄이 없었다. 제네시스에는 검증자가 2개만 적히고, 3·4번 파드는 "키가 없으면 새로 만든다"는 차트의 훅 덕분에 **검증자 자격이 없는 일반 노드**로 뜬다.

| 보이는 것 | 실제 |
|---|---|
| 파드 4개가 모두 정상 | 합의 참여는 2개 |
| 화면에 "검증자 4" | 요청받은 값을 그대로 보여 준 것 |
| 블록이 계속 만들어진다 | 검증자 하나만 멈춰도 블록 생성이 멈춘다 |

QBFT 는 검증자의 3분의 2 이상이 동의해야 블록을 확정한다. 2개면 둘 다 필요하다. [Besu 문서](https://docs.besu-eth.org/private-networks/how-to/configure/consensus/qbft)도 비잔틴 장애(멈추거나 잘못된 응답을 내는 노드)를 견디려면 검증자가 4개 필요하다고 적는다.

### 체인에 등록된 검증자 수를 확인한다

파드 수가 아니라 체인에 묻는다. [`qbft_getValidatorsByBlockNumber`](https://docs.besu-eth.org/private-networks/reference/api/qbft) 는 그 블록의 검증자 주소 목록을 돌려준다. 노드의 RPC API 목록에 `QBFT` 가 켜져 있어야 한다.

```bash
#!/usr/bin/env bash
# check-validators.sh <RPC 주소> <요청한 검증자 수>
set -euo pipefail
actual=$(curl -fsS -X POST "$1" -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","method":"qbft_getValidatorsByBlockNumber","params":["latest"],"id":1}' \
  | jq -e '.result | arrays | length')
if [ "$actual" -ne "$2" ]; then
  echo "검증자 $2개를 요청했는데 체인에는 ${actual}개가 등록돼 있다" >&2
  exit 1
fi
echo "검증자 ${actual}개 확인"
```

Besu 26.12.1 컨테이너에서 `count: 2` 로 제네시스를 만들어 이 메서드를 불렀을 때 주소가 두 개 나왔다. 스크립트는 그 응답과 같은 모양을 돌려주는 가짜 서버로 확인했다. 2를 기대하면 0, 4를 기대하면 1 로 끝나고, API 가 꺼져 오류 응답이 와도 실패로 끝난다. 이 목록은 등록된 검증자다. 그 노드가 지금 살아 있는지는 따로 본다.

### 요청한 수를 제네시스에 넘긴다

```bash
helm install genesis ./charts/besu-genesis -n "$NAMESPACE" --wait \
  --set rawGenesisConfig.blockchain.nodes.count="$VALIDATOR_COUNT"

# 설치하기 전에 값이 들어가는지 볼 수 있다
helm template genesis ./charts/besu-genesis \
  --set rawGenesisConfig.blockchain.nodes.count=4 | grep -o -- '--validators [0-9]*'
```

공개 차트에 두 번째 명령을 돌리면 `--validators 4` 가 나온다. 이 수정이 우리 스크립트에 들어갔는지는 확인하지 못했다.

- 설치가 끝나면 위 스크립트로 수를 비교하고, 다르면 생성 실패로 처리한다
- **이미 떠 있는 체인은 values 를 바꿔도 달라지지 않는다.** 기존 검증자가 `qbft_proposeValidatorVote` 로 새 검증자를 투표해 추가한다
- 4보다 적은 수를 받을 거라면 한계를 화면에 같이 보여 준다. 1~2개는 하나만 멈춰도 블록 생성이 중단된다. 3개는 하나가 멈춰도 3분의 2 가 남지만, 잘못된 응답을 내는 노드까지 견디는 구성은 아니다

확인하려고 `QBFT` API 를 켤 때는 바깥에서 닿지 않는 노드에만 켠다. 이 묶음에는 조회뿐 아니라 투표 메서드도 들어 있다. [`--host-allowlist`](https://docs.besu-eth.org/public-networks/how-to/use-besu-api/) 는 요청의 Host 헤더만 보므로 권한 검사를 대신하지 못한다.

## 삭제가 Helm 의 대기에서 늦어졌다

네트워크를 지우는 스크립트가 제때 끝나지 않고, 애플리케이션이 상태를 삭제 실패로 바꾸는 일이 있었다. 순서가 이랬다.

```text
1. helm uninstall --wait     리소스가 모두 사라질 때까지 기다린다
2. 남은 볼륨의 finalizer 를 걷어낸다
3. 네임스페이스를 지운다
```

finalizer 는 "지우기 전에 할 일이 남았다"는 표시다. 쿠버네티스는 이 표시가 있는 리소스의 삭제를 미룬다. 볼륨에 이 표시가 남아 있으면 1번은 제한 시간이 다 될 때까지 기다린다. [Helm 3 의 기본값은 5분](https://github.com/helm/helm/blob/v3.14.0/cmd/helm/uninstall.go)이다. 스크립트는 1번이 실패해도 넘어가게 돼 있었으므로, 표시를 걷어낼 2번은 **릴리스마다 최대 5분씩 밀린다.**

커밋에는 "무한 대기"라고 적었지만 제한 시간이 있으니 정확한 표현은 아니다. 고칠 때는 `--wait` 를 빼고 `--no-hooks` 와 `--timeout 60s` 를 함께 넣었다. 정리를 스크립트가 맡고 있으니 Helm 이 따로 기다릴 필요가 없었다. 대신 `--no-hooks` 를 쓰면 피어 목록을 고치고 설정에 따라 노드 키까지 지우는 차트의 삭제 훅도 실행되지 않는다. 여기서는 네임스페이스째 지우니 남지 않지만, 릴리스만 지운다면 직접 정리해야 한다.

새로 쓴다면 대기를 없애기보다 **정리 뒤로 옮긴다.** 아래는 예시다. 가짜 `helm`·`kubectl` 로 앞 단계가 실패하면 네임스페이스를 지우지 않고 멈추는 것만 확인했고, 실제 클러스터에서 돌려 보지는 않았다.

```bash
#!/usr/bin/env bash
set -euo pipefail   # 한 단계라도 실패하면 멈춘다
NAMESPACE=$1

# 네임스페이스의 릴리스를 모두 지운다. 리소스가 사라질 때까지 기다리지는 않는다
# 목록을 변수에 먼저 받는다. for 안에서 바로 부르면 조회 실패가 가려진다
# Helm 3 은 -a 가 없으면 설치나 삭제가 도중에 끊긴 릴리스를 빼고 보여 준다
# Helm 4 는 기본으로 모든 상태를 보여 주고 -a 옵션이 없으므로 -a 를 뺀다
releases=$(helm list -a -q -n "$NAMESPACE")
for release in $releases; do
  helm uninstall "$release" -n "$NAMESPACE"
done

# 설치 훅이 만든 Job 은 helm uninstall 이 지우지 않는다. 끝난 파드가 남으면 아래 대기가 시간 초과되므로 먼저 지운다
kubectl delete job --all -n "$NAMESPACE"

# 볼륨을 아직 쓰는 파드가 사라졌는지 먼저 본다
kubectl wait --for=delete pod --all -n "$NAMESPACE" --timeout=120s

# 무엇이 왜 남았는지 본다
kubectl get pvc -n "$NAMESPACE" \
  -o custom-columns='NAME:.metadata.name,DELETING:.metadata.deletionTimestamp,FINALIZERS:.metadata.finalizers'

kubectl delete namespace "$NAMESPACE" --timeout=120s  # 사라진 것까지 확인하고 끝난다
```

finalizer 를 강제로 지우는 것은 마지막 수단이다. PVC 의 `kubernetes.io/pvc-protection` 은 [파드가 쓰는 동안 볼륨이 지워지지 않게 막는 표시](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#storage-object-in-use-protection)라, 파드가 사라지면 저절로 풀린다. 남아 있다면 파드부터 찾는다. 강제로 걷어내면 쿠버네티스의 기록만 사라지고 실제 디스크의 데이터는 남을 수 있다.

## 남는 교훈

- **요청한 값이 끝까지 전달됐는지는 결과를 만든 쪽에 묻는다.** 파드 수와 화면의 숫자는 둘 다 요청을 되비춘 값이었다
- **앞 단계의 대기 조건을 뒤 단계가 풀어 주는 순서인지 본다.** 그렇다면 제한 시간을 늘릴수록 더 늦어진다

같이 읽을 글:
[Fabric 네트워크는 어떻게 생기나](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) ·
[회사별로 kind 클러스터를 분리하는 구성](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html) ·
[kind 클러스터의 포트 범위 할당과 서비스 포트 충돌 점검](/BlockChain/Backend/포트-할당-함수를-네-번-고쳤다.html)
