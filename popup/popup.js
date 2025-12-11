// Popup script: receives tweet text from content script and displays it

(function () {
  const tweetTextEl = document.getElementById('tweet-text');
  const closeBtn = document.getElementById('close-btn');

  // Listen for messages from the content script
  window.addEventListener('message', (event) => {
    try {
      const data = event.data;
      if (data && data.type === 'rnv:tweet') {
        const text = data.text || 'No tweet text available';
        if (tweetTextEl) {
          tweetTextEl.textContent = text;
        }
      }
    } catch (err) {
      console.warn('RNV popup: error handling message', err);
    }
  });

  // Close button handler
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      try {
        // Send close message to parent window (content script)
        window.parent.postMessage({
          type: 'rnv:close'
        }, '*');
      } catch (err) {
        console.warn('RNV popup: error sending close message', err);
      }
    });
  }

  // Initial ready message (optional - content script will post text anyway)
  try {
    window.parent.postMessage({
      type: 'rnv:ready'
    }, '*');
  } catch (err) {
    // ignore
  }
})();
