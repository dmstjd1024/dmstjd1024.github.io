---
title:  "AG Grid autoHeight는 최대 높이가 없으면 모든 행을 그린다"
subtitle: "36.2.0 부터는 autoHeightMaxBodyHeight 로 최대 높이를 정하고, 그 전 버전은 행 수에 따라 domLayout 과 높이를 나눈다. columnDefs 재생성과 전체 배열 remap 도 함께 고쳤다"
description: "36.2.0 부터는 autoHeightMaxBodyHeight 로 최대 높이를 정하고, 그 전 버전은 행 수에 따라 domLayout 과 높이를 나눈다. columnDefs 재생성과 전체 배열 remap 도 함께 고쳤다"
categories:
  - React
tags:
  - AG Grid
  - 렌더링 최적화
  - React Hooks

date: 2026-06-02
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 버전에 따라 고를 방법

autoHeight 는 그리드를 행 수만큼 늘려 페이지에 흐르게 하는 옵션이다. 최대 높이를 정하지 않으면 모든 행이 DOM 에 올라간다.

**36.2.0 이상이라면 최대 높이만 정한다.** 그 높이를 넘으면 그리드가 더 커지지 않고 스크롤로 바뀌며, 보이는 행만 그린다([공식 문서의 Grid Size 페이지](https://www.ag-grid.com/react-data-grid/grid-size/)).

```tsx
const theme = themeQuartz.withParams({ autoHeightMaxBodyHeight: 384 }); // 32px × 12행. 헤더는 빠진 높이다

<AgGridReact theme={theme} domLayout="autoHeight" rowHeight={32} rowData={rowData} columnDefs={columnDefs} />
```

**36.1.0 이하라면 이 옵션이 없으니 행 수로 나눈다.** 내가 쓰던 35.3.0 도 여기에 든다. 아래는 당시 방법을 줄인 예시다. 35.3.0 에서 5행과 500행으로 돌려 보니 DOM 행 수가 5와 22였다.

```tsx
const VISIBLE_ROWS = 12;
const ROW_HEIGHT = 32;
const HEADER_HEIGHT = 32;
const VIRTUALIZED_HEIGHT = HEADER_HEIGHT + VISIBLE_ROWS * ROW_HEIGHT;

function Grid({ rowData, collapsed }) {
  const fixedHeight = collapsed || rowData.length > VISIBLE_ROWS;
  const wrapperStyle = { height: fixedHeight ? VIRTUALIZED_HEIGHT : undefined };
  return (
    <div style={wrapperStyle}>
      <AgGridReact
        rowData={rowData}
        columnDefs={columnDefs}
        rowHeight={ROW_HEIGHT}
        headerHeight={HEADER_HEIGHT}
        domLayout={fixedHeight ? 'normal' : 'autoHeight'}
      />
    </div>
  );
}
```

아래는 이 문제를 만난 화면과, 함께 고친 다른 원인 둘이다.

## 문제

입출력 데이터를 입력하는 그리드에서 행이 수백 개로 늘어나자 **셀 하나를 편집할 때마다 눈에 띄게 버벅였다.** 타이핑 속도를 화면이 못 따라오는 정도였다.

## 원인 1: 편집할 때마다 columnDefs가 통째로 재생성됐다

- `columnDefs`는 `useMemo`로 감싸져 있었음
- 의존성 배열: `rows`, `visibleRows`, `updateMonth`, `onClickRowAction`

- 범인: `onClickRowAction`
- 내부 의존성에 `gridRows` 포함 → **셀 편집마다 identity 변경**
- 연쇄: `columnDefs` 재생성 → AG Grid가 컬럼 정의 변경으로 판단 → 전 컬럼 재적용
- 행이 수백 개면 이게 그대로 비용

<div class="diagram" role="img" aria-label="셀 편집이 identity 변경을 거쳐 전 컬럼 재적용으로 이어지는 연쇄">
{% include diagrams/ag-grid--identity-chain.svg %}
</div>

- 해결: 이 값들을 렌더 사이에 안정적인 ref로 읽기

```ts
const rowsRef = useRef<any[]>(rows);
rowsRef.current = rows;
const visibleRowsRef = useRef<any[]>(visibleRows);
visibleRowsRef.current = visibleRows;
const updateMonthRef = useRef<string>(updateMonth);
updateMonthRef.current = updateMonth;
const onClickRowActionRef = useRef(onClickRowAction);
onClickRowActionRef.current = onClickRowAction;
```

- 셀 핸들러와 렌더러가 최신값을 ref로 읽음
- 결과: `columnDefs` 의존성에서 이 넷을 제거 가능 → 재생성 없음
- 주의: ref 를 바꿔도 이미 그려진 셀은 다시 그려지지 않는다. 클릭할 때만 읽는 값은 ref 로 충분하다. `updateMonth` 처럼 렌더러가 무엇을 보일지 정하는 값은, 바뀔 때 원인 2처럼 그 컬럼에 `refreshCells` 를 부르거나 의존성에 남긴다

## 원인 2: 체크박스 하나 누를 때마다 전체 배열을 remap했다

- 기존 방식: cellRenderer 자동 리렌더를 위해 row 데이터에 `_isChecked` 주입

```ts
const rowsWithSelection = useMemo(
  () => visibleRows.map((row: any) => ({
    ...row,
    _isChecked: (checkedItems as number[]).includes(row.id),
  })),
  [visibleRows, checkedItems],
);
```

- 토글 1회 → 전체 배열 재생성 → AG Grid가 전부 다시 diff
- 수백 행이면 토글 한 번의 비용이 큼

- 조치: remap을 걷어내고 `visibleRows`를 그대로 rowData로 사용

- cellRenderer는 `checkedItemsRef`를 읽음
- 선택 변경 시 헤더(전체선택 체크박스)를 새로고침하고, 셀은 **체크박스 컬럼만** 강제 새로고침

```ts
const api = agGridRef.current?.api;
api?.refreshHeader();
api?.refreshCells({ columns: ['__checkbox__'], force: true });
```

## 원인 3: 최대 높이 없는 autoHeight 라 모든 행을 그렸다

- 가장 놓치기 쉬운 부분 — 그리드가 `domLayout='autoHeight'` 설정 상태
- 최대 높이가 없으므로 500행이면 500행이 다 DOM에 존재
- 문서의 경고 — 행이 많으면(예: 1,000행 초과) 느려지거나 멈출 수 있음

- 대응: 맨 위의 두 번째 코드처럼 행 수에 따라 전략 분기

| 행 수 | domLayout | 결과 |
|---|---|---|
| 12개 이하 | `autoHeight` | 페이지에 자연스럽게 흐름, 중첩 스크롤 없음 |
| 12개 초과 | `normal` + 고정높이 | 네이티브 행 가상화 + 내부 스크롤 + sticky 헤더 |

- 임계값을 둔 이유: 작은·빈 섹션까지 고정 높이면 빈 공간과 중첩 스크롤 발생
- 12개 초과 시 뷰포트와 버퍼에 해당하는 행만 DOM에 유지 → 전체 행 수에 비례하던 DOM 렌더 비용을 줄임. 정렬·필터링 등 데이터 처리 비용까지 같아지는 것은 아님

- 예외: 접힌 섹션도 고정 높이 적용
- 이유: 부모가 `display: none`이면 `autoHeight`가 높이를 0으로 측정

### 별도 재현: 500행이면 DOM 행 수가 500에서 22~23으로 줄었다

당시 화면에서는 고치기 전후의 지연을 수치로 재지 않았다. 세 수정 중 어느 것이 가장 컸는지도 모른다. 그래서 원인 3만 떼어 따로 쟀다.

| 행 수 | 설정 | DOM 행 수 | 첫 그리기 | columnDefs 재적용 |
|---|---|---|---|---|
| 500 | `autoHeight` | 500 | 138ms | 50ms |
| 500 | `autoHeight` + 최대 높이 384px | 23 | 54ms | 30ms |
| 500 | `normal` + 12행 높이 | 22 | 61ms | 32ms |
| 12 | `autoHeight` | 12 | 59ms | 32ms |
| 12 | `normal` + 12행 높이 | 12 | 63ms | 32ms |

- 조건: ag-grid-community 37.0.0, Chromium 160 헤드리스, 12컬럼, 5회 중앙값
- 재적용 시간에는 화면이 두 번 그려지기를 기다린 시간이 들어 있다. 30ms 안팎은 그 대기 시간으로 본다
- 셀 렌더러가 없는 단순한 그리드다. 실제 화면의 체감 지연을 대신하는 값은 아니다

**12행에서는 DOM 행 수가 같고 시간도 비슷하다. 500행에서는 최대 높이가 있느냐로 갈린다.** 최대 높이를 준 `autoHeight` 와 행 수로 나눈 `normal` 은 비슷했다.

## 부수 개선: 전체선택 판정

- 기존 계산 방식

```ts
visibleRows.every((r: any) => (checkedItems as number[]).includes(r.id));
```

- `includes`는 배열 선형 탐색
- 복잡도: 보이는 행 M개 × 선택 항목 N개 = O(M×N)
- 조치: `checkedItems`를 `Set`으로 변환해 조회
- 결과: O(M+N)

## 남는 교훈

세 원인 모두 "잘못 짠 코드"라기보다는 **의도한 대로 동작하는데 부작용이 있는 코드**였다.

- `useMemo` — 제대로 걸려 있었음. 의존성이 자주 바뀌었을 뿐
- `_isChecked` 주입 — 리렌더를 보장하는 정석적인 방법
- `autoHeight` — 레이아웃을 위해 합리적인 선택. 최대 높이를 정하지 않았을 뿐

`autoHeight` 가 모든 행을 그린다는 건 옵션 이름만 봐서는 알 수 없다. 문서에 적혀 있는 내용인데 지나쳤다. 레이아웃 옵션을 켤 때 그 옵션의 문서를 읽고, DOM 행 수를 한 번 세어 보면 된다.

```js
new Set([...document.querySelectorAll('.ag-row')].map((r) => r.getAttribute('row-index'))).size
```
