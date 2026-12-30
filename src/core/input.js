/* Keyboard + mouse input. Screen coords are mapped to 1280x720 logical canvas space.
 * Just-pressed edges are cleared by NC.Input.endFrame() which main.js calls once per frame.
 * Interactions.update runs BEFORE Player.update; if it consumes KeyE, Player won't also see it. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const Input = NC.Input = {
    keys: Object.create(null),
    pressed: Object.create(null),
    mouse: { screenX: 640, screenY: 360, down: false, pressed: false, rightDown: false, rightPressed: false, wheel: 0, inside: false },
    canvas: null,

    init(canvas) {
      this.canvas = canvas;
      window.addEventListener('keydown', (e) => {
        // Ignore typing in inputs/textareas (none normally exist)
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (!e.repeat) { this.keys[e.code] = true; this.pressed[e.code] = true; }
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].indexOf(e.code) >= 0) e.preventDefault();
      });
      window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
      window.addEventListener('blur', () => this.clear());
      const toLogical = (e) => {
        const r = canvas.getBoundingClientRect();
        const sx = r.width || 1, sy = r.height || 1;
        this.mouse.screenX = ((e.clientX - r.left) / sx) * NC.CFG.VIEW_W;
        this.mouse.screenY = ((e.clientY - r.top) / sy) * NC.CFG.VIEW_H;
        this.mouse.inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      };
      window.addEventListener('mousemove', toLogical);
      window.addEventListener('mousedown', (e) => {
        toLogical(e);
        if (!this.mouse.inside) return;
        if (e.button === 0) { this.mouse.down = true; this.mouse.pressed = true; }
        if (e.button === 2) { this.mouse.rightDown = true; this.mouse.rightPressed = true; }
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) this.mouse.down = false;
        if (e.button === 2) this.mouse.rightDown = false;
      });
      window.addEventListener('contextmenu', (e) => { if (this.mouse.inside) e.preventDefault(); });
      window.addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    },

    clear() {
      for (const k in this.keys) this.keys[k] = false;
      this.mouse.down = false; this.mouse.rightDown = false;
    },
    isDown(code) { return !!this.keys[code]; },
    justPressed(code) { return !!this.pressed[code]; },
    consume(code) { if (this.pressed[code]) { this.pressed[code] = false; return true; } return false; },
    anyDown() { for (const k in this.keys) if (this.keys[k]) return true; return false; },
    consumeClick() { if (this.mouse.pressed) { this.mouse.pressed = false; return true; } return false; },
    endFrame() {
      for (const k in this.pressed) this.pressed[k] = false;
      this.mouse.pressed = false; this.mouse.rightPressed = false; this.mouse.wheel = 0;
    },
    // World-space mouse position using current camera (top-left cam.x, cam.y).
    worldMouse(cam) {
      const c = cam || NC.Camera;
      return { x: this.mouse.screenX + c.x, y: this.mouse.screenY + c.y };
    }
  };
})();
