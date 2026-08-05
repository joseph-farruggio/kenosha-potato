// Downloads variety photos + logo from the still-live legacy site into
// public/images/. Idempotent: skips files already present. Run: npm run images
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const BASE = 'http://www.curzio.com/N/';
const varsDir = join(root, 'public', 'images', 'varieties');
mkdirSync(varsDir, { recursive: true });

const varieties = JSON.parse(readFileSync(join(root, 'src', 'data', 'varieties.json')));

// Build the download list: {url, dest}
const jobs = [];
for (const v of varieties) {
  if (!v.image || !v.imageOrig) continue;
  jobs.push({
    url: BASE + 'Potato_pix/' + v.imageOrig,
    dest: join(varsDir, v.image),
    name: v.image,
  });
}
// logo
jobs.push({ url: BASE + 'nblogo150.jpg', dest: join(root, 'public', 'images', 'logo.jpg'), name: 'logo.jpg' });

const CONCURRENCY = 8;
let ok = 0, skip = 0, fail = 0;
const failures = [];

async function download(job) {
  if (existsSync(job.dest) && statSync(job.dest).size > 0) { skip++; return; }
  try {
    const res = await fetch(job.url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) throw new Error('too small (' + buf.length + 'b)');
    writeFileSync(job.dest, buf);
    ok++;
  } catch (err) {
    fail++;
    failures.push({ name: job.name, url: job.url, error: String(err.message || err) });
  }
}

// simple concurrency pool
async function run() {
  const queue = [...jobs];
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const job = queue.shift();
      await download(job);
      if ((ok + fail) % 50 === 0 && (ok + fail) > 0) process.stdout.write(`  …${ok + skip + fail}/${jobs.length}\n`);
    }
  });
  await Promise.all(workers);
}

console.log(`Downloading ${jobs.length} images from ${BASE} …`);
await run();
console.log(`\nDone.  downloaded=${ok}  skipped(existing)=${skip}  failed=${fail}`);
if (failures.length) {
  writeFileSync(join(root, 'src', 'data', 'image-failures.json'), JSON.stringify(failures, null, 2));
  console.log('Failures written to src/data/image-failures.json:');
  for (const f of failures.slice(0, 20)) console.log('  ✗', f.name, '—', f.error);
}
