---
title:  "Hyperledger Fabric 상태 DB로 LevelDB와 CouchDB 중 고르는 기준"
subtitle: "JSON 필드 조건으로 조회해야 하면 CouchDB를 고른다. 나중에 바꿀 수 없고, 피어마다 CouchDB 컨테이너가 하나씩 늘어난다"
description: "JSON 필드 조건으로 조회해야 하면 CouchDB를 고른다. 나중에 바꿀 수 없고, 피어마다 CouchDB 컨테이너가 하나씩 늘어난다"
categories:
  - Docker
tags:
  - Hyperledger Fabric

date: 2026-08-28
last_modified_at: 2026-12-29
thumbnail: "/assets/img/thumbnail/docker_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/docker_card.png"
---
## 결론부터

- 키나 키 범위로만 조회하면 기본값인 **LevelDB** 로 충분하다
- 체인코드에서 **JSON 값의 필드를 조건으로 조회**해야 하면 **CouchDB** 를 고른다
- **네트워크를 만들기 전에 정해야 한다.** 피어의 상태 DB 를 LevelDB 에서 CouchDB 로 바꾸는 것은 [지원되지 않는다](https://hyperledger-fabric.readthedocs.io/en/latest/couchdb_tutorial.html)
- 모든 피어가 같은 종류를 써야 하고, CouchDB 는 피어마다 하나씩 필요하다

## 상태 DB 가 하는 일

블록체인 원장에는 거래 기록이 순서대로 쌓인다. "지금 값이 무엇인가" 를 알려고 매번 처음부터 계산할 수는 없으므로, Fabric 피어는 현재 값만 따로 저장한다. 이것이 상태 DB(state database)다.

```
원장(블록) : 거래 기록 전체
상태 DB    : 키마다 현재 값
```

## 두 DB 의 차이

| 구분 | LevelDB (기본) | CouchDB |
|---|---|---|
| 위치 | 피어 프로세스에 내장 | 피어와 별도 프로세스 |
| 키·키 범위·복합 키 조회 | 가능 | 가능 |
| JSON 필드 조건 조회 | 불가 | 가능 |
| 추가로 관리할 것 | 없음 | 컨테이너·계정·인덱스 |

LevelDB 에서도 소유자를 복합 키(composite key)에 넣어 두면 "이 소유자의 자산" 을 조회할 수 있다. **조회 화면이 있다는 이유만으로 CouchDB 가 필요한 것은 아니다.** 조건으로 쓸 필드가 여럿이고 자주 바뀌면 CouchDB 가 유리하다.

CouchDB 에서는 체인코드가 이런 조건을 넘길 수 있다.

```json
{"selector": {"docType": "asset", "owner": "홍길동"}}
```

## JSON 조회를 쓸 때 주의할 점

[공식 문서](https://hyperledger-fabric.readthedocs.io/en/latest/couchdb_as_state_database.html)는 JSON 조회의 결과 집합이 체인코드를 실행한 시점과 블록을 확정하는 시점 사이에 같다고 보장하지 않는다. 그래서 **한 트랜잭션에서 JSON 조회와 원장 갱신을 함께 하지 말라**고 적어 둔다. 읽기 전용 조회에만 쓴다.

조건에 쓰는 필드에는 인덱스를 체인코드와 함께 배포한다. 통계나 대시보드처럼 많은 데이터를 모으는 용도라면 원장 밖의 별도 DB 에 적재하는 방식을 문서가 권한다.

## hlf-operator 에서 지정하는 법

Kubernetes 에서 Fabric 을 띄우는 hlf-operator 의 CLI 로 피어를 만들 때 이렇게 골랐다.

```bash
kubectl hlf peer create --statedb=couchdb \
  --couchdb-repository=${COUCHDB_IMAGE} \
  ...
```

`--statedb` 를 적지 않으면 LevelDB 로 간다. 내가 쓴 v1.9.2 는 저장소와 태그를 따로 받고, 태그를 생략하면 `3.1.1` 을 쓴다. **저장소 인자에 태그가 없다고 `latest` 를 쓰는 것은 아니다.**

## 피어마다 컨테이너가 하나 늘어난다

| 조직 | 조직당 피어 | 피어 | CouchDB | 컨테이너 합계 |
|---:|---:|---:|---:|---:|
| 2 | 1 | 2 | 2 | 4 |
| 2 | 2 | 4 | 4 | 8 |
| 3 | 2 | 6 | 6 | 12 |

v1.9.2 는 CouchDB 를 피어와 같은 파드 안에 붙인다. 그래서 `kubectl get pods` 의 파드 수는 그대로이고 컨테이너 수만 늘어난다. 자원 상한을 계산할 때 파드 수만 세면 빠뜨린다.

모니터링도 따로 챙겨야 한다. 내가 본 구성에서는 CouchDB 지표를 내보내는 exporter 이미지를 받아 두기만 하고 설치하지 않아서, CouchDB 전용 지표가 수집되지 않았다.

## 정리

- 고르는 기준은 **JSON 필드 조건 조회가 필요한가** 하나로 좁혀진다
- 나중에 바꿀 수 없으므로 네트워크를 만들기 전에 정한다
- CouchDB 를 고르면 피어 수만큼 컨테이너·인덱스·모니터링 대상이 늘어난다
- JSON 조회 결과로 원장을 갱신하지 않는다

같이 읽을 글:
[Fabric 네트워크 설치와 채널 가입 검증](/BlockChain/Infra/fabric-네트워크는-어떻게-생기나.html) ·
[kubectl exec 로 PostgreSQL 스키마 적용하기](/Docker/postgres-explorer-전용-db.html)
