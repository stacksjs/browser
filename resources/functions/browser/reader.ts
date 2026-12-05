/**
 * Page enhancements injected into the isolated world:
 * - Reader Mode: clean distraction-free article overlay toggled in place.
 * - Hover Link Preview: reports hovered `<a href>` URLs over Craft's bridge
 *   so the browser can show a subtle bottom-left destination pill.
 */

import type { UserScript } from './blocker'

/** Toggles a distraction-free Reader overlay on the active page; returns whether Reader is now active. */
export const READER_TOGGLE_SCRIPT = `(() => {
  const EXISTING_ID = '__craft_reader_overlay';
  const existing = document.getElementById(EXISTING_ID);
  if (existing) {
    existing.remove();
    document.documentElement.style.overflow = '';
    return false;
  }
  const source = document.querySelector('article, main, [role="main"]') || document.body;
  if (!source) return false;
  const clone = source.cloneNode(true);
  for (const el of clone.querySelectorAll('script, style, noscript, iframe, nav, footer, aside, form, button, [role="navigation"], [aria-hidden="true"]')) el.remove();
  const blocks = [...clone.querySelectorAll('h1, h2, h3, h4, p, blockquote, pre, ul, ol')].filter(el => (el.textContent || '').trim().length > 0);
  const text = (clone.textContent || '').replace(/\\s+/g, ' ').trim();
  const words = text ? text.split(/\\s+/).length : 0;
  const mins = Math.max(1, Math.round(words / 220));
  const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;

  const host = document.createElement('div');
  host.id = EXISTING_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;overflow-y:auto;padding:56px 24px 96px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Georgia,serif;line-height:1.72;font-size:18px;'
    + (dark ? 'background:#16171d;color:#e7e9f5;' : 'background:#fbfaf7;color:#1b1d2e;');

  const inner = document.createElement('article');
  inner.style.cssText = 'max-width:68ch;margin:0 auto;';

  const meta = document.createElement('div');
  meta.textContent = (location.hostname.replace(/^www\\./, '') || '') + '  ·  ' + mins + ' min read  ·  ' + words.toLocaleString() + ' words';
  meta.style.cssText = 'font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;letter-spacing:0.02em;margin-bottom:14px;opacity:0.6;';
  inner.appendChild(meta);

  const heading = document.createElement('h1');
  heading.textContent = document.title || location.hostname;
  heading.style.cssText = 'font-size:32px;line-height:1.22;font-weight:700;margin:0 0 28px;';
  inner.appendChild(heading);

  const body = document.createElement('div');
  if (blocks.length) {
    for (const block of blocks.slice(0, 400)) {
      const tag = block.tagName.toLowerCase();
      const el = document.createElement(tag === 'h1' ? 'h2' : tag);
      el.textContent = (block.textContent || '').replace(/\\s+/g, ' ').trim();
      if (tag === 'h1' || tag === 'h2') el.style.cssText = 'font-size:23px;line-height:1.3;font-weight:700;margin:30px 0 12px;';
      else if (tag === 'h3' || tag === 'h4') el.style.cssText = 'font-size:19px;line-height:1.35;font-weight:600;margin:24px 0 10px;';
      else if (tag === 'blockquote') el.style.cssText = 'margin:20px 0;padding:8px 18px;border-left:3px solid ' + (dark ? '#5b7bff' : '#3b5bfd') + ';opacity:0.85;font-style:italic;';
      else if (tag === 'pre') el.style.cssText = 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;line-height:1.5;padding:14px 16px;border-radius:10px;overflow-x:auto;background:' + (dark ? '#232531' : '#f0efe9') + ';margin:18px 0;';
      else el.style.cssText = 'margin:0 0 16px;';
      body.appendChild(el);
    }
  } else {
    const p = document.createElement('p');
    p.textContent = text.slice(0, 24000);
    body.appendChild(p);
  }
  inner.appendChild(body);
  host.appendChild(inner);
  document.documentElement.appendChild(host);
  document.documentElement.style.overflow = 'hidden';
  return true;
})()`

export const LINK_PREVIEW_BRIDGE = 'browser-hover'

/** User script installed in the isolated world to report hovered links to the browser window. */
export const LINK_PREVIEW_SCRIPT: UserScript = {
  id: 'browser:link-preview',
  hosts: [],
  world: 'isolated',
  at: 'end',
  bridge: LINK_PREVIEW_BRIDGE,
  js: `(() => {
    if (window.__craftHoverBound) return;
    window.__craftHoverBound = true;
    let last = '';
    const post = (href) => {
      if (href === last) return;
      last = href;
      try { webkit.messageHandlers['${LINK_PREVIEW_BRIDGE}'].postMessage({ href }).catch(() => {}); } catch {}
    };
    const linkOf = (node) => {
      const a = node && node.closest ? node.closest('a[href]') : null;
      return a && a.href && !a.href.startsWith('javascript:') ? a.href : '';
    };
    document.addEventListener('mouseover', (e) => post(linkOf(e.target)), { passive: true });
    document.addEventListener('focusin', (e) => post(linkOf(e.target)), { passive: true });
    document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) post(''); }, { passive: true });
    window.addEventListener('blur', () => post(''));
  })()`,
}
