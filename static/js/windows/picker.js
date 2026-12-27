// Choix des logiciels : catalogue filtrable, logiciels ajoutés à la main et packs
import { api, button, check, confirm, field, formDialog, h, input, on, pickFile, plural, readText, save, select, toast } from "../core.js";
import { CATEGORIES, PACKS, SOFTWARE, WINGET_ID, entry, findSoftware } from "./software.js";
import { envelope } from "./pack.js";
import { importJson } from "./importer.js";
import { D, freeName, ofKind, searchBox, star, words } from "./ui.js";

const HUES = Object.fromEntries(CATEGORIES.map((name, index) => [name, `hsl(${Math.round(index * 360 / CATEGORIES.length)} 45% 72%)`]));
const SCOPES = { both: "Pour tous ou pour un compte", user: "Pour le compte qui installe", noadmin: "Sans droits administrateur", "": "Pour tous" };

export function customSoftware(add) {
  const method = select("method", [["winget", "WinGet"], ["file", "Fichier EXE ou MSI du support"]]), id = field("Identifiant WinGet", input("id", { placeholder: "Editeur.Logiciel" })), file = field("Nom du fichier, dans le dossier Resources", input("file", { placeholder: "outil.msi" })), args = field("Arguments silencieux, selon l'éditeur", input("args", { placeholder: "/S" }));
  const draw = () => { id.hidden = method.value !== "winget"; file.hidden = args.hidden = !id.hidden; };
  method.addEventListener("change", draw); draw();
  formDialog("Ajouter un logiciel", [h("div", { class: "fields" }, field("Nom", input("name", { required: true, maxlength: 100 })), field("Méthode", method), id, file, args), h("p", { class: "soft" }, "« winget search nom » donne l'identifiant exact. NetOpsKit ne peut pas le vérifier ici.")], "Ajouter", data => {
    if (data.method === "winget" && !WINGET_ID.test(data.id.trim())) throw new Error("Un identifiant WinGet a la forme Editeur.Logiciel.");
    if (data.method === "file" && (!/^[^\\/:*?"<>|%]+\.(exe|msi)$/i.test(data.file.trim()) || data.file.includes(".."))) throw new Error("Donnez un nom de fichier .exe ou .msi, sans dossier.");
    add(data.method === "winget" ? { id: data.id.trim(), name: data.name.trim() } : { id: `fichier.${data.file.trim()}`, name: data.name.trim(), file: data.file.trim(), args: data.args.trim() });
  });
}
export const allPacks = async () => [...PACKS, ...await Promise.all(ofKind("pack").map(async item => ({ ...item, ...(await api("GET", `windows/${item.id}`)).content, name: item.name, saved: item.id })))];
export function savePack(software) {
  if (!software.length) throw new Error("Choisissez d'abord des logiciels.");
  formDialog("Enregistrer un pack", [h("div", { class: "fields" }, field("Nom", input("name", { required: true, maxlength: 100, value: freeName("pack", "Mon pack") })), field("Description", input("description", { maxlength: 300 }), true)), h("p", { class: "soft" }, `${plural(software.length, "logiciel")} : ${software.map(item => item.name).join(", ")}.`)], "Enregistrer", async data => {
    await api("POST", "windows", { kind: "pack", ...data, content: { text: data.description, software } });
    toast("Pack enregistré", "success");
  });
}

/** get() donne la sélection, set(liste) la remplace */
export function softwarePicker(get, set) {
  let word = "";
  const category = select("", [["", "Toutes les catégories"], ...CATEGORIES], "", { "aria-label": "Catégorie", onchange: () => draw() }), method = select("", [["", "Toutes les méthodes"], ["winget", "WinGet"], ["file", "Fichier du support"], ["manual", "À installer à la main"]], "", { "aria-label": "Méthode", onchange: () => draw() }), only = check("Favoris", "", false, { onchange: () => draw() });
  const grid = h("div", { class: "software" }), chosen = h("div", { class: "stack" }), packs = h("div", { class: "row" });
  const has = id => get().some(item => item.id === id), update = list => { set(list); draw(); };
  const toggle = item => update(has(item.id) ? get().filter(other => other.id !== item.id) : [...get(), entry(item)]);
  const visible = () => [...SOFTWARE, ...get().filter(item => !findSoftware(item.id)).map(item => ({ ...item, publisher: item.file || item.id, text: "Ajouté à la main", category: "Ajoutés à la main", scope: "" }))].filter(item => (!category.value || item.category === category.value)
    && (!method.value || method.value === (item.manual ? "manual" : item.file ? "file" : "winget")) && (!only.firstChild.checked || D.favourites.has(`app:${item.id}`)) && words(`${item.name} ${item.publisher} ${item.text} ${item.id} ${item.category}`).includes(word));
  function draw() {
    const items = visible(), focus = grid.contains(document.activeElement) && document.activeElement.dataset.id;
    const groups = Map.groupBy ? Map.groupBy(items, item => item.category) : items.reduce((map, item) => map.set(item.category, [...(map.get(item.category) || []), item]), new Map());
    grid.replaceChildren(...(items.length ? [...groups].map(([name, list]) => h("section", {}, h("h3", {}, name), h("div", { class: "choices" }, list.map(item => h("div", { class: "choice" }, h("label", {}, h("input", { type: "checkbox", "data-id": item.id, checked: has(item.id), disabled: !!item.manual, onchange: () => toggle(item) }),
      h("span", { class: "tile", style: `--tile: ${HUES[item.category] || "var(--soft)"}`, "aria-hidden": "true" }, item.name[0].toUpperCase()), h("span", {}, h("b", {}, item.name), h("small", {}, item.text), h("small", {}, item.publisher), h("small", { class: item.manual ? "warn" : "mono" }, item.manual || (item.file ? `Fichier ${item.file}` : item.id)), !item.manual && !item.file && h("small", {}, `WinGet. ${SCOPES[item.scope]}`))), star(`app:${item.id}`, item.name)))))) : [h("p", { class: "empty" }, "Aucun logiciel ne correspond. Changez les filtres, ou ajoutez-le à la main.")]));
    if (focus) grid.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
    const list = get();
    chosen.replaceChildren(h("p", { class: "num", role: "status" }, h("b", {}, plural(list.length, "logiciel choisi", "logiciels choisis"))), list.length ? h("div", { class: "chips" }, list.map(item => h("button", { type: "button", "aria-label": `Retirer ${item.name}`, title: "Retirer", onclick: () => update(get().filter(other => other.id !== item.id)) }, item.name, h("span", { "aria-hidden": "true" }, "×")))) : h("p", { class: "soft" }, "Cochez des logiciels ou partez d'un pack."));
  }
  async function drawPacks() {
    packs.replaceChildren(...(await allPacks()).map(pack => h("span", { class: "pack" }, button(pack.name, () => { const added = pack.software.filter(item => !has(item.id)); update([...get(), ...added]); toast(added.length ? `${plural(added.length, "logiciel ajouté", "logiciels ajoutés")}` : "Tout le pack est déjà choisi", "success"); }), pack.saved && Object.assign(button("×", async () => { if (await confirm("Supprimer ce pack ?", `« ${pack.name} » sera supprimé. Vos configurations ne changent pas.`, "Supprimer")) await api("DELETE", `windows/${pack.saved}`); }, "plain bad"), { title: `Supprimer ${pack.name}` }))));
  }
  const exportPack = () => { if (!get().length) throw new Error("Choisissez d'abord des logiciels."); save("pack-logiciels.json", envelope("pack", { name: "Pack exporté", text: "", software: get() })); };
  const importPack = () => pickFile(".json", async file => { const { kind, data } = importJson(await readText(file)); if (kind !== "pack") throw new Error("Ce fichier ne contient pas de pack de logiciels."); await api("POST", "windows", { kind: "pack", name: freeName("pack", data.name), description: data.text, content: data }); update([...get(), ...data.software.filter(item => !has(item.id))]); toast("Pack importé et ajouté à la sélection", "success"); });
  const root = h("div", { class: "stack" }, h("div", { class: "stack" }, h("h3", {}, "Partir d'un pack"), packs), h("div", { class: "filters" }, searchBox("Chercher un logiciel", value => { word = words(value); draw(); }), category, method, only),
    h("div", { class: "row" }, button("Sélectionner tout ce qui est affiché", () => update([...get(), ...visible().filter(item => !item.manual && !has(item.id)).map(entry)])), button("Tout effacer", () => update([])), button("Ajouter un autre logiciel", () => customSoftware(item => { if (has(item.id)) throw new Error("Ce logiciel est déjà choisi."); update([...get(), item]); })),
      h("span", { class: "push row" }, button("Enregistrer en pack", () => savePack(get()), "plain"), button("Exporter le pack", exportPack, "plain"), button("Importer un pack", importPack, "plain"))), chosen, grid);
  draw(); drawPacks().catch(error => toast(error.message, "error"));
  on("windows-items", () => { if (root.isConnected) { draw(); drawPacks().catch(() => {}); } });
  return Object.assign(root, { draw });
}
