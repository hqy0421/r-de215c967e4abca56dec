import {
  DEFAULT_RADII,
  RADIUS_PRESETS,
  blockReason,
  buildRadiusSection,
  depthBelowCrown,
  inchToMm,
  locationText,
  mmToInch,
  normalizeRadii,
  scanRadiusCoverage,
} from "../geometry/radius.mjs";
import { stationList } from "../geometry/sections.mjs";
import { radiusSheetSvg, stationFileSlug } from "../template/radius-sheet.mjs";
import {
  button,
  download as downloadFile,
  input,
  label,
  node,
  notify,
  panel,
  select,
  stat,
  table,
} from "./widgets.mjs";

const svgNs = "http://www.w3.org/2000/svg";
const storageKey = "stringbed.radius.v1";

function svgMark(tag, attrs = {}, content) {
  const item = document.createElementNS(svgNs, tag);
  for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
  if (content !== undefined) item.textContent = content;
  return item;
}

function loadSavedRadii() {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) return normalizeRadii(JSON.parse(raw));
  } catch {
    // 暂存不可用或内容损坏时回落到默认 12″→16″。
  }
  return { ...DEFAULT_RADII };
}

function saveRadii(pair) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(pair));
  } catch {
    // 隐私模式等场景下静默：本次会话仍可使用。
  }
}

// 屏幕用的放大截面示意图（精确纸样由 radiusSheetSvg 以真实 1∶1 输出）。
function sectionDiagram(section) {
  const width = 780;
  const height = 300;
  const left = 58;
  const right = 742;
  const crownY = 54;
  const dimY = 264;
  const scaleX = (right - left) / section.width;
  const centerX = (left + right) / 2;
  // 竖向比例自适应，保证深弧也能完整入图；放大倍数如实标注。
  const scaleY = Math.min(scaleX * 8, 120 / Math.max(section.sagitta, 1e-6));
  const exaggeration = scaleY / scaleX;
  const xOf = (y) => centerX + y * scaleX;
  const yOf = (depth) => crownY + depth * scaleY;

  const svg = svgMark("svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": "复合半径截面示意图，弧顶深度为零，竖向比例经放大",
  });
  svg.append(svgMark("text", { x: left, y: 19, "font-size": 12, fill: "#4f6860" },
    `屏幕示意：横向按 mm 等比，竖向显示 ×${exaggeration.toFixed(2)}；下载纸样始终为真实 1∶1`));
  svg.append(svgMark("text", { x: right, y: 19, "font-size": 12.5, fill: "#14352a", "text-anchor": "end", "font-weight": 700 },
    `本截面 R = ${section.radius.toFixed(2)} mm（${mmToInch(section.radius).toFixed(2)}″）`));

  svg.append(svgMark("line", {
    x1: centerX, y1: crownY - 12, x2: centerX, y2: yOf(section.sagitta) + 12,
    stroke: "#b1bcb7", "stroke-width": 1.2, "stroke-dasharray": "5 4",
  }));
  svg.append(svgMark("text", {
    x: centerX, y: crownY - 16, "font-size": 13, "text-anchor": "middle",
    fill: "#285b49", "font-weight": 700,
  }, "弧顶 · 深度 0"));

  const steps = 180;
  let pathData = "";
  for (let index = 0; index <= steps; index++) {
    const y = -section.halfWidth + section.width * index / steps;
    const depth = depthBelowCrown(section.radius, y) ?? 0;
    pathData += `${index === 0 ? "M" : "L"} ${xOf(y).toFixed(2)} ${yOf(depth).toFixed(2)} `;
  }
  svg.append(svgMark("path", { d: pathData, fill: "none", stroke: "#14352a", "stroke-width": 3, "stroke-linecap": "round" }));

  for (const edgeY of [-section.halfWidth, section.halfWidth]) {
    const px = xOf(edgeY);
    const py = yOf(section.sagitta);
    svg.append(svgMark("circle", { cx: px, cy: py, r: 4.2, fill: "#162422" }));
    svg.append(svgMark("text", { x: px, y: py + 18, "font-size": 11, "text-anchor": "middle", fill: "#4f6860" }, "板边"));
    svg.append(svgMark("line", { x1: px, y1: py + 5, x2: px, y2: dimY - 4, stroke: "#b6c7bb", "stroke-width": 1 }));
  }

  for (const wire of section.strings) {
    const px = xOf(wire.y);
    const py = yOf(wire.depth ?? 0);
    const dot = svgMark("circle", { cx: px, cy: py, r: 5.6, fill: "#285f4e", stroke: "#ffffff", "stroke-width": 1.6 });
    dot.append(svgMark("title", {},
      `第 ${wire.number} 弦：横向 Y=${wire.y.toFixed(3)} mm，弧顶下深度 ${wire.depth === null ? "圆弧不可达" : wire.depth.toFixed(3) + " mm"}`));
    svg.append(dot);
    svg.append(svgMark("text", {
      x: px, y: py + 4, "font-size": 10.5, "text-anchor": "middle", fill: "#ffffff", "font-weight": 700,
    }, String(wire.number)));
    svg.append(svgMark("text", {
      x: px, y: py + 21, "font-size": 11, "text-anchor": "middle", fill: "#8a3d1c",
      stroke: "#eaf0e7", "stroke-width": 3.2, "paint-order": "stroke",
    }, wire.depth === null ? "不可达" : wire.depth.toFixed(3)));
  }

  svg.append(svgMark("line", { x1: xOf(-section.halfWidth), y1: dimY, x2: xOf(section.halfWidth), y2: dimY, stroke: "#162422", "stroke-width": 1.4 }));
  for (const edgeY of [-section.halfWidth, section.halfWidth]) {
    const px = xOf(edgeY);
    svg.append(svgMark("line", { x1: px - 6, y1: dimY - 6, x2: px + 6, y2: dimY + 6, stroke: "#162422", "stroke-width": 1.4 }));
  }
  svg.append(svgMark("text", {
    x: centerX, y: dimY - 9, "font-size": 13, "text-anchor": "middle", fill: "#14352a", "font-weight": 700,
  }, `板宽 W = ${section.width.toFixed(2)} mm`));
  return svg;
}

function coverageAlert(scan, stationSelect, refresh) {
  const card = node("div", null, { class: "radius-alert", role: "alert" });
  card.append(node("strong",
    `半径覆盖不住板宽：沿板 ${scan.bad.length} 个站点需要改半径或收窄板宽`));
  const first = scan.firstBad;
  card.append(node("p",
    `最早位置：${locationText(first)}。该处 R=${first.radius.toFixed(2)} mm，半板宽 ${first.halfWidth.toFixed(2)} mm，` +
    `半径短 ${first.deficit.toFixed(2)} mm，圆弧到不了板边。下面每个位置的量规输出都会被阻止。`));
  const list = node("ul", null, { class: "radius-bad-list" });
  for (const row of scan.bad) {
    const item = node("li");
    item.append(button(`前往 ${row.title}（X=${row.x.toFixed(1)} mm）`, () => {
      stationSelect.value = row.key;
      refresh();
    }));
    item.append(node("span",
      ` R=${row.radius.toFixed(1)} mm · 半宽 ${row.halfWidth.toFixed(1)} mm · 缺口 ${row.deficit.toFixed(1)} mm`));
    list.append(item);
  }
  card.append(list);
  return card;
}

export function radiusDesk(dialog, plan, options = {}, go) {
  const stations = stationList(plan);
  const initialKey = stations.some((item) => item.key === options.stationKey)
    ? options.stationKey : "fret-12";
  const saved = loadSavedRadii();

  const nutInput = input("number", saved.nutRadius.toFixed(1), {
    id: "rb-nut-radius", min: "1", max: "5000", step: "0.1", inputmode: "decimal",
    "aria-label": "琴枕半径，单位毫米",
  });
  const tailInput = input("number", saved.tailRadius.toFixed(1), {
    id: "rb-tail-radius", min: "1", max: "5000", step: "0.1", inputmode: "decimal",
    "aria-label": "板尾半径，单位毫米",
  });
  const preset = select(RADIUS_PRESETS.map((item) => [item.id, item.label]), "custom");
  const stationSelect = select(stations.map((item) => [item.key, item.title]), initialKey);

  const status = node("p", null, { role: "status" });
  const alertSlot = node("div");
  const stats = node("div", null, { class: "bench-stats" });
  const diagramSlot = node("div", null, { class: "bench-geometry radius-diagram" });
  const tableSlot = node("div");
  const sheetSlot = node("div", null, { class: "radius-sheet-preview" });

  const exportButton = button("下载该截面 1∶1 纸样 SVG", () => exportSheet(), "primary");
  const printButton = button("打开打印纸样", () => printSheet());
  exportButton.disabled = true;
  printButton.disabled = true;

  const controls = node("div", null, { class: "bench-controls radius-controls" });
  controls.append(
    label("琴枕半径 mm", nutInput),
    label("板尾半径 mm", tailInput),
    label("常用半径对（英寸标注）", preset),
    label("放样站点 / 选品位", stationSelect),
    exportButton,
    printButton,
  );

  panel(dialog, "复合半径截面 · 张量规",
    "填写琴枕与板尾两个半径，中间按沿板距离线性过渡；在放样图上点品位或用站点下拉选截面。深度以弧顶为 0，逐弦给出实际位置深度，并可单独导出该截面的 1∶1 纸样量规。");
  dialog.append(controls, status, alertSlot, stats, diagramSlot, tableSlot, sheetSlot);

  let current = null;

  function readPair() {
    return normalizeRadii({ nutRadius: nutInput.valueAsNumber, tailRadius: tailInput.valueAsNumber });
  }

  function matchPreset(pair) {
    return RADIUS_PRESETS.find((item) => item.nutInch !== undefined
      && Math.abs(inchToMm(item.nutInch) - pair.nutRadius) < 0.01
      && Math.abs(inchToMm(item.tailInch) - pair.tailRadius) < 0.01);
  }

  function renderTable(station, section) {
    const isFret = station.key.startsWith("fret-");
    const fretNumber = isFret ? Number(station.key.slice(5)) : null;
    const rows = section.strings.map((wire) => {
      const nameCell = isFret
        ? button(String(wire.number), () => {
          if (typeof go === "function") go(wire.id, fretNumber);
          dialog.close();
        })
        : node("span", String(wire.number));
      const depthCell = wire.depth === null
        ? node("span", "圆弧不可达")
        : wire.depth.toFixed(3);
      const note = wire.depth === null ? "超出该半径圆弧" : `线径 ${wire.gauge.toFixed(2)} mm`;
      return [nameCell, `${wire.y >= 0 ? "+" : ""}${wire.y.toFixed(3)}`, depthCell, note];
    });
    tableSlot.replaceChildren(table(
      ["弦号（点数字回主表）", "弦心实际横向 Y mm", "弧顶下深度 mm", "备注"],
      rows,
    ));
  }

  function renderStats(section) {
    stats.replaceChildren(
      stat("本截面半径 R", `${section.radius.toFixed(2)} mm · ${mmToInch(section.radius).toFixed(2)}″`),
      stat("板宽 W", `${section.width.toFixed(2)} mm`),
      stat("弧顶到板边矢高", `${section.sagitta.toFixed(3)} mm`),
      stat(section.covers ? "R − 半板宽余量" : "半径覆盖缺口", `${section.margin.toFixed(2)} mm`),
    );
    const last = stats.lastElementChild;
    if (last) last.classList.toggle("radius-stat-bad", !section.covers);
  }

  function refresh() {
    alertSlot.replaceChildren();
    stats.replaceChildren();
    diagramSlot.replaceChildren();
    tableSlot.replaceChildren();
    sheetSlot.replaceChildren();
    exportButton.disabled = true;
    printButton.disabled = true;
    current = null;

    let pair;
    try {
      pair = readPair();
    } catch (error) {
      notify(status, error.message, true);
      return;
    }
    saveRadii(pair);
    preset.value = matchPreset(pair)?.id ?? "custom";

    let scan;
    let section;
    let station;
    try {
      scan = scanRadiusCoverage(plan, pair);
      station = stations.find((item) => item.key === stationSelect.value) ?? stations[0];
      section = buildRadiusSection(plan, pair, station.x);
    } catch (error) {
      notify(status, error.message, true);
      return;
    }
    current = { pair, scan, station, section };

    if (!scan.allCovered) alertSlot.append(coverageAlert(scan, stationSelect, refresh));
    renderStats(section);
    renderTable(station, section);

    const reason = blockReason(station, section);
    if (reason) {
      notify(status, reason, true);
      const blocked = node("div", null, { class: "radius-blocked" });
      blocked.append(node("strong", "已阻止该张量规输出"));
      blocked.append(node("p", reason));
      const hint = scan.firstBad && scan.firstBad.key !== station.key
        ? node("p", `全线最早不合格位置是${locationText(scan.firstBad)}，可在上方红色卡片中直接前往。`)
        : node("p", "请增大此处半径（或改用更宽的半径对）后再出纸样。");
      blocked.append(hint);
      sheetSlot.append(blocked);
      return;
    }

    diagramSlot.append(sectionDiagram(section));
    notify(status,
      `已查 ${station.title}：R=${section.radius.toFixed(2)} mm，各弦深度见表；下方为将下载的 1∶1 纸样预览。`);
    try {
      sheetSlot.innerHTML = radiusSheetSvg(plan, pair, station.key, { name: options.name });
      exportButton.disabled = false;
      printButton.disabled = false;
    } catch (error) {
      notify(status, error.message, true);
    }
  }

  function currentSvg() {
    if (!current) throw new Error("请先填写有效的半径并选择截面。");
    return radiusSheetSvg(plan, current.pair, current.station.key, { name: options.name });
  }

  function exportSheet() {
    try {
      const svg = currentSvg();
      downloadFile(`stringbed-radius-${stationFileSlug(stationSelect.value)}.svg`, svg, "image/svg+xml");
      notify(status,
        `已下载 ${current.station.title} 的 1∶1 截面量规 SVG。打印时选 100% 实际大小，先用图上 50 mm 标尺校对。`);
    } catch (error) {
      notify(status, error.message, true);
    }
  }

  function printSheet() {
    try {
      const svg = currentSvg();
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const win = window.open(url, "_blank");
      if (!win) {
        URL.revokeObjectURL(url);
        throw new Error("浏览器拦截了打印窗口，请允许弹窗，或直接下载 SVG 后用浏览器打开打印。");
      }
      win.addEventListener("load", () => {
        window.setTimeout(() => {
          try { win.focus(); win.print(); } catch { /* 打印对话框不可用时仍可手动打印 */ }
        }, 350);
      });
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      notify(status, "已打开纸样窗口，请在打印对话框中选择 100% 实际大小。");
    } catch (error) {
      notify(status, error.message, true);
    }
  }

  nutInput.addEventListener("input", refresh);
  tailInput.addEventListener("input", refresh);
  stationSelect.addEventListener("change", refresh);
  preset.addEventListener("change", () => {
    const chosen = RADIUS_PRESETS.find((item) => item.id === preset.value);
    if (!chosen || chosen.nutInch === undefined) return;
    nutInput.value = Number(inchToMm(chosen.nutInch).toFixed(2));
    tailInput.value = Number(inchToMm(chosen.tailInch).toFixed(2));
    refresh();
  });

  // 初次进入时，若暂存半径与当前站点恰好不可覆盖，refresh 会给出阻止态。
  refresh();
}
