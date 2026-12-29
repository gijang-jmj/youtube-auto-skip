const { test: base, expect, chromium } = require('@playwright/test');
const { mkdtemp, rm, cp, copyFile, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');

const extension = path.resolve(process.env.TEST_EXTENSION_DIR || 'extension');
const fixture = path.join(__dirname, 'fixtures', 'player.html');
async function launch(profile, directory = extension) {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory],
  });
  await context.route('https://www.youtube.com/**', route =>
    route.fulfill({ path: fixture, contentType: 'text/html' }));
  return context;
}

async function openPopup(context) {
  const popup = await context.newPage();
  await popup.goto('chrome://extensions/');
  const info = await popup.evaluate(async () =>
    (await chrome.developerPrivate.getExtensionsInfo()).find(item => item.name === 'YouTube Auto Skip'));
  expect(info?.version).toBe(require('../package.json').version);
  await popup.goto('chrome-extension://' + info.id + '/popup.html');
  await expect(popup.locator('#enabled')).toBeEnabled();
  return popup;
}

const test = base.extend({
  browserInput: [false, { option: true }],
  profile: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'auto-skip-'));
    try { await use(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5 }); }
  },
  context: async ({ profile, browserInput }, use) => {
    let directory = extension;
    if (browserInput) {
      directory = process.env.TEST_INPUT_DIR || path.join(profile, 'browser-input');
      if (!process.env.TEST_INPUT_DIR) {
        await cp(extension, directory, { recursive: true });
        await copyFile('variants/input/background.js', path.join(directory, 'background.js'));
        const manifest = require('../extension/manifest.json');
        await writeFile(path.join(directory, 'manifest.json'), JSON.stringify({
          ...manifest, permissions: ['storage', 'debugger'], background: { service_worker: 'background.js' },
        }));
      }
    }
    const context = await launch(profile, directory);
    try { await use(context); } finally { await context.close(); }
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0];
    await page.goto('https://www.youtube.com/watch?v=local');
    await use(page);
  },
  popup: async ({ context }, use) => use(await openPopup(context)),
});

test.describe('browser input', () => {
  test.use({ browserInput: true });

  test('one trusted skip resumes playback and detaches from the tab', async ({ page, context }) => {
    await page.evaluate(() => {
      document.addEventListener('click', event => { accept = event.isTrusted; }, true);
      startAd();
    });
    await count(page, 1);
    expect(await page.evaluate(() => clicks[0].trusted)).toBe(true);
    await expect(page.locator('video')).toHaveAttribute('data-segment', 'main');
    await expect.poll(() => page.evaluate(() => video.currentTime)).toBeGreaterThan(0);
    await unchanged(page, 1);
    const worker = context.serviceWorkers()[0];
    await expect.poll(() => worker.evaluate(async () => {
      // Playwright itself keeps TargetInfo.attached true. Check this extension's session.
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      try {
        await chrome.debugger.sendCommand({ tabId: tab.id }, 'Page.getLayoutMetrics');
        return false;
      } catch (error) {
        return /not attached/i.test(error.message);
      }
    })).toBe(true);
  });

  test('does not click an overlay or a disabled button', async ({ page }) => {
    await page.evaluate(() => {
      const cover = document.createElement('button');
      cover.id = 'cover';
      cover.style = 'position:fixed;inset:0;z-index:99;width:100%;height:100%';
      document.body.append(cover);
      startAd();
    });
    await unchanged(page);
    await page.evaluate(() => { button.disabled = true; document.querySelector('#cover').remove(); });
    await unchanged(page);
    await page.evaluate(() => { button.disabled = false; });
    await count(page, 1);
    expect(await page.evaluate(() => clicks[0])).toEqual({ trusted: true, label: 'Skip' });
    await unchanged(page, 1);
  });
});

async function count(page, expected) {
  await expect.poll(() => page.evaluate(() => clicks.length)).toBe(expected);
}

async function unchanged(page, expected = 0) {
  // Allow storage events and mutation callbacks to run before asserting absence.
  await page.waitForTimeout(180);
  expect(await page.evaluate(() => clicks.length)).toBe(expected);
}

test('no action outside ads or on unrelated buttons', async ({ page }) => {
  await unchanged(page);
  await page.evaluate(() => {
    button.className = 'advertiser-link';
    document.body.append(Object.assign(document.createElement('button'), { className: 'ytp-skip-ad-button' }));
    startAd();
  });
  await unchanged(page);
});

test('an unskippable ad plays without media changes', async ({ page }) => {
  await page.evaluate(async () => {
    button.remove();
    startAd();
    await video.play();
  });
  await expect.poll(() => page.evaluate(() => video.currentTime)).toBeGreaterThan(0);
  expect(await page.evaluate(() => [video.muted, video.volume, video.playbackRate, video.paused]))
    .toEqual([false, 0.37, 1, false]);
  await unchanged(page);
});

test('visible button in an accessibility-hidden ancestor is still clickable', async ({ page }) => {
  await page.evaluate(() => {
    button.parentNode.setAttribute('aria-hidden', 'true');
    accept = true;
    startAd();
  });
  await count(page, 1);
  await expect(page.locator('video')).toHaveAttribute('data-segment', 'main');
});

test('a skip slot can contain an unbranded button with a changing label', async ({ page }) => {
  await page.evaluate(() => {
    button.parentNode.className = 'ytp-ad-skip-button-slot';
    button.className = 'ytp-button';
    button.textContent = '5';
    startAd();
  });
  await unchanged(page);
  await page.evaluate(() => button.setAttribute('aria-label', '광고 건너뛰기'));
  await count(page, 1);
});

test('ad-interrupting player with a nested skip control and no ad-showing', async ({ page }) => {
  await page.evaluate(() => {
    button.className = 'ytp-button';
    button.parentNode.className = 'ytp-skip-ad-button';
    button.textContent = '広告をスキップ';
    player.classList.add('ad-interrupting');
  });
  await count(page, 1);
  await page.evaluate(() => startAd());
  await unchanged(page, 1);
});

test('skip label alone, unrelated CTA and unavailable targets cannot trigger a click', async ({ page }) => {
  await page.evaluate(() => {
    button.className = 'ytp-button';
    button.textContent = 'Skip';
    const slot = document.createElement('div');
    slot.className = 'ytp-ad-skip-button-slot';
    slot.innerHTML = '<button>Visit advertiser</button><button disabled>Skip ad</button>';
    player.append(slot);
    startAd();
  });
  await unchanged(page);
});

test('waits for all disabled and visibility constraints to clear', async ({ page }) => {
  await page.evaluate(() => {
    button.disabled = true;
    button.ariaDisabled = 'true';
    button.hidden = true;
    button.parentNode.style.opacity = '0';
    button.style.pointerEvents = 'none';
    startAd();
  });
  for (const change of [
    () => { button.disabled = false; },
    () => { button.ariaDisabled = 'false'; },
    () => { button.hidden = false; },
    () => { button.parentNode.style.opacity = '1'; },
  ]) {
    await page.evaluate(change);
    await unchanged(page);
  }
  await page.evaluate(() => { button.style.pointerEvents = 'auto'; });
  await count(page, 1);
});

test('rejected click stays untrusted, no retry after re-render or toggle', async ({ page, popup }) => {
  await page.evaluate(() => startAd());
  await count(page, 1);
  expect(await page.evaluate(() => [clicks[0].trusted, player.classList.contains('ad-showing')]))
    .toEqual([false, true]);
  await page.evaluate(() => {
    button.replaceWith(button.cloneNode(true));
    player.classList.add('ytp-fullscreen');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await popup.locator('#enabled').uncheck();
  await popup.locator('#enabled').check();
  await unchanged(page, 1);
});

test('accepted click ends the simulated ad and main frames advance', async ({ page }) => {
  await page.evaluate(() => { accept = true; startAd(); });
  await count(page, 1);
  await expect(page.locator('video')).toHaveAttribute('data-segment', 'main');
  await expect(page.locator('#movie_player')).not.toHaveClass(/ad-showing/);
  await expect.poll(() => page.evaluate(() => video.currentTime)).toBeGreaterThan(0);
});

test('popup distinguishes a missing, disabled and still visible button', async ({ page, popup }) => {
  await page.bringToFront();
  async function check(state) {
    await popup.reload();
    const expected = await popup.evaluate(key => chrome.i18n.getMessage(key), state);
    expect(expected).toBeTruthy();
    await expect(popup.locator('#skipStatus')).toHaveText(expected);
    await expect(popup.locator('#skipStatus')).toBeVisible();
  }
  await page.evaluate(() => { button.remove(); startAd(); });
  await check('noButton');
  await page.evaluate(() => { button.disabled = true; player.append(button); });
  await check('notReady');
  await page.evaluate(() => { button.disabled = false; });
  await count(page, 1);
  await check('stillVisible');
  await unchanged(page, 1);
});

test('waits for player setup before pressing the live button once', async ({ page }) => {
  await page.evaluate(() => {
    startAd();
    queueMicrotask(() => {
      button.replaceWith(button.cloneNode(true));
      accept = true;
    });
  });
  await count(page, 1);
  await expect(page.locator('video')).toHaveAttribute('data-segment', 'main');
});

test('ad pod, later mid-roll and same-frame ad transition', async ({ page }) => {
  await page.evaluate(() => { badge.textContent = 'Ad 1 of 2'; startAd(); });
  await count(page, 1);
  await page.evaluate(() => { badge.textContent = 'Ad 2 of 2'; });
  await count(page, 2);
  await page.evaluate(() => endAd());
  await unchanged(page, 2);
  await page.evaluate(() => startAd());
  await count(page, 3);
  await page.evaluate(() => { endAd(); startAd(); });
  await count(page, 4);
});

test('late player and SPA replacement detach old observers', async ({ page }) => {
  await page.evaluate(() => player.remove());
  await unchanged(page);
  await page.evaluate(() => { startAd(); document.body.append(player); });
  await count(page, 1);
  await page.evaluate(() => {
    history.pushState({}, '', '/watch?v=another');
    player.replaceWith(player.cloneNode(true));
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await count(page, 2);
  await page.evaluate(() => { endAd(); startAd(); });
  await unchanged(page, 2);
});

test('a delayed media URL update does not double-click the same pod position', async ({ page }) => {
  await page.evaluate(() => {
    video.src = 'data:video/webm,first';
    badge.textContent = '광고 2개 중 1개';
    startAd();
  });
  await count(page, 1);
  await page.evaluate(() => { badge.textContent = '광고 2개 중 2개'; });
  await count(page, 2);
  await page.evaluate(() => { video.src = 'data:video/webm,second'; });
  await unchanged(page, 2);
});

test('hidden player and SPA reuse of the same player', async ({ page }) => {
  await page.evaluate(() => { document.body.hidden = true; startAd(); });
  await unchanged(page);
  await page.evaluate(() => { document.body.hidden = false; });
  await count(page, 1);
  await page.evaluate(() => {
    history.pushState({}, '', '/watch?v=next');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await count(page, 2);
});

for (const [label, name] of [
  ['광고 건너뛰기', 'ytp-skip-ad-button'],
  ['Skip ad', 'ytp-ad-skip-button-modern'],
  ['広告をスキップ', 'ytp-ad-skip-button'],
]) {
  test('late localized control ' + label, async ({ page }) => {
    await page.evaluate(() => { button.remove(); startAd(); });
    await unchanged(page);
    await page.evaluate(([label, name]) => {
      button.textContent = label;
      button.className = name;
      player.append(button);
    }, [label, name]);
    await count(page, 1);
  });
}

test('theater, fullscreen and a second active tab', async ({ page, context }) => {
  await page.bringToFront();
  await page.evaluate(async () => {
    player.classList.add('ytp-big-mode');
    await player.requestFullscreen();
    startAd();
  });
  await count(page, 1);
  await page.evaluate(async () => { endAd(); await document.exitFullscreen(); });
  const other = await context.newPage();
  await other.bringToFront();
  await page.evaluate(() => startAd());
  await count(page, 2);
});

test('popup defaults, live disable and re-enable, light/dark layout', async ({ page, popup }) => {
  await expect(popup.locator('#enabled')).toBeChecked();
  await expect(popup.locator('#muteAds')).not.toBeChecked();
  for (const mode of ['light', 'dark']) {
    await popup.emulateMedia({ colorScheme: mode });
    await expect(popup.locator('body')).toHaveCSS('background-color',
      mode === 'light' ? 'rgb(255, 255, 255)' : 'rgb(32, 33, 38)');
    await popup.locator('body').screenshot({ path: 'test-results/popup-' + mode + '.png' });
  }
  await popup.locator('#enabled').uncheck();
  await unchanged(page);
  await page.evaluate(() => startAd());
  await unchanged(page);
  await popup.locator('#enabled').check();
  await count(page, 1);
});

test('local settings survive Chromium restart', async ({ profile, context, popup }) => {
  await popup.locator('#enabled').uncheck();
  await popup.locator('#muteAds').check();
  await expect.poll(() => popup.evaluate(() => chrome.storage.local.get())).toEqual({
    enabled: false, muteAds: true,
  });
  await context.close();
  const next = await launch(profile);
  try {
    const restored = await openPopup(next);
    await expect(restored.locator('#enabled')).not.toBeChecked();
    await expect(restored.locator('#muteAds')).toBeChecked();
  } finally {
    await next.close();
  }
});

test('optional mute works without skipping and restores volume at ad end', async ({ page, popup }) => {
  await popup.locator('#enabled').uncheck();
  await popup.locator('#muteAds').check();
  await unchanged(page);
  await page.evaluate(() => startAd());
  await expect(page.locator('video')).toHaveJSProperty('muted', true);
  await unchanged(page);
  await page.evaluate(() => endAd());
  await expect(page.locator('video')).toHaveJSProperty('muted', false);
  expect(await page.evaluate(() => video.volume)).toBe(0.37);
});

test('mute respects initial mute and user adjustments', async ({ page, popup }) => {
  await popup.locator('#muteAds').check();
  await page.evaluate(() => { video.muted = true; startAd(); });
  await count(page, 1);
  await page.evaluate(() => endAd());
  await unchanged(page, 1);
  expect(await page.evaluate(() => video.muted)).toBe(true);
  await page.evaluate(() => { video.muted = false; startAd(); });
  await expect(page.locator('video')).toHaveJSProperty('muted', true);
  await page.evaluate(() => { video.muted = false; video.volume = 0.71; });
  await unchanged(page, 2);
  await page.evaluate(() => { video.muted = true; endAd(); });
  await unchanged(page, 2);
  expect(await page.evaluate(() => [video.muted, video.volume])).toEqual([true, 0.71]);
});

test('mute is released on toggle, media replacement and player removal', async ({ page, popup }) => {
  await page.evaluate(() => startAd());
  await popup.locator('#muteAds').check();
  await expect(page.locator('video')).toHaveJSProperty('muted', true);
  await popup.locator('#muteAds').uncheck();
  await expect(page.locator('video')).toHaveJSProperty('muted', false);
  await popup.locator('#muteAds').check();
  await expect(page.locator('video')).toHaveJSProperty('muted', true);
  await page.evaluate(() => {
    window.newMedia = document.createElement('video');
    video.replaceWith(window.newMedia);
  });
  await expect(page.locator('video')).toHaveJSProperty('muted', true);
  expect(await page.evaluate(() => video.muted)).toBe(false);
  await page.evaluate(() => player.remove());
  await expect.poll(() => page.evaluate(() => window.newMedia.muted)).toBe(false);
});
