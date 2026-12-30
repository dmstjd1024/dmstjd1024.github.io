---
title:  "Codex 리뷰용 Git diff의 외부 프로그램 실행 제한"
subtitle: "오케스트레이터가 외부 diff 프로그램과 텍스트 변환을 끈 상태에서 diff를 만들어 전달하고, 리뷰 전후 저장소 상태를 비교했다"
description: "오케스트레이터가 외부 diff 프로그램과 텍스트 변환을 끈 상태에서 diff를 만들어 전달하고, 리뷰 전후 저장소 상태를 비교했다"
categories:
  - AI
tags:
  - 보안 취약점
  - Codex
  - 무인 코딩 루프
  - 교차 리뷰

date: 2026-10-09
last_modified_at: 2026-12-30
---
## 한 줄로

AI 구현 세션이 만든 변경은 codex 리뷰어가 검사한다. 그런데 리뷰어가 돌리는 git 이, 검사받는 그 세션이 고칠 수 있는 `/loop/work/.git/config` 를 그대로 읽고 있었다. 설정 키를 환경변수로 덮어쓰는 것만으로는 textconv·filter·gpg.program 경로가 남았다. 그래서 검사할 diff 를 오케스트레이터가 `--no-ext-diff --no-textconv` 로 직접 만들어 넘기게 바꿨고, 컨테이너에서 쓸 수 없는 codex 샌드박스 대신 리뷰 전후의 저장소 지문을 비교한다.

글을 고치며 다시 재현해 보니 이 두 옵션은 프로그램 실행만 막았다. diff 의 **내용**은 여전히 숨길 수 있어서 지금 권하는 명령은 이것이다.

```bash
# base, head 는 브랜치 이름이 아니라 오케스트레이터가 기록해 둔 커밋 해시다
GIT_NO_REPLACE_OBJECTS=1 git diff --no-ext-diff --no-textconv --text \
  --ignore-submodules=none "$base" "$head"
```

## 배경: 세션이 쓰는 저장소에서 리뷰어가 git 을 돌린다

사람이 매번 개입하지 않고 도는 개발 루프를 Docker 컨테이너 안에서 돌린다. 구현 세션이 코드를 쓰면 게이트 1(테스트)과 게이트 2(별도 리뷰어)를 통과해야 다음으로 넘어간다.

게이트 2 의 codex 리뷰어는 구현 세션이 쓰는 바로 그 저장소에서 git 을 돌려 변경을 본다. 이 글은 그 구조에 나온 보안 지적과 대응을 다룬다.

## 개념: git 설정은 실행 경로이기도 하다

git 설정 파일에는 값만 들어 있지 않다. 몇몇 키는 git 이 작업하다가 실행할 외부 프로그램을 가리킨다.

- `diff.<드라이버>.textconv` — diff 를 그리기 전에 파일을 텍스트로 바꾸는 명령
- `filter.<드라이버>.clean` / `smudge` — 파일을 저장소에 넣고 꺼낼 때 거치는 변환 명령
- `gpg.program` — 서명을 만들거나 검증할 때 부르는 프로그램
- `diff.external` — diff 생성 자체를 외부 프로그램에 맡기는 설정

따라서 저장소의 `.git/config` 를 쓸 수 있으면, 같은 저장소에서 git 을 돌리는 다른 프로세스가 무엇을 실행하고 무엇을 보게 될지를 정할 수 있다. 이 루프에서는 **리뷰받는 쪽이 리뷰하는 쪽의 도구 설정을 쥐고 있는** 모양이 된다.

## 실제로 겪은 것

### 지적: 리뷰어의 git 이 세션의 설정을 읽는다

구현 세션은 작업 폴더 `/loop/work` 에 쓸 수 있고, `.git/config` 도 여기에 들어 있다. codex 의 git 이 이 파일을 그대로 읽는다는 지적이 나왔다.

### 1차 대응: `GIT_CONFIG_*` 환경변수로 덮어쓰기

먼저 안전 설정 인자 `_GIT_SAFE_ARGS` 를 `_git_args_as_env` 로 바꿔, `GIT_CONFIG_*` 환경변수(`GIT_CONFIG_COUNT`·`GIT_CONFIG_KEY_n`·`GIT_CONFIG_VALUE_n` 으로 설정을 넘기는 방식)로 codex 에 넘겼다. 이렇게 넘긴 설정은 저장소 설정보다 우선하지만, 명령행의 `git -c` 옵션으로 다시 덮어쓸 수 있다.

그런데 textconv·filter·gpg.program 경로가 아직 남는다는 지적이 다시 나왔다.

당시에는 이유를 따로 확인하지 않았다. 글을 고치며 작은 저장소로 재현해 보니 **드라이버 이름을 저장소 쪽에서 마음대로 지을 수 있어서**, 덮어쓸 키를 미리 다 적을 수 없었다.

```bash
# 별도 재현. a.txt 를 내용만 바꿔 두 번 커밋해 둔 저장소에서 시작한다
# .git/run.sh 는 "실행됨: <인자>" 를 stderr 에 찍고 내용을 그대로 돌려준다. 출력에서 겹치는 줄은 뺐다
echo '*.txt diff=anyname filter=anyname' > .git/info/attributes
git config diff.anyname.textconv '.git/run.sh textconv'
git config filter.anyname.clean  '.git/run.sh clean'
git config core.fsmonitor        '.git/run.sh fsmonitor'
echo three > a.txt

# 아는 이름만 덮어쓴다
GIT_CONFIG_COUNT=3 \
GIT_CONFIG_KEY_0=core.fsmonitor     GIT_CONFIG_VALUE_0=false \
GIT_CONFIG_KEY_1=diff.lfs.textconv  GIT_CONFIG_VALUE_1=cat \
GIT_CONFIG_KEY_2=filter.lfs.clean   GIT_CONFIG_VALUE_2=cat \
git diff
# 실행됨: clean
# 실행됨: textconv
```

이름이 고정된 `core.fsmonitor` 는 막혔다. `anyname` 처럼 지어낸 드라이버는 그대로 실행됐다.

### 2차 대응: diff 를 리뷰어 바깥에서 만든다

막을 키를 하나씩 늘리는 대신 방향을 바꿨다. 검사 대상 diff 는 오케스트레이터가 `--no-ext-diff --no-textconv` 로 직접 만들어 codex 에 넘긴다.

- `--no-ext-diff` — `diff.external` 같은 외부 diff 프로그램을 쓰지 않는다
- `--no-textconv` — textconv 변환을 거치지 않는다

같은 재현 저장소에서 비교 대상을 바꿔 가며 돌리면 이렇게 갈린다(git 2.54.0).

| 명령 | 실행된 프로그램 |
|---|---|
| `git diff --no-ext-diff --no-textconv` (작업 트리) | clean, fsmonitor |
| `git diff HEAD~1 HEAD` (커밋끼리) | textconv |
| `git diff --no-ext-diff --no-textconv HEAD~1 HEAD` | 없음 |

**작업 트리를 비교하면 옵션을 붙여도 `filter` 와 `fsmonitor` 가 실행된다.** 실행하는 쪽이 리뷰어에서 오케스트레이터로 바뀔 뿐이다. 그래서 변경을 먼저 커밋하게 하고 커밋 두 개를 비교하는 편이 안전하다. 당시 코드가 작업 트리를 비교했는지 커밋끼리 비교했는지는 내가 가진 기록에 남아 있지 않다.

### 실행을 막아도 내용은 숨길 수 있다

당시 대응에는 없던 부분이다. 커밋끼리 `--no-ext-diff --no-textconv` 로 비교해도, 저장소에 이런 것을 심어 두면 변경 줄이 리뷰어에게 가지 않는다. 별도 저장소에서 같은 git 버전으로 확인했다.

| 심어 둔 것 | 두 옵션만 붙였을 때 | 더할 것 |
|---|---|---|
| 속성 파일의 `*.py -diff` (`.git/info/attributes` 나 `.gitattributes`) | `Binary files a/a.py and b/a.py differ` 한 줄만 나온다 | `--text` |
| `git replace` 로 바꿔 둔 커밋 | 같은 해시를 줬는데 다른 커밋의 내용이 나온다 | `GIT_NO_REPLACE_OBJECTS=1` |
| `git config diff.ignoreSubmodules all` | 서브모듈 변경이 출력에서 빠진다 | `--ignore-submodules=none` |

각각 오른쪽을 더하면 원래 변경이 다시 보였다. 이 설정들은 리뷰 전에 심어 두므로 아래의 전후 지문 비교에도 걸리지 않는다. 확인한 것은 이 세 가지이고, 숨기는 방법이 더 없다는 뜻은 아니다.

### 샌드박스 대신 저장소 지문

codex 에 딸린 샌드박스(bwrap)는 컨테이너 안에서 동작하지 않았다. 샌드박스는 끄기로 했다. 그 대신 리뷰 전과 후에 저장소 지문(`_repo_fingerprint`)을 떠서, 둘이 다르면 그 리뷰 판정을 버린다. 리뷰하는 동안 저장소가 바뀌었다면 그 결과를 믿지 않는다는 뜻이다.
`_repo_fingerprint` 가 무엇을 넣어 계산하는지는 기록에 없다. 새로 만든다면 최소한 HEAD, ref, 인덱스, 설정, 속성, 훅, 작업 트리 파일은 들어가야 한다. 아래는 설명용으로 만든 예시다. `run_review` 자리에 리뷰어를 부르는 명령을 넣는다. 판정 파일 `$verdict` 는 저장소 밖에 둔다. 안에 두면 판정을 쓰는 것만으로 지문이 바뀐다.

```bash
fingerprint() (   # 저장소 폴더 하나를 받아 해시 한 줄을 낸다. 하나라도 못 읽으면 실패한다
  set -o pipefail
  cd "$1" || exit 1
  export GIT_OPTIONAL_LOCKS=0          # 읽기 명령이 인덱스를 새로 쓰지 않게 한다
  {
    cat .git/HEAD .git/config &&
    { [ ! -e .git/info/attributes ] || cat .git/info/attributes; } &&
    git -c core.fsmonitor=false for-each-ref &&  # loose ref 와 packed ref 를 함께 본다
    git -c core.fsmonitor=false ls-files -s &&   # 인덱스의 내용만. 파일 시각은 빠진다
    find .git/hooks -type f -print0 | sort -z | xargs -0 shasum -a 256 &&
    find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 shasum -a 256
  } | shasum -a 256 | cut -d' ' -f1
)

before=$(fingerprint "$repo") || exit 1
run_review > "$verdict" || { rm -f "$verdict"; exit 1; }   # 리뷰가 실패해도 판정을 버린다
after=$(fingerprint "$repo") || after=
if [ "$before" != "$after" ]; then
  rm -f "$verdict"
  echo "리뷰 중 저장소가 바뀌었다. 판정을 버린다" >&2
  exit 1
fi
```

`.git/index` 파일을 그대로 해시하면 안 된다. **읽기 명령인 `git status` 도 파일 시각이 낡았으면 인덱스를 새로 쓴다.** 내용이 그대로인데 지문이 달라져 멀쩡한 판정을 버리게 된다. `.git/refs` 폴더만 봐도 안 된다. `git pack-refs` 를 거친 ref 는 `.git/packed-refs` 파일 하나로 옮겨 가기 때문이다.

git 2.54.0 에서 확인한 결과는 이렇다.

| 두 지문 사이에 한 일 | 지문 |
|---|---|
| `touch` 뒤 `git status`, `git pack-refs --all` | 같다 |
| 파일 실행 권한만 변경, 심볼릭 링크 추가 | 같다 (이 예시가 못 잡는 변경) |
| 파일 내용, 인덱스, 설정, 훅, 속성 변경 | 다르다 |
| loose ref 추가, packed ref 삭제, `packed-refs` 의 해시 수정 | 다르다 |

**바꿨다가 되돌리면 값이 같다.** 지문은 리뷰가 끝난 시점의 차이만 잡고, 실행 자체를 막지도 못한다.

### 받아들인 한계, 반박한 지적

모든 지적을 코드로 막지는 않았다.

`errors="replace"`(디코딩할 수 없는 바이트를 � 로 바꿈)에 대한 지적은 **수용 한계**로 판정했다. 소스의 인코딩 문제는 게이트 1(테스트)에서 드러난다고 보았다.

"프로젝트 위협 모델이 세션에 이미 같은 권한을 준다"는 이유로 반박 처리한 후보도 있다. 세션이 이미 가진 권한이라면, 리뷰어 쪽에서만 막아도 공격자가 할 수 있는 일은 줄지 않는다는 판단이다. 이렇게 정리한 뒤 승인을 받았다.

## 정리

- 리뷰받는 쪽이 쓸 수 있는 파일을 리뷰 도구가 설정으로 읽으면, 리뷰 결과도 그 쪽이 조종할 수 있다. `.git/config` 가 그런 파일이었다.
- 드라이버 이름은 저장소가 정하므로 환경변수로 키를 하나씩 덮어쓰는 방식은 빠지는 것이 생긴다. 검사할 입력을 신뢰할 수 있는 쪽에서 만들어 넘기되, 작업 트리가 아니라 커밋끼리 비교한다. `--no-ext-diff --no-textconv` 는 실행만 막으므로, 내용을 숨기는 속성·replace·서브모듈 설정도 함께 무시하게 한다.
- 샌드박스를 쓸 수 없는 환경이라면, 리뷰 전후 저장소 지문을 비교해 상태가 달라진 리뷰의 판정을 버리는 사후 검출이 보완책이 됐다.
- 막지 않기로 한 지적에는 근거를 남겼다. 다른 게이트에서 드러나는지, 이미 위협 모델 안에 있는 권한인지가 그 근거다.