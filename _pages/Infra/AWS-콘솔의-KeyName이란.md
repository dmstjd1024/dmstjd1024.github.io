---
title:  "AWS EC2의 KeyName과 실제 SSH 공개키 대조"
subtitle: "EC2 콘솔의 KeyName 은 생성 시점의 기록이다. 서버가 지금 인정하는 키는 공개키 본문을 비교해 확인한다. 대조 명령과 키 회전 순서를 정리했다"
description: "EC2 콘솔의 KeyName 은 생성 시점의 기록이다. 서버가 지금 인정하는 키는 공개키 본문을 비교해 확인한다. 대조 명령과 키 회전 순서를 정리했다"

categories:
  - Infra
tags:
  - 비밀 관리

date: 2026-09-14
last_modified_at: 2026-12-30
---
## 한 줄로

EC2 인스턴스 화면에 뜨는 `KeyName`은 **인스턴스를 만들 때 어떤 키페어를 지정했는지 적어둔 생성 시점의 기록**이다. 지금 그 서버가 실제로 인정하는 열쇠가 무엇인지와는 별개다.

키를 바꾸거나 지우기 전에는 두 가지를 직접 확인한다.

1. 그 개인키로 서버에 실제로 접속되는가
2. 개인키에서 뽑은 공개키 본문이 서버의 `authorized_keys`에 있는가

키 회전 작업을 준비하며 이 순서로 확인했더니, 작업 티켓의 전제 일부가 틀려 있었다. 이 글의 키와 서버 이름은 모두 예시로 바꿨다.

## KeyName이 가리키는 것과 가리키지 않는 것

이번 키 대조에서 확인한 것은 서버의 `~/.ssh/authorized_keys`였다. `KeyName`은 인스턴스 생성 시점의 기록이며, 현재 서버가 인정하는 키와는 별개다.

콘솔 기록과 현재 서버 설정은 구분해야 한다. 누가 `authorized_keys`를 직접 편집해 키를 더 넣거나 빼도 콘솔의 `KeyName`은 그대로다. 그래서 콘솔 값은 **과거에 무엇을 넣었는지**를 말할 뿐 **지금 무엇이 문을 여는지**를 말하지 않는다.

## 실제로 겪은 것 — 티켓의 전제가 틀렸다

작업 티켓에는 한 키페어가 서버 여러 대를 연다고 적혀 있었고, 계획의 마지막 단계가 "기존 키 제거"였다. 제거하기 전에 실제로 붙어 봤다.

```text
티켓에 적힌 키(old-key)로 접속  → Permission denied
다른 이름의 키(app-key)로 접속  → 로그인 성공
```

서버를 여는 것은 이름이 다른 키였다. 전제를 확인하지 않고 "서버를 여는 키"를 뽑았다면 회전 대상이 아닌 키를 지워 접속 수단을 잃을 수 있었다.

### 주석은 사람이 적는 자유 문자열이다

`authorized_keys` 한 줄은 `<타입> <공개키 본문> <주석>` 형태다. 마지막 주석은 아무 글자나 적을 수 있다. 실제로 주석에는 찾던 키의 이름이 적혀 있는데 본문은 다른 키인 줄이 있었다. **비교해야 하는 건 본문이지 주석이 아니다.**

## 키를 대조하는 명령

### 서버가 이 키를 인정하는지 본다

개인키에서 공개키를 뽑아 본문(두 번째 칸)만 비교한다. 서버에서 받은 `authorized_keys` 사본에 대고 돌린다.

```bash
body=$(ssh-keygen -y -f ./my-key | awk '{print $2}')
awk -v b="$body" '
  /^[[:space:]]*#/ { next }
  { for (i = 1; i < NF; i++) if ($i ~ /^(ssh-|ecdsa-|sk-)/) { if ($(i+1) == b) print NR ": " $0; next } }
' ./authorized_keys
```

줄이 나오면 등록된 키다. `grep` 은 주석 처리한 줄이나 줄 끝 주석에 적힌 글자도 찾는다. 그래서 `#` 으로 시작하는 줄을 빼고, 키 타입 바로 다음 칸만 본문과 비교한다. 앞에 `from="..."` 같은 옵션이 붙은 줄도 잡힌다. 그런 줄은 옵션이 허용하는 조건에서만 접속된다.

한 파일에 든 키를 전부 지문으로 보려면 이렇게 한다. 두 결과의 `SHA256:` 값이 같으면 같은 키다.

```bash
ssh-keygen -lf ./my-key
ssh-keygen -lf ./authorized_keys
```

접속할 때는 다른 키나 비밀번호가 대신 쓰이지 않게 막는다. `IdentitiesOnly` 만으로는 부족하다. `~/.ssh/config` 에 적힌 `IdentityFile` 은 그대로 함께 시도하고, 이미 열린 연결을 재사용하는 설정이 있으면 키를 확인하지 않고 붙는다.

```bash
ssh-keygen -y -f ./my-key > /dev/null &&
ssh -F /dev/null -i ./my-key \
  -o IdentitiesOnly=yes -o IdentityAgent=none \
  -o PreferredAuthentications=publickey \
  user@<서버 주소> true
```

첫 줄은 개인키가 읽히는지 본다. `-i` 에 적은 파일이 없으면 `ssh` 는 경고만 내고 `~/.ssh` 의 기본 키들을 시도한다. 그 키로 붙으면 확인하려던 키가 통한 것처럼 보인다.

`-F /dev/null` 은 SSH 설정 파일을 읽지 않게 한다. 설정에 적어 둔 별칭을 쓸 수 없으므로 실제 주소를 넣고, 기본 포트가 아니면 `-p` 로 지정한다.

### 콘솔에 뜨는 지문과 맞춰 본다

콘솔의 키페어 지문은 키 종류와 만든 방법에 따라 계산법이 다르다. [AWS 문서](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/verify-keys.html)의 구분은 이렇다.

| 키페어 | 콘솔 지문 | 로컬에서 같은 값을 만드는 명령 |
|---|---|---|
| RSA, AWS 가 생성 | SHA-1 | `openssl pkcs8 -in KEY -inform PEM -outform DER -topk8 -nocrypt | openssl sha1 -c` |
| RSA, import (PEM 형식) | MD5 | `openssl rsa -in KEY -pubout -outform DER | openssl md5 -c` |
| RSA, import (OpenSSH 형식) | MD5 | `ssh-keygen -ef KEY -m PEM | openssl rsa -RSAPublicKey_in -outform DER | openssl md5 -c` |
| ED25519 | SHA-256 | `ssh-keygen -lf KEY` |

- PEM 과 OpenSSH 형식은 개인키 첫 줄로 가른다. `BEGIN OPENSSH PRIVATE KEY` 면 OpenSSH 형식이다
- `ssh-keygen -E md5 -lf KEY` 는 콘솔의 MD5 와 맞지 않는다. 테스트 키로 돌려 보면 값이 다르다. 해시에 넣는 공개키의 표현이 달라서다
- AWS 는 지문 끝에 `=` 를 붙일 수 있다. `ssh-keygen` 은 붙이지 않는다

콘솔 지문이 맞아도 확인되는 것은 "이 파일이 그 키페어다"까지다. 서버가 그 키를 인정하는지는 앞의 본문 비교로 따로 본다.

## 키를 회전하는 순서

키페어를 지우거나 이름을 바꿔도 실행 중인 서버의 `authorized_keys`는 바뀌지 않는다. 콘솔의 키페어는 새 인스턴스에 넣을 공개키의 보관소이기 때문이다. 실제로 키페어를 지운 뒤 서버 파일을 다시 봤을 때 변동이 없었다. 그래서 서버 쪽 교체는 직접 해야 한다.

1. SSH 말고 들어갈 길을 먼저 확인한다. SSM(Systems Manager, SSH 없이 AWS 를 통해 서버에 들어가는 경로)이 **그 서버에** 붙어 있는지 본다
2. 새 공개키를 `authorized_keys`에 추가한다
3. 위 명령으로 새 키만 써서 접속한다
4. 새 개인키를 팀의 비밀 저장소에 넣고, 다시 꺼낸 파일로 지문과 접속을 확인한다
5. 옛 키의 **본문**이 있는 줄을 지운다
6. 같은 명령에 옛 키를 넣어 `Permission denied` 가 나는지 확인한다

4번을 옛 키 제거보다 앞에 둔다. 순서를 바꾸면 접속할 수 있는 사람이 한 명뿐인 시간이 생긴다. 꺼내서 확인하는 이유는 저장 도구의 한 줄 입력칸이 개인키의 줄바꿈을 지울 수 있기 때문이다. 그러면 화면에는 값이 있는데 쓸 때 `invalid format` 이 난다.

## 정리

**이름·라벨·메타데이터는 사람이 적은 기록이고, 실제 동작은 따로 확인해야 한다.**

- 콘솔 `KeyName` — 생성 시점 기록이다. 지금 서버가 인정하는 키가 아니다
- `authorized_keys` 주석 — 자유 문자열이다. 공개키 본문을 비교한다
- 콘솔 지문 — RSA 는 import 하면 MD5, AWS 가 만들면 SHA-1 이고 ED25519 는 SHA-256 이다. 계산법을 맞춘 뒤 비교한다
- 키를 지우기 전 — 그 키 하나만 써서 접속해 보고, 다른 진입 경로가 있는지 본다
