import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// The open pages read an item's kind and id from the URL fragment (RECN
// ADR-0064): no third-party script, no referrer, and the one inline script
// never puts the fragment in a request or storage. Its one navigation is to
// its own app's recn-<product>://open/ address, built from a kind on a fixed
// list and an id of safe characters.
const pages = Object.fromEntries(
  ['rec', 'work'].map((product) => [product, readFileSync(`public/o/${product}/index.html`, 'utf8')]),
);
const scriptOf = (html: string) => [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];

for (const [product, html] of Object.entries(pages)) {
  const name = product === 'rec' ? 'Rec' : 'Work';
  const scripts = scriptOf(html);

  test(`/o/${product}/ sends no referrer and loads nothing from elsewhere`, () => {
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(html, /src="(https?:)?\/\//);
    for (const [, href] of html.matchAll(/href="((?:https?:)?\/\/[^"]*)"/g)) {
      assert.match(href, /^https:\/\/(testflight\.apple\.com|play\.google\.com)\//, href);
    }
    for (const [anchor] of html.matchAll(/<a [^>]*>/g)) assert.match(anchor, /rel="noreferrer"/);
    assert.match(html, new RegExp(`<h1 id="title">Open in RECN ${name}</h1>`));
    assert.match(html, new RegExp(`>Open in RECN ${name}</a>`));
    assert.match(html, new RegExp(`Don't have RECN ${name} yet\\?`));
  });

  test(`/o/${product}/ runs only its own pinned inline script`, () => {
    assert.equal(scripts.length, 1);
    const [, attributes, body] = scripts[0];
    assert.equal(attributes, '');
    const hash = createHash('sha256').update(body, 'utf8').digest('base64');
    const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)?.[1];
    assert.equal(
      csp,
      `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'`,
    );
  });

  test(`/o/${product}/ never sends or stores the link, writes only text and goes only to its app`, () => {
    const [, , body] = scripts[0];
    for (const banned of [
      'search', 'innerHTML', 'outerHTML', 'insertAdjacent', 'document.write', 'setAttribute',
      'fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'Image', 'Storage', 'cookie', 'indexedDB',
      'history', 'postMessage', 'open(', 'console', 'location.href', 'assign(', 'replace(',
    ]) {
      assert.ok(!body.includes(banned), `the script uses ${banned}`);
    }
    assert.equal(body.match(/hash/g)?.length, 1);
    assert.equal(body.match(/href =/g)?.length, 1);
    assert.match(body, /\.href = 'recn-' \+ here \+ ':\/\/open\/' \+ kind \+ '\/' \+ id;/);
  });
}

test('both pages run the same script', () => {
  assert.equal(scriptOf(pages.rec)[0][2], scriptOf(pages.work)[0][2]);
});

/** Runs a page's script against a stand-in DOM; returns what it shows. */
function visit(product: string, fragment: string, pathname = `/o/${product}/`) {
  const elements = new Map<string, { textContent: string; hidden: boolean; href?: string }>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: true });
    return elements.get(id)!;
  };
  vm.runInNewContext(scriptOf(pages[product])[0][2], {
    location: { pathname, hash: fragment ? `#${fragment}` : '' },
    document: { getElementById: element },
  });
  return {
    text: (id: string) => elements.get(id)?.textContent ?? '',
    shown: (id: string) => elements.get(id)?.hidden === false,
    target: elements.get('open')?.href,
  };
}

test('a link names the item and opens it in its app', () => {
  for (const fragment of ['note/abc', 'note/abc?t=3']) {
    const page = visit('work', fragment);
    assert.equal(page.text('title'), 'A note in RECN Work', fragment);
    assert.equal(page.target, 'recn-work://open/note/abc', fragment);
    assert.ok(page.shown('open'), fragment);
  }
  assert.equal(visit('rec', 'take/01JC8ZK3_x-9').target, 'recn-rec://open/take/01JC8ZK3_x-9');
});

test('a link that does not read opens nothing', () => {
  for (const fragment of ['widget/abc', 'note/', 'note/a/b', 'note/a%2Fb', '', 'constructor/abc', `note/${'a'.repeat(65)}`]) {
    const page = visit('work', fragment);
    assert.equal(page.text('title'), "This link doesn't read.", fragment);
    assert.equal(page.target, undefined, fragment);
    assert.ok(!page.shown('open'), fragment);
  }
});

test('a page served under another path opens nothing', () => {
  const page = visit('work', 'note/abc', '/x/o/work/');
  assert.equal(page.text('title'), "This link doesn't read.");
  assert.equal(page.target, undefined);
  assert.ok(!page.shown('open'));
});
