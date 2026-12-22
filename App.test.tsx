import { expect, open, test } from "nsh/test";

test("native event stream delivers a burst and parks without polling", async () => {
  const app = await open("./App.tsx", { width: 960, height: 640 });
  await app.waitFor("Idle: 0 polls, 0 wakes", { timeout: 10000 });
  expect(app.texts("event-count")).toContain("50 / 50");
  expect(app.texts("titlebar")).toContain("OpenCardNative Shell");
  const timing = app.texts("event-latency").join(" ");
  const p50 = Number(timing.match(/p50 ([\d.]+) ms/)?.[1]);
  const p95 = Number(timing.match(/p95 ([\d.]+) ms/)?.[1]);
  expect(Number.isFinite(p50)).toBe(true);
  expect(Number.isFinite(p95)).toBe(true);
  expect(p50).toBeLessThan(100);
  expect(p95).toBeLessThan(100);
  try {
    const info = app.texts("backdrop-info")[0] ?? "";
    if (info !== "Native headless host") {
      expect(info).toContain("Backdrop 4");
      expect(info).toContain("DXC verified");
    }
    const screenshot = await app.screenshot("artifacts/wave0-boot.png");
    expect(screenshot.length).toBeGreaterThan(6000);
  } catch (error) {
    if (!String(error).includes("a screenshot needs a real platform")) throw error;
  }
});
