import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const architectContact = '/contactus/?intent=architect#contact-form-wrapper';

test('architect landing page presents its own enquiry route before product-specific content', async () => {
  const [page, html] = await Promise.all([
    read('src/pages/architects-smart-home-planning.astro'),
    read('src/page-html/page-02.html'),
  ]);

  const hero = html.slice(html.indexOf('<section class="hero-gradient'), html.indexOf('</section>') + 10);
  assert.ok(hero.includes(architectContact), 'the hero must offer a direct architect consultation CTA');
  assert.match(page, /<SectorEnquiry sector="architect"\s*\/>/);
  assert.doesNotMatch(page, /SectorEnquiry sector="penthouse"/);

  const heroRender = page.indexOf('<Fragment set:html={content.slice(0, heroEnd)} />');
  const enquiry = page.indexOf('<SectorEnquiry sector="architect" />');
  const productCard = page.indexOf('id="abb-hf-architect-card"');
  assert.ok(heroRender >= 0 && heroRender < enquiry, 'the page hero must render before the enquiry block');
  assert.ok(enquiry < productCard, 'the architect enquiry must appear before the ABB product card');
});

test('architect sector maps to the architect/designer classification and planning details', async () => {
  const sectors = await read('src/data/sector-enquiries.ts');
  const contact = await read('src/components/ProjectEnquiry.astro');
  const form = await read('src/page-html/page-07.html');

  assert.match(sectors, /architect:\s*\{[\s\S]*?type: 'אדריכל \/ מעצב'/);
  assert.match(sectors, /subject: 'תיאום תכנון בית חכם לאדריכל'/);
  assert.match(sectors, /action: 'תיאום שיחת תכנון לאדריכלים'/);
  assert.match(sectors, /return `\/contactus\/\?intent=\$\{sector\}#contact-form-wrapper`/);
  assert.match(contact, /\.\.\.sectorEnquiries/);
  assert.match(contact, /type\.value = choice\.type/);
  assert.match(contact, /subject\.value = choice\.subject/);
  assert.match(form, /<option value="אדריכל \/ מעצב">אדריכל \/ מעצב<\/option>/);
});

test('architect summary and closing CTA both lead to the existing project form', async () => {
  const html = await read('src/page-html/page-02.html');
  const links = html.match(/href="\/contactus\/\?intent=architect#contact-form-wrapper"/g) || [];

  assert.ok(links.length >= 3, 'hero, summary and closing CTA must use the architect-specific form route');
  assert.doesNotMatch(html, /href="#contact"[^>]*>צרו קשר/);
});
