import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Vec3 } from "playcanvas";
import { OrbitControls } from "../src/lib/viewer/playcanvas/orbit-controls.ts";

/** A camera that records where it was put, and an element that accepts listeners. */
function rig() {
  const pos = { x: 0, y: 0, z: 0 };
  const camera = {
    setPosition(x: number, y: number, z: number) { Object.assign(pos, { x, y, z }); },
    lookAt() {},
  };
  const element = { addEventListener() {}, removeEventListener() {}, setPointerCapture() {} };
  const controls = new OrbitControls(camera as never, element as never, () => {});
  controls.frame(new Vec3(0, 0, 0), 1, { yawDeg: 26, pitchDeg: 16, distanceFactor: 2 });
  /** Yaw (deg, 0 = camera on +Z) and pitch of the camera around the origin. */
  const pose = () => {
    const flat = Math.hypot(pos.x, pos.z);
    return {
      yaw: (Math.atan2(pos.x, pos.z) * 180) / Math.PI,
      pitch: (Math.atan2(pos.y, flat) * 180) / Math.PI,
      distance: Math.hypot(flat, pos.y),
    };
  };
  const settle = () => { for (let i = 0; i < 400; i++) controls.update(1 / 60); };
  return { controls, pose, settle };
}

const near = (a: number, b: number, eps = 0.5) => Math.abs(a - b) < eps;

describe("orbit controls: named views and the 360° orbit", () => {
  it("opens on the asset's framing", () => {
    const { pose } = rig();
    const p = pose();
    assert.ok(near(p.yaw, 26) && near(p.pitch, 16) && near(p.distance, 2, 0.01), JSON.stringify(p));
  });

  it("turns to Front, Side, Rear and Above and returns to the opening distance", () => {
    const { controls, pose, settle } = rig();
    controls.zoomBy(0.5);
    settle();
    for (const [yaw, pitch] of [[0, 10], [90, 10], [180, 10], [35, 60]] as const) {
      controls.setView(yaw, pitch);
      settle();
      const p = pose();
      const dy = ((p.yaw - yaw) % 360 + 540) % 360 - 180;
      assert.ok(near(dy, 0) && near(p.pitch, pitch) && near(p.distance, 2, 0.01), `${yaw}/${pitch}: ${JSON.stringify(p)}`);
    }
  });

  it("clamps a view's pitch to the orbit limits", () => {
    const { controls, pose, settle } = rig();
    controls.setView(0, 89);
    settle();
    assert.ok(pose().pitch <= 80.5, String(pose().pitch));
  });

  it("orbits continuously when the 360° orbit is on, and not under reduced motion", () => {
    const a = rig();
    a.controls.setMotion(true, false);
    const before = a.pose().yaw;
    for (let i = 0; i < 60; i++) a.controls.update(1 / 60);
    assert.ok(!near(a.pose().yaw, before, 2), "turns with motion allowed");
    assert.equal(a.controls.isMoving, true);

    const b = rig();
    b.controls.setMotion(true, true);
    const still = b.pose().yaw;
    for (let i = 0; i < 60; i++) b.controls.update(1 / 60);
    assert.ok(near(b.pose().yaw, still, 0.01), "reduced motion: no auto-rotation");
  });

  it("under reduced motion, a named view is reached in one step rather than eased", () => {
    const { controls, pose } = rig();
    controls.setMotion(false, true);
    controls.setView(180, 10);
    controls.update(1 / 60);
    const p = pose();
    assert.ok(near(Math.abs(p.yaw), 180) && near(p.pitch, 10), JSON.stringify(p));
  });

  it("resets to the opening pose after a view change", () => {
    const { controls, pose, settle } = rig();
    controls.setView(180, 40);
    settle();
    controls.reset();
    settle();
    const p = pose();
    assert.ok(near(p.yaw, 26) && near(p.pitch, 16), JSON.stringify(p));
  });
});

/** A rig framed on a box, with a real-sized element, as the model viewer frames a building. */
function boxRig(halfExtents = new Vec3(5.8, 1.9, 3.2)) {
  const pos = { x: 0, y: 0, z: 0 };
  const cameraComponent = { fov: 40, nearClip: 0.05, farClip: 200 };
  const camera = {
    camera: cameraComponent,
    setPosition(x: number, y: number, z: number) { Object.assign(pos, { x, y, z }); },
    lookAt() {},
  };
  const element = {
    clientWidth: 800,
    clientHeight: 600,
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  const controls = new OrbitControls(camera as never, element as never, () => {});
  const radius = halfExtents.length();
  controls.frame(new Vec3(0, 0, 0), radius, { yawDeg: 0, pitchDeg: 10, distanceFactor: 2.2 }, { center: new Vec3(0, 0, 0), halfExtents });
  const settle = () => { for (let i = 0; i < 600; i++) controls.update(1 / 60); };
  const inside = () => Math.abs(pos.x) < halfExtents.x && Math.abs(pos.y) < halfExtents.y && Math.abs(pos.z) < halfExtents.z;
  return { controls, pos, settle, inside, radius, cameraComponent, halfExtents };
}

describe("orbit controls: a building can be inspected close up", () => {
  it("with the content's box, zooms far closer than the old 0.6 × radius limit, and stops at the surface", () => {
    const { controls, pos, settle, inside, radius } = boxRig();
    for (let i = 0; i < 60; i++) controls.zoomBy(0.7);
    settle();
    const distance = Math.hypot(pos.x, pos.y, pos.z);
    assert.ok(distance < 0.6 * radius, `closer than before: ${distance} vs ${0.6 * radius}`);
    assert.equal(inside(), false, `never inside the box: ${JSON.stringify(pos)}`);
    // Facing the long side (yaw 0 looks at +Z), the camera stops just outside z = 3.2.
    assert.ok(pos.z > 3.2 && pos.z < 3.2 + 0.05 * radius, String(pos.z));
  });

  it("does not let the camera into the box from the end either, where the old limit did", () => {
    const { controls, pos, settle, inside } = boxRig();
    controls.setView(90, 10);
    settle();
    for (let i = 0; i < 60; i++) controls.zoomBy(0.7);
    settle();
    assert.equal(inside(), false, JSON.stringify(pos));
    assert.ok(pos.x > 5.8, String(pos.x));
  });

  it("brings the near clip plane in as the camera approaches, so nothing close is cut away", () => {
    const { controls, settle, cameraComponent } = boxRig();
    const far = cameraComponent.nearClip;
    for (let i = 0; i < 60; i++) controls.zoomBy(0.7);
    settle();
    assert.ok(cameraComponent.nearClip < far / 5, `${cameraComponent.nearClip} vs ${far}`);
    assert.ok(cameraComponent.farClip > controls.state.distance, "the far plane still covers the content");
  });

  it("pans the orbit centre across the screen and keeps it near the content", () => {
    const { controls, settle } = boxRig();
    controls.panBy(-200, 0);
    settle();
    const [x] = controls.state.target;
    assert.ok(x > 1, `dragging left moves the centre right (+X at yaw 0): ${x}`);
    for (let i = 0; i < 50; i++) controls.panBy(-400, 0);
    settle();
    assert.ok(controls.state.target[0] <= 5.8 + 0.5 * Math.hypot(5.8, 1.9, 3.2) + 1e-6, "clamped near the box");
  });

  it("zooms towards the point under the pointer, not the middle of the model", () => {
    const a = boxRig();
    a.controls.zoomBy(0.5);
    a.settle();
    assert.ok(Math.abs(a.controls.state.target[0]) < 1e-6, "the buttons zoom on the centre");

    const b = boxRig();
    // A wheel step over the right-hand side of the view (x = 700 of 800).
    (b.controls as unknown as { zoom(f: number, at: { x: number; y: number }): void }).zoom(0.5, { x: 700, y: 300 });
    b.settle();
    assert.ok(b.controls.state.target[0] > 1, `the centre moved towards the pointer: ${b.controls.state.target[0]}`);
  });

  it("focuses on a point and returns home on reset", () => {
    const { controls, settle } = boxRig();
    controls.focus(new Vec3(0, 1.2, 0), 9);
    settle();
    assert.ok(Math.abs(controls.state.target[1] - 1.2) < 1e-3);
    assert.ok(Math.abs(controls.state.distance - 9) < 1e-3);
    controls.reset();
    settle();
    assert.ok(Math.abs(controls.state.target[1]) < 1e-3);
  });
});

describe("rayBoxExit", () => {
  it("finds where a ray leaves a box, and nothing for a box behind it", async () => {
    const { rayBoxExit } = await import("../src/lib/viewer/playcanvas/orbit-controls.ts");
    assert.equal(rayBoxExit([0, 0, 0], [0, 0, 1], [-1, -1, -1], [1, 1, 1]), 1);
    assert.equal(rayBoxExit([0, 0, -5], [0, 0, 1], [-1, -1, -1], [1, 1, 1]), 6);
    assert.equal(rayBoxExit([0, 0, 5], [0, 0, 1], [-1, -1, -1], [1, 1, 1]), null);
    assert.equal(rayBoxExit([0, 5, 0], [0, 0, 1], [-1, -1, -1], [1, 1, 1]), null);
  });
});
