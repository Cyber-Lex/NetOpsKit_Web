// Les huit espaces du module Windows
import { api, button, confirm, copy, date, dialog, field, formDialog, group, h, input, on, pickFile, plural, save, select, table, tabs, toast } from "../core.js";
import { PHASES } from "./catalog.js";
import { builder } from "./builder.js";
import { decode, importJson, importTree, parseXml } from "./importer.js";
import { LIBRARY, LIBRARY_CATEGORIES, defaultsOf, textOf, toScript } from "./library.js";
import { SECTIONS, changes, clean, defaults, masked } from "./model.js";
import { configJson, envelope, zip } from "./pack.js";
import { softwarePicker } from "./picker.js";
import { fileName, fromSoftware, newScript, toText } from "./scripts.js";
import { SOFTWARE } from "./software.js";
import { studio } from "./studio.js";
import { TEMPLATES } from "./templates.js";
import { build } from "./unattend.js";
import { destructive } from "./validate.js";
import { D, codeView, freeName, ofKind, refreshItems, searchBox, showDiff, star, words } from "./ui.js";

const TABS = ["dashboard", "studio", "builder", "software", "library", "saved", "templates", "transfer"];
const read = async id => (await api("GET", `windows/${id}`)).content;

export async function workspace() {
  await refreshItems();
  const go = name => view.pick(TABS.indexOf(name));
  const configurator = studio(), scripts = builder({ toConfig: item => { configurator.addScript(item); toast("Script ajouté à la configuration ouverte, à la première connexion", "success"); } });
  const openConfig = async (config, options) => { if (await configurator.open(config, options)) { go("studio"); return true; } return false; };
  const openScript = async (script, id) => { if (await scripts.open(script, id)) go("builder"); };
  const openItem = async item => item.kind === "script" ? openScript(await read(item.id), item.id) : openConfig({ ...await read(item.id), ...(item.kind === "model" ? { name: freeName("config", item.name) } : {}) }, { item: item.kind === "config" ? item.id : null });

  // Tableau de bord
  const board = h("div", { class: "stack wide" });
  const recent = items => h("ul", { class: "lines" }, items.map(item => h("li", {}, h("span", {}, button(item.name, () => openItem(item), "plain")), h("small", { class: "num" }, date(item.updated_at)), h("small", {}, { config: "Configuration", script: "Script", model: "Modèle" }[item.kind], item.description && `. ${item.description}`))));
  function drawBoard() {
    const latest = D.items.filter(item => item.kind !== "pack").slice(0, 6), loved = TEMPLATES.filter(item => D.favourites.has(`model:${item.id}`)), open = configurator.current();
    board.replaceChildren(h("div", { class: "row" }, button("Nouvelle configuration", () => openConfig(defaults()), "primary"), button("Nouveau script", () => openScript(newScript())), button("Partir d'un modèle", () => go("templates")), button("Importer un fichier", () => go("transfer")), button("Mes configurations", () => go("saved")), button("Logiciels", () => go("software")), button("Scripts prêts", () => go("library"))),
      h("p", { class: "num" }, `${plural(ofKind("config").length, "configuration enregistrée", "configurations enregistrées")}, ${plural(ofKind("script").length, "script enregistré", "scripts enregistrés")}, ${plural(ofKind("model").length, "modèle personnel", "modèles personnels")}.`),
      h("div", { class: "cols" }, group("Reprendre", open.dirty && h("p", {}, h("b", {}, open.config.name || "Sans nom"), h("span", { class: "warn" }, " : modifications non enregistrées. "), button("Continuer", () => go("studio"))), latest.length ? recent(latest) : h("p", { class: "soft" }, "Rien d'enregistré pour l'instant. Partez d'un modèle : vous aurez un fichier prêt en quelques minutes.")),
        group("Modèles favoris", loved.length ? h("ul", { class: "lines" }, loved.map(item => h("li", {}, h("span", {}, item.name), button("Utiliser", () => openConfig(item.config()), "plain"), h("small", {}, item.text)))) : h("p", { class: "soft" }, "Marquez un modèle d'une étoile pour le retrouver ici."), h("div", {}, button("Voir les modèles", () => go("templates"))))),
      group("Comment ça marche", h("ol", { class: "steps-list" }, h("li", {}, "Réglez Windows, puis vérifiez le résumé."), h("li", {}, "Exportez le pack ZIP et copiez son contenu à la racine de la clé USB d'installation."), h("li", {}, "Essayez-le dans une machine virtuelle avant un vrai PC.")), h("p", { class: "soft" }, "NetOpsKit n'exécute aucun script et n'envoie rien à l'extérieur. Les mots de passe et la clé de produit ne quittent pas ce navigateur.")));
  }

  // Bibliothèque de logiciels
  let picked = [];
  const picker = softwarePicker(() => picked, list => { picked = list; });
  const needPicked = () => { if (!picked.length) throw new Error("Choisissez d'abord des logiciels."); };
  const software = h("div", { class: "stack wide" }, h("div", { class: "row sticky" }, button("Créer un script d'installation", () => { needPicked(); return openScript(newScript({ name: "Installation des logiciels", blocks: fromSoftware(picked, true) })); }, "primary"), button("Ajouter au script ouvert", () => { needPicked(); scripts.add(fromSoftware(picked, true)); toast(`${plural(picked.length, "bloc ajouté", "blocs ajoutés")} au script`, "success"); }), button("Ajouter à la configuration Windows", () => { needPicked(); const count = configurator.addSoftware(picked); toast(count ? `${plural(count, "logiciel ajouté", "logiciels ajoutés")} à la configuration` : "Ces logiciels y sont déjà", "success"); }), h("span", { class: "soft" }, `${SOFTWARE.length} logiciels au catalogue, identifiants vérifiés dans l'index officiel de WinGet le 27 décembre 2026.`)), picker);

  // Bibliothèque de scripts
  let word = "", kind = "";
  const shelf = h("div", { class: "stack wide" });
  const toItem = (item, params) => { const script = toScript(item, params); return { name: item.name, type: "ps1", phase: item.phase, content: item.blocks ? toText(script, "ps1", { embedded: true }) : item.write(params || defaultsOf(item)) }; };
  function withParams(item, label, action) { if (!item.params?.length) return action(defaultsOf(item)); formDialog(item.name, h("div", { class: "fields" }, item.params.map(p => field(p.label, input(p.key, { value: p.default, required: true })))), label, action); }
  function preview(item) { const code = codeView({ label: item.name, onSave: text => save(`${fileName(item.name)}.ps1`, `\ufeff${text.replaceAll("\n", "\r\n")}`) }); code.set(textOf(item), "ps1"); dialog(item.name, code, [], true, "Fermer"); }
  function drawShelf() {
    const list = LIBRARY.filter(item => (!kind || (kind === "★" ? D.favourites.has(`script:${item.id}`) : item.category === kind)) && words(`${item.name} ${item.text} ${item.category}`).includes(word));
    shelf.replaceChildren(...(list.length ? LIBRARY_CATEGORIES.filter(name => list.some(item => item.category === name)).map(name => group(name, list.filter(item => item.category === name).map(item => h("article", { class: "entry" }, h("div", { class: "row" }, h("h3", {}, item.name), star(`script:${item.id}`, item.name)), h("p", {}, item.text), item.warning && h("p", { class: "warn" }, item.warning),
      h("dl", {}, [["Langage", item.language], ["Compatible", item.win], ["Droits", item.rights], ["Moment conseillé", PHASES[item.phase].label], ["Prérequis", item.needs], ["Paramètres", item.params?.length ? item.params.map(p => p.label).join(", ") : "Aucun"], ["Source", item.source]].flatMap(([key, value]) => [h("dt", {}, key), h("dd", {}, value)])),
      h("div", { class: "row" }, button("Aperçu", () => preview(item)), button("Personnaliser", () => withParams(item, "Ouvrir dans le générateur", params => openScript(toScript(item, params)))), button("Ajouter au script ouvert", () => withParams(item, "Ajouter", params => { scripts.add(toScript(item, params).blocks); toast("Ajouté au script ouvert", "success"); })), button("Ajouter à la configuration Windows", () => withParams(item, "Ajouter", params => { configurator.addScript(toItem(item, params)); toast(`Ajouté : ${PHASES[item.phase].label.toLowerCase()}`, "success"); })),
        button("Copier", () => copy(textOf(item)), "plain"), button("Télécharger", () => withParams(item, "Télécharger", params => save(`${fileName(item.name)}.ps1`, `\ufeff${textOf(item, params).replace(/\r?\n/g, "\r\n")}`)), "plain"), button("Dupliquer dans mes scripts", async () => { const script = toScript(item); script.name = freeName("script", script.name); await api("POST", "windows", { kind: "script", name: script.name, description: item.text, tags: "ps1", content: script }); toast("Copié dans vos éléments enregistrés", "success"); }, "plain")))))) : [h("p", { class: "empty" }, "Aucun script ne correspond.")]));
  }
  const library = h("div", { class: "stack" }, h("div", { class: "filters" }, searchBox("Chercher un script", value => { word = words(value); drawShelf(); }), select("", [["", "Toutes les catégories"], ["★", "Favoris"], ...LIBRARY_CATEGORIES], "", { "aria-label": "Catégorie", onchange: event => { kind = event.target.value; drawShelf(); } })), shelf);

  // Mes configurations
  let query = "", type = "";
  const LABELS = { config: "Configuration", script: "Script", model: "Modèle", pack: "Pack de logiciels" }, saved = h("div", { class: "scroll tall" });
  const body = (item, content, extra) => ({ kind: item.kind, name: item.name, description: item.description, tags: item.tags, content, ...extra });
  function rename(item) {
    formDialog("Modifier la fiche", h("div", { class: "fields" }, field("Nom", input("name", { value: item.name, required: true, maxlength: 100 })), field("Étiquettes, séparées par des virgules", input("tags", { value: item.tags, maxlength: 200 })), field("Description", input("description", { value: item.description, maxlength: 500 }), true)), "Enregistrer", async data => { const content = await read(item.id); await api("PUT", `windows/${item.id}`, body(item, item.kind === "pack" ? content : { ...content, ...data, name: data.name.trim() }, { ...data, name: data.name.trim() })); });
  }
  const isConfig = item => ["config", "model"].includes(item.kind), toJson = (item, content) => isConfig(item) ? configJson(clean(content)) : envelope(item.kind, content);
  const accepted = async danger => !danger.length || confirm("Une configuration efface un disque", danger.join("\n"), "Exporter quand même");
  async function exportItem(item) {
    const content = await read(item.id);
    if (await accepted(isConfig(item) ? destructive(clean(content)) : [])) save(`${fileName(item.name)}.json`, toJson(item, content));
  }
  function drawSaved() {
    const list = D.items.filter(item => (!type || (type === "★" ? D.favourites.has(`item:${item.id}`) : item.kind === type)) && words(`${item.name} ${item.description} ${item.tags}`).includes(query));
    saved.replaceChildren(table(["", "Nom", "Type", "Étiquettes", "Modifié le", ""], list.map(item => h("tr", {}, h("td", {}, star(`item:${item.id}`, item.name)), h("td", {}, item.name, item.description && h("small", { class: "soft block" }, item.description)), h("td", {}, LABELS[item.kind]), h("td", {}, item.tags), h("td", { class: "num" }, date(item.updated_at)),
      h("td", { class: "end" }, item.kind !== "pack" && button("Ouvrir", () => openItem(item), "plain"), button("Renommer", () => rename(item), "plain"), button("Dupliquer", async () => { const name = freeName(item.kind, `${item.name.slice(0, 90)} (copie)`), content = await read(item.id); await api("POST", "windows", body(item, { ...content, name }, { name })); toast("Copie créée", "success"); }, "plain"), button("Exporter", () => exportItem(item), "plain"),
        button("Supprimer", async () => { if (!await confirm("Supprimer cet élément ?", `« ${item.name} » sera supprimé définitivement.`, "Supprimer")) return; await api("DELETE", `windows/${item.id}`); configurator.forget(item.id); scripts.forget(item.id); }, "plain bad")))), D.items.length ? "Aucun élément ne correspond." : "Rien d'enregistré. Vos configurations, scripts, modèles et packs apparaîtront ici."));
  }
  const mine = h("div", { class: "stack" }, h("div", { class: "filters" }, searchBox("Nom, description ou étiquette", value => { query = words(value); drawSaved(); }), select("", [["", "Tous les types"], ["★", "Favoris"], ...Object.entries(LABELS)], "", { "aria-label": "Type", onchange: event => { type = event.target.value; drawSaved(); } })), saved, h("p", { class: "soft" }, "Les mots de passe et les clés de produit ne sont jamais enregistrés : ressaisissez-les avant d'exporter."));

  // Modèles
  const shelves = h("div", { class: "stack wide" });
  function look(item) {
    const config = item.config(), code = codeView({ label: `Fichier du modèle ${item.name}`, onCopy: false });
    code.set(build(masked(config)).xml, "xml");
    dialog(item.name, h("div", { class: "stack" }, h("p", {}, item.text, " ", h("span", { class: "soft" }, item.use)), h("dl", {}, SECTIONS.flatMap(([key]) => key === "general" ? [] : changes(config, key)).flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)])), h("details", {}, h("summary", {}, "Voir le fichier XML"), code)), [], true, "Fermer");
  }
  function drawTemplates() {
    const own = ofKind("model");
    shelves.replaceChildren(group("Modèles fournis", h("p", { class: "soft" }, "Aucun n'efface de disque, ne crée de compte ni ne contient de mot de passe."), h("div", { class: "cards" }, TEMPLATES.map(item => h("article", { class: "entry" }, h("div", { class: "row" }, h("h3", {}, item.name), star(`model:${item.id}`, item.name)), h("p", {}, item.text), h("p", { class: "soft" }, item.use), h("div", { class: "row" }, button("Utiliser", () => openConfig(item.config()), "primary"), button("Aperçu", () => look(item)), button("Dupliquer", async () => { const config = item.config(), name = freeName("model", item.name); await api("POST", "windows", { kind: "model", name, description: item.text, tags: "", content: { ...config, name } }); toast("Copié dans vos modèles", "success"); }, "plain"), button("Exporter", () => save(`${fileName(item.name)}.json`, configJson(item.config())), "plain")))))),
      group("Mes modèles", own.length ? h("ul", { class: "lines" }, own.map(item => h("li", {}, h("span", {}, item.name), h("span", { class: "row" }, button("Utiliser", () => openItem(item), "plain"), button("Renommer", () => rename(item), "plain"), button("Exporter", () => exportItem(item), "plain")), h("small", {}, item.description)))) : h("p", { class: "soft" }, "Dans le résumé d'une configuration, « Enregistrer comme modèle » l'ajoute ici.")));
  }

  // Importation et exportation
  const report = h("div", { class: "stack", role: "status" });
  async function importFile(file) {
    report.replaceChildren();
    const extension = file.name.split(".").at(-1).toLowerCase(), name = file.name.replace(/\.[^.]+$/, "").slice(0, 100);
    if (file.size > 2 * 1024 * 1024) throw new Error("Ce fichier dépasse 2 Mo.");
    const text = decode(new Uint8Array(await file.arrayBuffer())).replace(/^\ufeff/, "");
    if (extension === "json") {
      const { kind, data } = importJson(text);
      if (kind === "config") return report.replaceChildren(h("p", { class: "ok" }, `Configuration « ${data.name} » lue.`), h("div", {}, button("Ouvrir", () => openConfig(data, { unsaved: true }), "primary")));
      if (kind === "script") return report.replaceChildren(h("p", { class: "ok" }, `Script « ${data.name} » lu : ${plural(data.blocks.length, "bloc")}. Relisez-le avant de l'utiliser.`), h("div", {}, button("Ouvrir", () => openScript(data), "primary")));
      await api("POST", "windows", { kind: "pack", name: freeName("pack", data.name), description: data.text, content: data });
      return report.replaceChildren(h("p", { class: "ok" }, `Pack « ${data.name} » ajouté : ${plural(data.software.length, "logiciel")}.`));
    }
    if (["ps1", "cmd", "bat", "reg"].includes(extension)) {
      const item = { name, type: extension, phase: "firstlogon", content: text.replaceAll("\r\n", "\n") };
      return report.replaceChildren(h("p", { class: "ok" }, `Script « ${file.name} » lu, sans être exécuté.`), h("div", { class: "row" }, button("Ajouter à la configuration Windows", () => { configurator.addScript(item); configurator.go("scripts"); go("studio"); }, "primary"), ["ps1", "cmd", "bat"].includes(extension) && button("Ouvrir dans le générateur", () => openScript(newScript({ name, format: extension, blocks: [{ type: extension === "ps1" ? "ps" : "cmd", enabled: true, code: item.content }] })))));
    }
    if (extension !== "xml") throw new Error("Formats acceptés : XML, JSON, PS1, CMD, BAT et REG.");
    const { tree, comments } = parseXml(text), { config, known, notes } = importTree(tree, comments, name), code = { before: text, after: build(masked(config)).xml };
    report.replaceChildren(h("div", { class: "stack" }, h("p", { class: "ok" }, `« ${file.name} » analysé, sans rien exécuter.`), group("Réglages reconnus", h("p", {}, known.join(", ") || "Aucun")), notes.length > 0 && group("À savoir avant de continuer", h("ul", { class: "lines" }, notes.map(note => h("li", { class: note.level === "warn" ? "warn" : "" }, note.text)))), config.preserved.length > 0 && group("Éléments inconnus gardés", h("ul", { class: "lines" }, config.preserved.map((item, index) => h("li", {}, h("span", { class: "mono" }, item.node.n), h("small", {}, item.pass), h("small", {}, `${index + 1}. ${item.component}`))))),
      h("p", {}, "Le fichier exporté sera reconstruit : gardez l'original."), h("div", { class: "row" }, button("Ouvrir dans le générateur", () => openConfig(config, { unsaved: true }), "primary"), button("Comparer avec l'original", async () => { if (await confirm("Afficher la comparaison ?", "Le fichier d'origine s'affichera tel quel, mots de passe compris.", "Afficher", false)) showDiff("Original et fichier reconstruit", code.before, code.after); }))));
  }
  const drop = h("div", { class: "drop" }, h("p", {}, "Déposez un fichier ici : autounattend.xml, JSON de NetOpsKit, ou script PS1, CMD, BAT, REG."), h("div", {}, button("Choisir un fichier", () => pickFile(".xml,.json,.ps1,.cmd,.bat,.reg", importFile), "primary")), h("small", { class: "soft" }, "2 Mo au plus. Le fichier est lu dans ce navigateur, jamais exécuté."));
  drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", event => { event.preventDefault(); drop.classList.remove("over"); const file = event.dataTransfer.files[0]; if (file) importFile(file).catch(error => toast(error.message, "error")); });
  async function exportAll() {
    if (!D.items.length) throw new Error("Rien n'est enregistré pour l'instant.");
    const all = await Promise.all(D.items.map(async item => ({ item, content: await read(item.id) })));
    const danger = all.filter(({ item }) => isConfig(item)).flatMap(({ item, content }) => destructive(clean(content)).map(text => `${item.name} : ${text}`));
    if (await accepted(danger)) save("netopskit-windows.zip", zip(all.map(({ item, content }) => ({ path: `${item.kind}/${item.id}-${fileName(item.name)}.json`, data: toJson(item, content) }))));
  }
  const transfer = h("div", { class: "cols" }, group("Importer", drop, report), group("Exporter", h("p", {}, "Le fichier XML et le pack ZIP d'une configuration s'exportent depuis son résumé."), h("div", { class: "row" }, button("Ouvrir le résumé", () => { configurator.go("summary"); go("studio"); }), button("Tout exporter en ZIP", exportAll)), h("p", { class: "soft" }, "« Tout exporter » réunit vos configurations, scripts, modèles et packs en JSON, sans mot de passe ni clé de produit. Le texte de vos scripts y figure tel quel. Réimportez les fichiers un par un.")));

  const drawAll = () => { drawBoard(); drawShelf(); drawSaved(); drawTemplates(); };
  const view = tabs([["Tableau de bord", board, () => drawBoard()], ["Générateur Windows", configurator], ["Générateur de scripts", scripts], ["Bibliothèque de logiciels", software], ["Bibliothèque de scripts", library], ["Mes configurations", mine], ["Modèles prédéfinis", shelves], ["Importation et exportation", transfer]]);
  drawAll();
  on("windows", () => refreshItems().catch(() => {}));
  on("windows-items", drawAll);
  on("windows-tab", go);
  return view;
}
