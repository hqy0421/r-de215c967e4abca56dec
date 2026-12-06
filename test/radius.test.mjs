import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createWorkshopServer } from "../server.mjs";
import { sampleProject } from "../src/design/samples.mjs";
import { makePlan } from "../src/geometry/plan.mjs";
import {
  DEFAULT_RADII,
  blockReason,
  buildRadiusSection,
  depthBelowCrown,
  inchToMm,
  normalizeRadii,
  radiusAtX,
  scanRadiusCoverage,
} from "../src/geometry/radius.mjs";
import { previewSvg, templateSvg } from "../src/template/svg.mjs";
import { radiusSheetSvg, stationFileSlug } from "../src/template/radius-sheet.mjs";

const close = (actual, expected, precision = 1e-8) => {
  assert.ok(Math.abs(actual - expected) < precision, `${actual} ≠ ${expected}`);
};

const plan = makePlan(sampleProject());

test("radius interpolates linearly along board distance between nut and tail", () => {
  close(radiusAtX(304.8, 406.4, 0, plan.endX), 304.8);
  close(radiusAtX(304.8, 406.4, plan.endX, plan.endX), 406.4);
  close(radiusAtX(304.8, 406.4, plan.endX / 2, plan.endX), 355.6);
  close(radiusAtX(100, 200, 120, 480), 125);
  assert.throws(() => radiusAtX(100, 200, 10, 0), /板尾位置/);
  assert.throws(() => normalizeRadii({ nutRadius: 0, tailRadius: 406.4 }), /琴枕半径/);
  assert.throws(() => normalizeRadii({ nutRadius: 304.8, tailRadius: "abc" }), /板尾半径/);
});

test("crown is zero and arc depth matches the circle formula at string positions", () => {
  close(depthBelowCrown(304.8, 0), 0);
  close(depthBelowCrown(304.8, 304.8), 304.8);
  close(depthBelowCrown(304.8, 17.5), 304.8 - Math.sqrt(304.8 ** 2 - 17.5 ** 2));
  assert.equal(depthBelowCrown(100, 101), null);
  const section = buildRadiusSection(plan, DEFAULT_RADII, 324);
  assert.equal(section.covers, true);
  assert.equal(section.strings.length, 6);
  const first = section.strings[0];
  const expectedY = plan.frets[11].crossings[0].y;
  close(first.y, expectedY);
  close(first.depth, section.radius - Math.sqrt(section.radius ** 2 - first.y ** 2));
  assert.ok(first.depth > 0 && first.depth < 2);
  // 弧顶为零：中心基准点深度严格为 0。
  close(depthBelowCrown(section.radius, 0), 0);
});

test("coverage fails exactly when the radius is shorter than the half board width", () => {
  const tiny = scanRadiusCoverage(plan, { nutRadius: 10, tailRadius: 10 });
  assert.equal(tiny.allCovered, false);
  assert.equal(tiny.firstBad.key, "nut");
  assert.equal(tiny.bad[0].key, "nut");
  assert.ok(tiny.bad.length >= plan.frets.length);
  const nutRow = tiny.stations[0];
  assert.equal(nutRow.halfWidth, plan.nutWidth / 2);
  close(nutRow.deficit, plan.nutWidth / 2 - 10);

  // 琴枕半径够、板尾半径不够：不合格站点是尾部的一段后缀，板尾必在其中。
  const tailOnly = scanRadiusCoverage(plan, { nutRadius: 304.8, tailRadius: 20 });
  assert.equal(tailOnly.stations[0].covers, true);
  assert.equal(tailOnly.bad.at(-1).key, "tail");
  assert.equal(tailOnly.firstBad, tailOnly.bad[0]);
  assert.ok(tailOnly.bad.every((row) => !row.covers));
  const tailStation = tailOnly.stations.at(-1);
  assert.match(blockReason(tailStation, buildRadiusSection(plan, { nutRadius: 304.8, tailRadius: 20 }, plan.endX)),
    /覆盖不住板宽/);
  assert.match(blockReason(tailStation, buildRadiusSection(plan, { nutRadius: 304.8, tailRadius: 20 }, plan.endX)),
    /板尾/);

  // 标准 12″→16″ 对样件全线覆盖。
  const standard = scanRadiusCoverage(plan, DEFAULT_RADII);
  assert.equal(standard.allCovered, true);
  assert.equal(standard.bad.length, 0);
  assert.equal(blockReason(standard.stations[12], buildRadiusSection(plan, DEFAULT_RADII, standard.stations[12].x)), null);
});

test("the standalone section sheet is a physical 1:1 SVG with the exact arc and depth table", () => {
  const stationKey = "fret-12";
  const svg = radiusSheetSvg(plan, DEFAULT_RADII, stationKey, { name: "六弦校样 A" });
  const bounds = svg.match(/width="([\d.]+)mm" height="([\d.]+)mm" viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  assert.ok(bounds, "SVG 应有毫米尺寸与匹配 viewBox");
  assert.equal(bounds[1], bounds[3]);
  assert.equal(bounds[2], bounds[4]);
  assert.match(svg, /<path class="sheet-arc" d="M [\d.]+ [\d.]+ A [\d.]+ [\d.]+ 0 0 1 [\d.]+ [\d.]+"/);
  assert.match(svg, /弧顶 · 深度 0/);
  const section = buildRadiusSection(plan, DEFAULT_RADII, plan.frets[11].x);
  assert.match(svg, new RegExp(`板宽 W = ${section.width.toFixed(2)} mm`));
  for (const wire of section.strings) {
    assert.match(svg, new RegExp(`${wire.depth.toFixed(3)}`));
  }
  assert.match(svg, /50 mm 校对标尺/);
  assert.match(svg, /x1="12"[^>]*x2="62"/);
  assert.match(svg, /六弦校样 A · 第 12 品 · 复合半径截面 1:1/);
  assert.equal(stationFileSlug("fret-12"), "fret-12");
  assert.equal(stationFileSlug("nut"), "nut");
  assert.equal(stationFileSlug("tail"), "tail");
});

test("a uncovered section throws and blocks the gauge sheet with the location named", () => {
  assert.throws(
    () => radiusSheetSvg(plan, { nutRadius: 304.8, tailRadius: 20 }, "tail"),
    /板尾（X=[\d.]+ mm）处半径 R=20\.00 mm 覆盖不住板宽 57\.00 mm/,
  );
  assert.throws(
    () => radiusSheetSvg(plan, { nutRadius: 10, tailRadius: 406.4 }, "nut"),
    /琴枕接触线（X=0\.00 mm）处半径 R=10\.00 mm 覆盖不住板宽 43\.00 mm/,
  );
  assert.throws(() => radiusSheetSvg(plan, DEFAULT_RADII, "fret-99"), /请选择要出纸样的截面站点/);
});

test("the main drawing exposes fret pick targets only in the interactive preview", () => {
  const preview = previewSvg(plan);
  const picks = [...preview.matchAll(/data-radius-fret="(\d+)"/g)].map((match) => Number(match[1]));
  assert.equal(picks.length, plan.frets.length);
  assert.deepEqual(picks, plan.frets.map((fret) => fret.number));
  assert.match(preview, /class="radius-pick"[^>]*role="button"/);
  const sheet = templateSvg(plan);
  assert.doesNotMatch(sheet, /data-radius-fret/);
  assert.equal([...sheet.matchAll(/class="fret-line"/g)].length, plan.frets.length);
});

test("the workshop server serves the new radius modules", async (t) => {
  const server = createWorkshopServer();
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const path of [
    "/src/geometry/radius.mjs",
    "/src/template/radius-sheet.mjs",
    "/src/editor/radius-desk.mjs",
  ]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /javascript/);
    const body = await response.text();
    assert.match(body, /radiusSheetSvg|scanRadiusCoverage|radiusDesk/);
  }
  const page = await fetch(origin + "/");
  assert.match(await page.text(), /data-bench="radius"/);
});

test("inch presets convert to the millimetre radii used by geometry", () => {
  close(inchToMm(12), 304.8);
  close(inchToMm(16), 406.4);
  close(inchToMm(7.25), 184.15);
});
