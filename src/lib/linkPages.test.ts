import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// RECN Work in a browser shows a QR of https://recn.in/l/work/#<code>. The
// fragment is a one-time code and the browser's key (RECN ADR-0051). A phone
// camera opens that address here, so this page runs no script at all: nothing
// on it can read, keep or send the fragment.
const html = readFileSync('public/l/work/index.html', 'utf8');
const markup = html.replace(/<!--[\s\S]*?-->/g, '');

test('/l/work/ runs no script and loads nothing from elsewhere', () => {
  assert.doesNotMatch(markup, /<script/i);
  assert.doesNotMatch(markup, /\son[a-z]+=/i);
  assert.doesNotMatch(markup, /<(iframe|form|object|embed|link rel="(?!icon"))/i);
  assert.doesNotMatch(markup, /http-equiv="refresh"/i);
  assert.doesNotMatch(markup, /url\(|@import/);
  assert.doesNotMatch(markup, /src="(https?:)?\/\//);
  assert.equal(
    markup.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)?.[1],
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'",
  );
});

test('/l/work/ sends no referrer and stays out of search', () => {
  assert.match(markup, /<meta name="referrer" content="no-referrer">/);
  assert.match(markup, /<meta name="robots" content="noindex">/);
  for (const [, href] of markup.matchAll(/href="((?:https?:)?\/\/[^"]*)"/g)) {
    assert.match(href, /^https:\/\/(testflight\.apple\.com|play\.google\.com)\//, href);
  }
  for (const [anchor] of markup.matchAll(/<a [^>]*>/g)) assert.match(anchor, /rel="noreferrer"/);
});

test('/l/work/ names the place in the app the way the app does', () => {
  assert.match(markup, /Settings › You › Your devices/);
  assert.match(markup, /<b>Add a device<\/b>/);
  // The app adds a browser as a device; it has no "link a browser" wording.
  // Read as a person would: the title and body with tags and styles taken out.
  const text = markup.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  assert.doesNotMatch(text, /\blink/i);
});
