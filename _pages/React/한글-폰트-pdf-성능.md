---
title:  "한글 리포트 PDF 생성을 react-pdf에서 화면 캡처 방식으로 전환"
subtitle: "리포트 PDF 생성 시간이 6.4초에서 약 0.7초로 줄었다"
description: "리포트 PDF 생성 시간이 6.4초에서 약 0.7초로 줄었다"
categories:
  - React
tags:
  - 렌더링 최적화
  - 계측

date: 2026-06-21
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/react_thumbnail.webp"
---
## 문제

- 대상 — 제품 배출량을 산정하는 B2B 웹앱의 결과 리포트 PDF 다운로드
- 소요 시간 — 버튼 클릭 후 약 7초
- 그동안 화면 — 로딩만 회전, 아무 변화 없음
- 사용자 반응 — "먹통이 됐나" 하고 재클릭하기 충분한 시간

구현 스택 — `@react-pdf/renderer` 4.x.

- 처리 흐름 — 화면의 차트 6종을 off-screen에 마운트해 canvas로 추출
- 그다음 — 그 이미지들을 `SummaryPdf` 컴포넌트에 전달해 PDF 생성

## 원인 조사

- 방법: chrome-devtools 계측 + 변수 하나씩 제거
- 20여 종 조합 실행 후 병목 확정

| 조건 | 소요 시간 |
|---|---|
| 전체 (한글 폰트 포함) | 약 7s |
| 폰트를 제거하고 생성 | 약 0.1s |

- 폰트 제거 시 — 대기 시간이 거의 사라짐
- 범인이 아닌 것 — 차트 캡처, 데이터 가공, blob 생성
- 진짜 병목 — **react-pdf가 한글 텍스트를 layout하는 단계 자체**

여기서부터 통상적 시도를 순서대로 진행 — 전부 무효:

- 폰트 서브셋팅 — 무효
- 줄바꿈 옵션 조정 — 무효
- hyphenation 비활성화 — 무효
- 라이브러리 버전업 — 4.x가 이미 최신이라 올릴 곳 없음
- 텍스트 자체 축약 — PDF 서문과 notes 문구를 한글로 축약해 layout 대상 글자 수 감축. 체감할 만큼 미감소

- 결론: 시험한 축약 범위에서는 글자 수를 줄이는 것만으로 체감할 개선을 얻지 못함

## 어떻게 고쳤나

시도를 다 소진한 뒤 방향을 바꿨다.

- 전환된 목표: 텍스트 layout 고속화가 아니라 **텍스트 layout 자체를 제거**

- 방식 — 화면에 이미 렌더링된 결과 리포트 DOM을 `html2canvas`로 캡처
- 그다음 — 그 이미지를 `jsPDF`로 감싸 이미지 PDF 생성
- 원리 — PDF 안에 텍스트 객체가 0개이므로 layout할 대상 자체가 없음

<div class="diagram" role="img" aria-label="폰트 최적화 시도가 모두 실패한 뒤 텍스트를 없애는 방향으로 바꾼 과정">
{% include diagrams/pdf--font-bottleneck.svg %}
</div>

```ts
const CAPTURE_SCALE = 2;
const JPEG_QUALITY = 0.9;

const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
  import('html2canvas'),
  import('jspdf'),
]);

// node: 캡처할 DOM 요소. 아래 훅에서는 captureRef.current
const canvas = await html2canvas(node, {
  scale: CAPTURE_SCALE,
  backgroundColor: '#ffffff', // 화면 배경색에 맞춘다
  useCORS: true,
  logging: false,
  ignoreElements: isSubPixelBackground, // 두 달 뒤에 넣었다. 아래 "CSS 를 다시 그리다 생긴 문제"
});
const img = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
```

결과:

- 소요 시간 — 3656px짜리 큰 DOM 기준 약 0.7초
- JPEG 용량 — 약 170KB
- 개선폭 — 6.4초에서 0.7초로 약 9배. 당시 기록에 전후 한 쌍으로 남은 값이다
- 신규 라이브러리 추가 — 0개 (`html2canvas`, `jspdf` 모두 기존 의존성)
- 서버 변경 — 0

앞에서 쓴 "약 7초"는 문제를 처음 쟀을 때의 어림값이다. 6.4초와 각각 어느 구간을 잰 것인지는 기록에 남아 있지 않다. 그래서 **개선폭은 6.4초를 기준으로만 말한다.** 원인 표의 약 7초와 약 0.1초는 폰트가 병목인지 가르는 데만 쓴다.

- 부수 작업 — 캡처 대상 차트들의 애니메이션 비활성화
- 이유: 캡처 시점에 애니메이션 진행 중이면 절반쯤 그려진 차트가 그대로 PDF에 고정

### 이미지를 PDF 로 감쌀 때 페이지를 정해야 한다

캡처한 이미지는 길쭉한 한 장이다. 이걸 **화면 비율 그대로 한 페이지로 만들지, A4 로 자를지**를 골라야 한다. 당시에는 2)처럼 A4 여러 장으로 나눴다. 아래는 위 코드의 `canvas`, `img` 에 이어 붙이는 설명용 예시다.

```ts
// 1) 한 페이지: 페이지 크기를 이미지 비율에 맞춘다. 화면으로 보는 용도
const width = 210; // mm
const height = (canvas.height * width) / canvas.width;
const pdf = new jsPDF({
  unit: 'mm',
  format: [width, height],
  orientation: height > width ? 'portrait' : 'landscape',
});
pdf.addImage(img, 'JPEG', 0, 0, width, height);
pdf.save('report.pdf');
```

```ts
// 2) A4 여러 페이지: 같은 이미지를 한 페이지 높이씩 위로 밀어 넣는다. 인쇄하는 용도
const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
const pageW = pdf.internal.pageSize.getWidth();
const pageH = pdf.internal.pageSize.getHeight();
const imgH = (canvas.height * pageW) / canvas.width;
for (let y = 0; y < imgH; y += pageH) {
  if (y > 0) pdf.addPage();
  pdf.addImage(img, 'JPEG', 0, -y, pageW, imgH);
}
pdf.save('report.pdf');
```

2400×7312 크기의 단색 이미지로 jsPDF 2 에서 돌려 보니 1)은 210×639.8mm 한 장, 2)는 A4 세 장이 나왔다. 별도 재현이고 원래 리포트로 잰 것이 아니다.

- 한 페이지는 잘리는 곳이 없지만 A4 로 인쇄하면 전체가 축소된다
- 위 A4 방식은 높이만 보고 자르므로 **차트나 표의 한가운데가 잘린다**

### 고정 간격으로 자른 대가는 두 달 뒤에 고쳤다

6월에 고른 고정 간격 분할은 카드 한가운데를 지나갔다. 8월에 네 번에 걸쳐 고쳤다.

| 문제 | 고친 방법 |
|---|---|
| 카드가 두 장에 걸쳐 잘림 | 캡처할 때 카드의 위·아래 좌표를 함께 재고, 걸치는 카드는 통째로 다음 장으로 넘김. 페이지 맨 앞쪽에서 시작하는 카드는 예외 |
| 한 장보다 긴 표는 넘길 곳이 없음 | 그 표만 행 경계로 자름 |
| 표의 둘째 장부터 컬럼 이름이 없음 | 헤더 부분을 이미지에서 오려 이어지는 장 위에 다시 그림 |
| 다음 장으로 넘긴 카드가 앞 장 아래에도 보임 | 전체 이미지를 밀어 그리지 않고, 장마다 그 구간만 오려서 그림 |

첫 번째 줄의 계산만 줄이면 이렇다. 새로 쓴 예시다.

```ts
type Block = { top: number; bottom: number }; // PDF 좌표로 바꾼 카드 위치. 위에서 아래 순서

function pageCuts(blocks: Block[], imgH: number, pageH: number): number[] {
  const cuts = [0];
  while (cuts[cuts.length - 1] + pageH < imgH) {
    const cur = cuts[cuts.length - 1];
    const limit = cur + pageH;
    // 이 장에서 시작해 끝을 넘기는 첫 카드. 너무 조금만 전진하는 자리는 쓰지 않는다
    const split = blocks.find((b) => b.top >= cur + pageH * 0.15 && b.top < limit && b.bottom > limit);
    cuts.push(split ? split.top : limit);
  }
  return cuts;
}
```

`pageH` 가 100이고 카드가 0~60, 60~130, 130~220 이면 고정 간격은 100과 200에서 자르고, 이 함수는 60과 130에서 자른다. 15% 조건이 없으면 나란히 놓인 카드들의 위쪽 좌표가 조금씩 다를 때 내용이 거의 없는 장이 줄줄이 생긴다. 대신 페이지 앞쪽 15% 안에서 시작한 카드는 한 장에 들어가는 크기여도 잘릴 수 있다. 10~105 카드는 100에서 잘린다.

나란히 놓인 카드의 높이가 다르면 옆 카드가 잘릴 수 있다. 왼쪽이 40~95, 오른쪽이 60~130 이면 60에서 자르므로 왼쪽 카드가 잘린다. 이때는 같은 줄의 카드를 40~130 한 블록으로 묶어 넘긴다.

반환값은 각 장의 시작 위치다. 각 장에는 `cuts[i]` 부터 다음 값까지만 오려 넣고, 마지막 장은 `imgH` 까지 넣는다.

### CSS 를 다시 그리다 생긴 문제도 같이 고쳤다

html2canvas 는 화면을 찍지 않는다. DOM 과 CSS 를 읽어 canvas 에 다시 그린다. 그래서 화면은 멀쩡한데 PDF 만 깨지거나, 생성이 통째로 실패한다. 8월 첫 수정에서 카드 분할과 함께 고친 세 가지다(1.4.1).

| 증상 | 기록에 남은 원인 | 고친 방법 |
|---|---|---|
| `InvalidStateError` 로 PDF 가 아예 안 만들어짐 | 너비 1px 미만 요소의 gradient 배경 | 그런 요소를 `ignoreElements` 로 제외 |
| 칩이 서로 겹침 | flex `gap` | `margin` 으로 교체 |
| 칩의 글자가 사라짐 | inset `box-shadow` | `border` 로 교체 |

첫 줄이 가장 위험하다. 값이 아주 작은 막대 하나가 리포트 전체를 막는다. 제외 조건은 이렇게 쓴다.

```ts
// 배경 이미지(gradient 포함)가 있는데 1px 이 안 되는 요소. 어차피 눈에 보이지 않는다
function isSubPixelBackground(el: Element): boolean {
  if (getComputedStyle(el).backgroundImage === 'none') return false;
  const { width, height } = el.getBoundingClientRect();
  return width < 1 || height < 1;
}
```

작은 페이지로 따로 돌려 보니 너비 0.5px 막대에서 같은 오류가 났고, 이 조건을 넣으면 사라졌다. inset `box-shadow` 도 상자를 덮는 색 띠로 잘못 그려졌다. `gap` 은 단순한 상자 두 개로는 정상이어서, 칩이 겹친 정확한 조건은 좁히지 못했다.

### 훅 인터페이스도 다시 설계했다

- 기존 `usePdfDownload` 인자 — `lcaInfo`, `companyName`, `finalIoList`, `report` 네 덩어리
- 기존 동작 — 내부에서 PDF 문서 조립
- 화면 캡처 방식 전환 후 — 이 인자들이 전부 불필요

```ts
const { pdfLoading, trigger, captureRef } = usePdfDownload();
// <div ref={captureRef}> ...결과 리포트... </div>
// <Button onClick={() => trigger(productName)} disabled={pdfLoading} />
```

- 결과 — 리포트 데이터 네 덩어리 대신 파일 이름에 쓸 제품명만 받는다. 돌려주는 것은 `pdfLoading`, `trigger`, `captureRef` 셋
- 재사용 — 결과요약 화면과 전과정해석 화면 두 곳이 같은 훅 공유

## 트레이드오프

이미지 PDF라서 **텍스트 선택과 검색이 안 된다.** 이건 명확한 손실이다. 페이지를 나누는 일도 라이브러리가 해 주지 않아 위처럼 직접 계산해야 한다.

- 용도 판단: 이 리포트는 화면에 보이는 결과를 그대로 보관·공유하는 목적
- 저울질 대상: 6.4초 대기 vs 텍스트 선택 불가 → 후자 채택
- 텍스트가 필요한 곳에는 따로 만들었다. 약 3주 뒤 제3자 검증용으로 텍스트 PDF 버튼을 결과·검증 탭에 붙였다. jsPDF 에 한글 폰트를 임베드하고 표는 jspdf-autotable 로 그린다. 생성 시간은 기록에 없다
- 화면과 똑같다는 보장도 없다. html2canvas 가 지원하지 않는 CSS 는 다르게 그려지거나 생성을 실패시킨다. 새 CSS 를 쓰면 PDF 도 한 번 열어 본다

## 남는 교훈

"PDF 생성이 느리다"에서 바로 최적화에 들어갔다면 서브셋팅·줄바꿈 같은 걸 계속 만졌을 것이다. 실제로 그것들을 다 시도했고 전부 실패했다. 방향이 잡힌 건 폰트를 완전히 제거해봤을 때 0.1초가 나온 순간이었다.

병목을 좁힐 때 "이걸 빼면 얼마나 빨라지나"를 극단적으로 확인해보는 실험이 유효했다. 그 실험 자체는 배포할 수 없는 코드지만(한글 없는 PDF는 쓸모없다), 어디를 우회해야 하는지를 알려줬다.
