import {
  blockReason,
  buildRadiusSection,
  mmToInch,
} from "../geometry/radius.mjs";
import { stationList } from "../geometry/sections.mjs";

const precision = (value) => Number(value.toFixed(4));

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function text(x, y, content, size, fill = "#182c26", extra = "") {
  return `<text x="${precision(x)}" y="${precision(y)}" font-family="system-ui, 'Microsoft YaHei', sans-serif" font-size="${size}" fill="${fill}" ${extra}>${escapeXml(content)}</text>`;
}

// 无画布环境下的文字宽度估算：CJK/全角字符约 1em，拉丁与数字约 0.56em。
function estimateTextWidth(content, size) {
  let width = 0;
  for (const char of String(content)) {
    if (/[⺀-䶿一-鿿豈-﫿　-〿＀-￯]/.test(char)) width += size;
    else if (char === " ") width += size * 0.32;
    else width += size * 0.56;
  }
  return width;
}

// 标题必须落在页边内：先随宽度缩小字号，仍放不下则截断过长的工件名。
function fitTitle(name, suffix, maxWidth, baseSize) {
  let size = baseSize;
  const totalWidth = () => estimateTextWidth(`${name}${suffix}`, size);
  while (size > 3.0 && totalWidth() > maxWidth) size -= 0.1;
  let shownName = name;
  if (totalWidth() > maxWidth) {
    const suffixWidth = estimateTextWidth(suffix, size);
    let clipped = "";
    for (const char of name) {
      if (estimateTextWidth(`${clipped}${char}…`, size) + suffixWidth > maxWidth) break;
      clipped += char;
    }
    shownName = `${clipped}…`;
  }
  return { text: `${shownName}${suffix}`, size: Number(size.toFixed(2)) };
}

function line(x1, y1, x2, y2, attributes = "") {
  return `<line x1="${precision(x1)}" y1="${precision(y1)}" x2="${precision(x2)}" y2="${precision(y2)}" ${attributes}/>`;
}

// 生成某一站点截面的独立 1∶1 SVG 纸样（同时就是该截面的半径量规）。
// 坐标单位即 mm：SVG 的 width/height 以 mm 声明、viewBox 数值与 mm 一一对应，
// 打印时选择 100% 缩放并先用 50 mm 标尺校对。
export function radiusSheetSvg(plan, radii, stationKey, meta = {}) {
  const station = stationList(plan).find((item) => item.key === stationKey);
  if (!station) throw new Error("请选择要出纸样的截面站点。");
  const section = buildRadiusSection(plan, radii, station.x);
  const reason = blockReason(station, section);
  if (reason) throw new Error(reason);

  const name = typeof meta.name === "string" && meta.name.trim() ? meta.name.trim() : "未命名工件";
  const padX = 12;
  const sheetW = Math.max(section.width + 36, 168);
  const cx = sheetW / 2;
  const crownY = 31;
  const edgeY = crownY + section.sagitta;
  const arcLeft = cx - section.halfWidth;
  const arcRight = cx + section.halfWidth;

  // 弦位编号圆牌与深度数字所在的公共行（位于整条弧之下）。
  // 各行基线/线条自上而下留足间距，避免说明文字与板宽尺寸标注叠印。
  const chipRowY = edgeY + 12.5;
  const depthLabelY = chipRowY + 6.6; // 各弦深度读数基线
  const captionY = depthLabelY + 4.2; // “弦号 → 深度”说明基线
  const dimY = captionY + 5.4; // 板宽尺寸线
  const widthLabelY = dimY + 4.8; // 板宽标注（置于尺寸线下方）
  const tableTop = widthLabelY + 5.6;
  const rowH = 4.7;
  const tableHeaderH = 6.4;
  const tableBottom = tableTop + tableHeaderH + section.strings.length * rowH + 1.2;
  const ruleY = tableBottom + 12;
  const sheetH = ruleY + 21;

  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${precision(sheetW)}mm" height="${precision(sheetH)}mm" viewBox="0 0 ${precision(sheetW)} ${precision(sheetH)}" role="img" aria-label="${escapeXml(`${station.title}复合半径截面 1比1 纸样`)}">`,
    `<title>${escapeXml(`${name} · ${station.title} · 复合半径截面 1:1`)}</title>`,
    `<style>
      .sheet-line { stroke: #162422; stroke-width: .28; fill: none; }
      .sheet-hair { stroke: #7d9288; stroke-width: .16; fill: none; }
      .sheet-proj { stroke: #93a89d; stroke-width: .14; stroke-dasharray: .9 .9; fill: none; }
      .sheet-arc { stroke: #14352a; stroke-width: .62; fill: none; stroke-linecap: round; }
      .sheet-dim { stroke: #162422; stroke-width: .24; fill: none; }
      .sheet-chip { fill: #285b49; }
      .sheet-chip-text { fill: #ffffff; font-weight: 700; text-anchor: middle; }
    </style>`,
  );

  // 标题与半径过渡说明。
  const titleSuffix = " · 复合半径截面纸样（1∶1）";
  const title = fitTitle(name, titleSuffix, sheetW - padX * 2, 4.6);
  parts.push(text(padX, 9.5, title.text, title.size, "#14352a", 'font-weight="700"'));
  parts.push(text(padX, 15.2, `${station.title} · 距琴枕接触线 X = ${station.x.toFixed(2)} mm`, 3.1));
  parts.push(text(padX, 20.2,
    `琴枕 R = ${section.pair.nutRadius.toFixed(1)} mm（${mmToInch(section.pair.nutRadius).toFixed(2)}″） → 板尾 R = ${section.pair.tailRadius.toFixed(1)} mm（${mmToInch(section.pair.tailRadius).toFixed(2)}″），沿板距离线性过渡`,
    2.7, "#4f6860"));
  parts.push(text(padX, 24.6,
    `本截面 R = ${section.radius.toFixed(3)} mm（≈ ${mmToInch(section.radius).toFixed(3)}″） · 弧顶深度记为 0 · 深度单位 mm`,
    2.7, "#4f6860"));

  // 弧顶基准。
  parts.push(line(cx, crownY - 1.4, cx, crownY + 1.2, 'class="sheet-dim"'));
  parts.push(line(cx - 1.4, crownY, cx + 1.4, crownY, 'class="sheet-dim"'));
  parts.push(text(cx, crownY - 3.4, "弧顶 · 深度 0", 2.9, "#285b49", 'text-anchor="middle" font-weight="700"'));
  parts.push(line(cx, crownY + 0.6, cx, edgeY + 2.2, 'class="sheet-proj"'));

  // 截面圆弧：精确的 R 圆弧（SVG arc， sweep=1 取经过弧顶的上弧）。
  parts.push(
    `<path class="sheet-arc" d="M ${precision(arcLeft)} ${precision(edgeY)} A ${precision(section.radius)} ${precision(section.radius)} 0 0 1 ${precision(arcRight)} ${precision(edgeY)}"/>`,
  );
  for (const edgeX of [arcLeft, arcRight]) {
    parts.push(`<circle cx="${precision(edgeX)}" cy="${precision(edgeY)}" r=".75" fill="#162422"/>`);
  }

  // 各弦实际横向位置 -> 弧上深度点 -> 编号牌与深度读数。
  for (const wire of section.strings) {
    const x = cx + wire.y;
    const arcPointY = crownY + wire.depth;
    parts.push(line(x, arcPointY + 0.7, x, chipRowY - 2.5, 'class="sheet-proj"'));
    parts.push(`<circle cx="${precision(x)}" cy="${precision(arcPointY)}" r=".85" fill="#ac4a20"/>`);
    parts.push(`<circle class="sheet-chip" cx="${precision(x)}" cy="${precision(chipRowY)}" r="2.35"/>`);
    parts.push(text(x, chipRowY + 1.05, String(wire.number), 2.7, "#ffffff",
      'class="sheet-chip-text"'));
    parts.push(text(x, depthLabelY, wire.depth.toFixed(2), 2.5, "#182c26", 'text-anchor="middle"'));
  }
  parts.push(text(cx, captionY, "弦号 → 该弦位置相对弧顶的深度 mm", 2.5, "#4f6860",
    'text-anchor="middle"'));

  // 板宽尺寸线（标注放在线下方，与上方说明分行）。
  for (const edgeX of [arcLeft, arcRight]) {
    parts.push(line(edgeX, edgeY + 0.6, edgeX, dimY + 1.6, 'class="sheet-hair"'));
  }
  parts.push(line(arcLeft, dimY, arcRight, dimY, 'class="sheet-dim"'));
  parts.push(line(arcLeft - 1.3, dimY - 1.3, arcLeft + 1.3, dimY + 1.3, 'class="sheet-dim"'));
  parts.push(line(arcRight - 1.3, dimY - 1.3, arcRight + 1.3, dimY + 1.3, 'class="sheet-dim"'));
  parts.push(text(cx, widthLabelY, `板宽 W = ${section.width.toFixed(2)} mm`, 3.1, "#14352a",
    'text-anchor="middle" font-weight="700"'));
  // 板边矢高作为尺寸辅助注记，放在尺寸线上方左端，避开弧顶标签与居中的板宽主标注。
  parts.push(text(arcLeft + 2, dimY - 1.9, `板边矢高 ${section.sagitta.toFixed(3)} mm`, 2.4, "#4f6860"));

  // 深度明细表（精确到 0.001 mm）。
  const tableX = padX;
  const tableW = sheetW - padX * 2;
  const colA = tableX + tableW * 0.30;
  const colB = tableX + tableW * 0.62;
  parts.push(`<rect x="${precision(tableX)}" y="${precision(tableTop)}" width="${precision(tableW)}" height="${precision(tableHeaderH + section.strings.length * rowH + 1.2)}" fill="#fffefa" stroke="#162422" stroke-width=".28"/>`);
  parts.push(line(tableX, tableTop + tableHeaderH, tableX + tableW, tableTop + tableHeaderH, 'class="sheet-line"'));
  parts.push(line(colA, tableTop, colA, tableBottom, 'class="sheet-hair"'));
  parts.push(line(colB, tableTop, colB, tableBottom, 'class="sheet-hair"'));
  parts.push(text(tableX + 3, tableTop + 4.3, "弦号", 2.9, "#14352a", 'font-weight="700"'));
  parts.push(text(colA + 3, tableTop + 4.3, "弦心横向 Y · mm", 2.9, "#14352a", 'font-weight="700"'));
  parts.push(text(colB + 3, tableTop + 4.3, "弧顶下深度 · mm（弧顶=0）", 2.9, "#14352a", 'font-weight="700"'));
  section.strings.forEach((wire, index) => {
    const y = tableTop + tableHeaderH + 3.3 + index * rowH;
    if (index % 2 === 1) {
      parts.push(`<rect x="${precision(tableX + 0.2)}" y="${precision(tableTop + tableHeaderH + index * rowH)}" width="${precision(tableW - 0.4)}" height="${precision(rowH)}" fill="#eef3ec"/>`);
    }
    parts.push(text(tableX + 3, y, `第 ${wire.number} 弦`, 2.8));
    parts.push(text(colA + 3, y, wire.y.toFixed(3), 2.8));
    parts.push(text(colB + 3, y, wire.depth.toFixed(3), 2.8, "#14352a", 'font-weight="700"'));
  });

  // 50 mm 校对标尺（与图同比例，打印后应正好 50 mm）。
  parts.push(line(12, ruleY, 62, ruleY, 'class="sheet-line"'));
  for (let index = 0; index <= 5; index++) {
    const x = 12 + index * 10;
    const major = index % 5 === 0;
    parts.push(line(x, ruleY, x, ruleY + (major ? 3.4 : 1.8), 'class="sheet-line"'));
    if (major) parts.push(text(x, ruleY + 8.2, String(index * 10), 2.3, "#4f6860", 'text-anchor="middle"'));
  }
  parts.push(text(66, ruleY + 2.6, "50 mm 校对标尺", 2.8, "#14352a", 'font-weight="700"'));
  parts.push(text(66, ruleY + 7.6, "打印选 100% 实际大小，关闭“适应页面”；先量此尺确认比例。", 2.5, "#4f6860"));

  // 页脚使用说明。
  parts.push(text(12, ruleY + 16.5,
    "用法：沿粗弧剪下即得该截面半径量规；橙点为各弦实际横向位置，深度以弧顶为 0。",
    2.5, "#4f6860"));
  parts.push(text(sheetW - 12, sheetH - 5, "Stringbed 制琴工作台 · 复合半径截面", 2.3, "#7d9288",
    'text-anchor="end"'));

  parts.push("</svg>");
  return parts.join("\n");
}

// 文件名安全的站点后缀。
export function stationFileSlug(stationKey) {
  if (stationKey === "nut") return "nut";
  if (stationKey === "tail") return "tail";
  const match = /^fret-(\d+)$/.exec(stationKey);
  return match ? `fret-${match[1]}` : "section";
}
