/**
 * inspect-overlay.js — injected into the user's tab via claude-in-chrome MCP.
 *
 * Purpose: let the user Cmd-click any DOM element to attach a structured
 * annotation (Note / Revision / Blocker + free-text note). The agent reads
 * `window.__claudeAnnotations` back via MCP. ~20× cheaper than full-page
 * screenshots, and gives DOM context vision can't.
 *
 * Risk surface (per S18 plan-review + live-session findings):
 *   - SPA navigation data loss → mitigated via sessionStorage + popstate
 *   - React event conflicts    → capture-phase click handler + direct
 *                                e.metaKey/e.ctrlKey check (no closure state
 *                                that can drift); [data-cmd-click] yield-list
 *   - App keyboard shortcuts   → MutationObserver attaches keyboard-event
 *                                stopPropagation to each popover so the
 *                                host app's document-level Cmd+S / arrow /
 *                                space handlers don't fire while typing
 *   - Idempotent re-injection  → version check + early return
 *
 * Stability marker: window.__claudeAnnotationsVersion
 *
 * XSS posture: all DOM is built via document.createElement + textContent /
 * Element properties. No innerHTML use, anywhere. User text only appears
 * in <textarea>.value and in pin.title — never reinjected as HTML.
 *
 * Version history:
 *   0.1.0  initial — closure-state cmdDown via keydown/keyup
 *   0.2.0  drop closure state, read e.metaKey/e.ctrlKey directly off click
 *          event; add MutationObserver to isolate keyboard events from app
 */

(function claudeInspectOverlay() {
  'use strict';

  const VERSION = '0.2.0';
  const ROOT_ID = 'claude-inspect-root';
  const STORAGE_KEY = 'claudeAnnotations';
  const PAYLOAD_CAP_BYTES = 4096;
  const NOTE_CAP = 500;
  const SELECTOR_CAP = 200;
  const OUTERHTML_CAP = 400;

  if (window.__claudeAnnotationsVersion) {
    window.__claudeAnnotationsReady = true;
    return;
  }
  window.__claudeAnnotationsVersion = VERSION;

  // ─── Restore from sessionStorage so intra-SPA-nav doesn't lose data ──
  let annotations = [];
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) annotations = JSON.parse(raw) || [];
  } catch (e) {
    annotations = [];
  }
  window.__claudeAnnotations = annotations;

  function persist() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(annotations));
    } catch (e) { /* sessionStorage disabled — silent */ }
  }

  // ─── Yield-list: app elements that want Cmd-click for themselves ─────
  function shouldYield(el) {
    return !!(el && el.closest && el.closest('[data-cmd-click]'));
  }

  // ─── Selector helper: shortest-ish unique CSS path ───────────────────
  function buildSelector(el) {
    if (!el || !el.tagName) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let part = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length) {
        const cls = Array.from(cur.classList).slice(0, 2)
          .map(c => '.' + CSS.escape(c)).join('');
        part += cls;
      }
      if (cur.parentElement) {
        const sibs = Array.from(cur.parentElement.children)
          .filter(s => s.tagName === cur.tagName);
        if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      if (cur.id) { parts[0] = '#' + CSS.escape(cur.id); break; }
      cur = cur.parentElement;
    }
    return parts.join(' > ').slice(0, SELECTOR_CAP);
  }

  // ─── Shadow root for CSS isolation ───────────────────────────────────
  const rootHost = document.createElement('div');
  rootHost.id = ROOT_ID;
  rootHost.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  document.documentElement.appendChild(rootHost);
  const shadow = rootHost.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = [
    ':host, * { box-sizing: border-box; }',
    '.pin {',
    '  position: fixed; width: 24px; height: 24px; border-radius: 50%;',
    '  border: 2px solid #fff; cursor: pointer; pointer-events: auto;',
    '  box-shadow: 0 2px 6px rgba(0,0,0,.4);',
    '  display: flex; align-items: center; justify-content: center;',
    '  font-family: -apple-system, BlinkMacSystemFont, sans-serif;',
    '  font-size: 12px; font-weight: 700; color: #fff;',
    '}',
    '.pin.note    { background: #2e86de; }',
    '.pin.revision{ background: #f0932b; }',
    '.pin.blocker { background: #eb4d4b; }',
    '.popover {',
    '  position: fixed; width: 320px; padding: 12px; border-radius: 8px;',
    '  background: rgba(20,20,22,.95); color: #fff; pointer-events: auto;',
    '  font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 13px;',
    '  box-shadow: 0 8px 24px rgba(0,0,0,.5);',
    '}',
    '.popover .tabs { display: flex; gap: 4px; margin-bottom: 8px; }',
    '.popover .tab {',
    '  flex: 1; padding: 6px 8px; border-radius: 4px; cursor: pointer;',
    '  background: rgba(255,255,255,.08); text-align: center; user-select: none;',
    '}',
    '.popover .tab.active { background: rgba(255,255,255,.2); }',
    '.popover textarea {',
    '  width: 100%; min-height: 64px; max-height: 200px; resize: vertical;',
    '  background: rgba(0,0,0,.5); color: #fff; border: 1px solid rgba(255,255,255,.15);',
    '  border-radius: 4px; padding: 6px; font-family: inherit; font-size: 13px;',
    '}',
    '.popover .row { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; }',
    '.popover button {',
    '  background: #5a9; color: #fff; border: 0; padding: 6px 12px; border-radius: 4px;',
    '  cursor: pointer; font-family: inherit; font-size: 13px; margin-left: 4px;',
    '}',
    '.popover button.cancel { background: rgba(255,255,255,.1); }',
    '.done-btn {',
    '  position: fixed; bottom: 16px; right: 16px; padding: 10px 16px;',
    '  border-radius: 6px; background: #5a9; color: #fff; border: 0;',
    '  font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-weight: 600;',
    '  cursor: pointer; pointer-events: auto;',
    '  box-shadow: 0 4px 12px rgba(0,0,0,.4);',
    '}',
    '.badge {',
    '  position: fixed; top: 16px; right: 16px; padding: 6px 10px;',
    '  border-radius: 4px; background: rgba(0,0,0,.7); color: #fff;',
    '  font-family: -apple-system, BlinkMacSystemFont, monospace; font-size: 11px;',
    '  pointer-events: none;',
    '}',
  ].join('\n');
  shadow.appendChild(styleEl);

  const badge = document.createElement('div');
  badge.className = 'badge';
  badge.textContent = `claude-inspect ${VERSION} — Cmd-click any element`;
  shadow.appendChild(badge);

  const doneBtn = document.createElement('button');
  doneBtn.className = 'done-btn';
  doneBtn.textContent = `Done Annotating (${annotations.length})`;
  shadow.appendChild(doneBtn);
  doneBtn.addEventListener('click', teardown);

  function refreshDoneBtnCount() {
    doneBtn.textContent = `Done Annotating (${annotations.length})`;
  }

  annotations.forEach(renderPin);

  function renderPin(ann) {
    const pin = document.createElement('div');
    pin.className = 'pin ' + ann.category;
    pin.style.left = (ann.rect.x + ann.rect.w / 2 - 12) + 'px';
    pin.style.top  = (ann.rect.y + ann.rect.h / 2 - 12) + 'px';
    pin.textContent = String(annotations.indexOf(ann) + 1);
    pin.title = ann.note;
    shadow.appendChild(pin);
    return pin;
  }

  // ─── Click handler — capture phase, reads e.metaKey directly ─────────
  // v0.2.0: dropped the closure-state cmdDown that earlier versions kept
  // in sync via keydown/keyup. That state drifted in real sessions when
  // focus moved through inputs / blur events fired. The browser already
  // reports the modifier state on the click event itself, so just use it.
  function onClickCapture(e) {
    if (!(e.metaKey || e.ctrlKey)) return;
    if (shouldYield(e.target)) return;
    if (e.target && e.target.id === ROOT_ID) return; // ignore overlay self
    e.preventDefault();
    e.stopPropagation();
    openPopoverAt(e.target, e.clientX, e.clientY);
  }
  document.addEventListener('click', onClickCapture, { capture: true });

  let activePopover = null;

  function openPopoverAt(targetEl, clickX, clickY) {
    if (activePopover) { activePopover.remove(); activePopover = null; }

    const popover = document.createElement('div');
    popover.className = 'popover';
    popover.style.left = Math.min(clickX, window.innerWidth - 340) + 'px';
    popover.style.top  = Math.min(clickY + 8, window.innerHeight - 220) + 'px';

    // ★ Keyboard isolation: stop key events from leaving the popover so
    // the app's global Cmd+S / arrow-key / space handlers don't fire
    // while the user types. Bubble phase — the textarea + buttons handle
    // their own key events first, then we stop propagation upward.
    ['keydown', 'keypress', 'keyup', 'beforeinput', 'input'].forEach(function(evt) {
      popover.addEventListener(evt, function(e) { e.stopPropagation(); });
    });

    // Build via createElement / textContent — no innerHTML.
    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    const tabDefs = [
      ['note', 'Note'],
      ['revision', 'Revision'],
      ['blocker', 'Blocker'],
    ];
    let category = 'note';
    const tabEls = tabDefs.map(([cat, label]) => {
      const t = document.createElement('div');
      t.className = 'tab' + (cat === 'note' ? ' active' : '');
      t.textContent = label;
      t.setAttribute('data-cat', cat);
      t.addEventListener('click', () => {
        tabEls.forEach(el => el.classList.remove('active'));
        t.classList.add('active');
        category = cat;
      });
      tabs.appendChild(t);
      return t;
    });
    popover.appendChild(tabs);

    const ta = document.createElement('textarea');
    ta.placeholder = "What's wrong? One sentence.";
    popover.appendChild(ta);

    const row = document.createElement('div');
    row.className = 'row';
    const tagSpan = document.createElement('span');
    tagSpan.style.cssText = 'opacity:.6;font-size:11px;';
    tagSpan.textContent = targetEl.tagName.toLowerCase();
    row.appendChild(tagSpan);

    const btnGroup = document.createElement('div');
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'cancel';
    cancelBtn.textContent = 'Cancel';
    const submitBtn = document.createElement('button');
    submitBtn.className = 'submit';
    submitBtn.textContent = 'Save';
    btnGroup.appendChild(cancelBtn);
    btnGroup.appendChild(submitBtn);
    row.appendChild(btnGroup);
    popover.appendChild(row);

    shadow.appendChild(popover);
    activePopover = popover;
    ta.focus();

    cancelBtn.addEventListener('click', () => {
      popover.remove(); activePopover = null;
    });
    submitBtn.addEventListener('click', () => {
      const note = (ta.value || '').slice(0, NOTE_CAP).trim();
      if (!note) { ta.focus(); return; }
      saveAnnotation(targetEl, category, note);
      popover.remove(); activePopover = null;
    });
  }

  function saveAnnotation(targetEl, category, note) {
    // Walk up to a sized parent if the click target has a zero rect
    // (e.g., Tailwind container that intrinsic-sizes from children).
    // v0.2.0: live-session finding — some clicks landed on
    // display-only containers that report 0×0.
    let rectEl = targetEl;
    let rect = rectEl.getBoundingClientRect();
    let walks = 0;
    while ((rect.width === 0 || rect.height === 0) && rectEl.parentElement && walks < 5) {
      rectEl = rectEl.parentElement;
      rect = rectEl.getBoundingClientRect();
      walks++;
    }

    const ann = {
      ts: new Date().toISOString(),
      category,
      selector: buildSelector(targetEl),
      rect: {
        x: Math.round(rect.x), y: Math.round(rect.y),
        w: Math.round(rect.width), h: Math.round(rect.height),
      },
      outerHTMLSlice: (targetEl.outerHTML || '').slice(0, OUTERHTML_CAP),
      pageUrl: location.href,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      note,
    };

    // 4KB cap. Aggressive trim if over.
    let serialized = JSON.stringify(ann);
    if (serialized.length > PAYLOAD_CAP_BYTES) {
      ann.outerHTMLSlice = ann.outerHTMLSlice.slice(0, 100);
      serialized = JSON.stringify(ann);
    }
    if (serialized.length > PAYLOAD_CAP_BYTES) {
      delete ann.outerHTMLSlice;
    }

    annotations.push(ann);
    persist();
    renderPin(ann);
    refreshDoneBtnCount();
  }

  // ─── SPA navigation re-injection guard ───────────────────────────────
  function onPopState() {
    if (!document.getElementById(ROOT_ID)) {
      document.documentElement.appendChild(rootHost);
    }
  }
  window.addEventListener('popstate', onPopState);

  // ─── Teardown ────────────────────────────────────────────────────────
  function teardown() {
    document.removeEventListener('click', onClickCapture, { capture: true });
    window.removeEventListener('popstate', onPopState);
    rootHost.remove();
    delete window.__claudeAnnotationsVersion;
    delete window.__claudeAnnotationsReady;
    // window.__claudeAnnotations + sessionStorage persist so the agent
    // can read after teardown.
  }

  // ─── Public API ──────────────────────────────────────────────────────
  window.__claudeAnnotationsReset = function reset() {
    annotations.length = 0;
    persist();
    shadow.querySelectorAll('.pin').forEach(p => p.remove());
    refreshDoneBtnCount();
  };
  window.__claudeAnnotationsReady = true;
})();
