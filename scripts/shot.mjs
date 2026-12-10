import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const base = process.env.BASE || 'http://127.0.0.1:4173/shenzhen-bme/';
const output = process.env.SHOTS || 'docs/shots';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch(process.env.CI ? { headless: true } : { channel: 'msedge', headless: true });
const local = ['127.0.0.1', 'localhost'].includes(new URL(base).hostname);
const login = local ? await (await import('./check-login-ui.mjs')).localLoginChecks(base) : null;
try {
  for (const [name, width, height] of [['desktop', 1300, 775], ['mobile', 390, 844]]) {
    if (login) await login.guestJourney(browser, { width, height }, name);
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.name));
    page.setDefaultTimeout(7500);
    if (login && process.env.JOBMAP_AUTH_REQUIRED === 'true') await login.member(page, base, 'full-' + name);
    const response = await page.goto(base);
    assert(response?.ok(), '无法打开实习地图');
    const shot = state => page.screenshot({ path: path.join(output, name + '-' + state + '.png') });
    const el = selector => page.locator(selector);
    const click = selector => el(selector).first().click();
    const count = () => el('.role-card:visible').count();
    const online = new URL(base).hostname.endsWith('github.io');
    if (online) await el('[data-basemap="amap"]').waitFor({ state: 'attached', timeout: 18000 });
    await el('.open-role:visible').first().waitFor();
    const initial = await count();
    assert(initial > 0);
    await shot('home');
    const query = el('[name=q]');
    await page.keyboard.press('/');
    assert(await query.evaluate(input => input === document.activeElement));
    const explicit = await el('.role-card[data-fit=explicit]').evaluateAll(rows => rows.map(row => row.id));
    assert(explicit.length > 0);
    for (const keyword of ['BME', '生医工', '生物医学工程']) {
      await query.fill(keyword);
      const ids = await el('.role-card:not([hidden])').evaluateAll(rows => rows.map(row => row.id));
      assert(explicit.every(id => ids.includes(id)), '漏搜明确专业岗位 ' + keyword);
    }
    await query.fill('JOBMAP-no-match-9876');
    assert.equal(await count(), 0);
    await el('.empty').waitFor();
    await query.fill('');
    if (await el('#oppo-sleep-sensing').count()) {
      await query.fill('OPPO');
      assert.equal(await el('.employer-marker[data-employer=oppo]:not([hidden])').count(), 1);
      await click('#oppo-sleep-sensing .open-role');
      assert.equal(new URL(page.url()).searchParams.get('job'), 'oppo-sleep-sensing');
      await shot('detail');
      const deep = await browser.newPage({ viewport: { width, height } });
      if (login && process.env.JOBMAP_AUTH_REQUIRED === 'true') await login.member(deep, base, 'deep-' + name);
      await deep.goto(page.url());
      await deep.locator('.role-detail[open] .apply-link').waitFor({ timeout: 6000 });
      await deep.close();
      await page.goBack();
      await el('.role-detail').waitFor({ state: 'hidden' });
      assert.equal(await query.inputValue(), 'OPPO');
      await query.fill('');
    }
    if (await el('.same-jobs:visible').count()) {
      const before = await count();
      await click('.same-jobs:visible');
      assert(await count() > before);
      await click('.same-jobs:visible');
      assert.equal(await count(), before);
    }
    await click('.save-role:visible');
    await click('[data-view=saved]');
    assert.equal(await count(), 1);
    await click('.save-role:visible');
    assert.equal(await count(), 0);
    await click('[data-view=jobs]');
    await click('.filters [data-resume]');
    await el('#resume-text').fill('Python 医学影像 计算机视觉');
    await click('.resume-form button');
    assert(await count() > 0);
    assert(!page.url().includes('Python'));
    await click('.reset');
    await click('.filter-toggle');
    await el('[name=level]').selectOption('3');
    assert(await count() < initial);
    await shot('filters');
    await click('[data-apply-filters]');
    await click('.reset');
    await click('.filter-toggle');
    await el('[name=level]').selectOption('2');
    await click('[data-apply-filters]');
    await click('.district-chip[data-district="南山区"]');
    if (await el('.city-more').isVisible()) {
      await click('.city-more');
      assert.equal(await el('.role-card:visible[data-district]').count(), 0);
      assert(await count() > 0);
      await click('.city-more');
    }
    assert.equal(await el('.role-card:visible:not([data-district="南山区"])').count(), 0);
    await click('.reset');
    await click('[data-view=companies]');
    await click('.employer-item:visible .select-employer');
    assert(await count() > 0);
    await click('.open-role:visible');
    await el('.role-detail[open] .apply-link').waitFor();
    await click('.role-detail .detail-head button');
    await click('.back');
    await click('[data-view=jobs]');
    if (name === 'mobile') await click('.mobile-switch');
    if (online) await el('[data-basemap="amap"]').waitFor();
    await el('.employer-marker:not([hidden]) button:visible').first().waitFor();
    const cluster = el('.cluster-head button:visible');
    if (await cluster.count()) {
      await cluster.first().click();
      await el('.cluster-menu[open]').waitFor();
      assert(await el('.cluster-menu > button').count() >= 2);
      await click('.cluster-menu .detail-head button');
    }
    const marker = el('.employer-marker:not([hidden]):not(.clustered):not(.cluster-head)[data-employer=bytedance] button');
    if (await marker.isVisible()) await marker.click();
    else {
      await click('.cluster-head button[aria-label*="字节跳动"]');
      await el('.cluster-menu > button').filter({hasText: '字节跳动'}).click();
    }
    await el('.employer-popover').waitFor();
    assert.equal(await el('#employer-title').innerText(), '字节跳动');
    assert.equal(await el('.role-card:not([hidden]):not([data-employer=bytedance])').count(), 0);
    await el('.employer-selected button').waitFor();
    await page.mouse.move(1, 1);
    await shot('company');
    await click('[data-locate]');
    await click('.close-employer');
    if (name === 'mobile') await click('.mobile-switch');
    assert.equal(await count(), initial);
    assert.deepEqual(errors, []);
    console.log(name, await el('.role-card:not([hidden])').count(), 'jobs,', initial, 'visible groups,', await el('.employer-marker:not([hidden])').count(), 'pins, all checks passed');
    await page.close();
  }
} finally {
  await browser.close();
  await login?.dispose();
}
