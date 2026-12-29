import { readFile } from 'node:fs/promises';
const records = JSON.parse(await readFile(process.argv[2] || 'dist/search-index.json', 'utf8'));
const products = new Map();
for (const record of records) {
  if (!record.sku) continue;
  const sku = record.sku.trim().toUpperCase();
  const item = products.get(sku) || { sku, brand: record.brand || '', urls: [], images: [] };
  item.urls.push(record.url);
  if (record.image) item.images.push(record.image);
  products.set(sku, item);
}
const rows = [...products.values()].sort((a,b) => a.brand.localeCompare(b.brand) || a.sku.localeCompare(b.sku));
const missing = rows.filter(row => !row.images.length);
const byBrand = Object.fromEntries([...new Set(missing.map(row=>row.brand))].map(brand=>[brand,missing.filter(row=>row.brand===brand).length]));
console.log(JSON.stringify({ uniqueSkus: rows.length, withImage: rows.length-missing.length, missingImages: missing.length, byBrand, missing }, null, 2));
