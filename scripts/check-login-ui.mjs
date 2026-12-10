import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { wechatFixture } from './wechat-test-fixture.mjs';

export async function localLoginChecks(base) {
  const site = new URL(base).origin;
  const api = 'https://wechat.jobmap.invalid';
  const wx = await wechatFixture(site);
  const fixture = await fs.readFile(new URL('../data/cache/auth-qa.html', import.meta.url), 'utf8');
  const bundle = await fs.readFile(new URL('../data/cache/member-map.gz', import.meta.url));
  await wx.publish(bundle);
  async function intercept(page, url) {
    const pathname = new URL(url).pathname;
    await page.route(u => u.origin === site && u.pathname === pathname, route => route.fulfill({ contentType: 'text/html', body: fixture }));
    await page.route(api + '/**', async route => {
      const req = route.request();
      const result = await wx.request(new URL(req.url()).pathname, {
        method: req.method(), headers: await req.allHeaders(), body: req.postDataBuffer() || undefined,
      });
      await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) });
    });
  }
  async function getCode(person) {
    await wx.send(person, 'event', 'subscribe');
    return (await wx.send(person, 'text', '登录')).match(/\d{8}/)[0];
  }
  return {
    dispose: wx.dispose,
    async guestJourney(browser, viewport, kind) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const url = new URL('../wechat-preview/', base).href;
      try {
        await page.goto(url);
        assert(await page.locator('main[inert]').count());
        assert.equal(await page.locator('.apply-link[href], .role-fallback, .employer-item, [data-search][data-track]').count(), 0);
        const trigger = page.locator('.guest-cover');
        await trigger.click({ position: { x: 24, y: 150 } });
        await page.locator('.login-panel[open]').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('.login-panel').waitFor({ state: 'hidden' });
        const guestButton = page.locator('.guest-login');
        await guestButton.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('button', { name: '返回预览' }).click();
        await intercept(page, url);
        await page.goto(url + '?view=companies');
        const dialog = page.locator('.login-panel[open]');
        await dialog.waitFor();
        await dialog.getByLabel('公众号回复的验证码').fill('00000000');
        await dialog.getByRole('button', { name: '登录地图' }).click();
        await page.locator('.login-message').filter({ hasNotText: '正在验证' }).waitFor();
        assert.match(await page.locator('.login-message').innerText(), /验证码无效或已过期/);
        const code = await getCode('browser-' + kind);
        await dialog.getByLabel('公众号回复的验证码').fill(code);
        await dialog.getByRole('button', { name: '登录地图' }).click();
        await page.locator('.employer-directory:visible').waitFor();
        assert.equal(new URL(page.url()).searchParams.get('view'), 'companies');
        await page.reload();
        await page.locator('.employer-directory:visible').waitFor();
        await page.locator('.personal summary').click();
        await page.locator('[data-logout]').click();
        await page.locator('.guest-cover').waitFor();
        assert.equal(await page.locator('.apply-link[href]').count(), 0);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    },
    async member(page, url, person) {
      await intercept(page, url);
      const { token } = await (await wx.login(await getCode(person))).json();
      await page.addInitScript(({api, token}) => sessionStorage.setItem('jobmap.login:' + api, token), { api, token });
    },
  };
}
