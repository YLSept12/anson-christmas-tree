// One icon system for the whole page: a hand-drawn 24px stroke sprite that
// lives inline in the HTML (`<svg class="sprite"><symbol id="i-…">`), plus
// helpers to drop an icon into the DOM from JS.
//
// `renderText()` is the interesting one: it turns legacy emoji in UI strings
// into sprite icons while keeping every text run a *text node*, so user text
// can never become markup (XSS-safe by construction).
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

// emoji -> sprite symbol. Anything not listed here is simply dropped from
// the rendered string (we never want a system emoji on screen).
const EMOJI_ICON = {
  '🎄': 'tree', '⭐': 'star', '✨': 'sparkle', '🌟': 'star',
  '📮': 'mail', '✉️': 'mail', '✉': 'mail',
  '🏠': 'home', '🚪': 'door', '🔥': 'fire',
  '🎵': 'music', '🎶': 'music', '🔊': 'music', '🔇': 'music-off',
  '🔔': 'bell', '❄️': 'snowflake', '❄': 'snowflake', '🎁': 'gift', '🍬': 'candy', '🔴': 'ball',
  '🏅': 'medal', '👆': 'tap', '✓': 'check', '✔': 'check',
  '💡': 'bulb', '🕯️': 'candle', '🕯': 'candle', '🌀': 'swirl',
  '🌙': 'moon', '🌠': 'shooting', '🎅': 'santa', '🦌': 'santa',
  '🎆': 'firework', '💪': 'medal', '📚': 'book', '🧧': 'coin',
  '🍎': 'heart', '🌹': 'flower', '🎤': 'mic', '🦸': 'star',
};

// Matches one emoji-ish cluster: surrogate pairs, variation selectors,
// skin tones, ZWJ sequences and a few BMP dingbats we care about.
const EMOJI_RE = /(?:\p{Extended_Pictographic}(?:\uFE0F)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F)?)*)|[\u2190-\u21FF\u2600-\u27BF\u2B00-\u2BFF]/gu;

export function icon(name, cls = 'ic') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  use.setAttributeNS(XLINK_NS, 'xlink:href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

export function setIcon(el, name, cls) {
  if (!el) return;
  el.textContent = '';
  el.appendChild(icon(name, cls));
}

/**
 * Fill `el` with `text`, replacing emoji with sprite icons.
 * Text runs become text nodes -> never parsed as HTML.
 */
export function renderText(el, text) {
  if (!el) return;
  el.textContent = '';
  const str = String(text ?? '');
  let last = 0;
  for (const m of str.matchAll(EMOJI_RE)) {
    const glyph = m[0];
    const name = EMOJI_ICON[glyph] || EMOJI_ICON[glyph.replace(/\uFE0F/g, '')];
    if (m.index > last) el.appendChild(document.createTextNode(str.slice(last, m.index)));
    if (name) el.appendChild(icon(name, 'ic ic-inline'));
    last = m.index + glyph.length;
  }
  if (last < str.length) el.appendChild(document.createTextNode(str.slice(last)));
}

export const ICON_NAMES = Object.values(EMOJI_ICON);
