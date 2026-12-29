// Installed only with the separate browser-input build.
const busy = new Set();

async function pressSkip(tabId, documentId, ticket) {
  if (busy.has(tabId)) return false;
  busy.add(tabId);
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, '1.3');
    attached = true;
    // Attaching can resize the viewport. Ask the original document to hit-test again.
    const point = await chrome.tabs.sendMessage(tabId, { type: 'skipPoint', ticket }, { documentId });
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const input = { x: point.x, y: point.y, button: 'left', clickCount: 1 };
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
      { ...input, type: 'mousePressed', buttons: 1 });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
      { ...input, type: 'mouseReleased', buttons: 0 });
    return true;
  } catch {
    return false;
  } finally {
    if (attached) await chrome.debugger.detach(target).catch(() => {});
    busy.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.documentId ||
      sender.origin !== 'https://www.youtube.com' || !sender.url?.startsWith('https://www.youtube.com/') ||
      !Number.isInteger(sender.tab?.id) || message?.type !== 'pressSkip' ||
      !Number.isSafeInteger(message.ticket)) return;
  pressSkip(sender.tab.id, sender.documentId, message.ticket).then(respond);
  return true;
});
