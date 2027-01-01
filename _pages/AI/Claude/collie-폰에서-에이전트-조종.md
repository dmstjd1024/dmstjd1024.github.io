---
title:  "에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인"
subtitle: "설치·페어링·푸시 키·403 확인까지의 절차와, 폰에서 누른 승인 번호가 다른 질문에 들어가는 일을 줄이는 방식을 정리했다"
description: "설치·페어링·푸시 키·403 확인까지의 절차와, 폰에서 누른 승인 번호가 다른 질문에 들어가는 일을 줄이는 방식을 정리했다"
categories:
  - AI
tags:
  - 에이전틱 워크플로우
  - 권한 관리
  - 보안 취약점

date: 2026-09-14
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/collie_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/collie_card.png"
---

## 한 줄로

에이전트를 여러 개 돌리면 **내 사용에서는 승인 대기가 가장 큰 병목이었다.** 자리를 비우면 그 대기가 전부 멈춤이 된다.

[Collie](https://github.com/AltanS/collie) 는 터미널에서 돌고 있는 에이전트에 폰용 웹 화면을 붙이는 브리지다. 밖에서 승인 번호를 누르고 답을 보낼 수 있다. 대신 **그 주소는 내 머신의 셸과 같으므로**, 사설망 안에만 열고 기기를 짝지은 뒤 쓴다.

이 글은 2026년 9월에 Herdr 와 함께 쓰던 기록이다. 그 뒤 세션을 [Paseo 로 옮기면서](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html) 둘 다 걷어냈다. 로그와 측정은 1.8.2, 소스와 문서는 1.9.0 기준이다.

## 설치부터 확인까지

폰과 컴퓨터가 같은 tailnet(Tailscale 사설망)에 있고, 컴퓨터에 [Herdr](/AI/Claude/herdr란.html)·tmux·zellij 중 하나가 돌고 있어야 한다. [Tailscale 관리 화면의 DNS 메뉴](https://login.tailscale.com/admin/dns)에서 HTTPS 도 켜 둔다. 설치 문서는 이것이 꺼져 있으면 Collie 가 알리고 멈춘다고 적는다. 1.9.0 기준으로 tmux 와 zellij 는 실험 지원이다. 명령은 [설치 문서](https://github.com/AltanS/collie/blob/v1.9.0/docs/install.md)와 [명령 문서](https://github.com/AltanS/collie/blob/v1.9.0/docs/commands.md)에서 옮겼고 Herdr 기준이다. tmux 나 zellij 를 쓰면 2번의 `COLLIE_MUX` 값을 바꾸고 [멀티플렉서 문서](https://github.com/AltanS/collie/blob/v1.9.0/docs/multiplexers.md)의 훅 설정(Linux 전용)도 본다.

2번 전에 `tailscale status` 로 tailnet 에 남의 기기가 없는지 본다. 2번에서 주소가 열리고 4번에서야 쓰기가 막힌다. 남의 기기가 있으면 1번 뒤에 [어느 `.env` 를 읽는지 먼저 확인하고](#막혔는지는-403-으로-확인한다), 그 파일에 `COLLIE_TRUSTED_USER=<내 Tailscale 로그인>` 을 적고 띄운다. 다른 로그인의 요청을 처음부터 거부한다. 이 순서는 문서와 소스로 확인했고, 나는 띄운 뒤에 걸었다. 대신 7번의 doctor 도 [같이 막힌다](#나는-이-관문을-다시-내렸다).

```bash
# 1. 컴퓨터에 설치한다. 최신 안정판을 받고 sha256 을 확인한다
curl -fsSL https://colliepwa.dev/install.sh | sh

# 2. 위 확인을 마치고 띄운다. tailscale serve 까지 걸고 tailnet 주소를 출력한다
COLLIE_MUX=herdr collie start

# 3. 폰으로 QR 을 찍어 연다. 홈 화면에 추가하고, 이후 단계는 추가한 앱에서 한다
collie qr

# 4. 8자 코드를 받아 폰의 Settings → Paired devices 에 넣는다. 10분 동안 유효하다
collie pair

# 5. 푸시 키를 만들고 다시 띄운다
collie push-keys
collie restart

# 6. 폰의 Settings 에서 알림을 켠 뒤에 실행한다. 구독한 기기에만 보낸다
collie push-test

# 7. 진단한다
collie doctor
```

끝나면 네 가지를 본다.

| 확인할 것 | 방법 | 정상 |
|---|---|---|
| 공개 인터넷에 열리지 않았나 | `tailscale funnel status` | Collie 포트가 없다 |
| 브리지가 밖으로 열리지 않았나 | `lsof -nP -iTCP:8787 -sTCP:LISTEN` | `127.0.0.1` 에만 묶여 있다 |
| 기기가 짝지어졌나 | `collie devices list` | 내 폰만 있다 |
| 푸시가 켜졌나 | `collie logs` | `[push] enabled` 가 찍힌다 |

**한 대도 짝짓지 않은 상태에서는 쓰기 검사가 꺼져 있다.** 2번을 했으면 4번을 미루지 않는다.

## 무엇이 병목이었나

에이전트는 중간에 묻는다. 파일을 지워도 되는지, 이 명령을 실행해도 되는지. Herdr 는 그 상태를 `blocked` 로 보여 주지만 답은 사람이 해야 한다. 1시간 자리를 비우면 1시간이 통째로 날아간다. 판을 늘리면 멈춤이 겹칠 뿐이다.

Collie 는 들어온 쓰기를 전부 `audit.log` 에 남긴다. 2026-09-10 ~ 09-13 의 59줄을 세면 이렇다.

| 행위 | 횟수 |
|---|---:|
| `reply` — 텍스트 입력 또는 제출 | 39 (텍스트가 실린 것은 21) |
| `keys` — 키를 직접 누름 | 10 |
| 페어링 · crew · 기기 회수 · 탭 닫기 | 10 |

키 전송 10번 중 8번이 승인 대화상자에 번호를 누른 것이었다.

```json
{"action":"keys","paneId":"wE:p1","device":"마이폰",
 "detail":{"keys":["5","Enter"]}}
```

## 폰에서 누른 키가 판에 닿기까지

<div class="diagram">
{% include diagrams/collie--phone-path.svg %}
</div>

네 칸이지만 실제로 봐야 할 건 **페어링 관문 하나**다. 나머지는 통로다.

승인에 답할 때 Collie 는 에이전트를 새로 띄우지 않는다. **이미 돌고 있던 판에 붙는다.** 그래서 폰에서 보내는 것은 새 질문이 아니라 **아까 그 대화의 다음 줄**이다.

브리지는 `127.0.0.1` 에만 바인딩되고 `tailscale serve` 가 tailnet 쪽 문을 연다. [보안 문서](https://github.com/AltanS/collie/blob/v1.9.0/docs/security.md)는 `tailscale funnel` 을 절대 쓰지 말라고 적는다. `serve` 는 내 tailnet 안에서만 닿고 `funnel` 은 공개 인터넷으로 낸다. 명령 하나 차이로 **인터넷 전체에 셸을 열게 된다.**

## 승인이 다른 질문에 들어가는 일을 줄인다

폰 화면은 **과거**다. 내가 "5번" 을 누를 때 판은 이미 다음 질문으로 넘어가 있을 수 있다. 그러면 삭제 확인에 엉뚱한 "예" 가 꽂힌다.

승인 번호 8번의 기록에는 `promptBinding` 이라는 필드가 붙어 있었다.

```json
"promptBinding": {
  "checked": true,
  "passed": true,
  "expected": "  결론 3줄   1. 주간보고 못 썼습니다. 09:07에 돌긴 했는데 …"
}
```

**폰에 보이던 프롬프트를 같이 보내고, 그것이 판의 화면에서 사라졌거나 위로 밀려났으면 키를 넣지 않는다.** 나머지 2번은 `ctrl+k`·`Backspace` 같은 편집 키라 대조할 프롬프트가 없었다.

내가 읽은 1.9.0 의 `docs/` 에는 이 필드 설명이 없어 소스의 `bridge/prompt-binding.ts` 를 읽었다. 문자열을 그대로 비교하지 않고 먼저 정규화한다.

| 무시하는 것 | 보존하는 것 |
|---|---|
| 색상 escape 시퀀스 | 앞쪽 들여쓰기 |
| 줄 끝 공백 · CRLF/CR 차이 | 문장 중간 정렬 공백 |
| 빈 줄이 늘고 주는 것 | 단어가 바뀌는 것 |

왼쪽은 터미널이 다시 그리기만 해도 변한다. 오른쪽을 지키는 이유는 주석에 있다. diff 와 명령어에서는 공백이 내용이기 때문이다.

거부하는 이유는 셋으로 나뉜다.

```
{ ok: false, reason: "empty" }        // 대조할 내용이 비었다
{ ok: false, reason: "not_found" }    // 그 프롬프트가 화면에서 사라졌다
{ ok: false, reason: "not_in_tail" }  // 있긴 한데 화면 위쪽으로 밀려났다
```

세 번째가 핵심이다. 프롬프트가 **화면에 남아 있어도** 그 끝이 빈 줄을 뺀 마지막 6줄 바깥으로 밀려났으면 거부한다. 이미 답한 질문 아래에 긴 새 질문이 그려진 상황을 걸러낸다. 문자열만 찾았다면 위쪽의 옛 프롬프트에 걸려 통과했을 것이다.

**완전히 막지는 못한다.** 새 질문이 짧아 옛 프롬프트의 끝이 그 6줄 안에 남으면 통과한다. 이 함수에 옛 질문과 세 줄짜리 새 질문을 이어 넣어 보니 `ok: true` 가 나왔다.

## 알림이 안 오면 로그부터 본다

밖에서 답하려면 멈췄다는 걸 알아야 한다. 나는 웹 푸시를 켠 줄 알았는데 꺼져 있었다. 브리지는 정상으로 떴고 로그에 이 줄만 있었다.

```
[push] disabled (no VAPID keys configured)
```

[VAPID](/Infra/VAPID-란.html) 는 푸시를 보낸 서버를 증명하는 키 쌍이다. 소스를 보면 키가 없을 때 로그만 찍고 돌아온다.

```ts
if (!this.cfg.vapidPublic || !this.cfg.vapidPrivate) {
  console.log("[push] disabled (no VAPID keys configured)");
  return;                       // throw 가 아니다 — 브리지는 계속 뜬다
}
```

푸시를 안 쓰는 사람까지 막지 않으려면 맞는 선택이지만, **쓰려던 사람은 조용히 놓친다.** `collie push-keys` 와 재시작 뒤에 `[push] enabled` 로 바뀌었고, 폰에서 알림을 허용하자 구독이 생겼다.

## 페어링은 쓰기만 막는다

보안 문서는 이 URL 을 root 로그인처럼 다루라고 한다. 샌드박스도 명령 화이트리스트도 없다. 관문은 둘이고 서로 다른 것을 묻는다.

| 관문 | 묻는 것 | 막는 것 |
|---|---|---|
| 페어링 | 이 기기가 내가 발급한 토큰을 갖고 있나 | 쓰기. 읽기는 남는다 |
| `COLLIE_TRUSTED_USER` | 이 요청이 내 tailnet 로그인으로 들어왔나 | 읽기와 쓰기 |

페어링만 하면 tailnet 안의 다른 기기나 같은 머신의 다른 계정이 판 출력을 읽을 수 있다. 판에는 소스와 환경변수가 찍힌다.

기동 로그의 `COLLIE_TRUSTED_USER is empty — … gets full write access` 경고는 페어링을 해도 그대로 나왔다. 문서 설명은 이와 달리 페어링한 뒤에는 쓰기가 막힌다는 쪽이고, 짝짓지 않은 기기의 쓰기가 거부되는 것은 [6편](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)의 사례에서 봤다.

### 폰을 잃어버렸을 때

**회수부터 하지 않는다.** 마지막 한 대를 `collie devices revoke` 로 회수하면 [쓰기 검사가 다시 꺼진다](https://github.com/AltanS/collie/blob/v1.9.0/docs/security.md#pair-a-device--the-write-credential). 짝지은 기기가 그 폰뿐이면, 주소에 닿는 누구나 판에 키를 넣을 수 있게 된다. 다른 기기가 남아 있어도 회수가 막는 것은 쓰기뿐이고 읽기는 남는다.

1. Tailscale 관리 화면에서 그 폰을 tailnet 에서 뺀다. 바로 못 하면 `collie stop` 으로 브리지를 멈춰 두고, 뺀 뒤에만 다시 띄운다. 옛 폰의 토큰은 아직 살아 있다
2. 새 폰을 `collie pair` 로 짝짓는다
3. `collie devices revoke <옛 이름>` 으로 회수한다. 짝지은 다른 기기가 없으면 2번이 끝날 때까지 미룬다. 재시작 없이 바로 적용된다

### 막혔는지는 403 으로 확인한다

`tailscale status --json` 에 나오는 내 로그인 이름을 Collie 의 `.env` 에 넣고 다시 띄웠다. 파일만 고치면 도는 프로세스는 부팅 때 읽은 값을 계속 들고 있다.

1.9.0 소스는 아래 순서로 폴더를 찾고, 먼저 맞은 곳의 `.env` 하나만 읽는다.

1. `HERDR_PLUGIN_CONFIG_DIR` 환경변수가 가리키는 폴더. `.env` 가 없어도 여기로 정해진다
2. `herdr plugin config-dir herdr.collie` 가 출력하는 폴더. `.env` 가 있을 때만
3. `~/.config/herdr/plugins/config/herdr.collie`. `.env` 가 있을 때만
4. `~/.config/collie`. `.env` 가 있을 때만. 어디에도 `.env` 가 없으면 2번이 출력한 폴더로, 출력이 없으면 여기로 정해진다

1번이면 그 폴더의 `.env` 를 고치거나 만든다. 아니면 2번과 3번에서 `.env` 를 찾아 고치고, 둘 다 없을 때만 `~/.config/collie/.env` 를 만든다. 앞 순서에 `.env` 가 있으면 뒤쪽 파일은 무시된다.

```bash
COLLIE_TRUSTED_USER=<내-계정>@github
```

경고 줄이 사라진 것은 **값이 읽혔다는 증거일 뿐 막힌다는 증거가 아니다.** 직접 요청해 본다.

```bash
$ curl … http://127.0.0.1:8787/api/snapshot               # 헤더 없음
403  identity required
$ curl -H "Tailscale-User-Login: <내-계정>@github" …     # 내 계정
200  {"bridge":"connected","agents":[…
$ curl -H "Tailscale-User-Login: someone@else" …          # 남의 계정
403  identity not trusted
$ curl https://<내-머신>.<내-테일넷>.ts.net/api/snapshot  # 폰과 같은 길
200
```

확인은 **실제로 있는 엔드포인트**로 한다. 처음에 없는 경로인 `/api/state` 로 요청했더니 전부 200 이 나왔다. PWA 라 없는 경로에도 `index.html` 을 돌려주기 때문이다.

### 나는 이 관문을 다시 내렸다

관문을 세우자 `collie doctor` 가 판을 확인하지 못했다. doctor 도 헤더 없이 자기 브리지를 호출해서 같이 막힌다. `COLLIE_TRUSTED_USER_OPTIONAL=1` 은 헤더 없는 요청을 전부 통과시키므로 방금 막은 것을 도로 여는 셈이다.

이 맥에는 일반 사용자가 나 하나였고, tailnet 의 노드 5개도 모두 내 기기였다. 막을 상대가 없는데 진단은 매번 못 쓰게 되므로 되돌렸다. **tailnet 에 남의 기기가 들어오면 판단이 뒤집힌다.** 그때는 doctor 를 포기하고 관문을 세운다. 같은 맥의 다른 계정은 이 관문으로 막지 못한다. 위 두 번째 요청처럼 로컬에서는 헤더를 직접 적어 넣을 수 있기 때문이다.

## 머신이 둘이면 앱도 둘로 나눴다

Collie 에는 여러 머신을 한 URL 뒤에 묶는 crew 기능이 있다. 맥 두 대를 묶으려 했지만 붙지 못했다. lead 가 member 를 부르는(dial) 구조라, 불리는 머신에 닿지 못하면 방향을 뒤집어도 같은 문제가 남는다. 연결이 실패한 원인은 확정하지 못했다.

두 머신을 동시에 볼 일이 거의 없어서 머신마다 Collie 를 따로 띄우고 폰에 앱을 두 개 깔았다.

## 증상별로 보면

| 증상 | 이유 | 할 일 |
|---|---|---|
| 판은 멀쩡한데 History 가 없다 | Herdr 훅을 깔기 전에 시작한 세션이다 | `collie doctor` 로 찾고 새 세션을 시작한다 |
| 표나 대화상자가 깨져 보인다 | Herdr 가 이미 그려 낸 화면을 받아 폰에 다시 그린다 | 데스크톱에서 본다. 터미널 에뮬레이터를 넣지 않는 것은 [의도한 결정](https://github.com/AltanS/collie/tree/v1.9.0/.adr)(ADR 0008)이다 |
| 화면 잠금이 있는데도 새로고침하면 열린다 | 클라이언트 상태일 뿐이다 | 보안장치로 치지 않는다(ADR 0007). 폰 자체의 잠금으로 막고, 잃어버렸으면 [tailnet 에서 먼저 뺀다](#폰을-잃어버렸을-때). 하나뿐인 기기를 회수하면 쓰기 검사가 꺼진다 |
| 설정을 고쳤는데 그대로다 | 도는 프로세스가 옛 값을 들고 있다 | `collie restart` |

## 정리

- 에이전트 여러 개를 돌릴 때 내 병목은 승인 대기였다. 3일간 폰에서 보낸 키 전송 10번 중 8번이 승인 응답이었다
- tailnet 에 남의 기기가 없는지 보고 `serve` 로만 연 뒤 **바로 기기를 페어링한다.** 남의 기기가 있으면 `COLLIE_TRUSTED_USER` 를 먼저 건다. 문서상 페어링은 쓰기를 막고 읽기는 남긴다. 폰을 잃어버리면 회수보다 tailnet 에서 빼는 것이 먼저다
- 폰 화면은 과거다. `promptBinding` 이 보낼 때의 프롬프트와 현재 화면을 대조하고, 옛 프롬프트가 사라졌거나 마지막 6줄 밖으로 밀려났으면 키를 넣지 않는다. 두 질문이 그 안에 함께 있으면 잘못 승인될 수 있다
- 알림을 쓰려면 로그에서 `[push] enabled` 를 확인한다
- 접근 차단은 경고가 사라졌는지가 아니라 **있는 엔드포인트가 403 을 주는지**로 확인한다

같이 읽을 글:
[Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html) ·
[Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html) ·
[비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)

### 연재 목록

1. [에이전트 원격 운영 1편 · Herdr로 여러 터미널의 AI 에이전트 상태 확인하기](/AI/Claude/herdr란.html)
2. [에이전트 원격 운영 2편 · 비대화식 SSH에서 명령을 못 찾을 때 zsh PATH 설정](/Linux/zshenv-비대화식-ssh-path.html)
3. [에이전트 원격 운영 3편 · Herdr CLI에서 API 스키마를 추출해 플러그인 만들기](/AI/Claude/herdr-소켓-api-플러그인.html)
4. 에이전트 원격 운영 4편 · Collie로 모바일에서 코딩 에이전트 실행 승인 (이 글)
5. [에이전트 원격 운영 5편 · 웹 푸시 VAPID 키의 역할과 설정 확인](/Infra/VAPID-란.html)
6. [에이전트 원격 운영 6편 · 설정 변경이 반영되지 않을 때 프로세스 시작 시각 확인](/Etc/설정은-고쳤는데-왜-안-먹지-프로세스-버전과-파일-버전은-다른-값이다.html)
7. [에이전트 원격 운영 7편 · Paseo 데몬의 Tailscale 접속과 localhost 1006 오류](/AI/Claude/herdr-세션-32개-중-29개만-Paseo로-넘어왔다.html)
8. [에이전트 원격 운영 8편 · Paseo daemon.listen 다중 주소 설정 오류](/Infra/Paseo-데몬-listen-에-쉼표를-넣자-데몬이-죽었다.html)
9. [에이전트 원격 운영 9편 · Paseo의 Host 접속 설정과 작업 공간 구조](/AI/Claude/Paseo-에서-Host-는-데몬이-아니라-접속-설정이다.html)
