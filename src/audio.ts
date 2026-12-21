type SoundName = 'click' | 'confirm' | 'back' | 'impact' | 'wood';

class AudioBus {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading = false;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.7;
  private lobbyMusic: HTMLAudioElement | null = null;
  private lobbyMusicWanted = false;
  private danceMusic: HTMLAudioElement | null = null;
  private danceDuration = 0;
  private readonly files: Record<SoundName, string> = {
    click: 'click_001.wav',
    confirm: 'confirmation_001.wav',
    back: 'back_001.wav',
    impact: 'impact_metal_medium_000.ogg',
    wood: 'impact_wood_heavy_000.ogg',
  };
  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master)
      this.master.gain.setTargetAtTime(this.volume, this.context!.currentTime, 0.025);
    if (this.lobbyMusic) this.lobbyMusic.volume = this.volume * 0.5;
    if (this.danceMusic) this.danceMusic.volume = this.volume * 0.7;
  }
  private getLobbyMusic() {
    if (!this.lobbyMusic) {
      const music = new Audio(`${import.meta.env.BASE_URL}audio/music/lobby.m4a`);
      music.loop = true;
      music.preload = 'auto';
      music.volume = this.volume * 0.5;
      this.lobbyMusic = music;
    }
    return this.lobbyMusic;
  }
  /** Loop the lobby music. If the browser blocks autoplay, the next unlock() (user gesture) retries. */
  startLobbyMusic() {
    this.lobbyMusicWanted = true;
    const music = this.getLobbyMusic();
    music.volume = this.volume * 0.5;
    void music.play().catch(() => undefined);
  }
  stopLobbyMusic() {
    this.lobbyMusicWanted = false;
    if (!this.lobbyMusic) return;
    this.lobbyMusic.pause();
    this.lobbyMusic.currentTime = 0;
  }
  private getDanceMusic() {
    if (!this.danceMusic) {
      const music = new Audio(`${import.meta.env.BASE_URL}audio/dance-moves.mp3`);
      music.preload = 'auto';
      music.volume = this.volume * 0.7;
      music.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(music.duration)) this.danceDuration = music.duration;
      });
      this.danceMusic = music;
    }
    return this.danceMusic;
  }
  /** Dance track length in seconds (metadata value, with the file's
   *  nominal length as a fallback before metadata has loaded). */
  getDanceDuration() {
    const music = this.getDanceMusic();
    if (Number.isFinite(music.duration) && music.duration > 0) return music.duration;
    return this.danceDuration || 15;
  }
  /** (Re)start the dance track from the top for an emote. */
  playDanceEmote() {
    const music = this.getDanceMusic();
    music.volume = this.volume * 0.7;
    music.currentTime = 0;
    void music.play().catch(() => undefined);
  }
  stopDanceEmote() {
    if (!this.danceMusic) return;
    this.danceMusic.pause();
    this.danceMusic.currentTime = 0;
  }
  async unlock() {
    if (this.lobbyMusicWanted) void this.getLobbyMusic().play().catch(() => undefined);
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
  private getNoise(): AudioBuffer | null {
    if (!this.context) return null;
    if (!this.noiseBuffer) {
      const frames = this.context.sampleRate;
      this.noiseBuffer = this.context.createBuffer(1, frames, this.context.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuffer;
  }

  /**
   * Synthesized grass footstep: band-passed noise rustle with a soft attack,
   * a mid-step scuff, and a low ground thud. Randomized per step so it does
   * not read as a hard tap on concrete.
   */
  playStep(mode: 'walk' | 'sprint' | 'crouch' = 'walk') {
    if (!this.context || !this.master) return;
    const noise = this.getNoise();
    if (!noise) return;
    const c = this.context;
    const t = c.currentTime;
    const duration = 0.22;
    const peak = mode === 'sprint' ? 0.5 : mode === 'crouch' ? 0.26 : 0.4;
    const src = c.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.25;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500 + Math.random() * 280;
    bp.Q.value = 0.6;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2100;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(peak * 0.45, t + 0.07);
    g.gain.linearRampToValueAtTime(peak * 0.62, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    if (c.createStereoPanner) {
      const pan = c.createStereoPanner();
      pan.pan.value = (Math.random() - 0.5) * 0.3;
      g.connect(pan);
      pan.connect(this.master);
    } else {
      g.connect(this.master);
    }
    src.start(t, Math.random() * 0.5, duration + 0.05);
    const osc = c.createOscillator();
    const og = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.09);
    og.gain.setValueAtTime(peak * 0.45, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(og);
    og.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  /** Long filtered-noise rustle for a slide across the grass. */
  playSlide() {
    if (!this.context || !this.master) return;
    const noise = this.getNoise();
    if (!noise) return;
    const c = this.context;
    const t = c.currentTime;
    const duration = 0.65;
    const src = c.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.8;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.5;
    bp.frequency.setValueAtTime(950, t);
    bp.frequency.exponentialRampToValueAtTime(380, t + duration);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.42, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.14, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 0.3, duration + 0.05);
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
