---
title:  "kind 클러스터에서 로컬 레지스트리 이미지를 못 받을 때 containerd 설정"
subtitle: "노드 안의 localhost는 노드 자신을 가리켜 ImagePullBackOff가 난다. localhost:5001을 레지스트리 컨테이너 이름으로 연결하고 설치할 때 접근을 검사한다"
description: "노드 안의 localhost는 노드 자신을 가리켜 ImagePullBackOff가 난다. localhost:5001을 레지스트리 컨테이너 이름으로 연결하고 설치할 때 접근을 검사한다"
categories:
  - Docker
tags:
  - 컨테이너 이미지
  - 설정 동기화

date: 2026-08-28
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/docker_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/docker_card.png"
---
## 한 줄로

호스트에서는 `localhost:5001` 로 push 가 되는데 kind 클러스터의 파드가 `ImagePullBackOff` 라면, **노드 안에서 `localhost` 가 노드 자신을 가리키는 문제**부터 의심한다. 이미지 이름은 그대로 두고, 노드의 containerd 에 "`localhost:5001` 은 `kind-registry:5000` 으로 가라" 고 알려준다.

```toml
# 각 kind 노드의 /etc/containerd/certs.d/localhost:5001/hosts.toml
[host."http://kind-registry:5000"]
```

## 왜 localhost 로는 안 되나

kind 는 Docker 컨테이너 하나를 Kubernetes 노드로 쓴다. 이미지를 받는 주체는 내 셸이 아니라 그 노드 안의 containerd 다.

```
[ 호스트 ]       localhost:5001  →  레지스트리 컨테이너
[ kind 노드 ]    localhost:5001  →  노드 자신 (레지스트리 없음)
```

레지스트리는 노드 옆에 있는 다른 컨테이너다. 같은 Docker 네트워크에 붙이면 컨테이너 이름으로 찾을 수 있다. 포트도 다르다. 밖에서는 5001, 컨테이너끼리는 5000 이다.

## 겪은 문제: server 를 localhost 로 적었다

인터넷이 끊긴 망에서 회사마다 kind 클러스터를 띄우는 플랫폼이었다. 모든 클러스터가 호스트의 레지스트리 하나에서 이미지를 받는다. 노드에 넣은 설정이 이랬다.

```diff
- server = "http://localhost:5001"
+ server = "http://kind-registry:5000"
```

**`server` 가 노드 안에서 다시 `localhost` 를 가리키고 있었다.** 다만 `server` 는 `[host]` 에 적은 주소가 모두 실패했을 때 쓰는 예비 주소이고([containerd 문서](https://github.com/containerd/containerd/blob/main/docs/hosts.md#server-field)), 당시 파일에도 `[host."http://kind-registry:5000"]` 는 있었다. 그래서 이 줄만으로 이미지를 못 받았다고 볼 수는 없고, 실제 원인은 확인하지 못했다.

노드에서 레지스트리에 닿지 않아도 클러스터는 정상으로 만들어진다. 문제는 나중에 파드가 뜰 때 이미지를 받지 못하는 모습으로 나타나서, 레지스트리 설정이 원인이라는 것을 알기 어렵다.

## 설정하는 순서

[kind 공식 가이드](https://kind.sigs.k8s.io/docs/user/local-registry/)와 같은 방식이다.

### 1. 레지스트리를 띄운다

```bash
docker run -d --restart=always --name kind-registry \
  -p "127.0.0.1:5001:5000" registry:2
```

`-p 5001:5000` 처럼 주소를 빼면 인증 없는 레지스트리가 모든 네트워크 인터페이스에 열린다. 같은 서버 안에서만 쓴다면 위처럼 `127.0.0.1` 로 묶는다. 다른 서버에서도 받아야 한다면 [TLS 와 인증](https://distribution.github.io/distribution/about/deploying/)을 먼저 붙인다.

### 2. 클러스터가 certs.d 폴더를 읽게 한다

공식 가이드에 따르면 kind v0.27.0 이후의 노드 이미지에서는 이 단계가 필요 없다. 그보다 오래된 이미지를 쓴다면 넣는다.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
containerdConfigPatches:
  - |-
    [plugins."io.containerd.grpc.v1.cri".registry]
      config_path = "/etc/containerd/certs.d"
```

### 3. 노드마다 hosts.toml 을 넣고 네트워크를 연결한다

```bash
for node in $(kind get nodes --name "$CLUSTER"); do
  docker exec "$node" mkdir -p /etc/containerd/certs.d/localhost:5001
  printf '[host."http://kind-registry:5000"]\n' |
    docker exec -i "$node" cp /dev/stdin /etc/containerd/certs.d/localhost:5001/hosts.toml
done

docker network connect kind kind-registry
```

이제 매니페스트에는 호스트와 같은 이름(`localhost:5001/my-app:v1`)을 쓰면 된다.

처음 고칠 때는 `registry.mirrors` 설정에도 두 이름을 등록했다가 다음 날 뺐다. `config_path` 와 `registry.mirrors` 를 같이 넣으면 containerd 가 설정 오류로 보고 CRI 플러그인(Kubernetes 와 이어 주는 부분)을 띄우지 못한다. [containerd 문서](https://github.com/containerd/containerd/blob/main/docs/cri/registry.md)도 `registry.mirrors` 를 폐기 예정으로 표시한다. `config_path` 와 `hosts.toml` 만 쓴다.

## 설치할 때 바로 검사한다

파일을 썼다는 것과 노드에서 레지스트리에 닿는다는 것은 다르다. 그래서 수정하면서 설치 스크립트에 검사 두 개를 넣었다.

```bash
# 1. 설정 파일에 대상이 들어갔는가
docker exec "$node" grep -q "kind-registry" \
  /etc/containerd/certs.d/localhost:5001/hosts.toml || exit 1

# 2. 노드에서 레지스트리에 닿는가
docker exec "$node" curl -sf http://kind-registry:5000/v2/_catalog > /dev/null || exit 1
```

이 둘은 containerd 가 그 매핑으로 **이미지를 실제로 받는지까지는 확인하지 않는다.** 거기까지 보려면 노드에서 직접 받아 본다.

```bash
docker exec "$node" crictl pull localhost:5001/my-app:v1
```

## 폐쇄망이라면 레지스트리 이미지는 따로 보관한다

레지스트리에 `registry:2` 자신을 넣어 두어도 복구에는 쓸 수 없다. 레지스트리 컨테이너를 다시 만들어야 하는 순간에는 그 레지스트리가 꺼져 있기 때문이다. `docker save` 로 만든 tar 를 레지스트리 밖에 둔다. kind 노드 이미지(`kindest/node`)도 마찬가지다.

```bash
docker save -o bootstrap.tar registry:2 kindest/node:<버전>
docker load -i bootstrap.tar      # 복구할 때
```

이미지 목록도 한 곳에서 관리한다. 내가 본 구성에서는 레지스트리를 채우는 목록과 백업하는 목록이 별도 파일이라 서로 어긋나 있었고, 백업으로 복원해도 원래 상태가 되지 않았다. 이 부분은 고치지 않고 남겨뒀다.

## 남는 교훈

**`localhost` 는 주소가 아니라 "해석하는 쪽 자신" 이다.**

- 이미지 pull 이 실패하면 "누가 그 주소를 해석하는가" 부터 본다. Kubernetes 에서는 노드의 컨테이너 런타임이다
- 설정을 쓴 직후에 노드 안에서 접근을 검사한다. 미루면 파드가 뜰 때 다른 모습으로 나타난다

같이 읽을 글:
[회사별로 kind 클러스터를 분리하는 구성](/Kubernetes/회사마다-클러스터-하나씩-띄운다.html) ·
[볼륨 Permission denied 를 초기화 컨테이너로 해결하기](/Docker/busybox-1초-살고-사라지는-컨테이너.html)
