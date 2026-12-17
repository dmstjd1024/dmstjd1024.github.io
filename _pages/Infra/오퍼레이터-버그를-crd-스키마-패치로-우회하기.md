---
title:  "블록체인 인프라 14편 · hlf-operator 상태 갱신 오류를 CRD 패치로 우회"
subtitle: "오픈소스를 포크하지 않고 고치기"
description: "오픈소스를 포크하지 않고 고치기"
categories:
  - Infra
tags:
  - 쿠버네티스 오브젝트

date: 2026-05-08
thumbnail: "/assets/img/thumbnail/kubernetes_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/kubernetes_card.png"
---
## 문제: 체인코드 상태가 FAILED에서 안 나온다

구조:

- 체인코드 배포 시 Kubernetes에 `FabricChaincode` 커스텀 리소스 생성
- hlf-operator가 이 리소스를 보고 실제 체인코드 pod 기동

증상:

- 배포는 실제로 성공
- `kubectl get fabricchaincodes`의 STATUS가 **FAILED로 고착**
- 한 번 FAILED가 되면 갱신 불가
- 애플리케이션이 이 상태를 읽어 노출 → 정상 체인코드가 화면에서 실패로 표시

## 원인: 오퍼레이터가 자기 스키마를 못 지킨다

hlf-operator v1.9.2의 문제.

- CRD 정의: `status` 하위 `conditions`, `message`가 **required**
- 실제 동작: 오퍼레이터가 status 업데이트 시 이 필드들 누락

결과의 연쇄:

```
오퍼레이터가 status 업데이트 시도
  → conditions/message 누락
  → API 서버가 스키마 validation 거부
  → status 업데이트 실패
  → 오퍼레이터가 이걸 에러로 판단해 FAILED 기록 시도
  → 그 기록도 같은 이유로 실패
  → STATUS는 FAILED에 머문 채 영원히 갱신 불가
```

- 상태 갱신 경로 자체가 봉쇄 → 어떤 값으로도 탈출 불가
- 스스로 만든 스키마를 스스로 못 지키는 상황

<div class="diagram" role="img" aria-label="required 필드 누락으로 status 갱신이 막혀 FAILED 에 고착되는 구조">
{% include diagrams/crd--schema-workaround.svg %}
</div>

## 선택지를 따져봤다

우리 코드가 아니므로 직접 수정 불가. 선택지 세 가지:

| 선택지 | 장점 | 단점 |
|---|---|---|
| 포크해서 패치 | 근본 수정, 상류 기여 가능 | Go 빌드 파이프라인·이미지 레지스트리 필요, 폐쇄망에서 부담. 업스트림 추적 비용이 영구히 발생 |
| 버전 다운그레이드 | 간단 | 이 버전에서만 되는 다른 기능을 잃을 수 있고, 옛 버전에 다른 버그가 있는지 모름 |
| CRD 스키마 패치 | 설치 스크립트 몇 줄, 오퍼레이터 이미지 그대로 | 스키마를 느슨하게 만듦, 업그레이드 시 다시 적용 필요 |

포크 기각 사유:

- 폐쇄망 — 커스텀 이미지 빌드·반입 파이프라인 신설 필요
- 이후 업스트림 릴리스마다 리베이스 관리 필요
- 버그 하나에 대한 대가로는 과함

다운그레이드 기각 사유:

- 버그 없는 버전을 찾아도 다른 기능의 무결성 미보장
- 확인하려면 전체 배포 시나리오 재실행 필요

**세 번째를 골랐다.** 오퍼레이터가 required를 못 지킨다면, required를 걷어내면 된다.

## 어떻게 고쳤나

- 시점: 오퍼레이터 설치 직후
- 조치: CRD `status.required`에서 `conditions`, `message` 제거
- 위치: 설치 스크립트

```bash
kubectl wait --timeout=30s \
  --for=condition=established \
  crd/fabricchaincodes.hlf.kungfusoftware.es 2>/dev/null || true

kubectl patch crd fabricchaincodes.hlf.kungfusoftware.es \
  --type='json' \
  -p='[{"op": "replace", "path": "/spec/versions/0/schema/openAPIV3Schema/properties/status/required", "value": ["status"]}]'
```

- `required`를 `["status"]`만 남기고 축소
- 오퍼레이터가 `conditions` 없이 업데이트해도 API 서버가 수용
- 상태 갱신 경로가 뚫리므로 FAILED 고착 해소

패치 전 `kubectl wait --for=condition=established` 배치가 필수:

- helm 설치 완료 ≠ CRD의 API 서버 등록 완료
- 즉시 patch 시 "리소스 없음"으로 실패

### sleep 20을 kubectl wait로 바꿨다

같은 커밋에서 인접한 문제도 정리. 체인코드 pod 대기 코드의 원래 모습:

```bash
log_info "Waiting for chaincode pod to be ready..."
sleep 20
```

문제점:

- 20초 후 아무 확인 없음
- 느린 환경 — 20초 부족
- 빠른 환경 — 20초 낭비
- **20초 뒤 pod 미기동 상태여도 스크립트는 그대로 진행**

실제 readiness 기준으로 교체:

```bash
if ! kubectl wait --for=condition=ready pod \
    -l "app=${CC_RESOURCE_NAME}" \
    -n "${K8S_NAMESPACE}" \
    --timeout=120s; then
    log_error "Chaincode pod did not become ready within 120s"
    kubectl get pods -n "${K8S_NAMESPACE}" -l "app=${CC_RESOURCE_NAME}"
    kubectl logs -n "${K8S_NAMESPACE}" -l "app=${CC_RESOURCE_NAME}" --tail=30 || true
    exit 1
fi
```

- 준비 완료 시 즉시 진행
- 대기 실패 시 pod 목록 + 로그 30줄 출력 후 실패. 매칭 Pod가 아직 없으면 120초를 기다리지 않고 즉시 실패할 수 있음

요점: 실패 시 조사에 필요한 정보를 그 자리에서 확보 — 나중에 다시 보면 pod가 이미 재시작된 뒤

판단 기준의 이동: CRD STATUS → **실제 pod readiness**

- 앞의 버그 탓에 CRD STATUS는 애초에 신뢰 불가한 신호
- 알고 싶은 것은 "체인코드가 실제로 동작하는가" → pod에 직접 질의

## 남는 교훈

**업스트림 버그를 만났을 때 기본값은 포크가 아니다.** 포크는 가장 근본적으로 보이지만 유지 비용이 영구히 발생한다.

- 우회로가 몇 줄 + 영향 범위 협소 → 우회가 합리적인 경우 다수

**우회 조치에는 우회라는 표시를.**

- 스크립트에 버전(v1.9.2)과 증상을 주석으로 기록
- 해당 버그가 수정된 오퍼레이터 버전인지 확인한 뒤 이 패치 제거 여부 판단
- 존재 이유를 모르면 아무도 삭제 불가 → 이번엔 이 패치가 부채로 전환

**믿을 수 없는 신호에 의존하는 대기를 계속 정교하게 만들 필요는 없다.**

- CRD STATUS → pod readiness 전환 시점에 문제 대폭 단순화
- 대기 조건 정교화보다 "무엇을 근거로 기다리는가"가 선행 질문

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
14. 블록체인 인프라 14편 · hlf-operator 상태 갱신 오류를 CRD 패치로 우회 (이 글)
15. [블록체인 인프라 15편 · kind 클러스터 삭제 시 Docker 익명 볼륨 정리](/BlockChain/Infra/클러스터를-지웠는데-디스크가-안-줄어든다.html)
16. [블록체인 인프라 16편 · kubectl exec 무한 대기에 타임아웃과 재시도 적용하기](/Infra/kubectl-exec-타임아웃과-재시도.html)
