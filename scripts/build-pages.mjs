import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { courseCoverFiles } from '../public/report-guidance.js';

export async function buildPages(output = 'dist/pages') {
  const resources = [
    ['public/app.js', 'app.js'],
    ['public/report-guidance.js', 'report-guidance.js'],
    ['public/styles.css', 'styles.css'],
    ['src/interview.mjs', 'assessment/interview.mjs'],
    ['src/pages.mjs', 'assessment/pages.mjs'],
    ['src/rubric.mjs', 'assessment/rubric.mjs'],
    ...['icons/fa-solid-900.woff2', 'icons/LICENSE.txt', ...courseCoverFiles].map((name) => ['public/' + name, name]),
  ];
  const assets = await Promise.all(resources.map(async ([source, name]) =>
    [name, await readFile(new URL('../' + source, import.meta.url))]));
  const checksum = createHash('sha256');
  for (const [name, content] of assets) checksum.update(name).update(content);
  const assetPath = 'assets/' + checksum.digest('hex').slice(0, 12);
  const directories = new Set(['brand', ...assets.map(([name]) => dirname(assetPath + '/' + name))]);
  await Promise.all([...directories].map((name) => mkdir(join(output, name), { recursive: true })));
  const template = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const index = template
    .replace('data-runtime="server"', 'data-runtime="pages"')
    .replace('./app.js', './' + assetPath + '/app.js')
    .replace('./styles.css', './' + assetPath + '/styles.css');
  const reportPages = Array.from({ length: 6 }, (_, offset) => {
    const level = offset + 1;
    const report = index
      .replace('data-runtime="pages"', 'data-runtime="pages" data-example-level="' + level + '"')
      .replace('<title>AI 职场力测评</title>', '<title>L' + level + ' 测评报告示例 · AI 职场力测评</title>');
    return writeFile(join(output, 'report-l' + level + '.html'), report);
  });
  await Promise.all([
    writeFile(join(output, 'index.html'), index),
    ...reportPages,
    ...assets.map(([name, content]) => writeFile(join(output, assetPath, name), content)),
    ...['logo.png', 'favicon.png'].map((name) =>
      copyFile(new URL('../public/brand/' + name, import.meta.url), join(output, 'brand', name))),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildPages(process.argv[2]);
}
