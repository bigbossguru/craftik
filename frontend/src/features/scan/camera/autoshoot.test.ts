import { describe, expect, it } from "vitest";

import { createAutoShoot, type Frame } from "./autoshoot";

const sheet: Frame = {
  corners: [
    [0.2, 0.15],
    [0.8, 0.15],
    [0.8, 0.85],
    [0.2, 0.85],
  ],
  sharpness: 200,
  brightness: 150,
};

function shift(frame: Frame, d: number): Frame {
  return { ...frame, corners: frame.corners!.map(([x, y]) => [x + d, y]) as Frame["corners"] };
}

describe("autoshoot", () => {
  it("shoots once after the sheet holds still for 0.7 s, and not again for the same sheet", () => {
    const auto = createAutoShoot();
    const shots = [0, 200, 400, 600, 800, 1000, 1200].map((t) => auto.update(sheet, t).shoot);
    expect(shots).toEqual([false, false, false, false, true, false, false]);
  });

  it("asks to hold still while the sheet jitters", () => {
    const auto = createAutoShoot();
    let last = auto.update(sheet, 0);
    for (let t = 100; t <= 1500; t += 100) last = auto.update(shift(sheet, t % 200 ? 0.04 : 0), t);
    expect(last).toEqual({ shoot: false, hint: "Держите ровно" });
  });

  it("shoots an ID card that takes less of the frame than a sheet must", () => {
    const card: Frame = { ...sheet, corners: [[0.3, 0.35], [0.7, 0.35], [0.7, 0.75], [0.3, 0.75]] };
    const shoots = (auto: ReturnType<typeof createAutoShoot>) => [0, 800].map((t) => auto.update(card, t).shoot);
    expect(shoots(createAutoShoot())).toEqual([false, false]);
    expect(shoots(createAutoShoot("id_card"))).toEqual([false, true]);
  });

  it.each<[string, Frame]>([
    ["Мало света", { ...sheet, brightness: 30 }],
    [
      "Поднесите ближе",
      {
        ...sheet,
        corners: [
          [0.4, 0.4],
          [0.6, 0.4],
          [0.6, 0.6],
          [0.4, 0.6],
        ],
      },
    ],
    [
      "Лист не целиком в кадре",
      {
        ...sheet,
        corners: [
          [0, 0.1],
          [0.8, 0.1],
          [0.8, 0.9],
          [0, 0.9],
        ],
      },
    ],
  ])("never shoots and says «%s»", (hint, frame) => {
    const auto = createAutoShoot();
    let last = auto.update(frame, 0);
    for (let t = 100; t <= 2000; t += 100) last = auto.update(frame, t);
    expect(last).toEqual({ shoot: false, hint });
  });
});
