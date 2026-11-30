const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');

class Target {
    constructor(fields = {}) { Object.assign(this, fields); this.listeners = new Map(); }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    emit(type) { [...(this.listeners.get(type) || [])].forEach((fn) => fn()); }
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function harness({ controlled = true, online = true, supported = true } = {}) {
    const serviceWorker = new Target({ controller: controlled ? {} : null });
    const registration = new Target({ installing: null, waiting: null, update: async () => registration });
    const timers = new Map();
    let timerId = 0;
    const state = { reloads: 0, requests: 0, statuses: [] };
    class Channel {
        constructor() {
            this.port1 = { close() {}, onmessage: null };
            this.port2 = { close() {}, postMessage: (data) => this.port1.onmessage?.({ data }) };
        }
    }
    const context = {
        navigator: { onLine: online, ...(supported ? { serviceWorker } : {}) },
        window: { location: { reload: () => state.reloads++ } },
        MessageChannel: Channel,
        setTimeout: (fn) => { timers.set(++timerId, fn); return timerId; },
        clearTimeout: (id) => timers.delete(id)
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'js/core/StartupUpdate.js'), 'utf8'), context);
    const worker = (initial = 'installing', allowed = true) => new Target({
        state: initial,
        postMessage(data, ports) {
            assert.strictEqual(data.type, 'APPLY_STARTUP_UPDATE');
            state.requests++;
            ports[0].postMessage({ allowed });
            if (allowed) serviceWorker.emit('controllerchange');
        }
    });
    const run = (register = async () => registration) => context.window.StartupUpdate.run({
        register, onStatus: (status) => state.statuses.push(status)
    });
    return { state, run, registration, serviceWorker, worker, timers };
}

(async () => {
    // 無更新與重複 controllerchange 不得重載。
    {
        const h = harness();
        assert.strictEqual(await h.run(), 'current');
        h.serviceWorker.emit('controllerchange');
        assert.strictEqual(h.state.reloads, 0);
        assert.strictEqual(h.timers.size, 0);
    }
    // 已 waiting，以及 update() 才發現的新 worker，均須安裝完成才自動套用。
    {
        const h = harness();
        h.registration.waiting = h.worker('installed');
        assert.strictEqual(await h.run(), 'reloading');
        h.serviceWorker.emit('controllerchange');
        assert.strictEqual(h.state.reloads, 1);
        assert.strictEqual(h.state.requests, 1);
    }
    {
        const h = harness();
        const w = h.worker();
        h.registration.update = async () => {
            h.registration.installing = w;
            h.registration.emit('updatefound');
        };
        const result = h.run();
        await flush();
        assert.strictEqual(h.state.reloads, 0);
        assert.strictEqual(h.state.requests, 0);
        h.registration.installing = null;
        h.registration.waiting = w;
        w.state = 'installed'; w.emit('statechange');
        assert.strictEqual(await result, 'reloading');
        assert.strictEqual(h.state.reloads, 1);
    }
    // 初裝無舊 controller 時不需重載。
    {
        const h = harness({ controlled: false });
        const w = h.worker();
        h.registration.installing = w;
        const result = h.run();
        await flush();
        w.state = 'installed'; w.emit('statechange');
        assert.strictEqual(h.state.requests, 0);
        h.serviceWorker.controller = w;
        h.serviceWorker.emit('controllerchange');
        w.state = 'activated'; w.emit('statechange');
        assert.strictEqual(await result, 'first-install');
        assert.strictEqual(h.state.reloads, 0);
    }
    // 離線與不支援時不呼叫 register，註冊／更新失敗不阻塞。
    for (const options of [{ online: false }, { supported: false }]) {
        const h = harness(options);
        assert.strictEqual(await h.run(() => { throw Error('must not register'); }), 'offline-or-unsupported');
        assert.strictEqual(h.state.reloads, 0);
    }
    for (const phase of ['register', 'update']) {
        const h = harness();
        h.registration.update = async () => { throw Error('network unavailable'); };
        assert.strictEqual(await h.run(phase === 'register'
            ? async () => { throw Error('registration failed'); } : undefined), 'check-failed');
    }
    // 安裝失敗、別頁仍在使用、註冊卡住與安裝逾時，均不得晚到重載。
    {
        const h = harness();
        const w = h.worker();
        h.registration.installing = w;
        const result = h.run(); await flush();
        w.state = 'redundant'; w.emit('statechange');
        assert.strictEqual(await result, 'install-failed');
    }
    {
        const h = harness();
        h.registration.waiting = h.worker('installed', false);
        assert.strictEqual(await h.run(), 'other-window');
        assert.strictEqual(h.state.reloads, 0);
    }
    for (const phase of ['register', 'install', 'activation']) {
        const h = harness();
        const w = h.worker();
        h.registration.installing = w;
        if (phase === 'activation') {
            h.registration.installing = null;
            h.registration.waiting = w;
            w.state = 'installed';
            w.postMessage = () => { h.state.requests++; }; // 沒有 activation 回應。
        }
        const result = h.run(phase === 'register' ? () => new Promise(() => {}) : undefined);
        await flush();
        [...h.timers.values()][0]();
        assert.strictEqual(await result, 'timeout');
        w.state = 'installed'; w.emit('statechange');
        h.serviceWorker.emit('controllerchange');
        assert.strictEqual(h.state.reloads, 0);
    }

    // 真正 SW message handler 必須驗證 client id 及其他同 scope 視窗。
    const handlers = {};
    let clients = [], activations = 0;
    const self = {
        registration: { scope: 'https://museum.test/game/' },
        clients: { matchAll: async () => clients },
        addEventListener: (type, fn) => { handlers[type] = fn; },
        skipWaiting: async () => { activations++; }
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), { self, URL, Set });
    const send = async (windows, source = 'startup') => {
        clients = windows;
        let promise, reply;
        handlers.message({
            data: { type: 'APPLY_STARTUP_UPDATE' }, source: { id: source },
            ports: [{ postMessage: (data) => { reply = data; } }],
            waitUntil: (value) => { promise = value; }
        });
        await promise;
        return reply.allowed;
    };
    const startup = { id: 'startup', url: 'https://museum.test/game/' };
    assert.strictEqual(await send([startup]), true);
    assert.strictEqual(activations, 1);
    assert.strictEqual(await send([startup, { id: 'playing', url: 'https://museum.test/game/?play' }]), false);
    assert.strictEqual(await send([startup], 'unknown'), false);
    assert.strictEqual(await send([]), false);
    assert.strictEqual(activations, 1);
    assert.strictEqual(await send([startup, { id: 'other-app', url: 'https://museum.test/other/' }]), true);
    assert.strictEqual(activations, 2);
    console.log('Startup update lifecycle, timeout, offline, no-late-reload and multi-window checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
