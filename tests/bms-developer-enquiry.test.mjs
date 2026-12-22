import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('BMS page provides a direct form on the page receiving organic and cross-network traffic', async () => {
  const [page, html] = await Promise.all([
    read('src/pages/structure-control.astro'),
    read('src/page-html/page-18.html'),
  ]);

  assert.match(page, /import LeadForm from '\.\.\/components\/LeadForm\.astro'/);
  assert.match(page, /id="bms-lead-form"/);
  assert.match(page, /leadType="BMS \/ בקרת מבנה"/);
  assert.match(page, /sourcePage="\/structure-control\/"/);
  assert.match(page, /subject="פניית BMS - עמוד בקרת מבנה"/);
  assert.match(html, /href="#bms-lead-form"/);
});

test('developer page provides a direct developer form and all primary CTAs point to it', async () => {
  const [page, html] = await Promise.all([
    read('src/pages/contractor-customer-care.astro'),
    read('src/page-html/page-08.html'),
  ]);

  assert.match(page, /import LeadForm from '\.\.\/components\/LeadForm\.astro'/);
  assert.match(page, /id="developer-lead-form"/);
  assert.match(page, /leadType="יזם בנייה"/);
  assert.match(page, /sourcePage="\/contractor-customer-care\/"/);
  assert.match(page, /subject="פניית יזם בנייה - עמוד יזמים"/);
  assert.match(html, /href="#developer-lead-form"/);
  assert.match(page, /href="\/lp\/smart-home-developers\//);
  assert.doesNotMatch(html, /href="#contact"[^>]*>צרו קשר/);
});

test('direct landing-page forms retain attribution and server-verified conversion handling', async () => {
  const [form, base] = await Promise.all([
    read('src/components/LeadForm.astro'),
    read('src/layouts/BaseLayout.astro'),
  ]);

  assert.match(form, /action="\/api\/lead\.php"/);
  assert.match(form, /name="source_page" value=\{sourcePage\}/);
  assert.match(form, /name="redirect_to" value=\{sourcePage\}/);
  assert.match(base, /import LeadAttributionCapture from/);
  assert.match(base, /import VerifiedLeadConversion from/);
  assert.match(base, /<LeadAttributionCapture\s*\/>/);
  assert.match(base, /<VerifiedLeadConversion\s*\/>/);
});
