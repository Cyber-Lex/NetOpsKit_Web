// Supervision : carte des équipements
import { KIND_COLORS, S, act, api, button, confirm, date, dialog, field, group, h, icon, input, on, page, pickFile, plural, select, status, svg, table, toast } from "./core.js";
import { editDevice } from "./home.js";
import { backupDevice } from "./operations.js";
import { connectTo } from "./sessions.js";

const [W, H] = [168, 52];
let showOnMap;
export function locate(id) { location.hash = "supervision"; showOnMap(id); }

export function mapPage() {
  const links = svg("g"), nodes = svg("g"), rubber = svg("line", { class: "link", "stroke-dasharray": "6 4", visibility: "hidden" }), world = svg("g", {}, links, rubber, nodes);
  const canvas = svg("svg", { class: "canvas", role: "group", "aria-label": "Carte du réseau" }, world);
  const empty = h("p", { class: "empty", style: "position: absolute; inset: 0; margin: auto; height: fit-content; text-align: center; max-width: 46ch" }, "La carte est vide. Lancez un scan pour découvrir vos équipements, ou ajoutez-les à la main.");
  const full = h("button", { type: "button", hidden: !document.fullscreenEnabled, onclick: () => act(null, () => document.fullscreenElement ? document.exitFullscreen() : zone.requestFullscreen()) }, "Plein écran");
  const frame = h("div", { class: "map" }, canvas, empty, h("div", { class: "map-tools" }, h("button", { type: "button", "aria-label": "Réduire", onclick: () => zoom(1 / 1.25) }, "−"), h("button", { type: "button", "aria-label": "Agrandir", onclick: () => zoom(1.25) }, "+"), h("button", { type: "button", onclick: fit }, "Tout voir"), full));
  const panel = h("div", { class: "stack" }), summary = h("p", { class: "num" }), elements = new Map();
  let view = { x: 20, y: 20, k: 1 }, picked = null, pickedLink = null, linking = false, from = null, drag = null, fitted = false;

  const linkButton = h("button", { type: "button", "aria-pressed": false, onclick: () => setLinking(!linking) }, "Relier");
  function setLinking(value) {
    linking = value; from = null;
    linkButton.setAttribute("aria-pressed", value);
    frame.classList.toggle("linking", value);
    rubber.setAttribute("visibility", "hidden");
    if (value) toast("Cliquez sur un équipement, puis sur celui à relier. Échap pour finir.");
  }
  const apply = () => world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
  function zoom(factor, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) {
    const k = Math.min(3, Math.max(.15, view.k * factor));
    view = { k, x: cx - (cx - view.x) * k / view.k, y: cy - (cy - view.y) * k / view.k };
    apply();
  }
  function fit() {
    if (!S.devices.length || !canvas.clientWidth) return;
    const xs = S.devices.map(device => device.x), ys = S.devices.map(device => device.y);
    const [x, y, w, height] = [Math.min(...xs) - 30, Math.min(...ys) - 30, Math.max(...xs) - Math.min(...xs) + W + 60, Math.max(...ys) - Math.min(...ys) + H + 60];
    const k = Math.min(1.2, Math.max(.15, Math.min(canvas.clientWidth / w, canvas.clientHeight / height)));
    view = { k, x: (canvas.clientWidth - w * k) / 2 - x * k, y: (canvas.clientHeight - height * k) / 2 - y * k };
    apply();
    fitted = true;
  }
  const point = event => { const box = canvas.getBoundingClientRect(); return { x: (event.clientX - box.left - view.x) / view.k, y: (event.clientY - box.top - view.y) / view.k }; };
  const device = id => S.devices.find(item => item.id === id);

  // Les équipements ajoutés dans l'inventaire n'ont pas encore de place : les ranger sous les autres
  function place() {
    const placed = S.devices.filter(item => item.x != null);
    const top = placed.length ? Math.max(...placed.map(item => item.y)) + H + 40 : 30;
    const columns = Math.max(3, Math.ceil(Math.sqrt(S.devices.length - placed.length)));
    S.devices.filter(item => item.x == null).forEach((item, index) => {
      item.x = 30 + index % columns * (W + 40);
      item.y = top + Math.floor(index / columns) * (H + 40);
      api("PUT", `devices/${item.id}/position`, { x: item.x, y: item.y }).catch(() => {});
    });
  }
  function drawLinks() {
    links.replaceChildren(...S.links.flatMap(link => {
      const [a, b] = [device(link.source), device(link.target)];
      if (!a || !b) return [];
      const ends = { x1: a.x + W / 2, y1: a.y + H / 2, x2: b.x + W / 2, y2: b.y + H / 2 };
      const hit = svg("line", { class: "link-hit", ...ends, tabindex: 0, role: "button", "aria-label": `Lien entre ${a.name} et ${b.name}` });
      const select = () => { pickedLink = link; picked = null; draw(); };
      hit.addEventListener("click", select);
      hit.addEventListener("keydown", event => event.key === "Enter" && select());
      const line = svg("line", { class: "link", ...ends });
      if (pickedLink?.id === link.id) line.style.stroke = "var(--accent)";
      return [hit, line];
    }));
  }
  function draw() {
    place();
    empty.hidden = !!S.devices.length;
    if (!device(picked)) picked = null;
    if (!S.links.some(link => link.id === pickedLink?.id)) pickedLink = null;
    const focused = document.activeElement?.dataset?.node;
    elements.clear();
    nodes.replaceChildren(...S.devices.map(item => {
      const online = S.states[item.id]?.online, color = KIND_COLORS[item.kind];
      const name = svg("text", { x: 48, y: 22 }), full = svg("title"), addr = svg("text", { x: 48, y: 39, class: "addr" });
      name.textContent = item.name.length > 12 ? `${item.name.slice(0, 10)}…` : item.name;
      addr.textContent = item.ip.length > 16 ? `${item.ip.slice(0, 15)}…` : item.ip;
      full.textContent = `${item.name} (${item.ip})`;
      const mark = online === true ? svg("circle", { cx: W - 13, cy: 14, r: 4.5, fill: "var(--ok)" }) : online === false
        ? svg("path", { d: `M${W - 17} 10l8 8m0-8l-8 8`, stroke: "var(--bad)", "stroke-width": 2.4 }) : svg("circle", { cx: W - 13, cy: 14, r: 4, fill: "none", stroke: "var(--soft)" });
      const node = svg("g", { class: `node ${online === false ? "down" : ""} ${picked === item.id || from === item.id ? "picked" : ""}`, transform: `translate(${item.x} ${item.y})`, tabindex: 0, role: "button", "data-node": item.id,
        "aria-label": `${item.name}, ${item.kind}, ${item.ip}, ${online ? "en ligne" : online === false ? "hors ligne" : "état inconnu"}` },
      svg("rect", { width: W, height: H, rx: 3 }), icon(item.kind, { x: 10, y: 12, width: 28, height: 28, color }), name, addr, mark, full);
      elements.set(item.id, node);
      return node;
    }));
    if (focused) elements.get(+focused)?.focus();
    drawLinks();
    drawPanel();
    const states = S.devices.map(item => S.states[item.id]?.online);
    summary.replaceChildren(`${plural(S.devices.length, "équipement")} : `, h("span", { class: "ok" }, `${states.filter(value => value === true).length} en ligne`), ", ", h("span", { class: states.includes(false) ? "bad" : "" }, `${states.filter(value => value === false).length} hors ligne`));
  }
  const pick = id => { picked = id; pickedLink = null; draw(); };
  async function connect(a, b) {
    from = null;
    rubber.setAttribute("visibility", "hidden");
    if (a !== b) await act(null, () => api("POST", "links", { source: a, target: b }));
    draw();
  }

  canvas.addEventListener("pointerdown", event => {
    if (event.button || event.target.closest(".link-hit")) return;
    const id = +event.target.closest(".node")?.dataset.node || null, start = point(event), item = device(id);
    drag = { id, start, px: event.clientX, py: event.clientY, view: { ...view }, x: item?.x, y: item?.y, moved: false };
    canvas.setPointerCapture(event.pointerId);
    if (linking && id && !from) { from = id; draw(); }
  });
  canvas.addEventListener("pointermove", event => {
    const here = point(event);
    if (linking && from) {
      const origin = device(from);
      for (const [key, value] of Object.entries({ x1: origin.x + W / 2, y1: origin.y + H / 2, x2: here.x, y2: here.y, visibility: "visible" })) rubber.setAttribute(key, value);
    }
    if (!drag) return;
    if (Math.hypot(event.clientX - drag.px, event.clientY - drag.py) > 4) drag.moved = true;
    if (!drag.moved || linking && drag.id) return;
    if (drag.id) {
      const item = device(drag.id);
      if (!item) return;
      item.x = drag.x + here.x - drag.start.x;
      item.y = drag.y + here.y - drag.start.y;
      elements.get(item.id).setAttribute("transform", `translate(${item.x} ${item.y})`);
      drawLinks();
    } else {
      view.x = drag.view.x + event.clientX - drag.px;
      view.y = drag.view.y + event.clientY - drag.py;
      apply();
    }
  });
  canvas.addEventListener("pointerup", event => {
    if (!drag) return;
    const { id, moved } = drag;
    drag = null;
    if (linking) {
      const over = +document.elementFromPoint(event.clientX, event.clientY)?.closest(".node")?.dataset.node || null;
      if (from && over && over !== from) connect(from, over);
      return;
    }
    if (id && moved) act(null, () => api("PUT", `devices/${id}/position`, { x: device(id).x, y: device(id).y }));
    else if (!moved) pick(id);
  });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    const box = canvas.getBoundingClientRect();
    zoom(Math.exp(-event.deltaY * .0016), event.clientX - box.left, event.clientY - box.top);
  }, { passive: false });
  canvas.addEventListener("keydown", event => {
    const id = +event.target.dataset?.node, step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
    if (event.key === "Escape") return linking ? setLinking(false) : pick(null);
    if (!id) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); linking ? (from ? connect(from, id) : (from = id, draw())) : pick(id); }
    else if (event.key === "Delete") remove(device(id));
    else if (step) {
      event.preventDefault();
      const item = device(id);
      item.x += step[0]; item.y += step[1];
      draw();
      act(null, () => api("PUT", `devices/${id}/position`, { x: item.x, y: item.y }));
    }
  });

  async function remove(item) {
    if (await confirm("Supprimer cet équipement ?", `${item.name} (${item.ip}) sera retiré de la carte et de l'inventaire. Ses sauvegardes sont conservées.`, "Supprimer")) await act(null, () => api("DELETE", `devices/${item.id}`));
  }
  function drawPanel() {
    const item = device(picked);
    panel.classList.toggle("idle", !item && !pickedLink);
    if (pickedLink) {
      const link = pickedLink;
      return panel.replaceChildren(group("Lien", h("p", {}, `${device(link.source).name} vers ${device(link.target).name}`), h("div", {}, button("Supprimer le lien", () => api("DELETE", `links/${link.id}`), "danger"))));
    }
    if (!item) return panel.replaceChildren(scan);
    const state = S.states[item.id], chart = h("div", {});
    const rows = [["Adresse", h("span", { class: "mono" }, item.ip)], ["Type", item.kind], ["État", status(state?.online)], state && ["Depuis", date(state.since)], ["Latence", state?.latency != null ? `${state.latency.toLocaleString("fr-FR")} ms` : "–"],
      ["Emplacement", item.location], ["Fabricant", item.vendor], ["Modèle", item.model], ["N° de série", item.serial], ["MAC", item.mac], ["Notes", item.notes]].filter(row => row && row[1]);
    panel.replaceChildren(group(item.name, h("dl", {}, rows.map(([name, value]) => [h("dt", {}, name), h("dd", { style: "white-space: pre-line" }, value)])), chart,
      h("div", { class: "row" }, button("SSH", () => connectTo(item), "primary"), button("Sauvegarder", () => backupDevice(item)), button("Modifier", () => editDevice(item)), button("Supprimer", () => remove(item), "plain bad")),
      h("div", {}, button("Fermer la fiche", () => pick(null), "plain"))));
    act(null, async () => chart.replaceChildren(pingChart(await api("GET", `devices/${item.id}/history`))));
  }

  // Scan
  const found = h("div"), bar = h("progress", { max: 100, value: 0, hidden: true, "aria-label": "Avancement du scan" }), range = input("network", { value: "192.168.1.0/24", required: true });
  let scanning = null;
  const stop = button("Arrêter", () => api("POST", `jobs/${scanning}/cancel`));
  stop.hidden = true;
  const form = h("form", { class: "stack" }, field("Réseau (1024 adresses au plus)", range), h("div", { class: "row" }, h("button", { class: "primary" }, "Lancer le scan"), stop), bar);
  form.addEventListener("submit", event => {
    event.preventDefault();
    act(null, async () => {
      scanning = (await api("POST", "scan", { network: range.value })).job;
      form.querySelector(".primary").disabled = bar.hidden = stop.hidden = false;
      form.querySelector(".primary").disabled = true;
      found.replaceChildren();
    });
  });
  on("jobs", () => {
    const job = S.jobs.get(scanning);
    if (!job) return;
    bar.value = job.percent;
    if (job.status === "running") return;
    scanning = null;
    form.querySelector(".primary").disabled = false;
    bar.hidden = stop.hidden = true;
    const known = new Set(S.devices.map(item => item.ip)), hosts = job.result || [], fresh = hosts.filter(host => !known.has(host.ip));
    if (job.status === "error") toast(`Scan : ${job.message}`, "error");
    const lines = fresh.map(host => ({ host, use: h("input", { type: "checkbox", checked: true, "aria-label": `Ajouter ${host.ip}` }), name: h("input", { value: host.name || host.ip, "aria-label": `Nom de ${host.ip}` }), kind: select("", S.catalogue.kinds, "Autre", { "aria-label": `Type de ${host.ip}` }) }));
    found.replaceChildren(h("div", { class: "stack" }, h("p", {}, `${plural(hosts.length, "appareil trouvé", "appareils trouvés")}, dont ${fresh.length} à ajouter.`), fresh.length ? button("Choisir ceux à ajouter", () => {
      const send = button("Ajouter à la carte", async () => {
        const chosen = lines.filter(line => line.use.checked);
        const results = await Promise.allSettled(chosen.map(line => api("POST", "devices", { name: line.name.value.trim() || line.host.ip, ip: line.host.ip, kind: line.kind.value })));
        const failed = results.filter(result => result.status === "rejected");
        if (failed.length) toast(`${failed.length} non ajouté(s) : ${failed[0].reason.message}`, "error");
        box.close();
        found.replaceChildren();
      }, "primary");
      const box = dialog("Appareils trouvés", h("div", { class: "scroll" }, table(["", "Adresse", "Nom", "Type"], lines.map(line => h("tr", {}, h("td", {}, line.use), h("td", { class: "mono" }, line.host.ip), h("td", {}, line.name), h("td", {}, line.kind))))), [send], true);
    }, "primary") : null));
  });
  const scan = group("Découvrir le réseau", form, found, h("p", { class: "soft" }, "Cliquez sur un équipement de la carte pour voir ses détails."));

  on("devices", () => { draw(); if (!fitted) fit(); });
  on("states", () => { if (!drag) draw(); });
  showOnMap = id => { pick(id); fit(); elements.get(id)?.focus(); };
  apply();
  draw();
  const zone = h("div", { class: "with-panel" }, frame, panel);
  zone.addEventListener("fullscreenchange", () => {
    full.textContent = document.fullscreenElement ? "Quitter le plein écran" : "Plein écran";
    requestAnimationFrame(fit);
  });
  window.addEventListener("hashchange", () => document.fullscreenElement && document.exitFullscreen());  // Le bouton SSH mène à une autre page
  const root = page("Supervision", "Supervision", h("div", { class: "stack" }, summary, zone),
    [linkButton, button("Vérifier maintenant", () => api("POST", "devices/check")), button("Importer une carte .netmap", () => pickFile(".netmap", async file => { const { added } = await api("POST", "import-map", file); toast(`${plural(added, "équipement ajouté", "équipements ajoutés")}`, "success"); fitted = false; })), button("Ajouter un équipement", () => editDevice(), "primary")]);
  return Object.assign(root, { show: () => { if (!fitted) fit(); } });
}

function pingChart(history) {
  const points = history.slice(-120), values = points.map(([, latency]) => latency).filter(value => value != null);
  if (points.length < 2) return h("p", { class: "soft" }, "L'historique des pings apparaîtra après quelques mesures.");
  const top = Math.max(1, ...values), [w, height] = [300, 70], x = index => index * w / (points.length - 1), y = value => height - 4 - value / top * (height - 10);
  let path = "", open = false;
  const lost = svg("g", { stroke: "var(--bad)", "stroke-width": 2 });
  points.forEach(([, latency], index) => {
    if (latency == null) { lost.append(svg("line", { x1: x(index), x2: x(index), y1: 4, y2: height - 4 })); open = false; }
    else { path += `${open ? "L" : "M"}${x(index).toFixed(1)} ${y(latency).toFixed(1)}`; open = true; }
  });
  const failures = points.length - values.length;
  const text = `De ${points[0][0].slice(11, 16)} à ${points.at(-1)[0].slice(11, 16)} : ${values.length ? `${(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)} ms en moyenne, ${top.toFixed(1)} ms au plus, ` : ""}${failures ? plural(failures, "ping perdu", "pings perdus") : "aucun ping perdu"}`;
  return h("figure", { style: "margin: 0" }, svg("svg", { viewBox: `0 0 ${w} ${height}`, role: "img", "aria-label": text, style: "width: 100%; background: var(--well); border-radius: 3px" }, lost, svg("path", { d: path, fill: "none", stroke: "var(--accent)", "stroke-width": 1.8, "stroke-linejoin": "round" })), h("figcaption", { class: "soft" }, text));
}
