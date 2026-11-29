const CakeStationGame = {
    container: null,
    state: null,
    listeners: [],
    timers: [],
    holdAnimationId: null,
    holdCompleteTimer: null,
    holdDurationMs: 1000,
    stepOrder: ['dough', 'filling', 'rotate', 'move', 'press'],
    lastResult: null,
    cardLogoUrl: 'assets/images/credits/museum-logo.jpg',
    mode: 'standalone',
    analyticsMode: 'standalone',
    guideShown: false,
    onComplete: null,
    onExit: null,
    essentialImageUrls: [
        'assets/images/station-cake/background.webp',
        'assets/images/station-cake/icon-turtle.webp',
        'assets/images/station-cake/icon-luck.webp',
        'assets/images/station-cake/icon-fish.webp',
        'assets/images/station-cake/icon-coins.webp',
        'assets/images/station-cake/dough-in-bowl.webp',
        'assets/images/station-cake/filling-bowl.webp',
        'assets/images/station-cake/mold-blank.webp'
    ],
    deferredImageUrls: [
        'assets/images/station-cake/dough-bowl-empty.webp',
        'assets/images/station-cake/dough-pressed.webp',
        'assets/images/station-cake/filling-ball.webp',
        'assets/images/station-cake/filling-wrapping.webp',
        'assets/images/station-cake/mold-turtle.webp',
        'assets/images/station-cake/mold-luck.webp',
        'assets/images/station-cake/mold-fish.webp',
        'assets/images/station-cake/mold-coins.webp',
        'assets/images/station-cake/cake-turtle.webp',
        'assets/images/station-cake/cake-luck.webp',
        'assets/images/station-cake/cake-fish.webp',
        'assets/images/station-cake/cake-coins.webp',
        'assets/images/credits/museum-logo.jpg'
    ],

    tr(key, tokens) {
        return typeof window.t === 'function' ? window.t(key, tokens) : key;
    },

    localizePattern(pattern) {
        return {
            ...pattern,
            name: pattern.nameKey ? this.tr(pattern.nameKey) : pattern.name,
            meaning: pattern.meaningKey ? this.tr(pattern.meaningKey) : pattern.meaning,
            blessing: pattern.blessingKey ? this.tr(pattern.blessingKey) : pattern.blessing
        };
    },

    warmCakeAssets() {
        if (typeof LoadingManager === 'undefined' || !LoadingManager.preloadImages) return Promise.resolve();
        return LoadingManager.preloadImages(this.essentialImageUrls, { timeoutMs: 12000 })
            .then(() => LoadingManager.preloadImages(this.deferredImageUrls, { timeoutMs: 12000 }))
            .catch((error) => {
                if (window.Logger) window.Logger.warn('關卡四進場前預載失敗，進入後仍會由瀏覽器重試:', error);
            });
    },

    start(options = {}) {
        this.stop();
        this.mode = options.mode || 'standalone';
        this.analyticsMode = this.mode;
        this.onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;
        this.onExit = typeof options.onExit === 'function' ? options.onExit : null;
        if (window.StationGame) StationGame.stop();
        showScene('game-container');
        if (window.AudioManager) AudioManager.stopBGM();
        this.createShell();
        this.state = {
            introIndex: 0,
            topOrder: [],
            bottomOrder: [],
            matchedIds: [],
            resolvingMatch: false,
            keyboardEndpoint: null,
            selectedPatternId: null,
            makeStep: 'dough',
            doughPositioned: false,
            fillingAdded: false,
            moldFaceIndex: 0,
            moldPositioned: false,
            holding: false,
            holdStartedAt: 0
        };
        this.showIntro(0);
    },

    get patterns() {
        return Array.isArray(window.CakePatterns)
            ? window.CakePatterns.map((pattern) => this.localizePattern(pattern))
            : [];
    },

    createShell() {
        const parent = document.getElementById('game-wrapper') || document.body;
        document.body.classList.add('cake-station-active');
        this.container = document.createElement('div');
        this.container.className = 'station-game station-game-cake';
        parent.appendChild(this.container);
    },

    showIntro(index) {
        const pattern = this.patterns[index];
        if (!this.container || !this.state || !pattern) {
            this.showDataError();
            return;
        }
        this.removeListeners();
        this.state.introIndex = index;
        const isLast = index === this.patterns.length - 1;
        this.container.innerHTML = `
            <section class="cake-card-panel">
                <button type="button" class="station-secondary station-corner-exit" data-exit>${this.tr('station.cake.leave')}</button>
                <div class="station-kicker-line">${this.tr('station.cake.kicker')}</div>
                <div class="cake-step-label">${this.tr('station.cake.intro.progress', { current: index + 1, total: this.patterns.length })}</div>
                <div class="cake-intro-card">
                    <div class="cake-pattern-frame"><img src="${pattern.introImage}" alt="${pattern.name}"></div>
                    <div class="cake-intro-copy">
                        <h1>${pattern.name}</h1>
                        <p class="cake-meaning">${pattern.meaning}</p>
                        <p>${pattern.blessing}</p>
                    </div>
                </div>
                <div class="cake-intro-dots" aria-label="${this.tr('station.cake.intro.aria')}">
                    ${this.patterns.map((item, itemIndex) => `<span class="${itemIndex <= index ? 'read' : ''}">${item.name}</span>`).join('')}
                </div>
                <div class="station-actions cake-actions">
                    ${index > 0 ? `<button type="button" class="station-secondary" data-prev>${this.tr('station.cake.intro.prev')}</button>` : ''}
                    <button type="button" class="station-primary" data-next>${this.tr(isLast ? 'station.cake.intro.startMatch' : 'station.cake.intro.next')}</button>
                </div>
            </section>`;
        this.listen(this.container.querySelector('[data-exit]'), 'click', () => this.close());
        this.listen(this.container.querySelector('[data-prev]'), 'click', () => this.showIntro(index - 1));
        this.listen(this.container.querySelector('[data-next]'), 'click', () => {
            this.playClick();
            if (isLast) this.startMatching();
            else this.showIntro(index + 1);
        });
    },

    startMatching() {
        if (!this.state) return;
        window.GameAnalytics?.start('cake', this.mode);
        const ids = this.patterns.map((pattern) => pattern.id);
        this.state.topOrder = this.shuffle(ids);
        this.state.bottomOrder = this.shuffle(ids);
        this.state.matchedIds = [];
        this.state.resolvingMatch = false;
        this.state.keyboardEndpoint = null;
        this.renderMatching();
    },

    renderMatching() {
        if (!this.container || !this.state) return;
        this.removeListeners();
        const allMatched = this.state.matchedIds.length === this.patterns.length;
        const topCards = this.state.topOrder.map((id) => {
            const pattern = this.getPattern(id);
            const matched = this.state.matchedIds.includes(id);
            return `<div class="cake-match-card cake-match-pattern ${matched ? 'matched' : ''}" data-card-side="top" data-pattern-id="${id}">
                <img src="${pattern.introImage}" alt="${pattern.name}">
                <button type="button" class="cake-connector cake-connector-bottom" data-connector data-side="top" data-pattern-id="${id}" ${matched ? 'disabled' : ''} aria-label="${this.tr('station.cake.match.from', { name: pattern.name })}"></button>
            </div>`;
        }).join('');
        const bottomCards = this.state.bottomOrder.map((id) => {
            const pattern = this.getPattern(id);
            const matched = this.state.matchedIds.includes(id);
            return `<div class="cake-match-card cake-match-meaning ${matched ? 'matched' : ''}" data-card-side="bottom" data-pattern-id="${id}">
                <button type="button" class="cake-connector cake-connector-top" data-connector data-side="bottom" data-pattern-id="${id}" ${matched ? 'disabled' : ''} aria-label="${this.tr('station.cake.match.to', { meaning: pattern.meaning })}"></button>
                <strong>${pattern.meaning}</strong>
            </div>`;
        }).join('');
        this.container.innerHTML = `
            <section class="cake-match-panel">
                <button type="button" class="station-secondary station-corner-exit" data-exit>${this.tr('station.cake.leave')}</button>
                <div class="cake-heading-row">
                    <div><div class="station-kicker-line">${this.tr('station.cake.kicker')}</div><h1>${this.tr('station.cake.match.title')}</h1></div>
                    <p>${this.tr('station.cake.match.help')}</p>
                </div>
                <div class="cake-match-board" data-match-board>
                    <svg class="cake-match-lines" data-match-lines aria-hidden="true"><path class="cake-live-line" data-live-line></path></svg>
                    <div class="cake-match-row cake-match-top" aria-label="${this.tr('station.cake.match.patterns')}">${topCards}</div>
                    <div class="cake-match-gap" aria-hidden="true"><span>${this.tr('station.cake.match.drag')}</span></div>
                    <div class="cake-match-row cake-match-bottom" aria-label="${this.tr('station.cake.match.meanings')}">${bottomCards}</div>
                </div>
                <div class="cake-match-feedback" data-match-feedback aria-live="polite">
                    ${allMatched ? this.tr('station.cake.match.complete') : this.tr('station.cake.match.count', { current: this.state.matchedIds.length, total: this.patterns.length })}
                </div>
                <div class="station-actions cake-actions"><button type="button" class="station-primary" data-to-select ${allMatched ? '' : 'disabled'}>${this.tr('station.cake.match.select')}</button></div>
            </section>`;
        this.listen(this.container.querySelector('[data-exit]'), 'click', () => this.close());
        this.container.querySelectorAll('[data-card-side]').forEach((card) => {
            this.listen(card, 'pointerdown', (event) => this.startMatchDrag(event));
        });
        this.container.querySelectorAll('[data-connector]').forEach((connector) => {
            this.listen(connector, 'keydown', (event) => this.handleMatchKey(event));
        });
        this.listen(this.container.querySelector('[data-to-select]'), 'click', () => {
            this.playClick();
            this.showSelection();
        });
        this.listen(window, 'resize', () => this.positionMatchLines());
        requestAnimationFrame(() => this.positionMatchLines());
        this.showMatchGuide();
    },

    showMatchGuide() {
        const panel = this.container?.querySelector('.cake-match-panel');
        if (this.guideShown || !panel || typeof StationIntroGuide === 'undefined') return;
        this.guideShown = true;
        StationIntroGuide.start({
            host: panel,
            steps: [
                { selector: '.cake-match-top', textKey: 'station.cake.guide.match' },
                { selector: '[data-to-select]', textKey: 'station.cake.guide.select' }
            ],
            onFinish: () => {}
        });
    },

    startMatchDrag(event) {
        if (!this.state || this.state.resolvingMatch || !event.isPrimary) return;
        const sourceCard = event.currentTarget.closest('[data-card-side]');
        const source = sourceCard?.querySelector('[data-connector]');
        if (!source || source.disabled) return;
        event.preventDefault();
        const sourceSide = source.dataset.side;
        const sourceId = source.dataset.patternId;
        sourceCard.setPointerCapture?.(event.pointerId);
        sourceCard.classList.add('connecting');
        const draw = (pointerEvent) => this.drawLiveLine(source, pointerEvent.clientX, pointerEvent.clientY);
        const cleanup = () => {
            source.classList.remove('active');
            sourceCard.classList.remove('connecting');
            sourceCard.removeEventListener('pointermove', move);
            sourceCard.removeEventListener('pointerup', finish);
            sourceCard.removeEventListener('pointercancel', cancel);
        };
        const move = (moveEvent) => {
            if (moveEvent.pointerId !== event.pointerId) return;
            source.classList.add('active');
            draw(moveEvent);
        };
        const finish = (finishEvent) => {
            if (finishEvent.pointerId !== event.pointerId) return;
            const target = this.findMatchTarget(finishEvent.clientX, finishEvent.clientY, sourceSide);
            cleanup();
            this.clearLiveLine();
            if (target) {
                this.resolveMatch(sourceId, target.dataset.patternId, source, target);
            } else {
                this.setMatchFeedback(this.tr('station.cake.match.near'));
            }
        };
        const cancel = (cancelEvent) => {
            if (cancelEvent.pointerId !== event.pointerId) return;
            cleanup();
            this.clearLiveLine();
        };
        sourceCard.addEventListener('pointermove', move);
        sourceCard.addEventListener('pointerup', finish);
        sourceCard.addEventListener('pointercancel', cancel);
        draw(event);
    },

    findMatchTarget(clientX, clientY, sourceSide) {
        const hitCard = document.elementFromPoint(clientX, clientY)?.closest('[data-card-side]');
        const directTarget = hitCard?.querySelector('[data-connector]');
        if (directTarget && !directTarget.disabled && directTarget.dataset.side !== sourceSide) return directTarget;

        let nearest = null;
        let nearestDistance = 64;
        this.container?.querySelectorAll(`[data-connector]:not(:disabled)`).forEach((connector) => {
            if (connector.dataset.side === sourceSide) return;
            const rect = connector.getBoundingClientRect();
            const distance = Math.hypot(clientX - (rect.left + rect.width / 2), clientY - (rect.top + rect.height / 2));
            if (distance <= nearestDistance) {
                nearest = connector;
                nearestDistance = distance;
            }
        });
        return nearest;
    },

    handleMatchKey(event) {
        if ((event.key !== 'Enter' && event.key !== ' ') || !this.state || this.state.resolvingMatch) return;
        event.preventDefault();
        const endpoint = { side: event.currentTarget.dataset.side, id: event.currentTarget.dataset.patternId };
        if (!this.state.keyboardEndpoint || this.state.keyboardEndpoint.side === endpoint.side) {
            this.state.keyboardEndpoint = endpoint;
            this.container.querySelectorAll('.cake-match-card.keyboard-selected').forEach((card) => card.classList.remove('keyboard-selected'));
            event.currentTarget.closest('.cake-match-card')?.classList.add('keyboard-selected');
            this.setMatchFeedback(this.tr('station.cake.match.firstEndpoint'));
            return;
        }
        const source = this.state.keyboardEndpoint;
        this.state.keyboardEndpoint = null;
        this.resolveMatch(source.id, endpoint.id);
    },

    resolveMatch(sourceId, targetId, sourceConnector, targetConnector) {
        if (!this.state || this.state.resolvingMatch) return;
        if (sourceId === targetId) {
            if (!this.state.matchedIds.includes(sourceId)) this.state.matchedIds.push(sourceId);
            this.playClick();
            this.renderMatching();
            return;
        }
        this.state.resolvingMatch = true;
        [sourceConnector, targetConnector].forEach((connector) => connector?.closest('.cake-match-card')?.classList.add('wrong'));
        this.setMatchFeedback(this.tr('station.cake.match.wrong'));
        this.playWrong();
        this.timers.push(setTimeout(() => {
            if (!this.state) return;
            this.state.resolvingMatch = false;
            this.renderMatching();
        }, 650));
    },

    drawLiveLine(source, clientX, clientY) {
        const board = this.container?.querySelector('[data-match-board]');
        const line = this.container?.querySelector('[data-live-line]');
        if (!board || !line) return;
        const boardRect = board.getBoundingClientRect();
        const sourceRect = source.getBoundingClientRect();
        const x1 = sourceRect.left + sourceRect.width / 2 - boardRect.left;
        const y1 = sourceRect.top + sourceRect.height / 2 - boardRect.top;
        const x2 = clientX - boardRect.left;
        const y2 = clientY - boardRect.top;
        line.setAttribute('d', this.connectionPath(x1, y1, x2, y2));
        line.classList.add('visible');
    },

    clearLiveLine() {
        const line = this.container?.querySelector('[data-live-line]');
        if (!line) return;
        line.removeAttribute('d');
        line.classList.remove('visible');
    },

    positionMatchLines() {
        const board = this.container?.querySelector('[data-match-board]');
        const svg = this.container?.querySelector('[data-match-lines]');
        if (!board || !svg || !this.state) return;
        const boardRect = board.getBoundingClientRect();
        svg.setAttribute('viewBox', `0 0 ${boardRect.width} ${boardRect.height}`);
        svg.querySelectorAll('.cake-fixed-line').forEach((line) => line.remove());
        this.state.matchedIds.forEach((id) => {
            const top = board.querySelector(`[data-connector][data-side="top"][data-pattern-id="${id}"]`);
            const bottom = board.querySelector(`[data-connector][data-side="bottom"][data-pattern-id="${id}"]`);
            if (!top || !bottom) return;
            const topRect = top.getBoundingClientRect();
            const bottomRect = bottom.getBoundingClientRect();
            const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            line.setAttribute('class', 'cake-fixed-line');
            line.setAttribute('d', this.connectionPath(
                topRect.left + topRect.width / 2 - boardRect.left,
                topRect.top + topRect.height / 2 - boardRect.top,
                bottomRect.left + bottomRect.width / 2 - boardRect.left,
                bottomRect.top + bottomRect.height / 2 - boardRect.top
            ));
            svg.insertBefore(line, svg.firstChild);
        });
    },

    connectionPath(x1, y1, x2, y2) {
        const middleY = (y1 + y2) / 2;
        return `M ${x1} ${y1} C ${x1} ${middleY}, ${x2} ${middleY}, ${x2} ${y2}`;
    },

    setMatchFeedback(message) {
        const feedback = this.container?.querySelector('[data-match-feedback]');
        if (feedback) feedback.textContent = message;
    },

    showSelection() {
        if (!this.container || !this.state) return;
        this.removeListeners();
        this.state.selectedPatternId = null;
        this.container.innerHTML = `
            <section class="cake-select-panel">
                <button type="button" class="station-secondary station-corner-exit" data-exit>${this.tr('station.cake.leave')}</button>
                <div class="station-kicker-line">${this.tr('station.cake.kicker')}</div>
                <p class="cake-select-help">${this.tr('station.cake.select.help')}</p>
                <div class="cake-pattern-options">
                    ${this.patterns.map((pattern) => `<button type="button" class="cake-pattern-option" data-select-pattern="${pattern.id}">
                        <span class="cake-option-image"><img src="${pattern.introImage}" alt=""></span>
                        <strong>${pattern.name}</strong><span>${pattern.meaning}</span>
                    </button>`).join('')}
                </div>
                <div class="station-actions cake-actions"><button type="button" class="station-primary" data-confirm-pattern disabled>${this.tr('station.cake.select.start')}</button></div>
            </section>`;
        this.listen(this.container.querySelector('[data-exit]'), 'click', () => this.close());
        this.container.querySelectorAll('[data-select-pattern]').forEach((button) => {
            this.listen(button, 'click', () => {
                this.state.selectedPatternId = button.dataset.selectPattern;
                this.container.querySelectorAll('[data-select-pattern]').forEach((option) => option.classList.toggle('selected', option === button));
                this.container.querySelector('[data-confirm-pattern]').disabled = false;
                this.playClick();
            });
        });
        this.listen(this.container.querySelector('[data-confirm-pattern]'), 'click', () => {
            const targetIndex = this.patterns.findIndex((item) => item.id === this.state.selectedPatternId);
            if (targetIndex < 0) return;
            this.state.makeStep = 'dough';
            this.state.doughPositioned = false;
            this.state.fillingAdded = false;
            this.state.moldPositioned = false;
            this.state.moldFaceIndex = (targetIndex + 1) % this.patterns.length;
            this.showMaking();
        });
    },

    showMaking() {
        const target = this.getPattern(this.state?.selectedPatternId);
        const face = this.patterns[this.state?.moldFaceIndex];
        if (!this.container || !this.state || !target || !face) return;
        this.removeListeners();
        this.cancelHold(true);
        const step = this.state.makeStep;
        const prompt = {
            dough: this.tr('station.cake.make.feedback.dough'),
            filling: this.tr('station.cake.make.feedback.filling'),
            wrapping: this.tr('station.cake.make.feedback.wrapping'),
            wrapped: this.tr('station.cake.make.feedback.wrapped'),
            rotate: this.tr('station.cake.make.feedback.rotate', { name: target.name }),
            move: this.tr('station.cake.make.feedback.move'),
            press: this.tr('station.cake.make.feedback.press')
        }[step];
        const stepTrackKey = (step === 'wrapping' || step === 'wrapped') ? 'filling' : step;
        const stepIndex = this.stepOrder.indexOf(stepTrackKey);
        const doughBig = step === 'wrapping' || step === 'wrapped' || step === 'rotate' || step === 'move' || step === 'press';
        this.container.innerHTML = `
            <section class="cake-making-panel" data-make-step="${step}">
                <button type="button" class="station-secondary station-corner-exit" data-exit>${this.tr('station.cake.leave')}</button>
                <div class="cake-making-header">
                    <div><span class="station-kicker-line">${this.tr('station.cake.make.kicker')}</span><strong>${this.tr('station.cake.make.target', { name: target.name })}</strong></div>
                    <div class="cake-target-chip"><span>${target.meaning}</span><img src="${target.introImage}" alt=""></div>
                </div>
                <ol class="cake-step-track" aria-label="${this.tr('station.cake.make.steps')}">
                    ${this.stepOrder.map((stepId, index) => `<li class="${index < stepIndex ? 'done' : index === stepIndex ? 'current' : ''}"><span>${index < stepIndex ? '✓' : index + 1}</span>${this.tr(`station.cake.make.step.${stepId}`)}</li>`).join('')}
                </ol>
                <div class="cake-guidance" data-making-feedback aria-live="polite"><span class="cake-hand-hint">☝</span><strong>${prompt}</strong></div>
                <div class="cake-workbench" data-workbench>
                    <div class="cake-zone-label cake-left-label">${this.tr(step === 'filling' ? 'station.cake.make.filling' : 'station.cake.make.dough')}</div>
                    <div class="cake-zone-label cake-center-label">${this.tr('station.cake.make.pressZone')}</div>
                    <div class="cake-zone-label cake-right-label">${this.tr('station.cake.make.tool')}</div>
                    <div class="cake-dough-tray ${step === 'filling' ? 'filling-mode' : ''}" aria-hidden="true"></div>
                    <div class="cake-work-zone ${this.state.doughPositioned ? 'has-dough' : ''}" data-work-zone><span>${this.tr(this.state.doughPositioned ? 'station.cake.make.doughReady' : 'station.cake.make.placeHere')}</span></div>
                    <button type="button" class="cake-dough ${this.state.doughPositioned ? 'snapped' : ''} ${doughBig ? 'big' : ''} ${step === 'wrapping' ? 'wrapping' : ''}" data-dough aria-label="${this.tr(this.state.doughPositioned ? 'station.cake.make.doughReadyAria' : 'station.cake.make.dragDough')}" ${this.state.doughPositioned ? 'tabindex="-1"' : ''}></button>
                    ${step === 'filling' ? `<button type="button" class="cake-filling-ball" data-filling aria-label="${this.tr('station.cake.make.dragFilling')}"></button>` : ''}
                    <div class="cake-mold-dock"></div>
                    <button type="button" class="cake-mold-tool ${this.state.moldPositioned ? 'positioned' : ''} step-${step}" data-mold-tool aria-label="${this.tr('station.cake.make.toolFace', { name: face.name })}">
                        <span class="cake-mold-handle"><i></i></span>
                        <span class="cake-mold-block">
                            <span class="cake-mold-face"><img src="${face.moldImage}" alt="" draggable="false"><b>${face.name}</b></span>
                            <span class="cake-mold-side"></span>
                            <span class="cake-press-fill" data-hold-fill></span>
                        </span>
                    </button>
                    ${step === 'rotate' ? `<div class="cake-rotate-controls" aria-label="${this.tr('station.cake.make.rotateAria')}">
                        <button type="button" class="cake-rotate-btn cake-rotate-btn-left" data-rotate="-1" aria-label="${this.tr('station.cake.make.rotateLeft')}"><span class="cake-rotate-arrow"></span></button>
                        <button type="button" class="cake-rotate-btn cake-rotate-btn-right" data-rotate="1" aria-label="${this.tr('station.cake.make.rotateRight')}"><span class="cake-rotate-arrow"></span></button>
                    </div>` : ''}
                    ${step === 'press' ? `<div class="cake-hold-label">${this.tr('station.cake.make.hold')}<br><strong>${this.tr('station.cake.make.oneSecond')}</strong></div>` : ''}
                </div>
            </section>`;
        const makingPanel = this.container.querySelector('.cake-making-panel');
        const blockNativeImageAction = (event) => {
            if (event.target.closest('[data-dough], [data-filling], [data-mold-tool]')) event.preventDefault();
        };
        this.listen(makingPanel, 'contextmenu', blockNativeImageAction);
        this.listen(makingPanel, 'dragstart', blockNativeImageAction);
        this.listen(this.container.querySelector('[data-exit]'), 'click', () => this.close());
        const dough = this.container.querySelector('[data-dough]');
        const mold = this.container.querySelector('[data-mold-tool]');
        if (step === 'dough') {
            this.listen(dough, 'pointerdown', (event) => this.startObjectDrag(event, 'dough'));
            this.listen(dough, 'keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    this.snapDough();
                }
            });
        }
        if (step === 'filling') {
            const filling = this.container.querySelector('[data-filling]');
            this.listen(filling, 'pointerdown', (event) => this.startObjectDrag(event, 'filling'));
            this.listen(filling, 'keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    this.snapFilling();
                }
            });
        }
        if (step === 'rotate') {
            this.container.querySelectorAll('[data-rotate]').forEach((button) => this.listen(button, 'click', () => this.rotateMold(Number(button.dataset.rotate))));
            this.listen(mold, 'pointerdown', (event) => this.startMoldRotateGesture(event));
            this.listen(mold, 'keydown', (event) => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    this.rotateMold(event.key === 'ArrowRight' ? 1 : -1);
                }
            });
        }
        if (step === 'move') {
            this.listen(mold, 'pointerdown', (event) => this.startObjectDrag(event, 'mold'));
            this.listen(mold, 'keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    this.snapMold();
                }
            });
        }
        if (step === 'press') {
            this.listen(mold, 'pointerdown', (event) => {
                event.preventDefault();
                mold.setPointerCapture?.(event.pointerId);
                this.startHold();
            });
            this.listen(mold, 'pointerup', () => this.cancelHold());
            this.listen(mold, 'pointercancel', () => this.cancelHold());
            this.listen(mold, 'keydown', (event) => {
                if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
                    event.preventDefault();
                    this.startHold();
                }
            });
            this.listen(mold, 'keyup', (event) => {
                if (event.key === ' ' || event.key === 'Enter') this.cancelHold();
            });
            mold.focus({ preventScroll: true });
        }
    },

    startObjectDrag(event, type) {
        if (!this.state || !event.isPrimary) return;
        event.preventDefault();
        const object = event.currentTarget;
        object.setPointerCapture?.(event.pointerId);
        object.classList.add('dragging');
        const move = (moveEvent) => {
            if (moveEvent.pointerId !== event.pointerId) return;
            const workbench = this.container?.querySelector('[data-workbench]');
            if (!workbench) return;
            const bounds = workbench.getBoundingClientRect();
            object.style.left = `${moveEvent.clientX - bounds.left}px`;
            object.style.top = `${moveEvent.clientY - bounds.top}px`;
        };
        const cleanup = () => {
            object.classList.remove('dragging');
            object.removeEventListener('pointermove', move);
            object.removeEventListener('pointerup', finish);
            object.removeEventListener('pointercancel', cancel);
        };
        const finish = (finishEvent) => {
            if (finishEvent.pointerId !== event.pointerId) return;
            cleanup();
            const zone = this.container?.querySelector('[data-work-zone]');
            if (!zone) return;
            const bounds = zone.getBoundingClientRect();
            const distance = Math.hypot(finishEvent.clientX - (bounds.left + bounds.width / 2), finishEvent.clientY - (bounds.top + bounds.height / 2));
            if (distance <= Math.max(bounds.width, bounds.height) * 0.48) {
                if (type === 'dough') this.snapDough();
                else if (type === 'filling') this.snapFilling();
                else this.snapMold();
            } else {
                object.removeAttribute('style');
                const returnKey = type === 'dough' ? 'station.cake.make.returnDough' : type === 'filling' ? 'station.cake.make.returnFilling' : 'station.cake.make.returnTool';
                this.setMakingFeedback(this.tr(returnKey));
            }
        };
        const cancel = (cancelEvent) => {
            if (cancelEvent.pointerId !== event.pointerId) return;
            cleanup();
            object.removeAttribute('style');
        };
        object.addEventListener('pointermove', move);
        object.addEventListener('pointerup', finish);
        object.addEventListener('pointercancel', cancel);
    },

    snapDough() {
        if (!this.state || this.state.makeStep !== 'dough') return;
        this.state.doughPositioned = true;
        this.state.makeStep = 'filling';
        this.playClick();
        this.showMaking();
    },

    snapFilling() {
        if (!this.state || this.state.makeStep !== 'filling') return;
        this.state.fillingAdded = true;
        this.state.makeStep = 'wrapping';
        this.playClick();
        this.showMaking();
        this.timers.push(setTimeout(() => {
            if (!this.state || this.state.makeStep !== 'wrapping') return;
            this.state.makeStep = 'wrapped';
            this.showMaking();
            this.timers.push(setTimeout(() => {
                if (!this.state || this.state.makeStep !== 'wrapped') return;
                this.state.makeStep = 'rotate';
                this.showMaking();
            }, 700));
        }, 1500));
    },

    startMoldRotateGesture(event) {
        if (!this.state || this.state.makeStep !== 'rotate' || !event.isPrimary) return;
        event.preventDefault();
        const mold = event.currentTarget;
        const startX = event.clientX;
        mold.setPointerCapture?.(event.pointerId);
        mold.classList.add('rotating');
        const finish = (finishEvent) => {
            if (finishEvent.pointerId !== event.pointerId) return;
            cleanup();
            const delta = finishEvent.clientX - startX;
            if (Math.abs(delta) < 18) {
                this.setMakingFeedback(this.tr('station.cake.make.rotateFeedback'));
                return;
            }
            this.rotateMold(delta < 0 ? 1 : -1);
        };
        const cleanup = () => {
            mold.classList.remove('rotating');
            mold.removeEventListener('pointerup', finish);
            mold.removeEventListener('pointercancel', cleanup);
        };
        mold.addEventListener('pointerup', finish);
        mold.addEventListener('pointercancel', cleanup);
    },

    rotateMold(direction) {
        if (!this.state || this.state.makeStep !== 'rotate') return;
        this.state.moldFaceIndex = (this.state.moldFaceIndex + direction + this.patterns.length) % this.patterns.length;
        const face = this.patterns[this.state.moldFaceIndex];
        this.playClick();
        if (face.id === this.state.selectedPatternId) this.state.makeStep = 'move';
        this.showMaking();
        if (this.state.makeStep === 'rotate') this.setMakingFeedback(this.tr('station.cake.make.wrongFace', { name: face.name }));
    },

    snapMold() {
        if (!this.state || this.state.makeStep !== 'move') return;
        this.state.moldPositioned = true;
        this.state.makeStep = 'press';
        this.playClick();
        this.showMaking();
    },

    setMakingFeedback(message) {
        const feedback = this.container?.querySelector('[data-making-feedback] strong');
        if (feedback) feedback.textContent = message;
    },

    startHold() {
        if (!this.state || this.state.makeStep !== 'press' || this.state.holding) return;
        this.state.holding = true;
        this.state.holdStartedAt = performance.now();
        this.setMakingFeedback(this.tr('station.cake.make.holding'));
        this.clearHoldTimers();
        // 進度條動畫靠 rAF，但「壓滿一秒」的判定改用實際經過時間，
        // 避免分頁被切到背景時 rAF 被凍結導致按住永遠壓不滿。
        this.holdAnimationId = requestAnimationFrame((time) => this.tickHold(time));
        this.holdCompleteTimer = setTimeout(() => this.completeHold(), this.holdDurationMs);
    },

    tickHold(time) {
        if (!this.state?.holding || !this.container) return;
        const elapsed = time - this.state.holdStartedAt;
        const percent = Math.min(100, elapsed / this.holdDurationMs * 100);
        const fill = this.container.querySelector('[data-hold-fill]');
        if (fill) fill.style.height = `${percent}%`;
        if (elapsed >= this.holdDurationMs) {
            this.completeHold();
            return;
        }
        this.holdAnimationId = requestAnimationFrame((nextTime) => this.tickHold(nextTime));
    },

    completeHold() {
        if (!this.state?.holding) return;
        this.state.holding = false;
        this.clearHoldTimers();
        const fill = this.container?.querySelector('[data-hold-fill]');
        if (fill) fill.style.height = '100%';
        this.finishCake();
    },

    clearHoldTimers() {
        if (this.holdAnimationId) cancelAnimationFrame(this.holdAnimationId);
        this.holdAnimationId = null;
        if (this.holdCompleteTimer) clearTimeout(this.holdCompleteTimer);
        this.holdCompleteTimer = null;
    },

    cancelHold(silent = false) {
        this.clearHoldTimers();
        if (!this.state?.holding) return;
        this.state.holding = false;
        const fill = this.container?.querySelector('[data-hold-fill]');
        if (fill) fill.style.height = '0%';
        if (!silent) this.setMakingFeedback(this.tr('station.cake.make.holdShort'));
    },

    finishCake() {
        const pattern = this.getPattern(this.state?.selectedPatternId);
        if (!pattern) return;
        this.lastResult = { selectedPatternId: pattern.id, pattern: { ...pattern } };
        window.selectedPatternId = pattern.id;
        window.dispatchEvent(new CustomEvent('cake-station-complete', { detail: this.lastResult }));
        window.GameAnalytics?.complete('cake');
        if (this.onComplete) {
            this.onComplete(this.getResult());
            return;
        }
        this.showResult(pattern);
    },

    showCompletedResult(pattern, options = {}) {
        if (!pattern) return;
        this.stop();
        this.mode = 'combined34-result';
        this.analyticsMode = options.analyticsMode || 'unknown';
        this.onExit = typeof options.onExit === 'function' ? options.onExit : null;
        showScene('game-container');
        this.createShell();
        this.state = {
            selectedPatternId: pattern.id,
            makeStep: 'dough',
            doughPositioned: false,
            moldFaceIndex: 0,
            moldPositioned: false,
            holding: false,
            holdStartedAt: 0
        };
        this.lastResult = { selectedPatternId: pattern.id, pattern: { ...pattern } };
        this.showResult(pattern);
    },

    showResult(pattern) {
        if (!this.container || !this.state) return;
        this.removeListeners();
        this.container.innerHTML = `
            <section class="cake-result-panel">
                <div class="cake-result-art">
                    <div class="cake-finished-cake cake-finished-${pattern.id}">
                        <span class="cake-emboss-ring"><img src="${pattern.cakeImage}" alt="${this.tr('station.cake.result.alt', { name: pattern.name })}"></span>
                    </div>
                </div>
                <div class="cake-result-copy">
                    <div class="station-kicker-line">${this.tr('station.cake.result.kicker')}</div>
                    <h1 class="cake-result-meaning">${pattern.meaning}</h1>
                    <p class="cake-result-blessing"><strong>${pattern.name}：</strong>${pattern.blessing}</p>
                    <div class="cake-card-actions" aria-label="${this.tr('station.cake.result.actions')}">
                        <button type="button" class="station-primary cake-card-action" data-share-card><span aria-hidden="true">↗</span> ${this.tr('station.cake.result.share')}</button>
                        <button type="button" class="station-secondary cake-card-action" data-download-card><span aria-hidden="true">⇩</span> ${this.tr('station.cake.result.download')}</button>
                        <button type="button" class="station-secondary cake-card-action" data-remake-card>${this.tr('station.cake.result.remake')}</button>
                        <button type="button" class="station-primary cake-card-action" data-back>${this.tr(this.mode === 'combined34-result' ? 'station.cake.result.findGrandma' : 'game.backToEntrance')}</button>
                    </div>
                    <p class="cake-share-feedback" data-share-feedback aria-live="polite"></p>
                </div>
            </section>`;
        this.listen(this.container.querySelector('[data-share-card]'), 'click', () => this.shareBlessingCard(pattern));
        this.listen(this.container.querySelector('[data-download-card]'), 'click', () => {
            this.trackCardEvent('blessing_card_download_click', this.cardAnalyticsContext(pattern));
            this.downloadBlessingCard(pattern);
        });
        this.listen(this.container.querySelector('[data-remake-card]'), 'click', () => this.remakeCard());
        this.listen(this.container.querySelector('[data-back]'), 'click', () => this.close());
    },

    remakeCard() {
        if (!this.container || !this.state) return;
        this.cancelHold(true);
        this.timers.forEach((timer) => clearTimeout(timer));
        this.timers = [];
        this.state.makeStep = 'dough';
        this.state.doughPositioned = false;
        this.state.fillingAdded = false;
        this.state.moldPositioned = false;
        this.state.moldFaceIndex = 0;
        this.state.holding = false;
        this.state.holdStartedAt = 0;
        this.showSelection();
    },

    async createBlessingCard(pattern) {
        // Logo 是卡片署名的一部分；缺圖時交由分享／下載錯誤提示處理，讓玩家可重試。
        const logo = await this.loadCardImage(this.cardLogoUrl);
        const fontFamily = window.I18n?.getLocale?.() === 'zh-Hans' ? 'Noto Serif SC' : 'Noto Serif TC';
        if (document.fonts?.load) {
            await Promise.race([
                Promise.all([400, 700].map((weight) =>
                    document.fonts.load(`${weight} 50px "${fontFamily}"`).catch(() => [])
                )),
                new Promise((resolve) => setTimeout(resolve, 1500))
            ]);
        }
        const canvas = document.createElement('canvas');
        canvas.width = 1080;
        canvas.height = 1350;
        const context = canvas.getContext('2d');
        const gradient = context.createLinearGradient(0, 0, 1080, 1350);
        gradient.addColorStop(0, '#4a3524');
        gradient.addColorStop(1, '#231a12');
        context.fillStyle = gradient;
        context.fillRect(0, 0, 1080, 1350);
        context.strokeStyle = '#d9b45d';
        context.lineWidth = 8;
        context.strokeRect(42, 42, 996, 1266);
        context.fillStyle = '#e8ca78';
        context.font = `700 50px "${fontFamily}", serif`;
        context.textAlign = 'center';
        this.tr('station.cake.card.heading').split('\n').forEach((line, index) => {
            context.fillText(line, 540, 116 + index * 62);
        });

        try {
            const image = await this.loadCardImage(pattern.cakeImage);
            const size = 620;
            context.drawImage(image, 540 - size / 2, 596 - size / 2, size, size);
        } catch (error) {
            console.warn('祝福卡花紋載入失敗', error);
        }

        context.fillStyle = '#fff4d2';
        context.font = `700 82px "${fontFamily}", serif`;
        context.fillText(pattern.name, 540, 985);
        context.fillStyle = '#f1c65c';
        context.font = `700 47px "${fontFamily}", serif`;
        context.fillText(this.tr('station.cake.card.meaning', { meaning: pattern.meaning }), 540, 1065);
        context.fillStyle = '#f7edda';
        context.font = `400 35px "${fontFamily}", serif`;
        context.fillText(pattern.blessing, 540, 1135);
        context.strokeStyle = 'rgba(217, 180, 93, 0.4)';
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(240, 1184);
        context.lineTo(840, 1184);
        context.stroke();
        context.font = `400 34px "${fontFamily}", serif`;
        const footer = this.tr('station.cake.card.footer');
        const logoSize = 76;
        const footerWidth = logoSize + 20 + context.measureText(footer).width;
        const footerLeft = (1080 - footerWidth) / 2;
        context.save();
        context.beginPath();
        context.arc(footerLeft + logoSize / 2, 1240, logoSize / 2, 0, Math.PI * 2);
        context.clip();
        context.drawImage(logo, footerLeft, 1202, logoSize, logoSize);
        context.restore();
        context.fillStyle = '#eadbc4';
        context.textAlign = 'left';
        context.textBaseline = 'middle';
        context.fillText(footer, footerLeft + logoSize + 20, 1240);

        return new Promise((resolve, reject) => canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('無法產生卡片圖片'));
        }, 'image/png'));
    },

    loadCardImage(src) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            const timeout = setTimeout(() => {
                image.onload = image.onerror = null;
                reject(new Error(`卡片圖片載入逾時: ${src}`));
            }, 12000);
            image.onload = () => { clearTimeout(timeout); resolve(image); };
            image.onerror = () => { clearTimeout(timeout); reject(new Error(`卡片圖片載入失敗: ${src}`)); };
            image.src = src;
        });
    },

    async downloadBlessingCard(pattern) {
        this.setShareFeedback(this.tr('station.cake.card.creating'));
        try {
            const blob = await this.createBlessingCard(pattern);
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = this.tr('station.cake.card.filename', { name: pattern.name });
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            this.setShareFeedback(this.tr('station.cake.card.downloaded'));
        } catch (error) {
            console.error(error);
            this.setShareFeedback(this.tr('station.cake.card.failed'));
        }
    },

    cardAnalyticsContext(pattern) {
        const patternIds = ['turtle', 'luck', 'fish', 'linked-coins'];
        const modes = ['standalone', 'full_story', 'combined34'];
        return {
            station_id: 'cake',
            pattern_id: patternIds.includes(pattern?.id) ? pattern.id : 'unknown',
            play_mode: modes.includes(this.analyticsMode) ? this.analyticsMode : 'unknown'
        };
    },

    trackCardEvent(name, parameters) {
        try {
            window.trackGa4Event?.(name, parameters);
        } catch (error) {
            console.warn('祝福卡分析事件送出失敗', error);
        }
    },

    async shareBlessingCard(pattern) {
        const analytics = this.cardAnalyticsContext(pattern);
        this.trackCardEvent('blessing_card_share_click', analytics);
        this.setShareFeedback(this.tr('station.cake.card.creatingShare'));
        try {
            const blob = await this.createBlessingCard(pattern);
            const file = new File([blob], this.tr('station.cake.card.filename', { name: pattern.name }), { type: 'image/png' });
            if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
                await navigator.share({ title: this.tr('station.cake.card.shareTitle', { name: pattern.name }), text: `${pattern.meaning}｜${pattern.blessing}`, files: [file] });
                this.trackCardEvent('blessing_card_share_result', { ...analytics, share_result: 'resolved' });
                this.setShareFeedback(this.tr('station.cake.card.shared'));
                return;
            }
            this.trackCardEvent('blessing_card_share_result', { ...analytics, share_result: 'unsupported' });
            await this.downloadBlessingCard(pattern);
            this.setShareFeedback(this.tr('station.cake.card.shareUnsupported'));
        } catch (error) {
            if (error?.name === 'AbortError') {
                this.trackCardEvent('blessing_card_share_result', { ...analytics, share_result: 'cancelled' });
                this.setShareFeedback(this.tr('station.cake.card.shareCancelled'));
                return;
            }
            console.error(error);
            this.trackCardEvent('blessing_card_share_result', { ...analytics, share_result: 'failed' });
            this.setShareFeedback(this.tr('station.cake.card.shareFailed'));
        }
    },

    setShareFeedback(message) {
        const feedback = this.container?.querySelector('[data-share-feedback]');
        if (feedback) feedback.textContent = message;
    },

    showDataError() {
        if (!this.container) return;
        this.container.innerHTML = `<section class="station-panel"><h1>${this.tr('station.cake.dataError.title')}</h1><p>${this.tr('station.cake.dataError.copy')}</p><button type="button" class="station-secondary" data-back>${this.tr('game.backToEntrance')}</button></section>`;
        this.listen(this.container.querySelector('[data-back]'), 'click', () => this.close());
    },

    getPattern(id) {
        return this.patterns.find((pattern) => pattern.id === id);
    },

    shuffle(items) {
        const result = [...items];
        for (let index = result.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
        }
        return result;
    },

    listen(target, type, handler, options) {
        if (!target) return;
        target.addEventListener(type, handler, options);
        this.listeners.push({ target, type, handler, options });
    },

    removeListeners() {
        this.listeners.forEach(({ target, type, handler, options }) => target.removeEventListener(type, handler, options));
        this.listeners = [];
    },

    playClick() {
        if (window.AudioManager) AudioManager.playSFX('assets/sounds/click.mp3');
    },

    playWrong() {
        if (window.AudioManager) AudioManager.playSFX('assets/sounds/wrong.mp3');
    },

    getResult() {
        return this.lastResult ? { ...this.lastResult, pattern: { ...this.lastResult.pattern } } : null;
    },

    close() {
        const onExit = this.onExit;
        const result = this.getResult();
        window.GameAnalytics?.abandon('leave_button', 'cake');
        this.stop();
        if (onExit) onExit(result);
        else showScene('level-select');
    },

    stop() {
        this.removeListeners();
        this.timers.forEach((timer) => clearTimeout(timer));
        this.timers = [];
        this.clearHoldTimers();
        if (typeof StationIntroGuide !== 'undefined') StationIntroGuide.stop();
        this.guideShown = false;
        if (this.container?.parentNode) this.container.remove();
        document.body.classList.remove('cake-station-active');
        this.container = null;
        this.state = null;
        this.mode = 'standalone';
        this.analyticsMode = 'standalone';
        this.onComplete = null;
        this.onExit = null;
    }
};

window.CakeStationGame = CakeStationGame;
