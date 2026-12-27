// Outils communs : éléments, appels au serveur, état partagé, fenêtres, journaux d'opérations
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "value" || key === "checked") el[key] = value;
    else if (key.startsWith("aria-")) el.setAttribute(key, value);
    else if (value === true) el.setAttribute(key, "");
    else if (value !== false && value != null) el.setAttribute(key, value);
  }
  el.append(...children.flat(3).filter(child => child != null && child !== false));
  if (tag === "select" && "value" in props) el.value = props.value;
  return el;
}

export function svg(tag, attributes = {}, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

export const COLORS = {
  SSH: "#dcdccf", Console: "#8fd0ee", Base: "#d2b96a", Switch: "#8fbf5a", CME: "#f0953f", Stormshield: "#7aa7ec", Maintenance: "#b8a0e2",
  "Mise à jour": "#4fc0b0", TFTP: "#cb9068", Syslog: "#ead94c", Supervision: "#e48bb3", Ansible: "#a5e3c0", "Déploiement Windows": "#9fa8f5",
  Accueil: "#d2b96a", Inventaire: "#d2b96a", Historique: "#d2b96a", Paramètres: "#d2b96a",
};
export const KIND_COLORS = { PC: "#dcdccf", Routeur: "#f0953f", Switch: "#8fbf5a", "Switch L3": "#4fc0b0", Firewall: "#b8a0e2", Serveur: "#7aa7ec", Autre: "#b1b3a2" };

// Grille de 24 : [surface teintée, traits]. Le combiné, la clé et l'horloge suivent Feather Icons (licence MIT)
const ICONS = {
  SSH: ["M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M6.5 9l3 3-3 3M12.5 15.5h5"],
  Console: ["M4 6h16a2 2 0 0 1 2 2.5l-1.8 8a2 2 0 0 1-2 1.5H5.8a2 2 0 0 1-2-1.5L2 8.5A2 2 0 0 1 4 6z", "M7 10.5h.01M12 10.5h.01M17 10.5h.01M9.5 14h.01M14.5 14h.01"],
  Base: ["M5 2h9l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V3a1 1 0 0 1 1-1z", "M14 2v6h6M8 13h8M8 17h5"],
  Switch: ["M3 13h18a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z", "M6 17h.01M10 17h.01M14 17h.01M18 17h.01M3 6h18M6 3L3 6l3 3M18 3l3 3-3 3"],
  CME: ["M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z", ""],
  Stormshield: ["M12 2l8 3v7c0 5-3.5 8.3-8 10-4.5-1.7-8-5-8-10V5z", "M4.5 9h15M5.5 15h13M12 9v6M8.5 4v5M15.5 4v5"],
  Maintenance: ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z", ""],
  "Mise à jour": ["M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M12 15.5V9M9 11.5l3-3 3 3M9 5V2M15 5V2M9 22v-3M15 22v-3M5 9H2M5 15H2M22 9h-3M22 15h-3"],
  TFTP: ["M4 4h5l2.5 3H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M9 17v-6M7 13l2-2 2 2M15 11v6M13 15l2 2 2-2"],
  Syslog: ["M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M6.5 8h.01M6.5 12h.01M6.5 16h.01M10.5 8h7M10.5 12h7M10.5 16h4"],
  Supervision: ["M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6z", "M12 8v4M5 16v-4h14v4"],
  Ansible: ["M6 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M8 3v18M12 8.5v7l5-3.5z"],
  "Déploiement Windows": ["M3 3h18v13H3z", "M8 21h8M12 16v5M12 6v6.5M9.5 10l2.5 2.5 2.5-2.5"],
  Région: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M2 12h20M12 2c3 3 4 6.5 4 10s-1 7-4 10c-3-3-4-6.5-4-10s1-7 4-10z"],
  Disque: ["M12 3c5 0 8 1.3 8 3v12c0 1.7-3 3-8 3s-8-1.3-8-3V6c0-1.7 3-3 8-3z", "M4 6c0 1.7 3 3 8 3s8-1.3 8-3M4 12c0 1.7 3 3 8 3s8-1.3 8-3"],
  Comptes: ["M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM2 21c0-4 3-7 7-7s7 3 7 7z", "M16 3.5a4 4 0 0 1 0 7M18.5 14.5c2 1 3.5 3.5 3.5 6.5"],
  Apparence: ["M12 2.5a9.5 9.5 0 1 0 0 19c1.5 0 2-1 1.5-2-.8-1.800.3-3.5 2.5-3.5h2.5c2 0 3-1.5 3-3.5 0-5.5-4.3-10-9.5-10z", "M7.5 11.5h.01M10 7.5h.01M14.5 7h.01M17.5 10.5h.01"],
  Applications: ["M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z", ""],
  Fonctionnalités: ["M12 2l9 5v10l-9 5-9-5V7z", "M3 7l9 5 9-5M12 12v10"],
  Confidentialité: ["M5 10h14v11H5z", "M8 10V7a4 4 0 0 1 8 0v3M12 14.5v2.5"],
  Logiciels: ["M3 15h18v6H3z", "M12 3v9M8 8.5l4 4 4-4M17 18h.01"],
  Scripts: ["M4 3h16v18H4z", "M9.5 9L7 12l2.5 3M14.5 9l2.5 3-2.5 3"],
  Résumé: ["M5 3h14v19H5z", "M8.5 9l1.5 1.5L12.5 8M8.5 15.5L10 17l2.5-2.5M15 10h1M15 16h1"],
  Accueil: ["M4 10l8-7 8 7v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z", "M9.5 21v-7h5v7"],
  Inventaire: ["M3 3h18v7H3zM3 14h18v7H3z", "M7 6.5h.01M7 17.5h.01M12 6.5h5M12 17.5h5"],
  Historique: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 6v6l4 2"],
  Paramètres: ["M9 4h4v5H9zM14 15h4v5h-4z", "M2 6.5h7M13 6.5h9M2 17.5h12M18 17.5h4"],
  PC: ["M3 4h18v12H3z", "M8 21h8M12 16v5"],
  Routeur: ["M12 5c5.5 0 9 1.6 9 3.5v7c0 1.9-3.5 3.5-9 3.5s-9-1.6-9-3.5v-7C3 6.6 6.5 5 12 5z", "M3 8.5C3 10.4 6.5 12 12 12s9-1.6 9-3.5M8 8.5h8"],
  "Switch L3": ["M3 5h18v14H3z", "M7 9.5h10M14.5 7l2.5 2.5-2.5 2.5M17 14.5H7M9.5 12L7 14.5 9.5 17"],
  Firewall: ["M3 4h18v16H3z", "M3 9.3h18M3 14.7h18M9 4v5.3M15 4v5.3M12 9.3v5.4M9 14.7V20M15 14.7V20"],
  Serveur: ["M6 2h12v20H6z", "M9.5 6h5M9.5 9.5h5M12 17.5h.01"],
  Autre: ["M5 5h14v14H5z", "M10 9.5a2 2 0 1 1 2.6 2c-.5.2-.6.5-.6 1M12 15.5h.01"],
};
export function icon(name, extra = {}) {
  const [shape, strokes] = ICONS[name];
  return svg("svg", { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true", ...extra },
    svg("g", { fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" },
      svg("path", { d: shape, fill: "currentColor", "fill-opacity": .22 }), svg("path", { d: strokes })));
}

// État partagé, tenu à jour par la liaison en direct
export const S = { devices: [], links: [], states: {}, jobs: new Map(), sessions: [], keys: [], tftp: false, syslog: false, catalogue: null };
const bus = new EventTarget();
export const on = (names, listener) => names.split(" ").forEach(name => bus.addEventListener(name, event => listener(event.detail)));
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

export async function api(method, path, body) {
  let response;
  const raw = body instanceof Blob;
  try {
    response = await fetch(`/api/${path}`, { method, body: raw ? body : body && JSON.stringify(body), headers: body && !raw ? { "Content-Type": "application/json" } : {} });
  } catch {
    throw new Error("Le serveur NetOpsKit ne répond pas.");
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "login") emit("signed-out");
  if (!response.ok) throw new Error(data.detail || `Erreur du serveur (${response.status})`);
  return data;
}

// Liaison en direct, avec l'interface d'une websocket. Si le navigateur les refuse (Safari et certificat auto-signé), passe en HTTPS ordinaire
let streaming = false;
export function live(path) {
  const link = { readyState: 0, close() {}, send() {} };
  const opened = () => { link.readyState = 1; link.onopen?.(); }, closed = () => { if (link.readyState !== 3) { link.readyState = 3; link.onclose?.(); } };
  const received = event => link.onmessage?.(event);
  let ended = false;
  function stream() {
    const source = new EventSource(`/api/stream/${path}`);
    let sending = Promise.resolve();
    link.close = () => { source.close(); closed(); };
    link.send = text => { sending = sending.then(() => api("POST", `stream/${path}`, JSON.parse(text))).catch(link.close); };  // L'un après l'autre : l'ordre des touches compte
    source.onopen = () => { streaming = true; opened(); };
    source.onmessage = received;
    source.onerror = link.close;
  }
  function websocket() {
    const socket = new WebSocket(`${location.origin.replace("http", "ws")}/ws/${path}`);
    link.close = () => { ended = true; socket.close(); };
    link.send = text => socket.send(text);
    socket.onopen = opened;
    socket.onmessage = received;
    socket.onclose = () => link.readyState === 0 && !ended ? stream() : closed();
  }
  streaming ? stream() : websocket();
  return link;
}

// Avis en bas à droite ; « popover » les garde au-dessus des fenêtres
const toasts = h("div", { class: "toasts", popover: "manual", role: "status" });
export function toast(text, level = "info") {
  if (!toasts.isConnected) document.body.append(toasts);
  if (toasts.matches(":popover-open")) toasts.hidePopover();
  toasts.showPopover();
  const item = h("div", { class: `toast ${level}` }, h("span", {}, text), h("button", { class: "plain", "aria-label": "Fermer cet avis", onclick: () => item.remove() }, "Fermer"));
  toasts.append(item);
  if (toasts.children.length > 4) toasts.firstChild.remove();
  setTimeout(() => item.remove(), level === "error" ? 12000 : 5000);
}

// Bloque le bouton pendant l'action et montre l'erreur éventuelle
export async function act(button, action) {
  if (button) button.disabled = true;
  try {
    return await action();
  } catch (error) {
    toast(error.message, "error");
  } finally {
    if (button) button.disabled = false;
  }
}
export const button = (label, action, kind = "") => h("button", { type: "button", class: kind, onclick: event => act(event.currentTarget, () => action(event)) }, label);

export function dialog(title, content, buttons = [], large = false, close = buttons.length ? "Annuler" : "Fermer") {
  const box = h("dialog", { class: large ? "large" : "", "aria-label": title }, h("h2", {}, title), content,
    h("footer", {}, h("button", { type: "button", onclick: () => box.close() }, close), buttons));
  box.addEventListener("close", () => box.remove());
  document.body.append(box);
  box.showModal();
  return box;
}
export function confirm(title, text, label, danger = true) {
  return new Promise(resolve => {
    let answer = false;
    const box = dialog(title, h("div", { class: "stack" }, typeof text === "string" ? h("p", { style: "white-space: pre-line" }, text) : text),
      [h("button", { type: "button", class: danger ? "danger" : "primary", onclick: () => { answer = true; box.close(); } }, label)]);
    box.addEventListener("close", () => resolve(answer));
  });
}
export function formDialog(title, fields, label, submit, large) {
  const form = h("form", { class: "stack", id: `f${Date.now()}` }, fields);
  const send = h("button", { class: "primary", form: form.id }, label);
  form.addEventListener("submit", event => {
    event.preventDefault();
    act(send, async () => { await submit(values(form)); box.close(); });
  });
  const box = dialog(title, form, [send], large);
  return box;
}

// Champs
export const input = (name, props = {}) => h("input", { name, autocomplete: props.type === "password" ? "new-password" : "off", ...props });
export const field = (label, control, full) => h("label", { class: full ? "field full" : "field" }, label, control);
export const check = (label, name, checked = false, props = {}) => h("label", { class: "check" }, h("input", { type: "checkbox", name, checked, ...props }), label);
export const select = (name, options, value, props = {}) => h("select", { name, ...props, ...(value != null ? { value } : {}) },
  options.map(option => Array.isArray(option) ? h("option", { value: option[0] }, option[1]) : h("option", {}, option)));
export const group = (title, ...content) => h("section", { class: "group" }, h("h2", {}, title), h("div", { class: "stack" }, content));
export function values(form) {
  const result = {};
  for (const el of form.elements) if (el.name) result[el.name] = el.type === "checkbox" ? el.checked : el.value;
  return result;
}
// Retient les réglages d'un formulaire dans ce navigateur, jamais les mots de passe
export function remember(form, key) {
  const saved = JSON.parse(localStorage.getItem(key) || "{}");
  for (const el of form.elements) if (el.name in saved && el.type !== "password") el[el.type === "checkbox" ? "checked" : "value"] = saved[el.name];
  form.addEventListener("input", () => {
    const kept = values(form);
    for (const el of form.elements) if (el.type === "password") delete kept[el.name];
    localStorage.setItem(key, JSON.stringify(kept));
  });
}

export function tabs(items) {
  const bar = h("div", { class: "tabs", role: "tablist" });
  const panels = items.map(([, content]) => h("div", { role: "tabpanel", hidden: true }, content));
  const pick = index => {
    [...bar.children].forEach((tab, i) => { tab.setAttribute("aria-selected", i === index); tab.tabIndex = i === index ? 0 : -1; panels[i].hidden = i !== index; });
    items[index][2]?.();
  };
  bar.append(...items.map(([label], index) => h("button", { type: "button", role: "tab", onclick: () => pick(index) }, label)));
  bar.addEventListener("keydown", event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = ([...bar.children].indexOf(event.target) + step + items.length) % items.length;
    pick(next);
    bar.children[next].focus();
  });
  pick(0);
  return Object.assign(h("div", {}, bar, panels), { pick });
}

export const table = (headers, rows, empty) => rows.length
  ? h("table", {}, h("thead", {}, h("tr", {}, headers.map(text => h("th", { scope: "col" }, text)))), h("tbody", {}, rows))
  : h("p", { class: "empty" }, empty);

export function status(online) {
  const [level, label, shape] = online === true ? ["ok", "En ligne", svg("circle", { cx: 6, cy: 6, r: 5, fill: "currentColor" })]
    : online === false ? ["bad", "Hors ligne", svg("path", { d: "M2 2l8 8M10 2l-8 8", stroke: "currentColor", "stroke-width": 2.4 })]
      : ["soft", "Inconnu", svg("circle", { cx: 6, cy: 6, r: 4, fill: "none", stroke: "currentColor", "stroke-width": 1.6 })];
  return h("span", { class: `state ${level}` }, svg("svg", { viewBox: "0 0 12 12", "aria-hidden": "true" }, shape), label);
}

// Mise en forme
export function size(bytes) {
  const units = ["o", "Ko", "Mo", "Go"];
  let unit = 0;
  while (bytes >= 1024 && unit < 3) { bytes /= 1024; unit++; }
  return `${bytes.toLocaleString("fr-FR", { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}
export function duration(seconds) {
  const [d, rest, m] = [Math.floor(seconds / 86400), Math.floor(seconds % 86400 / 3600), Math.floor(seconds % 3600 / 60)];
  return d ? `${d} j ${rest} h` : rest ? `${rest} h ${m} min` : m ? `${m} min` : `${Math.floor(seconds)} s`;
}
export const date = text => new Date(text.replace(" ", "T")).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
export const plural = (count, one, many = `${one}s`) => `${count.toLocaleString("fr-FR")} ${count > 1 ? many : one}`;

export function save(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain" }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function pickFile(accept, action) {
  const chooser = h("input", { type: "file", accept, onchange: () => chooser.files[0] && act(null, () => action(chooser.files[0])) });
  chooser.click();
}
// UTF-8, sinon l'encodage des anciens fichiers Windows
export async function readText(file) {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {  // Indisponible en HTTP hors localhost
    const area = h("textarea", { value: text, style: "position: fixed; opacity: 0" });
    (document.querySelector("dialog[open]") || document.body).append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  toast("Copié", "success");
}
export const showText = (name, content) => dialog(name, h("pre", { tabindex: 0 }, content),
  [button("Copier", () => copy(content)), button("Télécharger", () => save(name.includes(".") ? name : `${name}.txt`, content), "primary")], true, "Fermer");

// Choix d'un ou de plusieurs équipements
export function deviceSelect() {
  const list = h("select", { name: "device_id" });
  const fill = () => {
    const current = list.value;
    list.replaceChildren(h("option", { value: "" }, "Saisir une adresse…"), ...S.devices.map(device => h("option", { value: device.id }, `${device.name} (${device.ip})`)));
    list.value = S.devices.some(device => `${device.id}` === current) ? current : "";
  };
  const ip = h("div", { class: "fields full" }, field("Adresse", input("ip", { required: true, placeholder: "192.168.1.1" })), field("Port", input("port", { type: "number", value: 22, min: 1, max: 65535 })));
  const user = input("username", { required: true });
  const refresh = () => {
    const device = S.devices.find(item => `${item.id}` === list.value);
    ip.hidden = !!device;
    ip.querySelector("input").required = !device;
    user.required = !device?.username;
    user.placeholder = device?.username ? `${device.username} (inventaire)` : "";
    secret.placeholder = device?.has_password || device?.key_id ? "Celui de l'inventaire" : "";
  };
  const secret = input("password", { type: "password" });
  list.addEventListener("change", refresh);
  on("devices", () => { fill(); refresh(); });
  fill(); refresh();
  return Object.assign(h("div", { class: "fields" }, field("Équipement", list, true), ip, field("Identifiant", user), field("Mot de passe", secret)),
    { choose(id) { list.value = id; refresh(); } });
}
export const target = data => ({ ...data, device_id: data.device_id ? +data.device_id : null, port: +data.port || 22 });

export function devicePicker(chosen = [], ips = "", username = "") {
  const picked = new Set(chosen);
  const box = h("div", { class: "scroll", style: "max-height: 210px" });
  const all = () => h("input", { type: "checkbox", "aria-label": "Tout cocher", checked: S.devices.length > 0 && S.devices.every(device => picked.has(device.id)),
    onchange: event => { picked.clear(); if (event.target.checked) S.devices.forEach(device => picked.add(device.id)); draw(); } });
  const draw = () => box.replaceChildren(table([all(), "Équipement", "Adresse", "État"], S.devices.map(device => h("tr", {},
    h("td", {}, h("input", { type: "checkbox", "aria-label": device.name, checked: picked.has(device.id), onchange: event => { picked[event.target.checked ? "add" : "delete"](device.id); box.querySelector("th input").checked = S.devices.every(item => picked.has(item.id)); } })),
    h("td", {}, device.name), h("td", { class: "mono" }, device.ip), h("td", {}, status(S.states[device.id]?.online)))),
    ips === null ? "L'inventaire est vide : ajoutez-y d'abord vos équipements." : "L'inventaire est vide. Ajoutez-y vos équipements, ou saisissez leurs adresses ci-dessous."));
  on("devices states", () => box.isConnected && draw());
  draw();
  return Object.assign(h("div", { class: "stack" }, box, h("div", { class: "fields" },
    ips !== null && field("Autres adresses, séparées par des virgules", input("ips", { placeholder: "192.168.1.1, 10.0.0.1", value: ips }), true),
    field("Identifiant (vide : celui de l'inventaire)", input("username", { value: username })), field("Mot de passe", input("password", { type: "password" })))),
  { ids: () => [...picked].filter(id => S.devices.some(device => device.id === id)), choose(ids) { picked.clear(); ids.forEach(id => picked.add(id)); draw(); } });
}

// Opérations d'un ou plusieurs genres, avec le journal de celle qui est choisie
const STATUS = { running: ["soft", "En cours"], success: ["ok", "Réussi"], error: ["bad", "Échec"] };
export function jobList(kinds, empty = "Le journal de l'opération s'affichera ici.") {
  const list = h("div", { class: "scroll" }), log = h("div", { class: "log", role: "log", tabindex: 0, "aria-label": "Journal" });
  const cancel = button("Arrêter l'opération", () => api("POST", `jobs/${current}/cancel`));
  const root = h("div", { class: "stack jobs" }, list, log, h("div", { class: "row" }, cancel));
  let current = null, last = 0, waiting = null;
  const append = lines => {
    const bottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    for (const line of lines) if (line.n > last) {
      last = line.n;
      log.append(h("div", { class: line.level }, h("time", {}, line.time), line.text));
    }
    while (log.children.length > 5000) log.firstChild.remove();
    if (bottom) log.scrollTop = log.scrollHeight;
  };
  const draw = () => {
    const items = [...S.jobs.values()].filter(job => kinds.includes(job.kind)).reverse().slice(0, 30);
    list.hidden = !items.length;
    list.replaceChildren(...items.map(job => h("button", { type: "button", "aria-pressed": job.id === current, onclick: () => follow(job.id) },
      h("span", {}, job.title), h("span", { class: STATUS[job.status][0] }, job.status === "running" && job.percent ? `${job.percent} %` : STATUS[job.status][1]),
      job.status === "running" && h("progress", { max: 100, value: job.percent, "aria-label": "Avancement" }))));
    cancel.hidden = S.jobs.get(current)?.status !== "running";
    if (!current) log.replaceChildren(h("span", { class: "soft" }, empty));
  };
  async function follow(id) {
    current = id; last = 0; waiting = [];
    log.replaceChildren();
    draw();
    const job = await act(null, () => api("GET", `jobs/${id}`));
    if (current !== id) return;
    append([...(job?.lines || []), ...waiting]);
    waiting = null;
  }
  on("job_log", ({ id, line }) => { if (id === current) waiting ? waiting.push(line) : append([line]); });
  on("jobs", draw);
  on("state", () => { if (current) S.jobs.has(current) ? follow(current) : (current = null, draw()); });
  draw();
  return Object.assign(root, { follow });
}
export function launched(jobs, result) {
  result.errors?.forEach(error => toast(error, "error"));
  jobs.follow(result.job ?? result.jobs[0]);
}

export const page = (name, title, content, actions = []) => h("div", { class: "page" },
  h("header", {}, icon(name), h("h1", {}, title), h("div", { class: "row actions" }, actions)), content);
