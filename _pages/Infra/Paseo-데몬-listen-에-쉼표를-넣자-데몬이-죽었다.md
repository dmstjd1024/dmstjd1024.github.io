---
title:  "에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류"
subtitle: "0.17.4 는 쉼표로 이은 주소를 받지 못하고 getaddrinfo ENOTFOUND 로 죽었다. 루프백 하나로 복구하는 방법과, 0.22.4 에서 여러 주소를 열고 상태를 확인하는 방법을 정리했다"
description: "0.17.4 는 쉼표로 이은 주소를 받지 못하고 getaddrinfo ENOTFOUND 로 죽었다. 루프백 하나로 복구하는 방법과, 0.22.4 에서 여러 주소를 열고 상태를 확인하는 방법을 정리했다"

categories:
  - Infra

date: 2026-11-26
last_modified_at: 2027-01-01
---
## 한 줄로

Paseo 데몬이 `getaddrinfo ENOTFOUND` 를 내며 죽거나 앱이 `Connecting` 에서 멈추면 `daemon.listen` 부터 본다. 먼저 루프백 주소 하나로 되돌린다.

```bash
paseo daemon config set daemon.listen 127.0.0.1:6767
paseo daemon restart   # 데몬이 이미 죽었으면 paseo daemon start
```

데몬에 비밀번호를 걸어 뒀다면 주소로 직접 붙는 앱에도 같은 비밀번호가 있어야 한다.

**쉼표로 여러 주소를 넣는 설정은 버전에 따라 다르다.** 0.17.4 에서는 데몬이 죽었고, 0.22.4 에서는 된다. 그 사이 어느 버전부터 되는지는 [변경 기록](https://raw.githubusercontent.com/getpaseo/paseo/main/CHANGELOG.md)에서 찾지 못했다.

## 여러 주소를 여는 방법 (0.22.4 에서 확인)

루프백 주소와 Tailscale(내 기기끼리만 통하는 사설망) 주소를 함께 열려면 둘을 쉼표로 잇는다. 0.22.0 부터 같은 머신의 데스크톱 앱과 CLI 는 별도의 로컬 소켓으로 붙으므로, 루프백 주소는 `localhost` 로 직접 붙는 클라이언트가 쓴다.

```bash
paseo --version                       # 버전부터 본다
paseo daemon config set daemon.listen 127.0.0.1:6767,100.x.x.x:6767
paseo daemon status                   # extraListeners 를 본다
```

[공식 설정 문서](https://paseo.sh/docs/configuration)의 규칙은 이렇다.

- **첫 주소가 주 주소다.** 바꾸면 데몬을 재시작해야 한다
- **나머지 주소는 `paseo reload` 로 바로 더하고 뺀다.** 빼면 그 주소로 붙어 있던 클라이언트는 끊긴다
- 추가 주소를 아직 열 수 없으면 데몬은 죽지 않고 계속 다시 시도한다

쓰던 데몬을 건드리지 않으려고 별도 홈 폴더(`--home`)로 데몬을 하나 더 띄워 확인했다. 두 주소로 시작한 뒤 설정 파일의 둘째 주소를 바꾸고, 이 머신에 없는 주소를 하나 더 넣어 reload 했다.

```text
# 시작했을 때
extraListeners: [{"address":"127.0.0.1:17768","state":"listening"}]

# 주소를 바꾸고 paseo daemon reload 한 뒤
extraListeners: [{"address":"127.0.0.1:17769","state":"listening"},
                 {"address":"192.0.2.1:17770","state":"waiting"}]
```

재시작 없이 새 주소가 열리고 옛 주소는 닫혔다. 없는 주소는 `waiting` 으로 남았고 데몬은 계속 돌았다. 노트북에서 Tailscale 이 늦게 뜨는 경우가 이 상태에 해당한다.

지금은 회사 맥도 이 형식으로 루프백과 Tailscale 주소를 함께 연다. 루프백 밖으로 열 때는 비밀번호를 건다([보안 문서](https://paseo.sh/docs/security)). 0.21.0 에는 주 주소가 루프백이 아니면 데스크톱 앱과 로컬 CLI 가 비밀번호를 거절하는 버그가 있었고 0.21.1 에서 고쳐졌다. 첫 주소는 루프백으로 두는 편이 무난하다.

## 증상별 원인

| 보이는 증상 | 원인 | 확인·조치 |
|---|---|---|
| 앱이 `Connecting` 에서 멈춤 | 데몬이 루프백에서 듣지 않음 (0.22.0 전의 데스크톱 앱, `localhost` 로 직접 붙는 앱) | `listen` 에 `127.0.0.1:6767` 이 있는지 본다 |
| `Password required(4401)` | 앱에 비밀번호가 없음 | 앱의 접속 설정에 비밀번호를 넣는다 |
| 데몬이 `getaddrinfo ENOTFOUND` 로 종료 | 쉼표로 이은 값을 구버전이 못 읽음 | 주소를 하나만 남기고 `paseo daemon start` 로 띄운다 |
| 추가 주소가 `waiting` | 그 주소가 아직 이 머신에 없음 | Tailscale 이 켜져 있는지, IP 가 맞는지 본다 |

나는 위 두 개를 동시에 만났다. `listen` 을 고친 뒤에도 앱이 붙지 않았고, 비밀번호를 넣고서야 풀렸다. `Connecting` 이라는 증상 하나에 원인이 둘 있을 수 있다.

## 0.17.4 에서 데몬이 죽은 이유

`listen` 을 Tailscale IP 로 바꿔 두자 같은 머신의 앱이 끊겼다. 둘 다 듣게 하려고 문서대로 주소를 쉼표로 이었고, 데몬은 `getaddrinfo ENOTFOUND` 를 내며 종료됐다. 다른 머신에서도 똑같이 실패했다. 문서는 최신 버전을 설명하고 있었고, 설치된 버전은 그보다 낮았다.

`getaddrinfo` 는 호스트 이름을 주소로 바꾸는 함수다. 쉼표가 든 문자열을 통째로 넘기면 그런 이름은 없으므로 실패한다. 아래는 Node.js 로 같은 오류를 만들어 본 예시다. Paseo 의 코드는 아니다.

```bash
node -e "require('net').createServer().listen(6767, '127.0.0.1,100.64.0.1')"
# Error: getaddrinfo ENOTFOUND 127.0.0.1,100.64.0.1
```

## 버전을 올릴 수 없다면 relay 로 붙인다

당시에는 `listen` 을 루프백 하나로 두고 기기 간 연결을 relay(중계 서버를 거치는 연결)로 옮겼다. 방법별 차이는 [7편](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)에 있다.

```bash
paseo daemon pair
```

이 명령이 다른 기기를 연결할 페어링 정보를 보여 준다. [원격 접속 문서](https://paseo.sh/docs/server/remote-access)에 따르면 새로 설치한 데몬은 relay 가 꺼져 있다. 그때는 `paseo daemon pair --relay` 로 켠다.

Tailscale 의 IP 대신 호스트 이름으로 직접 붙는다면 허용할 이름도 설정에 넣고 `paseo reload` 로 다시 읽게 한다.

```json
"hostnames": [".<tailnet>.ts.net"]
```

## 남는 교훈

**문서대로 넣은 설정이 실패하면 설치된 버전부터 확인한다.**

- 접속 주소를 바꾸기 전에 지금 그 주소로 붙어 있는 클라이언트를 적어 본다
- 원격으로 데몬 설정을 바꾸면 그 연결부터 끊길 수 있다. 되돌릴 명령을 먼저 준비한다
- 새 설정은 `--home` 으로 띄운 별도 데몬에서 먼저 시험할 수 있다

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. 에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류 (이 글)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
