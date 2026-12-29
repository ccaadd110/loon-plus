async function testPanelNavigation() {
  const selector = '#gbf-cache-beta';
  const box = document.querySelector(selector);
  const check = label => {
    if (document.querySelectorAll(selector).length !== 1 || !box.isConnected) throw Error('lost ' + label);
    if (box.getBoundingClientRect().width < 1 || getComputedStyle(box).visibility !== 'visible') {
      throw Error('hidden ' + label);
    }
  };
  for (let i = 1; i <= 6; i++) {
    box.remove();
    location.hash = i % 2 ? 'quest/assist' : 'mypage';
    await wait();
    check('jump ' + i);
  }
  for (const name of ['pageshow','popstate','visibilitychange']) {
    box.style.display = 'none';
    const target = name === 'visibilitychange' ? document : window;
    target.dispatchEvent(new Event(name));
    await wait();
    check(name);
  }
  box.hidden = true;
  await wait();
  check('hidden attribute');
  if (box.hidden) throw Error('hidden on return');
}
