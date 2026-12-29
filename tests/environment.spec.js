const { test, expect, chromium } = require('@playwright/test');
const { mkdtemp, mkdir, writeFile, rm, access } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');

test('Chromium loads a temporary Manifest V3 extension', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'youtube-auto-skip-'));
  const extension = path.join(root, 'fixture');
  let context;
  try {
    await mkdir(extension);
    const manifest = {
      manifest_version: 3,
      name: 'MV3 smoke fixture',
      version: '1.0',
      background: { service_worker: 'worker.js' },
    };
    await writeFile(path.join(extension, 'manifest.json'), JSON.stringify(manifest));
    await writeFile(path.join(extension, 'worker.js'), '// Smoke test only.\n');

    context = await chromium.launchPersistentContext(path.join(root, 'profile'), {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    });
    console.log('Chromium', context.browser().version());
    const worker = context.serviceWorkers()[0] ??
      await context.waitForEvent('serviceworker', { timeout: 10000 });
    expect(worker.url()).toMatch(/^chrome-extension:\/\//);
    expect(await worker.evaluate(() => chrome.runtime.getManifest())).toMatchObject({
      manifest_version: 3,
      name: manifest.name,
    });
  } finally {
    try {
      await context?.close();
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  await expect(access(root)).rejects.toMatchObject({ code: 'ENOENT' });
});
