// Démarrage, navigation et liaison en direct
import { COLORS, S, act, api, emit, field, h, icon, live, on, toast } from "./core.js";
import { ansiblePage } from "./ansible.js";
import { basePage, cmePage, stormshieldPage, switchPage } from "./configs.js";
import { TOOLS, historyPage, homePage, inventoryPage, settingsPage } from "./home.js";
import { mapPage } from "./map.js";
import { maintenancePage, tftpPage, updatePage } from "./operations.js";
import { consolePage, sshPage } from "./sessions.js";
import { syslogPage } from "./syslog.js";
import { windowsPage } from "./windows/page.js";

const PAGES = { accueil: ["Accueil", homePage], inventaire: ["Inventaire", inventoryPage], ssh: ["SSH", sshPage], console: ["Console", consolePage], base: ["Base", basePage], switch: ["Switch", switchPage], cme: ["CME", cmePage],
  stormshield: ["Stormshield", stormshieldPage], maintenance: ["Maintenance", maintenancePage], "mise-a-jour": ["Mise à jour", updatePage], tftp: ["TFTP", tftpPage], syslog: ["Syslog", syslogPage], supervision: ["Supervision", mapPage], ansible: ["Ansible", ansiblePage], windows: ["Déploiement Windows", windowsPage],
  historique: ["Historique", historyPage], parametres: ["Paramètres", settingsPage] };
const built = {}, links = {};
let current, main, side, server;

function navigate() {
  const path = PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "accueil", [name] = PAGES[path];
  if (current === path) return;
  if (current) { built[current].hide?.(); built[current].hidden = true; links[current].removeAttribute("aria-current"); }
  current = path;
  built[path].hidden = false;
  links[path].setAttribute("aria-current", "page");
  document.documentElement.style.setProperty("--accent", COLORS[name]);
  document.title = path === "accueil" ? "NetOpsKit" : `${name} · NetOpsKit`;
  side.classList.remove("open");
  window.scrollTo(0, 0);
  built[path].show?.();
}

function badges() {
  const count = kind => S.sessions.filter(session => session.kind === kind).length || "";
  for (const [path, text] of Object.entries({ ssh: count("ssh"), console: count("console"), tftp: S.tftp ? "actif" : "", syslog: S.syslog ? "actif" : "" })) links[path].querySelector(".count").textContent = text;
}

function build() {
  const item = (name, path) => links[path] = h("a", { href: `#${path}`, style: `--tool: ${COLORS[name]}` }, icon(name), name, h("span", { class: "count" }));
  server = h("div", { class: "server", role: "status" });
  side = h("aside", { class: "side", id: "menu" }, h("a", { class: "brand", href: "#accueil" }, h("img", { src: "img/logo.png", alt: "" }), "NetOpsKit"),
    h("nav", { "aria-label": "Outils" }, item("Accueil", "accueil"), item("Inventaire", "inventaire"), Object.entries(TOOLS).map(([title, tools]) => [h("h2", {}, title), tools.map(tool => item(...tool))]), h("h2", {}, "Suivre"), item("Historique", "historique"), item("Paramètres", "parametres")), server);
  main = h("main");
  document.body.replaceChildren(h("div", { class: "shell" }, h("button", { class: "menu", type: "button", "aria-controls": "menu", onclick: event => { event.stopPropagation(); side.classList.toggle("open"); } }, "Menu"), side, main));
  document.addEventListener("click", event => side.contains(event.target) || side.classList.remove("open"));
  document.addEventListener("keydown", event => event.key === "Escape" && side.classList.remove("open"));
  for (const [path, [, make]] of Object.entries(PAGES)) { built[path] = make(); built[path].hidden = true; main.append(built[path]); }
  on("sessions services state", badges);
  window.addEventListener("hashchange", navigate);
  navigate();
  badges();
}

async function load() {
  const data = await api("GET", "state");
  Object.assign(S, data, { jobs: new Map(data.jobs.map(job => [job.id, job])) });
}
const announce = () => ["devices", "states", "jobs", "sessions", "services", "state"].forEach(name => emit(name));

const EVENTS = {
  job({ job }) {
    S.jobs.set(job.id, job);
    emit("jobs");
    if (job.status === "running") return;
    emit("jobs_done");
    if (job.kind !== "scan") toast(`${job.title} : ${job.message}`, job.status);
  },
  job_log: data => emit("job_log", data),
  sessions: data => { S.sessions = data.sessions; emit("sessions"); },
  states: data => { S.states = data.states; emit("states"); },
  services: data => { S.tftp = data.tftp; S.syslog = data.syslog; emit("services"); },
  inventory: () => act(null, async () => { const { devices, links, keys } = await api("GET", "state"); Object.assign(S, { devices, links, keys }); emit("devices"); }),
  syslog: data => emit("syslog", data), tftp: () => emit("tftp"), tasks: () => emit("tasks"), playbooks: () => emit("playbooks"), windows: () => emit("windows"), operation: () => emit("jobs_done"),
};

function listen(first = true) {
  const socket = live("events");
  socket.onopen = async () => {
    server.replaceChildren(h("span", { class: "ok" }, "Serveur connecté"));
    if (first) return;
    await act(null, load);
    announce();
  };
  socket.onmessage = event => { const data = JSON.parse(event.data); EVENTS[data.event]?.(data); };
  socket.onclose = () => {
    server.replaceChildren(h("span", { class: "bad" }, "Serveur injoignable"), h("br"), "Reconnexion en cours…");
    setTimeout(async () => {
      try { await api("GET", "state"); } catch { /* Encore arrêté : listen() réessaiera */ }
      listen(false);
    }, 2000);
  };
}

function login() {
  const password = h("input", { type: "password", name: "password", required: true, autocomplete: "current-password", autofocus: true }), error = h("p", { class: "bad", role: "alert" }), send = h("button", { class: "primary" }, "Entrer");
  const form = h("form", {}, field("Mot de passe", password), send, error);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    send.disabled = true;
    error.textContent = "";
    try { await api("POST", "login", { password: password.value }); location.reload(); } catch (problem) { error.textContent = problem.message; send.disabled = false; password.select(); }
  });
  document.body.replaceChildren(h("main", { class: "login" }, h("img", { src: "img/logo.png", alt: "" }), h("h1", {}, "NetOpsKit"), form));
  password.focus();
}

on("signed-out", () => { if (main) location.reload(); });
try {
  [S.catalogue] = await Promise.all([api("GET", "catalogue"), load()]);
  build();
  listen();
} catch (error) {
  if (error.message === "Connexion requise") login();
  else { document.body.replaceChildren(h("main", { class: "login" }, h("p", {}, error.message), h("button", { onclick: () => location.reload() }, "Réessayer"))); console.error(error); }
}
