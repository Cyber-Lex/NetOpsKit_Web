// Serveur Syslog
import { S, act, api, button, confirm, duration, field, group, h, on, page, plural, select, size, table, tabs } from "./core.js";

const SHOWN = 500;
export function syslogPage() {
  const levels = S.catalogue.severities;
  const body = h("tbody"), info = h("p", { class: "soft num" }), state = h("p"), stats = h("div", { class: "cols" }), files = h("div", { class: "scroll tall" });
  const host = h("select", {}, h("option", { value: "" }, "Tous")), severity = select("severity", levels.map((name, index) => [index, `${name}${index && index < 7 ? " et plus grave" : ""}`]), 7), text = h("input", { type: "search", placeholder: "Texte du message" });
  const toggle = button("", async () => { await api("POST", `syslog/${S.syslog ? "stop" : "start"}`); await refresh(); }, "primary");
  const pause = h("button", { type: "button", "aria-pressed": false, onclick: () => { paused = !paused; pause.setAttribute("aria-pressed", paused); if (!paused) draw(); } }, "Figer l'affichage");
  const scroller = h("div", { class: "scroll syslog", style: "height: 58vh; max-height: none", tabindex: 0 }, h("table", {}, h("thead", {}, h("tr", {}, ["Date", "Source", "Facility", "Severity", "Message"].map(name => h("th", {}, name)))), body));
  let messages = [], hosts = new Set(), paused = false, timer;
  const matches = message => (!host.value || message[2] === host.value) && message[4] <= +severity.value && message[5].toLowerCase().includes(text.value.toLowerCase());
  const row = ([, date, source, facility, level, content]) => h("tr", { class: `sev-${level}` }, h("td", { class: "num" }, date), h("td", { class: "mono" }, source), h("td", {}, facility), h("td", {}, levels[level]), h("td", {}, content));
  const caption = () => { info.textContent = messages.length ? `${plural(messages.length, "message")} en mémoire${messages.length > SHOWN ? ` ; les ${SHOWN} derniers qui correspondent aux filtres sont affichés` : ""}.` : "Aucun message. Démarrez le serveur, puis déclarez-le sur vos équipements (logging host)."; };
  function draw() {
    body.replaceChildren(...messages.filter(matches).slice(-SHOWN).reverse().map(row));
    caption();
  }
  function addHosts(list) {
    for (const [, , source] of list) if (!hosts.has(source)) { hosts.add(source); host.append(h("option", {}, source)); }
  }
  on("syslog", ({ messages: batch }) => {
    const last = messages.at(-1)?.[0] ?? 0, fresh = batch.filter(message => message[0] > last);
    messages = [...messages, ...fresh].slice(-10000);
    addHosts(fresh);
    if (paused || root.closest("[hidden]")) return;
    body.prepend(...fresh.filter(matches).reverse().map(row));
    while (body.children.length > SHOWN) body.lastChild.remove();
    caption();
  });
  async function load() {
    messages = await api("GET", "syslog/messages");
    addHosts(messages);
    draw();
  }
  on("state", () => act(null, load));
  async function refresh() {
    const data = await api("GET", "syslog");
    toggle.textContent = data.running ? "Arrêter le serveur" : "Démarrer le serveur";
    toggle.className = data.running ? "" : "primary";
    state.replaceChildren(h("span", { class: data.running ? "ok" : "soft" }, data.running ? `En marche depuis ${duration(data.uptime)}` : "Arrêté"), `, port ${data.port}/udp, ${plural(data.count, "message reçu", "messages reçus")}`, data.error ? h("span", { class: "bad" }, ` ${data.error}`) : "");
    const rank = (title, rows) => group(title, h("div", { class: "scroll" }, table([title, "Messages", "Part"], rows.filter(([, count]) => count).map(([name, count]) => h("tr", {}, h("td", {}, name), h("td", { class: "num" }, count.toLocaleString("fr-FR")), h("td", { class: "num" }, `${(count * 100 / data.count).toFixed(1)} %`))), "Aucun message depuis le démarrage.")));
    stats.replaceChildren(rank("Sources", data.hosts), rank("Severity", data.severities), rank("Facility", data.facilities), group("Débit", h("p", { class: "num" }, `${data.rate.toFixed(1)} message(s) par seconde en moyenne`), h("div", {}, button("Remettre à zéro", async () => { await api("DELETE", "syslog/stats"); await refresh(); }))));
  }
  const drawFiles = async () => files.replaceChildren(table(["Fichier", "Taille", ""], (await api("GET", "syslog/files")).map(file => h("tr", {}, h("td", { class: "mono" }, file.name), h("td", { class: "num" }, size(file.size)),
    h("td", { class: "end" }, h("a", { class: "button plain", href: `/api/syslog/files/${encodeURIComponent(file.name)}`, download: file.name }, "Télécharger")))), "Aucun fichier. NetOpsKit en crée un par équipement et par jour."));
  const download = form => { location.href = `/api/syslog/export?${new URLSearchParams({ host: host.value, severity: severity.value, text: text.value, form })}`; };
  for (const el of [host, severity, text]) el.addEventListener("input", draw);
  const root = page("Syslog", "Serveur Syslog", tabs([
    ["Messages", h("div", { class: "stack" }, state, h("div", { class: "fields" }, field("Source", host), field("Severity", severity), field("Recherche", text)), scroller, info, h("div", { class: "row" }, pause, button("Exporter en CSV", () => download("csv")), button("Exporter en texte", () => download("txt")),
      button("Vider l'affichage", async () => { if (await confirm("Vider les messages affichés ?", "Les fichiers enregistrés sont conservés.", "Vider")) { await api("DELETE", "syslog/messages"); await load(); } })))],
    ["Statistiques", stats], ["Fichiers par équipement", files, () => act(null, drawFiles)]]), [toggle]);
  on("services", () => !root.closest("[hidden]") && act(null, refresh));
  return Object.assign(root, { show() { act(null, refresh); act(null, load); timer = setInterval(() => refresh().catch(() => {}), 3000); }, hide: () => clearInterval(timer) });
}
