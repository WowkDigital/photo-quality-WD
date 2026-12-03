import { format } from "./comparison.js";
import { preparePhotoHistogram } from "./visualizations.js";

const find = id => document.getElementById(id);
const signed = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

export function nearestPhoto(candidates, target, preferred) {
  let nearest, distance = Infinity;
  for (const { photo, value } of candidates) {
    const difference = Math.abs(value - target);
    if (difference < distance || (difference === distance && photo.id === preferred)) {
      nearest = photo;
      distance = difference;
    }
  }
  return nearest;
}

export function preparePhotoAnalysis(distributions) {
  const panel = find("photo-analysis"), canvas = find("analysis-histogram");
  const currentSelect = find("analysis-photo"), baseSelect = find("analysis-base"), axisSelect = find("analysis-axis");
  const slider = find("analysis-slider"), image = find("analysis-image"), scale = find("calibration-mode");
  const previous = find("analysis-prev"), next = find("analysis-next"), clear = find("analysis-clear");
  const chart = preparePhotoHistogram(distributions, "analysis");
  let photos = [], byId = new Map(), current, base, candidates = [];
  let pointer, frame = 0, pendingValue;

  const axes = chart.entries();
  axisSelect.replaceChildren(...axes.map(entry => new Option(entry.label, entry.key)));

  function deltaCell(row, value, unit) {
    const cell = row.insertCell();
    cell.textContent = Number.isFinite(value) ? signed.format(value) + unit : "—";
    if (Math.abs(value) >= 0.005) cell.className = value > 0 ? "analysis-delta-positive" : "analysis-delta-negative";
  }

  function renderComparison(entries) {
    find("analysis-base-info").textContent = base
      ? "Baza: " + base.name + " · kwadraty oznaczają bazę, kółka bieżące zdjęcie. Różnica to bieżące minus baza."
      : "Wybierz bazę z listy albo użyj bieżącego zdjęcia.";
    clear.hidden = !base;
    const table = find("analysis-deltas");
    table.replaceChildren();
    for (const entry of entries) {
      const row = table.insertRow();
      const name = row.insertCell();
      name.textContent = entry.label;
      name.style.color = entry.color;
      const actual = entry.positions.get(current.id);
      const reference = entry.positions.get(base?.id);
      row.insertCell().textContent = format(actual);
      row.insertCell().textContent = format(reference);
      deltaCell(row, actual - reference, scale.value === "ranks" ? " p.p." : " pkt");
      const comparable = Number.isFinite(actual) && Number.isFinite(reference);
      deltaCell(row, comparable ? entry.percentiles.get(current.id) - entry.percentiles.get(base?.id) : NaN, " p.p.");
    }
  }

  function render() {
    if (!current) return;
    if (image.dataset.photo !== current.id) {
      image.src = current.preview;
      image.alt = current.name;
      image.dataset.photo = current.id;
      find("analysis-name").textContent = current.name;
    }
    const index = photos.indexOf(current);
    currentSelect.value = current.id;
    find("analysis-count").textContent = (index + 1) + " / " + photos.length;
    previous.disabled = index <= 0;
    next.disabled = index < 0 || index >= photos.length - 1;
    const entries = chart.entries();
    const axis = entries.find(entry => entry.key === axisSelect.value) ?? entries[0];
    const value = axis.positions.get(current.id);
    chart.show(current, { base, active: axis.key });
    const low = candidates[0]?.value;
    const high = candidates.at(-1)?.value;
    slider.min = low ?? 0;
    slider.max = high ?? 1;
    slider.value = Number.isFinite(value) ? value : low ?? 0;
    slider.disabled = !candidates.length || low === high;
    slider.style.setProperty("--active-series", axis.color);
    slider.setAttribute("aria-valuetext", Number.isFinite(value) ? format(value) : "Brak oceny");
    find("analysis-axis-value").textContent = format(value);
    renderComparison(entries);
  }

  function setPhoto(photo) {
    if (!photo || photo === current) return;
    current = photo;
    render();
  }

  function rebuildCandidates() {
    const entries = chart.entries();
    for (const option of axisSelect.options) {
      const entry = entries.find(series => series.key === option.value);
      option.disabled = !photos.some(photo => entry.positions.has(photo.id));
    }
    const preferred = [...axisSelect.options].find(option => option.value === axisSelect.value && !option.disabled)
      ?? [...axisSelect.options].find(option => !option.disabled);
    if (!preferred) {
      candidates = [];
      return;
    }
    axisSelect.value = preferred.value;
    const axis = entries.find(entry => entry.key === preferred.value);
    candidates = photos.flatMap(photo => {
      const value = axis.positions.get(photo.id);
      return Number.isFinite(value) ? [{ photo, value }] : [];
    }).sort((a, b) => a.value - b.value);
  }

  function setPhotos(sorted) {
    photos = sorted.filter(photo => photo.preview);
    byId = new Map(photos.map(photo => [photo.id, photo]));
    current = byId.get(current?.id) ?? photos[0];
    base = byId.get(base?.id);
    currentSelect.replaceChildren(...photos.map(photo => new Option(photo.name, photo.id)));
    baseSelect.replaceChildren(new Option("Wybierz zdjęcie", ""), ...photos.map(photo => new Option(photo.name, photo.id)));
    baseSelect.value = base?.id ?? "";
    find("analysis-empty").hidden = !!photos.length;
    find("analysis-content").hidden = !photos.length;
    rebuildCandidates();
    render();
  }

  function browse(offset) {
    if (!current) return;
    setPhoto(photos[photos.indexOf(current) + offset]);
  }

  function seek(target) {
    if (Number.isFinite(target)) setPhoto(nearestPhoto(candidates, target, current?.id));
  }

  function setBase(photo) {
    base = photo;
    baseSelect.value = base?.id ?? "";
    render();
  }

  currentSelect.addEventListener("change", () => setPhoto(byId.get(currentSelect.value)));
  baseSelect.addEventListener("change", () => setBase(byId.get(baseSelect.value)));
  previous.addEventListener("click", () => browse(-1));
  next.addEventListener("click", () => browse(1));
  find("analysis-pin").addEventListener("click", () => setBase(current));
  clear.addEventListener("click", () => setBase(undefined));
  scale.addEventListener("change", () => {
    rebuildCandidates();
    render();
  });
  axisSelect.addEventListener("change", () => {
    chart.reveal(axisSelect.value);
    rebuildCandidates();
    render();
  });
  slider.addEventListener("input", () => {
    chart.reveal(axisSelect.value);
    seek(slider.valueAsNumber);
  });
  slider.addEventListener("change", render);
  slider.addEventListener("keydown", event => {
    if (!current || !["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    const value = chart.entries().find(entry => entry.key === axisSelect.value).positions.get(current.id);
    const ascending = event.key === "ArrowRight" || event.key === "ArrowUp";
    const step = ascending ? candidates.find(item => item.value > value) : candidates.findLast(item => item.value < value);
    event.preventDefault();
    chart.reveal(axisSelect.value);
    setPhoto((step ?? (!Number.isFinite(value) ? candidates[0] : undefined))?.photo);
  });
  document.addEventListener("keydown", event => {
    if (panel.hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || event.target.closest("input, select, textarea, [contenteditable], dialog")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      browse(event.key === "ArrowLeft" ? -1 : 1);
    }
  });

  function seekAt(event) {
    const rect = canvas.getBoundingClientRect();
    const pixel = (event.clientX - rect.left) * canvas.clientWidth / rect.width;
    return chart.valueAt(pixel);
  }

  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || !candidates.length) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    chart.reveal(axisSelect.value);
    render();
    seek(seekAt(event));
  });
  canvas.addEventListener("pointermove", event => {
    if (pointer !== event.pointerId) return;
    pendingValue = seekAt(event);
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      seek(pendingValue);
    });
  });
  function stopDrag() {
    cancelAnimationFrame(frame);
    frame = 0;
    pointer = undefined;
  }
  canvas.addEventListener("pointerup", event => {
    if (pointer !== event.pointerId) return;
    seek(seekAt(event));
    stopDrag();
  });
  canvas.addEventListener("lostpointercapture", stopDrag);

  return { setPhotos, showPhoto: photo => setPhoto(byId.get(photo.id)) };
}
