import * as THREE from 'three';
import type { EffectComposer } from 'postprocessing';
import { clamp } from './math';
import { FORTNITE_PITCH_LIMIT } from './benchmarkMode';
import { endSlide, type MovementHost } from './movement';
import type { QualityGovernor } from './quality';
import type { IslandCsmController } from './world/csm';

// Targeting Sensitivity (ADS): a multiplier on base look speed — Fortnite's
// ADS never changes FOV, it only pulls the camera in (multiplier 0.55 ≈
// the 45–60% band pros run; Fortnite's own default is 50%).
const FORTNITE_TARGETING_SENS = 0.55;
// Sensitivity auto-scales with the FOV ratio (sens × currentFov / baseFov).
const FORTNITE_BASE_FOV = 50.6; // 80° horizontal at 16:9, expressed as vertical FOV

/**
 * Keyboard/mouse/wheel/resize input for the local player: DOM listeners bound
 * once at construction, translating events into host state (keys, yaw/pitch,
 * fire/aim held) and facade actions (reload, weapon slots, doors, map).
 * Weapon slots/FOV sensitivity use the Fortnite constants above.
 */
export interface InputHost extends MovementHost {
  active: boolean;
  paused: boolean;
  adsAmount: number;
  emoteWheelOpen: boolean;
  mapOpen: boolean;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer | null;
  csm: IslandCsmController | null;
  quality: QualityGovernor | null;
  lookSensitivity: number;
  qualityReadout: HTMLElement | null;
  qualityReadoutClock: number;
  onEmoteWheelMove: ((dx: number, dy: number) => void) | null;
  reload(): void;
  selectWeapon(slot: number): void;
  shoot(): void;
  usePotion(): void;
  collectPickup(): void;
  toggleNearestDoor(): boolean;
  setMapOpen(open: boolean): void;
}

export class GameInput {
  constructor(private readonly host: InputHost) {}

  bind() {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('mousemove', this.onMouseMove);
    this.host.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    addEventListener('wheel', this.onWheel, { passive: false });
    addEventListener('mouseup', this.onMouseUp);
    this.host.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  readonly onKeyDown = (e: KeyboardEvent) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
      e.preventDefault();
    if (this.host.paused) return;
    this.host.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyR' && this.host.active) this.host.reload();
    if (e.code === 'F3') {
      if (this.host.qualityReadout) {
        this.host.qualityReadout.remove();
        this.host.qualityReadout = null;
      } else {
        const el = document.createElement('pre');
        el.style.cssText =
          'position:fixed;left:8px;top:8px;margin:0;padding:6px 8px;background:rgba(0,0,0,.6);color:#9f9;font:12px monospace;z-index:9999;pointer-events:none';
        document.body.appendChild(el);
        this.host.qualityReadout = el;
        this.host.qualityReadoutClock = 1;
      }
      e.preventDefault();
    }
    if (e.code === 'Digit1') this.host.selectWeapon(0);
    if (e.code === 'Digit2') this.host.selectWeapon(1);
    if (e.code === 'Digit3') this.host.selectWeapon(2);
    if (e.code === 'Digit4') this.host.selectWeapon(3);
    if (e.code === 'Digit5') this.host.selectWeapon(4);
    if (e.code === 'Space' && this.host.active && this.host.player && this.host.player.grounded) {
      // Jumping cancels a slide and keeps the momentum (Fortnite's slide cancel).
      if (this.host.slideActive) endSlide(this.host);
      this.host.player.velY = 8.8;
      this.host.player.grounded = false;
    }
    if (e.code === 'KeyE' && this.host.active) {
      if (this.host.toggleNearestDoor()) return;
      this.host.collectPickup();
    }
    if (e.code === 'KeyM' && this.host.active) this.host.setMapOpen(!this.host.mapOpen);
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
      if (!this.host.active) return;
      if (this.host.slideActive) {
        // Pressing crouch during a slide springs back to your feet.
        endSlide(this.host);
      } else {
        // Ctrl is resolved on release or after the hold time (see movement.ts):
        // a quick tap toggles crouch, a hold while sprinting starts a slide.
        this.host.crouchHeldTime = 0;
      }
    }
  };
  readonly onKeyUp = (e: KeyboardEvent) => {
    this.host.keys.delete(e.code);
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
      // Released before the hold time: a plain crouch tap.
      if (this.host.crouchHeldTime >= 0) {
        this.host.crouchHeldTime = -1;
        this.host.crouchToggled = !this.host.crouchToggled;
      }
    }
  };
  readonly onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement === this.host.renderer.domElement && this.host.active) {
      if (this.host.emoteWheelOpen) {
        this.host.onEmoteWheelMove?.(e.movementX, e.movementY);
        return;
      }
      // Guard against occasional pointer-lock spike events in Chromium.
      const dx = clamp(e.movementX, -150, 150);
      const dy = clamp(e.movementY, -150, 150);
      // Fortnite model: raw counts → degrees through the 0.5555° yaw table,
      // scaled by the Targeting Sensitivity multiplier while ADS and by the
      // FOV ratio (sens scales with FOV — e.g. the sprint widen). ADS never
      // changes FOV here, so its scale is purely the 0.55 multiplier.
      const fovScale = this.host.camera.fov / FORTNITE_BASE_FOV;
      const sensitivity =
        this.host.lookSensitivity *
        (1 + (FORTNITE_TARGETING_SENS - 1) * this.host.adsAmount) *
        fovScale *
        (Math.PI / 180);
      // Mouse movement describes camera motion, opposite the direction the world moves.
      this.host.yaw -= dx * sensitivity;
      this.host.yaw =
        THREE.MathUtils.euclideanModulo(this.host.yaw + Math.PI, Math.PI * 2) - Math.PI;
      this.host.cameraPitch = clamp(
        this.host.cameraPitch - dy * sensitivity,
        -FORTNITE_PITCH_LIMIT,
        FORTNITE_PITCH_LIMIT,
      );
    }
  };
  readonly onMouseDown = (e: MouseEvent) => {
    if (!this.host.active || this.host.paused || this.host.emoteWheelOpen) return;
    if (e.button === 0) {
      this.host.fireHeld = true;
      if (document.pointerLockElement !== this.host.renderer.domElement) {
        try {
          const promise = this.host.renderer.domElement.requestPointerLock?.({
            unadjustedMovement: true,
          }) as unknown as Promise<void> | undefined;
          promise?.catch?.(() => this.host.renderer.domElement.requestPointerLock?.());
        } catch {
          this.host.renderer.domElement.requestPointerLock?.();
        }
      }
      this.host.shoot();
    }
    if (e.button === 2) {
      if (this.host.weapon === 2) this.host.usePotion();
      else if (this.host.weapon < 2) this.host.aimHeld = true;
    }
  };
  readonly onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.host.fireHeld = false;
    if (e.button === 2) this.host.aimHeld = false;
  };
  readonly onWheel = (e: WheelEvent) => {
    if (!this.host.active || this.host.paused || this.host.emoteWheelOpen || e.deltaY === 0) return;
    e.preventDefault();
    const direction = e.deltaY > 0 ? 1 : -1;
    this.host.selectWeapon((this.host.weapon + direction + 5) % 5);
  };
  readonly onResize = () => {
    this.host.camera.aspect = innerWidth / innerHeight;
    this.host.camera.updateProjectionMatrix();
    this.host.renderer.setSize(innerWidth, innerHeight, false);
    this.host.renderer.setPixelRatio(
      this.host.quality?.pixelRatio ?? Math.min(devicePixelRatio, 1.8),
    );
    this.host.composer?.setSize(innerWidth, innerHeight);
    this.host.csm?.onResize();
  };
}
