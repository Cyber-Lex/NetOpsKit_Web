// Générateur de scripts : des blocs à assembler, un aperçu en direct
import { api, button, check, confirm, field, group, h, input, plural, save, select, toast } from "../core.js";
import { codeEditor } from "../ansible.js";
import { BLOCKS, FORMATS, OPTIONS, checkScript, cleanScript, fileName, newBlock, newScript, toText } from "./scripts.js";
import { envelope, zip } from "./pack.js";
import { codeView, debounce, freeName, mark, moved, sortable } from "./ui.js";

export function builder({ toConfig }) {
  let script = newScript(), id = null, base = JSON.stringify(script), openBlock = null;
  const blocks = h("div", {}), issues = h("ul", { class: "lines issues" }), head = h("div", { class: "stack" }), status = h("p", { role: "status" });
  const dirty = () => JSON.stringify(script) !== base, errors = format => checkScript(script, format).filter(item => item.level === "error");
  const text = (format = script.format) => { const bad = errors(format); if (bad.length) throw new Error(bad[0].text); return `${format === "ps1" ? "\ufeff" : ""}${toText(script, format).replace(/\r?\n/g, "\r\n")}`; };
  const extension = () => script.format, name = () => `${fileName(script.name)}.${extension()}`;
  const view = codeView({ label: "Aperçu du script", onSave: () => save(name(), text()) });
  function draw() {
    const all = checkScript(script), bad = all.filter(item => item.level === "error");
    status.className = bad.length ? "bad" : "ok"; status.textContent = bad.length ? `${plural(bad.length, "erreur")} à corriger avant l'export.` : "Script prêt. Il n'a pas été essayé : testez-le d'abord dans une VM.";
    issues.replaceChildren(...all.map(item => h("li", {}, h("span", { class: mark(item.level) }, item.text), item.block !== null && button("Ouvrir", () => { openBlock = item.block; drawBlocks(); }, "plain"))));
    let shown;
    try { shown = toText(script); } catch (error) { shown = `${script.format === "ps1" ? "#" : "rem"} Aperçu impossible : ${error.message}`; }
    view.set(shown, script.format);
  }
  const later = debounce(draw, 200);
  const change = list => { script.blocks = list; drawBlocks(); later(); };
  const block = (b, index) => {
    const def = BLOCKS[b.type], open = openBlock === index, code = def.fields.find(f => f.type === "code");
    let editor;
    const update = (key, value, structure) => { b[key] = value; if (structure) { if (key === "tweak") b.value = BLOCKS.pref.fields[1].options(b)[0]?.[0] || ""; drawBlocks(); } later(); };
    const control = f => {
      if (f.hidden?.(b)) return null;
      const options = typeof f.options === "function" ? f.options(b) : f.options;
      if (f.type === "check") return check(f.label, "", b[f.key], { onchange: event => update(f.key, event.target.checked) });
      if (f.type === "code") { editor = codeEditor(def.label, 8, null); editor.text.addEventListener("input", () => update(f.key, editor.text.value)); return h("div", { class: "full" }, editor, h("small", { class: "help" }, "Échap puis Tab quitte l'éditeur.")); }
      const el = options ? select("", options, b[f.key], { onchange: event => update(f.key, event.target.value, true) }) : f.type === "textarea" ? h("textarea", { rows: 3, value: b[f.key], oninput: event => update(f.key, event.target.value) })
        : input("", { type: f.type || "text", ...(f.type === "number" ? { min: 1, max: 86400 } : {}), value: b[f.key], placeholder: f.placeholder, oninput: event => update(f.key, f.type === "number" ? +event.target.value : event.target.value.trim()), onchange: () => drawBlocks() });
      return h("div", { class: f.type === "textarea" ? "full" : "" }, field(f.label, el), f.help && h("small", { class: "help" }, f.help));
    };
    const no = script.format !== "ps1" && (def.no || def.noIf?.(b));
    const row = h("div", { class: b.enabled ? "" : "off" }, h("div", { class: "row" }, check("", "", b.enabled, { "aria-label": `Activer : ${def.title(b)}`, onchange: event => { b.enabled = event.target.checked; drawBlocks(); later(); } }), h("button", { type: "button", class: "plain title", "aria-expanded": open, onclick: () => { openBlock = open ? null : index; drawBlocks(); } }, h("span", {}, `${index + 1}. ${def.title(b)}`)), no && h("small", { class: "bad" }, "Impossible en CMD"),
      h("span", { class: "push row" }, button("Dupliquer", () => { change([...script.blocks.slice(0, index + 1), structuredClone(b), ...script.blocks.slice(index + 1)]); }, "plain"), button("Supprimer", () => { openBlock = null; change(script.blocks.filter((_, at) => at !== index)); }, "plain bad"))), open && h("div", { class: "fields top" }, def.fields.length ? def.fields.map(control) : h("p", { class: "soft full" }, "Rien à régler.")));
    if (editor) queueMicrotask(() => editor.set(b[code.key]));
    return row;
  };
  function drawBlocks() {
    const step = blocks.contains(document.activeElement) && document.activeElement.dataset.step;
    blocks.replaceChildren(script.blocks.length ? sortable(script.blocks, block, (from, to) => { openBlock = null; change(moved(script.blocks, from, to)); const [, shift] = (step || blocks.querySelector(":focus")?.dataset.step || "").split(":"); if (shift) blocks.querySelector(`[data-step="${to}:${shift}"]`)?.focus(); }) : h("p", { class: "empty" }, "Ajoutez une première action depuis la liste, ou choisissez des logiciels dans la bibliothèque."));
  }
  const addBlock = type => { openBlock = script.blocks.length; const b = newBlock(type); if (type === "pref") b.value = BLOCKS.pref.fields[1].options(b)[0]?.[0] || ""; change([...script.blocks, b]); blocks.querySelector("li:last-child .fields :is(input, select, textarea)")?.focus(); };
  function drawHead() {
    head.replaceChildren(h("div", { class: "fields" }, field("Nom du script", input("", { value: script.name, maxlength: 100, oninput: event => { script.name = event.target.value; later(); } })), field("Format", select("", Object.entries(FORMATS), script.format, { onchange: event => { script.format = event.target.value; drawBlocks(); draw(); } })), field("Description", input("", { value: script.description, maxlength: 500, oninput: event => { script.description = event.target.value; later(); } }), true)),
      h("details", {}, h("summary", {}, "Options du script"), h("div", { class: "options" }, OPTIONS.map(([key, label]) => check(label, "", script.options[key], { onchange: event => { script.options[key] = event.target.checked; later(); } })))));
  }
  const palette = Object.entries(Object.groupBy ? Object.groupBy(Object.keys(BLOCKS), type => BLOCKS[type].group) : Object.keys(BLOCKS).reduce((map, type) => { (map[BLOCKS[type].group] ||= []).push(type); return map; }, {}));
  async function store() {
    if (!script.name.trim()) throw new Error("Donnez un nom au script.");
    const body = { kind: "script", name: script.name.trim(), description: script.description, tags: script.format, content: script };
    if (id) await api("PUT", `windows/${id}`, body); else id = (await api("POST", "windows", body)).id;
    base = JSON.stringify(script); toast("Script enregistré", "success");
  }
  async function open(next, item = null) {
    if (dirty() && !await confirm("Remplacer le script ouvert ?", "Ses dernières modifications ne sont pas enregistrées et seront perdues.", "Remplacer")) return false;
    script = cleanScript(next); id = item; base = JSON.stringify(script); openBlock = null;
    drawHead(); drawBlocks(); draw();
    return true;
  }
  const root = h("div", { class: "builder" }, h("div", { class: "stack palette" }, palette.map(([title, types]) => h("section", {}, h("h3", {}, title), types.map(type => button(BLOCKS[type].label, () => addBlock(type), "plain"))))),
    h("div", { class: "stack" }, head, h("h3", {}, "Actions, de haut en bas"), blocks, group("Vérification", status, issues)),
    h("div", { class: "stack" }, h("div", { class: "row" }, button("Enregistrer", store, "primary"), button("Nouveau", () => open(newScript())), button("Dupliquer", () => { id = null; base = ""; script.name = freeName("script", `${script.name.slice(0, 90)} (copie)`); drawHead(); draw(); toast("Copie ouverte. Enregistrez-la pour la garder.", "success"); })),
      h("div", { class: "row" }, button("Exporter en ZIP", () => { const files = Object.keys(FORMATS).filter(format => !errors(format).length).map(format => ({ path: `${fileName(script.name)}.${format}`, data: text(format) })); if (!files.length) text(); save(`${fileName(script.name)}.zip`, zip([...files, { path: "script.json", data: envelope("script", script) }])); }), button("Exporter en JSON", () => save(`${fileName(script.name)}.json`, envelope("script", script))),
        button("Ajouter à la configuration Windows", () => { const type = script.format; if (errors(type).length) text(); toConfig({ name: script.name, type, phase: "firstlogon", content: toText(script, type, { embedded: true }).replaceAll("\r", "") }); })), view));
  drawHead(); drawBlocks(); draw();
  return Object.assign(root, { open, add(list) { change([...script.blocks, ...list]); }, forget(gone) { if (id === gone) { id = null; base = ""; } } });
}
