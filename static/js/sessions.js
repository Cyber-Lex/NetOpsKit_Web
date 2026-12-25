// Terminal SSH et console série
import { S, act, api, button, confirm, deviceSelect, emit, field, group, h, input, jobList, launched, live, on, page, pickFile, readText, remember, save, select, target, toast, values } from "./core.js";

const CISCO_WORDS = ["interface", "router", "ip route", "line", "hostname", "enable", "configure terminal", "end", "exit", "vlan"];
const QUICK = [["Running-config", "show running-config"], ["Interfaces", "show ip interface brief"], ["État des ports", "show interfaces status"],
  ["VLAN", "show vlan brief"], ["Voisins CDP", "show cdp neighbors"], ["Version", "show version"], ["Sans pagination", "terminal length 0"]];
const THEME = { background: "#1a1c17", foreground: "#ecebe0", cursor: "#d2b96a", cursorAccent: "#1a1c17", selectionBackground: "#59603f", black: "#1a1c17", red: "#ff8f80",
  green: "#8fd06c", yellow: "#f0b95a", blue: "#7aa7ec", magenta: "#b8a0e2", cyan: "#8fd0ee", white: "#ecebe0", brightBlack: "#8a8d7c" };
const serialPorts = new Map();  // Session -> port série ouvert par ce navigateur
const pages = {};

function openTerminal(session) {
  const screen = h("div", { class: "term", hidden: true });
  const terminal = new Terminal({ theme: THEME, fontSize: 14, fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--mono"), scrollback: 10000, convertEol: false });
  const fit = new FitAddon.FitAddon();
  terminal.loadAddon(fit);
  let socket, port, ended = false;
  const send = message => socket?.readyState === 1 && socket.send(JSON.stringify(message));

  function connect() {
    const mine = socket = live(`sessions/${session.id}`);
    let first = true, writing = Promise.resolve();
    socket.onopen = () => { if (mine === socket) { relay(); resize(); } };
    socket.onmessage = event => {
      if (mine !== socket) return;  // Liaison remplacée après un changement d'onglet
      const message = JSON.parse(event.data);
      if ("out" in message) {
        if (first) { terminal.reset(); first = false; }
        terminal.write(message.out);
      } else if ("tx" in message && port) {
        const bytes = Uint8Array.from(message.tx, char => char.charCodeAt(0));
        writing = writing.then(async () => {
          const writer = port.writable.getWriter();
          try { await writer.write(bytes); } finally { writer.releaseLock(); }
        }).catch(error => { toast(`Port série : ${error.message}`, "error"); socket?.close(); });
      }
    };
    socket.onclose = () => {
      if (port) return releasePort(session.id);
      if (mine !== socket) return;
      socket = null;
      if (!ended && !screen.hidden) setTimeout(() => S.sessions.some(item => item.id === session.id) && !ended && !socket && !screen.hidden && connect(), 2000);
    };
  }
  // La session peut être annoncée avant que le port lui soit rattaché : appelé aux deux moments
  function relay() {
    if (port || socket?.readyState !== 1 || !serialPorts.has(session.id)) return;
    port = serialPorts.get(session.id);
    send({ relay: true });
    readPort();
  }
  async function readPort() {
    try {
      while (port.readable && socket?.readyState === 1) {
        const reader = port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) return;
            let text = "";
            for (const byte of value) text += String.fromCharCode(byte);
            send({ rx: text });
          }
        } catch (error) {
          if (error.name === "NetworkError") throw error;  // Câble débranché ; les autres erreurs de ligne sont passagères
        } finally { reader.releaseLock(); }
      }
    } catch (error) {
      toast(`Port série perdu : ${error.message}`, "error");
      socket?.close();
    }
  }
  function resize() {
    if (screen.offsetWidth) { fit.fit(); send({ size: [terminal.cols, terminal.rows] }); }
  }
  terminal.onData(text => send({ in: text }));
  new ResizeObserver(resize).observe(screen);
  if (session.kind === "console") connect();  // Peut relayer un port série : reste ouverte même cachée
  let shown = false;
  return {
    screen, send, relay,
    show(visible) {
      screen.hidden = !visible;
      if (visible && !shown) { terminal.open(screen); shown = true; }
      if (visible) { if (!socket) connect(); resize(); terminal.focus(); }
      else if (session.kind !== "console") { socket?.close(); socket = null; }  // Un navigateur n'ouvre que six connexions HTTP par serveur ; l'écran est renvoyé au retour
    },
    text() {
      terminal.selectAll();
      const text = terminal.getSelection();
      terminal.clearSelection();
      return text;
    },
    end() { ended = true; socket?.close(); terminal.dispose(); screen.remove(); },
  };
}
async function releasePort(id) {
  const port = serialPorts.get(id);
  serialPorts.delete(id);
  try { await port?.readable?.cancel(); } catch { /* Lecture en cours : la fermeture suivante suffit */ }
  try { await port?.close(); } catch { /* Port déjà retiré */ }
}

export function loadConfig(text) {
  for (const item of Object.values(pages)) item.config.value = text;
  location.hash = S.sessions.some(session => session.kind === "ssh") || !S.sessions.length ? "ssh" : "console";
  toast("Configuration prête. Choisissez une session, puis « Injecter ».");
}
export function connectTo(device) {
  location.hash = "ssh";
  pages.ssh.choose(device);
}

function sessionPage(kind, name, title, form) {
  const open = new Map();
  const bar = h("div", { class: "tabs", role: "tablist" }), screens = h("div", {});
  const quick = h("div", { class: "row" }, QUICK.map(([label, command]) => h("button", { type: "button", title: command, onclick: () => open.get(current)?.send({ in: `${command}\r` }) }, label)),
    h("button", { type: "button", class: "plain push", onclick: () => save("session.txt", open.get(current)?.text() || "") }, "Enregistrer l'écran"));
  const config = h("textarea", { rows: 12, spellcheck: "false", "aria-label": "Configuration à injecter", placeholder: "Collez une configuration, ou ouvrez un fichier." });
  const jobs = jobList(["injection"], "Le journal de l'injection s'affichera ici.");
  const inject = button("Injecter la configuration", async () => {
    if (!open.has(current)) throw new Error("Ouvrez d'abord une session.");
    if (!config.value.trim()) throw new Error("Collez ou ouvrez une configuration.");
    if (!CISCO_WORDS.some(word => config.value.includes(word)) && !await confirm("Injecter cette configuration ?",
      "Aucune commande Cisco typique n'a été détectée dans la configuration.", "Injecter")) return;
    launched(jobs, await api("POST", "inject", { session: current, config: config.value }));
  }, "primary");
  let current = null;

  function pick(id) {
    current = id;
    for (const [key, item] of open) item.show(key === id && content.isConnected && !content.closest("[hidden]"));
    draw();
  }
  function draw() {
    const mine = S.sessions.filter(session => session.kind === kind);
    const connecting = !open.has(current);
    bar.replaceChildren(...mine.map(session => h("button", { type: "button", role: "tab", "aria-selected": session.id === current, onclick: () => pick(session.id) }, session.label, session.busy ? " (occupée)" : "")),
      h("button", { type: "button", role: "tab", "aria-selected": connecting, onclick: () => pick(null) }, "Nouvelle connexion"));
    form.hidden = !connecting;
    work.hidden = connecting;
  }
  function sync() {
    const mine = S.sessions.filter(session => session.kind === kind);
    for (const session of mine) if (!open.has(session.id)) {
      const item = openTerminal(session);
      open.set(session.id, item);
      screens.append(item.screen);
      if (!current) current = session.id;
    }
    for (const [id, item] of open) if (!mine.some(session => session.id === id)) {
      item.end();
      open.delete(id);
      if (current === id) current = open.keys().next().value ?? null;
    }
    pick(current);
  }
  const work = h("div", { class: "with-term" },
    h("div", { class: "stack" }, screens, quick, h("div", { class: "row" }, button("Fermer la session", async () => {
      if (S.sessions.find(session => session.id === current)?.busy && !await confirm("Fermer cette session ?", "Une opération l'utilise : elle sera interrompue.", "Fermer la session")) return;
      await api("DELETE", `sessions/${current}`);
    }))),
    group("Injecter une configuration", config, h("div", { class: "row" }, inject,
      button("Ouvrir un fichier", () => pickFile(".txt,.cfg,.conf,.config,text/plain", async file => { config.value = await readText(file); }))), jobs));
  const content = h("div", {}, bar, form, work);
  on("sessions", sync);
  sync();
  pages[kind] = { config };
  return Object.assign(page(name, title, content), { show: () => pick(current), started: id => { current = id; }, fresh: () => pick(null), relay: id => open.get(id)?.relay() });
}

export function sshPage() {
  const device = deviceSelect();
  const form = h("form", { class: "stack", style: "max-width: 560px" }, group("Connexion SSH", device,
    h("p", { class: "soft" }, "Pour utiliser une clé SSH, ajoutez-la dans Paramètres puis associez-la à l'équipement dans l'inventaire."),
    h("div", {}, h("button", { class: "primary" }, "Se connecter"))));
  const result = sessionPage("ssh", "SSH", "Terminal SSH", form);
  form.addEventListener("submit", event => {
    event.preventDefault();
    act(form.querySelector(".primary"), async () => {
      const session = await api("POST", "sessions/ssh", target(values(form)));
      result.started(session.id);
      form.elements.password.value = "";
      add(session);
    });
  });
  pages.ssh.choose = item => { device.choose(`${item.id}`); result.fresh(); };
  return result;
}
// La liaison en direct annonce aussi la session ; l'ajouter ici évite d'attendre
function add(session) {
  if (!S.sessions.some(item => item.id === session.id)) S.sessions = [...S.sessions, session];
  emit("sessions");
}

export function consolePage() {
  const speeds = [9600, 19200, 38400, 57600, 115200];
  const server = h("select", { name: "port" });
  const local = h("form", { class: "stack" }, group("Câble branché sur ce poste",
    h("p", { class: "soft" }, "Votre navigateur demande quel port utiliser, puis relaie la console vers NetOpsKit."),
    h("div", { class: "fields" }, field("Vitesse (bauds)", select("baudrate", speeds, 9600))), h("div", {}, h("button", { class: "primary" }, "Choisir le port"))));
  const remote = h("form", { class: "stack" }, group("Câble branché sur le serveur", h("div", { class: "fields" }, field("Port", server), field("Vitesse (bauds)", select("baudrate", speeds, 9600))),
    h("div", { class: "row" }, h("button", { class: "primary" }, "Ouvrir la console"), button("Actualiser", refresh))));
  async function refresh() {
    const ports = await api("GET", "serial-ports");
    server.replaceChildren(...(ports.length ? ports.map(port => h("option", { value: port.device }, `${port.device} ${port.label === "n/a" ? "" : port.label}`)) : [h("option", { value: "" }, "Aucun port série sur le serveur")]));
    remote.querySelector(".primary").disabled = !ports.length;
  }
  if (!navigator.serial) {
    local.querySelector(".primary").disabled = true;
    local.querySelector("p").textContent = "Ce navigateur ne sait pas utiliser un port série : ouvrez NetOpsKit dans Chrome ou Edge.";
  }
  const result = sessionPage("console", "Console", "Console série", h("div", { class: "cols" }, local, remote));
  remember(local, "console-poste");
  local.addEventListener("submit", event => {
    event.preventDefault();
    act(local.querySelector(".primary"), async () => {
      let port;
      try { port = await navigator.serial.requestPort(); } catch { return; }  // Choix annulé
      try { await port.open({ baudRate: +values(local).baudrate, bufferSize: 65536 }); } catch { throw new Error("Ce port est déjà utilisé par un autre programme."); }
      try {
        const session = await api("POST", "sessions/browser");
        serialPorts.set(session.id, port);
        result.started(session.id);
        add(session);
        result.relay(session.id);
      } catch (error) { await port.close(); throw error; }
    });
  });
  remote.addEventListener("submit", event => {
    event.preventDefault();
    act(remote.querySelector(".primary"), async () => {
      const data = values(remote);
      const session = await api("POST", "sessions/serial", { port: data.port, baudrate: +data.baudrate });
      result.started(session.id);
      add(session);
    });
  });
  const show = result.show;
  return Object.assign(result, { show: () => { show(); act(null, refresh); } });
}
