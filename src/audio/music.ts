/**
 * Element-based music playback: the looping lobby track and the dance
 * emote track. Volume is mirrored from the audio bus via setVolume().
 */
export class MusicPlayer {
  private lobbyMusic: HTMLAudioElement | null = null;
  private lobbyMusicWanted = false;
  private danceMusic: HTMLAudioElement | null = null;
  private danceDuration = 0;
  private volume = 0.7;

  setVolume(value: number) {
    this.volume = value;
    if (this.lobbyMusic) this.lobbyMusic.volume = value * 0.5;
    if (this.danceMusic) this.danceMusic.volume = value * 0.7;
  }

  /** Retry lobby playback if wanted (called on user-gesture unlock). */
  retry() {
    if (this.lobbyMusicWanted)
      void this.getLobbyMusic()
        .play()
        .catch(() => undefined);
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
  isDanceEmoteEnded() {
    return this.danceMusic?.ended ?? false;
  }

  stopDanceEmote() {
    if (!this.danceMusic) return;
    this.danceMusic.pause();
    this.danceMusic.currentTime = 0;
  }
}
