export const models = [
  { key: "nima", label: "NIMA", field: "score", color: "#e8c794", bin: 0.25 },
  { key: "siglip", label: "SigLIP", field: "siglip_score", color: "#8fcbcc", bin: 0.25 },
  { key: "topiq", label: "TOPIQ-IAA", field: "topiq_score", color: "#c5a5e8", bin: 0.25 },
  { key: "musiq", label: "MUSIQ-SPAQ", field: "musiq_score", color: "#a9cf91", bin: 5 },
];

const find = id => document.getElementById(id);
export const format = (value, digits = 2) => Number.isFinite(value)
  ? value.toLocaleString("pl-PL", { maximumFractionDigits: digits }) : "—";
export const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
export const deviation = (values, average) => Math.sqrt(mean(values.map(value => (value - average) ** 2)));

export function ranks(photos, key) {
  const sorted = [...photos].sort((a, b) => a[key] - b[key]);
  const result = new Map();
  for (let first = 0; first < sorted.length;) {
    let end = first + 1;
    while (end < sorted.length && sorted[end][key] === sorted[first][key]) end++;
    const percentile = sorted.length === 1 ? 50 : 50 * (first + end - 1) / (sorted.length - 1);
    for (let index = first; index < end; index++) result.set(sorted[index].id, percentile);
    first = end;
  }
  return result;
}

function quantiles(values) {
  if (!values.length) return Array(5).fill(null);
  const sorted = [...values].sort((a, b) => a - b);
  return [0, 0.25, 0.5, 0.75, 1].map(fraction => {
    const index = fraction * (sorted.length - 1);
    const left = Math.floor(index);
    return sorted[left] + (index - left) * (sorted[Math.ceil(index)] - sorted[left]);
  });
}

function correlation(xs, ys) {
  const xMean = mean(xs), yMean = mean(ys);
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i] - xMean, y = ys[i] - yMean;
    xx += x * x;
    yy += y * y;
    xy += x * y;
  }
  return xx && yy ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : null;
}

function topOverlap(rows, top) {
  const threshold = 100 - top;
  const total = rows.filter(row => row.leftRank >= threshold || row.rightRank >= threshold).length;
  const shared = rows.filter(row => row.leftRank >= threshold && row.rightRank >= threshold).length;
  return { top, shared, total, percent: total ? 100 * shared / total : null };
}

export function pairedStats(photos, left, right) {
  const pairs = photos.filter(photo => Number.isFinite(photo[left.field]) && Number.isFinite(photo[right.field]));
  const leftRanks = ranks(pairs, left.field), rightRanks = ranks(pairs, right.field);
  const rows = pairs.map(photo => {
    const leftRank = leftRanks.get(photo.id), rightRank = rightRanks.get(photo.id);
    return { photo, leftRank, rightRank, gap: Math.abs(leftRank - rightRank) };
  });
  return {
    left, right, rows,
    spearman: correlation(rows.map(row => row.leftRank), rows.map(row => row.rightRank)),
    medianGap: quantiles(rows.map(row => row.gap))[2],
    overlap: topOverlap(rows, 20),
  };
}

function pairValues(stats, mode) {
  const { rows, left, right } = stats;
  if (mode === "ranks") return {
    points: rows.map(row => ({ photo: row.photo, x: row.leftRank, y: row.rightRank })),
    info: "Percentyle są liczone na zdjęciach ocenionych przez oba wybrane modele.",
    sharedAxis: true,
  };
  if (mode === "raw") {
    const sharedAxis = left.bin === right.bin;
    return {
      points: rows.map(({ photo }) => ({ photo, x: photo[left.field], y: photo[right.field] })),
      info: sharedAxis ? "Surowe oceny obu modeli na wspólnej osi." : "Surowe oceny na oddzielnych osiach. Porównanie różnic jest dostępne w percentylach lub po wyrównaniu skali.",
      sharedAxis,
    };
  }
  const xs = rows.map(({ photo }) => photo[left.field]), ys = rows.map(({ photo }) => photo[right.field]);
  const xMean = mean(xs), yMean = mean(ys);
  const xSd = deviation(xs, xMean), ySd = deviation(ys, yMean);
  const canScale = xs.some(value => value !== xs[0]) && ys.some(value => value !== ys[0]);
  const factor = mode === "scale" && canScale ? xSd / ySd : 1;
  const shift = xMean - factor * yMean;
  const formula = right.label + "′ = " + format(factor, 4) + " × " + right.label + (shift < 0 ? " − " : " + ") + format(Math.abs(shift), 4);
  return {
    points: rows.map(({ photo }, index) => ({ photo, x: xs[index], y: factor * ys[index] + shift })),
    info: formula + " · skala " + left.label + (mode === "scale" && !canScale ? " · zerowy rozrzut, wyrównano średnią." : "."),
    sharedAxis: true,
  };
}

function enableExpansion() {
  for (const [index, panel] of document.querySelectorAll("#comparison section.panel").entries()) {
    const title = panel.querySelector("h2");
    const heading = title.parentElement.classList.contains("chart-heading") ? title.parentElement : document.createElement("div");
    if (heading !== title.parentElement) {
      heading.className = "panel-heading";
      title.before(heading);
      heading.append(title);
    }
    panel.id ||= `statistics-card-${index}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "expand-button";
    button.setAttribute("aria-controls", panel.id);
    function setExpanded(expanded) {
      panel.classList.toggle("panel-expanded", expanded);
      button.setAttribute("aria-expanded", expanded);
      button.textContent = expanded ? "Pomniejsz" : "Powiększ";
      button.setAttribute("aria-label", `${button.textContent} kartę „${title.textContent}”`);
    }
    setExpanded(false);
    button.addEventListener("click", () => {
      const expanded = !panel.classList.contains("panel-expanded");
      setExpanded(expanded);
      panel.scrollIntoView({ block: "nearest" });
    });
    heading.append(button);
  }
}

export function surface(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 1 || height < 1) return null;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.font = "11px system-ui";
  return { ctx, left: 44, right: width - 18, top: 16, bottom: height - 42 };
}

export function axes(plot, xDomain, yDomain, xLabel, yLabel, yTickLabel = format) {
  const { ctx, left, right, top, bottom } = plot;
  const x = value => left + (value - xDomain[0]) / (xDomain[1] - xDomain[0]) * (right - left);
  const y = value => bottom - (value - yDomain[0]) / (yDomain[1] - yDomain[0]) * (bottom - top);
  function line(x1, y1, x2, y2, color = "#373630") {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.fillStyle = "#aaa79e";
  for (let tick = 0; tick <= 4; tick++) {
    const xv = xDomain[0] + (xDomain[1] - xDomain[0]) * tick / 4;
    const yv = yDomain[0] + (yDomain[1] - yDomain[0]) * tick / 4;
    line(x(xv), top, x(xv), bottom);
    line(left, y(yv), right, y(yv));
    ctx.textAlign = "center";
    ctx.fillText(format(xv), x(xv), bottom + 15);
    ctx.textAlign = "right";
    ctx.fillText(yTickLabel(yv), left - 5, y(yv) + 4);
  }
  ctx.textAlign = "center";
  ctx.fillText(xLabel, (left + right) / 2, bottom + 34);
  ctx.save();
  ctx.translate(11, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(yLabel, 0, 0);
  ctx.restore();
  return { x, y, line };
}

function roundedDomain(values, step) {
  const low = Math.floor(values.reduce((min, value) => Math.min(min, value), Infinity) / step) * step;
  const high = Math.ceil(values.reduce((max, value) => Math.max(max, value), -Infinity) / step) * step;
  return [low, Math.max(low + step, high)];
}

export function scoreColumns(photos, selected, mode) {
  const rows = selected.length ? photos.filter(photo => selected.every(({ field }) => Number.isFinite(photo[field]))) : [];
  if (mode === "ranks") return {
    rows,
    columns: selected.map(model => {
      const positions = ranks(rows, model.field);
      return { ...model, values: rows.map(({ id }) => positions.get(id)) };
    }),
  };
  const raw = selected.map(({ field }) => rows.map(photo => photo[field]));
  const averages = raw.map(mean);
  const spreads = raw.map((values, i) => values.some(value => value !== values[0]) ? deviation(values, averages[i]) : 0);
  const columns = selected.map((model, i) => {
    const factor = mode === "scale" && spreads[0] > 0 && spreads[i] > 0 ? spreads[0] / spreads[i] : 1;
    return { ...model, values: mode === "raw" ? raw[i] : raw[i].map(value => averages[0] + factor * (value - averages[i])) };
  });
  return { rows, columns };
}

function quantile(sorted, fraction) {
  const position = fraction * (sorted.length - 1);
  const low = Math.floor(position);
  return sorted[low] + (position - low) * (sorted[Math.ceil(position)] - sorted[low]);
}

export function densityRange(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? [quantile(sorted, 0.05), quantile(sorted, 0.95)] : [null, null];
}

const densityCache = new WeakMap();

function densityCurves(values, bounds, samples) {
  const prepared = values.map(series => {
    const sorted = [...series].sort((a, b) => a - b);
    const spread = deviation(sorted, mean(sorted));
    const robust = (quantile(sorted, 0.75) - quantile(sorted, 0.25)) / 1.349;
    const scale = robust > 0 ? Math.min(robust, spread) : spread;
    const floor = bounds ? (bounds[1] - bounds[0]) / 400 : Math.max(0.015, Math.abs(sorted[0]) * 0.002);
    const bandwidth = Math.max(floor, 0.9 * scale * sorted.length ** -0.2);
    return { sorted, bandwidth };
  });
  const domain = bounds ?? [
    Math.min(...prepared.map(item => item.sorted[0] - 2.5 * item.bandwidth)),
    Math.max(...prepared.map(item => item.sorted.at(-1) + 2.5 * item.bandwidth)),
  ];
  const step = (domain[1] - domain[0]) / samples;
  const curves = prepared.map(group => {
    const density = value => group.sorted.reduce((sum, sample) => {
      const distance = (value - sample) / group.bandwidth;
      return sum + (Math.abs(distance) < 5 ? Math.exp(-0.5 * distance ** 2) : 0);
    }, 0);
    const curve = Array.from({ length: samples + 1 }, (_, index) => density(domain[0] + index * step));
    const peak = Math.max(...curve);
    return { curve: curve.map(value => peak > 0 ? 100 * value / peak : 0), density, peak, range: densityRange(group.sorted) };
  });
  return { domain, step, curves, values, bounds, samples };
}

export function drawDensity(canvas, groups, { label, bounds, rangeHint = false } = {}) {
  const plot = surface(canvas);
  const valid = groups.filter(group => group.values.length);
  if (!plot || !valid.length) return;
  const samples = Math.max(200, Math.min(600, Math.round(plot.right - plot.left)));
  let state = densityCache.get(canvas);
  if (state?.samples !== samples || state.bounds?.[0] !== bounds?.[0] || state.bounds?.[1] !== bounds?.[1]
      || state.values.length !== valid.length || valid.some(({ values }, i) => values !== state.values[i])) {
    state = densityCurves(valid.map(group => group.values), bounds, samples);
    densityCache.set(canvas, state);
  }
  const { domain, step, curves } = state;
  const { ctx } = plot;
  const { x, y, line } = axes(plot, domain, [0, 100], label, "Względna gęstość (%)");
  for (const [i, group] of valid.entries()) {
    const heights = curves[i].curve.map(y);
    const trace = () => {
      ctx.moveTo(plot.left, heights[0]);
      heights.forEach((height, index) => ctx.lineTo(x(domain[0] + index * step), height));
    };
    ctx.beginPath();
    trace();
    ctx.lineTo(plot.right, plot.bottom);
    ctx.lineTo(plot.left, plot.bottom);
    ctx.closePath();
    ctx.fillStyle = group.color + "30";
    ctx.fill();
    ctx.beginPath();
    trace();
    ctx.strokeStyle = group.color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (rangeHint) {
      const [low, high] = curves[i].range;
      ctx.lineWidth = 2;
      line(x(low), plot.bottom - i * 4, x(high), plot.bottom - i * 4, group.color);
    }
  }
  for (const [i, group] of valid.entries()) {
    const { density, peak } = curves[i];
    if (Number.isFinite(group.baseline)) {
      const baseX = x(group.baseline);
      ctx.setLineDash([1, 4]);
      ctx.lineWidth = 1;
      line(baseX, plot.top, baseX, plot.bottom, group.color + "8f");
      ctx.setLineDash([]);
      ctx.strokeStyle = group.color;
      ctx.strokeRect(baseX - 3, plot.bottom - 7, 6, 6);
    }
    if (Number.isFinite(group.marker)) {
      const markerX = x(group.marker);
      const markerY = y(peak > 0 ? Math.min(100, 100 * density(group.marker) / peak) : 0);
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = group.active ? 2 : 1;
      line(markerX, plot.top, markerX, plot.bottom, group.color + "aa");
      ctx.setLineDash([]);
      ctx.fillStyle = group.color;
      ctx.beginPath();
      ctx.arc(markerX, markerY, group.active ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return pixel => domain[0] + (domain[1] - domain[0]) * Math.max(0, Math.min(1, (pixel - plot.left) / (plot.right - plot.left)));
}

function dots(plot, points, x, y, color) {
  plot.ctx.fillStyle = color;
  for (const point of points) {
    plot.ctx.beginPath();
    plot.ctx.arc(x(point.x), y(point.y), 3, 0, Math.PI * 2);
    plot.ctx.fill();
  }
}

function cells(row, values) {
  for (const value of values) row.insertCell().textContent = value;
}

function modelOverview(photos) {
  for (const model of models) {
    const { field, label, key } = model;
    const values = photos.map(photo => photo[field]).filter(Number.isFinite);
    const average = mean(values);
    const statistics = find("model-statistics").insertRow();
    statistics.dataset.modelOverview = key;
    cells(statistics, [label, values.length, format(average), format(deviation(values, average)), ...quantiles(values).map(value => format(value))]);
    statistics.cells[0].className = key;
  }
}

function renderDivergences(stats, openPhoto) {
  const head = find("divergence-head"), body = find("divergences");
  head.replaceChildren();
  body.replaceChildren();
  for (const name of ["Zdjęcie", stats.left.label, stats.right.label, "Percentyl " + stats.left.label, "Percentyl " + stats.right.label, "Różnica"]) {
    const column = document.createElement("th");
    column.scope = "col";
    column.textContent = name;
    head.append(column);
  }
  for (const { photo, leftRank, rightRank, gap } of [...stats.rows].sort((a, b) => b.gap - a.gap).slice(0, 20)) {
    const row = body.insertRow(), button = document.createElement("button");
    button.type = "button";
    button.className = "photo-link";
    button.textContent = photo.name;
    button.addEventListener("click", () => openPhoto(photo));
    row.insertCell().append(button);
    cells(row, [
      format(photo[stats.left.field]), format(photo[stats.right.field]), format(leftRank, 1),
      format(rightRank, 1), format(gap, 1) + " p.p.",
    ]);
  }
}

function selectionAgreement(photos, selected) {
  const complete = photos.filter(photo => selected.every(({ field }) => Number.isFinite(photo[field])));
  const panel = find("all-model-panel");
  panel.hidden = selected.length < 3 || !complete.length;
  if (panel.hidden) return [];
  const rankings = selected.map(({ field }) => ranks(complete, field));
  const percentiles = complete.map(({ id }) => rankings.map(ranking => ranking.get(id)));
  const spreads = percentiles.map(row => Math.max(...row) - Math.min(...row));
  const sharedTop = percentiles.filter(row => row.every(value => value >= 80)).length;
  find("all-model-summary").textContent = complete.length + " zdjęć · mediana różnicy " + format(quantiles(spreads)[2], 1)
    + " p.p. · " + sharedTop + " zdjęć od 80. percentyla we wszystkich wybranych modelach.";
  return spreads;
}

function multiModelCharts(photos, charts, openPhoto) {
  const density = find("model-density"), parallel = find("parallel-models"), overlap = find("group-overlap");
  let data, mode, overlapPoints, positions = [], highlighted = -1;

  function drawDistributions() {
    if (!data?.rows.length) return;
    drawDensity(density, data.columns, {
      label: mode === "ranks" ? "Percentyl" : "Ocena",
      bounds: mode === "ranks" ? [0, 100] : undefined,
      rangeHint: true,
    });
  }

  function drawParallel() {
    const plot = surface(parallel);
    if (!plot || !data?.rows.length || data.columns.length < 2) return;
    const { ctx } = plot;
    const shared = mode === "ranks" ? [0, 100] : roundedDomain(data.columns.flatMap(column => column.values), 0.25);
    const axes = data.columns.map((column, i) => {
      const domain = mode === "raw" ? roundedDomain(column.values, column.bin) : shared;
      return {
        ...column, domain,
        x: plot.left + i * (plot.right - plot.left) / (data.columns.length - 1),
        y: value => plot.bottom - (value - domain[0]) / (domain[1] - domain[0]) * (plot.bottom - plot.top - 10),
      };
    });
    positions = data.rows.map((_, row) => axes.map(axis => ({ x: axis.x, y: axis.y(axis.values[row]) })));
    function profile(points, color, width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      points.forEach(({ x, y }, i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.stroke();
    }
    positions.forEach(points => profile(points, "#b8b2a423", 1));
    if (positions[highlighted]) profile(positions[highlighted], "#f2dbab", 2);
    for (const [index, axis] of axes.entries()) {
      const [low, high] = axis.domain;
      profile([{ x: axis.x, y: axis.y(low) }, { x: axis.x, y: axis.y(high) }], axis.color, 1.5);
      ctx.fillStyle = axis.color;
      ctx.textAlign = index === 0 ? "left" : index === axes.length - 1 ? "right" : "center";
      ctx.fillText(axis.label, axis.x, plot.bottom + 27);
      ctx.fillText(format(high), axis.x, plot.top + 2);
      ctx.fillText(format(low), axis.x, plot.bottom + 13);
    }
  }

  function drawTop() {
    const plot = surface(overlap);
    if (!plot || !overlapPoints?.length) return;
    const { x, y, line } = axes(plot, [0, 50], [0, 100], "Górna część rankingu (%)", "Część wspólna (%)");
    for (let i = 1; i < overlapPoints.length; i++) {
      const a = overlapPoints[i - 1], b = overlapPoints[i];
      line(x(a.x), y(a.y), x(b.x), y(b.y), "#e8c794");
    }
    dots(plot, overlapPoints, x, y, "#e8c794");
  }

  function closest(event) {
    const rect = parallel.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    let best = -1, distance = 7;
    positions.forEach((points, index) => {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (x < a.x || x > b.x) continue;
        const difference = Math.abs(y - (a.y + (x - a.x) * (b.y - a.y) / (b.x - a.x)));
        if (difference < distance) {
          best = index;
          distance = difference;
        }
      }
    });
    return best;
  }

  parallel.addEventListener("pointermove", event => {
    const next = closest(event);
    if (next === highlighted) return;
    highlighted = next;
    const photo = data.rows[next];
    parallel.title = photo ? photo.name + " · " + data.columns.map(column => column.label + " " + format(column.values[next])).join(" · ") : "";
    parallel.style.cursor = photo ? "pointer" : "";
    drawParallel();
  });
  parallel.addEventListener("pointerleave", () => {
    highlighted = -1;
    drawParallel();
  });
  parallel.addEventListener("click", event => {
    const photo = data?.rows[closest(event)];
    if (photo) openPhoto(photo);
  });
  charts.set(density, drawDistributions);
  charts.set(parallel, drawParallel);
  charts.set(overlap, drawTop);

  return (selected, scale) => {
    mode = scale;
    data = scoreColumns(photos, selected, mode);
    positions = [];
    highlighted = -1;
    parallel.title = "";
    parallel.style.cursor = "";
    find("model-density-panel").hidden = !selected.length;
    density.parentElement.hidden = !data.rows.length;
    find("parallel-panel").hidden = selected.length < 2 || !data.rows.length;
    find("group-overlap-panel").hidden = selected.length < 3 || !data.rows.length;
    const reference = mode === "shift" || mode === "scale" ? " · skala odniesienia: " + selected[0]?.label : "";
    find("model-density-info").textContent = data.rows.length
      ? data.rows.length + " wspólnie ocenionych zdjęć" + reference + ". Szczyt każdej krzywej to 100%. Kolorowe odcinki pokazują środkowe 90% ocen."
      : "Brakuje zdjęć ocenionych przez wszystkie zaznaczone modele.";
    find("parallel-info").textContent = (mode === "raw" ? "Każdy model ma własną skalę. " : "Wszystkie osie korzystają z tej samej skali. ") + "Jedna linia to jedno zdjęcie. Kliknij, aby otworzyć podgląd.";
    const legend = find("model-density-legend");
    legend.replaceChildren(...data.columns.filter(column => column.values.length).map(column => {
      const label = document.createElement("span");
      label.className = "density-range " + column.key;
      label.textContent = "● " + column.label + " · " + densityRange(column.values).map(value => format(value)).join("–");
      return label;
    }));
    const rankLists = selected.map(({ field }) => ranks(data.rows, field));
    const rows = data.rows.map(({ id }) => rankLists.map(rankList => rankList.get(id)));
    overlapPoints = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].flatMap(top => {
      const threshold = 100 - top;
      const union = rows.filter(row => row.some(value => value >= threshold)).length;
      const intersection = rows.filter(row => row.every(value => value >= threshold)).length;
      return union ? [{ x: top, y: 100 * intersection / union }] : [];
    });
    drawDistributions();
    drawParallel();
    drawTop();
  };
}

export function showComparison(photos, openPhoto, onSelection) {
  const charts = new Map();
  modelOverview(photos);
  const pairSelect = find("comparison-pair"), modeSelect = find("calibration-mode");
  const modelControls = find("comparison-models");
  const scatter = find("scatter"), pairButtons = [];
  const pairs = models.flatMap((left, i) => models.slice(i + 1).map(right => pairedStats(photos, left, right)));
  const content = find("comparison-content");
  let stats, displayPoints = [], hitTargets = [], selected = [];
  const allModelCanvas = find("all-model-spread");
  let selectedSpreads = [];
  const drawSpreads = () => {
    if (selectedSpreads.length) drawDensity(allModelCanvas, [{ values: selectedSpreads, color: models[0].color }], { bounds: [0, 100], label: "Różnica percentyli (p.p.)" });
  };
  charts.set(allModelCanvas, drawSpreads);
  const multi = multiModelCharts(photos, charts, openPhoto);

  const filters = models.map(({ key, label }) => {
    const choice = document.createElement("label"), input = document.createElement("input"), caption = document.createElement("span");
    choice.className = "choice " + key;
    input.type = "checkbox";
    input.value = key;
    input.checked = true;
    caption.textContent = label;
    choice.append(input, caption);
    modelControls.append(choice);
    return input;
  });

  for (const [index, pair] of pairs.entries()) {
    const label = pair.left.label + " / " + pair.right.label;
    const row = find("pair-statistics").insertRow(), button = document.createElement("button");
    button.type = "button";
    button.className = "photo-link";
    button.textContent = label;
    button.setAttribute("aria-controls", content.id);
    button.addEventListener("click", () => {
      pairSelect.value = index;
      updatePair();
    });
    row.insertCell().append(button);
    pairButtons.push(button);
    cells(row, [pair.rows.length, format(pair.spearman), pair.medianGap === null ? "—" : format(pair.medianGap, 1) + " p.p.",
      pair.overlap.total ? pair.overlap.shared + " / " + pair.overlap.total + " (" + format(pair.overlap.percent, 1) + "%)" : "—"]);
  }

  function drawScatter() {
    const plot = surface(scatter);
    if (!plot || !displayPoints.length) return;
    const { x, y, line } = axes(plot, xDomain, yDomain, stats.left.label, stats.right.label);
    if (sharedAxis) {
      plot.ctx.setLineDash([5, 4]);
      line(x(xDomain[0]), y(yDomain[0]), x(xDomain[1]), y(yDomain[1]), "#858278");
      plot.ctx.setLineDash([]);
    }
    dots(plot, displayPoints, x, y, stats.right.color + "bc");
    hitTargets = displayPoints.map(point => ({ ...point, px: x(point.x), py: y(point.y) }));
  }

  function drawAgreement() {
    const plot = surface(find("agreement"));
    if (!plot || !sharedAxis) return;
    const { x, y, line } = axes(plot, xDomain, [-agreementExtent, agreementExtent], "Średnia modeli", stats.right.label + " − " + stats.left.label);
    line(plot.left, y(bias), plot.right, y(bias), stats.left.color);
    if (Number.isFinite(margin)) {
      plot.ctx.setLineDash([5, 4]);
      for (const limit of [bias - margin, bias + margin]) line(plot.left, y(limit), plot.right, y(limit), "#858278");
      plot.ctx.setLineDash([]);
    }
    dots(plot, differences, x, y, stats.right.color + "bc");
  }

  function drawBoxes() {
    const plot = surface(find("boxplot"));
    if (!plot || !sharedAxis) return;
    const { x, y, line } = axes(plot, xDomain, [0, 4], modeSelect.value === "ranks" ? "Percentyl" : "Ocena", "", () => "");
    for (const [values, color, position] of [[xs, stats.left.color, 3], [ys, stats.right.color, 1]]) {
      const [min, lower, median, upper, max] = quantiles(values).map(x);
      const center = y(position);
      line(min, center, max, center, color);
      line(min, center - 7, min, center + 7, color);
      line(max, center - 7, max, center + 7, color);
      plot.ctx.fillStyle = color;
      plot.ctx.fillRect(lower, center - 12, Math.max(1, upper - lower), 24);
      line(median, center - 12, median, center + 12, upper > lower ? "#141412" : color);
    }
  }

  function drawOverlap() {
    const plot = surface(find("overlap"));
    if (!plot || !stats.rows.length) return;
    const { x, y, line } = axes(plot, [0, 50], [0, 100], "Górna część rankingu (%)", "Część wspólna (%)");
    const points = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map(top => topOverlap(stats.rows, top));
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a.percent !== null && b.percent !== null) line(x(a.top), y(a.percent), x(b.top), y(b.percent), stats.right.color);
    }
    dots(plot, points.filter(point => point.percent !== null).map(point => ({ x: point.top, y: point.percent })), x, y, stats.right.color);
  }

  let xs, ys, xDomain, yDomain, sharedAxis, differences, bias, margin, agreementExtent;
  const pairCharts = new Map([
    [scatter, drawScatter],
    [find("agreement"), drawAgreement],
    [find("boxplot"), drawBoxes],
    [find("overlap"), drawOverlap],
    [find("pair-histogram"), () => {
      drawDensity(find("pair-histogram"), [{ values: xs, color: stats.left.color }, { values: ys, color: stats.right.color }],
        { bounds: modeSelect.value === "ranks" ? [0, 100] : undefined, label: modeSelect.value === "ranks" ? "Percentyl" : "Ocena" });
    }],
    [find("rank-gaps"), () => drawDensity(find("rank-gaps"), [{ values: stats.rows.map(row => row.gap), color: stats.left.color }], { bounds: [0, 100], label: "Różnica percentyli (p.p.)" })],
  ]);
  for (const [canvas, draw] of pairCharts) charts.set(canvas, () => {
    if (stats?.rows.length) draw();
  });

  function updateScale() {
    const mode = modeSelect.value;
    const view = pairValues(stats, mode);
    displayPoints = view.points;
    sharedAxis = view.sharedAxis;
    xs = displayPoints.map(point => point.x);
    ys = displayPoints.map(point => point.y);
    xDomain = mode === "ranks" ? [0, 100] : roundedDomain(sharedAxis ? [...xs, ...ys] : xs, stats.left.bin);
    yDomain = sharedAxis ? xDomain : roundedDomain(ys, stats.right.bin);
    differences = displayPoints.map(({ x, y }) => ({ x: (x + y) / 2, y: y - x }));
    bias = mean(differences.map(point => point.y));
    margin = differences.length > 1
      ? 1.96 * Math.sqrt(differences.reduce((sum, point) => sum + (point.y - bias) ** 2, 0) / (differences.length - 1))
      : null;
    agreementExtent = differences.reduce((extent, point) => Math.max(extent, Math.abs(point.y)), Math.max(1, Math.abs(bias) + (margin ?? 0)));
    find("calibration-info").textContent = view.info;
    find("agreement-panel").hidden = !sharedAxis;
    find("boxplot-panel").hidden = !sharedAxis;
    const unit = mode === "ranks" ? " p.p." : " pkt";
    find("agreement-summary").textContent = "Średnia różnica (" + stats.right.label + " − " + stats.left.label + ") " + format(bias) + unit
      + (margin === null ? "." : " · granice zgodności od " + format(bias - margin) + " do " + format(bias + margin) + unit + ".");
    hitTargets = [];
    scatter.title = "";
    for (const draw of pairCharts.values()) draw();
  }

  function updatePair() {
    stats = pairSelect.value === "" ? null : pairs[Number(pairSelect.value)];
    pairButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(index) === pairSelect.value));
    const empty = !stats?.rows.length;
    find("comparison-empty").hidden = !stats || !empty;
    content.hidden = empty;
    if (empty) {
      find("calibration-info").textContent = "";
      hitTargets = [];
      return;
    }
    for (const id of ["pair-legend", "pair-histogram-legend"]) {
      find(id).replaceChildren(...[stats.left, stats.right].map(model => {
        const label = document.createElement("span");
        label.textContent = "● " + model.label;
        label.className = model.key;
        return label;
      }));
    }
    find("rank-gap-summary").textContent = "Mediana różnicy: " + format(stats.medianGap, 1) + " p.p.";
    renderDivergences(stats, openPhoto);
    updateScale();
  }

  function closest(event) {
    const rect = scatter.getBoundingClientRect();
    let best, distance = 9;
    for (const point of hitTargets) {
      const candidate = Math.hypot(point.px - (event.clientX - rect.left), point.py - (event.clientY - rect.top));
      if (candidate < distance) {
        best = point;
        distance = candidate;
      }
    }
    return best;
  }

  function updateModels() {
    selected = models.filter((_, index) => filters[index].checked);
    const keys = new Set(selected.map(model => model.key));
    const previous = pairSelect.value;
    const available = pairs.flatMap((pair, index) => {
      const visible = keys.has(pair.left.key) && keys.has(pair.right.key);
      pairButtons[index].closest("tr").hidden = !visible;
      return visible ? [new Option(pairButtons[index].textContent, index)] : [];
    });
    pairSelect.replaceChildren(...available);
    const preferred = available.find(option => option.value === previous)
      ?? available.find(option => pairs[Number(option.value)].rows.length);
    if (preferred) pairSelect.value = preferred.value;
    find("comparison-pair-field").hidden = available.length < 2;
    find("pair-controls").hidden = available.length === 0;
    find("pair-summary-panel").hidden = available.length === 0;
    find("comparison-selection-info").textContent = selected.length < 2 ? "Zaznacz co najmniej dwa modele, aby otworzyć porównanie." : "";
    for (const element of document.querySelectorAll("[data-model-overview]")) {
      element.hidden = !keys.has(element.dataset.modelOverview);
    }
    selectedSpreads = selectionAgreement(photos, selected);
    drawSpreads();
    updatePair();
    multi(selected, modeSelect.value);
    onSelection(selected);
  }

  scatter.addEventListener("pointermove", event => {
    const point = closest(event);
    scatter.style.cursor = point ? "pointer" : "";
    scatter.title = point ? [point.photo.name, stats.left.label + " " + format(point.x), stats.right.label + " " + format(point.y)].join(" · ") : "";
  });
  scatter.addEventListener("click", event => {
    const point = closest(event);
    if (point) openPhoto(point.photo);
  });
  pairSelect.addEventListener("change", updatePair);
  modeSelect.addEventListener("change", () => {
    if (stats?.rows.length) updateScale();
    multi(selected, modeSelect.value);
  });
  modelControls.addEventListener("change", updateModels);
  updateModels();
  enableExpansion();
  const resize = new ResizeObserver(entries => {
    for (const { target } of entries) charts.get(target)();
  });
  for (const canvas of charts.keys()) resize.observe(canvas);
}
