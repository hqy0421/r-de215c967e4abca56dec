// 复合半径指板：琴枕半径 -> 板尾半径，沿板轴 X 线性过渡。
// 所有长度均为毫米；半径输入同样使用毫米（英制半径由界面快捷换算）。
import { stationList } from "./sections.mjs";
import { stringY } from "./plan.mjs";

export const MM_PER_INCH = 25.4;
export const RADIUS_MIN = 1;
export const RADIUS_MAX = 5000;

// 车间常用的复合半径对（英寸标注，内部统一换算为 mm）。
export const RADIUS_PRESETS = [
  { id: "custom", label: "手动填写", nutRadius: null, tailRadius: null },
  { id: "v725", label: "7.25″ 单半径", nutInch: 7.25, tailInch: 7.25 },
  { id: "v95", label: "9.5″ 单半径", nutInch: 9.5, tailInch: 9.5 },
  { id: "p10-12", label: "10″ → 12″", nutInch: 10, tailInch: 12 },
  { id: "p12-16", label: "12″ → 16″ 复合", nutInch: 12, tailInch: 16 },
  { id: "p14-16", label: "14″ → 16″", nutInch: 14, tailInch: 16 },
  { id: "p12-20", label: "12″ → 20″", nutInch: 12, tailInch: 20 },
  { id: "p16-20", label: "16″ → 20″", nutInch: 16, tailInch: 20 },
];

export const DEFAULT_RADII = { nutRadius: 12 * MM_PER_INCH, tailRadius: 16 * MM_PER_INCH };

export function inchToMm(inch) {
  return inch * MM_PER_INCH;
}

export function mmToInch(mm) {
  return mm / MM_PER_INCH;
}

function fail(message) {
  throw new Error(message);
}

// 校验并归一化一对端点半径。
export function normalizeRadii(input) {
  const nutRadius = Number(input?.nutRadius);
  const tailRadius = Number(input?.tailRadius);
  if (!Number.isFinite(nutRadius) || nutRadius < RADIUS_MIN || nutRadius > RADIUS_MAX) {
    fail(`琴枕半径应在 ${RADIUS_MIN} 至 ${RADIUS_MAX} mm 之间。`);
  }
  if (!Number.isFinite(tailRadius) || tailRadius < RADIUS_MIN || tailRadius > RADIUS_MAX) {
    fail(`板尾半径应在 ${RADIUS_MIN} 至 ${RADIUS_MAX} mm 之间。`);
  }
  return { nutRadius, tailRadius };
}

// 沿板距离线性过渡：X=0 为琴枕接触线，X=endX 为板尾。
export function radiusAtX(nutRadius, tailRadius, x, endX) {
  if (![nutRadius, tailRadius, x, endX].every(Number.isFinite)) {
    fail("半径过渡需要有限的半径与板长。");
  }
  if (endX <= 0) fail("板尾位置必须大于琴枕接触线。");
  const fraction = Math.min(1, Math.max(0, x / endX));
  return nutRadius + (tailRadius - nutRadius) * fraction;
}

// 板面在 X 处的宽度（与 makePlan / boundsAt 同一梯形约定）。
export function widthAtX(plan, x) {
  if (!Number.isFinite(x) || x < 0 || x > plan.endX) {
    fail("截面需要落在指板内。");
  }
  return plan.nutWidth + (plan.endWidth - plan.nutWidth) * (x / plan.endX);
}

// 圆弧上横向坐标 y 处相对弧顶（y=0，深度记 0）的下凹深度。
// 若 |y| 超过半径，该圆弧在几何上不存在，返回 null。
export function depthBelowCrown(radius, y) {
  if (!Number.isFinite(radius) || radius <= 0) fail("半径必须为正数。");
  if (!Number.isFinite(y)) fail("横向位置必须是数字。");
  const lateral = Math.abs(y);
  if (lateral > radius + 1e-9) return null;
  return radius - Math.sqrt(Math.max(0, radius * radius - y * y));
}

// 半径 R 的圆弧能否覆盖宽度 width（弦宽 = 2 × 半宽）。
// 必要条件是 R >= width/2，否则圆的直径都短于板宽。
export function coverageAt(radius, width) {
  if (!Number.isFinite(radius) || radius <= 0) fail("半径必须为正数。");
  if (!Number.isFinite(width) || width <= 0) fail("板宽必须为正数。");
  const halfWidth = width / 2;
  const margin = radius - halfWidth;
  return {
    width,
    halfWidth,
    radius,
    margin,
    covers: margin >= -1e-7,
    deficit: Math.max(0, halfWidth - radius),
    sagitta: radius - Math.sqrt(Math.max(0, radius * radius - halfWidth * halfWidth)),
  };
}

export function stationTitle(key) {
  if (key === "nut") return "琴枕接触线";
  if (key === "tail") return "板尾";
  if (key?.startsWith("fret-")) return `第 ${Number(key.slice(5))} 品`;
  return String(key);
}

// 给人看的位置描述：名称 + 沿板 X。
export function locationText(station) {
  const title = station.title ?? stationTitle(station.key);
  return `${title}（X=${Number(station.x).toFixed(2)} mm）`;
}

// 计算某个沿板位置的完整半径截面：半径、覆盖判定、板边矢高、各弦实际深度。
export function buildRadiusSection(plan, radii, x) {
  const pair = normalizeRadii(radii);
  const width = widthAtX(plan, x);
  const radius = radiusAtX(pair.nutRadius, pair.tailRadius, x, plan.endX);
  const coverage = coverageAt(radius, width);
  const strings = plan.strings.map((string) => {
    const y = stringY(string, x);
    const depth = depthBelowCrown(radius, y);
    return {
      id: string.id,
      number: string.number,
      y,
      gauge: string.gauge,
      depth,
      reachable: depth !== null,
    };
  });
  return {
    x,
    pair,
    width,
    halfWidth: coverage.halfWidth,
    radius,
    margin: coverage.margin,
    covers: coverage.covers,
    deficit: coverage.deficit,
    sagitta: coverage.sagitta,
    strings,
  };
}

// 扫描琴枕、每一品、板尾全部站点，找出半径覆盖不住板宽的位置。
export function scanRadiusCoverage(plan, radii) {
  const pair = normalizeRadii(radii);
  const stations = stationList(plan).map((station) => {
    const section = buildRadiusSection(plan, pair, station.x);
    return {
      key: station.key,
      title: station.title,
      x: station.x,
      width: section.width,
      halfWidth: section.halfWidth,
      radius: section.radius,
      margin: section.margin,
      covers: section.covers,
      deficit: section.deficit,
      sagitta: section.sagitta,
    };
  });
  const bad = stations.filter((row) => !row.covers);
  const worst = bad.reduce((pick, row) => (!pick || row.deficit > pick.deficit ? row : pick), null);
  return {
    pair,
    stations,
    bad,
    firstBad: bad[0] ?? null,
    worst,
    allCovered: bad.length === 0,
  };
}

// 选中站点的阻止出图原因；合格时返回 null。
export function blockReason(station, section) {
  if (!section.covers) {
    return `${locationText(station)}处半径 R=${section.radius.toFixed(2)} mm 覆盖不住板宽 ${section.width.toFixed(2)} mm（半宽 ${section.halfWidth.toFixed(2)} mm，半径差 ${section.deficit.toFixed(2)} mm），圆弧到不了板边，不能输出该截面量规纸样。`;
  }
  const unreachable = section.strings.filter((row) => !row.reachable);
  if (unreachable.length) {
    const names = unreachable.map((row) => `第 ${row.number} 弦`).join("、");
    return `${names}的横向位置已超出该截面圆弧半径，不能按此半径出量规纸样。`;
  }
  return null;
}
