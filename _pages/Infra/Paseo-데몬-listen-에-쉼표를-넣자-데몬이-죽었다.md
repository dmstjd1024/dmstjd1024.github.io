---
title:  "에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류"
subtitle: "0.17.4 는 쉼표로 이은 주소 여러 개를 받지 못하고 getaddrinfo ENOTFOUND 로 죽었다. 루프백 하나로 되돌려 복구하고, 다른 기기는 relay 로 붙였다"
description: "0.17.4 는 쉼표로 이은 주소 여러 개를 받지 못하고 getaddrinfo ENOTFOUND 로 죽었다. 루프백 하나로 되돌려 복구하고, 다른 기기는 relay 로 붙였다"

categories:
  - Infra

date: 2026-11-26
last_modified_at: 2026-12-29
---
## 한 줄로

Paseo 데몬이 `getaddrinfo ENOTFOUND` 를 내며 죽거나 앱이 `Connecting` 에서 멈추면 `daemon.listen` 부터 본다. 루프백 주소 하나로 되돌리고 재시작하면 같은 머신의 앱은 다시 붙는다.

```bash
paseo daemon config set daemon.listen 127.0.0.1:6767
paseo daemon restart
```

내가 쓰던 0.17.4 는 이 값에 주소를 하나만 받았다. 다른 기기까지 붙이려면 `listen` 을 늘리는 대신 relay(중계 서버를 거치는 연결)를 쓰거나, 0.17.5 부터 들어간 Tailscale 설정을 켜면 된다.

## 증상별 원인

| 보이는 증상 | 원인 | 확인·조치 |
|---|---|---|
| 앱이 `Connecting` 에서 멈춤 | 데몬이 루프백에서 듣지 않음 | `listen` 을 `127.0.0.1:6767` 로 되돌린다 |
| `Password required(4401)` | 앱에 비밀번호가 없음 | 앱의 접속 설정에 비밀번호를 넣는다 |
| 데몬이 `getaddrinfo ENOTFOUND` 로 종료 | 쉼표로 이은 값을 구버전이 못 읽음 | 주소를 하나만 남기고 재시작한다 |

나는 위 두 개를 동시에 만났다. `listen` 을 고친 뒤에도 앱이 붙지 않았고, 비밀번호를 넣고서야 풀렸다. `Connecting` 이라는 증상 하나에 원인이 둘 있을 수 있다.

## 왜 앱이 붙지 못했나

Paseo 는 머신마다 데몬이 돌고 앱이 그 데몬에 붙는다. 어느 주소에서 접속을 받을지는 `daemon.listen` 이 정한다.

- 같은 머신의 데스크톱 앱은 `127.0.0.1:6767` 로 붙는다
- 다른 기기가 Tailscale 로 직접 붙으려면 데몬이 Tailscale IP 에서 들어야 한다

[다른 기기를 붙이려고](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html) 이 값을 Tailscale IP 로 바꿔 두었더니, 이번에는 같은 머신의 앱이 끊겼다.

## 쉼표로 두 주소를 넣자 데몬이 죽었다

둘 다 듣게 하려고 주소 두 개를 쉼표로 이어 넣었다. 데몬은 `getaddrinfo ENOTFOUND` 를 내며 종료됐다. 다른 머신에서도 같은 설정으로 똑같이 실패했다.

`getaddrinfo` 는 호스트 이름을 주소로 바꾸는 함수다. 쉼표가 든 문자열을 통째로 넘기면 그런 이름은 없으므로 실패한다. 아래는 Node.js 로 같은 오류를 만들어 본 예시다. Paseo 의 코드는 아니다.

```bash
node -e "require('net').createServer().listen(6767, '127.0.0.1,100.64.0.1')"
# Error: getaddrinfo ENOTFOUND 127.0.0.1,100.64.0.1
```

## 문서는 설치된 버전보다 앞서 있을 수 있다

[공식 설정 문서](https://paseo.sh/docs/configuration)에는 `listen` 에 쉼표로 여러 주소를 넣을 수 있다고 적혀 있다. 설치된 0.17.4 에서는 되지 않았다. 문서에는 어느 버전부터 되는지가 없고, [변경 기록](https://raw.githubusercontent.com/getpaseo/paseo/main/CHANGELOG.md)에서도 찾지 못했다.

변경 기록에서 확인되는 것은 0.17.5 의 Tailscale 지원이다. 설정 파일을 고치지 않고 호스트 설정 화면에서 켤 수 있다고 한다. 나는 이 기능으로 바꿔 시험해 보지는 않았다.

## 결정: 데몬은 루프백만 듣고, 다른 기기는 relay 로 붙인다

`0.0.0.0` 으로 열면 두 경로를 다 받지만, Tailscale 밖에도 데몬이 열린다. 그래서 `listen` 은 루프백 하나로 두고 기기 간 연결을 relay 로 옮겼다.

```bash
paseo daemon pair
```

이 명령이 다른 기기를 연결할 페어링 정보를 보여 준다. [원격 접속 문서](https://paseo.sh/docs/server/remote-access)에 따르면 새로 설치한 데몬은 relay 가 꺼져 있다. 그때는 `paseo daemon pair --relay` 로 켠다.

Tailscale 호스트 이름으로 직접 붙는 구성을 쓴다면 `listen` 말고도 허용할 이름을 설정에 넣어야 했다. 나는 아래 값을 넣고 `paseo reload` 로 다시 읽게 했다.

```json
"hostnames": [".<tailnet>.ts.net"]
```

relay 로 나눈 뒤로는 다른 기기를 붙이려고 `listen` 을 고칠 일이 없다.

## 남는 교훈

**문서대로 넣은 설정이 실패하면 설치된 버전부터 확인한다.**

- 접속 주소를 바꾸기 전에 지금 그 주소로 붙어 있는 클라이언트를 적어 본다
- 원격으로 데몬 설정을 바꾸면 그 연결부터 끊길 수 있다. 되돌릴 명령을 먼저 준비한다
- 하나를 고쳤는데 증상이 남으면 두 번째 원인을 찾는다

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · Herdr의 비대화식 SSH를 위한 원격 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. 에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류 (이 글)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
