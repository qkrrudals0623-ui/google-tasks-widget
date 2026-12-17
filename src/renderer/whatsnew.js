// 업데이트 안내 팝업: 이번 버전에서 바뀐 점을 짧게 보여 준다 (내용은 src/changelog.json)
const $ = (id) => document.getElementById(id);
$('wnClose').onclick = () => window.close();
document.addEventListener('keydown', (e) => (e.key === 'Escape' || e.key === 'Enter') && window.close());
window.gt.whatsNew().then((r) => {
  if (!r.ok) return;
  $('wnTitle').textContent = '🎉 v' + r.data.version + ' 업데이트됐어요';
  $('wnVer').textContent = '학교 위젯 v' + r.data.version;
  $('wnList').replaceChildren(
    ...r.data.notes.map((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      return li;
    })
  );
});
