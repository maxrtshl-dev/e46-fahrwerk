import { describe, expect, it } from "vitest";
import { Orbit, turn, type Window } from "./orbit";

const phone: Window = { width: 393, height: 852, insets: { top: 60, right: 0, bottom: 420, left: 0 } };

describe("Orbit", () => {
  it("dreht auf dem kürzesten Weg", () => {
    expect(turn(170, -170)).toBe(20);
    expect(turn(-170, 170)).toBe(-20);
    expect(turn(0, 90)).toBe(90);
  });

  it("Wischen nach rechts schiebt die nahe Fläche nach rechts: Azimut sinkt", () => {
    const o = new Orbit({ az: -90, el: 8, zoom: 1 });
    o.grab();
    o.drag(100, 0, 16, 393);
    expect(o.pose.az).toBeLessThan(-90);
    o.drag(0, 60, 16, 393);
    expect(o.pose.el).toBeGreaterThan(8);
  });

  it("läuft nach dem Loslassen aus und bleibt dann stehen", () => {
    const o = new Orbit({ az: -40, el: 10, zoom: 1 });
    o.grab();
    for (let i = 0; i < 6; i++) o.drag(12, 0, 16, 393);
    const a = o.pose.az;
    o.release();
    let t = 1000;
    let n = 0;
    while (o.step((t += 16)) && n < 1000) n++;
    expect(o.pose.az).toBeLessThan(a - 5);
    expect(n).toBeGreaterThan(10);
    expect(n).toBeLessThan(200);
    expect(o.moving).toBe(false);
  });

  it("ohne Schwung, wenn der Finger vorher ruht", () => {
    const o = new Orbit({ az: -40, el: 10, zoom: 1 });
    o.grab();
    o.drag(30, 0, 16, 393);
    const a = o.pose.az;
    o.release(200);
    expect(o.step(5000)).toBe(false);
    expect(o.pose.az).toBe(a);
  });

  it("bleibt über dem Boden", () => {
    const o = new Orbit({ az: -40, el: 10, zoom: 1 });
    o.grab();
    o.drag(0, -5000, 16, 393);
    expect(o.pose.el).toBeGreaterThan(0);
    o.drag(0, 9000, 16, 393);
    expect(o.pose.el).toBeLessThan(80);
  });

  it("Fahrt endet genau an der Ansicht, Rad kommt näher als das ganze Auto", () => {
    const o = new Orbit({ az: -40, el: 10, zoom: 1 });
    const whole = o.view(phone).distance;
    o.go("front", { az: -78, el: 6, zoom: 1 }, 0, 800, 0);
    let t = 0;
    while (o.step((t += 16)));
    expect(o.pose.az).toBeCloseTo(-78, 6);
    const v = o.view(phone);
    expect(v.distance).toBeLessThan(whole * 0.6);
    expect(v.target[0]).toBeCloseTo(0, 6);
    expect(v.target[1]).toBeLessThan(-600);
  });

  it("von hinten rechts sitzt das Ziel rechts, von links links", () => {
    const o = new Orbit({ az: -100, el: 6, zoom: 1 });
    o.go("rear", {}, 0, 0, -2725);
    o.step(10);
    expect(o.view(phone).target[1]).toBeLessThan(0);
    o.pose.az = 100;
    expect(o.view(phone).target[1]).toBeGreaterThan(0);
  });

  it("ganzer Wagen passt rundum in die freie Fläche", () => {
    const o = new Orbit({ az: 0, el: 10, zoom: 1 });
    for (let az = 0; az < 360; az += 15) {
      o.pose.az = az;
      const v = o.view(phone);
      expect(v.distance).toBeGreaterThan(3000);
      expect(v.distance).toBeLessThan(40000);
      // Mitte der freien Fläche liegt über der Bildmitte
      expect(v.shift[1]).toBeGreaterThan(0.15);
    }
  });
});
