// Builds the published site: copies web/, adds launch-screen links, and stamps the service worker with a content
// hash and file list so every change reaches the phone. Usage: node scripts/build-web.mjs <out-dir>
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const src = new URL('../web/', import.meta.url).pathname, out = process.argv[2];
if (!out) throw new Error('Say where to build to');
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

const links = readdirSync(join(out, 'splash')).map((f) => {
  const [, w, h, r] = f.match(/^(\d+)x(\d+)@(\d)\.png$/);
  return `<link rel="apple-touch-startup-image" href="splash/${f}" media="(device-width:${w}px) and (device-height:${h}px) and (-webkit-device-pixel-ratio:${r}) and (orientation:portrait)">`;
});
const page = join(out, 'index.html');
writeFileSync(page, readFileSync(page, 'utf8').replace('<!--SPLASH-->', links.join('\n')));

const files = walk(out).map((f) => relative(out, f)).filter((f) => !/^(sw\.js|index\.html|splash\/|fonts\/OFL)/.test(f)).sort();
const hash = createHash('sha256');
for (const f of ['index.html', 'sw.js', ...files]) hash.update(f).update(readFileSync(join(out, f)));
const sw = join(out, 'sw.js'), version = hash.digest('hex').slice(0, 12);
writeFileSync(sw, readFileSync(sw, 'utf8').replace("const VERSION = 'dev'", `const VERSION = '${version}'`).replace('const FILES = []', `const FILES = ${JSON.stringify(['./', ...files])}`));
writeFileSync(join(out, '.nojekyll'), '');
console.log(`Built ${version}: ${files.length + 1} files cached`);
