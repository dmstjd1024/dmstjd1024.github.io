---
title:  "Hyperledger Fabric 피어의 채널 가입 확인과 설치 순서"
subtitle: "가입 명령이 끝났다고 피어가 채널에 들어간 것은 아니다. peer channel list 로 확인하는 함수, CA부터 채널까지의 설치 순서, 설치·상태·삭제 판정에서 틀리기 쉬운 점을 정리했다"
description: "가입 명령이 끝났다고 피어가 채널에 들어간 것은 아니다. peer channel list 로 확인하는 함수, CA부터 채널까지의 설치 순서, 설치·상태·삭제 판정에서 틀리기 쉬운 점을 정리했다"
categories:
  - BlockChain
tags:
  - Hyperledger Fabric
  - 셸 스크립트

date: 2026-08-28
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/fabric_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/fabric_card.png"
---
## 한 줄로

Fabric 설치 스크립트는 **채널 가입 명령을 실행한 뒤 `peer channel list` 로 실제로 가입됐는지 확인해야 한다.** 우리 설치에서는 한 조직의 피어들이 채널에 붙지 않았는데도 스크립트가 다음 단계로 넘어갔다. 가입을 확인하고, 아니면 그 자리에서 멈추게 고쳤다.

## 가입됐는지 직접 확인한다

아래는 검증의 핵심만 줄인 예시다. 가짜 `kubectl` 로 분기만 시험했고 실제 Fabric 네트워크에서 돌린 코드는 아니다. 피어 컨테이너의 환경이 그 조직의 관리자 인증서를 가리키고 있어야 한다.

```bash
verify_channel_join() {
  local ns=$1 pod=$2 channel=$3 joined
  joined=$(timeout 30s kubectl exec -n "$ns" "$pod" -- peer channel list) || return 1
  grep -qxF -- "$channel" <<< "$joined"
}

for pod in org1-peer0 org1-peer1 org2-peer0 org2-peer1; do
  verify_channel_join fabric "$pod" mychannel || { echo "$pod: 채널 가입 확인 실패" >&2; exit 1; }
done
```

- [`peer channel list`](https://hyperledger-fabric.readthedocs.io/en/release-2.5/commands/peerchannel.html) 는 그 피어가 가입한 채널 이름을 한 줄에 하나씩 출력한다
- `grep -x` 는 줄 전체가 같을 때만 맞는다. `mychannel2` 를 `mychannel` 로 잘못 읽지 않는다
- 미가입 피어가 있거나 조회 자체가 실패하면 `exit 1` 로 멈춘다. 둘을 구분하지 않으므로 메시지는 "가입 확인 실패" 로 적었다
- `timeout` 은 명령 전체를 30초로 제한한다. `kubectl` 의 `--request-timeout` 은 API 요청의 제한 시간이라, 연결된 뒤 원격 명령이 30초 안에 끝난다고 보장하지 않는다. macOS 에는 `timeout` 이 기본으로 없다

같은 문서에서 가입 명령의 성공 출력은 "가입 제안을 제출했다"는 문구다. 그래서 가입 뒤에 상태를 따로 조회하는 편이 확실하다.

### 체인코드 배포 전에도 한 번 더 본다

체인코드(Fabric 의 스마트 컨트랙트)를 승인하려면 피어가 채널에 있어야 한다. 없으면 승인 단계에서 원인과 먼 오류가 난다. 그래서 승인 직전에도 같은 검증을 넣었다.

## 가입이 빠진 원인은 어디까지 확인했나

확인한 것과 추정한 것을 나누면 이렇다.

| 구분 | 내용 |
|---|---|
| 확인한 사실 | 한 조직의 피어들이 채널에 없었다. 스크립트는 멈추지 않고 다음 단계로 갔다. 가입 여부를 조회하는 단계가 없었다 |
| 주석에 적힌 원인 | 오퍼레이터가 상태를 맞추면서 각 피어의 TLS 루트 인증서를 자기 조직 것으로 덮어쓴다 |
| 주석에서 이어 본 추정 | 가입 명령에는 채널의 첫 블록을 파일로 넘기고, 가입한 피어는 그다음 블록을 오더러에서 받는다. 신뢰하는 루트 인증서가 바뀌면 다른 조직의 오더러와 TLS 연결이 안 돼 채널을 따라잡지 못한다 |
| 모르는 것 | 당시 가입 명령의 종료 코드와 출력. 명령이 실패했는데 스크립트가 무시한 것인지, 명령은 성공했는데 그 뒤가 안 된 것인지 가르지 못했다 |

그래서 원인을 하나로 단정할 수는 없다. **가입 자체가 안 된 피어는 가입된 채널 목록을 조회하면 걸린다.** 가입은 됐는데 블록을 따라잡지 못하는 피어는 그 목록에 채널이 그대로 나오므로, `peer channel getinfo -c <채널>` 의 블록 높이를 다른 피어와 비교해야 한다.

대응은 세 단계로 쌓였다.

1. 그 클러스터만 고치는 일회성 스크립트로 수습했다
2. 가입 여부를 확인하고, 빠졌으면 멈추게 했다
3. `kubectl` 호출에 `--request-timeout` 제한 시간을 넣었다. 채널 가입은 90초, 파일 복사와 권한 설정은 60초이고 최대 3회 재시도한다. 체인코드 배포 전의 가입 확인은 30초이고 재시도는 없다

제한 시간과 재시도는 [kubectl exec 타임아웃 글](/Infra/kubectl-exec-타임아웃과-재시도.html)에서 따로 다뤘다.

## 설치 순서는 인증서가 정한다

[회사별 클러스터를 만들 때](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html)는 **hlf-operator** 만 깔린다. 오퍼레이터는 CRD(사용자 정의 리소스의 형식을 정한 것)로 등록된 종류의 리소스를 보고 파드를 만드는 컨트롤러다. Fabric 네트워크는 나중에 따로 요청해야 생긴다.

순서는 **CA → 피어 → 오더러 → 채널** 이다. Fabric 의 참여자는 모두 인증서로 신원을 증명하므로, 인증서를 발급할 CA 가 먼저 있어야 한다.

```bash
kubectl hlf ca create   --name=org1-ca ...
kubectl hlf ca register --name=org1-ca --user=peer ...
kubectl hlf peer create --ca-name=org1-ca.${ns} ...
```

`create` 는 그런 사용자 정의 리소스를 만들 뿐이고 파드는 오퍼레이터가 띄운다. 그래서 단계마다 파드가 준비될 때까지 기다려야 한다. 우리 스크립트에는 조건 대기 옆에 `sleep 15` 같은 고정 대기도 섞여 있다. 서버가 한가하면 낭비고 바쁘면 모자란다.

### 오더러가 하나면 장애를 견디지 못한다

우리 구성은 오더러(트랜잭션 순서를 정하는 노드)가 1개다. 정족수도 1개라서 이것이 죽으면 새 블록이 만들어지지 않는다. 개발이나 시연에는 쓸 수 있지만 운영으로 가면 먼저 늘려야 한다.

## 설치 상태를 판정할 때 틀리기 쉬운 세 가지

아래는 같은 코드를 읽으며 찾은 문제다. 채널 가입 검증처럼 고쳤다는 기록은 없다.

### 성공 알림이 설치 완료를 기다리지 않는다

```java
executeFabricNetwork(fabricNetwork.getId());   // 비동기 큐에 넣고 바로 돌아온다
notificationService.createByAgency(NotificationType.NETWORK_INSTALL_SUCCESS);
```

설치는 큐에서 몇 분간 이어지는데 알림은 바로 나간다. 비동기 작업이 실패하면 상태만 `ERROR` 로 바뀌고 실패 알림은 없다. 알림은 비동기 작업이 끝나는 자리에서 결과에 따라 보내야 한다.

### 필수가 아닌 파드가 전체 상태를 ERROR 로 만든다

상태 판정이 네임스페이스의 모든 파드를 본다. 그 안에는 블록 탐색기처럼 스크립트가 필수가 아니라고 정한 것도 있다. 탐색기가 죽으면 Fabric 은 정상이어도 `ERROR` 로 보인다. 라벨로 필수 구성요소만 골라야 한다.

### || true 가 삭제 실패를 숨긴다

```bash
kubectl delete ... || true
```

이미 없는 리소스 때문에 멈추지 않으려는 코드지만, 권한 오류나 시간 초과까지 성공으로 바꾼다. 호출한 쪽은 종료 코드만 보므로 하나도 못 지워도 삭제됐다고 기록한다. 없는 리소스만 넘기려면 [`--ignore-not-found`](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_delete/) 를 쓴다.

## 남는 교훈

**명령이 끝난 것과 원하는 상태가 된 것은 다르다.** 설치, 상태 표시, 삭제 모두 같은 곳에서 틀렸다.

- 가입 뒤에는 가입 목록을, 삭제 뒤에는 남은 리소스를 조회한다
- 비동기 작업의 성공은 작업이 끝난 뒤에만 알린다
- 실패를 무시할 때는 무시할 종류를 좁힌다

같이 읽을 글:
[Besu 네트워크는 어떻게 생기나](/BlockChain/Infra/besu-네트워크는-어떻게-생기나.html) ·
[회사마다 클러스터 하나씩 띄운다](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html) ·
[클러스터를 지웠는데 디스크가 안 줄어든다](/BlockChain/Infra/클러스터를-지웠는데-디스크가-안-줄어든다.html)
