import { access } from 'node:fs/promises';
import { chromium } from 'playwright-core';

export async function browser() {
  const paths = [process.env.CHROME_BIN, chromium.executablePath(), '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  for (const executablePath of paths) {
    try {
      await access(executablePath);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    return chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }
  throw new Error('验收环境缺少 Chromium');
}

export async function handset(chrome, origin) {
  const context = await chrome.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    serviceWorkers: 'block'
  });
  try {
    const page = await context.newPage();
    const traced = await context.newCDPSession(page);
    await traced.send('Network.enable');
    await traced.send('Network.setCacheDisabled', { cacheDisabled: true });
    await traced.send('Network.emulateNetworkConditions', {
      offline: false, latency: 75, downloadThroughput: 195000, uploadThroughput: 88000
    });
    await traced.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await page.addInitScript(() => {
      globalThis.shiftEntries = [];
      new PerformanceObserver(records => {
        for (const entry of records.getEntries()) {
          if (!entry.hadRecentInput) globalThis.shiftEntries.push(entry.value);
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    return { page, context };
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function profile(page, phase) {
  const view = await page.evaluate(() => ({
    resources: performance.getEntriesByType('resource').map(resource => ({
      path: new URL(resource.name).pathname,
      start: Math.round(resource.startTime),
      bytes: resource.decodedBodySize,
      transfer: resource.transferSize
    })),
    selectableAt: Math.round(performance.now()),
    firstPaint: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
    cls: globalThis.shiftEntries.reduce((left, right) => left + right, 0)
  }));
  const scripts = view.resources.filter(record => record.path.endsWith('.js'));
  const api = view.resources.filter(record => record.path.startsWith('/api/'));
  const stats = records => ({
    count: records.length, bytes: records.reduce((sum, record) => sum + record.bytes, 0),
    transfer: records.reduce((sum, record) => sum + record.transfer, 0)
  });
  return { phase, scripts: stats(scripts), api: stats(api), ...view };
}
