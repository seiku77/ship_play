import * as THREE from 'three';
import type { App } from '../app';

/** PC の画面で試すための操作。ドラッグで見回し、WASD で歩き、クリックで選ぶ */
export function attachPC(app: App): void {
  const el = app.renderer.domElement;
  const keys = new Set<string>();
  const ndc = new THREE.Vector2();
  const caster = new THREE.Raycaster();
  let down: { x: number; y: number; moved: boolean; used: boolean } | null = null;
  const m = app.mouse;

  const point = (e: PointerEvent) => {
    ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    m.tracked = true;
  };
  el.addEventListener('pointerdown', (e) => {
    point(e);
    el.setPointerCapture(e.pointerId);
    down = { x: e.clientX, y: e.clientY, moved: false, used: false };
    m.closed = true;
  });
  el.addEventListener('pointermove', (e) => {
    point(e);
    if (!down) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (Math.hypot(dx, dy) > 5) down.moved = true;
    if (app.isGrabbing(m)) down.used = true;
    else if (down.moved && !down.used) {
      app.look(dx * 0.0032, dy * 0.0032, true);
      down.x = e.clientX;
      down.y = e.clientY;
    }
  });
  let click = false;
  const up = () => {
    if (down && !down.moved && !app.isGrabbing(m)) click = true;
    down = null;
    m.closed = m.pinching = false;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  addEventListener('keydown', (e) => {
    if (e.code === 'Tab' || e.code === 'KeyM') {
      e.preventDefault();
      app.togglePanelPC();
    }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  app.onFrame = (dt) => {
    if (app.renderer.xr.isPresenting) {
      m.tracked = false;
      return;
    }
    const k = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0);
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    const r = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    if (f || r) app.walk(f, r, dt);
    app.camera.updateMatrixWorld();
    caster.setFromCamera(ndc, app.camera);
    m.rayOrigin.copy(caster.ray.origin);
    m.rayDir.copy(caster.ray.direction);
    if (app.isGrabbing(m)) for (const g of app.heldBy(m)) g.project(caster.ray, m.grip);
    const onPanel = app.panel.ray(caster.ray, click);
    if (onPanel === null) {
      app.panel.clearHover();
      if (!app.isGrabbing(m)) app.mouseAim(click);
    }
    click = false;
  };
}
