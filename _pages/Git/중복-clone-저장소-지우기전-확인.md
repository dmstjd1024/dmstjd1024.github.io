---
title:  "중복 Git 저장소를 지우기 전에 다른 브랜치의 미푸시 커밋 확인하기"
subtitle: "git status가 깨끗해도 체크아웃하지 않은 브랜치의 커밋은 보이지 않으므로 git log --branches --not --remotes로 확인한다"
description: "git status가 깨끗해도 체크아웃하지 않은 브랜치의 커밋은 보이지 않으므로 git log --branches --not --remotes로 확인한다"

categories:
  - Git

date: 2026-09-09
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/github_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/github_card.png"
---
## 한 줄로

`git status` 가 깨끗하다고 저장소 폴더를 지우면 안 된다. 다른 브랜치에만 있는 커밋은 거기에 안 나온다.
지우기 전에 아래 다섯 줄을 돌려 푸시하지 않은 커밋, 스태시, 커밋하지 않은 파일이 있는지 본다.

```bash
git fetch --all --prune
git log HEAD --branches --not --remotes --oneline   # 원격에 없는 커밋 (현재 HEAD 와 모든 로컬 브랜치)
git stash list
git status --short --ignored                   # 미커밋·미추적·무시된 파일
git ls-files -v | grep '^[Sa-z]'               # git status 가 변경을 숨기는 파일
```

커밋과 스태시 목록은 비어 있어야 하고, `git status` 목록에 나온 파일은 버려도 되는지 하나씩 확인한다.
마지막 줄에 나온 파일은 `skip-worktree` 나 `assume-unchanged` 표시가 걸려 있어 고쳤어도 `git status` 에 안 나온다. `git update-index --no-skip-worktree <파일>` 과 `git update-index --no-assume-unchanged <파일>` 로 표시를 모두 풀고 `git diff <파일>` 로 변경을 확인한다. 전체 절차는 [마지막 절](#clone-을-지우기-전에-볼-것)에 있다.
태그와 연결된 워크트리는 여기에 안 잡히므로 `git tag`, `git worktree list` 도 따로 본다.

## 같은 저장소가 로컬에 두 벌 있었다

여러 머신 설정을 만지다가 블로그 저장소를 열었는데, 같은 저장소가 두 곳에 clone 돼 있었다.

```
/Users/<user>/dmstjd1024.github.io                    마지막 커밋 2026-09-07 17:50
/Users/<user>/eunseong-project/dmstjd1024.github.io   마지막 커밋 2026-09-08 14:36
```

둘 다 `origin` 이 같은 GitHub 저장소다. 실제로 쓰는 건 뒤쪽이었고, 앞쪽은 언제 만들었는지
기억나지 않았다. 그래서 앞쪽을 지우기로 했다.

## 지우기 전에 본 것 — 깨끗했다

먼저 상태를 봤다.

```
$ git status -sb
## main...origin/main
?? assets/.DS_Store
```

`main` 은 원격과 같고, 미추적 파일은 macOS 가 만든 `.DS_Store` 하나뿐이다. 여기까지만 보면
지워도 되는 폴더다.

## 그런데 원격에 없는 커밋이 다섯 개 있었다

지우기 전에 한 번 더 봤다. 이번엔 브랜치 전체에서 원격에 없는 커밋을 셌다.

```
$ git log --branches --not --remotes --oneline
<커밋1> chore: 문서 정리 (5/5)
<커밋2> chore: 문서 정리 (4/5)
<커밋3> chore: 문서 정리 (3/5)
<커밋4> chore: 문서 정리 (2/5)
<커밋5> WIP: 문서 정리 (재정리 예정)
```

다섯 개가 나왔다. 끝나지 않은 채로 로컬에만 있던 작업이었다.
(커밋 해시·메시지와 브랜치 이름은 일반화해 적었다. 명령과 절차는 실제 그대로다.)

### 왜 갈렸나

`git status` 는 **현재 체크아웃된 브랜치만** 본다. 워킹 디렉터리와 인덱스, 그리고 지금
올라타 있는 브랜치와 그 업스트림의 차이를 말해줄 뿐이다. 체크아웃돼 있지 않은 다른 브랜치에
쌓인 커밋은 그 관찰 범위 밖이다.

당시 체크아웃된 건 `main` 이었고, `main` 은 실제로 원격과 같았다. 그래서 깨끗하다고 나왔다.
커밋들은 다른 브랜치에 있었다.

```
$ git branch -vv
* main       [origin/main]
  docs-a
  docs-b
  docs-c
  docs-d
  docs-e
```

브랜치 다섯 개에 하나씩 흩어져 있었다.

`git log --branches --not --remotes` 는 범위가 다르다. `--branches` 로 로컬 브랜치 전부를
모으고, `--not --remotes` 로 원격 추적 브랜치에서 닿을 수 있는 것을 빼므로, **로컬 브랜치에서 닿지만 현재 원격 추적 브랜치에서는 닿지 않는 커밋**이 남는다. 실제 원격의 최신 상태와 비교하려면 먼저 `git fetch --all --prune`으로 원격 추적 정보를 갱신해야 한다.

## 다른 clone 에 같은 커밋이 있는지 확인

같은 저장소를 두 벌 갖고 있으니 저쪽에 이미 있을 수도 있다. 객체의 존재뿐 아니라 보존할 브랜치·태그에서도 닿는지 확인해야 안전하게 남길 수 있다.
커밋 해시로 직접 조회했다.

```
$ cd /Users/<user>/eunseong-project/dmstjd1024.github.io
$ for c in <커밋1> <커밋2> <커밋3> <커밋4> <커밋5>; do
    git cat-file -e "$c^{commit}" 2>/dev/null && echo "$c 있음" || echo "$c 없음"
  done
<커밋1> 없음
<커밋2> 없음
<커밋3> 없음
<커밋4> 없음
<커밋5> 없음
```

다섯 개 다 없었다. 그 폴더를 지웠으면 복구할 수 있는 곳이 없는 상태였다.

`git cat-file -e <해시>^{commit}` 은 그 해시의 커밋 객체가 이 저장소에 있는지만 확인하고
종료 코드로 답한다. 브랜치 이름이 서로 달라도 되고, 로그를 눈으로 훑을 필요도 없다.

## 푸시하고, 대조하고, 그 다음에 지웠다

브랜치를 원격에 올렸다.

```
$ cd /Users/<user>/dmstjd1024.github.io      # 지울 clone 으로 돌아온다
$ for b in docs-a docs-b docs-c docs-d docs-e; do
    git push origin "$b"
  done
 * [new branch]      docs-a -> docs-a
 * [new branch]      docs-b -> docs-b
 * [new branch]      docs-c -> docs-c
 * [new branch]      docs-d -> docs-d
 * [new branch]      docs-e -> docs-e
```

`push` 출력이 성공이라고 해서 그대로 믿지 않고, 원격에 다시 물어 해시를 대조했다.

```
$ git ls-remote origin "refs/heads/docs-a"
<커밋5의 전체 해시>	refs/heads/docs-a
```

찍힌 해시를 로컬 것과 눈으로 대조했다. 다섯 개 전부 일치했다. 그리고 미푸시 커밋을 다시 셌다.

```
$ git log --branches --not --remotes --oneline
(출력 없음)
```

0건이 되고 나서 폴더를 지웠다. 61MB 였다.

## clone 을 지우기 전에 볼 것

다음에 같은 상황이 오면 이 순서로 본다.

**1. 원격에 없는 커밋이 있는지 — 브랜치 전체 기준으로 본다**

```
git fetch --all --prune
git log HEAD --branches --not --remotes --oneline
```

앞에서 쓴 명령에 `HEAD` 를 더했다. 브랜치 없이 커밋을 체크아웃한 상태(detached HEAD)에서 만든 커밋은 어느 브랜치에도 없어서 `--branches` 만으로는 빠진다.

`fetch` 를 먼저 해야 원격 추적 정보가 지금 원격과 맞는다. 원격에서 지워진 브랜치의 옛 정보가 남아 있으면, 실제로는 원격에 없는 커밋이 목록에서 빠질 수 있다.

`git status` 로는 부족하다. 그건 지금 체크아웃된 브랜치만 본다.

**2. 어느 브랜치에 있는지 확인한다**

```
git branch -vv
```

원격에 없는 커밋을 가진 브랜치가 대상이다. 업스트림이 있으면 `ahead N` 으로 차이를 본다.
1번 목록의 커밋이 어느 브랜치에 있는지는 `git branch --contains <해시>` 로 확인한다.

**3. 다른 clone 에 이미 있는지 해시로 조회한다**

```
git -C <다른 clone 경로> cat-file -e <해시>^{commit} && echo 있음 || echo 없음
```

`-C` 로 조회할 clone 을 지정한다. 지울 clone 안에서 그냥 치면 그 커밋은 당연히 `있음` 으로 나온다.

객체가 있다는 것만으로는 부족하다. 다른 clone에서 `git branch --all --contains <해시>`나 `git tag --contains <해시>`로 그 커밋을 보존하는 참조도 확인한다. 먼저 그 clone에서 `git fetch --all --prune`을 실행한다. 원격에서 이미 지워진 브랜치의 흔적만 남아 있으면 보존된 것으로 볼 수 없다. 참조가 없으면 먼저 브랜치나 태그를 만들어 보존한다. 다른 clone 에 커밋 자체가 없으면 아래로 간다.

**4. 원격에 올린다**

```
git push origin <브랜치>
```

detached HEAD 에서 만든 커밋은 올릴 브랜치가 없다. 그 커밋들 중 마지막 커밋에 `git branch rescue <해시>` 로 브랜치를 먼저 만들고 `rescue` 를 푸시한다.

**5. 원격에서 다시 조회해 해시를 대조한다**

```
git ls-remote origin "refs/heads/<브랜치>"
```

push 출력이 아니라 원격의 답을 근거로 삼는다.

**6. 미푸시 커밋이 0건인 것을 확인하고 지운다**

```
git log HEAD --branches --not --remotes --oneline
```

여기서 아무것도 안 나오는지 확인한다. 나온 커밋이 있으면, 3번에서 다른 clone 의 참조가 보존하고 있다고 확인한 것뿐인지 본다. 커밋되지 않은 변경·미추적 파일과 `git ls-files -v | grep '^[Sa-z]'` 에 나온 파일의 변경도 별도로 보존한 뒤 지운다.

덧붙여, 스태시와 태그는 위 명령에 안 잡힌다. `git stash list` 와 `git tag` 도 같이 본다.
각 명령의 옵션은 공식 문서의 [git log](https://git-scm.com/docs/git-log), [git cat-file](https://git-scm.com/docs/git-cat-file) 에서 확인할 수 있다.
