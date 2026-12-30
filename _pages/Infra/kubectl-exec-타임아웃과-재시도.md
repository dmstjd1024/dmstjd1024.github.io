---
title:  "kubectl exec 무한 대기에 타임아웃과 재시도 적용하기"
subtitle: "kubectl 은 기본적으로 요청 제한 시간이 없다. 작업별 --request-timeout 과 재시도 함수, 재시도 뒤의 파일 검증을 bash 로 넣었다. 실행 전체의 상한은 timeout 명령으로 따로 건다"
description: "kubectl 은 기본적으로 요청 제한 시간이 없다. 작업별 --request-timeout 과 재시도 함수, 재시도 뒤의 파일 검증을 bash 로 넣었다. 실행 전체의 상한은 timeout 명령으로 따로 건다"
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
## 문제: 스크립트가 멈춘다

- Fabric 네트워크 기동 = bash 스크립트가 `kubectl`을 순서대로 호출
- 증상 — 스크립트가 간헐적으로 **멈춤**. 에러가 아니라 그냥 정지
- 환경 — 폐쇄망 + kind 다중 클러스터. 네트워크 계층이 순탄하지 않음

원인 구조:

- `kubectl`은 기본적으로 요청 타임아웃 없음 — [`--request-timeout` 기본값이 0](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_exec/)이고, 0은 제한하지 않는다는 뜻
- `kubectl exec`은 API 서버와 스트리밍 연결 수립
- 이 연결이 끊기면 클라이언트는 그 사실을 모른 채 계속 대기
- 스크립트는 그 앞에서 무한정 대기, 애플리케이션은 그 스크립트 종료를 대기

<div class="diagram" role="img" aria-label="연결이 끊겨도 모른 채 대기하는 구조와 그 전파">
{% include diagrams/kubectl--hang.svg %}
</div>

## 어떻게 고쳤나

### 1. 재시도 래퍼

- 조치: `kubectl` 호출을 감싸는 함수 추가

```bash
log() { echo "$*" >&2; }

# 사용: kubectl_with_retry <max_retry> <sleep_sec> kubectl exec ...
kubectl_with_retry() {
  local max_retry=$1; shift
  local sleep_sec=$1; shift
  local attempt=1
  while [ ${attempt} -le ${max_retry} ]; do
    if "$@"; then
      return 0
    fi
    log "    ⚠️ kubectl 명령 실패 (attempt ${attempt}/${max_retry})"
    attempt=$((attempt + 1))
    # 마지막 실패 뒤에는 쉬지 않는다
    if [ ${attempt} -le ${max_retry} ]; then sleep ${sleep_sec}; fi
  done
  log "    ❌ kubectl 명령 ${max_retry}회 모두 실패"
  return 1
}
```

- 당시 함수는 마지막 실패 뒤에도 한 번 더 쉬었다. 그 부분은 고쳐서 옮겼다
- 핵심은 `"$@"`
- 명령을 문자열로 받아 `eval` 시 → 인자 안의 공백·따옴표 파손
- 앞 두 인자를 `shift`로 제거하고 나머지를 배열 그대로 실행 → 원본 명령의 인자 경계 유지

### 2. 모든 호출에 타임아웃

- 재시도만으로는 부족 — 첫 호출이 안 끝나면 두 번째 시도 자체가 없음
- 즉 **재시도의 전제 조건이 타임아웃**

- 모든 호출에 `--request-timeout` 부착
- 단, 이 옵션은 API 요청 하나의 제한이다. `exec` 의 스트리밍과 원격 명령 전체를 같은 값으로 끊어 준다는 보장은 문서에 없다. **전체 실행의 상한은 GNU `timeout` 으로 따로 건다**

```bash
# 시도마다 90초가 지나면 kubectl 프로세스를 끝내고 다음 시도로 넘어간다
kubectl_with_retry 3 5 timeout -k 5s 90s \
  kubectl exec "$POD" --request-timeout=90s -- ls /tmp/admin-msp
```

- `timeout` 은 시간이 지나면 프로세스를 끝내고 124 를 돌려주므로 위 래퍼가 실패로 본다. `kubectl exec` 자리에 `sleep 100` 을 넣고 제한 2초, 재시도 간격 1초로 돌리니 세 번 끊고 8초 만에 실패로 끝났다
- 끊기는 것은 내 쪽 프로세스다. pod 안의 명령은 남아 있을 수 있으므로 다시 실행해도 안전한 명령에만 쓴다
- 당시 작업에서 적용한 것은 `--request-timeout` 까지다. `timeout` 은 이 글을 고치며 더한 보완이고, 적용 뒤 멈춤이 완전히 사라졌는지는 기록에 남아 있지 않다
- 작업 성격에 따라 값 차등

| 작업 | 타임아웃 |
|---|---|
| 채널 조인 여부 확인 | 30s |
| MSP 생성, cert/key 복사, 권한 설정 | 60s |
| peer의 채널 조인 | 90s |

- 일괄 단일값의 문제: 짧은 쪽은 실패 인지 지연, 긴 쪽은 정상 작업 중단

### 3. heredoc 은 원인이라는 근거가 없다

당시에는 pod 안에 설정 파일을 만들던 heredoc 도 멈춤을 일으킬 수 있다고 보고 `printf` 로 바꿨다. 하지만 `kubectl exec ... -- sh -c "..."` 의 문자열 안에 든 heredoc 은 원격 셸이 읽는다. `kubectl` 의 표준입력을 쓰지 않으므로 원인이라는 근거가 없다. 따라 할 필요는 없다.

### 4. 재시도에 검증을 붙였다

- 이 작업의 핵심 지점

- 재시도가 보장하는 것 — "명령의 종료 코드가 0이 될 때까지"뿐
- `kubectl cp`가 0을 반환했는데 파일이 실제로 없는 상황 가능 — 특히 부분적으로 끊긴 연결
- 조치 — 권한 설정 단계 뒤에 필수 파일 존재 검증. `cert.pem`, `priv_sk`, `cacert.pem` 중 하나라도 없으면 즉시 실패

```bash
# 새로 쓴 예시. test -s 는 파일이 있고 크기가 0보다 큰지 본다. 검증도 멈출 수 있어 상한을 건다
timeout -k 5s 40s kubectl exec "$POD" --request-timeout=30s -- sh -c '
  missing=0
  for f in signcerts/cert.pem keystore/priv_sk cacerts/cacert.pem; do
    test -s "/tmp/admin-msp/$f" || { echo "없거나 비어 있음: $f" >&2; missing=1; }
  done
  exit $missing
' || { log "    ❌ MSP 파일 검증 실패"; exit 1; }
```

있기만 한지 보는 `test -f` 로는 복사가 끊겨 생긴 빈 파일을 놓친다. 안쪽 스크립트만 컨테이너에서 돌려, `cacert.pem` 을 빈 파일로 두면 1, 내용을 채우면 0 으로 끝나는 것을 확인했다.

**재시도는 종료 코드가 0이면 바로 끝난다. 그래서 검증이 없으면 첫 번째 거짓 성공을 그대로 통과시킨다.**

- 오히려 해로운 이유: 재시도 로직의 존재 자체가 안심을 줌
- 결과: 뒤쪽 단계가 터졌을 때 이 지점을 의심 대상에서 제외

같은 이유로 잡은 인접 버그:

- `kubectl wait`는 매칭 Pod가 0개면 타임아웃을 기다리지 않고 **즉시** `no matching resources found` 반환
- CRD 생성 직후 — 오퍼레이터가 아직 Pod 미생성 상태라 여기 걸림
- 조치 — Pod가 생길 때까지 최대 **60초** 폴링 후 readiness 대기

- 전제 지식: 대상이 아직 하나도 없으면 "기다리는 명령"이 기다리지 않는다는 점
- 이름을 아는 리소스라면 kubectl 1.31 부터 [`--for=create`](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_wait/) 로 생성부터 기다릴 수 있다

```bash
kubectl wait --for=create pod/my-pod --timeout=60s
kubectl wait --for=condition=Ready pod/my-pod --timeout=60s
```

## 별건: `helm uninstall --wait`가 만든 연쇄

- 삭제 경로에도 후속 정리를 막는 장시간 대기 존재
- 원인: PV finalizer가 남아 `helm uninstall --wait`가 삭제 완료를 기다림. Helm 3의 `--wait`는 기본 `--timeout` 5분의 제한을 받으므로 무한 대기라고 일반화할 수는 없음

```
PV finalizer 잔존
  → helm uninstall --wait 삭제 완료 대기
  → 삭제 스크립트 중단
  → 애플리케이션이 응답을 못 받음
  → 네트워크 상태 DELETE_FAILED
```

- 이 스크립트는 helm 뒤에서 **직접** Pod/PVC/PV finalizer를 강제 정리하는 로직을 이미 보유
- 즉 helm이 따로 기다릴 이유가 없었음
- 조치 — `--wait` 제거, `--timeout 60s` 부여

## 남는 교훈

**모든 원격 호출에는 타임아웃이 있어야 한다.** 기본값이 "무한 대기"인 도구는 생각보다 많다.

- 무한 대기가 실패보다 나쁜 이유: 실패는 다음 단계로 진행, 대기는 자원만 점유

**재시도와 검증은 세트다.**

- 재시도만 있을 때 — 거짓 성공을 그대로 통과
- 검증만 있을 때 — 일시적 장애가 영구 실패로 전환

**"기다린다"고 이름 붙은 도구가 정말 기다리는지 확인한다.**

- `kubectl wait --for=condition=...` — 대상이 있으면 기다리고, 0개면 바로 오류로 끝난다. 생성부터 기다리려면 `--for=create` 를 먼저 둔다
- `helm --wait` — 후속 정리가 필요해도 타임아웃까지 먼저 기다릴 수 있음
- 공통점: 이름의 약속과 실제 동작 불일치

같이 읽을 글:
[Fabric 피어의 채널 가입 확인과 설치 순서](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) ·
[hlf-operator 상태 갱신 오류를 CRD 패치로 우회](/Infra/오퍼레이터-버그를-crd-스키마-패치로-우회하기.html)
