// 대신 띄우는 알림 팝업: 제목·내용 표시, 누르면 해당 위젯 열기, ✕는 닫기 (main.js의 notifier가 12초 뒤 자동으로 닫음)
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const id = q.get('id');
$('nTitle').textContent = q.get('t') || '';
$('nBody').textContent = q.get('b') || '';
$('box').onclick = () => window.gt.noticeClick(id, true);
$('btnX').onclick = (e) => {
  e.stopPropagation();
  window.gt.noticeClick(id, false);
};
