type SoundName = 'click' | 'confirm' | 'back' | 'step' | 'impact' | 'wood';

class AudioBus {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading = false;
  private volume = 0.7;
  private readonly files: Record<SoundName, string> = {
    click: 'click_001.wav',
    confirm: 'confirmation_001.wav',
    back: 'back_001.wav',
    step: 'footstep_grass_000.ogg',
    impact: 'impact_metal_medium_000.ogg',
    wood: 'impact_wood_heavy_000.ogg',
  };
  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master)
      this.master.gain.setTargetAtTime(this.volume, this.context!.currentTime, 0.025);
  }
  async unlock() {
    if (!this.context) {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.context = new Ctx();
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') void this.context.resume();
    if (this.loading) return;
    this.loading = true;
    await Promise.all(
      Object.entries(this.files).map(async ([name, file]) => {
        try {
          const response = await fetch(`${import.meta.env.BASE_URL}audio/${file}`);
          if (response.ok) {
            const buffer = await response.arrayBuffer();
            this.buffers.set(name as SoundName, await this.context!.decodeAudioData(buffer));
          }
        } catch (error) {
          console.info(`Optional sound ${file} was unavailable.`, error);
        }
      }),
    );
  }
  play(name: SoundName, gain = 1) {
    if (!this.context || !this.master) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const source = this.context.createBufferSource(),
      level = this.context.createGain();
    source.buffer = buffer;
    level.gain.value = gain;
    source.connect(level);
    level.connect(this.master);
    source.start();
  }
  playGunshot(shotgun = false, volume = 1) {
    void this.unlock();
    if (!this.context || !this.master) return;
    const c = this.context,
      duration = shotgun ? 0.29 : 0.18,
      frames = Math.floor(c.sampleRate * duration),
      noiseBuffer = c.createBuffer(1, frames, c.sampleRate),
      data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < frames; i++)
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, shotgun ? 2.6 : 4.5);
    const noise = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      noiseGain = c.createGain();
    noise.buffer = noiseBuffer;
    filter.type = 'lowpass';
    filter.frequency.value = shotgun ? 1100 : 1900;
    noiseGain.gain.setValueAtTime((shotgun ? 0.38 : 0.24) * volume, c.currentTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.master);
    noise.start();
    const osc = c.createOscillator(),
      toneGain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(shotgun ? 105 : 145, c.currentTime);
    osc.frequency.exponentialRampToValueAtTime(shotgun ? 42 : 62, c.currentTime + duration * 0.65);
    toneGain.gain.setValueAtTime((shotgun ? 0.23 : 0.11) * volume, c.currentTime);
    toneGain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration * 0.7);
    osc.connect(toneGain);
    toneGain.connect(this.master);
    osc.start();
    osc.stop(c.currentTime + duration);
  }
}

export const audio = new AudioBus();
