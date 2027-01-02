/* ================================================================== */
/*  Input. Keyboard, mouse and touch are gathered here and turned      */
/*  into one InputIntent per frame. Nothing else reads raw input: the  */
/*  controller only ever sees intents, so a remote intent can stand    */
/*  in for a local one.                                                */
/* ================================================================== */

import { CAMERA } from '../data/rules';
import type { InputIntent } from '../sim/types';

const STICK_RADIUS = 56;
const TAP_SLOP = 9;
const TAP_MS = 380;
/** Two taps this close in time and place are a double tap. Shorter than the wheel's guard against stray clicks. */
const DOUBLE_MS = 340;
const DOUBLE_SLOP = 36;

interface Pointer {
  id: number;
  role: 'stick' | 'look';
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startedAt: number;
  travelled: number;
}

export interface StickView {
  active: boolean;
  originX: number;
  originY: number;
  x: number;
  y: number;
}

export class Input {
  yaw = 0;
  /** How far the camera has gone round from there to see someone among branches. */
  turned = 0;
  pitch: number = CAMERA.pitch;
  distance: number = CAMERA.distance;
  /** Last pointer position over the canvas, for hover picking. Null on touch. */
  hover: { x: number; y: number } | null = null;
  readonly stick: StickView = { active: false, originX: 0, originY: 0, x: 0, y: 0 };
  /** Called for a click or tap that was not a drag. */
  onPick: (x: number, y: number) => void = () => undefined;
  /** Called for the second of two quick taps in one place. The first has already gone to `onPick`. */
  onDoublePick: (x: number, y: number) => void = () => undefined;
  /** Called when the interact key is pressed. */
  onInteractKey: () => void = () => undefined;
  /** Called when the change-weapon key is pressed. */
  onWeaponKey: () => void = () => undefined;
  /** Called when the torch key is pressed, and when the key that sets a fire with it is. */
  onTorchKey: () => void = () => undefined;
  onFireKey: () => void = () => undefined;
  enabled = true;

  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, Pointer>();
  private lastTap = { x: 0, y: 0, at: -Infinity };
  private pendingTravel: InputIntent['travel'] = null;
  private jumpQueued = false;
  private jumpHoldUntil = 0;
  private sprintLatch = false;
  private pendingAffordance: InputIntent['affordance'] = null;
  private pendingInteract = false;
  private pendingAttack = false;
  private pendingWield: string | null | undefined;
  private pendingAgree = false;
  private pendingWhistle = false;
  /** Thumbs on the Up and Down buttons. */
  private rising = false;
  private sinking = false;
  /** When the player last turned the view themselves (performance.now). */
  lookedAt = -Infinity;

  /** The way the picture faces: what is ahead of the player, and where they aim. */
  get facing(): number {
    return this.yaw + this.turned;
  }

  constructor(private readonly element: HTMLElement) {
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerup', this.onUp);
    element.addEventListener('pointercancel', this.onUp);
    element.addEventListener('pointerleave', () => (this.hover = null));
    element.addEventListener('wheel', this.onWheel, { passive: true });
    element.addEventListener('contextmenu', (event) => event.preventDefault());
    // Stops the browser sending a mouse click after each tap; that click would land on whatever the tap just opened.
    for (const type of ['touchstart', 'touchend'] as const) element.addEventListener(type, (event) => event.preventDefault(), { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /* ---------------------------- Pointers --------------------------- */

  private onDown = (event: PointerEvent): void => {
    const touch = event.pointerType === 'touch';
    const stickFree = ![...this.pointers.values()].some((pointer) => pointer.role === 'stick');
    const role: Pointer['role'] = touch && stickFree && event.clientX < window.innerWidth * 0.45 && event.clientY > window.innerHeight * 0.35 ? 'stick' : 'look';
    this.pointers.set(event.pointerId, { id: event.pointerId, role, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, startedAt: event.timeStamp, travelled: 0 });
    this.element.setPointerCapture(event.pointerId);
    if (role === 'stick') Object.assign(this.stick, { active: true, originX: event.clientX, originY: event.clientY, x: 0, y: 0 });
  };

  private onMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') this.hover = { x: event.clientX, y: event.clientY };
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    const dx = event.clientX - pointer.lastX;
    const dy = event.clientY - pointer.lastY;
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    pointer.travelled += Math.abs(dx) + Math.abs(dy);
    if (pointer.role === 'stick') {
      const sx = (event.clientX - pointer.startX) / STICK_RADIUS;
      const sy = (event.clientY - pointer.startY) / STICK_RADIUS;
      const length = Math.max(1, Math.hypot(sx, sy));
      this.stick.x = sx / length;
      this.stick.y = sy / length;
      return;
    }
    if (pointer.travelled < TAP_SLOP || !this.enabled) return;
    const sensitivity = event.pointerType === 'touch' ? CAMERA.touchSensitivity : CAMERA.mouseSensitivity;
    this.lookedAt = performance.now();
    this.yaw -= dx * sensitivity;
    this.pitch = Math.min(CAMERA.maxPitch, Math.max(CAMERA.minPitch, this.pitch + dy * sensitivity));
  };

  private onUp = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (!pointer) return;
    if (pointer.role === 'stick') Object.assign(this.stick, { active: false, x: 0, y: 0 });
    // Event times, not handler times: a slow frame must not turn a tap into a hold.
    // A quick tap where the stick lives is still a tap on whatever is there.
    const tapped = pointer.travelled < TAP_SLOP && event.timeStamp - pointer.startedAt < TAP_MS;
    if (!tapped || event.type !== 'pointerup') return;
    if (this.isSecondTap(event.clientX, event.clientY, event.timeStamp)) this.onDoublePick(event.clientX, event.clientY);
    else this.onPick(event.clientX, event.clientY);
  };

  /**
   * Notes a tap and says whether it completes a double tap. The wheel opens on the first tap and covers the
   * canvas, so it passes its own taps here too.
   */
  isSecondTap(x: number, y: number, at: number): boolean {
    const { lastTap } = this;
    const second = at - lastTap.at < DOUBLE_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < DOUBLE_SLOP;
    this.lastTap = { x, y, at: second ? -Infinity : at };
    return second;
  }

  private onWheel = (event: WheelEvent): void => {
    this.zoom(event.deltaY * 0.004);
  };

  zoom(delta: number): void {
    this.distance = Math.min(CAMERA.maxDistance, Math.max(CAMERA.minDistance, this.distance * (1 + delta)));
  }

  /* ---------------------------- Keyboard --------------------------- */

  private onKeyDown = (event: KeyboardEvent): void => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
    if (typing) return;
    this.keys.add(event.code);
    if (event.code === 'Space') {
      this.jumpQueued = true;
      event.preventDefault();
    }
    if (event.code === 'KeyE' && !event.repeat) this.onInteractKey();
    if (event.code === 'KeyF' && !event.repeat) this.pendingAttack = true;
    if (event.code === 'KeyR' && !event.repeat) this.onWeaponKey();
    if (event.code === 'KeyT' && !event.repeat) this.onTorchKey();
    if (event.code === 'KeyB' && !event.repeat) this.onFireKey();
    if (event.code === 'KeyV' && !event.repeat) this.pendingWhistle = true;
  };

  private axis(negative: string[], positive: string[]): number {
    const has = (codes: string[]) => codes.some((code) => this.keys.has(code));
    return (has(positive) ? 1 : 0) - (has(negative) ? 1 : 0);
  }

  /* --------------------------- UI buttons -------------------------- */

  /** A tap on the jump button counts as a short hold, so the jump reaches full height. */
  pressJump(): void {
    this.jumpQueued = true;
    this.jumpHoldUntil = performance.now() + 260;
  }

  pressAttack(): void {
    this.pendingAttack = true;
  }

  /** Up or down for as long as it is held, on the eagle. */
  hold(way: 'up' | 'down', on: boolean): void {
    if (way === 'down') this.sinking = on;
    else this.rising = on;
  }

  pressWhistle(): void {
    this.pendingWhistle = true;
  }

  /** Takes a weapon in hand, or puts it away with null. */
  wield(weaponId: string | null): void {
    this.pendingWield = weaponId;
  }

  /** Lets time pass while the other player rests. */
  agree(): void {
    this.pendingAgree = true;
  }

  toggleSprint(): boolean {
    this.sprintLatch = !this.sprintLatch;
    return this.sprintLatch;
  }

  /** Queues an affordance picked on the wheel. */
  chooseAffordance(targetId: string, affordanceId: string, arg?: string): void {
    this.pendingAffordance = { targetId, affordanceId, arg };
  }

  /** Queues going to a place. */
  travelTo(at: { x: number; z: number }): void {
    this.pendingTravel = at;
  }

  /** Queues "do the obvious thing" on the focused target. */
  pressInteract(): void {
    this.pendingInteract = true;
  }

  /* ----------------------------- Intent ---------------------------- */

  /** The intent for this frame. One-shot presses are consumed. */
  buildIntent(focusId: string | null, dt: number): InputIntent {
    const turn = this.axis(['ArrowLeft', 'KeyQ'], ['ArrowRight']);
    if (this.enabled) this.yaw -= turn * 2.2 * dt;
    if (turn !== 0) this.lookedAt = performance.now();
    let x = this.axis(['KeyA'], ['KeyD']);
    let y = this.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    if (x === 0 && y === 0 && this.stick.active) {
      x = this.stick.x;
      y = -this.stick.y;
    }
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    const held = this.keys.has('Space') || this.rising || performance.now() < this.jumpHoldUntil;
    const intent: InputIntent = {
      move: this.enabled ? { x, y } : { x: 0, y: 0 },
      look: { yaw: this.facing, pitch: this.pitch },
      jump: this.enabled && (this.jumpQueued || held),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.sprintLatch,
      interact: this.pendingInteract,
      focus: focusId,
      affordance: this.pendingAffordance,
      travel: this.pendingTravel,
      attack: this.enabled && this.pendingAttack,
    };
    if (this.enabled && (this.sinking || this.keys.has('KeyC'))) intent.sink = true;
    if (this.pendingWield !== undefined) intent.wield = this.pendingWield;
    if (this.pendingAgree) intent.agree = true;
    this.pendingAgree = false;
    if (this.enabled && this.pendingWhistle) intent.whistle = true;
    this.pendingWhistle = false;
    this.pendingAttack = false;
    this.pendingWield = undefined;
    this.jumpQueued = false;
    this.pendingInteract = false;
    this.pendingAffordance = null;
    this.pendingTravel = null;
    return intent;
  }
}
