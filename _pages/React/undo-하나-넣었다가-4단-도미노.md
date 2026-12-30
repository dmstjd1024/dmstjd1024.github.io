---
title:  "AG Grid 실행 취소를 추가한 뒤 나온 포커스·한글 입력 문제"
subtitle: "실행 취소 스냅샷 때문에 useCallback 의존성이 바뀌어 포커스가 사라졌고, 고치자 한글이 낱자로 갈라졌다. 늦게 돌아온 값이 조합을 덮지 않는 입력 컴포넌트를 함께 정리했다"
description: "실행 취소 스냅샷 때문에 useCallback 의존성이 바뀌어 포커스가 사라졌고, 고치자 한글이 낱자로 갈라졌다. 늦게 돌아온 값이 조합을 덮지 않는 입력 컴포넌트를 함께 정리했다"

categories:
  - React
tags:
  - React Hooks
  - AG Grid
  - 상태 관리

date: 2026-08-22
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 하루에 이어진 네 가지 결함

업무 프로젝트의 AG Grid 입력 화면에 실행 취소(Ctrl+Z)가 들어간 날, 같은 화면에서 수정이 네 번 이어졌다. 작업은 동료가 했고, 나는 남은 커밋을 순서대로 따라가며 정리했다. 예시 코드는 이 글을 위해 새로 썼다.

| 순서 | 증상 | 원인 | 고친 방법 |
|---|---|---|---|
| 1 | 한 글자마다 포커스가 사라짐 | `useCallback` 의존성이 `[]` → `[rows]` 로 바뀜 | 최신 행을 ref 로 읽고 의존성을 `[]` 로 되돌림 |
| 2 | "안녕"이 "ㅇㅏㄴㄴㅕㅇ" 으로 갈라짐 | 그리드를 돌아온 옛 값이 조합 중인 입력칸을 덮음 | 표시값을 입력 컴포넌트가 따로 들고 있음 |
| 3 | 조합 중 붙여넣기·취소가 사라짐, 셀이 굳음 | 외부 변경을 버림, 종료 이벤트가 안 온 경우를 빠뜨림 | 보류했다가 반영, `onBlur` 로도 해제 |
| 4 | 취소하면 다른 행의 값이 되살아남 | 스냅샷이 행 객체를 공유함 | 행까지 복제해 저장 |

**네 결함은 모두 "이 값이 언제 같은 것으로 취급되고, 언제 최신인가"를 잘못 본 데서 나왔다.**

## 1. 의존성 한 줄이 입력칸을 다시 만들었다

직접 입력 칸은 셀 편집기가 아니라, 셀 렌더러 안에 항상 떠 있는 평범한 `<input>` 이었다. 실행 취소를 넣으면서 편집 전 행을 저장하려고 행 수정 콜백의 의존성에 `rows` 를 더했다.

1. 글자를 치면 `rows` 가 바뀐다
2. 의존성에 `rows` 가 있으니 `handleRowUpdate` 가 새 함수가 된다
3. 이 함수를 쓰는 `emsColumn` 과 `columnDefs` 의 `useMemo` 가 다시 계산된다
4. AG Grid 가 컬럼 정의가 바뀌었다고 보고 셀 렌더러를 다시 만든다
5. 안의 `<input>` 이 새로 마운트되어 포커스가 사라진다

<div class="diagram" role="img" aria-label="deps 한 줄 변경이 useCallback 에서 useMemo 를 거쳐 ag-grid cellRenderer 재생성과 input 재마운트로 전파된다">
{% include diagrams/domino--identity-chain.svg %}
</div>

각 단계는 정상 동작이다. 이어진 결과가 문제였다. 콜백이 최신 행을 ref 로 읽게 하면 의존성을 비워 둘 수 있다.

```jsx
const rowsRef = useRef(rows);

const commitRows = useCallback((next) => {
  rowsRef.current = next;   // setRows 와 같은 자리에서 바로 갱신한다
  setRows(next);
}, []);

const handleRowUpdate = useCallback((id, patch) => {
  commitRows(rowsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r)));
}, [commitRows]);
```

ref 를 `useEffect` 에서 맞추면 화면에 반영된 **뒤에야** 갱신된다. 한 이벤트 안에서 수정이 두 번 이어지면 두 번째가 옛 행을 읽는다. `setRows((prev) => { rowsRef.current = ...; })` 처럼 업데이터 안에서 쓰는 것도 맞지 않다. 업데이터는 보통 다음 렌더 때 실행되고, StrictMode 에서는 두 번 불린다. 실제로 네 곳이 이 모양으로 남아 있다가 코드 리뷰에서 잡혔다.

회귀 테스트는 글자를 이어 치는 동안 `document.activeElement` 가 그 입력칸으로 유지되는지를 본다. 의존성을 `[rows]` 로 되돌려 실패하는 것까지 확인한 뒤 복원했다.

## 2. 포커스를 고치자 한글이 갈라지는 문제가 보였다

이번에는 포커스는 남아 있는데 글자가 낱자로 들어갔다. 입력칸의 값이 그리드를 한 바퀴 돌아오고 있었다.

```text
onChange → handleRowUpdate → setRows → AG Grid rowData → params.data → value
```

한글은 여러 키 입력이 모여 한 글자가 되는 조합(composition)을 거친다. 왕복이 한 렌더 늦으면 React 가 조합 중인 입력칸에 **이전 값을 다시 써 넣고**, 브라우저의 조합이 끊긴다. 영문 입력에는 조합 상태가 없어 같은 테스트로 드러나지 않는다.

### 늦게 온 값을 순번으로 가려내는 입력 컴포넌트

입력칸이 표시값을 따로 들고 있으면 왕복이 늦어도 화면은 흔들리지 않는다. 대신 밖에서 온 값이 **내가 올린 값의 메아리인지, 붙여넣기나 실행 취소 같은 진짜 변경인지** 가려야 한다.

처음에 나는 예시를 "마지막으로 올린 값과 같으면 메아리"로 썼다. 이 비교는 왕복이 두 번 이상 밀리면 틀린다. "ㅎ", "하" 를 올린 뒤 늦은 "ㅎ" 이 도착하면 외부 변경으로 오해해, 조합이 끝나는 순간 화면이 "하" 에서 "ㅎ" 으로 돌아갔다. 그래서 값 대신 순번을 붙여 비교한다.

```jsx
export function ImeInput({ value, echoOf, onEmit }) {
  const [draft, setDraft] = useState(value);
  const composingRef = useRef(false);          // 조합 중인가
  const seqRef = useRef(0);                    // 내가 마지막으로 올린 값의 순번
  const pendingRef = useRef(null);             // 조합 중에 온 외부 변경

  useEffect(() => {
    if (echoOf !== null) {                     // 내가 올렸던 값이 돌아왔다. 늦게 온 옛 값도 여기서 버린다
      if (echoOf === seqRef.current) pendingRef.current = null;
    } else if (composingRef.current) {
      pendingRef.current = value;              // 조합 중이면 보류한다
    } else {
      setDraft(value);                         // 붙여넣기·Undo 같은 외부 변경
    }
  }, [value, echoOf]);

  const endComposition = () => {
    composingRef.current = false;
    if (pendingRef.current !== null) setDraft(pendingRef.current);
    pendingRef.current = null;
  };

  return (
    <input
      value={draft}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={endComposition}
      onBlur={endComposition}                  // compositionend 가 안 와도 풀린다
      onChange={(e) => {
        setDraft(e.target.value);
        onEmit(e.target.value, ++seqRef.current); // 조합 중에도 상위에는 알린다
      }}
    />
  );
}
```

부모는 값과 순번을 함께 저장한다. **밖에서 값을 바꿀 때는 순번을 `null` 로 지운다.**

```jsx
<ImeInput
  value={row.name}
  echoOf={row.nameSeq ?? null}
  onEmit={(name, nameSeq) => handleRowUpdate(row.id, { name, nameSeq })}
/>

// 붙여넣기, 실행 취소, 다시 조회한 값은 입력칸이 올린 값이 아니다
const asExternal = (row) => ({ ...row, nameSeq: null });
```

실행 취소 스냅샷에는 옛 순번이 들어 있으므로, 되돌릴 때 `asExternal` 을 거치지 않으면 메아리로 보고 무시한다.

React 19.3 과 jsdom(브라우저를 흉내 내는 테스트 환경)에서 조합 이벤트를 보내 확인한 결과다.

| 순서 | 화면에 남은 값 |
|---|---|
| "ㅎ", "하" 입력 → 늦은 "ㅎ" 도착 → 조합 종료 | "하" |
| 이어서 "하ㄴ" 입력 → 늦은 "하" 도착 | "하ㄴ" |
| 조합 중 외부 변경 도착 → 조합 종료 | 외부 변경 |
| 조합 중 외부 변경 도착 → 계속 입력해 그 값이 돌아옴 → 조합 종료 | 나중에 입력한 값 |
| 조합 종료 이벤트 없이 `blur` | 보류한 외부 변경. 이후 변경도 반영됨 |

조합 이벤트를 흉내 낸 결과라, 실제 브라우저에서 한글로 한 번 더 쳐 봐야 한다.

## 3. 조합 중에 온 변경을 버리고 있었다

2번 수정의 첫 버전에는 구멍이 둘 있었고 코드 리뷰에서 나왔다.

- 조합 중에 붙여넣기나 실행 취소가 오면 그 값을 그냥 버렸다. 조합이 끝나면 조합 결과가 외부 값을 덮었다
- `compositionend` 가 오지 않으면 "조합 중" 표시가 켜진 채 굳었다. 그 셀은 이후의 외부 변경에 반응하지 않았다

위 예시의 `pendingRef` 와 `onBlur` 가 각각의 해결이다. `compositionend`, `transitionend` 처럼 **끝을 알리는 이벤트로 플래그를 내린다면, 그 이벤트가 오지 않을 때의 해제 경로도 함께 둔다.**

## 4. 스냅샷이 행 객체를 공유하고 있었다

마지막으로 실행 취소 자체의 결함이 나왔다. 재현은 이렇다.

- 행1 의 월 칸에 11, 행2 의 월 칸에 22 를 넣는다
- Ctrl+Z 를 두 번 누른다
- 행1 은 0 으로 돌아가는데 **행2 는 22 로 되살아난다**

```js
// 수정 전 — 배열만 새것이고 안의 행 객체는 같은 것이다
undoStack.push([...rows]);

// 수정 후 — 행과 그 안의 월별 값까지 복제한다
const snapshotRows = (rows) => rows.map((r) => ({ ...r, usage: { ...r.usage } }));
undoStack.push(snapshotRows(rows));
```

AG Grid 의 `valueSetter` 는 `params.data` 를 제자리에서 고치는 방식으로 쓰고 있었다. `params.data` 는 `rows` 의 그 행이므로, 나중 편집이 과거 스냅샷에 담긴 같은 객체까지 바꾼다.

<div class="diagram" role="img" aria-label="배열만 복사하고 행 객체는 참조를 공유해 나중 편집이 과거 스냅샷까지 바꾼다">
{% include diagrams/domino--shallow-snapshot.svg %}
</div>

스택에 넣는 자리가 네 곳(행 수정, 셀 편집 종료, 취소, 다시 실행)이라 모두 바꿨다. 한 곳만 고치면 나머지 경로로 같은 결함이 남는다.

## 같은 화면을 고칠 때 볼 것

- **의존성에 값을 더하기 전에 그 함수를 누가 쓰는지 본다.** `useMemo` 를 거쳐 컬럼 정의까지 가면 입력칸이 다시 마운트된다
- **한글 입력칸은 조합 이벤트를 넣어 테스트한다.** 늦게 온 옛 값과 외부 변경을 각각 넣어야 한다. 옛 값은 하나가 아니라 두 단계 밀린 경우까지 본다
- **회귀 테스트는 수정을 되돌리면 실패하는지 확인한다.** 수정 후에 통과하는 것만 봐서는 그 버그를 잡는다고 말할 수 없다
- **스냅샷은 제자리 수정이 닿는 깊이까지 복제한다.** 배열만 복제하면 안의 객체는 계속 공유된다
