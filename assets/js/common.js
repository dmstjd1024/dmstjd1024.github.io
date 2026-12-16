// ---------------------------------------------------------------------------
// 모든 페이지에서 도는 스크립트: 테마 전환, 카테고리 드롭다운, 좁은 화면의 서랍 메뉴.
//
// 테마의 첫 적용은 여기가 아니라 <body> 안의 인라인 스크립트가 한다.
// 이 파일은 defer 라 화면이 그려진 뒤에 도는데, 그때 테마를 켜면
// 흰 화면이 한 번 번쩍인 뒤 어두워진다(FOUC).
// ---------------------------------------------------------------------------
(function () {
  'use strict';

  // --- 테마 ---------------------------------------------------------------
  var themeBtn = document.getElementById('btn-theme');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var dark = document.body.classList.toggle('dark-theme');
      try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {}
    });
  }

  // 주소의 #id 가 접힌 <details> 를 가리키면 펼친다 — 브라우저는 닫힌 details 안으로 열어 주지 않는다(홈의 프로젝트 접힘).
  // 링크를 누를 때도 따로 본다: 이미 그 주소에 있으면 hashchange 가 안 오는데 접은 뒤 다시 누를 수 있어서다.
  var openTarget = function (hash) {
    var el;
    try { el = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1))); } catch (e) { return; }
    if (el && el.tagName === 'DETAILS' && !el.open) { el.open = true; el.scrollIntoView(); }
  };
  openTarget(location.hash);
  window.addEventListener('hashchange', function () { openTarget(location.hash); });
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (a) openTarget(a.hash);
  });

  var header = document.querySelector('.header');
  var menuBtn = document.getElementById('btn-menu');
  var menu = document.getElementById('site-menu');
  var catBtn = document.getElementById('btn-cat');
  var scrim = document.querySelector('.header__scrim');
  var search = document.getElementById('search');
  if (!header || !menu) return;

  // 서랍 폭 경계. header.scss 의 $bp-drawer(900px) 미만과 같다.
  var narrow = window.matchMedia('(max-width:899px)');
  var isOpen = function () { return header.classList.contains('is-open'); };
  var catOpen = function () { return !!catBtn && catBtn.getAttribute('aria-expanded') === 'true'; };
  var modified = function (e) { return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey; };

  // --- 카테고리 드롭다운 ---------------------------------------------------
  //
  // 넓은 화면에서는 상단바 아래로 열리는 패널, 좁은 화면에서는 서랍 안에서 펼쳐지는 접이식이다.
  // 열고 닫는 것은 버튼의 aria-expanded 하나뿐이고 보이고 숨기는 것은 CSS 가 한다.
  var setCat = function (open) {
    if (catBtn) catBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  if (catBtn) {
    catBtn.addEventListener('click', function () { setCat(!catOpen()); });

    // 바깥을 누르면 닫는다(서랍 안 접이식은 서랍이 맡는다)
    document.addEventListener('click', function (e) {
      if (!narrow.matches && catOpen() && !catBtn.parentNode.contains(e.target)) setCat(false);
    });

    // Tab 으로 패널을 벗어나도 닫는다. relatedTarget 이 없으면(창 전환 등) 두고 본다
    catBtn.parentNode.addEventListener('focusout', function (e) {
      if (!narrow.matches && catOpen() && e.relatedTarget && !catBtn.parentNode.contains(e.relatedTarget)) setCat(false);
    });
  }

  // --- 서랍(좁은 화면) -----------------------------------------------------
  //
  // 왼쪽에서 밀려 들어오는 세로 메뉴. 열려 있는 동안에는 뒤쪽 본문이 같이 스크롤되지 않도록 <body> 를 잠근다.
  if (menuBtn) {
    // 서랍 안에서 지금 눌러 갈 수 있는 항목. 접힌 패널은 display:none 이라 빠진다.
    // 접기 버튼도 넣는다 — 링크만 세면 "카테고리" 버튼을 건너뛴다.
    var drawerItems = function () {
      return Array.prototype.slice.call(
        menu.querySelectorAll('a[href], button:not([disabled])')
      ).filter(function (el) {
        return el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
      });
    };

    // 열린 서랍은 막으로 나머지를 덮는 모달이다. 뒤쪽(본문·바닥글·상단바의 로고·검색·테마)을
    // inert 로 막아 화면 낭독기의 가상 커서도 서랍 밖으로 나가지 않게 한다.
    // 메뉴 버튼은 남긴다 — Esc 가 없는 터치 화면 낭독기에는 이름 있는 유일한 닫기다(0c11074).
    // 검색 대화상자는 서랍 위에 뜰 수 있으므로 뺀다.
    var behind = function () {
      var out = Array.prototype.filter.call(document.body.children, function (el) {
        return !el.contains(header) && el.id !== 'search' && el.tagName !== 'SCRIPT';
      });
      return out.concat(Array.prototype.slice.call(
        header.querySelectorAll('.header__brand, .header__tools > :not(#btn-menu)')));
    };

    // 서랍이 닫혀 있는 동안 메뉴 전체를 inert 로 둔다. visibility:hidden 이 Tab 은 막지만,
    // 연출이 도는 .25s 동안은 아직 보이므로 그 사이 Shift+Tab 이 사라질 링크로 들어갈 수 있다(fe70774).
    // 넓은 화면에서는 메뉴가 상단바 자체이므로 풀어 둔다.
    var syncInert = function () { menu.inert = narrow.matches && !isOpen(); };

    var setMenu = function (open) {
      header.classList.toggle('is-open', open);
      behind().forEach(function (el) { el.inert = open; });
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.classList.toggle('nav-locked', open);

      // 열린 동안 메뉴 버튼은 막 아래에 깔리므로 포커스를 서랍 첫 항목으로 옮기고,
      // 닫을 때 서랍 안에 있던 포커스는 메뉴 버튼으로 돌려준다.
      // 닫을 때는 inert 를 걸기 전에 옮긴다 — 포커스가 든 채 inert 가 걸리면 브라우저가 body 로 떨군다.
      if (open) {
        syncInert();
        var items = drawerItems();
        if (items.length) items[0].focus();
      } else {
        setCat(false);
        if (menu.contains(document.activeElement)) {
          menuBtn.focus({ preventScroll: true });   // 상단바(scroll-padding 영역) 버튼이라 그냥 주면 페이지가 튄다
        }
        syncInert();
      }

      // 막은 닫힐 때 서서히 사라져야 하므로 전환이 끝난 뒤에 감춘다.
      if (!scrim) return;
      if (open) {
        scrim.hidden = false;
      } else {
        window.setTimeout(function () {
          if (!isOpen()) scrim.hidden = true;
        }, 250);
      }
    };

    menuBtn.addEventListener('click', function () { setMenu(!isOpen()); });
    if (scrim) scrim.addEventListener('click', function () { setMenu(false); });

    // 서랍에서 링크를 고르면 이동하면서 닫는다. 새 탭으로 여는 클릭(⌘·Ctrl·Shift)은 이 페이지에
    // 머무르므로 건드리지 않는다 — 누른 링크의 포커스를 잃지 않게(8a3c63e)
    header.addEventListener('click', function (e) {
      if (!modified(e) && e.target.closest('.header__menu a')) {
        if (isOpen()) setMenu(false); else if (!narrow.matches) setCat(false);
      }
    });

    document.addEventListener('keydown', function (e) {
      // 검색 대화상자가 떠 있으면 키 처리는 검색 쪽에 맡긴다. 서랍 위 검색의 Esc 는 검색만 닫는다(a42c525)
      if (search && !search.hidden) return;

      if (e.key === 'Escape') {
        if (isOpen()) {
          setMenu(false);
          menuBtn.focus({ preventScroll: true });   // 닫은 뒤 돌아갈 자리를 잃지 않게
        } else if (catOpen() && !narrow.matches) {
          setCat(false);
          catBtn.focus({ preventScroll: true });
        }
        return;
      }

      // 열려 있는 동안 Tab 이 뒤쪽 본문으로 새어나가지 않도록 서랍 안에 가둔다.
      // 서랍은 막으로 본문을 덮고 있어서, 안 보이는 곳에 포커스가 가면 키보드 사용자는 자기가 어디 있는지 알 수 없다.
      if (e.key !== 'Tab' || !isOpen()) return;

      // 메뉴 버튼은 막 아래에 깔려 있으므로 순환에서 뺀다(닫기는 Esc·막).
      // 순서는 직접 돌린다 — 브라우저에 맡기면 서랍 끝에서 본문으로 샌다.
      var items = drawerItems();
      if (!items.length) return;

      e.preventDefault();
      var i = items.indexOf(document.activeElement);
      var next = i === -1 ? (e.shiftKey ? items.length - 1 : 0) : i + (e.shiftKey ? -1 : 1);
      items[(next + items.length) % items.length].focus();
    });

    // 폭이 바뀌면 서랍·패널 상태를 털어낸다.
    // 열어둔 채 창을 넓히면 body 잠금만 남아 스크롤이 안 되는 일이 생긴다.
    var onWidth = function () {
      if (!narrow.matches) setMenu(false);
      setCat(false);
      syncInert();
    };
    syncInert();

    // addEventListener 는 Safari 14 부터다. 그 이전은 addListener 로 받는다.
    if (narrow.addEventListener) narrow.addEventListener('change', onWidth);
    else if (narrow.addListener) narrow.addListener(onWidth);
  }
})();
