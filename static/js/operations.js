// Maintenance, mise à jour IOS, TFTP
import { S, act, api, button, check, confirm, date, devicePicker, deviceSelect, duration, field, formDialog, group, h, input, jobList, launched, on, page, pickFile, plural, select, showText, size, table, tabs, target, toast, values } from "./core.js";

const FREQUENCIES = { minutes: "minute(s)", hourly: "heure(s)", daily: "jour(s)", weekly: "semaine(s)", monthly: "mois (30 jours)" };
const every = ({ interval, frequency }) => {
  const unit = FREQUENCIES[frequency].split(" ")[0].replace("(s)", "");
  return interval === 1 ? `Chaque ${unit}` : `${frequency === "daily" || frequency === "monthly" ? "Tous" : "Toutes"} les ${interval} ${unit === "mois" ? unit : `${unit}s`}`;
};
const SENS = { download: "Envoi", upload: "Réception" };
const request = (form, picker) => ({ ...values(form), device_ids: picker.ids() });
const submit = (form, action) => form.addEventListener("submit", event => { event.preventDefault(); act(form.querySelector(".primary, .danger"), action); });
const localTime = text => text.replace(" ", "T").slice(0, 16);
let maintenance;

export function backupDevice(device) {
  location.hash = "maintenance";
  maintenance.backup(device);
}

export function maintenancePage() {
  // Réinitialisation
  const resetPicker = devicePicker(), resetJobs = jobList(["réinitialisation"]);
  const reset = h("form", { class: "stack" }, group("Équipements à réinitialiser", resetPicker, h("div", { class: "fields" }, field("Type", select("kind", ["Routeur", "Switch", "Stormshield"], "Routeur"))),
    h("p", { class: "warn" }, "La configuration de démarrage est effacée, puis l'équipement redémarre. Sauvegardez-la d'abord."), h("div", {}, h("button", { class: "danger" }, "Réinitialiser"))));
  submit(reset, async () => {
    const data = request(reset, resetPicker);
    const names = [...S.devices.filter(device => data.device_ids.includes(device.id)).map(device => `${device.name} (${device.ip})`), ...data.ips.split(",").map(ip => ip.trim()).filter(Boolean)];
    if (!names.length) throw new Error("Choisissez au moins un équipement.");
    if (!await confirm(`Réinitialiser ${plural(names.length, "équipement")} ?`, `${names.join("\n")}\n\nType : ${data.kind}. Leur configuration sera définitivement effacée.`, "Effacer et redémarrer")) return;
    launched(resetJobs, await api("POST", "reset", { ...data, confirm: true }));
  });
  // Sauvegarde
  const backupPicker = devicePicker(), backupJobs = jobList(["sauvegarde", "planifiée"]);
  const backup = h("form", { class: "stack" }, group("Équipements à sauvegarder", backupPicker, field("Sous-dossier (facultatif)", input("folder", { placeholder: "site-nord" })),
    h("div", { class: "row" }, h("button", { class: "primary" }, "Sauvegarder"), button("Configuration SCP à appliquer", () => showText("scp.txt", S.catalogue.scp)), h("a", { class: "button", href: "#historique" }, "Voir les sauvegardes"))));
  submit(backup, async () => launched(backupJobs, await api("POST", "backup", request(backup, backupPicker))));
  // Tâches planifiées
  const tasks = h("div", { class: "scroll tall" }), taskJobs = jobList(["planifiée"]);
  async function drawTasks() {
    const list = await api("GET", "tasks");
    tasks.replaceChildren(table(["Nom", "Équipements", "Fréquence", "Dernière exécution", "Prochaine", ""], list.map(task => h("tr", {}, h("td", {}, task.name),
      h("td", {}, plural(task.targets.device_ids.length + task.targets.ips.split(",").filter(ip => ip.trim()).length, "équipement")), h("td", {}, every(task)),
      h("td", { class: "num" }, task.last_run ? date(task.last_run) : "Jamais"), h("td", { class: "num" }, task.enabled ? date(task.next_run) : h("span", { class: "soft" }, "Suspendue")),
      h("td", { class: "end" }, button("Exécuter", async () => { launched(taskJobs, await api("POST", `tasks/${task.id}/run`)); }, "plain"),
        button(task.enabled ? "Suspendre" : "Reprendre", async () => { await api("POST", `tasks/${task.id}/toggle`); await drawTasks(); }, "plain"), button("Modifier", () => editTask(task), "plain"),
        button("Supprimer", async () => { if (await confirm("Supprimer cette tâche ?", task.name, "Supprimer")) { await api("DELETE", `tasks/${task.id}`); await drawTasks(); } }, "plain bad"))))
    , "Aucune tâche. Créez-en une pour sauvegarder vos équipements automatiquement."));
  }
  function editTask(task) {
    const targets = task?.targets || { device_ids: [], ips: "", username: "" };
    const picker = devicePicker(targets.device_ids, targets.ips, targets.username);
    if (targets.has_password) picker.querySelector("[name=password]").placeholder = "Inchangé";
    const tomorrow = new Date(Date.now() + 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    formDialog(task ? "Modifier la tâche" : "Nouvelle sauvegarde planifiée", [h("div", { class: "fields" }, field("Nom", input("name", { required: true, value: task?.name || "" })), field("Sous-dossier (facultatif)", input("folder", { value: task?.folder || "" })),
      field("Tous les", input("interval", { type: "number", min: 1, max: 1000, required: true, value: task?.interval || 1 })), field("Unité", select("frequency", Object.entries(FREQUENCIES), task?.frequency || "daily")),
      field("Prochaine exécution", input("next_run", { type: "datetime-local", required: true, value: task ? localTime(task.next_run) : `${tomorrow}T02:00` }))), picker, check("Tâche active", "enabled", task ? !!task.enabled : true)],
    "Enregistrer", async data => {
      const body = { ...data, interval: +data.interval, device_ids: picker.ids(), keep_password: !!targets.has_password && !data.password };
      await api(task ? "PUT" : "POST", task ? `tasks/${task.id}` : "tasks", body);
      await drawTasks();
    }, true);
  }
  on("tasks", () => act(null, drawTasks));
  const view = tabs([["Sauvegarder", h("div", { class: "cols" }, backup, group("Suivi", backupJobs))], ["Tâches planifiées", h("div", { class: "stack" }, h("div", {}, button("Nouvelle tâche", () => editTask(), "primary")), tasks, taskJobs), () => act(null, drawTasks)],
    ["Réinitialiser", h("div", { class: "cols" }, reset, group("Suivi", resetJobs))]]);
  maintenance = { backup(device) { view.pick(0); backupPicker.choose([device.id]); } };
  return page("Maintenance", "Maintenance", view);
}

export function updatePage() {
  const device = deviceSelect(), jobs = jobList(["mise à jour", "détection IOS"]);
  const images = h("datalist", { id: "images" }), version = h("p", { hidden: true });
  const form = h("form", { class: "stack wide" }, group("Équipement", device, field("Mot de passe enable (vide : celui de l'inventaire)", input("enable_password", { type: "password" })),
    h("div", {}, button("Détecter la version IOS", async () => {
      if (!device.querySelector("input[name=ip]").reportValidity() || !device.querySelector("input[name=username]").reportValidity()) return;
      launched(jobs, await api("POST", "ios-update", { ...target(values(form)), image: "" }));
    })), version),
  group("Nouvelle image", field("Nom du fichier .bin", input("image", { required: true, list: "images", placeholder: "c3560-advipservicesk9-mz.122-44.SE6.bin", pattern: "[\\w./\\-]+" })), images,
    field("Adresse du serveur TFTP, vue de l'équipement", input("tftp_server", { required: true, placeholder: "192.168.1.100", value: /^\d+(\.\d+){3}$/.test(location.hostname) && !location.hostname.startsWith("127.") ? location.hostname : "" })),
    h("p", { class: "soft" }, "Déposez l'image dans l'outil ", h("a", { href: "#tftp" }, "TFTP"), " et démarrez le serveur."), h("div", {}, h("button", { class: "primary" }, "Mettre à jour"))));
  submit(form, async () => {
    const data = target(values(form));
    if (!await confirm("Mettre à jour cet équipement ?", `Image : ${data.image}\nServeur TFTP : ${data.tftp_server}\n\nL'équipement redémarrera à la fin de la copie. Ne coupez pas son alimentation.`, "Mettre à jour", false)) return;
    launched(jobs, await api("POST", "ios-update", data));
  });
  on("jobs", () => {
    const job = [...S.jobs.values()].reverse().find(item => item.result?.version);
    version.hidden = !job;
    if (job) version.textContent = `Version détectée sur ${job.target} : ${job.result.version}`;
  });
  return Object.assign(page("Mise à jour", "Mise à jour IOS", h("div", { class: "cols" }, form, group("Suivi", jobs))), {
    show: () => act(null, async () => images.replaceChildren(...(await api("GET", "tftp")).files.map(file => h("option", { value: file.name })))),
  });
}

export function tftpPage() {
  const state = h("p"), transfers = h("div", { class: "scroll" }), files = h("div", { class: "scroll" }), log = h("div", { class: "log", tabindex: 0, role: "log", "aria-label": "Journal TFTP" });
  const toggle = button("", async () => { await api("POST", `tftp/${S.tftp ? "stop" : "start"}`); await refresh(); }, "primary");
  const upload = h("progress", { max: 100, value: 0, hidden: true, "aria-label": "Envoi du fichier" });
  let timer;
  async function refresh() {
    const data = await api("GET", "tftp");
    toggle.textContent = data.running ? "Arrêter le serveur" : "Démarrer le serveur";
    toggle.className = data.running ? "" : "primary";
    state.replaceChildren(h("span", { class: data.running ? "ok" : "soft" }, data.running ? `En marche depuis ${duration(data.uptime)}` : "Arrêté"), `, port ${data.port}/udp`);
    transfers.replaceChildren(table(["Client", "Fichier", "Sens", "Transféré", "Reste"], data.transfers.map(item => h("tr", {}, h("td", { class: "mono" }, item.client), h("td", {}, item.filename), h("td", {}, SENS[item.direction] || item.direction),
      h("td", { class: "num" }, size(item.progress), item.file_size ? ` sur ${size(item.file_size)}` : ""), h("td", { class: "num" }, item.completed ? h("span", { class: "ok" }, "Terminé") : item.remaining_time == null ? "–" : duration(item.remaining_time)))), "Aucun transfert récent."));
    files.replaceChildren(table(["Fichier", "Taille", "Modifié", ""], data.files.map(file => h("tr", {}, h("td", {}, file.name), h("td", { class: "num" }, size(file.size)), h("td", { class: "num" }, new Date(file.modified * 1000).toLocaleDateString("fr-FR")),
      h("td", { class: "end" }, h("a", { class: "button plain", href: `/api/tftp/files/${encodeURIComponent(file.name)}`, download: file.name.split("/").pop() }, "Télécharger"),
        button("Supprimer", async () => { if (await confirm("Supprimer ce fichier ?", file.name, "Supprimer")) await api("DELETE", `tftp/files/${encodeURIComponent(file.name)}`); await refresh(); }, "plain bad")))), "Aucun fichier. Ajoutez une image IOS ou un firmware : le serveur TFTP le proposera aux équipements."));
    log.replaceChildren(...data.logs.map(line => h("div", { class: line.level }, h("time", {}, line.time), line.text)));
    log.scrollTop = log.scrollHeight;
  }
  // XMLHttpRequest : fetch n'indique pas l'avancement d'un envoi
  const send = file => new Promise((resolve, reject) => {
    const call = new XMLHttpRequest();
    call.open("PUT", `/api/tftp/files/${encodeURIComponent(file.name)}`);
    call.upload.onprogress = event => { upload.value = event.loaded * 100 / event.total; };
    call.onload = () => call.status < 300 ? resolve() : reject(new Error(JSON.parse(call.responseText || "{}").detail || "Envoi refusé"));
    call.onerror = () => reject(new Error("Envoi interrompu"));
    call.onloadend = () => { upload.hidden = true; };
    upload.hidden = false;
    upload.value = 0;
    call.send(file);
  });
  on("tftp services", () => !root.closest("[hidden]") && act(null, refresh));
  const root = page("TFTP", "Serveur TFTP", h("div", { class: "cols" }, h("div", { class: "stack wide" }, group("Fichiers", files, upload, h("div", {}, button("Ajouter un fichier", () => pickFile("", async file => { await send(file); toast(`${file.name} ajouté`, "success"); await refresh(); })))), group("Transferts en cours", transfers)),
    group("Journal", state, log)), [toggle]);
  return Object.assign(root, { show() { act(null, refresh); timer = setInterval(() => S.tftp && refresh().catch(() => {}), 2000); }, hide: () => clearInterval(timer) });
}
