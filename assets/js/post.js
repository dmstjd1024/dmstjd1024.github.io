// ---------------------------------------------------------------------------
// 글 페이지 전용: 가로 스크롤 영역 접근, 목차 생성, 읽은 정도 막대, 댓글 지연 로드.
// ---------------------------------------------------------------------------
(function () {
  'use strict';

  var body = document.getElementById('post-body');

  // --- 가로 스크롤 영역에 키보드로 닿게 ----------------------------------
  // 코드 블록과 표는 넘치면 자기 안에서 가로로 스크롤한다(post.scss). 마우스가
  // 없으면 그 안으로 들어갈 방법이 없어, 넘치는 것에만 tab 으로 닿게 한다.
  // 포커스를 받는 요소는 이름이 있어야 낭독기가 "무엇이 포커스를 받았는지" 알려 준다.
  // pre 는 역할이 없어(generic) 이름을 못 가지므로 group 을 준다. 표는 이미 table 역할이다.
  if (body) {
    var markScrollable = function () {
      Array.prototype.forEach.call(body.querySelectorAll('pre, table'), function (el) {
        var isPre = el.tagName === 'PRE';
        if (el.scrollWidth > el.clientWidth) {
          el.setAttribute('tabindex', '0');
          el.setAttribute('aria-label', isPre ? '가로로 스크롤되는 코드' : '가로로 스크롤되는 표');
          if (isPre) el.setAttribute('role', 'group');
        } else {
          el.removeAttribute('tabindex');
          el.removeAttribute('aria-label');
          if (isPre) el.removeAttribute('role');
        }
      });
    };
    markScrollable();
    window.addEventListener('resize', markScrollable);
    // 웹폰트가 늦게 들어오면 글자 폭이 달라져 넘침 여부가 바뀐다
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(markScrollable);
  }

  // --- 목차 ---------------------------------------------------------------
  // 본문의 h2/h3 를 훑어 목차를 만든다. 같은 목록을 두 자리에 채운다 — 900px 이상은 왼쪽 메뉴 안(#rail-toc),
  // 그 미만은 본문 위 접힘(#toc). 어느 쪽이 보일지는 CSS 가 폭으로 정하고(display:none) 여기서는 둘 다 채운다.
  // 제목이 2개도 안 되면 목차가 의미 없으므로 두 자리 모두 hidden 인 채로 둔다(통째로 없는 것과 같다).
  var toc = document.getElementById('toc');
  var railToc = document.getElementById('rail-toc');
  if (body && toc) {
    var heads = body.querySelectorAll('h2, h3');
    if (heads.length >= 2) {
      var lists = [toc.querySelector('.toc__list')];
      if (railToc) lists.push(railToc.querySelector('.rail__toc-list'));
      var items = [];

      Array.prototype.forEach.call(heads, function (h, i) {
        // 마크다운이 id 를 안 붙였으면 여기서 붙인다 — 앵커 링크에 필요하다.
        if (!h.id) h.id = 'h-' + i;

        var lis = lists.map(function (list) {
          var li = document.createElement('li');
          if (h.tagName === 'H3') li.className = 'toc__sub';

          var a = document.createElement('a');
          a.href = '#' + h.id;
          a.textContent = h.textContent;
          li.appendChild(a);
          list.appendChild(li);
          return li;
        });

        items.push({ head: h, lis: lis });
      });

      var h2s = Array.prototype.filter.call(heads, function (h) { return h.tagName === 'H2'; }).length;
      toc.querySelector('.toc__sum').textContent = '목차 · ' + h2s + '개 절';
      toc.hidden = false;
      if (railToc) railToc.hidden = false;

      // 본문 위 목차(900px 미만)는 접어 둔다. 900px 이상에서는 display:none 이라 열려 있든 닫혀 있든 보이지 않는다.
      toc.querySelector('details').open = false;

      // 화면에 보이는 제목을 목차에서 강조한다.
      // 스크롤 이벤트마다 계산하면 버벅이므로 IntersectionObserver 를 쓴다.
      // 머리글 카드가 화면 위 5.5rem(--nav-h)을 가리므로 그 아래 80px 부터를 "보이는 곳" 으로 본다.
      var visible = new Set();
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) visible.add(en.target);
          else visible.delete(en.target);
        });

        var active = null;
        for (var i = 0; i < items.length; i++) {
          if (visible.has(items[i].head)) { active = items[i]; break; }
        }
        items.forEach(function (it) {
          it.lis.forEach(function (li) { li.classList.toggle('is-active', it === active); });
        });
      }, { rootMargin: '-100px 0px -70% 0px' });

      items.forEach(function (it) { io.observe(it.head); });
    }
  }

  // --- 읽은 정도 막대 -----------------------------------------------------
  // 글이 끝나는 곳(댓글 자리 시작)에서 100% 가 된다. 문서 끝으로 재면 댓글(giscus)이 붙어 문서가
  // 길어질 때 막대가 줄어든다. 너비 대신 scaleX 로 늘려 스크롤마다 레이아웃을 건드리지 않는다.
  var bar = document.querySelector('.read-progress');
  var end = document.getElementById('comments');
  if (bar && end) {
    var queued = false;
    var paint = function () {
      queued = false;
      var span = end.getBoundingClientRect().top + window.scrollY - window.innerHeight;
      var p = span > 0 ? Math.min(1, Math.max(0, window.scrollY / span)) : 0;
      bar.style.transform = 'scaleX(' + p + ')';
    };
    var schedule = function () {
      if (!queued) { queued = true; requestAnimationFrame(paint); }
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    paint();
  }

  // --- 댓글 --------------------------------------------------------------
  // giscus 는 iframe 이라 무겁다. 처음부터 붙이면 글보다 먼저 네트워크를
  // 잡아먹으므로, 댓글 자리가 화면에 가까워질 때 붙인다.
  var box = document.getElementById('comments');
  if (box) {
    var meta = function (n) {
      var el = document.querySelector('meta[name="' + n + '"]');
      return el ? el.content : '';
    };

    var mount = function () {
      if (box.dataset.loaded) return;
      box.dataset.loaded = '1';

      var s = document.createElement('script');
      s.src = 'https://giscus.app/client.js';
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.setAttribute('data-repo', meta('giscus_repo'));
      s.setAttribute('data-repo-id', meta('giscus_repoId'));
      s.setAttribute('data-category', meta('giscus_category'));
      s.setAttribute('data-category-id', meta('giscus_categoryId'));
      s.setAttribute('data-mapping', 'pathname');
      s.setAttribute('data-reactions-enabled', '1');
      s.setAttribute('data-emit-metadata', '0');
      s.setAttribute('data-input-position', 'bottom');
      s.setAttribute('data-lang', 'ko');
      s.setAttribute('data-loading', 'lazy');
      s.setAttribute('data-theme',
        document.body.classList.contains('dark-theme') ? 'dark' : 'light');
      box.appendChild(s);
    };

    var io2 = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { io2.disconnect(); mount(); }
    }, { rootMargin: '300px' });
    io2.observe(box);

    // 댓글 iframe 은 붙은 뒤에 높이를 몇 번 바꾼다(giscus 가 메시지로 알린다).
    // 그 아래 바닥글에 키보드 포커스가 있으면 늘어난 만큼 화면 밖으로 밀려나므로
    // 다시 보이게 한다. 늘기 전에도 화면 밖이었던 포커스(읽으려고 스크롤해 둔 경우)는
    // 건드리지 않는다 — 건드리면 읽던 자리에서 끌려간다.
    // giscus 의 높이 조절도 같은 메시지를 받아 처리하므로 한 프레임 뒤에 잰다.
    var frameH = 0;
    window.addEventListener('message', function (e) {
      if (e.origin !== 'https://giscus.app') return;
      requestAnimationFrame(function () {
        var f = box.querySelector('iframe.giscus-frame');
        if (!f) return;
        var grew = f.offsetHeight - frameH;
        frameH = f.offsetHeight;
        var a = document.activeElement;
        if (grew <= 0 || !a || box.contains(a) || !a.matches(':focus-visible')) return;
        if (!(box.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
        var r = a.getBoundingClientRect();
        if (r.bottom > window.innerHeight && r.top - grew < window.innerHeight) {
          a.scrollIntoView({ block: 'nearest' });
        }
      });
    });

    // 테마를 바꾸면 iframe 안쪽도 따라 바꿔준다.
    var themeBtn = document.getElementById('btn-theme');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        var frame = box.querySelector('iframe.giscus-frame');
        if (!frame) return;
        var t = document.body.classList.contains('dark-theme') ? 'dark' : 'light';
        frame.contentWindow.postMessage(
          { giscus: { setConfig: { theme: t } } }, 'https://giscus.app');
      });
    }
  }
})();
