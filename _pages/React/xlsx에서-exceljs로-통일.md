---
title:  "엑셀 내보내기 스타일을 맞추려고 xlsx를 ExcelJS로 교체했다"
subtitle: "xlsx 커뮤니티 버전은 셀 스타일을 쓰지 못해 렌더부만 ExcelJS 로 바꿨다. 헤더 스타일과 다운로드 코드, async 로 바뀐 내보내기 함수를 부르는 쪽의 실패 처리를 다룬다"
description: "xlsx 커뮤니티 버전은 셀 스타일을 쓰지 못해 렌더부만 ExcelJS 로 바꿨다. 헤더 스타일과 다운로드 코드, async 로 바뀐 내보내기 함수를 부르는 쪽의 실패 처리를 다룬다"
categories:
  - React
tags:
  - 엑셀 처리

date: 2026-07-16
last_modified_at: 2027-01-01
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 문제

한 프로젝트 안에서 엑셀을 내보내는 경로가 두 개였고, 각각 다른 라이브러리를 사용 중.

| 경로 | 라이브러리 | 헤더 스타일 |
|---|---|---|
| AG Grid export | `xlsx` | 불가 |
| 리포트 export | `exceljs` | 적용됨 |

- `xlsx`(SheetJS) 커뮤니티 버전의 제약 — **셀 스타일 미지원**
- 결과 — AG Grid에서 내보낸 파일만 헤더가 밋밋

사용자 입장에서는 같은 제품에서 받은 두 엑셀 파일의 생김새가 다른 셈이다.

## 경계를 정하는 게 먼저였다

- `excelExport.ts` 확인 결과: 코드가 두 종류로 분리 가능

**순수 로직**

- `resolveCellValue` — 셀 값 해석
- `buildSheetAoa` — AG Grid의 컬럼 정의와 노드에서 2차원 배열 생성
- 담긴 도메인 규칙 — "headerName이 있는 컬럼만 포함", "valueFormatter 반영", "isHeader 밴드행 제외"

**렌더부**

- 하는 일 — 2차원 배열을 실제 워크북으로 만들고 파일로 출력

- 라이브러리에 묶인 범위: 렌더부뿐

그래서 **순수 로직은 그대로 두고 렌더부만 교체**하기로 범위를 확정했다.

- 이 경계의 효과: 도메인 규칙 재검증 불필요, 기존 테스트 절반 이상 그대로 유효

<div class="diagram" role="img" aria-label="순수 로직과 렌더부의 경계를 그어 교체 범위를 정한 구조">
{% include diagrams/xlsx--boundary.svg %}
</div>

## 교체

```ts
export async function exportGridsAsExcel(
  sheets: ExcelSheetSpec[],
  options: { fileName?: string } = {},
): Promise<void> {
  const { fileName = 'export.xlsx' } = options;
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();

  for (const { api, columnDefs, sheetName } of sheets) {
    const { headers, rows } = buildSheetAoa(api, columnDefs);
    writeSheet(wb, sheetName, headers, rows);
  }
  await download(wb, fileName);
}
```

- `buildSheetAoa` 호출 — 그대로 유지
- 변경 범위 — 그 아래 워크북 생성 부분
- 헤더 스타일 — 리포트 export 쪽이 이미 쓰던 `excelStyle.ts` 헬퍼(`addSheet`, `drawHeader`, `drawDataRow`, `freezeAt`) 재사용

프로젝트 헬퍼를 빼고 최소로 쓰면 `writeSheet` 와 `download` 는 이렇다. 설명용으로 새로 쓴 코드다.

```ts
import type { Workbook } from 'exceljs';

function writeSheet(wb: Workbook, name: string, headers: string[], rows: unknown[][]): void {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = computeColumnWidths(headers).map((width) => ({ width }));

  ws.addRow(headers).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF305496' } };
  });
  ws.addRows(rows);
}

async function download(wb: Workbook, fileName: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
```

- 색은 `argb` 8자리다. 앞 두 자리가 불투명도라 `FF` 를 붙인다
- 배경색은 `bgColor` 가 아니라 `fgColor` 에 넣는다
- exceljs 4.4.0 으로 만든 파일을 다시 읽어 헤더 색·글꼴·고정 행을 확인했다. 브라우저의 실제 다운로드는 시험하지 않았다

실제 프로젝트에서는 이 자리에 공용 헬퍼를 썼다.

- 두 경로가 같은 헬퍼 사용 → 생김새 자동 통일
- 컬럼 폭 — 헤더 텍스트 길이 기반 계산 함수 추가

```ts
function computeColumnWidths(headers: string[]): number[] {
  return headers.map((h) => Math.min(40, Math.max(10, h.length * 2 + 4)));
}
```

## 예상 못 한 파급: 함수가 async가 됐다

- `exceljs`의 `writeBuffer()` — Promise 반환
- `xlsx`의 `XLSX.write()` — 동기
- 결과 — export 함수 시그니처가 `void`에서 `Promise<void>`로 변경
- 파급 지점 — 호출부. 이 함수들은 대부분 버튼 클릭 핸들러에서 fire-and-forget으로 호출 중

```tsx
onClick={() => void exportGridsAsExcel(...)}
```

- 관련 규칙 — typescript-eslint의 `@typescript-eslint/no-floating-promises`. 이 프로젝트에서는 켜져 있지 않았다. 켜면 `{ exportGridsAsExcel(...); }` 처럼 Promise 를 버리는 문장을 잡는다. `() => exportGridsAsExcel(...)` 처럼 그대로 돌려주는 핸들러는 `no-misused-promises` 가 잡는다
- 조치 — 호출부 **8곳에 `void` 표기** 추가
- 의미 — `await`하지 않는 게 의도임을 명시. `void`는 rejection을 처리하지 않는다

**남은 한계**: 공통 함수에도, 그 안에서 부르는 다운로드 함수에도 실패 처리가 없었다. 그래서 `void` 만 붙인 호출부에서는 내보내기가 실패해도 화면에 아무 일도 일어나지 않는다. 호출부가 여럿이면 감싸는 함수 하나로 막을 수 있다(설명용 예시).

```ts
function exportInBackground(task: Promise<void>): void {
  task.catch((error: unknown) => {
    console.error(error);
    alert('엑셀 파일을 만들지 못했습니다. 다시 시도해 주세요.');
  });
}

// onClick={() => exportInBackground(exportGridsAsExcel(...))}
```

- 여기서 판단 하나 발생
- 대안: 호출부를 전부 `async` 핸들러로 전환해 `await` + 로딩 상태 노출
- 기각 사유: 작업 범위 초과 — 8개 화면의 UX를 동시 변경하는 일
- 판단: 라이브러리 교체와 로딩 UX 개선은 별개의 변경이므로 미혼합

## 테스트

- `excelExport.test.ts` — 140줄 갱신
- 순수 로직 테스트(`resolveCellValue`, `buildSheetAoa`) — 대부분 무변경
- 바뀐 부분 — 워크북 생성 결과 검증
- 변경 성격 — 테스트도 async가 되면서 assertion 앞에 `await`가 붙는 기계적 변경이 상당수

## 남는 교훈

라이브러리 교체 작업에서 가장 중요한 건 **어디까지가 라이브러리에 묶인 코드인지 선을 긋는 것**이었다.

- 선을 그은 뒤 실제 재작성 범위: `excelExport.ts` 한 파일의 절반 정도
- 호출부 8곳의 변경: `void` 표기 추가. 테스트 파일은 워크북 검증과 비동기 호출에 맞게 갱신

- 가정: `buildSheetAoa` 같은 도메인 규칙이 라이브러리 호출과 뒤엉킨 경우 — 예컨대 `XLSX.utils` 객체를 셀 단위로 조작하며 필터링 규칙까지 그 안에서 처리 — 규칙까지 다시 검증해야 했다

선이 쉽게 그어진 것은 원래 코드가 둘을 섞지 않았기 때문이다. 라이브러리를 바꿀 계획이 없더라도 순수 로직과 I/O를 분리해두면 이럴 때 값을 한다.

- 기억할 점: 동기 함수가 async가 되며 생기는 파급
- 라이브러리 API의 동기·비동기 성질은 함수 시그니처를 타고 호출부까지 전파
- 사전 점검 항목: "이 라이브러리의 대응 API가 async인가" → 작업량 사전 가늠 가능
