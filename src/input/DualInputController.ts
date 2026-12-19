import { HERO_BY_ID } from '../data/heroes';
import type { MatchEngine } from '../engine/MatchEngine';
import { isTowerVulnerable } from '../engine/TowerAndMinionSystem';
import type { WorldRenderer } from '../render/WorldRenderer';
import type { ControlScheme } from '../types/game';

export interface InputCallbacks {
  onToggleShop: () => void;
  onToggleScoreboard: (visible: boolean) => void;
  onUnlockAudio: () => void;
}

export class DualInputController {
  private readonly engine: MatchEngine;
  private readonly world: WorldRenderer;
  private readonly callbacks: InputCallbacks;

  public controlScheme: ControlScheme = 'PC_MOBA';
  private keys = new Set<string>();
  private mouseWorld: { x: number; z: number } | null = null;
  private joystickVec = { x: 0, z: 0 };
  private joystickActive = false;
  private isMovePointerHeld = false;
  private heldMoveButton: number | null = null;
  private lastDragRippleTime = 0;

  private activeSkillDrag: {
    index: 0 | 1 | 2;
    startX: number;
    startY: number;
    dirX: number;
    dirZ: number;
    canceled: boolean;
  } | null = null;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseUp: (e: MouseEvent) => void;
  private boundWindowBlur: () => void;
  private boundContextMenu: (e: MouseEvent) => void;

  constructor(
    engine: MatchEngine,
    world: WorldRenderer,
    initialScheme: ControlScheme,
    callbacks: InputCallbacks
  ) {
    this.engine = engine;
    this.world = world;
    this.controlScheme = initialScheme;
    this.callbacks = callbacks;

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundMouseDown = this.handleCanvasMouseDown.bind(this);
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundWindowBlur = () => {
      this.isMovePointerHeld = false;
      this.heldMoveButton = null;
    };
    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('blur', this.boundWindowBlur);
    this.world.host.addEventListener('mousemove', this.boundMouseMove);
    this.world.host.addEventListener('mousedown', this.boundMouseDown);
    this.world.host.addEventListener('contextmenu', this.boundContextMenu);
  }

  public bindVirtualControls(
    joystickZone: HTMLElement,
    joystickKnob: HTMLElement,
    skillButtons: [HTMLElement, HTMLElement, HTMLElement],
    cancelZone: HTMLElement
  ): void {
    // 1. Virtual Joystick (Left Thumb / Mouse Drag)
    let joyPointerId: number | null = null;
    const maxRadius = 46;

    const updateStick = (clientX: number, clientY: number) => {
      const rect = joystickZone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, maxRadius);
      const nx = dist > 0.01 ? dx / dist : 0;
      const nz = dist > 0.01 ? dy / dist : 0;

      joystickKnob.style.transform = `translate(calc(-50% + ${(nx * clamped).toFixed(1)}px), calc(-50% + ${(nz * clamped).toFixed(1)}px))`;
      this.joystickVec = { x: nx, z: nz };
    };

    joystickZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.callbacks.onUnlockAudio();
      joyPointerId = e.pointerId;
      joystickZone.setPointerCapture(e.pointerId);
      this.joystickActive = true;
      updateStick(e.clientX, e.clientY);
    });

    joystickZone.addEventListener('pointermove', (e) => {
      if (joyPointerId !== e.pointerId || !this.joystickActive) return;
      updateStick(e.clientX, e.clientY);
    });

    const resetStick = (e: PointerEvent) => {
      if (joyPointerId !== e.pointerId) return;
      joyPointerId = null;
      this.joystickActive = false;
      this.joystickVec = { x: 0, z: 0 };
      joystickKnob.style.transform = 'translate(-50%, -50%)';
    };

    joystickZone.addEventListener('pointerup', resetStick);
    joystickZone.addEventListener('pointercancel', resetStick);

    // 2. Skill Wheel Drag-to-Aim + Cancel Zone
    skillButtons.forEach((btn, idx) => {
      const skillIndex = idx as 0 | 1 | 2;
      let pointerId: number | null = null;

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.callbacks.onUnlockAudio();
        pointerId = e.pointerId;
        btn.setPointerCapture(e.pointerId);
        const player = this.engine.getPlayerHero();
        const aim = this.getDefaultAimPoint(skillIndex);
        this.activeSkillDrag = {
          index: skillIndex,
          startX: e.clientX,
          startY: e.clientY,
          dirX: aim.x - player.x,
          dirZ: aim.z - player.z,
          canceled: false,
        };
        cancelZone.classList.add('is-visible');
        this.updateAimTelegraph();
      });

      btn.addEventListener('pointermove', (e) => {
        if (pointerId !== e.pointerId || !this.activeSkillDrag) return;
        const dx = e.clientX - this.activeSkillDrag.startX;
        const dy = e.clientY - this.activeSkillDrag.startY;
        if (Math.hypot(dx, dy) > 10) {
          this.activeSkillDrag.dirX = dx;
          this.activeSkillDrag.dirZ = dy;
        }
        const cancelRect = cancelZone.getBoundingClientRect();
        const isOverCancel =
          e.clientX >= cancelRect.left - 12 &&
          e.clientX <= cancelRect.right + 12 &&
          e.clientY >= cancelRect.top - 12 &&
          e.clientY <= cancelRect.bottom + 12;
        this.activeSkillDrag.canceled = isOverCancel;
        cancelZone.classList.toggle('is-hovered', isOverCancel);
        this.updateAimTelegraph();
      });

      const releaseSkill = (e: PointerEvent) => {
        if (pointerId !== e.pointerId || !this.activeSkillDrag) return;
        pointerId = null;
        cancelZone.classList.remove('is-visible', 'is-hovered');
        this.world.vfx.hideAimTelegraph();

        const drag = this.activeSkillDrag;
        this.activeSkillDrag = null;

        if (!drag.canceled) {
          const player = this.engine.getPlayerHero();
          const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
          if (moved < 12) {
            const aim = this.getDefaultAimPoint(drag.index);
            this.engine.castHeroSkill(player, drag.index, aim.x, aim.z);
          } else {
            const len = Math.hypot(drag.dirX, drag.dirZ) || 1;
            const def = HERO_BY_ID[player.definitionId]!;
            const dist = Math.min(def.skills[drag.index].range, (moved / 65) * def.skills[drag.index].range);
            this.engine.castHeroSkill(
              player,
              drag.index,
              player.x + (drag.dirX / len) * dist,
              player.z + (drag.dirZ / len) * dist
            );
          }
        }
      };

      btn.addEventListener('pointerup', releaseSkill);
      btn.addEventListener('pointercancel', releaseSkill);
    });
  }

  private updateAimTelegraph(): void {
    if (!this.activeSkillDrag) return;
    const player = this.engine.getPlayerHero();
    const def = HERO_BY_ID[player.definitionId]!;
    const skill = def.skills[this.activeSkillDrag.index];
    const len = Math.hypot(this.activeSkillDrag.dirX, this.activeSkillDrag.dirZ) || 1;
    const tx = player.x + (this.activeSkillDrag.dirX / len) * (skill.range * 0.75);
    const tz = player.z + (this.activeSkillDrag.dirZ / len) * (skill.range * 0.75);

    this.world.vfx.showAimTelegraph(
      player.x,
      player.z,
      tx,
      tz,
      skill.targeting,
      skill.range,
      skill.radius,
      this.activeSkillDrag.canceled
    );
  }

  public getDefaultAimPoint(skillIndex: 0 | 1 | 2): { x: number; z: number } {
    const player = this.engine.getPlayerHero();
    const def = HERO_BY_ID[player.definitionId]!;
    const range = def.skills[skillIndex].range;

    // Prefer cursor if valid & near, else lock nearest visible enemy hero within range, else facing direction
    const nearestEnemy = this.engine.heroes
      .filter(
        (h) =>
          h.alive &&
          h.team !== player.team &&
          h.visibleToEnemy &&
          Math.hypot(h.x - player.x, h.z - player.z) <= range + 2.5
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z)
      )[0];

    if (nearestEnemy) {
      return { x: nearestEnemy.x, z: nearestEnemy.z };
    }

    if (this.mouseWorld) {
      return this.mouseWorld;
    }

    return {
      x: player.x + Math.sin(player.facing) * (range * 0.65),
      z: player.z + Math.cos(player.facing) * (range * 0.65),
    };
  }

  public updateContinuousMovement(dt: number): void {
    const player = this.engine.getPlayerHero();
    if (!player.alive) return;

    if (this.joystickActive && Math.hypot(this.joystickVec.x, this.joystickVec.z) > 0.1) {
      this.engine.moveHeroByVector(player, this.joystickVec.x, this.joystickVec.z, dt);
      return;
    }

    let kx = 0;
    let kz = 0;
    if (this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('ArrowUp')) kz -= 1;
    if (this.keys.has('ArrowDown')) kz += 1;

    if (this.controlScheme === 'WASD_ACTION') {
      if (this.keys.has('KeyA')) kx -= 1;
      if (this.keys.has('KeyD')) kx += 1;
      if (this.keys.has('KeyW')) kz -= 1;
      if (this.keys.has('KeyS')) kz += 1;
    }

    if (kx !== 0 || kz !== 0) {
      this.engine.moveHeroByVector(player, kx, kz, dt);
    }
  }

  private pickTargetAt(pt: {
    x: number;
    z: number;
  }): { kind: 'HERO' | 'MINION' | 'TOWER' | 'MONSTER' | 'PLANT'; id: string; x: number; z: number; radius: number } | null {
    const player = this.engine.getPlayerHero();
    const enemyHero = this.engine.heroes
      .filter((h) => h.alive && h.team !== player.team && h.visibleToEnemy && Math.hypot(h.x - pt.x, h.z - pt.z) <= 2.15)
      .sort((a, b) => Math.hypot(a.x - pt.x, a.z - pt.z) - Math.hypot(b.x - pt.x, b.z - pt.z))[0];
    if (enemyHero) {
      return { kind: 'HERO', id: enemyHero.id, x: enemyHero.x, z: enemyHero.z, radius: enemyHero.radius };
    }

    const enemyTower = this.engine.towers.find(
      (t) =>
        t.alive &&
        t.team !== player.team &&
        isTowerVulnerable(t, this.engine.towers) &&
        Math.hypot(t.x - pt.x, t.z - pt.z) <= t.radius + 1.2
    );
    if (enemyTower) {
      return { kind: 'TOWER', id: enemyTower.id, x: enemyTower.x, z: enemyTower.z, radius: enemyTower.radius };
    }

    const enemyMinion = this.engine.minions
      .filter((m) => m.alive && m.team !== player.team && Math.hypot(m.x - pt.x, m.z - pt.z) <= 1.75)
      .sort((a, b) => Math.hypot(a.x - pt.x, a.z - pt.z) - Math.hypot(b.x - pt.x, b.z - pt.z))[0];
    if (enemyMinion) {
      return { kind: 'MINION', id: enemyMinion.id, x: enemyMinion.x, z: enemyMinion.z, radius: enemyMinion.radius };
    }

    const monster = this.engine.monsters.find(
      (m) => m.alive && Math.hypot(m.x - pt.x, m.z - pt.z) <= m.radius + 1.2
    );
    if (monster) {
      return { kind: 'MONSTER', id: monster.id, x: monster.x, z: monster.z, radius: monster.radius };
    }

    const plant = this.engine.interactivePlants.find(
      (pl) => pl.alive && Math.hypot(pl.x - pt.x, pl.z - pt.z) <= pl.radius + 1.15
    );
    if (plant) {
      return { kind: 'PLANT', id: plant.id, x: plant.x, z: plant.z, radius: plant.radius };
    }

    return null;
  }

  private handleMouseMove(e: MouseEvent): void {
    const pt = this.world.screenToWorldXZ(e.clientX, e.clientY);
    if (!pt) return;
    this.mouseWorld = pt;

    if (this.isMovePointerHeld) {
      const now = performance.now();
      const pulse = now - this.lastDragRippleTime > 320;
      if (pulse) this.lastDragRippleTime = now;
      this.engine.setPlayerClickMove(pt.x, pt.z, pulse);
    }

    const hovered = this.pickTargetAt(pt);
    this.world.setHoveredTarget(hovered ? { x: hovered.x, z: hovered.z, radius: hovered.radius } : null);
    this.world.host.style.cursor = hovered ? 'crosshair' : 'default';
  }

  private handleMouseUp(e: MouseEvent): void {
    if (this.heldMoveButton === null || e.button === this.heldMoveButton) {
      this.isMovePointerHeld = false;
      this.heldMoveButton = null;
    }
  }

  private handleCanvasMouseDown(e: MouseEvent): void {
    this.callbacks.onUnlockAudio();
    const pt = this.world.screenToWorldXZ(e.clientX, e.clientY);
    if (!pt) return;
    this.mouseWorld = pt;

    // Right click (or left click in PC_MOBA when targeting ground/enemy)
    if (e.button === 2 || (e.button === 0 && this.controlScheme === 'PC_MOBA')) {
      const picked = this.pickTargetAt(pt);
      if (picked) {
        this.isMovePointerHeld = false;
        this.heldMoveButton = null;
        this.engine.playerAttackTarget = { kind: picked.kind, id: picked.id };
        this.engine.playerMoveTarget = null;
        return;
      }

      this.isMovePointerHeld = true;
      this.heldMoveButton = e.button;
      this.lastDragRippleTime = performance.now();
      this.engine.setPlayerClickMove(pt.x, pt.z, true);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.callbacks.onUnlockAudio();
    this.keys.add(e.code);

    const player = this.engine.getPlayerHero();
    if (e.code === 'Tab') {
      e.preventDefault();
      this.callbacks.onToggleScoreboard(true);
      return;
    }

    if (e.code === 'KeyP') {
      this.callbacks.onToggleShop();
      return;
    }

    if (e.code === 'KeyB') {
      this.engine.startRecall(player);
      return;
    }

    if (e.code === 'KeyC') {
      this.engine.useHealingFlask(player);
      return;
    }

    if (e.code === 'KeyT') {
      this.engine.tryUseTeleportGate(player);
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      this.engine.triggerPlayerAttack('AUTO');
      return;
    }

    // Evolution hotkeys Alt+1 / Alt+2
    if (e.altKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
      this.engine.pickPlayerEvolution(e.code === 'Digit1' ? 0 : 1);
      return;
    }

    const castTowardMouseOrAuto = (idx: 0 | 1 | 2) => {
      const aim = this.mouseWorld ?? this.getDefaultAimPoint(idx);
      this.engine.castHeroSkill(player, idx, aim.x, aim.z);
    };

    if (this.controlScheme === 'WASD_ACTION') {
      if (e.code === 'Digit1' || e.code === 'KeyJ') castTowardMouseOrAuto(0);
      else if (e.code === 'Digit2' || e.code === 'KeyK') castTowardMouseOrAuto(1);
      else if (e.code === 'Digit3' || e.code === 'KeyL') castTowardMouseOrAuto(2);
      else if (e.code === 'KeyF' || e.code === 'KeyU') {
        const aim = this.mouseWorld ?? this.getDefaultAimPoint(0);
        this.engine.castBattleSpell(player, aim.x, aim.z);
      }
    } else {
      if (e.code === 'KeyQ' || e.code === 'Digit1') castTowardMouseOrAuto(0);
      else if (e.code === 'KeyW' || e.code === 'Digit2') castTowardMouseOrAuto(1);
      else if (e.code === 'KeyE' || e.code === 'Digit3') castTowardMouseOrAuto(2);
      else if (e.code === 'KeyD' || e.code === 'KeyF') {
        const aim = this.mouseWorld ?? this.getDefaultAimPoint(0);
        this.engine.castBattleSpell(player, aim.x, aim.z);
      } else if (e.code === 'KeyA') {
        this.engine.triggerPlayerAttack('AUTO');
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (e.code === 'Tab') {
      this.callbacks.onToggleScoreboard(false);
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('blur', this.boundWindowBlur);
    this.world.host.removeEventListener('mousemove', this.boundMouseMove);
    this.world.host.removeEventListener('mousedown', this.boundMouseDown);
    this.world.host.removeEventListener('contextmenu', this.boundContextMenu);
    this.world.setHoveredTarget(null);
    this.world.host.style.cursor = 'default';
  }
}
