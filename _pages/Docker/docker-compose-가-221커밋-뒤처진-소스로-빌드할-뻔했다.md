---
title:  "Docker Compose가 다른 폴더의 소스로 이미지를 빌드할 때 확인할 것"
subtitle: "--project-directory는 build.context의 기준 경로를 바꾼다. docker compose config로 경로를 확인하고, 빌드한 이미지 안의 파일을 배포할 소스와 대조한다"
description: "--project-directory는 build.context의 기준 경로를 바꾼다. docker compose config로 경로를 확인하고, 빌드한 이미지 안의 파일을 배포할 소스와 대조한다"
categories:
  - Docker
tags:
  - 배포 자동화
  - 컨테이너 이미지
  - 헬스체크·롤백

date: 2026-11-11
last_modified_at: 2026-12-29
---
## 한 줄로

`docker compose build` 가 성공해도 **배포하려던 소스로 빌드됐다는 뜻은 아니다.** `--project-directory` 가 다른 체크아웃을 가리키면 `build.context: .` 도 그 폴더가 된다. 빌드 전에는 `docker compose config` 로 경로를 보고, 빌드 뒤에는 이미지 안의 파일을 배포할 소스와 비교한다.

## 문제: 운영 이미지가 뒤처진 체크아웃에서 빌드될 상태였다

운영 배포 스크립트를 실행하기 전에 점검하다가 발견했다.

- 배포 전용 폴더와 main 체크아웃이 같은 머신에 따로 있었다
- 스크립트의 `--project-directory` 가 main 체크아웃을 가리켰다
- 그 체크아웃은 배포할 커밋보다 **221커밋 뒤처진 다른 브랜치**였다

실행했다면 오래된 소스로 운영 이미지를 만들었을 것이다. 소스가 달라도 Dockerfile 이 있으면 빌드는 성공할 수 있어서, 종료 코드만으로는 알 수 없다.

## `--project-directory` 가 바꾸는 것

[Compose 문서](https://docs.docker.com/reference/cli/docker/compose/)에 따르면 compose 파일 안의 상대 경로는 첫 번째 `-f` 파일이 있는 폴더를 기준으로 하고, `--project-directory` 가 이 기준을 바꾼다. `build.context` 의 상대 경로도 프로젝트 디렉터리를 기준으로 해석된다.

아래는 설명용 예시다. `deploy/compose.yaml` 하나를 두고 기준만 바꿨다.

```yaml
services:
  app:
    image: my-app
    build:
      context: .
```

```bash
docker compose -f deploy/compose.yaml config
# build:
#   context: /work/deploy

docker compose --project-directory old -f deploy/compose.yaml config
# build:
#   context: /work/old
```

**compose 파일은 `deploy` 의 것인데 소스는 `old` 에서 온다.** 명령줄에 `-f deploy/compose.yaml` 이 보여서 맞는 폴더로 착각하기 쉽다.

## 빌드 전: 해석된 경로를 본다

[`docker compose config`](https://docs.docker.com/reference/cli/docker/compose/config/) 는 실제로 적용될 설정을 출력한다. 배포 스크립트와 **같은 옵션을 모두 붙여서** 실행해야 의미가 있다. 이 출력에는 환경변수 값이 풀려 나올 수 있으므로 로그에 통째로 남기지 말고 경로만 뽑는다.

```bash
docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/compose.yaml" config \
  | grep 'context:'
git -C "$DEPLOY_DIR" rev-parse HEAD   # 배포하려는 커밋인지 확인
```

## 빌드 뒤: 이미지 안의 파일을 비교한다

경로 설정은 나중에 다시 어긋날 수 있다. 그래서 빌드 결과도 확인한다. 아래도 예시이며, `/app/main.py` 자리에는 이미지에 들어가는 실제 파일을 적는다.

```bash
set -euo pipefail
expected=$(git -C "$DEPLOY_DIR" show "$DEPLOY_SHA:main.py" | shasum -a 256 | cut -d' ' -f1)
actual=$(docker run --rm --entrypoint cat my-app /app/main.py | shasum -a 256 | cut -d' ' -f1)

if [ "$expected" != "$actual" ]; then
  echo "이미지의 파일이 배포할 커밋과 다르다" >&2
  exit 1
fi
```

커밋 해시를 이미지 라벨로 넣는 방법만으로는 부족하다. 라벨은 빌드할 때 넘긴 문자열일 뿐이라, 소스가 다른 폴더에서 와도 원하는 해시가 그대로 찍힌다.

## 어떻게 고쳤나

- 빌드 소스를 배포 전용 폴더로 바꿨다
- 배포 전용 폴더가 git 체크아웃이 아니어서 첫 git 명령에서 멈출 상태였다. 다시 체크아웃했다
- 빌드가 끝나면 이미지 안의 파일을 배포할 커밋과 대조한다. 다르면 배포를 멈춘다

같은 점검에서 되돌림용 이미지 태그 검사도 고쳤다. 특정 태그 이름이 스크립트에 고정돼 있어 다음 배포부터 멈출 상태였다. 지금은 배포할 때마다 날짜와 서비스 이름이 들어간 태그를 새로 만들고 그 태그를 검사한다.

이 결함은 실행 전에 발견했으므로 잘못된 이미지가 운영에 나가지는 않았다.

## 남는 교훈

**빌드 성공은 "소스가 있었다" 까지만 말해준다.**

- 상대 경로가 무엇을 기준으로 풀리는지는 명령을 읽지 말고 `config` 출력으로 본다
- 배포할 커밋과 비교할 대상은 폴더가 아니라 **완성된 이미지**다
- 되돌림용 태그처럼 배포마다 바뀌는 값은 스크립트에 고정하지 않는다
