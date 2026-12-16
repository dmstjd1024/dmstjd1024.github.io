#!/usr/bin/env python3
"""글의 프론트매터를 검사한다. 하나라도 걸리면 종료 코드 1 로 빌드를 세운다.

왜 있나 — `description` 이 빠지면 jekyll-seo-tag 가 본문 첫 덩어리를 가져가,
검색 결과 설명이 `"한 줄로"` 같은 H2 토막이 된다. 눈에 띄지 않아 오래 간다
(실측 2026-10: 122편이 그 상태였다).

규칙 문서와 체크리스트로 두 번 막아 봤지만 재발했다 — 규칙 추가 13시간 뒤에
쓴 글이 또 비어 있었다. 사람이 기억해야 하는 검사는 언젠가 빠진다.

검사 대상은 `_pages/` 의 글이다. `index.md` 는 카테고리 목록 페이지라
프론트매터에 title 도 없고 description 도 필요 없으므로 제외한다.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = ROOT / "_pages"
TAGS_YML = ROOT / "_data" / "tags.yml"
MIN_TAGS, MAX_TAGS = 0, 5  # 맞는 어휘가 없는 기초·개요 글은 태그 없이 둔다(2026-12-16 결정)

# description 이 이 값이면 본문 H2 가 새어 들어온 것으로 본다.
# 실제로 스니펫에 나갔던 값들이다.
LEAKED = {"한 줄로", "문제의 코드", "결론부터", "정리"}


def front_matter(text):
    """--- 로 감싼 첫 덩어리를 돌려준다. 없으면 None."""
    m = re.match(r"^---\n(.*?)\n---", text, re.S)
    return m.group(1) if m else None


def field(fm, key):
    m = re.search(rf"^{key}:\s*(.+)$", fm, re.M)
    return m.group(1).strip().strip("\"'") if m else None


def load_vocab(path):
    """_data/tags.yml 의 `tags: [a, b]` 줄에서 태그 이름을 모은다. (yaml 모듈 없이 읽는다)

    shortcut: 태그 이름에 쉼표가 없다고 본다 — 쉼표가 든 이름이 생기면 yaml 파서로 바꾼다.
    """
    vocab = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^\s*tags:\s*\[(.*)\]\s*$", line)
        if m:
            vocab.update(t.strip().strip("\"'") for t in m.group(1).split(",") if t.strip())
    return vocab


def tags_of(fm):
    """프론트매터의 tags 를 블록(- A)·인라인([A, B]) 두 형식 모두 읽는다."""
    m = re.search(r"^tags:[ \t]*\[(.*)\][ \t]*$", fm, re.M)
    if m:
        items = m.group(1).split(",")
    else:
        m = re.search(r"^tags:[ \t]*\n((?:[ \t]*-[ \t]*.+(?:\n|$))+)", fm, re.M)
        if not m:
            return []
        items = [re.sub(r"^[ \t]*-[ \t]*", "", ln) for ln in m.group(1).splitlines()]
    return [t.strip().strip("\"'") for t in items if t.strip()]


def bad_tags_key(fm):
    """`tags: 값`(대괄호 없는 한 줄)이나 단수 키 `tag:` 면 True. Jekyll 은 한 줄 값을 공백으로 쪼갠다."""
    if re.search(r"^tag:", fm, re.M):
        return True
    m = re.search(r"^tags:[ \t]*(\S.*)$", fm, re.M)
    return bool(m and not m.group(1).startswith("["))


def selfcheck():
    assert tags_of("tags:\n  - A\n  - B\ndate: x") == ["A", "B"]
    assert tags_of("tags:\n- A\n- B") == ["A", "B"]
    assert tags_of("tags: [A, B]") == ["A", "B"]
    assert tags_of("title: t") == []
    assert bad_tags_key("tags: Redis") and bad_tags_key("tag: Redis")
    assert not bad_tags_key("tags: [A]") and not bad_tags_key("tags:\n  - A") and not bad_tags_key("tags:\ndate: x")
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        t = pathlib.Path(d) / "tags.yml"
        t.write_text(
            "tags:\n- group: 데이터\n  tags: [Java, Python, TypeScript]\n"
            "- group: 핵심 기술\n  tags: [PostgreSQL, MySQL, Redis, CI/CD, N+1, 타임아웃·재시도]\n",
            encoding="utf-8",
        )
        got = load_vocab(t)
    assert got == {"Java", "Python", "TypeScript", "PostgreSQL", "MySQL", "Redis", "CI/CD", "N+1", "타임아웃·재시도"}, got
    assert "CI/CD" in load_vocab(TAGS_YML), "실제 어휘 파일을 못 읽었다"
    print("selfcheck ok")
    return 0


def main():
    if sys.argv[1:] == ["--selfcheck"]:
        return selfcheck()
    vocab = load_vocab(TAGS_YML)
    problems = []
    checked = 0

    for path in sorted(PAGES.rglob("*.md")):
        if path.name == "index.md":
            continue

        rel = path.relative_to(ROOT)
        fm = front_matter(path.read_text(encoding="utf-8", errors="replace"))
        if fm is None:
            problems.append((rel, "프론트매터(--- 블록)가 없다"))
            continue

        checked += 1
        desc = field(fm, "description")

        if not desc:
            problems.append((rel, "description 이 없다 — subtitle 과 같은 값을 넣는다"))
        elif desc in LEAKED:
            problems.append((rel, f'description 이 본문 H2 토막이다 — "{desc}"'))

        if not field(fm, "title"):
            problems.append((rel, "title 이 없다"))

        tags = tags_of(fm)
        if bad_tags_key(fm):
            problems.append((rel, "tags 는 목록으로 쓴다 — 한 줄 값은 Jekyll 이 공백으로 쪼갠다"))
        for tag in sorted({t for t in tags if tags.count(t) > 1}):
            problems.append((rel, f'태그 "{tag}" 가 두 번 들어 있다'))
        if not MIN_TAGS <= len(tags) <= MAX_TAGS:
            problems.append((rel, f"태그가 {len(tags)}개다 — {MIN_TAGS}~{MAX_TAGS}개"))
        for tag in tags:
            if tag not in vocab:
                problems.append((rel, f'태그 "{tag}" 가 어휘에 없다'))

    if problems:
        print(f"프론트매터 검사: {len(problems)}건 걸림 (글 {checked}편 검사)\n", file=sys.stderr)
        for rel, why in problems:
            print(f"  {rel}\n      {why}", file=sys.stderr)
        print(
            "\n규칙은 .claude/skills/blog-post/references/frontmatter.md 에 있다.",
            file=sys.stderr,
        )
        return 1

    print(f"프론트매터 검사: 글 {checked}편 이상 없음")
    return 0


if __name__ == "__main__":
    sys.exit(main())
