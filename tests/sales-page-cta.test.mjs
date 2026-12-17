import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const salesPages = [
  '/smart-home-villa/',
  '/knx-smart-home/',
  '/smart-home-system-upgrade/',
  '/structure-control/',
  '/bms-retrofit/',
  '/smart-home/',
  '/smart-home-price/',
  '/siemens-desigo-bms/'
];
const source = fs.readFileSync(new URL('../src/components/SalesPageCtaTracking.astro', import.meta.url), 'utf8').replace(/<\/?script[^>]*>/g, '');

function click(path, href, tagged = false, analytics = true, insideMain = true) {
  const calls = [];
  let handler;
  const location = { pathname: path, origin: 'https://i-feel.co.il', href: 'https://i-feel.co.il' + path };
  const window = { location, ...(analytics ? { gtag: (...args) => calls.push(args) } : {}) };
  const taggedNode = tagged ? {
    getAttribute: name => name === 'data-ga-event' ? 'cta_click' : '{"cta_id":"existing_contact"}'
  } : null;
  const mainNode = insideMain ? {} : null;
  const link = {
    closest: selector => selector === '[data-ga-event]' ? taggedNode : selector === 'main' ? mainNode : null,
    getAttribute: () => href
  };
  const target = {
    closest: selector => selector === 'a[href]' ? link : selector === '[data-ga-event]' ? taggedNode : null
  };
  vm.runInNewContext(source, { window, URL, document: { addEventListener: (_, fn) => { handler = fn; } } });
  handler?.({ target });
  return calls;
}

test('all eight sales pages track internal contact transitions with path-only evidence', () => {
  for (const path of salesPages) {
    const calls = click(path, '/contactus/?email=private@example.com#contact-form-wrapper');
    assert.equal(calls.length, 1, path);
    assert.equal(calls[0][1], 'cta_click', path);
    assert.equal(calls[0][2].cta_id, 'sales_page_contact', path);
    assert.equal(calls[0][2].sales_page, path, path);
    assert.equal(calls[0][2].page_path, path, path);
    assert.equal(calls[0][2].destination_path, '/contactus/', path);
    assert.ok(!JSON.stringify(calls).includes('private'), path);
    assert.ok(!JSON.stringify(calls).includes('contact-form-wrapper'), path);
  }
});

test('shared and fallback trackers together emit exactly once for tagged descendants', () => {
  const layout = fs.readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');
  const sharedHandlers = [...layout.matchAll(/document\.addEventListener\('click', function \(e\) \{[\s\S]*?\n      \}\);/g)].map(match => match[0]);
  assert.equal(sharedHandlers.length, 2, 'BaseLayout should retain its phone/WhatsApp and tagged-CTA handlers');
  const shared = sharedHandlers[1];

  for (const path of salesPages) {
    for (const placement of ['none', 'anchor', 'ancestor', 'descendant']) {
      const calls = [], handlers = [];
      const location = { pathname: path, origin: 'https://i-feel.co.il', href: 'https://i-feel.co.il' + path };
      const gtag = (...args) => calls.push(args);
      const taggedNode = {
        getAttribute: name => name === 'data-ga-event' ? 'cta_click' : '{"cta_id":"existing_contact"}'
      };
      const link = {
        getAttribute: () => '/contactus/?private=excluded#project-enquiry',
        closest: selector => selector === '[data-ga-event]' && placement === 'anchor' ? taggedNode : selector === 'main' ? {} : null
      };
      const target = {
        closest: selector => selector === 'a[href]' ? link : selector === '[data-ga-event]' && placement !== 'none' ? taggedNode : null
      };
      const context = { URL, location, gtag, window: { location, gtag }, document: { addEventListener: (_, fn) => handlers.push(fn) } };
      vm.runInNewContext(shared, context);
      vm.runInNewContext(source, context);
      for (const handler of handlers) handler({ target });

      assert.equal(calls.length, 1, path + ' ' + placement);
      assert.equal(calls[0][1], 'cta_click', path + ' ' + placement);
      assert.equal(calls[0][2].cta_id, placement === 'none' ? 'sales_page_contact' : 'existing_contact', path + ' ' + placement);
      assert.ok(!JSON.stringify(calls).includes('private'), path + ' ' + placement);
    }
  }
});

test('tagged links, external contacts, phones and non-sales pages are excluded', () => {
  assert.equal(click('/smart-home/', '/contactus/', true).length, 0);
  assert.equal(click('/smart-home/', 'https://elsewhere.example/contactus/').length, 0);
  assert.equal(click('/smart-home/', 'tel:035089553').length, 0);
  assert.equal(click('/articles/', '/contactus/').length, 0);
  assert.equal(click('/smart-home/', '/contactus/', false, false).length, 0);
  assert.equal(click('/smart-home/', '/contactus/', false, true, false).length, 0, 'header/footer contact navigation must not be counted as a sales CTA');
});

test('phone and WhatsApp remain exclusively tracked by the shared handler', () => {
  const layout = fs.readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');
  const sharedHandlers = [...layout.matchAll(/document\.addEventListener\('click', function \(e\) \{[\s\S]*?\n      \}\);/g)].map(match => match[0]);
  assert.equal(sharedHandlers.length, 2);
  const phoneAndWhatsApp = sharedHandlers[0];

  for (const path of salesPages) {
    for (const [href, expectedEvent] of [
      ['tel:+972-3-508-9553', 'phone_click'],
      ['https://wa.me/972533450205?text=contact', 'whatsapp_click']
    ]) {
      const calls = [], handlers = [];
      const location = { pathname: path, origin: 'https://i-feel.co.il', href: 'https://i-feel.co.il' + path };
      const gtag = (...args) => calls.push(args);
      const link = { getAttribute: () => href, closest: selector => selector === 'main' ? {} : null };
      const target = { closest: selector => selector === 'a' || selector === 'a[href]' ? link : null };
      const context = { URL, location, gtag, window: { location, gtag }, document: { addEventListener: (_, fn) => handlers.push(fn) } };
      vm.runInNewContext(phoneAndWhatsApp, context);
      vm.runInNewContext(source, context);
      for (const handler of handlers) handler({ target });
      assert.equal(calls.length, 1, path + ' ' + expectedEvent);
      assert.equal(calls[0][1], expectedEvent, path + ' ' + expectedEvent);
    }
  }
});

test('slash variants identify one sales page without exposing query or fragment', () => {
  for (const path of salesPages.map(value => value.replace(/\/$/, ''))) {
    const calls = click(path, '/contactus?phone=private#project-enquiry');
    assert.equal(calls.length, 1, path);
    assert.equal(calls[0][2].sales_page, path + '/', path);
    assert.equal(calls[0][2].page_path, path + '/', path);
    assert.equal(calls[0][2].destination_path, '/contactus/', path);
    assert.ok(!JSON.stringify(calls).includes('private'), path);
  }
});

test('the three added pages already expose contact routes and use the shared layout', () => {
  const smartHome = fs.readFileSync(new URL('../src/pages/smart-home.astro', import.meta.url), 'utf8');
  const pricePage = fs.readFileSync(new URL('../src/pages/smart-home-price.astro', import.meta.url), 'utf8');
  const priceHtml = fs.readFileSync(new URL('../src/page-html/smart-home-price.html', import.meta.url), 'utf8');
  const desigoPage = fs.readFileSync(new URL('../src/pages/siemens-desigo-bms.astro', import.meta.url), 'utf8');
  const desigoHtml = fs.readFileSync(new URL('../src/page-html/siemens-desigo-bms.html', import.meta.url), 'utf8');

  assert.match(smartHome, /BaseLayout/);
  assert.match(smartHome, /href=["']\/contactus\//);
  assert.match(pricePage, /BaseLayout/);
  assert.match(priceHtml, /href="\/contactus\/\?intent=quote#contact-form-wrapper"/);
  assert.match(desigoPage, /BaseLayout/);
  assert.match(desigoHtml, /href="\/contactus\/\?intent=bms#contact-form-wrapper"/);
});
