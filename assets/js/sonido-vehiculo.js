// assets/js/sonido-vehiculo.js
// Sonidos del gemelo 3D sintetizados con la Web Audio API (no usa archivos de audio).
// Se actualiza cada cuadro con el estado de movimiento del gemelo (motionState), así suena igual
// con botones, consola 3D, VR, voz, gestos, giroscopio, asistente IA y demos:
//   - Orugas (avanzar, retroceder, girar): motor eléctrico con caja de engranes + traqueteo de la banda.
//   - Retroceder: además, alarma de reversa "bip-bip".
//   - Brazo (subir / bajar): zumbido del servo; más agudo al subir. Calla al llegar al tope.
//   - Giro de plataforma (motor izq. / der.): motor de giro.
// Sólo suena con el botón Sonido activado (motionState.soundOn), como el carrito físico.
// Los navegadores sólo permiten sonido después de que el usuario toca la página: el audio se
// activa en el primer toque, clic o tecla.

const VOLUMEN_GENERAL = 0.22;
const ATAQUE = 0.06;     // s para entrar
const RELAJO = 0.14;     // s para apagarse
const BIP_HZ = 1050;     // tono de la alarma de reversa
const BIP_ON = 0.32;     // s sonando
const BIP_PERIODO = 0.72;

export class SonidoVehiculo {
    /** @param {{ctx?: BaseAudioContext}} [opciones] ctx sólo para pruebas (OfflineAudioContext) */
    constructor(opciones = {}) {
        this.ctx = null;
        this.listo = false;
        this.silenciado = false;
        this._proximoBip = 0;
        if (opciones.ctx) { this._offline = true; this._iniciar(opciones.ctx); return; }
        const activar = () => this._iniciar();
        ['pointerdown', 'touchend', 'keydown'].forEach((ev) =>
            window.addEventListener(ev, activar, { capture: true, passive: true }));
        document.addEventListener('visibilitychange', () => {
            if (!this.ctx) return;
            if (document.hidden) this.ctx.suspend();
            else this.ctx.resume();
        });
    }

    setSilencio(valor) {
        this.silenciado = Boolean(valor);
        if (this.master) this.master.gain.setTargetAtTime(this.silenciado ? 0 : VOLUMEN_GENERAL, this.ctx.currentTime, 0.05);
    }

    _iniciar(ctxPrueba = null) {
        if (this.ctx) {
            if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume();
            return;
        }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC && !ctxPrueba) return;
        try {
            const ctx = ctxPrueba || new AC();
            this.ctx = ctx;
            const comp = ctx.createDynamicsCompressor();
            comp.connect(ctx.destination);
            this.master = ctx.createGain();
            this.master.gain.value = this.silenciado ? 0 : VOLUMEN_GENERAL;
            this.master.connect(comp);

            this.ruido = this._bufferRuido();
            this.orugas = this._crearMotorOrugas();
            this.servo = this._crearServoBrazo();
            this.giro = this._crearMotorGiro();
            this.alarma = this._crearAlarma();
            this.listo = true;
        } catch (_) {
            this.ctx = null;
        }
    }

    _bufferRuido() {
        const ctx = this.ctx;
        const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return buf;
    }

    _fuenteRuido() {
        const n = this.ctx.createBufferSource();
        n.buffer = this.ruido;
        n.loop = true;
        n.start();
        return n;
    }

    _canal() {
        const g = this.ctx.createGain();
        g.gain.value = 0;
        g.connect(this.master);
        return g;
    }

    // Motor de las orugas: zumbido grave + chillido de engranes + traqueteo pulsado de la banda
    _crearMotorOrugas() {
        const ctx = this.ctx;
        const salida = this._canal();

        const motor = ctx.createOscillator();
        motor.type = 'sawtooth';
        motor.frequency.value = 72;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 650;
        const gMotor = ctx.createGain();
        gMotor.gain.value = 0.55;
        motor.connect(lp).connect(gMotor).connect(salida);

        const engrane = ctx.createOscillator();
        engrane.type = 'square';
        engrane.frequency.value = 72 * 5.3;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1300;
        bp.Q.value = 2.5;
        const gEngrane = ctx.createGain();
        gEngrane.gain.value = 0.12;
        engrane.connect(bp).connect(gEngrane).connect(salida);

        // Traqueteo: ruido filtrado que se abre y cierra al ritmo de los tacos
        const bpRuido = ctx.createBiquadFilter();
        bpRuido.type = 'bandpass';
        bpRuido.frequency.value = 700;
        bpRuido.Q.value = 1.2;
        const gTraqueteo = ctx.createGain();
        gTraqueteo.gain.value = 0;
        const lfo = ctx.createOscillator();
        lfo.type = 'square';
        lfo.frequency.value = 13;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.22;
        const offset = ctx.createConstantSource ? ctx.createConstantSource() : null;
        lfo.connect(lfoGain).connect(gTraqueteo.gain);
        if (offset) { offset.offset.value = 0.22; offset.connect(gTraqueteo.gain); offset.start(); }
        this._fuenteRuido().connect(bpRuido).connect(gTraqueteo).connect(salida);

        motor.start(); engrane.start(); lfo.start();
        return { salida, motor, engrane, lfo };
    }

    // Servo / pistón del brazo: zumbido con siseo
    _crearServoBrazo() {
        const ctx = this.ctx;
        const salida = this._canal();
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 230;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 950;
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.value = 1.6;
        osc.connect(bp).connect(g).connect(salida);

        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2600;
        const gSiseo = ctx.createGain();
        gSiseo.gain.value = 0.12;
        this._fuenteRuido().connect(hp).connect(gSiseo).connect(salida);
        osc.start();
        return { salida, osc };
    }

    // Motor de giro de la plataforma
    _crearMotorGiro() {
        const ctx = this.ctx;
        const salida = this._canal();
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = 150;
        const engrane = ctx.createOscillator();
        engrane.type = 'square';
        engrane.frequency.value = 610;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1500;
        const gE = ctx.createGain();
        gE.gain.value = 0.1;
        osc.connect(lp);
        engrane.connect(gE).connect(lp);
        const g = ctx.createGain();
        g.gain.value = 0.6;
        lp.connect(g).connect(salida);
        osc.start(); engrane.start();
        return { salida, osc, engrane };
    }

    // Alarma de reversa: tono fijo que se enciende y apaga ("bip ... bip ...")
    _crearAlarma() {
        const ctx = this.ctx;
        const salida = this._canal();
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = BIP_HZ;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2400;
        osc.connect(lp).connect(salida);
        osc.start();
        return { salida };
    }

    _rampa(param, valor, t, ataque = ATAQUE, relajo = RELAJO) {
        if (param._ultimo === valor) return;     // ya va hacia ese valor
        const actual = param.value;
        param._ultimo = valor;
        param.cancelScheduledValues(t);
        param.setValueAtTime(actual, t);
        param.setTargetAtTime(valor, t, (valor > actual ? ataque : relajo) / 3);
    }

    /**
     * @param {object} ms motionState del gemelo
     * @param {{min:number,max:number}} [limites] topes del brazo (sin sonido si ya está en el tope)
     */
    actualizar(ms, limites) {
        if (!this.listo || !ms || (this.ctx.state !== 'running' && !this._offline)) return;
        const t = this.ctx.currentTime;
        const turbo = ms.highSpeed ? 1.3 : 1;

        // Botón Sonido apagado: el vehículo no suena (se trata como si estuviera quieto)
        if (ms.soundOn === false) ms = { ...ms, drive: 0, turn: 0, arm: 0, turret: 0 };

        // Orugas
        const rodando = ms.drive !== 0 || ms.turn !== 0;
        const fMotor = (ms.turn !== 0 && ms.drive === 0 ? 64 : 72) * turbo;
        this.orugas.motor.frequency.setTargetAtTime(fMotor, t, 0.05);
        this.orugas.engrane.frequency.setTargetAtTime(fMotor * 5.3, t, 0.05);
        this.orugas.lfo.frequency.setTargetAtTime(13 * turbo, t, 0.05);
        this._rampa(this.orugas.salida.gain, rodando ? 0.9 : 0, t);

        // Brazo (calla en los topes)
        let brazo = ms.arm !== 0;
        if (brazo && limites) {
            if (ms.arm > 0 && ms.armAngle >= limites.max - 1e-4) brazo = false;
            if (ms.arm < 0 && ms.armAngle <= limites.min + 1e-4) brazo = false;
        }
        this.servo.osc.frequency.setTargetAtTime((ms.arm > 0 ? 265 : 205) * turbo, t, 0.06);
        this._rampa(this.servo.salida.gain, brazo ? 0.75 : 0, t);

        // Giro de plataforma
        const girando = ms.turret !== 0;
        this.giro.osc.frequency.setTargetAtTime(150 * turbo, t, 0.05);
        this.giro.engrane.frequency.setTargetAtTime(610 * turbo, t, 0.05);
        this._rampa(this.giro.salida.gain, girando ? 0.7 : 0, t);

        // Alarma de reversa: se programan los bips con anticipación para que suenen parejos
        const reversa = ms.drive < 0;
        const g = this.alarma.salida.gain;
        if (reversa) {
            if (!this._enReversa) {
                this._enReversa = true;
                this._proximoBip = t + 0.02;
                g.cancelScheduledValues(t);
                g.setValueAtTime(0, t);
            }
            while (this._proximoBip < t + 0.25) {
                const b = this._proximoBip;
                g.setValueAtTime(0, b);
                g.linearRampToValueAtTime(0.32, b + 0.012);
                g.setValueAtTime(0.32, b + BIP_ON - 0.015);
                g.linearRampToValueAtTime(0, b + BIP_ON);
                this._proximoBip += BIP_PERIODO;
            }
        } else if (this._enReversa) {
            this._enReversa = false;
            g.cancelScheduledValues(t);
            g.setValueAtTime(g.value, t);
            g.linearRampToValueAtTime(0, t + 0.03);
        }
    }
}
