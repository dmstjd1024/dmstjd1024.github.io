---
title:  "쿠버네티스 볼륨의 Permission denied를 초기화 컨테이너로 해결하기"
subtitle: "root가 아닌 UID로 도는 컨테이너가 볼륨에 쓰지 못할 때 fsGroup을 먼저 검토하고, 안 되면 초기화 컨테이너에서 chown을 실행한다"
description: "root가 아닌 UID로 도는 컨테이너가 볼륨에 쓰지 못할 때 fsGroup을 먼저 검토하고, 안 되면 초기화 컨테이너에서 chown을 실행한다"
categories:
  - Docker
tags:
  - 컨테이너 볼륨
  - 쿠버네티스 오브젝트
  - 컨테이너 이미지

date: 2026-08-28
last_modified_at: 2026-12-29
thumbnail: "/assets/img/thumbnail/docker_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/docker_card.png"
---
## 한 줄로

root 가 아닌 사용자로 도는 컨테이너가 볼륨에 쓰지 못하면(`Permission denied`), 볼륨의 소유자·그룹·권한과 프로세스의 UID·GID 를 비교한다. 쓸 권한이 없다면 `fsGroup` 으로 먼저 맞춰 보고, 그 볼륨에서 듣지 않으면 **초기화 컨테이너가 root 로 `chown` 을 한 번 실행**하게 한다.

## 문제: 볼륨 주인은 root, 프로세스는 UID 1000

Kubernetes 에 올린 Hyperledger Besu(이더리움 계열 블록체인 노드) 차트가 이 상황을 다룬다. Besu 는 블록 데이터를 볼륨에 쓴다.

```
볼륨 주인 : root (UID 0)
Besu 실행 : UID 1000
결과      : 쓰기 권한 없음 → 기동 실패
```

파드 안에서 숫자로 확인하면 바로 보인다.

```bash
kubectl exec <파드> -- id              # 프로세스의 UID·GID
kubectl exec <파드> -- ls -ldn /data   # 볼륨 디렉터리의 UID·GID·권한
```

컨테이너가 계속 죽어서 `exec` 가 안 되면 `kubectl logs <파드> --previous` 로 직전 로그를 본다.

## 먼저 검토할 것: fsGroup

파드의 `securityContext.fsGroup` 을 지정하면 [볼륨의 그룹이 그 GID 가 되고, 컨테이너 프로세스도 그 그룹에 속한다](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/). root 컨테이너를 추가하지 않아도 된다.

```yaml
spec:
  securityContext:
    runAsUser: 1000
    runAsGroup: 1000
    fsGroup: 1000
```

다만 볼륨을 붙이는 드라이버에 따라 소유권이 바뀌지 않을 수 있다. 적용한 뒤 위의 `ls -ldn` 으로 결과를 확인한다.

## 안 되면: 초기화 컨테이너에서 chown

[초기화 컨테이너](https://kubernetes.io/docs/concepts/workloads/pods/init-containers/)(init container)는 본 컨테이너보다 먼저 실행되고, **성공해야 본 컨테이너가 시작된다.** Besu 차트는 이 방식을 쓴다.

```yaml
initContainers:
  - name: volume-permission-besu
    image: "localhost:5001/busybox:latest"
    command: ["sh", "-c", "chown -R 1000:1000 /data"]
    securityContext:
      runAsUser: 0
    volumeMounts:          # 본 컨테이너와 같은 볼륨을 붙인다 (이름은 예시)
      - name: data
        mountPath: /data
```

- `runAsUser: 0` 은 **이 컨테이너에만** 붙는다. 본 컨테이너는 계속 UID 1000 으로 돈다
- `chown` 하나만 필요해서 작은 이미지인 busybox 를 쓴다
- 파드가 `Init:Error` 나 `Init:CrashLoopBackOff` 에 머물면 본 컨테이너가 아니라 초기화 컨테이너의 로그를 본다

```bash
kubectl logs <파드> -c volume-permission-besu
```

## 필요한 환경에서만 켠다

이 차트는 초기화 컨테이너를 항상 넣지 않고 조건을 건다.

{% raw %}
```yaml
{{- if has .Values.cluster.provider .Values.volumePermissionsFix }}
```
{% endraw %}

```yaml
volumePermissionsFix:
  - local
  - aws
```

차트 주석은 [minikube 에서 볼륨을 root 만 쓸 수 있던 문제](https://github.com/kubernetes/minikube/issues/1990)를 이유로 적어 뒀다. 내가 쓴 환경은 `provider: local` 이라 이 컨테이너가 실제로 들어갔다.

## 주의할 점

- **root 실행을 금지한 클러스터에서는 거부될 수 있다.** 파드 보안 정책이 있으면 `fsGroup` 이나 스토리지 쪽 설정으로 풀어야 한다
- `chown -R` 은 파일 수만큼 걸린다. 파드가 새로 뜰 때마다 실행되므로 데이터가 많으면 시작이 늦어진다
- 위 예시의 `latest` 태그는 원래 설정 그대로다. 레지스트리를 다시 채울 때 다른 버전이 들어올 수 있으므로 버전을 고정하는 편이 낫다. 이 설정에서 고치지는 않았다

## 정리

- 증상은 `Permission denied`, 확인할 것은 **프로세스의 UID·GID 와 볼륨의 소유자·그룹·권한**이다
- `fsGroup` 을 먼저 쓰고 결과를 `ls -ldn` 으로 확인한다
- 듣지 않는 볼륨이면 초기화 컨테이너에서 `chown` 한다. root 권한은 그 컨테이너에만 준다

같이 읽을 글:
[폐쇄망 kind 클러스터에서 로컬 레지스트리 연결하기](/Docker/registry-2-자기-자신을-담고-있는-레지스트리.html) ·
[Besu 네트워크 배포 절차](/BlockChain/Infra/besu-네트워크는-어떻게-생기나.html)
