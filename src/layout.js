// 위젯 자동 정렬 계산 (화면·창을 직접 건드리지 않는 순수 함수 — 시험하기 쉽게 분리)
// 창 크기는 그대로 두고, 화면 오른쪽 위부터 왼쪽으로 나란히 놓다가 줄이 차면 다음 줄로 내려간다.
//  items: [{ id, width, height }]  (놓을 순서대로)
//  area:  { x, y, width, height }  (작업 표시줄을 뺀 화면 영역)
// 반환: { placed: [{ id, x, y, width, height }], overflow }  — overflow: 화면 아래로 넘쳐 일부가 겹친 경우
function arrange(items, area, { gap = 10, margin = 16 } = {}) {
  const left = area.x + margin;
  const right = area.x + area.width - margin;
  const top = area.y + margin;
  const bottom = area.y + area.height - margin;
  const maxW = Math.max(100, right - left);
  const maxH = Math.max(100, bottom - top);

  let x = right; // 다음 창의 오른쪽 끝
  let y = top; // 지금 줄의 위쪽
  let rowH = 0;
  let overflow = false;
  const placed = [];
  for (const it of items) {
    const width = Math.min(Math.round(it.width), maxW); // 화면보다 클 때만 줄임
    const height = Math.min(Math.round(it.height), maxH);
    if (x !== right && x - width < left) {
      y += rowH + gap; // 이 줄에 안 들어가면 다음 줄
      x = right;
      rowH = 0;
    }
    let py = y;
    if (py + height > bottom) {
      py = bottom - height; // 아래로 넘치면 화면 안으로 당김 (다른 창과 겹칠 수 있음)
      overflow = true;
    }
    placed.push({ id: it.id, x: x - width, y: py, width, height });
    x -= width + gap;
    rowH = Math.max(rowH, height);
  }
  return { placed, overflow };
}

module.exports = { arrange };
