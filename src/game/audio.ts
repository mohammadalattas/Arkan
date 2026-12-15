// Procedural Web Audio sound synthesizer + custom entrance music player for ARKAN
import { getAudioProxyUrl, isSafeHttpsMediaUrl, normalizeMediaUrl } from './mediaUrl';

export type EntranceAudioStatus = 'direct' | 'proxy' | 'synth' | 'ended';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private crowdGain: GainNode | null = null;
  private crowdRunning = false;
  private noiseBuffer: AudioBuffer | null = null;
  private entranceAudioEl: HTMLAudioElement | null = null;
  private entranceStopTimer: number | null = null;
  private entranceQueueToken = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.crowdGain && this.ctx) {
      this.crowdGain.gain.setTargetAtTime(mute ? 0 : 0.04, this.ctx.currentTime, 0.15);
    }
    if (this.entranceAudioEl) {
      this.entranceAudioEl.muted = mute;
    }
    if (mute) {
      this.entranceQueueToken += 1;
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private clearActiveEntranceAudio(): void {
    if (this.entranceStopTimer !== null) {
      clearTimeout(this.entranceStopTimer);
      this.entranceStopTimer = null;
    }
    if (this.entranceAudioEl) {
      this.entranceAudioEl.onended = null;
      this.entranceAudioEl.onerror = null;
      this.entranceAudioEl.onplaying = null;
      this.entranceAudioEl.pause();
      this.entranceAudioEl.removeAttribute('src');
      this.entranceAudioEl.load();
      this.entranceAudioEl = null;
    }
  }

  public stopEntranceMusic(): void {
    this.entranceQueueToken += 1;
    this.clearActiveEntranceAudio();
  }

  private attemptHtmlAudioPlayback(
    srcUrl: string,
    token: number,
    maxDurationMs: number,
    onEnded: () => void,
  ): Promise<'started' | 'failed' | 'cancelled'> {
    return new Promise((resolve) => {
      if (token !== this.entranceQueueToken || this.muted) {
        resolve('cancelled');
        return;
      }

      this.clearActiveEntranceAudio();

      let settled = false;
      const audio = new Audio();
      audio.preload = 'auto';
      audio.volume = 0.54;
      audio.muted = this.muted;
      this.entranceAudioEl = audio;

      const loadTimeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.clearActiveEntranceAudio();
          resolve(token === this.entranceQueueToken ? 'failed' : 'cancelled');
        }
      }, 6500);

      const finishStart = () => {
        if (settled) return;
        settled = true;
        clearTimeout(loadTimeout);
        if (token !== this.entranceQueueToken || this.muted) {
          this.clearActiveEntranceAudio();
          resolve('cancelled');
          return;
        }
        this.entranceStopTimer = window.setTimeout(() => {
          if (token === this.entranceQueueToken) {
            onEnded();
          }
        }, maxDurationMs);
        resolve('started');
      };

      const failStart = () => {
        if (settled) return;
        settled = true;
        clearTimeout(loadTimeout);
        this.clearActiveEntranceAudio();
        resolve(token === this.entranceQueueToken ? 'failed' : 'cancelled');
      };

      audio.onended = () => {
        if (token === this.entranceQueueToken) {
          onEnded();
        }
      };

      audio.onerror = () => {
        if (!settled) {
          failStart();
        } else if (token === this.entranceQueueToken) {
          onEnded();
        }
      };

      audio.onplaying = () => {
        finishStart();
      };

      try {
        audio.src = srcUrl;
        audio
          .play()
          .then(() => {
            // If readyState >= 2 and no error immediately followed, confirm playback
            if (!settled && audio.error == null && token === this.entranceQueueToken) {
              finishStart();
            }
          })
          .catch(() => {
            failStart();
          });
      } catch {
        failStart();
      }
    });
  }

  private async playTrackWithFallback(params: {
    url: string;
    title: string;
    token: number;
    durationMs: number;
    synthDurationMs: number;
    onFinished: () => void;
    onStatus?: (status: EntranceAudioStatus) => void;
  }): Promise<void> {
    const { url, title, token, durationMs, synthDurationMs, onFinished, onStatus } = params;
    const normalized = normalizeMediaUrl(url || '');

    if (isSafeHttpsMediaUrl(normalized)) {
      const directResult = await this.attemptHtmlAudioPlayback(
        normalized,
        token,
        durationMs,
        onFinished,
      );
      if (directResult === 'cancelled' || token !== this.entranceQueueToken) return;
      if (directResult === 'started') {
        onStatus?.('direct');
        return;
      }

      const proxyUrl = getAudioProxyUrl(normalized);
      if (proxyUrl) {
        const proxyResult = await this.attemptHtmlAudioPlayback(
          proxyUrl,
          token,
          durationMs,
          onFinished,
        );
        if (proxyResult === 'cancelled' || token !== this.entranceQueueToken) return;
        if (proxyResult === 'started') {
          onStatus?.('proxy');
          return;
        }
      }
    }

    if (token !== this.entranceQueueToken || this.muted) return;
    this.playSynthAnthem(title);
    onStatus?.('synth');
    this.entranceStopTimer = window.setTimeout(() => {
      if (token === this.entranceQueueToken) {
        onFinished();
      }
    }, synthDurationMs);
  }

  /**
   * Plays a player's custom HTTPS entrance/victory song URL across all HTML5 audio formats
   * (.mp3, .ogg, .wav, .m4a, .aac, .flac, .webm, .opus), automatically falling back through
   * /api/audio-proxy if CORS/hotlinking blocks direct playback, then procedural anthem.
   */
  public playEntranceMusic(
    customHttpsUrl: string,
    titleHint = 'Arkan Arena Walkout',
    durationMs = 7500,
    options?: { onStatus?: (status: EntranceAudioStatus) => void },
  ): void {
    this.stopEntranceMusic();
    if (this.muted) {
      options?.onStatus?.('ended');
      return;
    }

    const token = this.entranceQueueToken;
    let done = false;
    const finish = () => {
      if (done || token !== this.entranceQueueToken) return;
      done = true;
      this.clearActiveEntranceAudio();
      options?.onStatus?.('ended');
    };

    void this.playTrackWithFallback({
      url: customHttpsUrl,
      title: titleHint,
      token,
      durationMs,
      synthDurationMs: Math.min(durationMs, 2600),
      onFinished: finish,
      onStatus: options?.onStatus,
    });
  }

  /**
   * Plays multiple fighters' entrance themes sequentially (one after another) at match start.
   */
  public playEntranceQueue(
    tracks: Array<{ url: string; title: string; durationMs?: number }>,
  ): void {
    this.stopEntranceMusic();
    if (this.muted || tracks.length === 0) return;

    const queue = tracks.slice(0, 4);
    const token = this.entranceQueueToken;

    const playNext = (idx: number) => {
      if (token !== this.entranceQueueToken || this.muted || idx >= queue.length) {
        this.clearActiveEntranceAudio();
        return;
      }

      const track = queue[idx];
      const slotMs = track.durationMs ?? (queue.length <= 2 ? 5000 : 3800);
      let advanced = false;
      const advance = () => {
        if (advanced || token !== this.entranceQueueToken) return;
        advanced = true;
        this.clearActiveEntranceAudio();
        playNext(idx + 1);
      };

      void this.playTrackWithFallback({
        url: track.url,
        title: track.title,
        token,
        durationMs: slotMs,
        synthDurationMs: 2100,
        onFinished: advance,
      });
    };

    playNext(0);
  }

  private playSynthAnthem(titleHint: string): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const lower = titleHint.toLowerCase();

    // Distinct melodic martial arts entrance motifs
    let notes = [146.8, 174.6, 220.0, 293.7, 261.6, 293.7]; // Championship brass D-minor
    let wave: OscillatorType = 'sawtooth';
    if (lower.includes('muay') || lower.includes('bangkok')) {
      notes = [220, 261.6, 293.7, 329.6, 293.7, 220];
      wave = 'triangle';
    } else if (lower.includes('shaolin') || lower.includes('temple')) {
      notes = [196, 220, 261.6, 329.6, 392, 329.6];
      wave = 'sine';
    } else if (lower.includes('capoeira') || lower.includes('berimbau')) {
      notes = [130.8, 146.8, 130.8, 196.0, 146.8, 130.8];
      wave = 'sawtooth';
    } else if (lower.includes('karate') || lower.includes('dojo')) {
      notes = [164.8, 196.0, 246.9, 329.6, 293.7, 329.6];
      wave = 'square';
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1150;
    filter.connect(ctx.destination);

    notes.forEach((freq, i) => {
      const start = now + i * 0.28;
      const osc = ctx.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.11, start + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.34);

      osc.connect(g);
      g.connect(filter);
      osc.start(start);
      osc.stop(start + 0.36);

      // Taiko/War drum pulse on beats
      if (i % 2 === 0) {
        const drum = ctx.createOscillator();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(115, start);
        drum.frequency.exponentialRampToValueAtTime(42, start + 0.2);
        const dg = ctx.createGain();
        dg.gain.setValueAtTime(0.2, start);
        dg.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        drum.connect(dg);
        dg.connect(ctx.destination);
        drum.start(start);
        drum.stop(start + 0.25);
      }
    });
  }

  public startCrowdAmbience(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || this.crowdRunning) return;
    this.crowdRunning = true;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 620;
    bandpass.Q.value = 1.1;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1600;

    const gain = ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.045;
    this.crowdGain = gain;

    src.connect(bandpass);
    bandpass.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  public triggerCrowdCheer(intensity = 0.6): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    if (this.crowdGain) {
      const peak = Math.min(0.22, 0.05 + intensity * 0.14);
      this.crowdGain.gain.cancelScheduledValues(now);
      this.crowdGain.gain.setValueAtTime(this.crowdGain.gain.value, now);
      this.crowdGain.gain.linearRampToValueAtTime(peak, now + 0.18);
      this.crowdGain.gain.exponentialRampToValueAtTime(0.045, now + 1.45);
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(850, now);
    filter.frequency.linearRampToValueAtTime(1250, now + 0.25);
    filter.frequency.linearRampToValueAtTime(720, now + 1.1);
    filter.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11 * intensity, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + 1.25);
  }

  public playWhoosh(pitch = 1.0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520 * pitch, now);
    filter.frequency.exponentialRampToValueAtTime(160 * pitch, now + 0.14);
    filter.Q.value = 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.16);
  }

  public playHit(power = 1.0, isHeadshot = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const clamped = Math.min(2.2, Math.max(0.5, power));

    const osc = ctx.createOscillator();
    osc.type = isHeadshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isHeadshot ? 190 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.16);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.28 * clamped, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = isHeadshot ? 1750 : 950;
    filter.Q.value = 1.2;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * clamped, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (isHeadshot ? 0.12 : 0.08));
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.13);
  }

  public playBlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.09);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playCaptureLock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [260, 410].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.04);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + idx * 0.04 + 0.12);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now + idx * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.04 + 0.16);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.04);
      osc.stop(now + idx * 0.04 + 0.17);
    });
  }

  public playLimbBreak(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.36);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.35, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    [0, 0.045].forEach((delay) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer!;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.09);
      src.connect(hp);
      hp.connect(g);
      g.connect(ctx.destination);
      src.start(now + delay);
      src.stop(now + delay + 0.1);
    });
  }

  public playKnockdown(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.28);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playJump(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.14);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playStyleSwitch(styleId: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = 360 + styleId * 75;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.25, now + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playBell(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.24].forEach((offset) => {
      [880, 1318, 2093].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + offset);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.11 / (i + 1), now + offset);
        g.gain.exponentialRampToValueAtTime(0.0008, now + offset + 0.9);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.92);
      });
    });
  }
}

export const soundEngine = new SoundEngine();
