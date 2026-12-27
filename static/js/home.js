// Accueil, inventaire, historique et paramètres
import { COLORS, KIND_COLORS, S, act, api, button, check, confirm, date, duration, field, formDialog, group, h, icon, input, on, page, plural, select, showText, size, status, table, tabs, toast, values } from "./core.js";
import { locate } from "./map.js";
import { backupDevice } from "./operations.js";
import { connectTo, loadConfig } from "./sessions.js";

export const TOOLS = {
  "Se connecter": [["SSH", "ssh"], ["Console", "console"]],
  "Générer une configuration": [["Base", "base"], ["Switch", "switch"], ["CME", "cme"], ["Stormshield", "stormshield"]],
  "Exploiter le réseau": [["Maintenance", "maintenance"], ["Mise à jour", "mise-a-jour"], ["TFTP", "tftp"], ["Syslog", "syslog"], ["Supervision", "supervision"], ["Ansible", "ansible"]],
  "Préparer des postes": [["Déploiement Windows", "windows"]],
};

export function homePage() {
  const health = h("div", { class: "stack" }), alerts = h("ul", { class: "lines" }), activity = h("ul", { class: "lines" }), system = h("div", { class: "health" }), counts = h("p", { class: "num" });
  let timer;
  const line = (title, detail, time, level) => h("li", {}, h("span", { class: level }, title), h("small", { class: "num" }, date(time)), h("small", {}, detail));
  async function refresh() {
    const data = await api("GET", "dashboard"), link = (page, text) => h("a", { href: `#${page}` }, text);
    counts.replaceChildren(link("inventaire", plural(data.total, "équipement")), `, dont ${data.online} en ligne. `, link("historique", plural(data.backups, "sauvegarde")), ", ", link("historique", plural(data.configurations, "configuration enregistrée", "configurations enregistrées")), ` et ${plural(data.active_tasks, "tâche active", "tâches actives")}.`);
    health.replaceChildren(data.kinds.length ? h("div", { class: "health" }, data.kinds.map(kind => [h("span", { style: `--tool: ${KIND_COLORS[kind.kind]}` }, icon(kind.kind), kind.kind),
      h("progress", { max: kind.total, value: kind.online, style: `--accent: ${KIND_COLORS[kind.kind]}`, "aria-label": `${kind.kind} en ligne` }), h("span", { class: "num" }, `${kind.online} sur ${kind.total} en ligne`)])) : h("p", { class: "soft" }, "Aucun équipement. ", link("supervision", "Lancez un scan"), " ou ", link("inventaire", "ajoutez-les à l'inventaire"), "."));
    alerts.replaceChildren(...(data.alerts.length ? data.alerts.map(alert => line(alert.title, alert.detail, alert.time, alert.level === "error" ? "bad" : "warn")) : [h("li", { class: "ok" }, "Rien à signaler.")]));
    activity.replaceChildren(...(data.activity.length ? data.activity.map(item => line(`${item.kind[0].toUpperCase()}${item.kind.slice(1)} : ${item.target}`, item.detail, item.created_at, item.status === "error" ? "bad" : "")) : [h("li", { class: "soft" }, "Les opérations lancées apparaîtront ici.")]));
    system.replaceChildren(...[["Processeur", data.system.cpu], ["Mémoire", data.system.memory], ["Disque", data.system.disk]].flatMap(([name, value]) => [h("span", {}, name), h("progress", { max: 100, value, "aria-label": name }), h("span", { class: "num" }, `${Math.round(value)} %`)]),
      h("p", { class: "full soft" }, `En marche depuis ${duration(data.system.uptime)}. TFTP ${data.tftp ? "démarré" : "arrêté"}, Syslog ${data.syslog ? `démarré (${plural(data.syslog_count, "message")})` : "arrêté"}.`),
      ...data.next_tasks.map(task => h("p", { class: "full soft" }, `Prochaine sauvegarde « ${task.name} » : ${date(task.next_run)}`)));
  }
  on("states jobs_done services", () => !root.closest("[hidden]") && act(null, refresh));
  const root = h("div", { class: "page" }, h("div", { class: "hero" }, h("img", { src: "img/logo.png", alt: "" }), h("h1", {}, "NetOpsKit"), counts),
    h("div", { class: "stack wide" }, h("div", { class: "board" }, Object.entries(TOOLS).map(([title, tools]) => h("section", {}, h("h2", {}, title), h("div", {}, tools.map(([name, path]) => h("a", { href: `#${path}`, style: `--tool: ${COLORS[name]}` }, icon(name), name)))))),
      h("div", { class: "cols" }, h("div", { class: "stack wide" }, group("À surveiller", alerts), group("Santé du réseau", health), group("Serveur", system)), group("Activité récente", activity))));
  return Object.assign(root, { show() { act(null, refresh); timer = setInterval(() => refresh().catch(() => {}), 10000); }, hide: () => clearInterval(timer) });
}

export function editDevice(device) {
  const secret = has => ({ type: "password", placeholder: has ? "Inchangé" : "" });
  const value = name => ({ value: device?.[name] ?? "" });
  const box = formDialog(device ? `Modifier ${device.name}` : "Ajouter un équipement", [
    h("div", { class: "fields" }, field("Adresse IP", input("ip", { required: true, ...value("ip"), placeholder: "192.168.1.1" })), field("Nom (facultatif)", input("name", { maxlength: 100, ...value("name") })), field("Type", select("kind", S.catalogue.kinds, device?.kind || "Autre"))),
    h("p", { class: "soft" }, "L'adresse suffit pour surveiller l'équipement par ping."),
    h("details", { open: !!device }, h("summary", {}, "Accès SSH et détails (facultatif)"), h("div", { class: "fields" }, field("Identifiant", input("username", value("username"))), field("Mot de passe", input("password", secret(device?.has_password))), field("Mot de passe enable", input("enable_password", secret(device?.has_enable))),
      field("Port SSH", input("port", { type: "number", min: 1, max: 65535, value: device?.port || 22 })), field("Clé SSH", select("key_id", [["", "Aucune"], ...S.keys.map(key => [key.id, key.name])], device?.key_id || "")), field("Emplacement", input("location", value("location"))), field("Fabricant", input("vendor", { list: "vendors", ...value("vendor") })), field("Modèle", input("model", value("model"))),
      field("N° de série", input("serial", value("serial"))), field("Adresse MAC", input("mac", value("mac"))), field("Notes", h("textarea", { name: "notes", rows: 3, value: device?.notes || "" }), true))),
    h("datalist", { id: "vendors" }, ["Cisco", "Stormshield", "Fortinet", "pfSense", "Juniper", "Arista"].map(name => h("option", { value: name })))],
  device ? "Enregistrer" : "Ajouter", data => api(device ? "PUT" : "POST", device ? `devices/${device.id}` : "devices", { ...data, name: data.name.trim() || data.ip.trim(), port: +data.port || 22, key_id: data.key_id ? +data.key_id : null, password: data.password || null, enable_password: data.enable_password || null }), true);
  box.querySelector("[name=ip]").focus();
}

export function inventoryPage() {
  const search = h("input", { type: "search", placeholder: "Nom, adresse, type, emplacement", "aria-label": "Rechercher" }), list = h("div", { class: "scroll tall" });
  function draw() {
    const words = search.value.toLowerCase();
    const devices = S.devices.filter(device => [device.name, device.ip, device.kind, device.location, device.vendor, device.model].some(text => text.toLowerCase().includes(words)));
    list.replaceChildren(table(["Nom", "Adresse", "Type", "État", "Identifiant", "Emplacement", ""], devices.map(device => h("tr", {}, h("td", {}, device.name), h("td", { class: "mono" }, device.ip), h("td", { style: `--tool: ${KIND_COLORS[device.kind]}` }, h("span", { style: "color: var(--tool); margin-right: 7px" }, icon(device.kind)), device.kind),
      h("td", {}, status(S.states[device.id]?.online)), h("td", {}, device.username || h("span", { class: "soft" }, "–")), h("td", {}, device.location),
      h("td", { class: "end" }, button("SSH", () => connectTo(device), "plain"), button("Sauvegarder", () => backupDevice(device), "plain"), button("Carte", () => locate(device.id), "plain"), button("Modifier", () => editDevice(device), "plain"),
        button("Oublier la clé SSH", async () => { if (await confirm("Oublier la clé SSH de cet équipement ?", "À faire seulement si l'équipement a été réinitialisé ou remplacé : la prochaine clé présentée sera acceptée.", "Oublier la clé")) { await api("DELETE", `devices/${device.id}/host-key`); toast("Clé oubliée", "success"); } }, "plain"),
        button("Supprimer", async () => { if (await confirm("Supprimer cet équipement ?", `${device.name} (${device.ip}) sera aussi retiré de la carte. Ses sauvegardes sont conservées.`, "Supprimer")) await api("DELETE", `devices/${device.id}`); }, "plain bad")))),
    S.devices.length ? "Aucun équipement ne correspond à cette recherche." : "Ajoutez vos équipements une fois : ils seront proposés dans tous les outils."));
  }
  search.addEventListener("input", draw);
  on("devices states", draw);
  draw();
  return page("Inventaire", "Inventaire", h("div", { class: "stack" }, h("div", { style: "max-width: 360px" }, search), list), [button("Ajouter un équipement", () => editDevice(), "primary")]);
}

export function historyPage() {
  const backups = h("div", { class: "scroll tall" }), configurations = h("div", { class: "scroll tall" }), operations = h("div", { class: "scroll tall" }), summary = h("p", { class: "num" });
  const drop = (path, name) => async () => { if (await confirm("Supprimer définitivement ?", name, "Supprimer")) { await api("DELETE", path); await refresh(); } };
  async function refresh() {
    const [saved, generated, done] = await Promise.all([api("GET", "backups"), api("GET", "configurations"), api("GET", "operations")]);
    const good = saved.filter(item => !item.error);
    summary.textContent = `${plural(saved.length, "sauvegarde")}, dont ${good.length} réussie(s). Espace utilisé : ${size(good.reduce((total, item) => total + item.size, 0))}.`;
    backups.replaceChildren(table(["Date", "Équipement", "Adresse", "Résultat", ""], saved.map(item => h("tr", {}, h("td", { class: "num" }, date(item.created_at)), h("td", {}, item.name), h("td", { class: "mono" }, item.ip), h("td", {}, item.error ? h("span", { class: "bad" }, item.error) : h("span", { title: item.file }, size(item.size))),
      h("td", { class: "end" }, item.error ? "" : [button("Voir", async () => { const file = await api("GET", `backups/${item.id}`); showText(file.name, file.content); }, "plain"),
        button("Restaurer", async () => { const file = await api("GET", `backups/${item.id}`); if (await confirm("Restaurer cette sauvegarde ?", `La configuration de ${item.name} va être préparée pour l'injection. Les commandes s'ajoutent à la configuration actuelle : celles qui n'étaient pas dans la sauvegarde restent en place.`, "Préparer l'injection", false)) loadConfig(file.content); }, "plain")],
      button("Supprimer", drop(`backups/${item.id}`, `Sauvegarde de ${item.name} du ${date(item.created_at)}`), "plain bad")))), "Aucune sauvegarde. Lancez-en une depuis Maintenance."));
    configurations.replaceChildren(table(["Date", "Nom", "Outil", "Taille", ""], generated.map(item => h("tr", {}, h("td", { class: "num" }, date(item.created_at)), h("td", {}, item.name), h("td", {}, item.tool), h("td", { class: "num" }, size(item.size)),
      h("td", { class: "end" }, button("Voir", async () => { const file = await api("GET", `configurations/${item.id}`); showText(file.name, file.content); }, "plain"), item.tool !== "Stormshield" && button("Injecter", async () => loadConfig((await api("GET", `configurations/${item.id}`)).content), "plain"),
        button("Supprimer", drop(`configurations/${item.id}`, item.name), "plain bad")))), "Aucune configuration enregistrée. Générez-en une, puis « Enregistrer »."));
    operations.replaceChildren(table(["Date", "Opération", "Cible", "Résultat"], done.map(item => h("tr", {}, h("td", { class: "num" }, date(item.created_at)), h("td", {}, item.kind), h("td", {}, item.target), h("td", { class: item.status === "error" ? "bad" : "" }, item.detail))), "Aucune opération."));
  }
  const root = page("Historique", "Historique", tabs([["Sauvegardes", h("div", { class: "stack" }, summary, backups)], ["Configurations", configurations], ["Opérations", operations]]));
  on("history jobs_done", () => !root.closest("[hidden]") && act(null, refresh));
  return Object.assign(root, { show: () => act(null, refresh) });
}

export function settingsPage() {
  const keys = h("div", { class: "scroll" });
  const number = (name, min, max) => input(name, { type: "number", min, max, required: true });
  const general = h("form", { class: "stack" }, group("Services", check("Démarrer TFTP avec NetOpsKit", "tftp_auto"), check("Démarrer Syslog avec NetOpsKit", "syslog_auto"), check("Enregistrer les messages Syslog dans des fichiers", "syslog_save"),
    h("div", { class: "fields" }, field("Conservation des fichiers Syslog (jours, 0 : toujours)", number("syslog_keep_days", 0, 3650)), field("Intervalle des pings (secondes)", number("ping_interval", 5, 3600))), h("div", {}, h("button", { class: "primary" }, "Enregistrer"))));
  const access = h("form", { class: "stack" }), fixed = h("p", { class: "soft" }, "Le mot de passe est fixé par NETOPSKIT_PASSWORD, dans le fichier .env du conteneur.");
  access.append(group("Mot de passe de NetOpsKit", h("div", { class: "fields" }, field("Actuel", h("input", { name: "current", type: "password", autocomplete: "current-password", required: true })), field("Nouveau (10 caractères au moins)", input("new", { type: "password", minlength: 10, required: true }))), h("div", {}, h("button", { class: "primary" }, "Changer le mot de passe"))));
  const folder = h("p", { class: "soft" });
  general.addEventListener("submit", event => {
    event.preventDefault();
    act(general.querySelector(".primary"), async () => {
      const data = values(general);
      await api("PUT", "settings", { ...data, syslog_keep_days: +data.syslog_keep_days, ping_interval: +data.ping_interval });
      toast("Réglages enregistrés", "success");
    });
  });
  access.addEventListener("submit", event => {
    event.preventDefault();
    act(access.querySelector(".primary"), async () => { await api("PUT", "password", values(access)); access.reset(); toast("Mot de passe changé. Les autres navigateurs sont déconnectés.", "success"); });
  });
  const draw = () => keys.replaceChildren(table(["Nom", "Ajoutée", ""], S.keys.map(key => h("tr", {}, h("td", {}, key.name), h("td", { class: "num" }, date(key.created_at)),
    h("td", { class: "end" }, button("Supprimer", async () => { if (await confirm("Supprimer cette clé ?", `${key.name} ne sera plus utilisable par les équipements associés.`, "Supprimer")) await api("DELETE", `keys/${key.id}`); }, "plain bad")))), "Aucune clé."));
  on("devices", draw);
  draw();
  const add = () => {
    const area = h("textarea", { name: "content", rows: 9, required: true, spellcheck: "false", placeholder: "-----BEGIN OPENSSH PRIVATE KEY-----" });
    formDialog("Ajouter une clé SSH", [field("Nom", input("name", { required: true })), field("Clé privée, sans phrase secrète", area), h("p", { class: "soft" }, "Elle est chiffrée sur le serveur et n'est jamais réaffichée.")], "Ajouter", data => api("POST", "keys", data));
  };
  return Object.assign(page("Paramètres", "Paramètres", h("div", { class: "cols" }, h("div", { class: "stack wide" }, general, group("Clés SSH", keys, h("div", {}, button("Ajouter une clé", add)))),
    h("div", { class: "stack wide" }, access, fixed, group("Serveur", folder, h("div", { class: "row" }, button("Redémarrer NetOpsKit", async () => { if (await confirm("Redémarrer NetOpsKit ?", "Les sessions ouvertes et les opérations en cours seront interrompues.", "Redémarrer")) await api("POST", "restart"); }), button("Se déconnecter", async () => { await api("POST", "logout"); location.reload(); })))))), {
    show: () => act(null, async () => {
      const data = await api("GET", "settings");
      for (const el of general.elements) if (el.name) el[el.type === "checkbox" ? "checked" : "value"] = data[el.name];
      access.hidden = data.password_fixed;
      fixed.hidden = !data.password_fixed;
      folder.textContent = `Dossier des sauvegardes dans le conteneur : ${data.backups}`;
    }),
  });
}
