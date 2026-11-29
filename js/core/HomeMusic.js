// 首頁專用配樂；與關卡共用 AudioManager 的單一 BGM 播放器。
const HomeMusic = {
    source: 'assets/sounds/home-chinese-lantern-08-55.mp3',
    active: false,
    disabled: false,

    init() {
        this.button = document.getElementById('home-music-toggle');
        this.player = window.AudioManager?.bgMusic;
        if (!this.player || !this.button) return;
        try { this.disabled = localStorage.getItem('home-music-disabled') === 'true'; } catch (_) {}
        this.button.addEventListener('click', () => {
            // 被自動播放政策擋住時，此按鈕直接啟動；播放中則關閉。
            this.disabled = !this.player.paused && !this.disabled;
            try { localStorage.setItem('home-music-disabled', String(this.disabled)); } catch (_) {}
            if (this.disabled) this.player.pause();
            else this.play();
            this.render();
        });
        const unlock = (event) => {
            if (event.target?.closest?.('#home-music-toggle')) return;
            if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
            this.play();
        };
        document.addEventListener('click', unlock, true);
        document.addEventListener('keydown', unlock, true);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.active) this.player.pause();
            else this.play();
        });
        window.addEventListener('pagehide', () => { if (this.active) this.player.pause(); });
        window.addEventListener('pageshow', () => this.play());
        ['play', 'pause', 'error'].forEach((name) => this.player.addEventListener(name, () => this.render()));
        this.setScene('start-menu');
    },

    setScene(sceneId) {
        if (!this.player) return;
        const wasActive = this.active;
        this.active = sceneId === 'start-menu';
        if (this.active) {
            if (!wasActive) {
                this.player.src = this.source;
                this.player.loop = true;
                this.player.volume = 0.3;
            }
            this.play();
        } else if (wasActive) {
            // 同步停止，避免延後的淡出回呼誤停下一關的 BGM。
            this.player.pause();
            this.player.currentTime = 0;
        }
        this.render();
    },

    play() {
        if (!this.active || this.disabled || document.hidden || !this.player?.paused) return;
        // 自動播放被拒絕或素材缺失都不阻擋首頁與出發按鈕。
        this.player.play()?.catch(() => this.render());
    },

    render() {
        if (!this.button) return;
        const playing = this.active && !this.disabled && !this.player.paused;
        const key = playing ? 'music.off' : 'music.on';
        this.button.dataset.i18n = key;
        this.button.textContent = window.t ? t(key) : (playing ? '關閉音樂' : '開啟音樂');
        this.button.setAttribute('aria-pressed', String(playing));
    }
};
window.HomeMusic = HomeMusic;
