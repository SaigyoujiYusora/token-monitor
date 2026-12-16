'use strict';

// npm run pack:perf uses a separate clone and leaves the pinned npm scanner intact.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const manifest = require('./vendor/tokscale.json');
const { resolveTargetBinPath } = require('./vendoredTokscale');

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Requires Windows x64');
const root = path.resolve(__dirname, '..');
const source = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'tmp', 'tokscale-' + manifest.commit);
const patch = path.join(__dirname, 'vendor', 'codex-append.patch');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: source, stdio: 'inherit' });
fs.mkdirSync(source, { recursive: true });
if (!fs.existsSync(path.join(source, '.git'))) {
  run('git', ['clone', '--depth', '1', '--branch', manifest.releaseTag,
    'https://github.com/' + manifest.fork + '.git', '.']);
}
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
if (git('rev-parse', 'HEAD') !== manifest.commit) throw new Error('Unexpected Tokscale revision');
if (!process.argv[2] && !git('status', '--porcelain')) run('git', ['apply', patch]);
const diff = git('diff', '--no-ext-diff', '--abbrev=7', '--no-color', 'HEAD');
if (diff.replaceAll('\r', '').replace(/^ $/gm, '') !== fs.readFileSync(patch, 'utf8').replaceAll('\r', '').trim()) {
  throw new Error('Unexpected scanner changes in ' + source);
}
const target = path.join(source, 'target');
run('cargo', ['build', '--release', '--locked', '--bin', 'tokscale', '-j', '4', '--target-dir', target]);
const binary = path.join(target, 'release', 'tokscale.exe');
run(binary, ['--version']);
const vendor = resolveTargetBinPath(manifest.platforms['win32-x64']);
const relative = path.relative(root, vendor);
if (!relative.startsWith('node_modules' + path.sep)) throw new Error('Unexpected npm package path');
const dest = path.join(root, 'dist', 'win-unpacked', 'resources', 'app.asar.unpacked', relative);
if (!fs.existsSync(dest)) throw new Error('Pack the Windows app first');
fs.copyFileSync(binary, dest);
console.log('Installed patched scanner in', dest);
