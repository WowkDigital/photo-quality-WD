import { compare, showComparison } from "./comparison.js";

const gallery = document.querySelector("#gallery");
const order = document.querySelector("#order");
const detail = document.querySelector("#detail");
const summary = document.querySelector("#summary");
const number = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rank = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });
const names = new Intl.Collator("pl", { numeric: true });
let photos = [];
let paired = new Map();

function displayScores(element, photo) {
  const score = (name, value, cssClass) => {
    const node = document.createElement("strong");
    node.className = cssClass;
    node.textContent = `${name} ${Number.isFinite(value) ? number.format(value) : "—"}`;
    return node;
  };
  element.replaceChildren(score("NIMA", photo.score, "nima"), score("SigLIP", photo.siglip_score, "siglip"));
}

function openPhoto(photo) {
  if (!photo.preview) return;
  document.querySelector("#detail-image").src = photo.preview;
  document.querySelector("#detail-image").alt = photo.name;
  document.querySelector("#detail-name").textContent = photo.name;
  const row = paired.get(photo.id);
  document.querySelector("#detail-ranks").textContent = row
    ? `Percentyle · NIMA ${rank.format(row.nimaRank)} · SigLIP ${rank.format(row.siglipRank)}`
    : "";
  displayScores(document.querySelector("#detail-score"), photo);
  detail.showModal();
}

function render() {
  const sort = order.value;
  const field = sort.startsWith("siglip") ? "siglip_score" : "score";
  const getValue = photo => {
    const row = paired.get(photo.id);
    if (sort === "rank-gap") return row?.rankGap;
    if (sort === "score-gap") return row?.scoreGap;
    if (sort.startsWith("mean")) return row?.meanScore;
    return photo[field];
  };
  const sorted = [...photos].sort((a, b) => {
    if (sort === "name") return names.compare(a.name, b.name);
    const left = getValue(a);
    const right = getValue(b);
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      return Number(!Number.isFinite(left)) - Number(!Number.isFinite(right)) || names.compare(a.name, b.name);
    }
    const difference = sort.endsWith("asc") ? left - right : right - left;
    return difference || names.compare(a.name, b.name);
  });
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
    const row = paired.get(photo.id);
    if (row) {
      const percentiles = document.createElement("span");
      percentiles.className = "card-percentiles";
      percentiles.textContent = `Percentyl · NIMA ${rank.format(row.nimaRank)} · SigLIP ${rank.format(row.siglipRank)}`;
      caption.append(percentiles);
      if (sort.startsWith("mean")) {
        const average = document.createElement("span");
        average.className = "card-mean";
        average.textContent = `Średnia ocen ${number.format(row.meanScore)}`;
        caption.append(average);
      }
    }
    card.append(media, caption);
    return card;
  }));
}

order.addEventListener("change", render);
const tabs = document.querySelectorAll(".tabs button");
for (const tab of tabs) {
  tab.addEventListener("click", () => {
    for (const button of tabs) {
      button.setAttribute("aria-pressed", button === tab);
      document.getElementById(button.getAttribute("aria-controls")).hidden = button !== tab;
    }
  });
}

async function load() {
  try {
    const response = await fetch("results.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(response.statusText);
    const data = await response.json();
    photos = data.photos;
    const comparison = compare(photos);
    paired = new Map(comparison.rows.map(row => [row.photo.id, row]));
    summary.textContent = photos.length
      ? `NIMA (AVA) i SigLIP V2.5 · Obie oceny dla ${comparison.rows.length} z ${photos.length} zdjęć`
      : "Folder nie zawiera obsługiwanych zdjęć.";
    document.querySelector("#folder").textContent = data.folder;
    render();
    showComparison(comparison, openPhoto);
  } catch (error) {
    summary.textContent = "Nie udało się wczytać wyników.";
    console.error(error);
  }
}

load();
