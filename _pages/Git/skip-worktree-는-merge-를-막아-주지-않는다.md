---
title:  "Git skip-worktree 파일 때문에 pull·merge가 실패할 때"
subtitle: "skip-worktree는 git status에서 변경을 가릴 뿐이라, 원격이 같은 파일을 바꾸면 would be overwritten by merge 오류가 난다"
description: "skip-worktree는 git status에서 변경을 가릴 뿐이라, 원격이 같은 파일을 바꾸면 would be overwritten by merge 오류가 난다"

categories:
  - Git
tags:
  - 설정 동기화

date: 2026-11-03
last_modified_at: 2027-01-01
---
## 한 줄로

`git status`는 깨끗한데 `git pull`이 아래 오류로 멈춘다면 skip-worktree가 걸린 파일에 로컬 변경이 있는지 본다.

```text
error: Your local changes to the following files would be overwritten by merge:
	settings.conf
Please commit your changes or stash them before you merge.
Aborting
```

**skip-worktree는 변경을 화면에서 가릴 뿐, merge에서 로컬 파일을 지켜 주거나 충돌을 없애 주지 않는다.** 플래그를 풀고 로컬 값을 따로 옮긴 뒤 pull해야 한다.

## 플래그가 걸린 파일부터 찾는다

```bash
git ls-files -v | grep '^[Ss]'
```

`S`로 시작하는 줄이 skip-worktree가 걸린 파일이다. assume-unchanged(변경 여부를 확인하지 말라는 다른 표시)까지 함께 걸려 있으면 소문자 `s`로 나온다. 오류에 나온 파일이 여기 있으면 이 글의 경우다.

## 왜 status에는 안 보이고 merge만 실패하나

skip-worktree는 원래 저장소의 파일 중 일부만 작업 폴더에 꺼내 두는 sparse checkout을 위한 표시다. [공식 문서](https://git-scm.com/docs/git-update-index)는 이 표시를 모든 명령이 따르지는 않으며, 추적 중인 파일의 변경을 무시하는 용도로 쓰면 기대대로 동작하지 않는다고 적고 있다.

예시 저장소로 재현하면 이렇다.

```bash
echo "a=1 local" > settings.conf
git update-index --skip-worktree settings.conf
git status --short      # 아무것도 나오지 않는다
git pull --ff-only      # 원격이 settings.conf 를 바꿨으면 위 오류로 멈춘다
git stash               # No local changes to save
```

마지막 줄이 헷갈리는 지점이다. 오류는 stash하라고 안내하지만, 플래그가 걸린 상태에서는 `git stash`도 변경을 보지 못한다(Git 2.54.0에서 확인).

## 어떻게 푸나

```bash
cp settings.conf /tmp/settings.local.bak         # 1. 로컬 값을 따로 보관한다
git update-index --no-skip-worktree settings.conf # 2. 플래그를 푼다
git diff settings.conf                           # 3. 버릴 변경이 맞는지 확인한다
git restore settings.conf                        # 4. 로컬 변경을 되돌린다
git pull --ff-only
```

앞에서 소문자 `s`로 나온 파일은 2번 뒤에 `git update-index --no-assume-unchanged settings.conf`도 실행한다. 이 표시가 남아 있으면 3번의 `git diff`에 변경이 나오지 않는다.

4번은 로컬 변경을 지우는 명령이다. 1번의 백업과 3번의 확인을 건너뛰지 않는다.

그다음 로컬 값은 추적하지 않는 파일로 옮긴다. 공식 문서도 저장소에는 예시 설정 파일을 두고, 무시 목록에 넣은 이름으로 복사해 고치는 방식을 권한다. 사용하는 도구가 로컬 전용 설정 파일을 지원하면 그쪽에 둔다.

## 실제로 겪은 일: stash가 계속 쌓였다

여러 머신이 함께 쓰는 dotfiles 저장소를 자동으로 동기화하고 있었는데, stash가 계속 늘었다. 처음에는 "skip-worktree를 걸었는데 왜 stash가 생기나"를 물었다. 플래그가 있으면 로컬 변경이 동기화를 방해하지 않는다고 생각했기 때문이다. 이 전제가 틀렸다.

- 자동 동기화가 merge를 시도한다
- 플래그가 걸린 설정 파일에 로컬 변경이 있어 merge가 거부된다
- 자동 복구 단계가 지시받은 대로 그 변경을 stash에 넣는다

앞에서 봤듯이 플래그가 걸린 채로는 stash가 되지 않는다. 그 사이에 플래그가 풀렸을 것으로 보이지만, 어느 단계에서 풀렸는지는 확인하지 못했다.

stash는 설계대로 돌아간 결과였다. 물어야 할 것은 **누가 그 파일을 계속 바꾸는가**였다.

범인은 설치 스크립트였다. 스크립트 안의 플러그인 활성화 명령이 사용자 설정 파일을 고치는데, 그 파일이 저장소의 공유본을 가리키는 심링크(원본을 가리키는 바로가기 파일)였다. 그래서 스크립트를 돌릴 때마다 공유본이 바뀌었다.

그 명령을 설치 스크립트에서 빼고, 머신마다 다른 값은 머신별 설정 파일에만 두었다. 스크립트를 두 번 연달아 실행해 두 번 모두 공유본이 바뀌지 않는 것을 확인했다.

다른 도구가 같은 파일에 넣는 설정 하나는 그때 그대로 두었다. 2026-12-29에 이 파일을 심링크 대신 머신마다 실제 파일로 바꾼 뒤로는 그 도구가 고쳐도 공유본이 바뀌지 않는다([바꾼 방법](/AI/Claude/claude-md-형상관리.html)).

## 남는 교훈

- skip-worktree를 "로컬 설정 보호"로 쓰지 않는다. 추적하지 않는 로컬 파일로 나누는 편이 맞다
- `status`가 깨끗한데 merge가 실패하면 `git ls-files -v | grep '^[Ss]'`부터 본다
- stash가 반복해서 쌓이면 지우기 전에 그 파일을 쓰는 프로그램을 찾는다. 심링크를 거쳐 쓰는 경우도 확인한다
