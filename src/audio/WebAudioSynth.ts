import type { EngineAudioEvent } from '../engine/MatchEngine';

export class WebAudioSynth {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  public unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.6);
    const buf = this.ctx.createBuffer(1, length, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public playEvent(ev: EngineAudioEvent): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (ev.type === 'ATTACK') {
      if (ev.heroDefId === 'kaelen') {
        // Snappy crossbow twang + air bolt
        this.playTone(540, 190, 0.08, 'triangle', 0.13, now);
        this.playNoise(0.06, 2200, 'highpass', 0.08, now);
      } else if (ev.heroDefId === 'seraphina' || ev.heroDefId === 'aurelia') {
        // Crystalline arcane cast chime
        this.playTone(760, 1080, 0.11, 'sine', 0.1, now);
        this.playNoise(0.07, 1800, 'bandpass', 0.05, now);
      } else {
        // Crisp steel sword slash whoosh
        this.playNoise(0.09, 1450, 'bandpass', 0.14, now);
        this.playTone(320, 120, 0.08, 'sawtooth', 0.07, now);
      }
    } else if (ev.type === 'HIT') {
      if (ev.isCrit) {
        // Heavy crit slam + steel harmonic ring
        this.playTone(155, 42, 0.16, 'triangle', 0.24, now);
        this.playNoise(0.11, 1800, 'bandpass', 0.18, now);
        this.playTone(980, 1480, 0.14, 'sine', 0.12, now + 0.015);
      } else if (ev.heavy) {
        this.playTone(135, 48, 0.15, 'sawtooth', 0.18, now);
        this.playNoise(0.1, 900, 'lowpass', 0.16, now);
      } else {
        this.playTone(165, 68, 0.08, 'triangle', 0.14, now);
        this.playNoise(0.055, 1600, 'bandpass', 0.11, now);
      }
    } else if (ev.type === 'SKILL') {
      const isUlt = ev.skillIndex === 2;
      if (isUlt) {
        // Dramatic ultimate surge + sub-bass boom + shimmer
        this.playTone(140, 48, 0.42, 'sawtooth', 0.2, now);
        this.playTone(440, 880, 0.28, 'triangle', 0.13, now + 0.04);
        this.playNoise(0.28, 750, 'bandpass', 0.15, now);
      } else {
        this.playTone(ev.skillIndex === 0 ? 340 : 280, ev.skillIndex === 0 ? 580 : 460, 0.16, 'triangle', 0.14, now);
        this.playNoise(0.12, 1900, 'bandpass', 0.11, now);
      }
    } else if (ev.type === 'GOLD') {
      // Two-note metallic coin clink
      this.playTone(1174, 1174, 0.07, 'sine', 0.1, now);
      this.playTone(1760, 1820, 0.11, 'sine', 0.11, now + 0.055);
    } else if (ev.type === 'LEVEL_UP') {
      this.playTone(440, 440, 0.14, 'triangle', 0.13, now);
      this.playTone(554, 554, 0.15, 'triangle', 0.13, now + 0.08);
      this.playTone(659, 880, 0.28, 'sine', 0.15, now + 0.16);
    } else if (ev.type === 'EVOLVE') {
      // Radiant awakening chord
      this.playTone(523, 523, 0.22, 'triangle', 0.14, now);
      this.playTone(659, 659, 0.24, 'triangle', 0.14, now + 0.07);
      this.playTone(784, 1046, 0.36, 'sine', 0.16, now + 0.14);
      this.playNoise(0.2, 2600, 'highpass', 0.06, now + 0.1);
    } else if (ev.type === 'TOWER_LOCK') {
      this.playTone(880, 880, 0.08, 'square', 0.08, now);
      this.playTone(880, 740, 0.09, 'square', 0.08, now + 0.11);
    } else if (ev.type === 'TOWER_DESTROY') {
      this.playTone(115, 36, 0.48, 'sawtooth', 0.22, now);
      this.playNoise(0.45, 420, 'lowpass', 0.22, now);
      this.playTone(523, 659, 0.32, 'triangle', 0.13, now + 0.18);
    } else if (ev.type === 'KILL') {
      const pitchBoost = Math.min(4, Math.max(0, (ev.streakCount ?? 1) - 1)) * 55;
      this.playTone(220, 95, 0.26, 'sawtooth', 0.18, now);
      this.playNoise(0.18, 900, 'lowpass', 0.15, now);
      this.playTone(520 + pitchBoost, 660 + pitchBoost, 0.18, 'triangle', 0.14, now + 0.07);
      this.playTone(660 + pitchBoost, 880 + pitchBoost, 0.28, 'sine', 0.15, now + 0.17);
    } else if (ev.type === 'VICTORY') {
      this.playTone(392, 392, 0.22, 'triangle', 0.16, now);
      this.playTone(523, 523, 0.22, 'triangle', 0.16, now + 0.16);
      this.playTone(659, 659, 0.24, 'triangle', 0.16, now + 0.32);
      this.playTone(784, 1046, 0.48, 'sine', 0.2, now + 0.48);
    }
  }

  public playUiClick(): void {
    if (this.muted || !this.ctx) return;
    this.playTone(640, 480, 0.05, 'sine', 0.07, this.ctx.currentTime);
  }

  private playNoise(
    duration: number,
    filterFreq: number,
    filterType: BiquadFilterType,
    volume: number,
    startTime: number
  ): void {
    if (!this.ctx) return;
    const buffer = this.getNoiseBuffer();
    if (!buffer) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(filterFreq, startTime);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(volume, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(startTime);
      src.stop(startTime + duration + 0.02);
    } catch {
      // Ignore audio scheduling errors in restricted sandboxes
    }
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    wave: OscillatorType,
    volume: number,
    startTime: number
  ): void {
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(startFreq, startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(35, endFreq), startTime + duration);

      gain.gain.setValueAtTime(volume, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    } catch {
      // Ignore audio scheduling errors in restricted sandboxes
    }
  }
}
