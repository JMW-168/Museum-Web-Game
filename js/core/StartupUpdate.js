// 只在首頁尚未開放操作的啟動期間套用新版；逾時後不再自動重載。
const StartupUpdate = {
    run({ register, onStatus = () => {}, timeoutMs = 15000 }) {
        if (!('serviceWorker' in navigator) || navigator.onLine === false) {
            return Promise.resolve('offline-or-unsupported');
        }

        return new Promise((resolve) => {
            const serviceWorker = navigator.serviceWorker;
            const wasControlled = Boolean(serviceWorker.controller);
            const cleanup = [];
            const watched = new Set();
            let finished = false;
            let applying = false;
            let checked = false;
            let registration;

            const finish = (result) => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                cleanup.forEach((dispose) => dispose());
                resolve(result);
            };
            const listen = (target, type, handler) => {
                target.addEventListener(type, handler);
                cleanup.push(() => target.removeEventListener(type, handler));
            };
            const timer = setTimeout(() => finish('timeout'), timeoutMs);
            listen(serviceWorker, 'controllerchange', () => {
                if (finished || !applying) return;
                finish('reloading');
                window.location.reload();
            });

            const apply = (worker) => {
                if (finished || applying) return;
                applying = true;
                onStatus('updating');
                // 由 waiting worker 查核其他視窗，避免只在本頁判斷而中斷別頁。
                const channel = new MessageChannel();
                cleanup.push(() => { channel.port1.close(); channel.port2.close(); });
                channel.port1.onmessage = ({ data }) => {
                    if (!data?.allowed) finish('other-window');
                };
                try {
                    worker.postMessage({ type: 'APPLY_STARTUP_UPDATE' }, [channel.port2]);
                } catch (_) {
                    finish('activation-failed');
                }
            };
            const inspect = (worker) => {
                if (!worker || finished) return;
                const stateChanged = () => {
                    if (finished) return;
                    if (worker.state === 'redundant') finish('install-failed');
                    else if (worker.state === 'installed' && checked && wasControlled) apply(worker);
                    else if (worker.state === 'activated' && !wasControlled) finish('first-install');
                };
                if (!watched.has(worker)) {
                    watched.add(worker);
                    listen(worker, 'statechange', stateChanged);
                }
                onStatus('updating');
                stateChanged();
            };

            onStatus('checking');
            Promise.resolve().then(register).then(async (result) => {
                if (finished) return;
                registration = result;
                listen(registration, 'updatefound', () => inspect(registration.installing));
                inspect(registration.installing);
                // register() 本身不保證這次已完成伺服器版本檢查。
                await registration.update();
                if (finished) return;
                checked = true;
                const worker = registration.installing || registration.waiting;
                if (worker) inspect(worker);
                else finish('current');
            }).catch(() => finish('check-failed'));
        });
    }
};

window.StartupUpdate = StartupUpdate;
