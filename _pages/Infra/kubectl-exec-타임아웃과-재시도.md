---
title:  "kubectl exec 무한 대기에 타임아웃과 재시도 적용하기"
subtitle: "kubectl 은 기본적으로 요청 제한 시간이 없다. 호출마다 실행 상한을 걸고, 파일 복사와 내용 검증을 한 묶음으로 재시도하는 bash 스크립트를 정리했다"
description: "kubectl 은 기본적으로 요청 제한 시간이 없다. 호출마다 실행 상한을 걸고, 파일 복사와 내용 검증을 한 묶음으로 재시도하는 bash 스크립트를 정리했다"
categories:
  - Infra
tags:
  - 타임아웃·재시도
  - 셸 스크립트

date: 2026-05-11
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/kubernetes_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kubernetes_card.png"
---
## 한 줄로

`kubectl exec` 과 `cp` 는 연결이 끊긴 줄 모르고 계속 기다릴 수 있다. 세 가지를 함께 넣는다.

1. **타임아웃** — 멈춘 호출을 끝낸다. 이것이 없으면 재시도가 시작되지 않는다
2. **재시도** — 잠깐 끊긴 연결을 넘긴다
3. **검증** — 종료 코드는 0인데 파일이 잘못 복사된 경우를 잡는다. 걸리면 복사부터 다시 한다

아래는 인증서와 키를 파드에 복사하는 예시다.

```bash
#!/usr/bin/env bash
# 사용: copy-msp.sh <네임스페이스> <파드> <컨테이너> <로컬 MSP 디렉터리>
set -u
NS=$1 POD=$2 CONTAINER=$3 SRC=$4
DEST=/tmp/admin-msp

command -v timeout >/dev/null || { echo "GNU timeout 이 필요하다 (macOS: brew install coreutils)" >&2; exit 1; }

# kubectl 한 번의 상한. API 요청 제한보다 5초 뒤에 프로세스를 끝낸다
k() {
  local sec=$1 sub=$2; shift 2
  timeout -k 5s "$((sec + 5))s" kubectl "$sub" --request-timeout="${sec}s" -n "$NS" -c "$CONTAINER" "$@"
}

# 복사와 검증을 한 묶음으로 둔다. 검증에 걸리면 복사부터 다시 한다
copy_and_verify() {
  local f want got
  k 60 exec "$POD" -- mkdir -p "$DEST/signcerts" "$DEST/keystore" "$DEST/cacerts" || return 1
  for f in signcerts/cert.pem keystore/priv_sk cacerts/cacert.pem; do
    k 60 cp "$SRC/$f" "$POD:$DEST/$f" || return 1
    want=$(cksum < "$SRC/$f") || return 1
    got=$(k 30 exec "$POD" -- sh -c 'cksum < "$1"' _ "$DEST/$f") || return 1
    [ "$got" = "$want" ] || { echo "내용이 다르다: $f" >&2; return 1; }
  done
}

# 사용: retry <횟수> <간격 초> <명령...>
retry() {
  local max=$1 sleep_sec=$2 attempt; shift 2
  for ((attempt = 1; attempt <= max; attempt++)); do
    "$@" && return 0
    echo "실패 ${attempt}/${max}: $*" >&2
    if ((attempt < max)); then sleep "$sleep_sec"; fi
  done
  return 1
}

retry 3 5 copy_and_verify || { echo "MSP 복사 실패" >&2; exit 1; }
echo "MSP 복사 완료"
```

실제 클러스터 대신 가짜 `kubectl` 을 끼워 돌렸다. 상한과 대기 시간은 1~2초로 줄였다.

| 가짜 kubectl 의 동작 | 결과 |
|---|---|
| 첫 호출이 끝나지 않음 | 끊고 두 번째 시도에서 성공 |
| 첫 복사가 빈 파일을 만들고 0을 반환 | `내용이 다르다` → 다시 복사해 성공 |
| 첫 복사가 앞부분만 쓰고 0을 반환 | `내용이 다르다` → 다시 복사해 성공 |
| 계속 실패 | 3회 뒤 종료 코드 1 |

- `kubectl cp` 를 쓰려면 컨테이너에 `tar` 가 있어야 한다. 검증에는 `cksum` 이 필요하다
- 끊기는 것은 내 쪽 프로세스다. 파드 안의 명령은 남아 있을 수 있으므로 **다시 실행해도 안전한 명령만** 재시도한다

## 문제: 스크립트가 멈춘다

폐쇄망의 kind 클러스터 여러 개에 Fabric 네트워크를 띄우는 bash 스크립트가 있었다. `kubectl` 을 순서대로 부르는데, 간헐적으로 오류 없이 멈췄다.

`kubectl` 의 [`--request-timeout` 기본값은 0](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_exec/)이고, 0은 제한하지 않는다는 뜻이다. `kubectl exec` 은 API 서버와 스트리밍 연결을 맺는다. 이 연결이 끊긴 것을 클라이언트가 모르면 계속 기다린다. 스크립트는 `kubectl` 을, 애플리케이션은 스크립트를 기다렸다.

<div class="diagram" role="img" aria-label="연결이 끊겨도 모른 채 대기하는 구조와 그 전파">
{% include diagrams/kubectl--hang.svg %}
</div>

## 타임아웃은 두 겹으로 건다

`--request-timeout` 은 API 요청 하나의 제한이다. `exec` 의 스트리밍과 원격 명령 전체를 같은 값으로 끊어 준다는 보장은 문서에 없다. 그래서 **전체 실행의 상한은 GNU `timeout` 으로 따로 건다.** 시간이 지나면 프로세스를 끝내고 0이 아닌 코드를 돌려주므로 재시도로 이어진다.

당시 작업에서 적용한 것은 `--request-timeout` 까지다. 값은 작업마다 다르게 줬다. 하나로 통일하면 짧은 작업은 실패를 늦게 알고, 긴 작업은 정상인데 끊긴다.

| 작업 | `--request-timeout` | 재시도 |
|---|---|---|
| 채널 조인 여부 확인(체인코드 배포 스크립트) | 30s | 없음 |
| MSP(Fabric 의 인증서 묶음) 디렉터리 생성, 인증서·키 복사, 권한 설정 | 60s | 3회 |
| 피어의 채널 조인 | 90s | 3회 |

모든 호출에 붙인 것은 아니다. 파드 이름과 시크릿을 읽는 `get`, 채널 블록 파일을 복사하는 `cp`, 네트워크 생성 스크립트의 조인 확인 `exec` 등에는 빠져 있었다. 적용한 뒤 멈춤이 완전히 사라졌는지는 기록에 없다. 새로 만든다면 위 예시의 `k` 같은 함수를 두고 모든 호출이 그것을 거치게 한다.

## 재시도에 검증을 붙인다

**재시도는 종료 코드가 0이면 바로 끝난다. 그래서 검증이 없으면 거짓 성공을 그대로 통과시킨다.** 그러면 한참 뒤의 단계가 실패하고, 재시도까지 넣은 복사 단계는 의심하지 않게 된다.

당시에는 권한 설정 명령의 끝에서 `cert.pem`, `priv_sk`, `cacert.pem` 이 있는지 `[ -f ]` 로 확인했다. 두 가지가 모자랐다.

- 파일이 있기만 하면 통과한다. 비었거나 잘린 파일을 놓친다. 예시는 `cksum` 으로 원본과 내용을 비교한다
- 복사와 검증이 따로 재시도된다. 검증을 세 번 해도 복사는 다시 하지 않는다. 예시는 `copy_and_verify` 하나로 묶었다

묶은 함수는 `"$@" && return 0` 으로 부른다. 이렇게 부른 함수 안에서는 `set -e` 가 꺼지므로, 각 줄에 `|| return 1` 을 직접 붙인다.

## 기다리는 명령도 확인한다

`kubectl wait` 는 라벨에 맞는 파드가 하나도 없으면 타임아웃을 기다리지 않고 바로 `no matching resources found` 로 끝난다. 리소스를 만든 직후에는 오퍼레이터가 아직 파드를 만들지 않아 여기에 걸렸다. 파드가 생길 때까지 최대 60초 폴링한 뒤 준비 상태를 기다리게 고쳤다.

이름을 아는 리소스라면 kubectl 1.31 부터 [`--for=create`](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_wait/) 로 생성부터 기다릴 수 있다.

```bash
kubectl wait --for=create pod/my-pod --timeout=60s
kubectl wait --for=condition=Ready pod/my-pod --timeout=60s
```

## 정리

- 원격 호출에는 타임아웃을 건다. 재시도는 그다음이다
- 재시도하는 단위 안에 검증을 넣는다
- `kubectl wait` 는 대상이 없으면 기다리지 않는다. 생성부터 확인한다

같이 읽을 글:
[Fabric 피어의 채널 가입 확인과 설치 순서](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) ·
[hlf-operator 1.9.2 체인코드가 FAILED 에 머무는 원인과 재조정](/Infra/오퍼레이터-버그를-crd-스키마-패치로-우회하기.html)
