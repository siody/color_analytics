(() => {
  const entry = document.createElement('script');
  const offline = location.protocol === 'file:';
  if (!offline) entry.type = 'module';
  entry.src = new URL(offline ? './offline.js' : './main.js', document.currentScript.src);
  entry.addEventListener('error', () => {
    document.getElementById('status').textContent = '工作台加载失败，请检查项目文件是否完整。';
  });
  document.head.append(entry);
})();
