(async () => {
  const access = document.querySelector('.guest-access');
  const { origin, edition, prefix, app } = access.dataset;
  const panel = access.querySelector('.login-panel');
  const openButton = access.querySelector('.guest-login');
  const message = panel.querySelector('.login-message');
  const form = panel.querySelector('.otp-form');
  const sessionKey = 'jobmap.login:' + origin;
  let token = '';
  try { token = sessionStorage.getItem(sessionKey) || ''; } catch { /* Preview works without storage. */ }

  const open = () => { if (!panel.open) panel.showModal(); };
  openButton.onclick = open;
  access.querySelector('.guest-cover').onclick = open;
  panel.addEventListener('close', () => openButton.focus());
  const api = (path, options = {}) => fetch(origin + path, {
    cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit',
    signal: AbortSignal.timeout(12000), ...options,
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers },
  });
  function forget() {
    token = '';
    try { sessionStorage.removeItem(sessionKey); } catch { /* Already cleared. */ }
  }

  if (form) form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('button');
    if (submit.disabled) return;
    submit.disabled = true;
    message.textContent = '正在验证…';
    try {
      const result = await api('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: form.elements.code.value.trim() }) });
      if (!result.ok) {
        message.textContent = result.status === 401 ? '验证码无效或已过期，请向公众号重新发送“登录”。'
          : result.status === 429 ? '尝试次数过多，请在 5 分钟后再试。' : '登录服务暂时无法连接，请稍后再试。';
        form.elements.code.select();
        return;
      }
      const session = await result.json();
      try { sessionStorage.setItem(sessionKey, session.token); }
      catch { message.textContent = '请允许本网站使用会话存储，再重新获取验证码。'; return; }
      location.reload();
    } catch { message.textContent = '网络连接失败，请重试。'; }
    finally { submit.disabled = false; }
  };

  if (origin && token) {
    try {
      const info = await api('/api/session');
      if (!info.ok) throw Object.assign(Error('session'), { status: info.status });
      const session = await info.json();
      const result = await api('/api/maps/' + edition);
      if (!result.ok) throw Object.assign(Error('map'), { status: result.status });
      const html = (await result.text()).replaceAll('src="__JOBMAP__/assets/', 'src="' + prefix + 'assets/');
      const page = new DOMParser().parseFromString(html, 'text/html');
      document.body.replaceChildren(...page.body.children);
      document.body.dataset.account = session.person;
      let leaving = false;
      function leave() {
        if (leaving) return;
        leaving = true;
        document.body.inert = true;
        forget();
        location.reload();
      }
      const logout = document.querySelector('[data-logout]');
      logout.onclick = async () => {
        logout.disabled = true;
        try { await api('/api/logout', { method: 'POST' }); } finally { leave(); }
      };
      let validating = false;
      async function validate() {
        if (leaving || validating || document.hidden) return;
        validating = true;
        try { if (!(await api('/api/session')).ok) leave(); } catch { leave(); }
        finally { validating = false; }
      }
      setTimeout(leave, Math.max(0, session.expires - Date.now()));
      setInterval(validate, 60_000);
      document.addEventListener('visibilitychange', validate);
      addEventListener('pageshow', event => { if (event.persisted) validate(); });
      const script = document.createElement('script');
      script.src = prefix + 'assets/' + app;
      script.onerror = leave;
      document.body.append(script);
      return;
    } catch (error) {
      forget();
      message.textContent = error.status === 401 ? '登录已失效，请重新获取验证码。' :
        '暂时无法读取完整地图，请刷新页面后重试。';
      open();
    }
  }

  // Only render public points. No job-detail, search or bookmarking handlers run in preview.
  const counts = new Map([...document.querySelectorAll('.employer-marker')].map(el => [el.dataset.employer, Number(el.dataset.previewCount)]));
  setupEmployerMap(() => {})({ counts, selected: '' });
  if (location.search) open();
})();
