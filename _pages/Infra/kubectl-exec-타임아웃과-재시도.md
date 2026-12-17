---
title:  "블록체인 인프라 16편 · kubectl exec 무한 대기에 타임아웃과 재시도 적용하기"
subtitle: "셸 스크립트에 타임아웃과 재시도 넣기"
description: "셸 스크립트에 타임아웃과 재시도 넣기"
categories:
  - Infra
tags:
  - 타임아웃·재시도
  - 셸 스크립트

date: 2026-05-11
thumbnail: "/assets/img/thumbnail/kubernetes_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kubernetes_card.png"
---
## 문제: 스크립트가 멈춘다

- Fabric 네트워크 기동 = bash 스크립트가 `kubectl`을 순서대로 호출
- 증상 — 스크립트가 간헐적으로 **멈춤**. 에러가 아니라 그냥 정지
- 환경 — 폐쇄망 + kind 다중 클러스터. 네트워크 계층이 순탄하지 않음

원인 구조:

- `kubectl`은 기본적으로 요청 타임아웃 없음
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
# 사용: kubectl_with_retry <max_retry> <sleep_sec> kubectl exec ...
kubectl_with_retry() {
  local max_retry=$1; shift
  local sleep_sec=$1; shift
  local attempt=1
  while [ ${attempt} -le ${max_retry} ]; do
    if "$@"; then
      return 0
    fi
    log "    ⚠️ kubectl 명령 실패 (attempt ${attempt}/${max_retry}), ${sleep_sec}s 후 재시도..."
    sleep ${sleep_sec}
    attempt=$((attempt + 1))
  done
  log "    ❌ kubectl 명령 ${max_retry}회 모두 실패"
  return 1
}
```

- 핵심은 `"$@"`
- 명령을 문자열로 받아 `eval` 시 → 인자 안의 공백·따옴표 파손
- 앞 두 인자를 `shift`로 제거하고 나머지를 배열 그대로 실행 → 원본 명령의 인자 경계 유지

### 2. 모든 호출에 타임아웃

- 재시도만으로는 부족 — 첫 호출이 안 끝나면 두 번째 시도 자체가 없음
- 즉 **재시도의 전제 조건이 타임아웃**

- 모든 호출에 `--request-timeout` 부착
- 단, 이 옵션은 API 요청 타임아웃이다. `exec`의 스트리밍과 원격 명령 전체 실행 시간을 같은 값으로 제한한다고 보장할 수는 없다. 실행 전체의 상한이 필요하면 별도의 프로세스 타임아웃도 검증해야 한다
- 작업 성격에 따라 값 차등

| 작업 | 타임아웃 |
|---|---|
| 채널 조인 여부 확인 | 30s |
| MSP 생성, cert/key 복사, 권한 설정 | 60s |
| peer의 채널 조인 | 90s |

- 일괄 단일값의 문제: 짧은 쪽은 실패 인지 지연, 긴 쪽은 정상 작업 중단

### 3. heredoc을 printf로 바꿨다

- 가장 뜻밖의 발견 — pod 안 설정 파일 생성을 위해 `kubectl exec`에 heredoc 사용 중

```bash
kubectl exec ... -- sh -c "
  cat > /tmp/admin-msp/config.yaml << 'CONFIGEOF'
NodeOUs:
  Enable: true
  ...
CONFIGEOF
"
```

- 위 코드는 heredoc 본문까지 `sh -c`의 문자열 인수로 전달
- 원격 셸이 그 문자열에서 종료 마커를 읽으므로 `kubectl`의 stdin 스트리밍을 사용하지 않음
- 따라서 이 코드만으로 stdin 종료 신호가 hang의 원인이었다고 단정할 수는 없음

- 조치: `printf` 한 줄로 변경

```bash
printf 'NodeOUs:\n  Enable: true\n  ClientOUIdentifier:\n    Certificate: cacerts/cacert.pem\n ...' > /tmp/admin-msp/config.yaml
```

- 대가: 가독성 저하
- 변경 사실: 같은 내용을 `printf`로 생성하도록 전환

명령을 바꾼 사실과 hang의 원인 설명은 구분해야 한다.

### 4. 재시도에 검증을 붙였다

- 이 작업의 핵심 지점

- 재시도가 보장하는 것 — "명령의 종료 코드가 0이 될 때까지"뿐
- `kubectl cp`가 0을 반환했는데 파일이 실제로 없는 상황 가능 — 특히 부분적으로 끊긴 연결
- 조치 — 권한 설정 단계 뒤에 필수 파일 존재 검증. `cert.pem`, `priv_sk`, `cacert.pem` 중 하나라도 없으면 즉시 실패

**검증 없는 재시도는 "성공했다고 주장하는 실패"를 세 번 반복하는 것에 불과하다.**

- 오히려 해로운 이유: 재시도 로직의 존재 자체가 안심을 줌
- 결과: 뒤쪽 단계가 터졌을 때 이 지점을 의심 대상에서 제외

같은 이유로 잡은 인접 버그:

- `kubectl wait`는 매칭 Pod가 0개면 타임아웃을 기다리지 않고 **즉시** `no matching resources found` 반환
- CRD 생성 직후 — 오퍼레이터가 아직 Pod 미생성 상태라 여기 걸림
- 조치 — Pod가 생길 때까지 최대 **60초** 폴링 후 readiness 대기

- 전제 지식: "기다리는 명령"이 사실은 안 기다린다는 점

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

- 재시도만 있을 때 — 거짓 성공 반복
- 검증만 있을 때 — 일시적 장애가 영구 실패로 전환

**"기다린다"고 이름 붙은 도구가 정말 기다리는지 확인한다.**

- `kubectl wait` — 안 기다림
- `helm --wait` — 후속 정리가 필요해도 타임아웃까지 먼저 기다릴 수 있음
- 공통점: 이름의 약속과 실제 동작 불일치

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
10. [블록체인 인프라 10편 · Grafana 대시보드 파일 등록과 하위 경로의 로그인 반복 문제 해결](/Kubernetes/grafana-대시보드를-파일로-심는다.html)
11. [블록체인 인프라 11편 · 관측 도구의 Ingress 포트 통합과 경로 재작성](/Kubernetes/ingress로-포트-3개를-1개로-줄였다.html)
12. [블록체인 인프라 12편 · Kubernetes Dashboard로 클러스터 상태 확인하고 리소스 관리하기](/Kubernetes/쿠버네티스-대시보드란.html)
13. [블록체인 인프라 13편 · kind 클러스터의 포트 범위 할당과 서비스 포트 충돌 점검](/BlockChain/Backend/포트-할당-함수를-네-번-고쳤다.html)
14. [블록체인 인프라 14편 · hlf-operator 상태 갱신 오류를 CRD 패치로 우회](/Infra/오퍼레이터-버그를-crd-스키마-패치로-우회하기.html)
15. [블록체인 인프라 15편 · kind 클러스터 삭제 시 Docker 익명 볼륨 정리](/BlockChain/Infra/클러스터를-지웠는데-디스크가-안-줄어든다.html)
16. 블록체인 인프라 16편 · kubectl exec 무한 대기에 타임아웃과 재시도 적용하기 (이 글)
