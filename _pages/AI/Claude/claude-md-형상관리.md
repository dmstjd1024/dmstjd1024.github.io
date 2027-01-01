---
title:  "공유 설정 파일의 로컬 변경 때문에 git pull이 충돌했다"
subtitle: "공유 설정 파일의 로컬 변경을 skip-worktree 로 숨겼다. Git 이 권하는 용도가 아닌 우회라서, 다시 막혔을 때 푸는 순서와 공유 파일을 건드리지 않게 나누는 방법도 같이 정리했다"
description: "공유 설정 파일의 로컬 변경을 skip-worktree 로 숨겼다. Git 이 권하는 용도가 아닌 우회라서, 다시 막혔을 때 푸는 순서와 공유 파일을 건드리지 않게 나누는 방법도 같이 정리했다"
categories:
  - AI
tags:
  - 설정 동기화

date: 2026-08-27
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/github_thumbnail.png"
card_thumbnail: "/assets/img/thumbnail/github_card.png"
---
## 왜 git 에 넣나

맥 4대(회사 2 · 개인 2)를 오간다. 한쪽에서 고친 규칙이 다른 쪽에 없으면 같은 지시를 두 번
해야 한다. 그래서 저장소 하나를 진실 공급원으로 두고 각 머신이 **심링크**(원본을 가리키는
바로가기 파일)로 그 파일을 본다.

```
~/.claude/CLAUDE.md  →  ~/dotfiles/claude/CLAUDE.md
~/.claude/skills/*   →  ~/dotfiles/claude/skills/*
```

이 연결은 저장소의 `install.sh` 가 만든다.

여기까지는 흔한 dotfiles 구성이다. **문제는 그다음이었다.**

## 설정 파일이 내 것이 아니었다

`settings.json` 과 `.gitconfig` 를 저장소에 넣었더니 매일 `pull` 이 충돌로 막혔다. 원인이 셋이었고,
**외부 도구와 명령이 공유 파일들을 고치고 있었다.**

| 누가 | 무엇을 쓰나 |
|---|---|
| 외부 도구 | 머신 로컬 절대경로(`/Users/...`)가 박힌 훅을 자동 주입 |
| Claude Code 자신 | `theme`·`editorMode` 같은 UI 상태를 되받아 씀 |
| `git config --global` | `~/.gitconfig` 가 심링크라 공유 파일에 `[user]` 블록을 씀 |

세 번째가 특히 고약하다. `~/.gitconfig` 를 저장소 파일로 심링크해뒀는데,
`git config --global user.email ...` 을 한 번 치면 **회사 이메일이 공유 파일에 박힌다.**
그 상태로 개인 머신에 퍼지면 곤란하다.

## skip-worktree 로 흡수한다

내가 고른 것은 "고치지 못하게" 가 아니라 **"고쳐도 git 이 안 보게"** 였다. 다만 이것은 권장 용도가 아니라 감수하고 쓰는 우회다. [Git 문서](https://git-scm.com/docs/git-update-index)는 추적 중인 파일의 변경을 무시하려고 이 플래그를 쓰면 기대대로 동작하지 않는다며, 예시 파일만 추적하고 실제 파일은 무시 목록에 둔 이름으로 복사하는 방법을 권한다. 처음부터 고를 수 있다면 그쪽이 맞다.

```bash
for _swt in claude/settings.json git/.gitconfig; do
  git -C "$DOTFILES" update-index --skip-worktree "$_swt"
done
```

당시 `install.sh` 주석에 이유를 적어 두었다.

```
skip-worktree 로 로컬 변경만 무시한다
(파일은 계속 트래킹되므로 다른 머신은 정상적으로 최신본을 받는다).
```

이 주석이 동기화까지 보장하는 것은 아니다. 파일은 계속 추적되지만, **같은 파일을 로컬과 원격에서 모두 바꾸면 pull이 막힐 수 있다.** `skip-worktree`는 로컬 변경을 자동으로 합쳐 주지 않는다.

그때는 이 순서로 푼다. 임시 저장소에서 같은 충돌을 만들어, 이 순서로 양쪽 변경이 모두 남는 것을 확인했다.

```bash
f=claude/settings.json
git update-index --no-skip-worktree "$f"     # 1. 플래그를 풀어 변경이 보이게 한다
git stash push -m local-settings -- "$f"     # 2. 로컬 변경만 치워 둔다
git pull --ff-only                           # 3. 원격을 받는다
git stash pop                                # 4. 되돌린다
git update-index --skip-worktree "$f"        # 5. 플래그를 다시 건다
```

4번에서 같은 줄이 겹쳐 충돌이 나면 그대로는 플래그를 걸 수 없다(`Unable to mark file`). 파일을 고친 뒤 이 순서로 마무리한다.

```bash
git add -- "$f"                              # 충돌을 풀었다고 표시한다
git restore --staged -- "$f"                 # 로컬 설정이 다음 커밋에 들어가지 않게 스테이징을 푼다
git update-index --skip-worktree "$f"
git stash drop                               # 충돌하면 stash 가 남으므로 지운다
```

`git add` 만 하고 플래그를 걸면 로컬 설정이 스테이징된 채로 남아 다음 커밋에 섞인다.

2026-11 부터 2026-12-29 에 이 플래그를 걷어낼 때까지는 동기화 스크립트가 이 일을 대신했다. 원격이 이 파일들을 바꿨으면 `git merge-file` 로 3-way 병합하고, 같은 자리가 겹칠 때만 자동으로 합치지 않았다.

주석에 함정도 같이 적어뒀다.

```
주의: 이 파일을 의도적으로 수정해 커밋하려면 먼저 플래그를 풀어야 한다.
  git update-index --no-skip-worktree claude/settings.json
```

플래그를 걸어두면 **내가 고친 것도 안 보인다.** `git status` 가 깨끗한데 파일은 바뀌어
있는 상태가 되므로, 의도적 수정 전에는 풀어야 한다.

### 머신마다 다른 Claude Code 설정은 합쳐서 만든다

내 저장소는 2026-12-29 전까지 머신별 값을 `~/.claude/settings.local.json` 에 연결해 두었다. **이 방법은 따라 하지 않는 것이 맞다.** [공식 문서](https://code.claude.com/docs/en/settings)에서 모든 프로젝트에 적용되는 사용자 파일은 `~/.claude/settings.json` 하나이고, `settings.local.json` 은 프로젝트의 `.claude/` 아래에 두는 파일이다.

임시 홈에 세션 시작 훅을 파일마다 넣고 Claude Code 2.1.354 로 확인했다.

| 세션을 시작한 곳 | `~/.claude/settings.json` 의 훅 | `~/.claude/settings.local.json` 의 훅 |
|---|---|---|
| 프로젝트 폴더 | 실행됨 | **실행 안 됨** |
| 홈 폴더 | 실행됨 | 실행됨 |

홈에서 시작하면 홈이 곧 프로젝트라서 적용된다. 그래서 홈에서만 확인하면 동작하는 것으로 보인다. 프로젝트 폴더에서는 오류 없이 무시된다.

대신 공유 파일과 머신별 파일을 합쳐 `~/.claude/settings.json` 을 만든다. 뒤에 적은 파일의 값이 이긴다.

```bash
shared=~/dotfiles/claude/settings.json
machine=~/dotfiles/claude/profiles/<프로파일>/settings.json
# 심링크에 바로 쓰면 공유 파일이 바뀐다. 새 파일을 만든 뒤 바꿔 놓는다
jq -s '.[0] * .[1]' "$shared" "$machine" > ~/.claude/settings.json.new &&
  mv ~/.claude/settings.json.new ~/.claude/settings.json
```

이렇게 하면 앱이 `~/.claude/settings.json` 을 고쳐도 공유 파일은 그대로라 `skip-worktree` 도 필요 없다. 임시 홈에서 공유 파일이 바뀌지 않는 것과 머신별 훅이 프로젝트 폴더에서 실행되는 것을 확인했다. 주의할 점은 둘이다.

- `jq` 의 `*` 는 배열을 합치지 않고 뒤의 것으로 바꾼다. 머신별 파일에 `permissions.allow` 나 같은 이벤트의 훅을 적으면 공유 파일의 목록이 사라진다
- 다시 만들면 앱이 그 사이에 써 넣은 값은 없어진다. 남길 값은 두 원본 중 하나에 옮긴다

한 세션에만 다른 값을 쓰려면 `claude --settings <파일>` 로 넘긴다. 어느 파일이 읽혔는지는 `/status` 의 `Setting sources` 줄에서 본다.

### .gitconfig 는 include 로 나눈다

`.gitconfig` 는 숨기는 것보다 나누는 쪽이 낫다. 공유 파일에는 `[include]` 만 두고, 이름과 이메일은 레포 밖 파일에 쓴다.

```ini
# 공유 파일 git/.gitconfig
[include]
    path = ~/.gitconfig.local
```

```bash
# --global 은 심링크된 공유 파일에 쓰므로 파일을 직접 지정한다
git config --file ~/.gitconfig.local user.email "<이 머신에서 쓸 이메일>"
```

**나눠도 `~/.gitconfig` 가 심링크인 동안에는 `git config --global` 이 여전히 공유 파일에 쓴다.** 내 저장소가 그랬다. 2026-07-10 에 `[user]` 를 프로파일별 파일로 옮겼는데, 어떤 도구가 `--global` 로 쓴 `[user]` 가 공유 파일에 다시 들어와 pull 을 막았다. 그래서 7월 29일에 이 파일에도 `skip-worktree` 를 걸었다.

공유 파일이 더러워지는 것 자체를 막으려면 심링크의 방향을 바꾼다. `~/.gitconfig` 를 이 머신에만 있는 진짜 파일로 두고, 거기서 공유 파일을 불러온다.

```bash
cp ~/.gitconfig ~/gitconfig.backup          # 지금 내용을 따로 남긴다
rm ~/.gitconfig                             # 심링크만 지워진다. 공유 파일은 그대로다
git config --global include.path ~/dotfiles/git/.gitconfig
git config --global user.email "<이 머신에서 쓸 이메일>"
```

임시 홈 디렉터리에서 두 방식을 비교했다. 심링크일 때는 `--global` 이 공유 파일에 `[user]` 를 썼고, 바꾼 뒤에는 `~/.gitconfig` 에만 썼다. 내 저장소도 2026-12-29 에 `settings.json` 과 `.gitconfig` 를 심링크 대신 머신마다 실제 파일로 두도록 바꾸고, `skip-worktree` 를 거는 부분을 뺐다.

## pull 만으로는 부족하다

두 번째로 배운 것. **파일 내용이 최신이어도 설정이 적용되지 않는 경우가 있다.**

| 대상 | pull 로 전파되나 |
|---|---|
| 파일 내용 (`CLAUDE.md`) | 된다 |
| 홈 디렉터리에 만드는 심볼릭 링크 | **안 된다** — `install.sh` 가 별도로 생성한다 |
| `skip-worktree` 플래그 | **안 된다** — 인덱스에 있고 커밋 대상이 아니다 |
| LaunchAgent 등록 주기 | **안 된다** — launchd 가 들고 있다 |

"최신 파일을 받았다" 와 "설정이 적용됐다" 는 다른 사건이다. 그래서 pull 이 성공하면
`install.sh` 를 자동으로 실행해 **시스템 상태까지** 맞춘다.

이 구분에서 파생된 문제들(자기 자신을 죽이는 스크립트, TCC 팝업, API 키 유출)은
[별도 글](/Infra/맥-4대-설정-동기화-자동화.html)에 따로 정리했다.

## 문서에 목록을 적지 않는다

마지막으로 하나. 처음엔 이 저장소의 `CLAUDE.md` 에 "어떤 파일이 어디로 심링크되는지" 표를 만들어뒀다.
그걸 지웠고, 지운 이유를 커밋에 남겼다.

```
심링크 표 2개: install.sh 의 link 호출이 원본이라 표는 중복이었고,
스크립트가 바뀌면 문서만 조용히 낡는다. 포인터로 대체.
```

대신 이렇게 바꿨다.

```
생성되는 심링크의 전체 목록은 install.sh 의 link 호출을 읽는다.
여기에 표로 옮겨두면 스크립트가 바뀔 때 조용히 어긋난다.
```

**같은 정보를 두 곳에서 따로 관리하면 어긋나기 쉽다.** 그리고 낡은 쪽이 문서일 때가 더 위험하다.
코드는 안 돌면 티가 나지만 문서는 조용히 틀린 채로 남는다.

## 정리

- 저장소 하나 + 심링크로 맥 4대가 같은 `CLAUDE.md` 를 본다
- 공유 설정 파일은 **외부 도구·Claude 자신·git config** 가 바꾼다
- `skip-worktree`로 로컬 변경을 숨길 수 있지만, 같은 파일의 원격 변경과 병합되는 것은 아니다. 막히면 플래그 해제 → stash → pull → pop → 플래그 재설정 순서로 푼다
- `.gitconfig` 의 `[user]` 는 레포 밖 파일에 나눠 둔다. `~/.gitconfig` 를 로컬 파일로 두고 공유 파일을 `include` 해야 `git config --global` 이 공유 파일을 건드리지 않는다
- 머신별 Claude Code 설정은 공유 파일과 합쳐 `~/.claude/settings.json` 으로 만든다. `~/.claude/settings.local.json` 은 프로젝트 폴더에서 읽히지 않는다
- **pull 은 파일 내용만 옮긴다.** 심링크·플래그·등록 주기는 `install.sh` 재실행이 필요하다
- 문서에 목록을 복사하지 않는다. 포인터만 남긴다

같이 읽을 글:
[전역 CLAUDE.md 규칙을 확인할 수 있는 문장으로 고치기](/AI/Claude/claude-md에-무엇을-썼나.html) ·
[pull 은 됐는데 설정이 반만 적용된다](/Infra/맥-4대-설정-동기화-자동화.html)
