export type AmbientSoundId = 'off' | 'rain' | 'fireplace' | 'cafe';

export interface AmbientSoundOption {
  id: AmbientSoundId;
  label: string;
  subtitle: string;
}

export const AMBIENT_SOUND_OPTIONS: AmbientSoundOption[] = [
  {id: 'off', label: 'صامت', subtitle: 'هدوء تام'},
  {id: 'rain', label: 'مطر هادئ', subtitle: 'زخات ناعمة على الزجاج'},
  {id: 'fireplace', label: 'مدفأة دافئة', subtitle: 'دفء وفرقعة حطب خفيفة'},
  {id: 'cafe', label: 'مقهى هادئ', subtitle: 'أجواء مكتبة ومقهى دافئ'},
];

/**
 * 100% offline procedural Web Audio ambient soundscape generator.
 * Uses filtered pink/brown noise buffers & subtle stochastic crackle/drizzle layers
 * with smooth exponential gain ramps (zero external MP3 dependencies, zero clicks).
 */
class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeTimers: number[] = [];
  private currentSound: AmbientSoundId = 'off';
  private volume = 0.45;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown', seconds = 4): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      if (type === 'brown') {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 3.2;
        }
      } else {
        // Paul Kellet refined pink noise filter
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
          b6 = white * 0.115926;
        }
      }
    }
    return buffer;
  }

  private teardownGraph() {
    for (const id of this.activeTimers) {
      window.clearInterval(id);
    }
    this.activeTimers = [];

    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
      } catch {
        // already stopped
      }
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
    this.activeNodes = [];
  }

  public start(sound: AmbientSoundId, volume = this.volume) {
    this.volume = Math.max(0.05, Math.min(1, volume));
    if (sound === 'off') {
      this.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (this.currentSound === sound && this.activeNodes.length > 0) {
      this.setVolume(this.volume);
      return;
    }

    this.teardownGraph();
    this.currentSound = sound;

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(this.volume * 0.55, now + 0.65);

    if (sound === 'rain') {
      this.buildRainGraph(ctx, this.masterGain);
    } else if (sound === 'fireplace') {
      this.buildFireplaceGraph(ctx, this.masterGain);
    } else if (sound === 'cafe') {
      this.buildCafeGraph(ctx, this.masterGain);
    }
  }

  private buildRainGraph(ctx: AudioContext, dest: AudioNode) {
    // Layer 1: Steady warm rain body (lowpassed pink noise)
    const rainSource = ctx.createBufferSource();
    rainSource.buffer = this.createNoiseBuffer(ctx, 'pink', 5);
    rainSource.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1150;
    lowpass.Q.value = 0.6;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.72;

    // Gentle wind swell LFO modulating filter frequency softly
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);

    rainSource.connect(lowpass);
    lowpass.connect(rainGain);
    rainGain.connect(dest);

    // Layer 2: Soft glass window drizzle shimmer
    const drizzleSource = ctx.createBufferSource();
    drizzleSource.buffer = this.createNoiseBuffer(ctx, 'pink', 4);
    drizzleSource.loop = true;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 2850;
    bandpass.Q.value = 1.4;

    const drizzleGain = ctx.createGain();
    drizzleGain.gain.value = 0.16;

    drizzleSource.connect(bandpass);
    bandpass.connect(drizzleGain);
    drizzleGain.connect(dest);

    rainSource.start();
    drizzleSource.start();
    lfo.start();

    this.activeNodes.push(
      rainSource,
      lowpass,
      rainGain,
      lfo,
      lfoGain,
      drizzleSource,
      bandpass,
      drizzleGain,
    );
  }

  private buildFireplaceGraph(ctx: AudioContext, dest: AudioNode) {
    // Layer 1: Deep cozy wood-stove rumble (brown noise)
    const rumbleSource = ctx.createBufferSource();
    rumbleSource.buffer = this.createNoiseBuffer(ctx, 'brown', 5);
    rumbleSource.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 210;
    rumbleFilter.Q.value = 0.9;

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.95;

    // Slow flame breathing LFO
    const flameLfo = ctx.createOscillator();
    flameLfo.type = 'sine';
    flameLfo.frequency.value = 0.22;
    const flameLfoGain = ctx.createGain();
    flameLfoGain.gain.value = 0.16;
    flameLfo.connect(flameLfoGain);
    flameLfoGain.connect(rumbleGain.gain);

    rumbleSource.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(dest);

    rumbleSource.start();
    flameLfo.start();
    this.activeNodes.push(rumbleSource, rumbleFilter, rumbleGain, flameLfo, flameLfoGain);

    // Layer 2: Subtle organic woody ember crackles
    const crackleBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.04), ctx.sampleRate);
    const chData = crackleBuffer.getChannelData(0);
    for (let i = 0; i < chData.length; i++) {
      const env = Math.exp(-i / (ctx.sampleRate * 0.006));
      chData[i] = (Math.random() * 2 - 1) * env;
    }

    const timerId = window.setInterval(() => {
      if (!this.ctx || this.currentSound !== 'fireplace' || this.ctx.state !== 'running') return;
      if (Math.random() > 0.58) return;
      try {
        const pop = this.ctx.createBufferSource();
        pop.buffer = crackleBuffer;

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1400 + Math.random() * 2400;
        bp.Q.value = 2.2;

        const popGain = this.ctx.createGain();
        popGain.gain.value = 0.12 + Math.random() * 0.26;

        pop.connect(bp);
        bp.connect(popGain);
        popGain.connect(dest);
        pop.start();
      } catch {
        // ignore transient crackle error
      }
    }, 240);

    this.activeTimers.push(timerId);
  }

  private buildCafeGraph(ctx: AudioContext, dest: AudioNode) {
    // Layer 1: Warm acoustic room murmur (muffled café/library chatter floor)
    const murmurSource = ctx.createBufferSource();
    murmurSource.buffer = this.createNoiseBuffer(ctx, 'pink', 6);
    murmurSource.loop = true;

    const voiceBand = ctx.createBiquadFilter();
    voiceBand.type = 'bandpass';
    voiceBand.frequency.value = 460;
    voiceBand.Q.value = 0.85;

    const murmurGain = ctx.createGain();
    murmurGain.gain.value = 0.58;

    // Gentle crowd-ebb LFO
    const ebbLfo = ctx.createOscillator();
    ebbLfo.type = 'sine';
    ebbLfo.frequency.value = 0.14;
    const ebbGain = ctx.createGain();
    ebbGain.gain.value = 0.12;
    ebbLfo.connect(ebbGain);
    ebbGain.connect(murmurGain.gain);

    murmurSource.connect(voiceBand);
    voiceBand.connect(murmurGain);
    murmurGain.connect(dest);

    // Layer 2: Warm low room tone
    const roomSource = ctx.createBufferSource();
    roomSource.buffer = this.createNoiseBuffer(ctx, 'brown', 5);
    roomSource.loop = true;

    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 160;

    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.42;

    roomSource.connect(roomFilter);
    roomFilter.connect(roomGain);
    roomGain.connect(dest);

    murmurSource.start();
    roomSource.start();
    ebbLfo.start();
    this.activeNodes.push(
      murmurSource,
      voiceBand,
      murmurGain,
      ebbLfo,
      ebbGain,
      roomSource,
      roomFilter,
      roomGain,
    );

    // Layer 3: Soft distant porcelain cup / ambient clink every several seconds
    const timerId = window.setInterval(() => {
      if (!this.ctx || this.currentSound !== 'cafe' || this.ctx.state !== 'running') return;
      if (Math.random() > 0.28) return;
      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1650 + Math.random() * 550, t);

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.018, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + 0.24);
      } catch {
        // ignore transient chime error
      }
    }, 3200);

    this.activeTimers.push(timerId);
  }

  public setVolume(volume: number) {
    this.volume = Math.max(0.05, Math.min(1, volume));
    if (!this.ctx || !this.masterGain || this.currentSound === 'off') return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(this.volume * 0.55, now + 0.12);
  }

  public stop() {
    this.currentSound = 'off';
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.18);
    }
    window.setTimeout(() => {
      if (this.currentSound === 'off') {
        this.teardownGraph();
      }
    }, 200);
  }

  public playCompletionChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // Soft two-harmonic warm singing bell
      [528, 792].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + idx * 0.14);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.08, now + idx * 0.14 + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 1.8);

        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 1.85);
      });
    } catch {
      // ignore audio context block
    }
  }
}

export const ambientAudio = new AmbientAudioEngine();
