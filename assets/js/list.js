// ---------------------------------------------------------------------------
// 글 목록: /글/ 의 카테고리 칩으로 같은 페이지 안에서 거른다.
//
// 칩은 원래 그 카테고리 페이지로 가는 링크다(JS 가 없으면 그대로 링크). 여기서는 /글/ 의 칩
// (nav.chips[data-filter])만 가로채 항목을 숨기고 보인다 — 카테고리·태그 페이지에는 그 칩이 없어 아무 일도 안 한다.
// 같은 칩을 다시 누르면 전체로 돌아간다. 주소·기록은 건드리지 않는다.
// ---------------------------------------------------------------------------
(function () {
  'use strict';

  var nav = document.querySelector('.chips[data-filter]');
  if (!nav) return;

  var chips = [].slice.call(nav.querySelectorAll('.chip[data-cat]'));
  var items = [].slice.call(document.querySelectorAll('.post-item'));
  var groups = [].slice.call(document.querySelectorAll('.list-group'));
  var count = document.querySelector('.list-head__count');
  var countAll = count && count.textContent;
  var current = '';

  var apply = function (cat) {
    current = cat;
    items.forEach(function (li) { li.hidden = !!cat && li.getAttribute('data-cat') !== cat; });
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-cat') === cat ? 'true' : 'false'); });

    // 묶음 제목은 그대로 두고 숫자만 고친다. 비면 제목 아래가 빈 칸이 되지 않게 안내 문구를 연다.
    var shown = 0;
    groups.forEach(function (g) {
      var n = g.querySelectorAll('.post-item:not([hidden])').length;
      var num = g.querySelector('.list-group__n');
      var none = g.querySelector('.list-group__empty');
      if (num) num.textContent = n;
      if (none) none.hidden = n > 0;
      shown += n;
    });
    if (count) count.textContent = cat ? cat + ' 글 ' + shown + '편' : countAll;
  };

  chips.forEach(function (c) {
    // 링크를 버튼처럼 쓴다 — 스크린리더가 "눌림" 상태를 읽게 role 과 aria-pressed 를 같이 붙인다.
    c.setAttribute('role', 'button');
    c.setAttribute('aria-pressed', 'false');
    c.addEventListener('click', function (e) {
      // ⌘·Ctrl·Shift 클릭(새 탭)과 가운데 버튼은 링크로 둔다
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      var cat = c.getAttribute('data-cat');
      apply(current === cat ? '' : cat);
    });
    // 링크는 Enter 로만 눌리는데 role=button 은 Space 도 받아야 한다
    c.addEventListener('keydown', function (e) {
      if (e.key === ' ') { e.preventDefault(); c.click(); }
    });
  });
})();
