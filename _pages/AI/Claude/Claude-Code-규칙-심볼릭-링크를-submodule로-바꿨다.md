---
title:  "여러 레포에서 Claude Code 규칙 공유하기: .claude/rules와 submodule"
subtitle: "공통 규칙 레포를 .claude/rules 아래에 submodule로 넣는다. 시험에서 @ import는 안쪽 레포에서 읽히지 않았고 .claude/rules는 바깥·안쪽 모두에서 읽혔다"
description: "공통 규칙 레포를 .claude/rules 아래에 submodule로 넣는다. 시험에서 @ import는 안쪽 레포에서 읽히지 않았고 .claude/rules는 바깥·안쪽 모두에서 읽혔다"

categories:
  - AI
tags:
  - CLAUDE.md
  - Claude Code
  - 설정 동기화

date: 2026-11-06
last_modified_at: 2026-12-29
redirect_from:
  - /AI/Claude/CLAUDEmd-공유용-PR-6개를-닫고-심볼릭-링크로-바꿨다.html
---
## 결론부터

여러 레포가 같은 Claude Code 규칙을 써야 하면, 규칙만 담은 레포를 따로 만들고 각 레포의 `.claude/rules/` 아래에 submodule(저장소 안의 폴더가 다른 저장소의 특정 커밋을 가리키게 하는 Git 기능)로 넣는다.

```bash
# 예시: 규칙 레포를 .claude/rules/shared 로 추가한다
git submodule add <규칙 레포 URL> .claude/rules/shared
git commit -m "Add shared Claude rules"
```

`.claude/rules/` 는 하위 폴더까지 `.md` 파일을 찾아 읽으므로 `CLAUDE.md` 에 불러오기 문장을 적지 않아도 된다([공식 문서](https://code.claude.com/docs/en/memory#organize-rules-with-claude/rules/)). 나는 심볼릭 링크를 하루 쓰다가 이 구조로 바꿨다.

**대가는 규칙을 고칠 때마다 규칙을 쓰는 레포마다 submodule 을 갱신해 커밋해야 한다는 것이다.**

## 문제: 규칙을 고칠 때마다 레포 여섯 곳에 병합했다

회사 프로젝트의 레포 6개가 같은 `CLAUDE.md` 를 써야 했다. 규칙을 고칠 때마다 여섯 곳에 각각 병합해야 했다.

레포는 두 겹이다. 서비스별 최상위 레포가 있고, 그 안에 백엔드·프런트엔드 레포를 따로 clone 한다. 이 글에서는 앞의 것을 바깥 레포, 뒤의 것을 안쪽 레포라고 부른다. 세션을 안쪽 레포에서 열어도 공통 규칙이 읽혀야 했다.

## 안쪽 레포에서 @ import 는 읽히지 않았다

규칙 파일에 표식 문자열을 넣고, 바깥과 안쪽 폴더에서 그 문자열이 읽히는지 시험했다.

| 방식 | 결과 |
|---|---|
| `.claude/rules/` | 바깥·안쪽 폴더 모두에서 읽혔다 |
| `CLAUDE.md` 의 `@` import | 안쪽 폴더에서 읽히지 않았다 |

앞서 `claude -p` 로 따로 시험했을 때도 `@` import 는 두 가지가 걸렸다.

- 프로젝트 밖 파일은 승인 없이 읽히지 않았다
- 불러올 파일이 없어도 오류가 나지 않았다

공식 문서도 작업 폴더 밖을 가리키는 import 를 외부 import 로 다룬다. 대화형 터미널 세션을 처음 열 때 승인을 묻고, 거절하면 계속 꺼진 채로 남는다([Import additional files](https://code.claude.com/docs/en/memory#import-additional-files)). 안쪽 폴더에서 읽히지 않은 원인이 이것인지는 따로 나눠 시험하지 않았다.

**파일이 없어도, 승인이 없어도 조용히 넘어가므로 규칙이 읽혔는지는 직접 확인해야 한다.** 규칙에만 적힌 값을 세션에 물어보면 된다. 나는 실제 백엔드·프런트엔드 레포 안에서 세션을 열어, 규칙에 적힌 채널 ID 를 답하는지 봤다.

## 다른 공유 방법을 쓰지 않은 이유

| 방법 | 걸린 점 |
|---|---|
| 레포마다 복사 | 고칠 때마다 전부 병합해야 한다 |
| 심볼릭 링크 | 두 레포를 나란히 clone 해야 링크가 맞는다 |
| PC 절대경로를 커밋 | 다른 사람 PC 에서 깨진다 |
| PC 전체에서 규칙 파일을 검색 | 엉뚱한 사본에 연결될 수 있다 |

`.claude/rules/` 는 심볼릭 링크도 지원한다. 다만 링크가 작업 폴더 밖을 가리키면 외부 import 처럼 승인해야 읽힌다([문서](https://code.claude.com/docs/en/memory#share-rules-across-projects-with-symlinks)). 혼자 한 PC 에서 쓰는 규칙이라면 링크나 `~/.claude/rules/` 가 submodule 보다 간단하다.

## 최종 구조

```text
<서비스>/                       바깥 레포
├── CLAUDE.md                   서비스별 구조만 적는다
├── .claude/rules/shared/       submodule → 공통 규칙 레포
├── <서비스>-backend/           안쪽 레포
└── <서비스>-frontend/          안쪽 레포
```

submodule 은 바깥 레포에만 뒀다. 안쪽 레포만 단독으로 clone 하면 규칙이 없다. 이 점은 감수하기로 하고 README 에 적었다.

## 받는 사람과 고치는 사람이 할 일

처음 받는 사람은 submodule 까지 함께 받아야 한다. 그냥 clone 하면 규칙 폴더가 비어 있다.

```bash
git clone --recurse-submodules <바깥 레포 URL>
cd <바깥 레포 폴더>
# 이미 clone 했다면 레포 폴더 안에서
git submodule update --init
# 이후 pull 할 때 submodule 도 따라오게 한다 (clone 마다 한 번)
git config submodule.recurse true
```

규칙 레포를 고친 뒤에는 바깥 레포마다 가리키는 커밋을 올린다.

```bash
git submodule update --remote .claude/rules/shared
git add .claude/rules/shared
git commit -m "Update shared Claude rules"
```

`--remote` 는 기록된 커밋 대신 원격 브랜치의 최신 커밋을 받는다([git submodule 문서](https://git-scm.com/docs/git-submodule)). 이 커밋을 빠뜨린 레포는 옛 규칙을 계속 본다.

## 남는 교훈

**규칙을 공유하는 방법은 저장 위치가 아니라, 실제로 작업하는 폴더에서 읽히는지로 고른다.**

- 여러 사람이 여러 레포에서 쓴다 → `.claude/rules/` 와 submodule
- 한 PC 에서 나만 쓴다 → `~/.claude/rules/`
- 규칙을 옮긴 뒤에는 작업 폴더에서 새 세션을 열고, 규칙에만 있는 값을 물어 확인한다
- `paths` 를 지정하지 않은 규칙은 매 세션 읽힌다. 파일을 나누는 것만으로는 읽는 양이 줄지 않는다([관련 글](/AI/Claude/CLAUDEmd-는-로-옮겨도-읽는-양이-그대로다.html))
