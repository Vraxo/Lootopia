import { MusicPlayer } from './audio/music';
import { playGunshot, playSlide, playStep } from './audio/synth';

type SoundName = 'click' | 'confirm' | 'back' | 'impact' | 'wood';

class AudioBus {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading = false;
  private volume = 0.7;
  private readonly music = new MusicPlayer();
  private readonly files: Record<SoundName, string> = {
    click: 'click_001.wav',
    confirm: 'confirmation_001.wav',
    back: 'back_001.wav',
    impact: 'impact_metal_medium_000.ogg',
    wood: 'impact_wood_heavy_000.ogg',
  };

  get ctx(): AudioContext | null {
    return this.context;
  }
  get out(): GainNode | null {
    return this.master;
  }
  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master)
      this.master.gain.setTargetAtTime(this.volume, this.context!.currentTime, 0.025);
    this.music.setVolume(this.volume);
  }
  startLobbyMusic() {
    this.music.startLobbyMusic();
  }
  stopLobbyMusic() {
    this.music.stopLobbyMusic();
  }
  getDanceDuration() {
    return this.music.getDanceDuration();
  }
  playDanceEmote() {
    this.music.playDanceEmote();
  }
  stopDanceEmote() {
    this.music.stopDanceEmote();
  }
  isDanceEmoteEnded() {
    return this.music.isDanceEmoteEnded();
  }
  playStep(mode: 'walk' | 'sprint' | 'crouch' = 'walk') {
    playStep(this, mode);
  }
  playSlide() {
    playSlide(this);
  }
  playGunshot(shotgun = false, volume = 1) {
    playGunshot(this, shotgun, volume);
  }
  async unlock() {
    this.music.retry();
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
}

export const audio = new AudioBus();
