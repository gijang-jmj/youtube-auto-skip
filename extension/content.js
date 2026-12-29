(() => {
  const browserInput = chrome.runtime.getManifest().permissions.includes('debugger');
  let ticket = 0;
  let inputFailed = false;
  const skipClass = ':is(.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button)';
  const control = ':is(button, [role="button"])';
  const skipSlot = ':is(.ytp-skip-ad, .ytp-ad-skip-button-slot, .ytp-ad-skip-button-container)';
  const skipSelector = [skipClass + control, skipClass + ' ' + control, skipSlot + ' ' + control].join(',');
  const skipLabel = /^(?:skip(?: ads?)?|(?:광고\s*)?건너뛰기|(?:広告を?)?スキップ)$/i;
  const attributes = ['class', 'style', 'disabled', 'aria-disabled', 'hidden', 'aria-hidden', 'inert', 'role', 'aria-label'];
  const playerEvents = ['loadedmetadata', 'transitionend', 'animationend'];
  let enabled = false;
  let muteAds = false;
  let audio = null;
  let player = null;
  let previousPlayer;
  let videoId;
  let parentNode;
  let clicked = false;
  let pendingFrame = 0;
  let pendingTimer = 0;
  let source = '';
  let position = '';

  function releaseAudio() {
    if (!audio) return;
    const { media, changedByUs } = audio;
    media.removeEventListener('volumechange', respectUser);
    audio = null;
    // Never change volume or unmute a video originally muted by the user.
    if (changedByUs && media.muted) media.muted = false;
  }

  function respectUser() {
    if (audio && !audio.media.muted) audio.changedByUs = false;
  }

  function syncAudio(media) {
    if (audio?.media === media) return;
    releaseAudio();
    if (!media) return;
    audio = { media, changedByUs: !media.muted };
    media.addEventListener('volumechange', respectUser);
    if (!media.muted) media.muted = true;
  }

  function available(button) {
    if (button.closest('[disabled], :disabled, [aria-disabled="true"], [hidden], [inert]')) {
      return false;
    }
    if (!button.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height || getComputedStyle(button).pointerEvents === 'none') return false;
    // aria-hidden affects accessibility, not mouse input. Check the actual hit target.
    if (button.closest('[aria-hidden="true"]')) {
      const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (!button.contains(target)) return false;
    }
    return true;
  }

  function candidates() {
    return [...player.querySelectorAll(skipSelector)].filter(button => {
      if (!(button instanceof HTMLElement)) return false;
      if (button.matches(skipClass)) return true;
      const label = button.getAttribute('aria-label') || button.textContent;
      return skipLabel.test(label.trim());
    });
  }

  function inAd() {
    return player?.matches('.ad-showing, .ad-interrupting');
  }

  function cancelPending() {
    cancelAnimationFrame(pendingFrame);
    clearTimeout(pendingTimer);
    pendingFrame = pendingTimer = 0;
  }

  function hitPoint(button) {
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const target = document.elementFromPoint(x, y);
    if (!target || !button.contains(target) || target.closest('a, button, [role="button"]') !== button) return null;
    return { x, y };
  }

  function clickReadyControl() {
    cancelPending();
    if (!enabled || clicked || !chrome.runtime?.id || !player?.isConnected || !inAd()) return;
    const button = candidates().find(available);
    if (!button || (browserInput && !hitPoint(button))) return;
    clicked = true;
    if (!browserInput) {
      button.click();
      return;
    }
    const current = ++ticket;
    chrome.runtime.sendMessage({ type: 'pressSkip', ticket: current }).catch(() => false).then(sent => {
      if (current === ticket) inputFailed = !sent;
    });
  }

  function resetAd() {
    cancelPending();
    ticket++;
    inputFailed = false;
    clicked = false;
    source = '';
    position = '';
  }

  function inspect() {
    if ((!enabled && !muteAds) || !player?.isConnected) return;
    if (!chrome.runtime?.id) {
      setOptions(false, false);
      return;
    }
    if (!inAd()) {
      releaseAudio();
      resetAd();
      return;
    }

    // A pod can keep both the player and the skip button between ads.
    const media = player.querySelector('video.html5-main-video') || player.querySelector('video');
    syncAudio(muteAds ? media : null);
    if (!enabled) return;
    const nextSource = media?.getAttribute('src') || media?.currentSrc;
    const badge = player.querySelector('.ytp-ad-position-text, .ytp-ad-simple-ad-badge');
    const nextPosition = badge?.textContent.match(/(\d+)\s*(?:of|\/|개?\s*중)\s*(\d+)/i)?.slice(1).join('/');
    // Prefer the pod counter. The media URL may change a render later.
    if (position ? nextPosition && position !== nextPosition
                 : source && nextSource && source !== nextSource) {
      resetAd();
    }
    if (nextSource) source = nextSource;
    if (nextPosition) position = nextPosition;
    if (clicked || pendingFrame || !candidates().some(b => available(b) && (!browserInput || hitPoint(b)))) return;
    // Re-resolve after the player finishes wiring or replacing its button.
    pendingFrame = requestAnimationFrame(clickReadyControl);
    pendingTimer = setTimeout(clickReadyControl, 100); // Background tabs may suspend frames.
  }

  const controls = new MutationObserver(inspect);
  const state = new MutationObserver(records => {
    // Both ad markers can change in the same render.
    if (records.some(record => !/(?:^|\s)ad-(?:showing|interrupting)(?:\s|$)/.test(record.oldValue))) resetAd();
    watchControls();
  });

  function watchControls() {
    controls.disconnect();
    if (inAd()) {
      controls.observe(player, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: [...attributes, 'src'],
      });
    }
    inspect();
  }

  // Monitor only direct ancestor changes once the player has appeared.
  const tree = new MutationObserver(() => {
    if (!player && !document.getElementById('movie_player')) return;
    if (!player || !player.isConnected || player.id !== 'movie_player' ||
        player.parentNode !== parentNode) bindPlayer();
    else if (inAd()) inspect();
  });
  function unbind() {
    cancelPending();
    tree.disconnect();
    state.disconnect();
    controls.disconnect();
    for (const event of playerEvents) {
      player?.removeEventListener(event, inspect, true);
    }
  }

  function bindPlayer() {
    if (!enabled && !muteAds) return;
    const next = document.getElementById('movie_player');
    const nextId = new URL(location.href).searchParams.get('v');
    unbind();
    if (next !== previousPlayer?.deref() || videoId !== nextId) {
      releaseAudio();
      resetAd();
    }
    player = next;
    previousPlayer = player ? new WeakRef(player) : undefined;
    videoId = nextId;
    parentNode = player?.parentNode;
    if (!player) {
      tree.observe(document, { childList: true, subtree: true });
      return;
    }
    for (let parent = player.parentNode; parent; parent = parent.parentNode) {
      tree.observe(parent, { childList: true, attributes: true, attributeFilter: attributes });
    }
    state.observe(player, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    for (const event of playerEvents) {
      player.addEventListener(event, inspect, true);
    }
    watchControls();
  }

  function setOptions(skip, mute) {
    enabled = skip;
    muteAds = mute;
    if (enabled || muteAds) {
      document.addEventListener('yt-navigate-finish', bindPlayer);
      document.addEventListener('fullscreenchange', bindPlayer);
      bindPlayer();
    } else {
      document.removeEventListener('yt-navigate-finish', bindPlayer);
      document.removeEventListener('fullscreenchange', bindPlayer);
      unbind();
      releaseAudio();
      player = null;
      parentNode = null;
    }
  }

  // Popup diagnostics are read on demand. No URLs, page text or history are stored.
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (browserInput && message?.type === 'skipPoint') {
      if (!enabled || !clicked || ticket !== message.ticket || !player?.isConnected || !inAd()) return respond(null);
      const button = candidates().find(available);
      return respond(button ? hitPoint(button) : null);
    }
    if (message?.type !== 'skipStatus') return;
    if (!enabled || !player?.isConnected || !inAd()) return respond(null);
    const buttons = candidates();
    if (!buttons.length) return respond('noButton');
    if (inputFailed) return respond('inputFailed');
    if (!buttons.some(b => available(b) && (!browserInput || hitPoint(b)))) return respond('notReady');
    respond(clicked ? 'stillVisible' : null);
  });

  const settings = {};
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || (!changes.enabled && !changes.muteAds)) return;
    if (changes.enabled) settings.enabled = changes.enabled.newValue !== false;
    if (changes.muteAds) settings.muteAds = changes.muteAds.newValue === true;
    if ('enabled' in settings && 'muteAds' in settings) setOptions(settings.enabled, settings.muteAds);
  });
  chrome.storage.local.get({ enabled: true, muteAds: false }).then(initial => {
    settings.enabled ??= initial.enabled === true;
    settings.muteAds ??= initial.muteAds === true;
    setOptions(settings.enabled, settings.muteAds);
  }).catch(() => setOptions(false, false));
})();
