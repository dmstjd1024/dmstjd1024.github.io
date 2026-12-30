---
title:  "에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정"
subtitle: "접속하면 되는데 ssh 호스트 명령 으로 부르면 command not found 가 날 때, zsh 가 읽는 설정 파일을 확인하고 PATH 를 .zshenv 로 옮기는 방법을 정리했다"
description: "접속하면 되는데 ssh 호스트 명령 으로 부르면 command not found 가 날 때, zsh 가 읽는 설정 파일을 확인하고 PATH 를 .zshenv 로 옮기는 방법을 정리했다"
categories:
  - Linux
tags:
  - 셸 환경 설정

date: 2026-09-08
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/herdr_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/herdr_card.png"
---

## 결론부터

SSH 로 접속해서 치면 되는 명령이 `ssh <호스트> '<명령>'` 이나 원격 도구로 부르면 `command not found` 가 난다면, 원격 셸이 zsh 인지와 PATH 를 어느 파일에 적었는지부터 본다. **비대화식(non-interactive, 사람이 입력하지 않는) SSH 에서 zsh 는 `.zshrc` 를 읽지 않는다.**

원격 호스트의 `~/.zshenv` 에 PATH 를 적으면 된다.

```bash
# 원격 호스트에서 한 번 실행한다
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshenv
```

확인은 접속해서 하지 않고 같은 비대화식으로 한다.

```bash
ssh -o BatchMode=yes <호스트> 'echo $SHELL; echo $PATH; command -v <명령> || echo NOT_FOUND'
```

- `BatchMode=yes` 는 비밀번호나 확인 질문이 필요하면 기다리지 않고 실패하게 한다. 프로그램이 붙을 때와 같은 조건이다
- 작은따옴표로 감싸야 `$PATH` 를 로컬이 아니라 원격 셸이 펼친다
- `$SHELL` 이 `zsh` 로 끝나지 않으면 아래 "zsh 가 아니면 파일이 다르다" 로 간다

## zsh 는 켜진 방식에 따라 다른 파일을 읽는다

[zsh 문서](https://zsh.sourceforge.io/Doc/Release/Files.html)의 순서를 zsh 5.9 에서 확인했다. 파일마다 자기 이름을 출력하게 하고 네 가지 방식으로 켰다.

| 켜는 방식 | 예 | 읽은 파일 (순서대로) |
|---|---|---|
| **비로그인 + 비대화식** | `ssh 호스트 '명령'`, `zsh -c`, zsh 스크립트 | `.zshenv` |
| 로그인 + 비대화식 | `zsh -lc '명령'` | `.zshenv` → `.zprofile` → `.zlogin` |
| 비로그인 + 대화형 | 셸 안에서 `zsh` 를 또 실행 | `.zshenv` → `.zshrc` |
| 로그인 + 대화형 | `ssh 호스트` 로 접속, macOS 터미널을 염 | `.zshenv` → `.zprofile` → `.zshrc` → `.zlogin` |

`ssh 호스트 '명령'` 은 로그인 셸 대신 [그 명령을 실행한다](https://man.openbsd.org/ssh.1). 그래서 첫 줄에 해당한다. `.zprofile` 에 적은 PATH 도 이때는 읽히지 않는다.

확인이 엇갈리는 이유도 이 표에 있다. 사람이 접속해서 `<명령> --version` 을 치면 네 번째 줄이라 되고, 프로그램이 부르면 첫 번째 줄이라 안 된다. 접속해서 확인하면 문제가 보이지 않는다.

## 어디를 고칠지 고른다

| 상황 | 방법 | 한계 |
|---|---|---|
| 원격 도구가 여러 명령을 이름으로 부른다 | `~/.zshenv` 에 PATH 를 적는다 | 모든 zsh 가 읽으므로 PATH 처럼 가벼운 것만 둔다 |
| 내 스크립트에서 한두 개만 부른다 | `ssh 호스트 '~/.local/bin/<명령>'` 처럼 경로를 적는다 | 그 명령이 안에서 다른 명령을 이름으로 부르면 다시 걸린다 |
| 원격 파일을 고칠 수 없고 PATH 가 `.zprofile` 에 있다 | `ssh 호스트 "zsh -lc '<명령>'"` | `.zshrc` 에만 적은 PATH 는 여전히 안 읽힌다 |
| PATH 가 `.zshrc` 에만 있다 | `ssh 호스트 "zsh -ic '<명령>'"` 로 급한 확인만 한다 | 프롬프트·플러그인 초기화까지 실행된다. 상시로 쓰지 않는다 |

네 방법 모두 홈 디렉터리를 새로 만들어 `~/.local/bin` 의 실행 파일을 찾는지로 확인했다. 원격 접속 없이 로컬 zsh 를 같은 방식으로 켠 결과다.

## .zshenv 에 넣을 때 주의할 것

### 출력하는 명령을 넣지 않는다

`.zshenv` 는 `rsync` 나 `scp` 가 원격에서 셸을 켤 때도 읽힌다. `echo welcome` 한 줄을 넣고 `rsync` 를 돌리면 그 글자가 프로토콜에 섞여 멈춘다. macOS 의 openrsync 에서는 이렇게 나왔고 파일은 복사되지 않았다.

```text
rsync(75665): error: unexpected tag -7 (0x1d), len 29
```

### 셸을 겹쳐 켜면 같은 경로가 쌓인다

`.zshenv` 는 셸을 켤 때마다 실행된다. `zsh` 안에서 `zsh` 를 세 번 겹치면 `~/.local/bin` 도 PATH 에 세 번 들어간다. 동작에는 문제가 없지만 지저분하면 중복을 지우는 한 줄을 앞에 둔다.

```bash
# ~/.zshenv
typeset -U path PATH                    # 같은 경로는 하나만 남긴다
export PATH="$HOME/.local/bin:$PATH"
```

### macOS 로그인 셸에서는 순서가 바뀐다

macOS 의 로그인 셸은 `.zshenv` 다음에 `/etc/zprofile` 의 `path_helper` 를 돌려 시스템 경로를 앞으로 옮긴다. `.zshenv` 에만 적으면 `~/.local/bin` 의 자리가 갈린다.

| 셸 | `~/.local/bin` 의 위치 |
|---|---|
| `zsh -c` (비로그인) | 맨 앞 |
| `zsh -l -c` (로그인) | 시스템 경로 뒤 |

시스템에도 같은 이름의 명령이 있으면 접속했을 때와 원격으로 부를 때 다른 버전이 실행될 수 있다. `.zshrc` 에 원래 있던 줄은 지우지 말고 `.zshenv` 에 추가한다. 그러면 접속한 셸에서도 다시 맨 앞에 온다.

## zsh 가 아니면 파일이 다르다

- **bash** — `sshd` 가 켠 비대화식 bash 는 [`~/.bashrc` 를 읽는다](https://www.gnu.org/software/bash/manual/html_node/Bash-Startup-Files.html)고 매뉴얼에 적혀 있다. 배포판의 기본 `.bashrc` 앞부분에 대화형이 아니면 바로 끝내는 코드(`case $- in *i*) ;; *) return;; esac` 같은 것)가 있으면 PATH 를 **그 위에** 적는다
- **cron** — SSH 와 달리 기본으로 `/bin/sh` 를 쓴다. `.zshenv` 를 고쳐도 소용없다. crontab 에 `PATH=` 를 적거나 절대경로로 부른다

## 실제로 걸린 곳: 원격 Herdr 설치

[Herdr](/AI/Claude/herdr란.html)(코딩 에이전트용 터미널 멀티플렉서) 0.9.0 으로 회사 맥에서 개인 맥미니에 붙을 때 이 문제를 만났다. 두 맥은 Tailscale 로 연결돼 있고, 접속은 macOS 기본 원격 로그인과 공개키로 한다.

```
$ herdr machine add <맥미니> --label "맥미니"
...
herdr: installed remote binary to ~/.local/bin/herdr, but the remote shell does not resolve `herdr` to that path
Saved SSH machine <ID>. Remote server is ready.
```

설치는 됐지만 `herdr` 라는 이름으로는 찾지 못한다는 경고다. `~/.local/bin` 은 맥미니의 `.zshrc` 에 이미 있었다. 비대화식으로 다시 재니 PATH 에 없었다.

```
$ ssh -o BatchMode=yes <맥미니> 'echo $PATH; command -v herdr || echo NOT_FOUND'
/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin:...
NOT_FOUND
```

`.zshenv` 에 한 줄을 넣고 같은 조건으로 확인했다.

```
$ ssh -o BatchMode=yes <맥미니> 'command -v herdr; herdr --version'
/Users/<user>/.local/bin/herdr
herdr 0.9.0
```

경고가 떴을 때도 마지막 줄은 `Remote server is ready` 였고 원격 세션은 붙었다. 그래서 넘기기 쉽지만, 비대화식 셸에서 `herdr` 를 이름으로 부르는 스크립트는 고치기 전까지 실패한다.

Herdr 는 끊긴 연결을 배경에서 다시 붙인다. 이때 비밀번호를 물을 곳이 없으므로 키 인증이 필요하고, 암호가 걸린 키는 [먼저 `ssh-add` 로 올려 둔다](https://herdr.dev/tui/docs/connecting-machines/). 원격에 붙은 뒤 서버와 세션이 어떻게 나뉘는지는 [1편](/AI/Claude/herdr란.html)에 적었다.

## 정리

1. `ssh -o BatchMode=yes <호스트> 'echo $PATH; command -v <명령>'` 으로 **프로그램과 같은 조건에서** 잰다
2. zsh 라면 비대화식에 필요한 PATH 를 `~/.zshenv` 에 적는다. 출력하는 명령은 넣지 않는다
3. 1번을 다시 돌려 경로가 나오는지 본다

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. 에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정 (이 글)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. [에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인](/AI/Claude/collie-폰에서-에이전트-조종.html)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. [에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
