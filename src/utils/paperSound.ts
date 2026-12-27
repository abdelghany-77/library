let audioCtx: AudioContext | null = null;

/**
 * Synthesizes a subtle, natural paper-leaf rustle sound offline via Web Audio API.
 */
export function playPaperTurnSound(): void {
  try {
    const AudioContextClass =
      window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const duration = 0.19;
    const sampleRate = audioCtx.sampleRate;
    const bufferSize = Math.floor(sampleRate * duration);
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, sampleRate);
    const data = noiseBuffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      const progress = i / bufferSize;
      // Soft attack, airy paper friction tail
      const envelope = Math.sin(progress * Math.PI) * Math.pow(1 - progress, 0.7);
      data[i] = (Math.random() * 2 - 1) * envelope * 0.28;
    }

    const source = audioCtx.createBufferSource();
    source.buffer = noiseBuffer;

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, audioCtx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(920, audioCtx.currentTime + duration);
    filter.Q.value = 1.4;

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.001, audioCtx.currentTime);
    gain.gain.linearRampToValueAtTime(0.16, audioCtx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    source.start();
  } catch {
    // Audio playback is optional and may be blocked before interaction
  }
}
