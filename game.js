(() => {
    'use strict';

    // ===== 設定 =====
    // 通常: sq / tri / pent、裏拍: sq_off / tri_off / pent_off
    // 同じ図形の通常と裏拍を同時に使わない構成にしています。
    const STAGES = [
        // ['tri'], ['sq',], ['pent'],
        ['sq', 'tri'], ['tri', 'pent'], ['sq', 'pent'],
        ['tri_off', 'pent'], ['sq_off', 'pent'],
    ];
    const LAPS_PER_STAGE = 4;
    const LAP_MS = 4000;
    const WINDOW_MS = 100;
    // =================

    const TOTAL_STAGES = STAGES.length;
    const TOTAL_LAPS = TOTAL_STAGES * LAPS_PER_STAGE;
    const TOTAL_MS = TOTAL_LAPS * LAP_MS;
    const SIDES = { sq: 4, tri: 3, pent: 5 };
    const COLORS = { sq: '#65d3f1', tri: '#ffba67', pent: '#d5a1ff' };
    const NAMES = { sq: '四角形', tri: '三角形', pent: '五角形' };
    const TAU = Math.PI * 2;
    const el = id => document.getElementById(id);
    const ctx = el('board').getContext('2d');
    let audio = null;
    let events = [];
    let started = false;
    let finished = false;
    let startTime = 0;
    let ok = 0;
    let ng = 0;
    let feedback = [];
    let lastStage = -1;
    let animation = 0;

    function shapeInfo(id) {
        const off = id.endsWith('_off');
        const base = off ? id.slice(0, -4) : id;
        const sides = SIDES[base];
        return { base, sides, offset: off ? 1 / (2 * sides) : 0, off };
    }

    function point(frac, radius = 280) {
        const a = -Math.PI / 2 + frac * TAU;
        return { x: 350 + radius * Math.cos(a), y: 350 + radius * Math.sin(a) };
    }

    function stageIndex(lap) {
        return Math.min(TOTAL_STAGES - 1, Math.floor(lap / LAPS_PER_STAGE));
    }

    function buildEvents() {
        events = [];
        for (let lap = 0; lap < TOTAL_LAPS; lap++) {
            const map = new Map();
            for (const id of STAGES[stageIndex(lap)]) {
                const info = shapeInfo(id);
                for (let k = 0; k < info.sides; k++) {
                    const frac = (k / info.sides + info.offset) % 1;
                    const key = Math.round(frac * 1000000);
                    if (!map.has(key)) map.set(key, { frac, shapes: [] });
                    map.get(key).shapes.push(info.base);
                }
            }
            for (const e of map.values()) {
                events.push({ ...e, time: (lap + e.frac) * LAP_MS, done: false });
            }
        }
        events.sort((a, b) => a.time - b.time);

        // 最終小節の終点にも判定を追加する
        const lastStage = STAGES[STAGES.length - 1];
        const finalShapes = lastStage
            .map(id => shapeInfo(id))
            .filter(info => info.offset === 0)
            .map(info => info.base);

        if (finalShapes.length > 0) {
            events.push({
                frac: 0,
                shapes: finalShapes,
                time: TOTAL_MS,
                done: false
            });
        }
    }

    // 最初の音だけ遅れる対策：AudioContextを開始時に再開し、無音でウォームアップする。
    async function prepareAudio() {
        if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
        if (audio.state !== 'running') await audio.resume();
        const silent = audio.createBuffer(1, 1, audio.sampleRate);
        const source = audio.createBufferSource();
        source.buffer = silent;
        source.connect(audio.destination);
        source.start();
    }

    function playGenerated(shape, when) {
        const settings = {
            sq: { frequency: 196, type: 'square', volume: 0.12 },
            tri: { frequency: 392, type: 'square', volume: 0.10 },
            pent: { frequency: 587, type: 'triangle', volume: 0.12 },
        }[shape];
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = settings.type;
        oscillator.frequency.setValueAtTime(settings.frequency, when);
        oscillator.frequency.setValueAtTime(settings.frequency * 0.75, when + 0.09);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(settings.volume, when + 0.003);
        gain.gain.setValueAtTime(settings.volume * 0.65, when + 0.055);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.17);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start(when);
        oscillator.stop(when + 0.18);
    }

    function play(shapes) {
        if (!audio) return;
        const when = audio.currentTime + 0.002;
        for (const shape of shapes) playGenerated(shape, when);
    }

    function pop(text, frac, color) {
        feedback.push({ text, frac, color, at: performance.now() });
    }

    function updateScore() {
        el('score').textContent = `OK ${ok} / NG ${ng}`;
    }

    function tap() {
        if (!started || finished) return;
        const time = performance.now() - startTime;
        if (time < 0) return;
        let best = null;
        let distance = Infinity;
        for (const e of events) {
            if (e.done) continue;
            const d = Math.abs(e.time - time);
            if (d < distance) { distance = d; best = e; }
        }
        if (best && distance <= WINDOW_MS) {
            best.done = true;
            ok++;
            pop('OK', best.frac, '#82f6af');
            play(best.shapes);
        } else {
            ng++;
            pop('NG', (time % LAP_MS) / LAP_MS, '#ff8395');
        }
        updateScore();
    }

    async function start() {
        if (el('start').disabled) return;
        el('start').disabled = true;
        el('tap').disabled = true;
        try {
            await prepareAudio();
        } catch (error) {
            alert(`音声の準備に失敗しました: ${error.message}`);
            el('start').disabled = false;
            return;
        }
        cancelAnimationFrame(animation);
        buildEvents();
        ok = 0;
        ng = 0;
        feedback = [];
        lastStage = -1;
        updateScore();
        started = true;
        finished = false;
        startTime = performance.now() + 1000;
        el('tap').disabled = false;
        el('start').disabled = false;
        el('start').textContent = '最初から';
        animation = requestAnimationFrame(frame);
    }

    function frame(now) {
        const time = now - startTime;
        if (time >= 0) {
            for (const e of events) {
                if (!e.done && time > e.time + WINDOW_MS) {
                    e.done = true;
                    ng++;
                    pop('NG', e.frac, '#ff8395');
                }
            }
            updateScore();
            const lap = Math.min(TOTAL_LAPS - 1, Math.floor(time / LAP_MS));
            const stage = stageIndex(lap);
            el('stage').textContent = `${stage + 1} / ${TOTAL_STAGES}`;
            el('lap').textContent = `${lap % LAPS_PER_STAGE + 1} / ${LAPS_PER_STAGE}`;
            if (stage !== lastStage) {
                lastStage = stage;
            }
        }
        if (time >= TOTAL_MS + WINDOW_MS) {
            stopBGM();
            finished = true;
            started = false;
            el('tap').disabled = true;
            el('start').textContent = 'もう一度';
        }
        draw(time, now);
        if (!finished) animation = requestAnimationFrame(frame);
    }

    function draw(time, now) {
        ctx.clearRect(0, 0, 700, 700);
        const lap = Math.min(TOTAL_LAPS - 1, Math.floor(Math.max(0, time) / LAP_MS));
        const active = STAGES[stageIndex(lap)];
        ctx.strokeStyle = '#7796a8';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 12]);
        ctx.beginPath();
        ctx.arc(350, 350, 280, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const id of active) {
            const info = shapeInfo(id);
            ctx.strokeStyle = COLORS[info.base];
            ctx.lineWidth = 4;
            ctx.beginPath();
            for (let k = 0; k < info.sides; k++) {
                const p = point(k / info.sides + info.offset);
                if (k === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            }
            ctx.closePath();
            ctx.stroke();
            for (let k = 0; k < info.sides; k++) {
                const p = point(k / info.sides + info.offset);
                ctx.fillStyle = COLORS[info.base];
                ctx.beginPath();
                ctx.arc(p.x, p.y, 7, 0, TAU);
                ctx.fill();
            }
        }
        const frac = time < 0 ? 0 : (time % LAP_MS) / LAP_MS;
        const p = point(frac);
        ctx.fillStyle = '#fff7d0';
        ctx.shadowColor = '#ffdc6d';
        ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 17, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#243c4c';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#d9e6ee';
        ctx.font = 'bold 23px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(time < 0 ? 'READY' : `${stageIndex(lap) + 1} / ${TOTAL_STAGES}`, 350, 340);
        ctx.font = '16px system-ui';
        ctx.fillText(time < 0 ? '' : `残り ${Math.max(0, Math.ceil((TOTAL_MS - time) / 1000))} 秒`, 350, 370);
        feedback = feedback.filter(f => now - f.at < 700);
        for (const f of feedback) {
            const q = point(f.frac, 236);
            const alpha = 1 - (now - f.at) / 700;
            ctx.globalAlpha = Math.max(0, alpha);
            ctx.fillStyle = f.color;
            ctx.font = 'bold 27px system-ui';
            ctx.fillText(f.text, q.x, q.y - 20 * (1 - alpha));
            ctx.globalAlpha = 1;
        }
    }

    el('stage').textContent = `1 / ${TOTAL_STAGES}`;
    el('lap').textContent = `1 / ${LAPS_PER_STAGE}`;
    el('start').addEventListener('click', start);
    el('tap').addEventListener('pointerdown', e => {
        e.preventDefault();
        tap();
        el('tap').classList.add('pressed');
    });
    for (const eventName of ['pointerup', 'pointercancel', 'pointerleave']) {
        el('tap').addEventListener(eventName, () => el('tap').classList.remove('pressed'));
    }
    document.addEventListener('keydown', e => {
        if (e.code !== 'Space') return;
        e.preventDefault();
        if (!e.repeat && started && !finished) tap();
    }, true);
    document.addEventListener('keyup', e => {
        if (e.code === 'Space') e.preventDefault();
    }, true);
    draw(-1, performance.now());
})();
