import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {runInNewContext} from 'node:vm';

const require = createRequire(import.meta.url);
const {transformSync} = createRequire(require.resolve('tsup'))('esbuild');
const normalizeCss = source => transformSync(source, {loader: 'css', minify: true, logLevel: 'silent'}).code;

const packages = [
  '@remote-codex/shared',
  '@remote-codex/plugin-runtime',
  '@remote-codex/plugin-terminal',
  '@remote-codex/thread-ui',
  '@elagente/plugin-xyz',
];
const repository = 'https://github.com/the-matter-lab/elagente-workbench-ui';
const [commit, destination] = process.argv.slice(2);
assert.match(commit ?? '', /^[a-f0-9]{40}$/);
assert.ok(destination, 'Pass an output directory');
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), commit);
const output = resolve(destination);
const short = commit.slice(0, 8);
const tag = `elagente-ui-${short}`;
const manifest = {repository, tag, commit, downloadBase: `${repository}/releases/download/${tag}`, packages: {}};
const staging = mkdtempSync(join(tmpdir(), 'workbench-ui-release-'));
try {
  execFileSync('pnpm', [...packages.map(name => `--filter=${name}`), '-r', '--if-present', 'build'], {stdio: 'inherit'});
  for (const name of packages) {
    const packed = execFileSync('pnpm', [`--filter=${name}`, 'pack', '--json', '--pack-destination', staging], {encoding: 'utf8'});
    const {filename} = JSON.parse(packed);
    const archive = resolve(staging, filename);
    if (name === '@remote-codex/thread-ui') {
      const entry = path => execFileSync('tar', ['-xOf', archive, `package/${path}`], {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024});
      const stylesheet = normalizeCss(entry('src/styles/composer-plan.css'));
      const bundled = [...entry('dist/index.js').matchAll(/styleInject\(("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\)/g)]
        .map(([, literal]) => normalizeCss(runInNewContext(literal)));
      assert.ok(bundled.includes(stylesheet), 'Packed composer CSS must match the CSS injected by dist/index.js');
    }
    const publishedName = basename(filename).replace(/\.tgz$/, `-${short}.tgz`);
    manifest.packages[publishedName] = createHash('sha256').update(readFileSync(archive)).digest('hex');
    renameSync(archive, join(staging, publishedName));
  }
  mkdirSync(output, {recursive: true});
  for (const file of Object.keys(manifest.packages)) renameSync(join(staging, file), join(output, file));
  writeFileSync(join(output, 'workbench-ui-release.json'), `${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  rmSync(staging, {recursive: true, force: true});
}
