// Content script for Twitter: injects a "Real News Validator" menu item into the caret menu
// and opens an iframe popup with the tweet text when clicked.

// Helper: safe runtime URL getter for both chrome and browser
const runtime = (typeof browser !== 'undefined') ? browser.runtime : chrome.runtime;

(function () {
  const POPUP_CONTAINER_ID = 'rnv-popup-container';
  const POPUP_IFRAME_ID = 'rnv-popup-iframe';

  // Create or reuse popup container
  function ensurePopupContainer() {
    let c = document.getElementById(POPUP_CONTAINER_ID);
    if (c) return c;

    c = document.createElement('div');
    c.id = POPUP_CONTAINER_ID;
    // basic container positioning; iframe is styled with CSS from popup/popup.css too
    Object.assign(c.style, {
      position: 'fixed',
      top: '12px',
      right: '12px',
      zIndex: String(2147483647),
      pointerEvents: 'auto'
    });
    document.body.appendChild(c);

    // Listen for close requests from the iframe
    window.addEventListener('message', (event) => {
      try {
        const data = event.data || {};
        if (data && data.type === 'rnv:close') {
          removePopup();
        }
      } catch (err) {
        // ignore
      }
    });

    return c;
  }

  function removePopup() {
    const c = document.getElementById(POPUP_CONTAINER_ID);
    if (c) c.remove();
  }

  function openPopupWithText(text) {
    const container = ensurePopupContainer();

    // Reuse existing iframe if present
    let iframe = document.getElementById(POPUP_IFRAME_ID);
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = POPUP_IFRAME_ID;
      iframe.src = runtime.getURL('popup/popup.html');
      // visual size; popup/popup.css will style contents inside iframe
      Object.assign(iframe.style, {
        width: '360px',
        height: '220px',
        border: '0',
        boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
        borderRadius: '8px',
        overflow: 'hidden'
      });
      container.appendChild(iframe);
    }

    // Post text once iframe has loaded (or immediately if already loaded)
    function postText() {
      try {
        iframe.contentWindow.postMessage({
          type: 'rnv:tweet',
          text: text || ''
        }, '*');
      } catch (err) {
        console.warn('RNV: failed to post message to iframe', err);
      }
    }

    if (iframe.contentWindow && iframe.contentDocument && iframe.contentDocument.readyState === 'complete') {
      postText();
    } else {
      iframe.addEventListener('load', () => {
        postText();
      }, { once: true });
    }
  }

  // Finds the tweet text given the caret button that opened the menu.
  function findTweetTextForButton(button) {
    if (!button) return null;

    // Try locating an ancestor article or tweet container
    let article = button.closest('article') || button.closest('[data-testid="tweet"]') || null;
    if (article) {
      const t = article.querySelector('[data-testid="tweetText"]');
      if (t) return t.innerText.trim();
    }

    // fallback: search all tweetText elements and choose the one overlapping vertically with the button
    const texts = Array.from(document.querySelectorAll('[data-testid="tweetText"]'));
    if (texts.length === 1) return texts[0].innerText.trim();

    const btnRect = button.getBoundingClientRect();
    for (let t of texts) {
      const r = t.getBoundingClientRect();
      // vertical overlap heuristic
      if (!(r.bottom < btnRect.top || r.top > btnRect.bottom)) {
        return t.innerText.trim();
      }
    }

    // last resort: return first tweetText available
    if (texts.length) return texts[0].innerText.trim();

    return null;
  }

  // Insert "Real News Validator" into a menu element by cloning a visible menu item
  function insertMenuItemInto(menuEl, caretButton) {
    if (!menuEl) return;
    if (menuEl.dataset && menuEl.dataset.rnvInserted) return; // avoid duplicate insertion on same menu
    // find a candidate child to clone (menu item)
    let candidate = menuEl.querySelector('[role="menuitem"], button, a');
    if (!candidate) {
      // fallback: try first child element
      candidate = menuEl.querySelector(':scope > *');
    }
    if (!candidate) return;

    // Clone it to preserve styling
    const clone = candidate.cloneNode(true);
    // mark it so we don't try to rebind
    clone.dataset.rnvItem = 'true';
    // change visible label: attempt to find a text node inside; if not, set aria-label or textContent
    try {
      // If the clone has textual descendants, replace their innerText
      const textNode = Array.from(clone.querySelectorAll('*')).reverse().find(el => el.childNodes && Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim()));
      if (textNode) {
        // replace the first text node encountered
        for (let n of textNode.childNodes) {
          if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) {
            n.textContent = 'Real News Validator';
            break;
          }
        }
      } else {
        // fallback: set textContent
        clone.textContent = 'Real News Validator';
      }
      // set a sensible accessible label
      clone.setAttribute('aria-label', 'Real News Validator');
    } catch (err) {
      clone.textContent = 'Real News Validator';
    }

    // Add click handler on the cloned entry
    clone.addEventListener('click', (ev) => {
      try {
        ev.stopPropagation();
        ev.preventDefault();
      } catch (err) {}

      const tweetText = findTweetTextForButton(caretButton);
      if (!tweetText) {
        openPopupWithText('No tweet text found');
      } else {
        openPopupWithText(tweetText);
      }

      // close the menu if possible - click outside after a tick
      setTimeout(() => {
        document.body.click();
      }, 50);
    });

    // Insert the clone at the end of the menu for visibility
    try {
      menuEl.appendChild(clone);
    } catch (err) {
      // fallback: insert as last child via DOM operations
      menuEl.insertBefore(clone, null);
    }

    if (menuEl.dataset) menuEl.dataset.rnvInserted = '1';
  }

  // Heuristic: when caret is clicked, menus typically open - wait a bit and search for the nearest visible menu.
  function handleCaretClicked(button) {
    setTimeout(() => {
      try {
        // Candidate menus: elements with role="menu" or elements that appear as dropdowns
        const menus = Array.from(document.querySelectorAll('[role="menu"], [data-testid*="menu"], div[role="menu"]'));
        if (menus.length === 0) {
          // fallback: look for any visible popup-like element that is not the tweet itself
          const possible = Array.from(document.body.querySelectorAll('div')).filter(el => {
            if (!el.offsetParent) return false;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) return false;
            // ignore the main timeline
            if (el.closest('article')) return false;
            return true;
          });
          for (let el of possible) {
            insertMenuItemInto(el, button);
          }
          return;
        }

        // Choose menu(s) that are visible and near the button
        const btnRect = button.getBoundingClientRect();
        let best = null;
        let bestDist = Infinity;
        for (const m of menus) {
          const r = m.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          // distance heuristic (vertical)
          const dy = Math.abs(r.top - btnRect.top);
          if (dy < bestDist) {
            bestDist = dy;
            best = m;
          }
        }
        if (best) {
          insertMenuItemInto(best, button);
        } else {
          // fallback: insert into all found menus
          menus.forEach(m => insertMenuItemInto(m, button));
        }
      } catch (err) {
        console.warn('RNV: handleCaretClicked error', err);
      }
    }, 220); // slight delay to allow Twitter to render the menu
  }

  // Global click listener: detect clicks on caret buttons
  document.addEventListener('click', (ev) => {
    try {
      const target = ev.target;
      const btn = target.closest && target.closest('button[data-testid="caret"]');
      if (btn) {
        handleCaretClicked(btn);
      }
    } catch (err) {
      // ignore
    }
  }, true);

  // In case menus are created by keyboard or other means, observe DOM for new menus and attempt to inject.
  const observer = new MutationObserver((mutations) => {
    for (const mut of mutations) {
      if (!mut.addedNodes) continue;
      for (const node of mut.addedNodes) {
        try {
          if (!(node instanceof Element)) continue;
          // If a menu-like element appears, attempt to find a nearby caret button (based on position)
          if (node.getAttribute && (node.getAttribute('role') === 'menu' || (node.dataset && Object.keys(node.dataset).some(k => k.toLowerCase().includes('menu'))))) {
            // attempt to find a caret button near the menu by vertical proximity
            const rect = node.getBoundingClientRect();
            const buttons = Array.from(document.querySelectorAll('button[data-testid="caret"]'));
            let nearest = null;
            let bestDist = Infinity;
            for (const b of buttons) {
              const br = b.getBoundingClientRect();
              const dy = Math.abs(br.top - rect.top);
              if (dy < bestDist) {
                bestDist = dy;
                nearest = b;
              }
            }
            if (nearest) {
              insertMenuItemInto(node, nearest);
            } else {
              // still try insert
              insertMenuItemInto(node, null);
            }
          }
        } catch (err) {
          // ignore
        }
      }
    }
  });

  observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true
  });

})();
