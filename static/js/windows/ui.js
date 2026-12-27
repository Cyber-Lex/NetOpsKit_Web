// Pièces d'interface du module Windows : aperçu de code, comparaison, listes réordonnables, données enregistrées
import { api, button, copy, dialog, emit, h, input } from "../core.js";

// Éléments enregistrés sur le serveur et favoris
export const D = { items: [], favourites: new Set() };
export async function refreshItems() { const data = await api("GET", "windows"); D.items = data.items; D.favourites = new Set(data.favourites); emit("windows-items"); }
export const ofKind = kind => D.items.filter(item => item.kind === kind);
export const freeName = (kind, wanted) => { let name = wanted, number = 2; while (ofKind(kind).some(item => item.name === name)) name = `${wanted.slice(0, 90)} (${number++})`; return name; };
export async function toggleFavourite(id) { const next = new Set(D.favourites); next.delete(id) || next.add(id); await api("PUT", "windows/favourites", [...next]); D.favourites = next; emit("windows-items"); }
export function star(id, name) {
  const draw = () => { const active = D.favourites.has(id); el.setAttribute("aria-pressed", active); el.textContent = active ? "★" : "☆"; };
  const el = button("☆", event => { event.preventDefault(); return toggleFavourite(id).then(draw); }, "plain star");
  el.setAttribute("aria-label", `Favori : ${name}`);
  draw();
  return el;
}

const RULES = {
  xml: /(?<c><!--.*?-->)|(?<k><[/?]?[\w:.-]+|[/?]?>)|(?<s>"[^"]*")|(?<v>&#?\w+;)/g,
  ps1: /(?<c>#.*$)|(?<s>'(?:[^']|'')*'|"(?:[^"`]|`.)*")|(?<v>\$[\w:]+|%\w+%)|(?<k>\b(?:if|else|elseif|foreach|while|function|param|try|catch|finally|throw|return|switch|exit|in)\b|\b[A-Z]\w+-[A-Z]\w+\b)|(?<n>(?<![\w.])-?\d+\b)/g,
  cmd: /(?<c>^\s*(?:rem\b|::).*$)|(?<s>"[^"]*")|(?<v>%%?~?\w+%?)|(?<k>\b(?:if|not|exist|defined|errorlevel|for|in|do|call|goto|set|echo|exit|start|setlocal|pause)\b|^:\w+)/gi,
  reg: /(?<c>^;.*$)|(?<k>^\[.*\]$)|(?<s>"[^"]*")|(?<v>\b(?:dword|hex)\b)/g,
  json: /(?<k>"[^"]*"(?=\s*:))|(?<s>"(?:[^"\\]|\\.)*")|(?<v>\b(?:true|false|null)\b)|(?<n>-?\b\d+\b)/g,
};
RULES.bat = RULES.cmd;
function colour(line, language) {
  const out = [], rule = RULES[language];
  let end = 0;
  if (rule) for (const match of line.matchAll(rule)) {
    if (!match[0]) continue;
    out.push(line.slice(end, match.index), h("span", { class: `tk-${Object.keys(match.groups).find(key => match.groups[key] !== undefined)}` }, match[0]));
    end = match.index + match[0].length;
  }
  return [...out, line.slice(end)];
}

/** Aperçu en lecture seule : couleurs, numéros de ligne, recherche, copie, téléchargement et plein écran */
export function codeView({ label, onCopy, onSave, extra = [] }) {
  const body = h("div", { class: "code-view", tabindex: 0, role: "region", "aria-label": label }), count = h("span", { class: "soft num", role: "status" });
  const find = h("input", { type: "search", placeholder: "Chercher", "aria-label": `Chercher dans : ${label}` });
  let lines = [], hits = [], at = -1, language = "";
  const search = () => {
    const word = find.value.toLowerCase();
    hits.forEach(index => body.children[index]?.classList.remove("hit", "current"));
    hits = word ? lines.flatMap((line, index) => line.toLowerCase().includes(word) ? [index] : []) : [];
    hits.forEach(index => body.children[index].classList.add("hit"));
    at = Math.min(at, hits.length - 1);
    count.textContent = word ? `${hits.length ? at + 1 : 0} sur ${hits.length}` : "";
  };
  const go = step => {
    if (!hits.length) return;
    body.children[hits[at]]?.classList.remove("current");
    at = (at + step + hits.length) % hits.length;
    const line = body.children[hits[at]];
    line.classList.add("current");
    body.scrollTop = line.offsetTop - body.clientHeight / 2;
    count.textContent = `${at + 1} sur ${hits.length}`;
  };
  find.addEventListener("input", () => { at = -1; search(); go(1); });
  find.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); go(event.shiftKey ? -1 : 1); } });
  const expand = open => { root.classList.toggle("full-view", open); full.textContent = open ? "Quitter le plein écran" : "Plein écran"; };
  const full = button("Plein écran", () => expand(!root.classList.contains("full-view")));
  const root = h("div", { class: "viewer" }, h("div", { class: "row" }, find, count, onCopy !== false && button("Copier", () => (onCopy || copy)(lines.join("\n"))), onSave && button("Télécharger", () => onSave(lines.join("\n"))), full, extra), body);
  root.addEventListener("keydown", event => { if (event.key === "Escape" && root.classList.contains("full-view")) { event.stopPropagation(); expand(false); full.focus(); } });
  return Object.assign(root, {
    expand: () => { expand(true); full.focus(); },
    set(text, kind) {
      const next = text.replaceAll("\r", "").split("\n"), same = kind === language;
      // Seules les lignes changées sont redessinées
      let head = 0, tail = 0;
      if (same) { while (head < lines.length && head < next.length && lines[head] === next[head]) head++; while (tail < lines.length - head && tail < next.length - head && lines[lines.length - 1 - tail] === next[next.length - 1 - tail]) tail++; }
      const old = [...body.children].slice(head, body.children.length - tail), after = body.children[body.children.length - tail] || null;
      old.forEach(line => line.remove());
      const fresh = document.createDocumentFragment();
      for (const line of next.slice(head, next.length - tail)) fresh.append(h("div", {}, colour(line, kind)));
      body.insertBefore(fresh, tail ? after : null);
      lines = next; language = kind;
      if (find.value) search();
    },
  });
}

/** Différences ligne à ligne : [[" " | "-" | "+", ligne]] */
export function diff(before, after) {
  const a = before.replaceAll("\r", "").split("\n"), b = after.replaceAll("\r", "").split("\n");
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail), middle = [];
  // shortcut: au-delà de 4 millions de comparaisons, tout le milieu est montré comme remplacé ; à revoir si des fichiers de plus de 2000 lignes changent souvent
  if (x.length * y.length > 4e6) middle.push(...x.map(line => ["-", line]), ...y.map(line => ["+", line]));
  else {
    const width = y.length + 1, size = new Uint16Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) size[i * width + j] = x[i] === y[j] ? size[(i + 1) * width + j + 1] + 1 : Math.max(size[(i + 1) * width + j], size[i * width + j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { middle.push([" ", x[i++]]); j++; }
      else if (j >= y.length || i < x.length && size[(i + 1) * width + j] >= size[i * width + j + 1]) middle.push(["-", x[i++]]);
      else middle.push(["+", y[j++]]);
    }
  }
  return [...a.slice(0, head).map(line => [" ", line]), ...middle, ...a.slice(a.length - tail).map(line => [" ", line])];
}
export function showDiff(title, before, after) {
  const all = diff(before, after), near = all.map((_, index) => all.slice(Math.max(0, index - 2), index + 3).some(([mark]) => mark !== " ")), changed = all.filter(([mark]) => mark !== " ").length;
  const lines = [];
  all.forEach(([mark, line], index) => { if (near[index]) lines.push(h("div", { class: { "+": "added", "-": "removed" }[mark] || "" }, `${mark} ${line}`)); else if (near[index - 1]) lines.push(h("div", { class: "soft" }, "…")); });
  dialog(title, changed ? h("div", { class: "code-view plain-lines", tabindex: 0 }, lines) : h("p", {}, "Aucune différence."), [], true, "Fermer");
}

/** Liste réordonnable : à la souris par la poignée, au clavier par les boutons Monter et Descendre */
export function sortable(items, render, move) {
  let dragged = null;
  const list = h("ol", { class: "sortable" }, items.map((item, index) => {
    const handle = h("span", { class: "handle", draggable: "true", "aria-hidden": "true", title: "Glisser pour déplacer" }, "⠿");
    const step = (label, shift) => { const el = button(shift < 0 ? "↑" : "↓", () => { move(index, index + shift); }, "plain"); el.setAttribute("aria-label", `${label} l'élément ${index + 1}`); el.dataset.step = `${index}:${shift}`; el.disabled = index + shift < 0 || index + shift >= items.length; return el; };
    const row = h("li", {}, handle, h("div", { class: "sortable-body" }, render(item, index)), h("div", { class: "steps" }, step("Monter", -1), step("Descendre", 1)));
    handle.addEventListener("dragstart", event => { dragged = index; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", ""); event.dataTransfer.setDragImage(row, 10, 10); });
    handle.addEventListener("dragend", () => { dragged = null; list.querySelectorAll(".over").forEach(el => el.classList.remove("over")); });
    row.addEventListener("dragover", event => { if (dragged === null) return; event.preventDefault(); list.querySelectorAll(".over").forEach(el => el.classList.remove("over")); row.classList.add("over"); });
    row.addEventListener("drop", event => { if (dragged === null) return; event.preventDefault(); if (dragged !== index) move(dragged, index); });
    return row;
  }));
  return list;
}
export const moved = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };

export const mark = level => ({ error: "bad", warn: "warn", info: "soft", tip: "soft" })[level];
export const debounce = (action, delay) => { let timer; return Object.assign((...args) => { clearTimeout(timer); timer = setTimeout(() => action(...args), delay); }, { cancel: () => clearTimeout(timer) }); };
export const words = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const searchBox = (label, action) => input("", { type: "search", placeholder: label, "aria-label": label, oninput: event => action(event.target.value) });
