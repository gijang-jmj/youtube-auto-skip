const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../extension/manifest.json');
const pkg = require('../package.json');

if (manifest.version !== pkg.version) throw new Error('Version mismatch');
const root = path.resolve(__dirname, '..');
const extension = path.join(root, 'extension');
const dist = path.join(root, 'dist');
const files = [
  'manifest.json', 'content.js', 'popup.html', 'popup.js', 'popup.css',
  ...Object.values(manifest.icons),
  ...['en', 'ja', 'ko'].map(locale => '_locales/' + locale + '/messages.json'),
];
function pack(directory, name, contents) {
  const archive = path.join(dist, name + '-' + pkg.version + '.zip');
  const tar = process.platform === 'win32' ? 'tar.exe' : 'bsdtar';
  execFileSync(tar, ['-acf', archive, ...contents], { cwd: directory });
  const entries = execFileSync(tar, ['-tf', archive], { encoding: 'utf8' }).trim().split(/\r?\n/);
  if (entries.length !== contents.length || contents.some(file => !entries.includes(file))) {
    throw new Error('Unexpected ZIP contents');
  }
  console.log(archive, '(' + contents.length + ' files)');
}

fs.mkdirSync(dist, { recursive: true });
pack(extension, pkg.name, files);

// Chrome does not support debugger as an optional permission.
const input = path.join(dist, 'browser-input');
for (const file of files) {
  if (file === 'manifest.json') continue;
  fs.mkdirSync(path.dirname(path.join(input, file)), { recursive: true });
  fs.copyFileSync(path.join(extension, file), path.join(input, file));
}
fs.copyFileSync(path.join(root, 'variants/input/background.js'), path.join(input, 'background.js'));
fs.writeFileSync(path.join(input, 'manifest.json'), JSON.stringify({
  ...manifest,
  name: manifest.name + ' (Browser Input)',
  permissions: [...manifest.permissions, 'debugger'],
  background: { service_worker: 'background.js' },
}, null, 2) + '\n');
pack(input, pkg.name + '-browser-input', [...files, 'background.js']);
