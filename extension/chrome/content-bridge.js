(() => {
  const allowedHosts = new Set(['mini-alexa-v2.onrender.com', 'localhost', '127.0.0.1']);
  if (!allowedHosts.has(location.hostname)) return;

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const request = event.data;
    if (!request || request.source !== 'mini-alexa-app' || request.type !== 'MINI_ALEXA_EXTENSION_REQUEST') return;
    if (typeof request.requestId !== 'string' || request.requestId.length > 80) return;

    chrome.runtime.sendMessage({
      type: 'MINI_ALEXA_EXECUTE',
      requestId: request.requestId,
      action: request.action,
      args: request.args && typeof request.args === 'object' ? request.args : {},
    }, (response) => {
      const runtimeError = chrome.runtime.lastError;
      window.postMessage({
        source: 'mini-alexa-extension',
        type: 'MINI_ALEXA_EXTENSION_RESPONSE',
        requestId: request.requestId,
        response: runtimeError
          ? { success: false, code: 'extension_unavailable', message: 'The Mini Alexa extension is not responding. Open its toolbar popup and authorize a tab.' }
          : response,
      }, location.origin);
    });
  });
})();