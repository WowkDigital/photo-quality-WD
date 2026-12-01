const colors = { nima: "#e8c794", siglip: "#8fcbcc" };
const format = (value, digits = 2) => !Number.isFinite(value) ? "—" : value.toLocaleString("pl-PL", { maximumFractionDigits: digits });
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

function ranks(photos, key) {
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

export function compare(photos) {
  const pairs = photos.filter(photo => Number.isFinite(photo.score) && Number.isFinite(photo.siglip_score));
  const nimaRanks = ranks(pairs, "score"), siglipRanks = ranks(pairs, "siglip_score");
  const rows = pairs.map(photo => {
    const nimaRank = nimaRanks.get(photo.id), siglipRank = siglipRanks.get(photo.id);
    return {
      photo, nimaRank, siglipRank, rankGap: Math.abs(nimaRank - siglipRank),
      scoreGap: Math.abs(photo.score - photo.siglip_score),
      meanScore: (photo.score + photo.siglip_score) / 2,
    };
  });
  if (!rows.length) return { rows };
  const nimaTop = rows.filter(row => row.nimaRank >= 80);
  const siglipTop = rows.filter(row => row.siglipRank >= 80);
  return {
    rows,
    nimaMean: mean(pairs.map(photo => photo.score)),
    siglipMean: mean(pairs.map(photo => photo.siglip_score)),
    spearman: correlation(rows.map(row => row.nimaRank), rows.map(row => row.siglipRank)),
    meanGap: mean(rows.map(row => row.scoreGap)),
    sharedTop: nimaTop.filter(row => row.siglipRank >= 80).length,
    nimaTop: nimaTop.length,
    siglipTop: siglipTop.length,
  };
}

function quantiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0, 0.25, 0.5, 0.75, 1].map(fraction => {
    const index = fraction * (sorted.length - 1);
    const left = Math.floor(index);
    return sorted[left] + (index - left) * (sorted[Math.ceil(index)] - sorted[left]);
  });
}

export function agreement(rows, transform) {
  const points = rows.map(({ photo }) => {
    const siglip = transform(photo.siglip_score);
    return { average: (photo.score + siglip) / 2, difference: siglip - photo.score };
  });
  const bias = mean(points.map(point => point.difference));
  const margin = points.length > 1
    ? 1.96 * Math.sqrt(points.reduce((sum, point) => sum + (point.difference - bias) ** 2, 0) / (points.length - 1))
    : null;
  return { points, bias, margin };
}

export function topOverlap(rows, top) {
  const selected = rows.filter(row => row.nimaRank >= 100 - top || row.siglipRank >= 100 - top);
  const shared = selected.filter(row => row.nimaRank >= 100 - top && row.siglipRank >= 100 - top).length;
  return { shared, total: selected.length, percent: selected.length ? 100 * shared / selected.length : null };
}

function enableExpansion() {
  for (const [index, panel] of document.querySelectorAll("#metrics .panel, #comparison-content section.panel").entries()) {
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

export function calibrate(stats, mode) {
  const deviation = (key, average) => {
    const values = stats.rows.map(({ photo }) => photo[key]);
    return values.every(value => value === values[0]) ? 0
      : Math.sqrt(mean(values.map(value => (value - average) ** 2)));
  };
  let factor = 1;
  let shiftOnly = false;
  if (mode === "scale") {
    const target = deviation("score", stats.nimaMean);
    const source = deviation("siglip_score", stats.siglipMean);
    if (target > 0 && source > 0) factor = target / source;
    else shiftOnly = true;
  }
  const offset = mode === "raw" ? 0 : stats.nimaMean - factor * stats.siglipMean;
  const transform = value => factor * value + offset;
  return {
    factor, offset, transform, shiftOnly,
    gap: mean(stats.rows.map(({ photo }) => Math.abs(photo.score - transform(photo.siglip_score)))),
  };
}

function surface(canvas) {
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

function axes(plot, xDomain, yDomain, xLabel, yLabel, yTickLabel = format) {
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

export function showComparison(stats, openPhoto) {
  document.querySelector("#comparison-empty").hidden = stats.rows.length > 0;
  document.querySelector("#comparison-content").hidden = stats.rows.length === 0;
  if (!stats.rows.length) return;

  const metrics = [
    ["Korelacja rang Spearmana", format(stats.spearman), "+1 oznacza tę samą kolejność, 0 brak zależności monotonicznej, −1 kolejność odwrotną."],
    ["Średnie surowe oceny", `${format(stats.nimaMean)} / ${format(stats.siglipMean)}`, "NIMA / SigLIP"],
    ["Różnica surowych ocen", `${format(stats.meanGap)} pkt`, "Średnia bezwzględna różnica dla tego samego zdjęcia."],
    ["Wspólne zdjęcia w górnych 20%", format(stats.sharedTop, 0), `NIMA: ${stats.nimaTop} zdjęć · SigLIP: ${stats.siglipTop} zdjęć`],
  ];
  for (const [title, value, note] of metrics) {
    const card = document.createElement("section");
    card.className = "panel metric";
    const heading = document.createElement("h2"), output = document.createElement("strong"), help = document.createElement("p");
    heading.textContent = title;
    output.textContent = value;
    help.textContent = note;
    card.append(heading, output, help);
    document.querySelector("#metrics").append(card);
  }
  enableExpansion();
  for (const row of [...stats.rows].sort((a, b) => b.rankGap - a.rankGap).slice(0, 20)) {
    const tr = document.createElement("tr");
    const imageCell = tr.insertCell();
    const button = document.createElement("button");
    button.className = "photo-link";
    button.textContent = row.photo.name;
    button.addEventListener("click", () => openPhoto(row.photo));
    imageCell.append(button);
    for (const value of [format(row.photo.score), format(row.photo.siglip_score),
      format(row.nimaRank, 1), format(row.siglipRank, 1), `${format(row.rankGap, 1)} p.p.`]) {
      tr.insertCell().textContent = value;
    }
    document.querySelector("#divergences").append(tr);
  }

  const histogram = document.querySelector("#histogram"), scatter = document.querySelector("#scatter");
  const histMode = document.querySelector("#hist-mode"), scatterMode = document.querySelector("#scatter-mode");
  const calibrationMode = document.querySelector("#calibration-mode");
  const calibrationInfo = document.querySelector("#calibration-info");
  const calibrations = new Map(["raw", "shift", "scale"].map(mode => [mode, calibrate(stats, mode)]));
  const nimaScores = stats.rows.map(row => row.photo.score);
  const siglipScores = stats.rows.map(row => row.photo.siglip_score);
  const scores = [...nimaScores, ...Array.from(calibrations.values()).flatMap(item => siglipScores.map(item.transform))];
  const low = Math.floor(Math.min(...scores) * 4) / 4;
  const high = Math.max(low + 0.25, Math.ceil(Math.max(...scores) * 4) / 4);
  const groupCount = Math.round((high - low) * 4);
  function bins(values) {
    const counts = Array(groupCount).fill(0);
    for (const value of values) counts[Math.min(groupCount - 1, Math.floor((value - low) * 4))]++;
    return counts;
  }
  const nimaBins = bins(nimaScores);
  const siglipBins = new Map(Array.from(calibrations, ([mode, item]) => [mode, bins(siglipScores.map(item.transform))]));
  const maxCount = Math.ceil(Math.max(...nimaBins, ...Array.from(siglipBins.values()).flat()) / 4) * 4;
  const active = () => calibrations.get(calibrationMode.value);
  const agreementCanvas = document.querySelector("#agreement");
  const boxCanvas = document.querySelector("#boxplot");
  const overlapCanvas = document.querySelector("#overlap");
  const gapsCanvas = document.querySelector("#rank-gaps");
  const overlapCurve = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map(top => ({ top, ...topOverlap(stats.rows, top) }));
  const top20 = overlapCurve.find(point => point.top === 20);
  document.querySelector("#overlap-summary").textContent = top20.total
    ? `Górne 20% · ${top20.shared} z ${top20.total} zdjęć (${format(top20.percent, 1)}%).`
    : "Górne 20% · brak zdjęć powyżej progu.";
  const gaps = stats.rows.map(row => row.rankGap);
  document.querySelector("#rank-gap-summary").textContent =
    `Typowa rozbieżność (mediana): ${format(quantiles(gaps)[2], 1)} p.p.`;
  const nimaQuartiles = quantiles(nimaScores);
  const siglipQuartiles = new Map(Array.from(calibrations, ([mode, item]) => [
    mode, quantiles(siglipScores.map(item.transform)),
  ]));
  const agreements = new Map(Array.from(calibrations, ([mode, item]) => [
    mode, agreement(stats.rows, item.transform),
  ]));
  const agreementExtent = Math.max(0.25, ...Array.from(agreements.values()).flatMap(item => [
    Math.abs(item.bias) + (item.margin ?? 0), ...item.points.map(point => Math.abs(point.difference)),
  ]));

  function drawAgreement() {
    const { points, bias, margin } = agreements.get(calibrationMode.value);
    document.querySelector("#agreement-summary").textContent = margin === null
      ? `Średnia różnica: ${format(bias)} pkt. Granice zgodności wymagają co najmniej dwóch zdjęć.`
      : `Średnia różnica: ${format(bias)} pkt · granice (±1,96 SD): ${format(bias - margin)} do ${format(bias + margin)} pkt.`;
    const plot = surface(agreementCanvas);
    if (!plot) return;
    const extent = Math.ceil(agreementExtent * 4) / 4;
    const { ctx } = plot;
    const { x, y, line } = axes(plot, [low, high], [-extent, extent], "Średnia obu ocen", "SigLIP − NIMA");
    line(plot.left, y(bias), plot.right, y(bias), colors.nima);
    if (margin !== null) {
      ctx.setLineDash([5, 4]);
      for (const limit of [bias - margin, bias + margin]) line(plot.left, y(limit), plot.right, y(limit), "#858278");
      ctx.setLineDash([]);
    }
    ctx.fillStyle = "#8fcbccbc";
    for (const point of points) {
      ctx.beginPath();
      ctx.arc(x(point.average), y(point.difference), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBoxes() {
    const plot = surface(boxCanvas);
    if (!plot) return;
    const { ctx } = plot;
    const { x, y, line } = axes(plot, [low, high], [0, 4], "Ocena", "", value => ({ 1: "NIMA", 3: "SigLIP" }[value] ?? ""));
    const models = [
      { color: colors.nima, quartiles: nimaQuartiles, position: 1 },
      { color: colors.siglip, quartiles: siglipQuartiles.get(calibrationMode.value), position: 3 },
    ];
    for (const { color, quartiles, position } of models) {
      const [min, lower, median, upper, max] = quartiles.map(x);
      const center = y(position);
      line(min, center, max, center, color);
      line(min, center - 7, min, center + 7, color);
      line(max, center - 7, max, center + 7, color);
      ctx.fillStyle = color;
      ctx.fillRect(lower, center - 12, Math.max(1, upper - lower), 24);
      line(median, center - 12, median, center + 12, upper > lower ? "#141412" : color);
    }
  }

  function drawOverlap() {
    const plot = surface(overlapCanvas);
    if (!plot) return;
    const { ctx } = plot;
    const { x, y, line } = axes(plot, [0, 50], [0, 100], "Górna część rankingu (%)", "Część wspólna (%)");
    let previous;
    for (const point of overlapCurve) {
      if (point.percent === null) { previous = undefined; continue; }
      if (previous) line(x(previous.top), y(previous.percent), x(point.top), y(point.percent), colors.siglip);
      ctx.fillStyle = colors.siglip;
      ctx.beginPath();
      ctx.arc(x(point.top), y(point.percent), 3, 0, Math.PI * 2);
      ctx.fill();
      previous = point;
    }
  }

  function drawRankGaps() {
    const plot = surface(gapsCanvas);
    if (!plot) return;
    const counts = Array(10).fill(0);
    for (const gap of gaps) counts[Math.min(9, Math.floor(gap / 10))]++;
    const { ctx, bottom } = plot;
    const { x, y } = axes(plot, [0, 100], [0, Math.ceil(Math.max(...counts) / 4) * 4], "Różnica percentyli (p.p.)", "Liczba zdjęć");
    ctx.fillStyle = colors.nima;
    const width = x(10) - x(0);
    counts.forEach((count, index) => ctx.fillRect(x(index * 10) + 1, y(count), Math.max(1, width - 2), bottom - y(count)));
  }

  function drawHistogram() {
    const plot = surface(histogram);
    if (!plot) return;
    const visible = [
      { key: "nima", counts: nimaBins },
      { key: "siglip", counts: siglipBins.get(calibrationMode.value) },
    ].filter(item => histMode.value === "both" || histMode.value === item.key);
    for (const label of document.querySelectorAll("[data-series]")) {
      label.hidden = !visible.some(item => item.key === label.dataset.series);
    }
    const { ctx, bottom } = plot;
    const { x, y } = axes(plot, [low, high], [0, maxCount], "Ocena", "Liczba zdjęć");
    const width = (x(high) - x(low)) / groupCount / visible.length;
    for (const [slot, item] of visible.entries()) {
      ctx.fillStyle = colors[item.key];
      item.counts.forEach((count, index) => {
        ctx.fillRect(x(low + index / 4) + slot * width + 1, y(count), Math.max(1, width - 2), bottom - y(count));
      });
    }
  }

  let dots = [];
  function drawScatter() {
    const plot = surface(scatter);
    if (!plot) return;
    const inRanks = scatterMode.value === "ranks";
    const domain = inRanks ? [0, 100] : [low, high];
    const { ctx } = plot;
    const adjusted = !inRanks && calibrationMode.value !== "raw";
    const { x, y, line } = axes(plot, domain, domain, "NIMA", adjusted ? "SigLIP po korekcie" : "SigLIP");
    ctx.setLineDash([5, 4]);
    line(x(domain[0]), y(domain[0]), x(domain[1]), y(domain[1]), "#858278");
    ctx.setLineDash([]);
    dots = stats.rows.map(row => ({
      row, x: x(inRanks ? row.nimaRank : row.photo.score),
      y: y(inRanks ? row.siglipRank : active().transform(row.photo.siglip_score)),
    }));
    ctx.fillStyle = "#8fcbccbc";
    for (const dot of dots) {
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function closest(event) {
    const bounds = scatter.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    let distance = 9, found;
    for (const dot of dots) {
      const current = Math.hypot(dot.x - x, dot.y - y);
      if (current < distance) { distance = current; found = dot; }
    }
    return found?.row.photo;
  }
  scatter.addEventListener("pointermove", event => {
    const photo = closest(event);
    scatter.style.cursor = photo ? "pointer" : "";
    const siglipLabel = calibrationMode.value === "raw" || scatterMode.value === "ranks"
      ? "SigLIP" : "SigLIP po korekcie";
    const siglipValue = scatterMode.value === "ranks" ? photo?.siglip_score : active().transform(photo?.siglip_score);
    scatter.title = photo ? `${photo.name} · NIMA ${format(photo.score)} · ${siglipLabel} ${format(siglipValue)}` : "";
  });
  scatter.addEventListener("click", event => {
    const photo = closest(event);
    if (photo) openPhoto(photo);
  });
  histMode.addEventListener("change", drawHistogram);
  scatterMode.addEventListener("change", drawScatter);
  function updateCalibration() {
    const { factor, offset, gap, shiftOnly } = active();
    const formula = `SigLIP’ = ${format(factor, 4)} × SigLIP ${offset < 0 ? "−" : "+"} ${format(Math.abs(offset), 4)}.`;
    calibrationInfo.textContent = calibrationMode.value === "raw"
      ? `Średnia bezwzględna różnica surowych ocen: ${format(gap)} pkt.`
      : `${formula} Średnia bezwzględna różnica: ${format(stats.meanGap)} → ${format(gap)} pkt.`
        + (shiftOnly ? " Jeden model ma zerowy rozrzut, więc zastosowano tylko przesunięcie." : "");
    drawHistogram();
    drawScatter();
    drawAgreement();
    drawBoxes();
  }
  calibrationMode.addEventListener("change", updateCalibration);
  updateCalibration();
  const charts = new Map([
    [histogram, drawHistogram], [scatter, drawScatter], [agreementCanvas, drawAgreement],
    [boxCanvas, drawBoxes], [overlapCanvas, drawOverlap], [gapsCanvas, drawRankGaps],
  ]);
  const resize = new ResizeObserver(entries => {
    for (const entry of entries) charts.get(entry.target)();
  });
  for (const canvas of charts.keys()) resize.observe(canvas);
}
