---
title:  "Jekyll 피드에 빈 Index 항목이 섞이는 원인과 해결"
subtitle: "목록 페이지에 date 가 없으면 빌드 시각이 들어가 피드 맨 위로 올라온다. 날짜를 채우고 draft 로 표시해 피드에서 뺀다"
description: "목록 페이지에 date 가 없으면 빌드 시각이 들어가 피드 맨 위로 올라온다. 날짜를 채우고 draft 로 표시해 피드에서 뺀다"

categories:
  - Develop

date: 2026-11-04
last_modified_at: 2026-12-30
---
## 한 줄로

Jekyll 컬렉션에 목록용 `index.md` 가 섞여 있고 그 파일에 `date` 가 없으면, jekyll-feed 가 만드는 피드(RSS 와 비슷한 Atom 형식) 맨 위에 제목이 "Index" 인 항목이 올라온다. **목록 페이지에 `date` 를 넣고 `draft: true` 를 붙이면 피드에서 빠지고, HTML 페이지는 그대로 나온다.**

이 블로그에서는 피드 50건 중 32건이 이런 항목이었다.

## 증상: 피드에 글 대신 "Index" 가 나온다

글을 `_posts` 가 아니라 컬렉션에 두고, 카테고리마다 목록용 `index.md` 를 둔 구조에서 생긴다. jekyll-feed 는 기본으로 `_posts` 만 싣는다. 그래서 `_config.yml` 에서 **컬렉션을 피드에 넣은 사이트만 해당한다.** 이 블로그의 설정은 이렇다.

```yaml
feed:
  posts_limit: 50          # 기본값은 10
  collections:
    pages:                 # 컬렉션 이름
      path: "/posts.xml"   # 지정하지 않으면 /feed/pages.xml
```

컬렉션 피드의 경로는 기본 피드와 따로 나온다. `/feed.xml` 에는 `_posts` 만 있으므로, 아래 증상은 컬렉션 쪽 파일에서 찾는다. 생성된 피드를 열면 이렇게 보인다.

```xml
<title type="html">Index</title>
<published>빌드한 시각</published>
```

제목이 없는 파일이라 파일명에서 만든 "Index" 가 제목이 된다. 날짜는 빌드할 때마다 바뀐다.

## 원인: 컬렉션 문서의 날짜 기본값이 빌드 시각이다

두 동작이 겹친다.

- Jekyll 은 `date` 가 없는 컬렉션 문서에 빌드 시각을 쓴다 ([document.rb](https://github.com/jekyll/jekyll/blob/master/lib/jekyll/document.rb) 의 `fallback_date`)
- jekyll-feed 는 날짜 역순으로 정렬해 `posts_limit` 개까지만 싣는다 ([feed.xml 템플릿](https://github.com/jekyll/jekyll-feed/blob/master/lib/jekyll-feed/feed.xml))

그래서 목록 페이지가 항상 가장 최신 글이 되고, 실제 글을 피드 밖으로 밀어낸다.

나는 사이트맵을 고치다가 이 문제를 만들었다. 처음에는 `_config.yml` 의 `defaults` 에 고정 날짜가 있어서 목록 페이지 약 30개의 수정일이 전부 2025-05-27 로 나갔다. 그 기본값을 지우자 사이트맵 날짜는 풀렸지만, 이번에는 목록 페이지가 빌드 시각을 받아 피드를 덮었다.

## 해결: 날짜를 채우고 draft 로 표시한다

목록이 몇 개뿐이면 front matter 두 줄로 끝난다.

```yaml
---
date: 2026-01-02   # 그 목록에서 가장 최근 글의 날짜
draft: true
---
```

jekyll-feed 템플릿에는 `post.draft != true` 인 문서만 남기는 조건이 있다. `show_drafts` 를 켜고 빌드하면 이 조건을 건너뛰므로 배포 빌드에서는 켜지 않는다. 컬렉션 문서의 `draft: true` 는 페이지 출력을 막지 않는다. 빌드하면 피드에서만 빠지고 HTML 과 사이트맵에는 남는다.

목록이 많으면 플러그인이 날짜를 채우게 한다. 이 블로그가 쓰는 `_plugins/category_lastmod.rb` 를 줄인 형태다.

```ruby
Jekyll::Hooks.register :site, :post_read do |site|
  docs = site.collections["pages"]&.docs || []   # "pages" 는 컬렉션 이름
  indexes, posts = docs.partition { |d| File.basename(d.relative_path) == "index.md" }

  indexes.each do |idx|
    idx.data["draft"] = true
    dir = File.dirname(idx.relative_path) + "/"
    latest = posts.select { |p| p.relative_path.start_with?(dir) }
                  .map { |p| p.data["last_modified_at"] || p.data["date"] }
                  .compact
                  .map { |v| v.is_a?(String) ? Jekyll::Utils.parse_date(v) : v.to_time }
                  .max
    next unless latest
    idx.data["date"] = latest
    idx.data["last_modified_at"] = latest
  end
end
```

`last_modified_at` 도 같이 채우는 이유는 사이트맵 때문이다. [jekyll-sitemap](https://github.com/jekyll/jekyll-sitemap#readme) 은 이 값을 `<lastmod>` 로 쓰고, 없으면 글의 `date` 를 쓴다. 목록 페이지는 그 아래에 글이 생기거나 고쳐질 때 바뀌므로, 가장 최근 글의 날짜가 실제 수정일에 가깝다.

[GitHub Pages 는 지원하지 않는 플러그인이 있는 사이트를 빌드하지 못한다](https://docs.github.com/en/pages/setting-up-a-github-pages-site-with-jekyll/about-github-pages-and-jekyll). 직접 만든 플러그인을 쓰려면 사이트를 따로 빌드해 결과물을 올린다.

## 같이 고친 것: `</wbr>` 이 붙는 문제

`<wbr>`(줄을 바꿔도 되는 자리를 알리는 태그)은 [닫는 태그를 쓰면 안 되는 요소](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/wbr)다. 그런데 빌드 결과에 `<wbr></wbr>` 이 있었다.

원인은 jekyll-loading-lazy 였다. 이 플러그인은 이미지나 iframe 이 있는 페이지를 [`Nokogiri.HTML` 로 다시 쓰는데](https://github.com/gildesmarais/jekyll-loading-lazy/blob/master/lib/jekyll-loading-lazy.rb), 그 과정에서 닫는 태그가 붙는다. 플러그인보다 늦게 도는 훅으로 지웠다.

```ruby
Jekyll::Hooks.register [:pages, :documents], :post_render, priority: :low do |doc|
  doc.output = doc.output.gsub(%r{</wbr>\n?}, "") if doc.output&.include?("</wbr>")
end
```

## 남는 교훈

**날짜 기본값을 지우면 그 날짜를 읽던 모든 출력물이 바뀐다.**

- Jekyll 에서 `date` 는 사이트맵, 피드, 글 목록 정렬에 함께 쓰인다
- 기본값을 바꾼 뒤에는 HTML 만 보지 말고 `sitemap.xml` 과 피드 파일도 연다

피드는 아래 한 줄로 확인한다. `posts.xml` 은 이 블로그의 경로이니, `path` 를 지정하지 않았다면 `_site/feed/<컬렉션 이름>.xml` 을 넣는다. 출력이 있으면 목록 페이지가 섞인 것이고, 없으면 정상이다.

```bash
grep -F '<title type="html">Index</title>' _site/posts.xml
```
