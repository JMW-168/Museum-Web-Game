const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const assetsMatch = sw.match(/const SHELL_ASSETS = \[(.*?)\];/s);
assert(assetsMatch, 'SHELL_ASSETS must be declared');
const shellAssets = Function(`return [${assetsMatch[1]}];`)();

for (const asset of shellAssets) {
    const filePath = asset.split('?')[0];
    if (filePath === './') continue;
    assert(fs.existsSync(path.join(root, filePath)), `Precached asset is missing: ${asset}`);
}

const requiredHtmlResources = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)]
    .map((match) => match[1])
    .filter((resource) => /^(?:style\.css|css\/|js\/|manifest\.json|assets\/images\/title\/|assets\/images\/characters\/)/.test(resource));

for (const resource of requiredHtmlResources) {
    assert(shellAssets.includes(resource), `App-shell resource is not precached: ${resource}`);
}

assert(sw.includes("new Request(toAppUrl(asset), { cache: 'reload' })"), 'Shell install must bypass stale HTTP cache');
assert(sw.includes("event.data && event.data.type === 'SKIP_WAITING'"), 'Legacy manual update must remain available for migration');
assert(sw.includes("event.data.type === 'APPLY_STARTUP_UPDATE'"), 'Startup must have a separate guarded activation request');
const installHandler = sw.match(/self\.addEventListener\('install',[\s\S]*?\n\}\);/);
assert(installHandler && !installHandler[0].includes('skipWaiting()'), 'Install must not force an in-progress game to reload');
assert(sw.includes('RUNTIME_CACHE'), 'Played level assets need a separate runtime cache');
assert(sw.includes("['image', 'font', 'audio', 'video']"), 'Runtime cache must cover level media');
assert(sw.includes("request.mode === 'navigate'"), 'Offline navigation must have an app-shell response');
assert(sw.includes('url.pathname.startsWith(`${AR_DEMO_PATH}/`)) return;'), 'AR demo must bypass the game service worker');
assert(sw.includes('startsWith(`${CACHE_PREFIX}-`)'), 'Activation must only delete this app\'s old caches');

const releaseVersion = sw.match(/const RELEASE_VERSION = 'v(\d+)'/);
const registrationVersion = mainVersion(html, /<script src="js\/main\.js\?v=(\d+)"><\/script>/, 'HTML main script');
const cachedMainVersion = mainVersion(sw, /'js\/main\.js\?v=(\d+)'/, 'cached main script');
const main = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
assert(releaseVersion, 'Service worker release version must be declared');
assert.strictEqual(registrationVersion, cachedMainVersion, 'HTML and service worker must use the same main.js query version');
assert(main.includes("register('sw.js', { updateViaCache: 'none' })"),
    'Use a stable SW URL and bypass HTTP cache; changing script URLs causes redundant installs and reloads');

console.log(`Service worker checks passed (${shellAssets.length} app-shell assets).`);

function mainVersion(source, pattern, description) {
    const match = source.match(pattern);
    assert(match, `${description} version must be declared`);
    return match[1];
}
