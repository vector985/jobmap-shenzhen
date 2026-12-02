import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const base = process.env.BASE || 'http://127.0.0.1:4173';
const output = 'docs/shots';
await fs.mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const response = await page.goto(base);
    if (!response?.ok()) throw new Error('无法打开深圳生医工实习地图');
    await page.getByRole('searchbox').waitFor();
    await page.screenshot({ path: path.join(output, 'v11-bme-' + name + '.png') });
    await page.close();
  }
} finally {
  await browser.close();
}
