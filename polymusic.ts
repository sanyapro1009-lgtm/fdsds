/**
 * PolyMusic: несколько мелодий и басов одновременно для micro:bit.
 *
 * Звук идёт через один выход, поэтому голоса смешиваются по времени:
 * микшер очень быстро переключает частоты активных голосов (арпеджио-эффект,
 * как в чиптюне). Это не настоящая полифония, но на слух звучит как аккорд.
 *
 * Редактор нот: тот же, что у блока "play melody" (melody_editor).
 * Одна колонка сетки = одна доля (1/4) при заданном темпе (bpm).
 */

enum PolyChannel {
    //% block="melody 1"
    Melody1 = 0,
    //% block="melody 2"
    Melody2 = 1,
    //% block="melody 3"
    Melody3 = 2
}

enum PolyBassChannel {
    //% block="bass 1"
    Bass1 = 3,
    //% block="bass 2"
    Bass2 = 4
}

enum PolyMode {
    //% block="once"
    Once = 0,
    //% block="in a loop"
    Loop = 1
}

enum PolyBassStyle {
    //% block="sustain"
    Sustain = 0,
    //% block="pluck"
    Pluck = 1,
    //% block="pulse"
    Pulse = 2
}

//% weight=95 color=#D400D4 icon="\uf001" block="Poly Music"
//% groups=['Play', 'Stop', 'Settings']
namespace polyMusic {

    class Voice {
        freqs: number[] = [];
        durs: number[] = [];
        loop: boolean = false;
        active: boolean = false;
        index: number = 0;
        noteEnd: number = 0;
        gate: number = 100; // % длительности ноты, пока она звучит
    }

    const VOICE_COUNT = 5; // 0..2 мелодии, 3..4 басы
    const BASE_FREQ = [16.3516, 17.3239, 18.3540, 19.4454, 20.6017, 21.8268,
        23.1247, 24.4997, 25.9565, 27.5, 29.1352, 30.8677]; // C0..B0

    let voices: Voice[] = [];
    let mix: number[] = [0, 0, 0, 0, 0];
    let mixerRunning = false;
    let stepMs = 8;
    let bassShift = -1;
    let bassStyle = PolyBassStyle.Sustain;
    let lastFreq = -1;
    let tick = 0;

    function init() {
        if (voices.length > 0) return;
        for (let i = 0; i < VOICE_COUNT; i++) voices.push(new Voice());
    }

    function letterSemitone(ch: string): number {
        if (ch == "c") return 0;
        if (ch == "d") return 2;
        if (ch == "e") return 4;
        if (ch == "f") return 5;
        if (ch == "g") return 7;
        if (ch == "a") return 9;
        if (ch == "b") return 11;
        return -1;
    }

    function gateFor(style: PolyBassStyle): number {
        if (style == PolyBassStyle.Pluck) return 55;
        if (style == PolyBassStyle.Pulse) return 25;
        return 100;
    }

    function parseInto(v: Voice, text: string, bpm: number, shift: number) {
        v.freqs = [];
        v.durs = [];
        if (bpm < 20) bpm = 20;
        const colMs = Math.max(20, Math.floor(60000 / bpm));
        const tokens = text.split(" ");
        for (let i = 0; i < tokens.length; i++) {
            const t = tokens[i].toLowerCase();
            if (t.length == 0) continue;
            const first = t.charAt(0);
            if (first == "-" || first == "r") {
                v.freqs.push(0);
                v.durs.push(colMs);
                continue;
            }
            let sem = letterSemitone(first);
            if (sem < 0) continue;
            let pos = 1;
            const second = t.charAt(1);
            if (second == "#") { sem++; pos = 2; }
            else if (second == "b") { sem--; pos = 2; }
            let oct = 4;
            const digit = t.charAt(pos);
            if (digit.length > 0 && "0123456789".indexOf(digit) >= 0) {
                oct = parseInt(digit);
            }
            if (sem < 0) { sem += 12; oct--; }
            if (sem > 11) { sem -= 12; oct++; }
            oct += shift;
            if (oct < 0) oct = 0;
            if (oct > 8) oct = 8;
            v.freqs.push(Math.round(BASE_FREQ[sem] * (1 << oct)));
            v.durs.push(colMs);
        }
    }

    function advance(v: Voice, now: number) {
        while (v.active && now >= v.noteEnd) {
            v.index++;
            if (v.index >= v.freqs.length) {
                if (v.loop) {
                    v.index = 0;
                } else {
                    v.active = false;
                    return;
                }
            }
            v.noteEnd += v.durs[v.index];
        }
    }

    function ensureMixer() {
        if (mixerRunning) return;
        mixerRunning = true;
        control.inBackground(function () {
            while (true) {
                const now = control.millis();
                let any = false;
                let n = 0;
                for (let i = 0; i < voices.length; i++) {
                    const v = voices[i];
                    if (!v.active) continue;
                    advance(v, now);
                    if (!v.active) continue;
                    any = true;
                    const f = v.freqs[v.index];
                    if (f > 0) {
                        let sounding = true;
                        if (v.gate < 100) {
                            const dur = v.durs[v.index];
                            const elapsed = now - (v.noteEnd - dur);
                            sounding = elapsed * 100 < dur * v.gate;
                        }
                        if (sounding) {
                            mix[n] = f;
                            n++;
                        }
                    }
                }
                if (!any) break;
                let out = 0;
                if (n > 0) {
                    out = mix[tick % n];
                    tick++;
                }
                if (out != lastFreq) {
                    music.ringTone(out);
                    lastFreq = out;
                }
                basic.pause(stepMs);
            }
            music.ringTone(0);
            lastFreq = -1;
            mixerRunning = false;
        });
    }

    function startVoice(slot: number, text: string, bpm: number, mode: PolyMode, shift: number, gate: number) {
        init();
        const v = voices[slot];
        v.active = false;
        parseInto(v, text, bpm, shift);
        if (v.freqs.length == 0) return;
        v.loop = mode == PolyMode.Loop;
        v.gate = gate;
        v.index = 0;
        v.noteEnd = control.millis() + v.durs[0];
        v.active = true;
        ensureMixer();
    }

    /**
     * Играет мелодию на выбранном канале. Можно запускать несколько каналов сразу.
     */
    //% blockId=polymusic_play_melody
    //% block="play melody %melody|on %channel|at tempo %tempo|%mode"
    //% melody.shadow="melody_editor"
    //% channel.defl=PolyChannel.Melody1
    //% tempo.defl=120
    //% mode.defl=PolyMode.Once
    //% group="Play" weight=100 blockGap=8
    export function playMelody(melody: string, channel: PolyChannel, tempo: number, mode: PolyMode): void {
        startVoice(channel, melody, tempo, mode, 0, 100);
    }

    /**
     * Играет бас. Ноты из редактора автоматически опускаются вниз
     * (см. блок "set bass octave").
     */
    //% blockId=polymusic_play_bass
    //% block="play bass %bass|on %channel|at tempo %tempo|%mode"
    //% bass.shadow="melody_editor"
    //% channel.defl=PolyBassChannel.Bass1
    //% tempo.defl=120
    //% mode.defl=PolyMode.Loop
    //% group="Play" weight=90 blockGap=8
    export function playBass(bass: string, channel: PolyBassChannel, tempo: number, mode: PolyMode): void {
        startVoice(channel, bass, tempo, mode, bassShift, gateFor(bassStyle));
    }

    /**
     * Ждёт, пока закончат играть все голоса (зацикленные голоса не заканчиваются).
     */
    //% blockId=polymusic_wait_done
    //% block="wait until all voices finish"
    //% group="Play" weight=80
    export function waitUntilDone(): void {
        while (isPlaying()) {
            basic.pause(20);
        }
    }

    /**
     * Истина, если хотя бы один голос играет.
     */
    //% blockId=polymusic_is_playing
    //% block="voices are playing"
    //% group="Play" weight=70
    export function isPlaying(): boolean {
        for (let i = 0; i < voices.length; i++) {
            if (voices[i].active) return true;
        }
        return false;
    }

    /**
     * Останавливает мелодию на канале.
     */
    //% blockId=polymusic_stop_melody
    //% block="stop %channel"
    //% channel.defl=PolyChannel.Melody1
    //% group="Stop" weight=60 blockGap=8
    export function stopMelody(channel: PolyChannel): void {
        init();
        voices[channel].active = false;
    }

    /**
     * Останавливает бас на канале.
     */
    //% blockId=polymusic_stop_bass
    //% block="stop %channel"
    //% channel.defl=PolyBassChannel.Bass1
    //% group="Stop" weight=55 blockGap=8
    export function stopBass(channel: PolyBassChannel): void {
        init();
        voices[channel].active = false;
    }

    /**
     * Останавливает все мелодии и басы.
     */
    //% blockId=polymusic_stop_all
    //% block="stop all voices"
    //% group="Stop" weight=50
    export function stopAll(): void {
        init();
        for (let i = 0; i < voices.length; i++) voices[i].active = false;
    }

    /**
     * На сколько октав сдвигать басы вниз (0 = как в редакторе, -1 или -2 = ниже).
     * Действует на басы, запущенные после этого блока.
     */
    //% blockId=polymusic_bass_octave
    //% block="set bass octave shift to %shift"
    //% shift.min=-3 shift.max=0 shift.defl=-1
    //% group="Settings" weight=40 blockGap=8
    export function setBassOctave(shift: number): void {
        if (shift > 0) shift = 0;
        if (shift < -3) shift = -3;
        bassShift = shift;
    }

    /**
     * Характер баса: тянущийся, щипок или короткий импульс.
     */
    //% blockId=polymusic_bass_style
    //% block="set bass style to %style"
    //% style.defl=PolyBassStyle.Sustain
    //% group="Settings" weight=30 blockGap=8
    export function setBassStyle(style: PolyBassStyle): void {
        init();
        bassStyle = style;
        const g = gateFor(style);
        voices[PolyBassChannel.Bass1].gate = g;
        voices[PolyBassChannel.Bass2].gate = g;
    }

    /**
     * Шаг микшера в миллисекундах. Меньше = плавнее "аккорд", но больше нагрузка.
     */
    //% blockId=polymusic_mix_step
    //% block="set mixing step to %ms ms"
    //% ms.min=3 ms.max=40 ms.defl=8
    //% group="Settings" weight=20
    export function setMixStep(ms: number): void {
        if (ms < 3) ms = 3;
        if (ms > 40) ms = 40;
        stepMs = ms;
    }
}
