import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function buildPages(output = 'dist/pages') {
  await Promise.all(['assessment', 'brand'].map((name) => mkdir(join(output, name), { recursive: true })));
  const assets = [
    ['public/app.js', 'app.js'],
    ['public/report-guidance.js', 'report-guidance.js'],
    ['public/styles.css', 'styles.css'],
    ['public/brand/logo.png', 'brand/logo.png'],
    ['public/brand/favicon.png', 'brand/favicon.png'],
    ['src/interview.mjs', 'assessment/interview.mjs'],
    ['src/pages.mjs', 'assessment/pages.mjs'],
    ['src/rubric.mjs', 'assessment/rubric.mjs'],
  ];
  const template = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const index = template.replace('data-runtime="server"', 'data-runtime="pages"');
  await Promise.all([
    writeFile(join(output, 'index.html'), index),
    ...assets.map(([source, target]) => copyFile(new URL('../' + source, import.meta.url), join(output, target))),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildPages(process.argv[2]);
}
