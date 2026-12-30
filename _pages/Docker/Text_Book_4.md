---
title:  "Docker 이미지 태그·푸시와 사설 레지스트리 실행하기"
subtitle: "도커 허브와 사설 레지스트리에 이미지를 올리는 명령, 5000번 포트 충돌과 HTTPS 오류 해결, 태그 고르는 기준"
description: "도커 허브와 사설 레지스트리에 이미지를 올리는 명령, 5000번 포트 충돌과 HTTPS 오류 해결, 태그 고르는 기준"
categories:
  - Docker
tags:
  - 컨테이너 이미지

date: 2026-08-19
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/docker_thumbnail.png"
---
## 결론부터

로컬 이미지를 레지스트리에 올리려면 **올릴 곳이 들어간 이름**을 붙이고 푸시한다. 도커 허브는 계정 이름, 사설 레지스트리는 레지스트리 주소가 들어간다.

```bash
docker image tag image-gallery myaccount/image-gallery:v1            # 도커 허브
docker image push myaccount/image-gallery:v1

docker image tag image-gallery localhost:5001/gallery/ui:v1          # 사설 레지스트리
docker image push localhost:5001/gallery/ui:v1
```

막히는 지점은 대개 둘이다.

| 오류 | 원인 | 해결 |
|---|---|---|
| `bind: address already in use` (5000번) | macOS 의 AirPlay 수신 기능이 포트를 쓴다 | `-p 5001:5000` 으로 다른 포트를 쓴다 |
| `Get "https://registry.local:5001/v2/": ...` | 인증서가 없는 레지스트리에 HTTPS 로 접속한다 | 인증서를 붙이거나, 실습에서만 `insecure-registries` 에 등록한다 |

예제 이미지 `diamol/*` 는 『Learn Docker in a Month of Lunches』의 [공개 실습 이미지](https://github.com/sixeyed/diamol)다.

## 이미지 이름은 네 조각으로 나뉜다

```docker
docker.io/diamol/node:latest
```

| 조각 | 이름 | 의미 |
|---|---|---|
| `docker.io` | 레지스트리 도메인 | 이미지를 보관하는 서버. 생략하면 도커 허브(`docker.io`) |
| `diamol` | 계정 이름 | 도커 허브의 사용자/조직 계정 |
| `node` | 리포지터리 이름 | 같은 애플리케이션의 이미지들을 모아둔 저장소 |
| `latest` | 태그 | 리포지터리 안의 특정 버전. 생략하면 `latest` |

- **레지스트리(registry)**: 이미지를 보관하는 서버 (도커 허브, ECR, 하버 등)
- **리포지터리(repository)**: 레지스트리 안에서 한 애플리케이션의 이미지들을 모아둔 단위
- **태그(tag)**: 리포지터리 안의 개별 버전 이름표

즉 `이미지 참조 = [레지스트리/][계정/]리포지터리[:태그]` 구조다. 대괄호 부분은 생략할 수 있다.
사설 레지스트리에서는 `registry.local:5001/golden-node:1.0.0` 처럼 계정 자리가 없어도 된다.
평소에 `docker pull nginx` 라고 쳐도 되는 건, 앞뒤가 생략된 것뿐이다.

## 도커 허브에 푸시한다

### 1. 로그인

```docker
docker login --username [도커 허브 계정명]
```

### 2. 이미지에 새 이름(태그) 붙이기

내가 빌드한 로컬 이미지 이름에는 계정 정보가 없다.
푸시하려면 **쓰기 권한이 있는 계정(내 계정이나 조직)의 이름이 포함된 참조**를 하나 더 붙여야 한다.

```docker
docker image tag image-gallery [계정명]/image-gallery:v1
```

### 태그는 복사가 아니다

`tag` 명령은 이미지를 복사하는 게 아니라 **같은 이미지에 이름표를 하나 더 다는 것**이다.
직접 확인해보면 명확하다.

<div class="diagram">
{% include diagrams/docker5--tag-not-copy.svg %}
</div>

```docker
docker image pull diamol/node
docker image tag diamol/node myaccount/verify-demo:v1
docker image ls
```

```
REPOSITORY              TAG       IMAGE ID       SIZE
myaccount/verify-demo   v1        8e0eeb0a11b3   75.5MB
diamol/node             latest    8e0eeb0a11b3   75.5MB
```

**IMAGE ID가 똑같다.** 목록에는 2개로 보이고 SIZE도 각각 75.5MB로 찍히지만,
실체는 하나다. `docker system df` 로 보면 디스크 사용량이 늘지 않은 걸 알 수 있다.

### 3. 푸시

```docker
docker image push [계정명]/image-gallery:v1
```

푸시도 **레이어 단위**로 이뤄진다.
레지스트리에 이미 있는 레이어는 `Layer already exists` 로 건너뛴다.
이미지 레이어 공유가 네트워크 전송량 절약으로 이어지는 지점이다.

> 푸시하려면 **해당 리포지터리의 쓰기 권한**이 있어야 한다.
> 본인 계정뿐 아니라 권한을 받은 조직이나 협업 리포지터리에도 푸시할 수 있다.

## 사설 레지스트리를 컨테이너로 띄운다

회사 내부망처럼 도커 허브를 쓸 수 없는 환경에서는 레지스트리를 직접 띄운다.
레지스트리조차 컨테이너로 실행한다.

```docker
docker container run -d -p 5001:5000 --restart always diamol/registry
```

레지스트리는 컨테이너 안에서 5000번을 듣는다. 앞쪽 숫자가 내 컴퓨터에서 쓸 포트이고, 이 글은 5001번을 쓴다. 흔한 예제처럼 `-p 5000:5000` 으로 띄우면 맥에서는 아래 오류로 실패할 수 있다.

### macOS 에서 5000번 포트가 안 열릴 때

```
docker: Error response from daemon: ports are not available:
exposing port TCP 0.0.0.0:5000 -> 127.0.0.1:0: listen tcp 0.0.0.0:5000:
bind: address already in use
```

맥에서는 **AirPlay 수신 기능(ControlCenter)이 5000번 포트를 이미 쓰고 있다.**
`lsof -nP -iTCP:5000 -sTCP:LISTEN` 로 확인할 수 있다.

해결은 둘 중 하나다.
- `시스템 설정 > 일반 > AirDrop 및 Handoff > AirPlay 수신 모드` 끄기
- 다른 포트를 쓰기 (`-p 5001:5000`)

### 푸시하고 다시 받아보기

```docker
docker image tag diamol/node localhost:5001/gallery/ui:v1
docker image push localhost:5001/gallery/ui:v1
```

```
0a6a364b44af: Pushed
20e8cfeb051c: Pushed
6d626da635fc: Pushed
0c7669bfb3ce: Pushed
v1: digest: sha256:6467efe6481aace... size: 1158
```

사설 레지스트리용 태그를 지우고 다시 받아 본다. 태그가 돌아오면 레지스트리에 이미지가 올라가 있는 것이다. `rm` 은 이름표만 지우므로 `diamol/node` 가 가리키는 레이어는 로컬에 남아 있다. 내려받는 과정까지 보려면 이미지가 없는 다른 머신에서 받는다. 그때는 `localhost` 대신 레지스트리를 띄운 머신의 주소를 쓰고, 아래 HTTPS 설정도 그 주소로 한다.

```docker
docker image rm localhost:5001/gallery/ui:v1
docker image pull localhost:5001/gallery/ui:v1
```

### HTTPS 문제

도커는 레지스트리에 **HTTPS로 접속하려고 한다.**
그런데 위 예제는 인증서가 없는데도 푸시가 됐다.
**도커가 `127.0.0.0/8`(IPv6 는 `::1/128`) 대역의 레지스트리를 자동으로 HTTPS 예외로 취급하기 때문이다.** 다만 [공식 문서](https://docs.docker.com/reference/cli/dockerd/#insecure-registries)는 이 동작이 바뀔 수 있으니 의존하지 말라고 한다.

도메인 이름은 도커 엔진이 해석한 주소가 모두 이 대역일 때만 자동 예외가 된다. 그 밖에는 HTTPS 로 접속하므로 인증서가 없으면 아래처럼 오류가 난다.

```docker
docker image tag diamol/node registry.local:5001/gallery/ui:v1
docker image push registry.local:5001/gallery/ui:v1
```

```
Get "https://registry.local:5001/v2/": ...
```

에러 메시지에서 보이듯 **`https://` 로 접속을 시도**한다. 위 출력은 당시 기록에서 뒷부분이 빠져 있다. 레지스트리가 HTTP 로만 응답할 때 뒤에 붙는 문구는 보통 이것이다.

```
http: server gave HTTP response to HTTPS client
```

이 문구라면 아래 설정으로 풀린다. `no such host` 면 도메인 해석, `connection refused` 면 주소와 포트, `x509:` 로 시작하면 인증서 문제이므로 따로 본다.

운영에서는 레지스트리에 인증서를 붙인다. 실습에서 인증서 없이 도메인으로 접근할 때는 두 가지를 설정한다. 1번만으로 자동 예외가 적용될 수도 있지만, 엔진이 도메인을 어떻게 해석하는지에 달려 있으므로 2번으로 예외를 명시한다.

1. `hosts` 파일에 도메인 등록 (`registry.local` → `127.0.0.1`)
2. 도커 엔진에 예외 등록

```json
{
  "insecure-registries": ["registry.local:5001"]
}
```

도커 데스크톱은 `Settings > Docker Engine`, 리눅스는 `/etc/docker/daemon.json` 에
넣고 엔진을 재시작한다.

## 운영 배포에는 구체적인 태그나 다이제스트를 쓴다

태그는 영문자·숫자·밑줄·마침표·하이픈을 쓰는 등 이름 규칙과 길이 제한이 있다. 그래서 **규칙을 정하는 것이 중요**하다.
보통 `[주.부.패치]` 형태의 버전 번호를 쓴다.

```docker
docker image tag image-gallery [계정명]/image-gallery:2.1.106
```

핵심은 **얼마나 구체적인 태그를 쓰느냐가 곧 안정성과 최신성의 트레이드오프**라는 점이다.

| 사용한 태그 | 의미 | 특징 |
|---|---|---|
| `2.1.106` | 패치 버전까지 지정 | 배포자가 태그를 덮어쓰지 않는다는 전제 |
| `2.1` | 2.1의 최신 패치 | 버그 수정은 따라감 |
| `2` | 2의 최신 부 버전 | 기능 추가까지 따라감 |
| `latest` | 배포자가 지정한 기본 태그 | 최신 버전이라는 보장은 없음 |

버전별 태그 갱신은 배포자의 관례이며 Docker가 자동으로 보장하지 않는다. 태그는 다시 붙일 수 있으므로, 같은 내용을 고정하려면 [다이제스트(이미지 내용의 해시값)를 지정한다](https://docs.docker.com/reference/cli/docker/image/pull/#pull-an-image-by-digest-immutable-identifier).

- 이미지를 **사용하는 쪽**은 안정성이 중요하니 구체적인 태그나 다이제스트를 쓴다
- **운영 배포에서 `latest` 는 쓰지 않는다** — 언제 무엇으로 바뀔지 통제할 수 없다

> 쿠버네티스에서는 태그가 `latest` 이면 이미지 풀 정책 기본값이 `Always` 가 된다.

## 조직 표준은 골든 이미지로 모은다

### 공식 이미지를 그대로 믿어도 될까

도커 허브의 이미지는 크게 세 가지로 나뉜다.

- **공식 이미지(Official Images)**: 도커가 검수하고 관리. Dockerfile이 공개돼 있음
- **인증 이미지(Verified Publisher)**: 소프트웨어 제조사가 직접 배포
- **일반 이미지**: 누구나 올린 것. 내용을 보장하지 않음

공식 이미지라도 조직의 보안 정책, 사내 인증서, 로깅 설정까지 맞춰주지는 않는다.

### 골든 이미지

그래서 **공식 이미지를 기반으로 조직 표준을 입힌 이미지**를 만들어 두고,
사내의 모든 애플리케이션이 그것을 `FROM` 으로 삼게 한다. 이를 골든 이미지라고 한다.

```docker
FROM diamol/node

LABEL maintainer="jeon-eunseong"
LABEL version="1.0.0"

# 조직 표준: 인증서, 공통 설정, 보안 패치 등을 여기서 한 번에 적용
```

`diamol/node` 는 공식 이미지가 아니라 교재 실습 이미지다. 실제로 만들 때는 `node:22-alpine` 같은 공식 이미지를 `FROM` 에 쓴다.

이 Dockerfile 을 버전 태그를 붙여 빌드한다.

```docker
docker image build -t golden-node:1.0.0 .
```

`[계정명]/golden-node:1.0.0` 으로 태그해 푸시해 두면, 각 애플리케이션은 공식 이미지가 아니라 골든 이미지를 기반으로 빌드한다.
(`[계정명]` 자리에는 조직의 도커 허브 계정이나 사내 레지스트리 주소가 들어간다.)

```docker
FROM [계정명]/golden-node:1.0.0

COPY index.js /app/index.js
CMD ["node", "/app/index.js"]
```

**장점**

- 기반 이미지의 보안 패치를 한 곳에서 관리한다. 각 애플리케이션도 갱신된 기반 이미지로 다시 빌드하고 배포해야 반영된다
- 조직 표준(라벨, 인증서, 설정)이 기본으로 적용된다. 하위 이미지에서 덮어쓸 수 있어 강제되지는 않는다
- 어떤 이미지가 무엇을 기반으로 하는지 추적할 수 있다

`LABEL` 로 넣은 메타데이터는 아래 명령으로 확인한다.

{% raw %}
```docker
docker image inspect --format='{{.Config.Labels}}' golden-node:1.0.0
```
{% endraw %}

```
map[maintainer:jeon-eunseong version:1.0.0]
```

라벨이 없는 이미지라면 `map[]` 이 출력된다.

## 정리

- 이미지 참조는 `[레지스트리/][계정/]리포지터리[:태그]` 구조다
- `docker image tag` 는 복사가 아니라 **이름표를 더 다는 것** (IMAGE ID가 같다)
- 푸시는 레이어 단위라, 이미 있는 레이어는 다시 올리지 않는다
- 사설 레지스트리는 `localhost` 에서는 HTTP 로도 되지만, **도메인을 쓰면 인증서를 붙이거나 예외를 명시**한다
- 태그가 구체적일수록 안정적이고, `latest` 는 운영에서 쓰지 않는다
- 공식 이미지를 그대로 쓰기보다 **골든 이미지**로 조직 표준을 한 번에 관리한다

## 참고 문서

- [docker image tag](https://docs.docker.com/reference/cli/docker/image/tag/)
- [dockerd insecure registries](https://docs.docker.com/reference/cli/dockerd/#insecure-registries)
