import './styles/design-system.css';
import { WebAudioSynth } from './audio/WebAudioSynth';
import { preloadAllGameAssets } from './data/assetCache';
import { MatchEngine } from './engine/MatchEngine';
import { DualInputController } from './input/DualInputController';
import { WorldRenderer } from './render/WorldRenderer';
import type { ControlScheme, DraftSlot, GameMode } from './types/game';
import { BattleHUD } from './ui/BattleHUD';
import { DraftScreen } from './ui/DraftScreen';
import { LobbyScreen } from './ui/LobbyScreen';
import { ResultScreen } from './ui/ResultScreen';

class ArcaneRiftApp {
  private readonly appRoot: HTMLElement;
  private readonly webglHost: HTMLElement;
  private readonly audio = new WebAudioSynth();

  private controlScheme: ControlScheme = 'PC_MOBA';
  private lastMode: GameMode = 'STANDARD';
  private lastSlots: DraftSlot[] | null = null;

  private rafId: number | null = null;
  private activeWorld: WorldRenderer | null = null;
  private activeInput: DualInputController | null = null;
  private activeEngine: MatchEngine | null = null;
  private activeHud: BattleHUD | null = null;
  private boundResize: (() => void) | null = null;

  constructor() {
    this.appRoot = document.querySelector('#app') as HTMLElement;
    this.webglHost = document.querySelector('#webgl-host') as HTMLElement;
    this.showLobby();
    void preloadAllGameAssets().then(() => {
      if (!this.activeEngine && this.appRoot.querySelector('.lobby-screen')) {
        this.showLobby();
      }
    });
  }

  private cleanupMatch(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.boundResize) {
      window.removeEventListener('resize', this.boundResize);
      this.boundResize = null;
    }
    if (this.activeInput) {
      this.activeInput.dispose();
      this.activeInput = null;
    }
    if (this.activeWorld) {
      this.activeWorld.dispose();
      this.activeWorld = null;
    }
    this.activeEngine = null;
    this.activeHud = null;
  }

  private showLobby(): void {
    this.cleanupMatch();
    new LobbyScreen(this.appRoot, this.controlScheme, this.audio.muted, {
      onSelectMode: (mode, preselectedHeroId) => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.lastMode = mode;
        this.showDraft(mode, preselectedHeroId);
      },
      onChangeControlScheme: (scheme) => {
        this.controlScheme = scheme;
      },
      onToggleMute: () => {
        this.audio.setMuted(!this.audio.muted);
        return this.audio.muted;
      },
    });
  }

  private showDraft(mode: GameMode, preselectedHeroId?: string): void {
    this.cleanupMatch();
    new DraftScreen(this.appRoot, mode, preselectedHeroId, {
      onBack: () => {
        this.audio.playUiClick();
        this.showLobby();
      },
      onStartMatch: (slots, selectedMode) => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.lastSlots = slots;
        this.lastMode = selectedMode;
        this.startMatch(slots, selectedMode);
      },
    });
  }

  private startMatch(slots: DraftSlot[], mode: GameMode): void {
    this.cleanupMatch();

    const engine = new MatchEngine(slots, mode);
    const world = new WorldRenderer(this.webglHost);
    const hudRef: { current: BattleHUD | null } = { current: null };

    const input = new DualInputController(engine, world, this.controlScheme, {
      onToggleShop: () => hudRef.current?.toggleShop(),
      onToggleScoreboard: (visible) => hudRef.current?.toggleScoreboard(visible),
      onUnlockAudio: () => this.audio.unlock(),
    });

    const hud = new BattleHUD(this.appRoot, engine, world, input, this.audio.muted, {
      onExitMatch: () => this.showLobby(),
      onToggleMute: () => {
        this.audio.setMuted(!this.audio.muted);
        return this.audio.muted;
      },
      onChangeControlScheme: (scheme) => {
        this.controlScheme = scheme;
      },
      onUnlockAudio: () => this.audio.unlock(),
    });
    hudRef.current = hud;

    this.activeEngine = engine;
    this.activeWorld = world;
    this.activeInput = input;
    this.activeHud = hud;

    this.boundResize = () => world.resize();
    window.addEventListener('resize', this.boundResize);

    const minFrameMs = world.isSoftwareGL ? 25 : 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      if (!this.activeEngine || !this.activeWorld || !this.activeInput || !this.activeHud) return;
      if (minFrameMs > 0 && now - lastTime < minFrameMs) {
        this.rafId = requestAnimationFrame(tick);
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let simDt = dt;
      if (this.activeEngine.hitStopTimer > 0) {
        this.activeEngine.hitStopTimer = Math.max(0, this.activeEngine.hitStopTimer - dt);
        simDt = dt * 0.14;
      }

      this.activeInput.updateContinuousMovement(simDt);
      this.activeEngine.step(simDt);

      while (this.activeEngine.audioQueue.length > 0) {
        const ev = this.activeEngine.audioQueue.shift()!;
        this.audio.playEvent(ev);
      }

      this.activeWorld.syncAndRender(this.activeEngine, dt);
      this.activeHud.update();

      if (this.activeEngine.finished) {
        const summary = this.activeEngine.buildMatchSummary();
        this.showResult(summary);
        return;
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private showResult(summary: ReturnType<MatchEngine['buildMatchSummary']>): void {
    this.cleanupMatch();
    new ResultScreen(this.appRoot, summary, {
      onPlayAgain: () => {
        this.audio.playUiClick();
        if (this.lastSlots) {
          this.startMatch(this.lastSlots, this.lastMode);
        } else {
          this.showDraft(this.lastMode);
        }
      },
      onBackToLobby: () => {
        this.audio.playUiClick();
        this.showLobby();
      },
    });
  }
}

new ArcaneRiftApp();
