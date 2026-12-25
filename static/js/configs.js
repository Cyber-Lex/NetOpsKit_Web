// Générateurs de configuration
import { S, act, api, button, check, copy, emit, field, formDialog, group, h, input, jobList, launched, on, page, pickFile, readText, remember, save, select, values } from "./core.js";
import { loadConfig } from "./sessions.js";

function result(tool, name) {
  const text = h("textarea", { rows: 26, spellcheck: "false", "aria-label": "Configuration générée", placeholder: "La configuration générée s'affichera ici. Vous pourrez la corriger avant de l'enregistrer ou de l'envoyer." });
  const ready = action => button(...action);
  const need = action => () => { if (!text.value.trim()) throw new Error("Générez d'abord une configuration."); return action(); };
  const root = group("Résultat", text, h("div", { class: "row" },
    tool !== "Stormshield" && ready(["Envoyer vers un équipement", need(() => loadConfig(text.value)), "primary"]),
    ready(["Enregistrer", need(() => { formDialog("Enregistrer la configuration", field("Nom", input("name", { required: true, maxlength: 200, value: name() })), "Enregistrer", async data => {
      await api("POST", "configurations", { ...data, tool, content: text.value });
      emit("history");
    }); })]),
    ready(["Télécharger", need(() => save(`${name()}.txt`, text.value))]), ready(["Copier", need(() => copy(text.value))])));
  return Object.assign(root, { set(content) { text.value = content; text.scrollTop = 0; } });
}

function generator(tool, title, form, extra = () => ({})) {
  const output = result(tool, () => `${tool}-${values(form).hostname || values(form).dhcp_pool_name || "config"}`);
  const send = h("button", { class: "primary" }, "Générer la configuration");
  form.append(h("div", { class: "row" }, send));
  remember(form, `outil-${tool}`);
  const data = () => ({ ...values(form), ...extra() });
  form.addEventListener("submit", event => {
    event.preventDefault();
    act(send, async () => output.set((await api("POST", "generate", { tool, values: data() })).content));
  });
  return { output, data, page: content => page(tool, title, content) };
}

export function basePage() {
  const form = h("form", { class: "stack wide" },
    group("Équipement", h("div", { class: "fields" },
      field("Hostname", input("hostname", { required: true, placeholder: "Router01" })), field("Enable Secret", input("enable_secret", { type: "password", required: true })),
      field("Username", input("username", { required: true, placeholder: "admin" })), field("User Secret", input("user_secret", { type: "password", required: true })))),
    group("Accès SSH", h("div", { class: "fields" }, field("RSA Label (clé de 2048 bits)", input("rsa_label", { required: true, placeholder: "mykey" })),
      field("Version SSH", select("ssh_version", [["2", "Version 2"], ["1 2", "Versions 1 et 2"]], "2")))),
    group("Services à désactiver", h("div", { class: "row", style: "gap: 10px 22px" }, check("CDP", "disable_cdp"), check("Serveur HTTP", "disable_http"), check("Recherche DNS", "disable_domain_lookup"))),
    group("Bannière", field("Texte affiché à la connexion", h("textarea", { name: "banner_text", rows: 5 }))));
  const tool = generator("Base", "Configuration de base", form);
  return tool.page(h("div", { class: "cols" }, form, tool.output));
}

const VLAN_COLORS = ["#8fd0ee", "#f0953f", "#b8a0e2", "#ead94c", "#4fc0b0", "#e48bb3", "#7aa7ec", "#cb9068"];
export function switchPage() {
  const models = S.catalogue.switches;
  const roles = {}, picked = new Set();
  let last = null;
  const face = h("div", { class: "face" });
  const role = h("select", { "aria-label": "Rôle à donner aux ports choisis" });
  const summary = h("span", { class: "soft num" });
  const range = h("input", { placeholder: "1-10 ou Gi1/0/1", "aria-label": "Choisir des ports par plage ou par nom" });
  const form = h("form", { class: "stack wide" },
    group("Équipement", h("div", { class: "fields" }, field("Modèle", select("model", Object.keys(models), Object.keys(models).find(name => name.includes("2960")))), field("Hostname", input("hostname", { required: true, placeholder: "Switch01" })))),
    group("VLAN", field("Un VLAN par ligne, sous la forme 10:ADMIN", h("textarea", { name: "vlans", rows: 6, value: "10:ADMIN\n20:PROD\n30:VOICE\n666:POUBELLE" }))),
    group("Options", h("div", { class: "row", style: "gap: 10px 22px" }, check("CDP", "cdp", true), check("LLDP", "lldp", true), check("Journalisation", "logging"), check("DHCP Snooping", "dhcp_snooping"),
      check("ARP Inspection", "arp_inspection"), check("Port Security", "port_security"), check("Routage de niveau 3", "layer3"))));
  const tool = generator("Switch", "Configuration de switch", form, () => ({ ports: roles }));
  const { model, vlans, layer3 } = form.elements;
  const vlanList = () => vlans.value.split("\n").map(line => line.split(":").map(part => part.trim())).filter(([id]) => /^\d+$/.test(id));
  const color = value => value === "trunk" ? "#d2b96a" : value === "vlan666" ? "#ff8f80" : VLAN_COLORS[Math.max(0, vlanList().findIndex(([id]) => id === value)) % VLAN_COLORS.length];
  const number = port => port.match(/\d+$/)[0];

  function draw() {
    const ports = models[model.value].ports, blocks = new Map();
    for (const port of ports) {
      const key = port.slice(0, -number(port).length);
      blocks.set(key, [...(blocks.get(key) || []), port]);
    }
    face.replaceChildren(...[...blocks].map(([key, list]) => h("div", {}, h("h3", {}, key), h("div", { class: "ports" }, list.map(port => {
      const value = roles[port], short = value === "trunk" ? "Trunk" : value === "vlan666" ? "666" : value || "–";
      return h("button", { type: "button", "aria-pressed": picked.has(port), "data-port": port, class: value ? "used" : "", style: value ? `--port: ${color(value)}` : "", title: `${port} : ${value ? short : "non affecté"}`,
        onclick: event => choose(port, event.shiftKey) }, number(port), h("small", {}, short));
    })))));
    summary.textContent = `${picked.size} choisi(s), ${Object.keys(roles).length} affecté(s) sur ${ports.length}`;
  }
  function choose(port, extend) {
    const ports = models[model.value].ports;
    if (extend && last) {
      const [from, to] = [ports.indexOf(last), ports.indexOf(port)].sort((a, b) => a - b);
      ports.slice(from, to + 1).forEach(item => picked.add(item));
    } else picked.has(port) ? picked.delete(port) : picked.add(port);
    last = port;
    draw();
    face.querySelector(`[data-port="${port}"]`).focus();
  }
  function drawRoles() {
    const value = role.value;
    role.replaceChildren(...vlanList().filter(([id]) => id !== "666").map(([id, name]) => h("option", { value: id }, `VLAN ${id} ${name || ""}`)), h("option", { value: "trunk" }, "Trunk"), h("option", { value: "vlan666" }, "VLAN 666 (port inutilisé)"));
    if ([...role.options].some(option => option.value === value)) role.value = value;
    draw();
  }
  function changeModel() {
    const ports = new Set(models[model.value].ports);
    for (const port of Object.keys(roles)) if (!ports.has(port)) delete roles[port];
    picked.clear();
    last = null;
    layer3.disabled = !models[model.value].layer3;
    if (layer3.disabled) layer3.checked = false;
    draw();
  }
  function chooseRange() {
    const text = range.value.trim(), bounds = text.match(/^(\d+)\s*-\s*(\d+)$/);
    const found = models[model.value].ports.filter(port => bounds ? +number(port) >= +bounds[1] && +number(port) <= +bounds[2] : text && port.toLowerCase().includes(text.toLowerCase()));
    if (!found.length) throw new Error("Aucun port ne correspond.");
    found.forEach(port => picked.add(port));
    draw();
  }
  const assign = value => {
    if (!picked.size) throw new Error("Choisissez d'abord des ports sur la façade.");
    for (const port of picked) value ? roles[port] = value : delete roles[port];
    picked.clear();
    draw();
  };
  model.addEventListener("change", changeModel);
  vlans.addEventListener("input", drawRoles);
  range.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); act(null, chooseRange); } });
  drawRoles();
  changeModel();
  const faceplate = group("Ports", h("p", { class: "soft" }, "Cliquez sur les ports ; Maj + clic choisit toute une plage."), face,
    h("div", { class: "row" }, h("div", { style: "width: 190px" }, range), button("Choisir", chooseRange), button("Tous", () => { models[model.value].ports.forEach(port => picked.add(port)); draw(); }), button("Aucun", () => { picked.clear(); draw(); }), summary),
    h("div", { class: "row" }, h("div", { style: "width: 240px" }, role), button("Affecter aux ports choisis", () => assign(role.value), "primary"), button("Retirer l'affectation", () => assign(null))));
  return tool.page(h("div", { class: "stack wide" }, faceplate, h("div", { class: "cols" }, form, tool.output)));
}

export function cmePage() {
  const { cme, firmware } = S.catalogue;
  const [first] = Object.keys(firmware);
  const form = h("form", { class: "stack wide" }, Object.entries(cme).map(([title, fields]) => group(title, h("div", { class: "fields" }, fields.map(item =>
    field(item.label + (item.required ? " *" : ""), input(item.name, { required: item.required, placeholder: item.example })))))),
    group("Téléphones", h("div", { class: "fields" }, field("Type de téléphone", select("phone_type", Object.keys(firmware), first)), field("TFTP Server IP", input("tftp_server_ip")),
      field("Firmware externe (facultatif)", input("firmware"), true))));
  const tool = generator("CME", "Téléphonie CME", form);
  return tool.page(h("div", { class: "cols" }, form, tool.output));
}

export function stormshieldPage() {
  const models = S.catalogue.stormshield;
  const ports = h("div", { class: "scroll tall" }), session = h("select", { "aria-label": "Console à utiliser" });
  const manual = h("div", { class: "fields" }, field("Adresse IP OUT", input("ip_out", { required: true, placeholder: "203.0.113.2/24" })), field("Passerelle par défaut", input("gateway", { required: true, placeholder: "203.0.113.1" })),
    field("DNS primaire", input("dns1")), field("DNS secondaire", input("dns2")));
  const form = h("form", { class: "stack wide" },
    group("Firewall", h("div", { class: "fields" }, field("Modèle", select("model", Object.keys(models), "SN210")), field("Nom du firewall", input("hostname", { required: true })), field("Mot de passe admin", input("password", { type: "password", required: true }))), ports),
    group("Interface OUT", check("Adresse automatique (DHCP)", "use_dhcp"), manual));
  const tool = generator("Stormshield", "Stormshield", form);
  const jobs = jobList(["stormshield"]);
  const refresh = () => {
    ports.replaceChildren(h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Port"), h("th", {}, "Rôle"))), h("tbody", {}, models[form.elements.model.value].map((name, index) =>
      h("tr", { class: name === "unused" ? "soft" : "" }, h("td", { class: "mono" }, `eth${index}`), h("td", {}, name === "unused" ? "Inutilisé" : name.toUpperCase()))))));
    manual.hidden = form.elements.use_dhcp.checked;
    for (const el of manual.querySelectorAll("[name=ip_out], [name=gateway]")) el.required = !manual.hidden;
  };
  const drawSessions = () => {
    const list = S.sessions.filter(item => item.kind === "console"), value = session.value;
    session.replaceChildren(...(list.length ? list.map(item => h("option", { value: item.id }, item.label)) : [h("option", { value: "" }, "Aucune console ouverte")]));
    if (list.some(item => item.id === value)) session.value = value;
  };
  form.addEventListener("input", refresh);
  on("sessions", drawSessions);
  refresh(); drawSessions();
  return tool.page(h("div", { class: "cols" }, form, h("div", { class: "stack wide" }, tool.output,
    group("Envoyer au firewall", h("p", { class: "soft" }, "L'envoi passe par une console série ouverte à 9600 bauds. Les commandes viennent du formulaire, pas du texte modifié ci-dessus."), session,
      h("div", { class: "row" }, button("Configurer le firewall", async () => {
        if (!form.reportValidity()) return;
        if (!session.value) throw new Error("Ouvrez d'abord une console série.");
        launched(jobs, await api("POST", "stormshield/execute", { session: session.value, values: tool.data() }));
      }, "primary"), h("a", { class: "button", href: "#console" }, "Ouvrir une console")), jobs))));
}
