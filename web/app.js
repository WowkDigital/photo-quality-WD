import { mean, models, ranks, showComparison } from "./comparison.js";
import { photoDistributionStore, preparePhotoHistogram, prepareSpacePlot } from "./visualizations.js";
import { preparePhotoAnalysis } from "./photo-analysis.js";

const gallery = document.querySelector("#gallery");
const sortForm = document.querySelector("#gallery-sort");
const sortMode = document.querySelector("#sort-mode");
const modelChoices = document.querySelector("#model-choices");
const averageScale = document.querySelector("#average-scale");
const sortInfo = document.querySelector("#sort-info");
const detail = document.querySelector("#detail");
const summary = document.querySelector("#summary");
const number = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rank = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });
const names = new Intl.Collator("pl", { numeric: true });
let photos = [];
const percentiles = new Map();
let singleModel = "nima";
const selectedModels = new Set(["nima", "siglip", "topiq"]);
let detailHistogram, analysis, detailPhoto;

function displayScores(element, photo) {
  element.replaceChildren(...models.map(({ key, label, field }) => {
    const node = document.createElement("strong");
    node.className = key;
    node.textContent = `${label} ${Number.isFinite(photo[field]) ? number.format(photo[field]) : "—"}`;
    return node;
  }));
}

function displayPercentiles(element, photo) {
  const labels = models.flatMap(({ key, label }) => {
    const value = percentiles.get(key)?.get(photo.id);
    return Number.isFinite(value) ? [`${label} ${rank.format(value)}`] : [];
  });
  element.textContent = labels.length ? `Percentyle · ${labels.join(" · ")}` : "";
}

function openPhoto(photo) {
  if (!photo.preview) return;
  detailPhoto = photo;
  document.querySelector("#detail-image").src = photo.preview;
  document.querySelector("#detail-image").alt = photo.name;
  document.querySelector("#detail-name").textContent = photo.name;
  displayPercentiles(document.querySelector("#detail-ranks"), photo);
  displayScores(document.querySelector("#detail-score"), photo);
  detail.showModal();
  detail.scrollTop = 0;
  detailHistogram.show(photo);
}

function renderChoices() {
  const mode = sortMode.value;
  document.querySelector("#sort-models").hidden = mode === "name";
  document.querySelector("#average-scale-field").hidden = mode !== "average";
  document.querySelector("#sort-desc").textContent = mode === "name" ? "Z → A" : "Malejąco ↓";
  document.querySelector("#sort-asc").textContent = mode === "name" ? "A → Z" : "Rosnąco ↑";
  modelChoices.replaceChildren(...models.map(({ key, label }) => {
    const choice = document.createElement("label"), input = document.createElement("input"), title = document.createElement("span");
    choice.className = "choice " + key;
    input.type = mode === "model" ? "radio" : "checkbox";
    input.name = "model";
    input.value = key;
    input.checked = mode === "model" ? key === singleModel : selectedModels.has(key);
    title.textContent = label;
    choice.append(input, title);
    return choice;
  }));
}

function render() {
  const mode = sortMode.value;
  const direction = sortForm.elements.direction.value === "asc" ? 1 : -1;
  const chosen = models.filter(({ key }) => mode === "model" ? key === singleModel : selectedModels.has(key));
  const combined = mode === "average" || mode === "spread";
  const canAverageRaw = !chosen.some(({ key }) => key === "musiq");
  averageScale.querySelector('option[value="raw"]').disabled = !canAverageRaw;
  if (!canAverageRaw) averageScale.value = "percentiles";
  const isRaw = mode === "average" && averageScale.value === "raw";
  const values = new Map();
  let valueLabel = "";

  if (combined && chosen.length >= 2) {
    const complete = photos.filter(photo => chosen.every(({ field }) => Number.isFinite(photo[field])));
    const modelRanks = isRaw ? [] : chosen.map(({ field }) => ranks(complete, field));
    for (const photo of complete) {
      const scores = isRaw ? chosen.map(({ field }) => photo[field]) : modelRanks.map(rankMap => rankMap.get(photo.id));
      values.set(photo.id, mode === "spread" ? Math.max(...scores) - Math.min(...scores) : mean(scores));
    }
    valueLabel = mode === "spread" ? "Różnica percentyli" : isRaw ? "Średnia ocen" : "Średnia percentyli";
    const scaleNote = mode === "average" && !canAverageRaw ? " Z MUSIQ średnia jest liczona z percentyli." : "";
    sortInfo.textContent = `${complete.length} z ${photos.length} zdjęć ma wyniki wszystkich wybranych modeli.` + scaleNote;
  } else {
    sortInfo.textContent = combined ? "Wybierz co najmniej dwa modele." : "";
  }

  const getValue = mode === "model" ? photo => photo[chosen[0].field] : photo => values.get(photo.id);
  const sorted = [...photos].sort((a, b) => {
    if (mode === "name") return direction * names.compare(a.name, b.name);
    const left = getValue(a);
    const right = getValue(b);
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      return Number(!Number.isFinite(left)) - Number(!Number.isFinite(right)) || names.compare(a.name, b.name);
    }
    const difference = direction * (left - right);
    return difference || names.compare(a.name, b.name);
  });
  analysis?.setPhotos(sorted);
  gallery.replaceChildren(...sorted.map((photo) => {
    const card = document.createElement(photo.preview ? "button" : "article");
    card.className = "card";

    const media = document.createElement("span");
    media.className = "media";
    if (photo.thumbnail) {
      const image = new Image();
      image.loading = "lazy";
      image.alt = "";
      image.src = photo.thumbnail;
      media.append(image);
      card.type = "button";
      card.addEventListener("click", () => openPhoto(photo));
    } else {
      media.textContent = "Nie można odczytać zdjęcia";
      media.title = photo.error || "";
    }

    const caption = document.createElement("span");
    caption.className = "caption";
    const name = document.createElement("span");
    name.textContent = photo.name;
    name.title = photo.name;
    const scores = document.createElement("span");
    scores.className = "scores";
    displayScores(scores, photo);
    caption.append(name, scores);
    const percentiles = document.createElement("span");
    percentiles.className = "card-percentiles";
    displayPercentiles(percentiles, photo);
    if (percentiles.textContent) caption.append(percentiles);
    if (valueLabel && values.has(photo.id)) {
      const average = document.createElement("span");
      average.className = "card-mean";
      average.textContent = `${valueLabel} ${number.format(values.get(photo.id))}${mode === "spread" ? " p.p." : ""}`;
      caption.append(average);
    }
    card.append(media, caption);
    return card;
  }));
}

sortForm.addEventListener("submit", event => event.preventDefault());
sortForm.addEventListener("change", event => {
  const input = event.target;
  if (input === sortMode) {
    renderChoices();
  } else if (input.name === "model") {
    if (input.type === "radio") singleModel = input.value;
    else if (input.checked) selectedModels.add(input.value);
    else selectedModels.delete(input.value);
  }
  render();
});
const tabs = document.querySelectorAll(".tabs button");
for (const tab of tabs) {
  tab.addEventListener("click", () => {
    for (const button of tabs) {
      button.setAttribute("aria-pressed", button === tab);
      document.getElementById(button.getAttribute("aria-controls")).hidden = button !== tab;
    }
  });
}
document.querySelector("#detail-open-analysis").addEventListener("click", () => {
  if (!analysis || !detailPhoto) return;
  detail.close();
  document.querySelector("#analysis-tab").click();
  analysis.showPhoto(detailPhoto);
  document.querySelector("#analysis-photo").focus();
});

async function load() {
  try {
    const response = await fetch("results.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(response.statusText);
    const data = await response.json();
    photos = data.photos;
    for (const { key, field } of models) {
      percentiles.set(key, ranks(photos.filter(photo => Number.isFinite(photo[field])), field));
    }
    summary.textContent = photos.length
      ? `${photos.length} zdjęć · ${models.map(({ label, field }) =>
        `${label} ${photos.filter(photo => Number.isFinite(photo[field])).length}`).join(" · ")}`
      : "Folder nie zawiera obsługiwanych zdjęć.";
    document.querySelector("#folder").textContent = data.folder;
    const distributions = photoDistributionStore(photos, percentiles);
    detailHistogram = preparePhotoHistogram(distributions, "detail");
    analysis = preparePhotoAnalysis(distributions);
    renderChoices();
    render();
    showComparison(photos, openPhoto, prepareSpacePlot(photos, openPhoto));
  } catch (error) {
    summary.textContent = "Nie udało się wczytać wyników.";
    console.error(error);
  }
}

load();
