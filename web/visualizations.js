import { drawDensity, format, mean, models, ranks, scoreColumns, surface } from "./comparison.js";

const find = id => document.getElementById(id);
const averageModel = { key: "average", field: "average", label: "Średnia", color: "#f3a5a9" };

export function photoDistributions(photos, modelRanks, mode) {
  const members = scoreColumns(photos, models, "ranks");
  const averageRows = members.rows.map(({ id }, index) => ({
    id, average: mean(members.columns.map(column => column.values[index])),
  }));
  const averageRanks = ranks(averageRows, "average");
  const aligned = mode === "shift" || mode === "scale" ? scoreColumns(photos, models, mode) : null;
  const series = models.map((model, index) => {
    const percentiles = modelRanks.get(model.key);
    const positions = aligned
      ? new Map(aligned.rows.map(({ id }, row) => [id, aligned.columns[index].values[row]]))
      : new Map(photos.filter(photo => percentiles.has(photo.id)).map(photo => [
        photo.id, mode === "ranks" ? percentiles.get(photo.id) : photo[model.field],
      ]));
    return { ...model, values: [...positions.values()], positions, percentiles };
  });
  const reference = series[0].values;
  const low = reference.reduce((min, value) => Math.min(min, value), Infinity);
  const high = reference.reduce((max, value) => Math.max(max, value), -Infinity);
  const averagePositions = new Map(averageRows.map(({ id, average }) => [
    id, mode === "ranks" ? average : low + (high - low) * average / 100,
  ]));
  return [...series, {
    ...averageModel, values: [...averagePositions.values()], positions: averagePositions, percentiles: averageRanks,
  }];
}

export function photoDistributionStore(photos, modelRanks) {
  const cached = new Map();
  return mode => {
    if (!cached.has(mode)) cached.set(mode, photoDistributions(photos, modelRanks, mode));
    return cached.get(mode);
  };
}

export function preparePhotoHistogram(distributions, prefix) {
  const canvas = find(prefix + "-histogram"), legend = find(prefix + "-histogram-legend");
  const selector = find(prefix + "-density-mode"), mainScale = find("calibration-mode");
  const visible = new Set([...models, averageModel].map(({ key }) => key));
  const entries = () => distributions(mainScale.value);
  const legendButtons = new Map();
  let photo, base, active, plotValueAt;

  function draw() {
    if (!photo) return;
    const percentiles = selector.value === "ranks";
    plotValueAt = drawDensity(canvas, entries().filter(entry => visible.has(entry.key))
      .map(entry => ({ ...entry, marker: entry.positions.get(photo.id), baseline: entry.positions.get(base?.id), active: entry.key === active })),
    { label: percentiles ? "Percentyl" : "Ocena", bounds: percentiles ? [0, 100] : undefined });
  }

  for (const entry of entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "expand-button distribution-key";
    button.style.setProperty("--series", entry.color);
    button.addEventListener("click", () => {
      if (visible.has(entry.key)) visible.delete(entry.key);
      else visible.add(entry.key);
      button.setAttribute("aria-pressed", visible.has(entry.key));
      draw();
    });
    legendButtons.set(entry.key, button);
    legend.append(button);
  }

  function update() {
    const mode = mainScale.value;
    selector.value = mode;
    if (!photo) return;
    const context = {
      ranks: "Średnia łączy cztery percentyle. Legendy pokazują percentyle zdjęcia w pięciu rozkładach.",
      raw: "Modele pokazują surowe oceny. Średnią percentyli przeliczono liniowo na zakres zaobserwowanych ocen NIMA.",
      shift: "Średnie modeli wyrównano do NIMA. Średnią percentyli przeliczono liniowo na zakres zaobserwowanych ocen NIMA.",
      scale: "Średnie i rozrzut modeli wyrównano do NIMA. Średnią percentyli przeliczono liniowo na zakres zaobserwowanych ocen NIMA.",
    };
    find(prefix + "-density-info").textContent = context[mode] + " Szczyt każdej krzywej to 100%.";
    for (const entry of entries()) {
      const percentile = entry.positions.has(photo.id) ? entry.percentiles.get(photo.id) : undefined;
      const button = legendButtons.get(entry.key);
      button.textContent = entry.label + " · " + (Number.isFinite(percentile) ? "P" + format(percentile, 1) : "brak oceny");
      button.title = Number.isFinite(percentile) ? "Pozycja na osi: " + format(entry.positions.get(photo.id)) : "";
      button.disabled = !entry.values.length;
      button.setAttribute("aria-pressed", visible.has(entry.key));
    }
    canvas.setAttribute("aria-label", "Rozkłady ocen dla " + photo.name + ". " + [...legend.children].map(element => element.textContent).join(", "));
    draw();
  }

  selector.addEventListener("change", () => {
    mainScale.value = selector.value;
    mainScale.dispatchEvent(new Event("change"));
  });
  mainScale.addEventListener("change", update);
  new ResizeObserver(draw).observe(canvas);
  return {
    entries,
    show(selectedPhoto, options = {}) {
      photo = selectedPhoto;
      base = options.base;
      active = options.active;
      update();
    },
    reveal(key) { visible.add(key); },
    valueAt(pixel) { return plotValueAt?.(pixel); },
  };
}

const startView = { yaw: -0.62, pitch: 0.39, zoom: 1 };

function project([x, y, z], { yaw, pitch }) {
  const horizontal = x * Math.cos(yaw) - z * Math.sin(yaw);
  const depth = x * Math.sin(yaw) + z * Math.cos(yaw);
  return [
    horizontal,
    y * Math.cos(pitch) - depth * Math.sin(pitch),
    y * Math.sin(pitch) + depth * Math.cos(pitch),
  ];
}

const colorStops = [[81, 159, 233], [190, 132, 226], [255, 201, 118]];
function colorAt(percentile) {
  const from = percentile < 50 ? colorStops[0] : colorStops[1];
  const to = percentile < 50 ? colorStops[1] : colorStops[2];
  const weight = percentile < 50 ? percentile / 50 : (percentile - 50) / 50;
  return "rgb(" + from.map((value, index) => Math.round(value + (to[index] - value) * weight)).join(",") + ")";
}

export function prepareSpacePlot(photos, openPhoto) {
  const canvas = find("space-plot"), panel = find("space-panel"), tooltip = find("space-tooltip");
  const selectors = ["space-x", "space-y", "space-z"].map(find), colorSelect = find("space-color");
  const colorKey = find("space-color-key");
  const view = { ...startView };
  const corners = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => [x, y, z])));
  const edges = corners.flatMap((corner, index) => corners.slice(index + 1)
    .filter(other => corner.filter((value, axis) => value !== other[axis]).length === 1)
    .map(other => [corner, other]));
  let selection = [], dimensions = [], colorModel, points = [], targets = [], drag, highlighted;

  function draw() {
    const plot = surface(canvas);
    if (!plot) return;
    const { ctx } = plot;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const scale = Math.min(width, height) * 0.66 * view.zoom;
    const translate = point => {
      const [x, y, depth] = project(point, view);
      return { x: width / 2 + x * scale, y: height / 2 - y * scale, depth };
    };
    const stroke = (from, to, color) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    };
    ctx.lineWidth = 1;
    for (const [from, to] of edges) stroke(translate(from), translate(to), "#524e46");
    const origin = translate([-0.5, -0.5, -0.5]);
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    dimensions.forEach((model, axis) => {
      const endpoint = [-0.5, -0.5, -0.5];
      endpoint[axis] = 0.5;
      const target = translate(endpoint);
      ctx.lineWidth = 2;
      stroke(origin, target, model.color);
      ctx.lineWidth = 1;
      for (const [fraction, label] of [[0.5, "50"], [1, "100"]]) {
        const tick = [...endpoint];
        tick[axis] = fraction - 0.5;
        const at = translate(tick);
        ctx.fillStyle = model.color;
        const angle = Math.atan2(at.y - height / 2, at.x - width / 2);
        ctx.fillText(label, at.x + Math.cos(angle) * 12, at.y + Math.sin(angle) * 12);
      }
      ctx.fillStyle = model.color;
      const textX = Math.max(12, Math.min(width - 12, target.x + (target.x - width / 2) * 0.18));
      const textY = Math.max(12, Math.min(height - 12, target.y + (target.y - height / 2) * 0.18));
      ctx.fillText("XYZ"[axis], textX, textY);
    });
    ctx.fillStyle = "#aaa79e";
    ctx.fillText("0", origin.x - 9, origin.y + 9);
    targets = points.map(point => ({ ...point, ...translate(point.coords) })).sort((a, b) => a.depth - b.depth);
    for (const target of targets) {
      ctx.fillStyle = colorModel ? colorAt(target.values[3]) : "#e8c794";
      ctx.globalAlpha = target.photo === highlighted ? 1 : 0.76;
      ctx.beginPath();
      ctx.arc(target.x, target.y, target.photo === highlighted ? 6 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      if (target.photo === highlighted) {
        ctx.strokeStyle = "#fff4db";
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function showPoint(target) {
    const previouslyHighlighted = highlighted;
    highlighted = target?.photo;
    tooltip.hidden = !target;
    if (target) {
      const labels = [...dimensions, ...(colorModel ? [colorModel] : [])];
      tooltip.textContent = target.photo.name + " · " + labels.map((model, i) => model.label + " P" + format(target.values[i], 1)).join(" · ");
    }
    if (previouslyHighlighted !== highlighted) draw();
  }

  function closest(event) {
    const rect = canvas.getBoundingClientRect();
    let closestPoint, distance = 10;
    for (let i = targets.length - 1; i >= 0; i--) {
      const target = targets[i];
      const delta = Math.hypot(target.x - (event.clientX - rect.left) * canvas.clientWidth / rect.width,
        target.y - (event.clientY - rect.top) * canvas.clientHeight / rect.height);
      if (delta < distance) {
        distance = delta;
        closestPoint = target;
      }
    }
    return closestPoint;
  }

  function rotate(dx, dy) {
    view.yaw += dx;
    view.pitch = Math.max(-1.45, Math.min(1.45, view.pitch + dy));
    draw();
  }

  function zoom(factor) {
    view.zoom = Math.max(0.55, Math.min(2.6, view.zoom * factor));
    draw();
  }

  function updatePoints() {
    const active = colorModel ? [...dimensions, colorModel] : dimensions;
    const complete = photos.filter(photo => active.every(({ field }) => Number.isFinite(photo[field])));
    const rankings = active.map(({ field }) => ranks(complete, field));
    points = complete.map(photo => {
      const values = rankings.map(map => map.get(photo.id));
      return { photo, values, coords: values.slice(0, 3).map(value => value / 100 - 0.5) };
    });
    find("space-count").textContent = points.length
      ? points.length + " zdjęć · osie w percentylach" + (colorModel ? " · kolor: " + colorModel.label : "")
      : "Brakuje zdjęć z ocenami wszystkich modeli widocznych na wykresie.";
    colorKey.hidden = !colorModel;
    colorKey.setAttribute("aria-label", colorModel ? "Percentyl koloru " + colorModel.label + " od 0 do 100" : "");
    showPoint(undefined);
    draw();
  }

  function updateColor(preference) {
    const unused = selection.filter(model => !dimensions.includes(model));
    colorSelect.replaceChildren(new Option("Bez koloru", ""),
      ...unused.map(model => new Option(model.label, model.key)));
    colorModel = preference === "" ? undefined : unused.find(model => model.key === preference) ?? unused[0];
    colorSelect.value = colorModel?.key ?? "";
    colorSelect.disabled = !unused.length;
    updatePoints();
  }

  selectors.forEach((select, axis) => select.addEventListener("change", () => {
    const replacement = selection.find(model => model.key === select.value);
    const duplicate = dimensions.indexOf(replacement);
    if (duplicate >= 0) dimensions[duplicate] = dimensions[axis];
    dimensions[axis] = replacement;
    selectors.forEach((element, index) => { element.value = dimensions[index].key; });
    updateColor(colorModel ? undefined : colorSelect.value);
  }));
  colorSelect.addEventListener("change", () => updateColor(colorSelect.value));
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (drag?.id === event.pointerId) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      drag.distance += Math.hypot(dx, dy);
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (drag.distance > 4) {
        showPoint(undefined);
        rotate(dx * 0.008, dy * 0.008);
      }
    } else if (!drag) {
      showPoint(closest(event));
    }
  });
  canvas.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const point = drag.distance <= 4 ? closest(event) : undefined;
    drag = undefined;
    if (point) openPhoto(point.photo);
  });
  canvas.addEventListener("lostpointercapture", () => { drag = undefined; });
  canvas.addEventListener("pointerleave", () => showPoint(undefined));
  canvas.addEventListener("wheel", event => {
    if (document.activeElement !== canvas) return;
    event.preventDefault();
    zoom(Math.exp(-Math.max(-180, Math.min(180, event.deltaY)) * 0.004));
  }, { passive: false });
  canvas.addEventListener("keydown", event => {
    const steps = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
    if (steps[event.key]) rotate(...steps[event.key]);
    else if (event.key === "+" || event.key === "=") zoom(1.16);
    else if (event.key === "-") zoom(1 / 1.16);
    else return;
    event.preventDefault();
  });
  find("space-zoom-in").addEventListener("click", () => zoom(1.16));
  find("space-zoom-out").addEventListener("click", () => zoom(1 / 1.16));
  find("space-reset").addEventListener("click", () => {
    Object.assign(view, startView);
    draw();
  });
  new ResizeObserver(draw).observe(canvas);

  return selected => {
    selection = selected;
    panel.hidden = selection.length < 3;
    if (panel.hidden) {
      points = [];
      targets = [];
      return;
    }
    const retained = dimensions.filter(model => selection.includes(model));
    dimensions = [...retained, ...selection.filter(model => !retained.includes(model))].slice(0, 3);
    selectors.forEach((select, index) => {
      select.replaceChildren(...selection.map(model => new Option(model.label, model.key)));
      select.value = dimensions[index].key;
    });
    updateColor(colorModel?.key);
  };
}
