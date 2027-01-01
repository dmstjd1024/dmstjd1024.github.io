---
title:  "에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류"
subtitle: "데몬이 Tailscale IP에서만 접속을 받으면 같은 머신의 localhost 접속은 code 1006으로 끊긴다. 데몬은 로컬 주소로 되돌리고 다른 기기는 릴레이로 연결했다"
description: "데몬이 Tailscale IP에서만 접속을 받으면 같은 머신의 localhost 접속은 code 1006으로 끊긴다. 데몬은 로컬 주소로 되돌리고 다른 기기는 릴레이로 연결했다"

categories:
  - AI
tags:
  - 에이전트 세션 관리

date: 2026-11-25
last_modified_at: 2027-01-01
---
## 한 줄로

Paseo 에서 같은 머신의 데몬에 붙는데 아래 오류가 난다면, 데몬이 어느 주소에서 접속을 받는지부터 확인한다.

```text
Transport closed (code 1006)
```

내 경우 `daemon.listen` 을 Tailscale IP 로 바꾼 것이 원인이었다. **데몬이 Tailscale IP 에서만 듣고 있으면 `localhost` 로 들어오는 접속은 받지 않는다.** 처음에는 이 설정으로 네 대를 묶었지만, 다음 날 회사 맥의 데몬은 `127.0.0.1:6767` 로 되돌리고 다른 기기는 릴레이(중계 서버를 거치는 연결)로 붙였다.

이 증상을 겪은 버전은 0.17.4 다. 0.22.0 부터 로컬 CLI 와 데스크톱 앱은 별도의 로컬 소켓으로 데몬에 붙는다([변경 기록](https://github.com/getpaseo/paseo/blob/main/CHANGELOG.md)). 새 버전에서는 `localhost` 주소로 직접 붙는 클라이언트에 해당하는 이야기다.

## 데몬이 듣는 주소를 확인하고 되돌린다

Paseo 는 각 머신에서 데몬(계속 떠 있는 백그라운드 프로세스)이 돌고 앱이 거기에 붙는 구조다. 기본값은 `127.0.0.1:6767` 이다([보안 문서](https://paseo.sh/docs/security)).

```bash
# 설정된 주소를 본다
paseo daemon config get daemon.listen
# 로컬 접속만 받게 되돌리고 다시 띄운다
paseo daemon config set daemon.listen 127.0.0.1:6767
paseo daemon restart
```

`daemon.listen` 의 첫 주소를 바꾸면 데몬을 재시작해야 반영된다([설정 문서](https://paseo.sh/docs/configuration)). 앱에 저장한 접속 주소도 데몬이 실제로 접속을 받는 주소여야 한다. 데몬이 `0.0.0.0` 으로 듣는다면 앱에는 그 머신의 실제 IP 를, 같은 머신이면 `localhost` 를 적는다.

## 다른 기기에서 붙는 방법은 세 가지다

Tailscale 은 내 기기끼리만 통하는 사설망을 만드는 VPN 이다. 데몬을 어디에 열지에 따라 붙을 수 있는 쪽이 달라진다.

| 방법 | 같은 머신 앱 | 다른 기기 | 주의할 점 |
|---|---|---|---|
| Tailscale IP 만 듣기 | Tailscale IP 로 붙는다 | Tailscale IP 로 붙는다 | `localhost` 는 끊긴다 |
| `0.0.0.0` 으로 듣기 | 붙는다 | 붙는다 | 같은 와이파이 등 Tailscale 밖에서도 닿는다 |
| `127.0.0.1` 과 릴레이 | 붙는다 | 릴레이로 붙는다 | 기기마다 페어링한다 |

나는 첫 번째로 시작해 세 번째로 옮겼다. `0.0.0.0` 은 접속 범위가 넓어져 쓰지 않았다. 공식 문서도 데몬을 localhost 밖으로 열 때는 비밀번호를 설정하라고 한다.

현재 설정 문서는 로컬과 Tailscale 주소를 쉼표로 이어 둘 다 들을 수 있다고 설명한다. 다만 당시 설치된 0.17.4 에서는 이 형식이 데몬을 죽였다. 경위는 [다음 글](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)에 적었다. 같은 글에 0.22.4 에서 되는 것을 확인한 결과도 있다. 쉼표 형식을 쓰려면 설치된 버전부터 확인한다.

## 세션을 옮길 때: already has an active writer

데몬 설정은 Herdr 에서 돌던 세션을 Paseo 로 옮기면서 했다. 세션 32개 중 29개를 가져왔고, 못 가져온 3개는 모두 Codex 세션이다.

세션 ID 를 하나씩 넘기는 스크립트로 가져왔고, 스크립트는 임시 폴더에 두어 남아 있지 않다. 남은 기록에 있는 방식은 세션마다 `herdr_session=<ID>` 라벨을 달아 다시 돌릴 때 이미 가져온 것을 건너뛰는 것이다. 지금 CLI 도움말로 옮기면 세션 하나를 가져오는 명령은 이렇다.

```bash
# claude 자리에는 그 세션을 만든 도구를, --cwd 에는 세션이 돌던 폴더를 넣는다
paseo import --provider claude --cwd ~/my-project --label herdr_session=<세션ID> <세션ID>
# 가져온 목록 확인
paseo ls -g
```

두 개는 이 오류로 거부됐다.

```text
already has an active writer
```

옛 도구에서 그 세션을 아직 열어 두고 있었다. 한 세션에 쓰는 쪽은 하나만 허용되므로, **원래 쓰던 화면에서 세션을 닫은 뒤 가져와야 한다.** 나머지 한 개는 세션 ID 가 없어서 가져올 수 없었다.

옮길 때 확인할 것이 두 가지 더 있다.

- **Claude 세션은 양쪽에 남는다** — 가져온 뒤에도 옛 도구에서 열 수 있었다. 두 곳에서 번갈아 쓰면 대화가 꼬이므로 한쪽에서만 이어 쓴다
- **목록의 `closed` 는 보관이 아니다** — 프로세스가 꺼져 있다는 뜻이다. 세션을 열어 보면 `Archived: false` 로 나온다. 없어진 것으로 보고 다시 가져올 필요가 없다

## 도구를 고른 기준과 감수한 점

Codex 와 OpenCode 도 함께 쓰고 싶었고, 에이전트가 다른 에이전트를 띄우는 방식을 공식 문서가 다루는 점을 보고 Paseo 를 골랐다. 대신 Claude 를 터미널 화면이 아니라 Agent SDK 로 돌린다. 터미널 화면에 붙는 확장 기능을 쓴다면 옮기기 전에 확인해야 한다.

## 남는 교훈

**접속 오류가 나면 앱보다 데몬이 듣는 주소를 먼저 본다.**

- `localhost` 만 안 된다 → 데몬이 다른 IP 에서만 듣고 있는지 확인한다
- 다른 기기만 안 된다 → 데몬이 `127.0.0.1` 에서만 듣는지 확인하고, 릴레이나 사설망 주소를 고른다
- 모두 되게 하려고 `0.0.0.0` 을 쓰기 전에 누가 닿을 수 있는지 따진다

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. 에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류 (이 글)
8. [에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
