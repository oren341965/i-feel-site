import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Keep artwork, structured data and desktop URLs intact. Only target the
// photographs flagged by the mobile audit on these five static pages.
const pages = {
  'articles/siemens-building-x': ['/assets/siemens-building-x/building-x-dashboard.jpg'],
  start: ['/assets/hotel-bms.png', '/assets/projects/dense-residential-2.jpg', '/assets/projects/villa-raanana.jpg'],
  'structure-control/beit-halochem-ashdod': ['/assets/structure-projects/img/beit-halochem-exterior.jpg'],
  'structure-control/hot-cinema': ['/assets/projects/hot-cinema.png'],
  'structure-control/projects/iscar': ['/structure-control/projects/iscar/iscar-building-exterior.jpeg'],
};

export default function mobilePhotos() {
  return {
    name: 'ifeel-mobile-photos',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        for (const [route, photos] of Object.entries(pages)) {
          const file = join(root, route, 'index.html');
          let html = await readFile(file, 'utf8');
          const original = html;
          for (const src of photos) {
            const offset = html.indexOf('<img src="' + src + '"');
            if (offset < 0 || html.lastIndexOf('<picture', offset) > html.lastIndexOf('</picture>', offset)) continue;
            const end = html.indexOf('>', offset);
            if (end < 0) continue;
            let img = html.slice(offset, end + 1);
            if (/\s(?:sizes|srcset)=/.test(img)) continue;
            const input = await readFile(join(root, src));
            const data = await sharp(input).rotate().resize({
              width: 828, withoutEnlargement: true,
            }).webp({ quality: 83 }).toBuffer();
            if (data.length >= input.length) continue;

            const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
            const mobile = '/assets/mobile-' + hash + '.webp';
            await writeFile(join(root, mobile), data);
            // HOT Cinema's first image is visible immediately below the title.
            if (route === 'structure-control/hot-cinema') {
              img = img.replace('loading="lazy"', 'loading="eager" fetchpriority="high"');
            }
            const source = '<source media="(max-width: 640px)" type="image/webp" srcset="' + mobile + '">';
            html = html.slice(0, offset) + '<picture style="display:contents">' + source + img + '</picture>' + html.slice(end + 1);
            logger.info(src + ' mobile bytes ' + input.length + ' -> ' + data.length);
          }
          if (html !== original) await writeFile(file, html);
        }
      },
    },
  };
}
