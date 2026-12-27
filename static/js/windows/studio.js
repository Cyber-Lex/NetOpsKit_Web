// Configurateur : 14 rubriques, aperçu en direct, vérification et export
import { api, button, check, confirm, copy, dialog, emit, field, formDialog, group, h, icon, input, pickFile, plural, save, select, toast } from "../core.js";
import { codeEditor } from "../ansible.js";
import { APPS, APP_PROFILES, FEATURES, PHASES, TWEAKS, isHome } from "./catalog.js";
import { FIELDS, LISTS, SECTIONS, changes, clean, defaults, isShown, masked, newAccount, newScriptItem, reset, secretsIn, withoutSecrets } from "./model.js";
import { configJson, neededFiles, packFiles, readme, zip } from "./pack.js";
import { softwarePicker } from "./picker.js";
import { fileName } from "./scripts.js";
import { build, layout } from "./unattend.js";
import { LEVELS, blocking, destructive, validate } from "./validate.js";
import { codeView, debounce, freeName, mark, moved, searchBox, showDiff, sortable, words } from "./ui.js";

const DRAFT = "windows-brouillon";
export const readDraft = () => { try { const draft = JSON.parse(localStorage.getItem(DRAFT)); return draft && { ...draft, config: clean(draft.config) }; } catch { return null; } };

export function studio() {
  let config = defaults(), id = null, base = null, section = "general", problems = [], visited = new Set(["general"]), reveal = false, warned = false;
  const attachments = new Map(), nav = h("nav", { "aria-label": "Rubriques de la configuration" }), form = h("div", { class: "stack wide" }), title = h("div", { class: "row" }), validity = h("p", { role: "status" });
  const advanced = () => config.mode === "advanced", snapshot = () => JSON.stringify(withoutSecrets(config));
  const dirty = () => snapshot() !== base;

  // Export : bloqué par une erreur, confirmé s'il efface un disque
  async function guarded(action, { needsValid = true } = {}) {
    const errors = blocking(validate(config)), danger = destructive(config);
    if (needsValid && errors.length) { go("summary"); throw new Error(`${plural(errors.length, "erreur")} à corriger avant l'export : ${errors[0].text}`); }
    if (!danger.length) return action();
    formDialog("Cette configuration efface un disque", [h("ul", {}, danger.map(text => h("li", { class: "bad" }, text))), h("p", {}, "Débranchez les disques à conserver avant de démarrer sur ce support."), check("Je comprends que les données de ce disque seront perdues", "understood", false, { required: true })], "Exporter quand même", action);
  }
  const safeName = () => fileName(config.name), notice = () => { const secrets = secretsIn(config); if (secrets.length) toast(`Fichier sensible : il contient ${secrets.join(", ")}.`); };
  const exports = {
    xml: () => guarded(() => { save("autounattend.xml", build(config).xml); notice(); }), copyXml: () => guarded(async () => { await copy(build(config).xml); notice(); }),
    json: () => guarded(() => save(`${safeName()}.json`, configJson(config)), { needsValid: false }),
    zip: () => guarded(() => { const missing = neededFiles(config).filter(name => !attachments.has(name)); save(`${safeName()}.zip`, zip(packFiles(config, attachments))); notice(); if (missing.length) toast(`À ajouter vous-même dans Resources : ${missing.join(", ")}.`); }),
    scripts: () => guarded(() => { const files = packFiles(config, attachments).filter(item => item.path.startsWith("Scripts/")); if (!files.length) throw new Error("Cette configuration ne contient aucun script."); save(`${safeName()}-scripts.zip`, zip(files)); }),
  };

  async function store(kind = "config") {
    if (!config.name.trim()) { go("general"); throw new Error("Donnez un nom à la configuration."); }
    const body = { kind, name: config.name.trim(), description: config.description, tags: config.tags, content: withoutSecrets(config) };
    if (kind === "model") { await api("POST", "windows", { ...body, name: freeName("model", body.name) }); return toast("Modèle enregistré", "success"); }
    if (id) await api("PUT", `windows/${id}`, body); else id = (await api("POST", "windows", body)).id;
    base = snapshot(); keep(); heading();
    toast(secretsIn(config).length ? "Enregistrée, sans les mots de passe ni la clé" : "Configuration enregistrée", "success");
  }
  function duplicate() { id = null; config.name = freeName("config", `${config.name.slice(0, 90)} (copie)`); base = ""; refresh(true); toast("Copie ouverte. Enregistrez-la pour la garder.", "success"); }

  // Brouillon : dans ce navigateur, sans secret
  const keep = () => {
    try { localStorage.setItem(DRAFT, JSON.stringify({ config: withoutSecrets(config), id, base, visited: [...visited], section, time: Date.now() })); emit("windows-draft"); }
    catch { if (!warned) toast("Le brouillon ne peut pas être gardé dans ce navigateur. Enregistrez la configuration.", "error"); warned = true; }
  };
  const later = debounce(() => { keep(); draw(); heading(); }, 250);
  /** À appeler après chaque changement ; structure : redessine aussi le formulaire */
  function changed(structure) { if (structure) drawForm(); later(); }
  function refresh(all) { problems = validate(config); drawNav(); drawPreview(); heading(); if (all) { drawForm(); keep(); } }
  function draw() { problems = validate(config); drawNav(); drawPreview(); if (section === "summary" && !form.contains(document.activeElement)) drawForm(); }

  // Aperçu
  const view = codeView({ label: "Aperçu du fichier autounattend.xml", onCopy: exports.copyXml, onSave: exports.xml, extra: [button("Comparer", () => compare()), check("Afficher les secrets", "", false, { onchange: event => { reveal = event.target.checked; drawPreview(); } })] });
  const safeXml = value => { try { return build(value).xml; } catch (error) { return `<!-- Aperçu impossible : ${error.message.replaceAll("--", "- -")} -->`; } };
  function drawPreview() {
    if (!root.classList.contains("no-preview")) view.set(safeXml(reveal ? config : masked(config)), "xml");
    const errors = blocking(problems).length, warnings = problems.filter(item => item.level === "warn").length;
    validity.className = errors ? "bad" : warnings ? "warn" : "ok";
    validity.replaceChildren(errors ? `${plural(errors, "erreur")} à corriger. ` : warnings ? `Prêt à exporter, avec ${plural(warnings, "avertissement")}. ` : "Prêt à exporter. ", errors + warnings ? button("Voir", () => go("summary"), "plain") : "");
  }
  function compare() {
    if (!base) throw new Error("Enregistrez d'abord la configuration : la comparaison se fait avec sa dernière version enregistrée.");
    showDiff("Changements depuis le dernier enregistrement", safeXml(masked(clean(JSON.parse(base)))), safeXml(masked({ ...config, accounts: config.accounts.map(item => ({ ...item, password: "" })), productKey: "", wifiPassword: "" })));
  }

  // Navigation
  const found = h("ul", { class: "lines", hidden: true });
  const targets = () => [...FIELDS.map(f => ({ label: f.label, section: f.section, key: f.key, advanced: f.advanced })), ...TWEAKS.map(item => ({ label: item.label, section: item.section, key: `tweak-${item.id}`, advanced: item.advanced })), ...APPS.map(item => ({ label: item.name, section: "apps", key: `app-${item.id}` })), ...FEATURES.map(item => ({ label: item.name, section: "features", key: `feature-${item.id}` }))];
  const titles = Object.fromEntries(SECTIONS.map(([key, name]) => [key, name]));
  const finder = searchBox("Chercher un réglage", value => {
    const word = words(value.trim()), hits = word.length > 1 ? targets().filter(item => words(`${item.label} ${titles[item.section]}`).includes(word)).slice(0, 12) : [];
    found.hidden = word.length < 2; bar.hidden = nav.hidden = !found.hidden;
    found.replaceChildren(...(hits.length ? hits.map(item => h("li", {}, button(item.label, () => { if (item.advanced) config.mode = "advanced"; finder.value = ""; finder.dispatchEvent(new Event("input")); go(item.section); const el = form.querySelector(`[name="${CSS.escape(item.key)}"]`); (el || form.querySelector("h2"))?.scrollIntoView({ block: "center" }); el?.focus(); }, "plain"), h("small", {}, titles[item.section]))) : [h("li", { class: "soft" }, "Aucun réglage trouvé.")]));
  });
  const bar = h("div", { class: "stack" });
  const done = key => visited.has(key) && !problems.some(item => item.level === "error" && item.section === key);
  function drawNav() {
    const count = SECTIONS.filter(([key]) => done(key)).length, focused = nav.contains(document.activeElement) && document.activeElement.dataset.section;
    bar.replaceChildren(h("progress", { max: SECTIONS.length, value: count, "aria-label": "Avancement" }), h("small", { class: "soft num" }, `${plural(count, "rubrique vérifiée", "rubriques vérifiées")} sur ${SECTIONS.length}`));
    nav.replaceChildren(...SECTIONS.map(([key, name, image], index) => {
      const own = problems.filter(item => item.section === key), errors = blocking(own).length, warnings = own.filter(item => item.level === "warn").length, edited = key !== "summary" && changes(config, key).length;
      const badge = errors ? ["bad", errors, plural(errors, "erreur")] : warnings ? ["warn", warnings, plural(warnings, "avertissement")] : done(key) ? ["ok", "✓", "vérifiée"] : null;
      return h("button", { type: "button", "data-section": key, ...(key === section ? { "aria-current": "step" } : {}), onclick: () => go(key) }, h("span", { class: "num soft" }, `${index + 1}`.padStart(2, "0")), icon(image), h("span", {}, name, edited > 0 && h("small", {}, plural(edited, "réglage modifié", "réglages modifiés"))), badge && h("span", { class: `badge ${badge[0]}`, title: badge[2], "aria-label": badge[2] }, badge[1]));
    }));
    if (focused) nav.querySelector(`[data-section="${focused}"]`)?.focus();
  }
  function go(key) { section = key; visited.add(key); problems = validate(config); drawNav(); drawForm(); show("form"); if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" }); later(); }

  // Champs
  const help = text => text && h("small", { class: "help" }, text);
  function control(f) {
    const name = f.key, update = (value, structure) => { config[name] = value; changed(structure); };
    if (f.type === "check") return h("div", { class: "option full" }, check(f.label, name, config[name], { onchange: event => update(event.target.checked, true) }), help(f.help));
    let el;
    if (f.type === "select") el = select(name, f.options, config[name], { onchange: event => update(event.target.value, true) });
    else if (f.type === "number") el = input(name, { type: "number", min: f.min, max: f.max, value: config[name], oninput: event => { if (event.target.value !== "" && event.target.validity.valid) update(+event.target.value); }, onchange: event => { const value = event.target.value; update(value === "" ? f.default : Math.min(f.max, Math.max(f.min, Math.round(+value))), true); } });
    else if (f.type === "color") el = h("span", { class: "row" }, input(name, { type: "color", value: config[name] || "#0078d4", oninput: event => update(event.target.value) , onchange: () => changed(true) }), h("span", { class: "mono" }, config[name] || "Par défaut"), config[name] !== f.default && button("Par défaut", () => update(f.default, true), "plain"));
    else if (f.type === "file") el = h("span", { class: "row" }, h("button", { type: "button", name, onclick: () => pickFile(f.accept, async file => { if (file.size > 30e6) throw new Error("Choisissez une image de moins de 30 Mo."); const clear = `${fileName(file.name.replace(/\.[^.]*$/, ""))}${file.name.slice(file.name.lastIndexOf(".")).toLowerCase()}`; attachments.set(clear, new Uint8Array(await file.arrayBuffer())); update(clear, true); }) }, "Choisir une image"), config[name] && h("span", {}, config[name], !attachments.has(config[name]) && h("small", { class: "warn" }, " À choisir de nouveau pour l'inclure dans le ZIP")));
    else if (f.secret) el = secretInput(name, () => config[name], value => update(value), f);
    else el = input(name, { value: config[name], maxlength: f.max, placeholder: f.placeholder, oninput: event => update(event.target.value), onchange: () => changed(true) });
    return h("div", { class: f.full ? "full" : "" }, h(f.type === "file" || f.type === "color" || f.secret ? "div" : "label", { class: "field" }, f.type === "file" || f.type === "color" || f.secret ? h("label", {}, f.label) : f.label, el), help(f.help));
  }
  function secretInput(name, read, write, f = {}) {
    const el = input(name, { type: "password", value: read(), maxlength: f.max || 127, placeholder: f.placeholder, "aria-label": f.label || "Mot de passe", spellcheck: "false", oninput: event => write(event.target.value) });
    return h("span", { class: "secret" }, el, button("Voir", event => { const hidden = el.type === "password"; el.type = hidden ? "text" : "password"; event.currentTarget.textContent = hidden ? "Cacher" : "Voir"; }, "plain"));
  }
  function tweakControl(item) {
    const name = `tweak-${item.id}`, write = value => { if (value) config.tweaks[item.id] = value; else delete config.tweaks[item.id]; changed(true); }, off = item.pro && isHome(config.edition);
    const note = help([item.help, off && "Absent de l'édition Famille.", item.recommended && "Recommandé."].filter(Boolean).join(" "));
    return item.options ? h("div", {}, field(item.label, select(name, item.options, config.tweaks[item.id] || "", { onchange: event => write(event.target.value) })), note) : h("div", { class: "option full" }, check(item.label, name, !!config.tweaks[item.id], { onchange: event => write(event.target.checked) }), note);
  }
  const usable = item => (!item.win || item.win.includes(config.windows)) && (advanced() || !item.advanced);
  function fields(key) {
    const shown = FIELDS.filter(f => f.section === key && isShown(f, config) && (advanced() || !f.advanced)), tweaks = TWEAKS.filter(item => item.section === key && usable(item));
    const names = [...new Set([...shown.map(f => f.group), ...tweaks.map(item => item.group)])];
    return names.map(name => group(name, h("div", { class: "fields top" }, shown.filter(f => f.group === name).map(control), tweaks.filter(item => item.group === name).map(tweakControl))));
  }
  // Choix par cases à cocher, avec recherche
  function choices(items, chosen, write, prefix, note) {
    let word = "";
    const box = h("div", { class: "stack" });
    const fill = () => { const list = items.filter(item => words(`${item.name} ${item.text} ${item.category || ""}`).includes(word)), groups = [...new Set(list.map(item => item.category || ""))]; box.replaceChildren(...(list.length ? groups.map(name => h("section", {}, name && h("h3", {}, name), h("div", { class: "choices" }, list.filter(item => (item.category || "") === name).map(item => h("div", { class: "choice" }, h("label", {}, h("input", { type: "checkbox", name: `${prefix}-${item.id}`, checked: chosen().includes(item.id), onchange: event => { write(event.target.checked ? [...chosen(), item.id] : chosen().filter(other => other !== item.id)); fill(); } }), h("span", {}, h("b", {}, item.name), h("small", {}, item.text), note(item)))))))) : [h("p", { class: "empty" }, "Rien ne correspond à cette recherche.")])); };
    fill();
    return h("div", { class: "stack" }, searchBox("Filtrer la liste", value => { word = words(value); fill(); }), box);
  }

  // Rubriques particulières
  const add = (key, item) => { config[key] = [...config[key], item]; changed(true); }, remove = (key, index) => { config[key] = config[key].filter((_, other) => other !== index); changed(true); };
  const cut = (key, index, label) => button("Retirer", () => { remove(key, index); }, "plain bad");
  const SPECIAL = {
    region: () => config.languageMode === "auto" && advanced() && group("Autres langues et claviers", config.inputs.map((item, index) => h("div", { class: "fields" }, field("Langue", select("", LISTS.locales, item.locale, { onchange: event => { item.locale = event.target.value; changed(); } })), field("Clavier", select("", [["", "Celui de la langue"], ...LISTS.keyboards], item.keyboard, { onchange: event => { item.keyboard = event.target.value; changed(); } })), h("div", { class: "row" }, check("Installer sa traduction", "", item.pack, { onchange: event => { item.pack = event.target.checked; changed(); } }), cut("inputs", index)))),
      h("p", { class: "soft" }, "Les claviers sont disponibles dès le premier démarrage. La traduction de Windows se télécharge à la première connexion."), h("div", {}, button("Ajouter une langue", () => { if (config.inputs.length >= 8) throw new Error("8 langues au plus."); add("inputs", { locale: "en-US", keyboard: "", pack: false }); }))),
    disk: diskEditor, accounts: accountsEditor,
    apps: () => [group("Partir d'un profil", h("div", { class: "row" }, Object.entries(APP_PROFILES).map(([name, ids]) => { const same = ids.length === config.removeApps.length && ids.every(id => config.removeApps.includes(id)), el = button(name, () => { config.removeApps = ids.filter(id => APPS.find(app => app.id === id).win.includes(config.windows)); changed(true); }); el.setAttribute("aria-pressed", same); return el; }), button("Tout garder", () => { config.removeApps = []; changed(true); }, "plain")), h("p", { class: "soft" }, "Un profil remplace votre sélection. Vous pouvez ensuite la modifier. Le Store n'est retiré par aucun profil.")),
      group("Applications à retirer", h("p", {}, "Cochez ce qui doit être ", h("b", {}, "retiré"), ". Le reste est conservé. Une application du Store peut être réinstallée plus tard."), choices(APPS.filter(app => app.win.includes(config.windows)), () => config.removeApps, list => { config.removeApps = list; changed(); }, "app", item => [h("small", {}, `Windows ${item.win.join(" et ")}`), item.impact && h("small", { class: "warn" }, item.impact)]))],
    features: () => group("Composants à activer", h("p", { class: "soft" }, "Activés à la première connexion d'un administrateur. Windows peut demander un redémarrage."), choices(FEATURES, () => config.features, list => { config.features = list; changed(); }, "feature", item => [item.pro && h("small", { class: isHome(config.edition) ? "bad" : "" }, isHome(config.edition) ? "Absent de l'édition Famille" : "Éditions Professionnel, Entreprise et Éducation"), item.virtual && h("small", {}, "Demande la virtualisation du processeur, activée dans le BIOS"), item.needs && h("small", {}, `Demande : ${item.needs.map(need => FEATURES.find(other => other.id === need).name).join(", ")}`)])),
    software: () => group("Logiciels à installer", softwarePicker(() => config.software, list => { config.software = list; changed(); })),
    scripts: scriptsEditor, summary: summaryView,
  };
  function diskEditor() {
    if (config.diskMode !== "auto") return h("p", { class: "soft" }, "Rien n'est effacé automatiquement : la personne qui installe choisira le disque à l'écran.");
    const parts = layout(config), used = parts.reduce((sum, item) => sum + (item.size || 0), 0), rest = Math.max(0, config.diskSize * 1024 - used), show = mb => mb >= 1024 ? `${(mb / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Go` : `${mb} Mo`, free = !parts.some(item => !item.size) && rest > 0;
    return [h("p", { class: "danger-note", role: "note" }, h("b", {}, `Le disque ${config.diskId} sera entièrement effacé.`), " Une confirmation vous sera demandée à chaque export."),
      group("Schéma du disque", h("div", { class: "disk", role: "img", "aria-label": parts.map(item => `${item.label} ${show(item.size || rest)}`).join(", ") }, parts.map(item => h("div", { class: `part ${item.kind}`, style: `flex-grow: ${Math.max(1, Math.sqrt(item.size || rest))}`, title: `${item.label} : ${show(item.size || rest)}` }, h("b", {}, item.label, item.letter && ` (${item.letter}:)`), h("small", {}, item.size ? show(item.size) : `${show(rest)}, le reste`))), free && h("div", { class: "part free", style: `flex-grow: ${Math.sqrt(rest)}` }, h("b", {}, "Libre"), h("small", {}, show(rest)))), h("p", { class: "soft" }, `Pour un disque de ${config.diskSize} Go. Les largeurs ne sont pas à l'échelle.`)),
      group("Partitions de données", config.partitions.length > 0 && sortable(config.partitions, (item, index) => h("div", { class: "fields" }, field("Nom", input("", { value: item.label, maxlength: 32, oninput: event => { item.label = event.target.value; changed(); }, onchange: () => changed(true) })), field("Taille en Go (0 : le reste)", input("", { type: "number", min: 0, max: 65536, value: item.size, onchange: event => { item.size = Math.max(0, Math.round(+event.target.value) || 0); changed(true); } })), field("Lettre", select("", [["", "Choisie par Windows"], ..."DEFGHIJKLMNOPQRSTUVWXYZ"], item.letter, { onchange: event => { item.letter = event.target.value; changed(true); } })), cut("partitions", index)), (from, to) => { config.partitions = moved(config.partitions, from, to); changed(true); }),
        h("div", {}, button("Ajouter une partition", () => { if (config.partitions.length >= 8) throw new Error("8 partitions de données au plus."); add("partitions", { label: "Données", size: 100, letter: "" }); })))];
  }
  function accountsEditor() {
    if (config.accountMode !== "auto") return null;
    return group("Comptes locaux", h("p", { class: "warn" }, "Les mots de passe sont écrits dans le fichier XML. Même encodés, ils sont lisibles par qui possède la clé USB : choisissez-en de provisoires. NetOpsKit ne les enregistre jamais."),
      config.accounts.map((item, index) => h("fieldset", { class: "group card" }, h("legend", {}, item.name || `Compte ${index + 1}`), h("div", { class: "fields" }, field("Nom", input(`account-${index}`, { value: item.name, maxlength: 20, oninput: event => { item.name = event.target.value; changed(); }, onchange: () => changed(true) })), field("Nom affiché (facultatif)", input("", { value: item.displayName, maxlength: 256, oninput: event => { item.displayName = event.target.value; changed(); } })), field("Droits", select("", [["Administrators", "Administrateur"], ["Users", "Utilisateur standard"]], item.group, { onchange: event => { item.group = event.target.value; changed(true); } })),
        h("div", { class: "field" }, h("span", {}, item.lost && !item.password ? h("span", { class: "bad" }, "Mot de passe à ressaisir") : "Mot de passe (facultatif)"), secretInput("", () => item.password, value => { item.password = value; if (value) delete item.lost; changed(); }, { label: `Mot de passe de ${item.name || `compte ${index + 1}`}` })), cut("accounts", index)))),
      h("div", {}, button("Ajouter un compte", () => { if (config.accounts.length >= 20) throw new Error("20 comptes au plus."); add("accounts", newAccount({ group: config.accounts.length ? "Users" : "Administrators" })); })));
  }
  function editScript(item, done) {
    const code = codeEditor("Contenu du script", 16, "aide-script"), name = input("name", { required: true, maxlength: 100, value: item.name }), phase = select("phase", Object.entries(PHASES).map(([key, value]) => [key, value.label]), item.phase), type = select("type", ["ps1"], null), facts = h("dl", {});
    const update = () => {
      const info = PHASES[phase.value], now = type.value || item.type, NAMES = { ps1: "PowerShell (.ps1)", bat: "Batch (.bat)", cmd: "CMD (.cmd)", reg: "Registre (.reg)" };
      type.replaceChildren(...info.types.map(key => h("option", { value: key }, NAMES[key]))); type.value = info.types.includes(now) ? now : info.types[0];
      facts.replaceChildren(...[["Droits", info.rights], ["Limites", info.limits], ["Réseau", info.network], ["WinGet", info.winget ? "Disponible" : "Absent"], ["Profil", info.profile]].flatMap(([key, value]) => [h("dt", {}, key), h("dd", {}, value)]));
    };
    phase.addEventListener("change", update); type.value = item.type; update(); type.value = item.type;
    const load = button("Lire un fichier", () => pickFile(".ps1,.cmd,.bat,.reg", async file => { const { decode } = await import("./importer.js"); const extension = file.name.split(".").at(-1).toLowerCase(); if (!PHASES[phase.value].types.includes(extension)) throw new Error("Ce format n'est pas possible à ce moment."); code.set(decode(new Uint8Array(await file.arrayBuffer())).replace(/^\ufeff/, "").replaceAll("\r\n", "\n")); type.value = extension; if (name.value === "Script") name.value = file.name.replace(/\.\w+$/, ""); }));
    formDialog("Script personnalisé", [h("div", { class: "fields" }, field("Nom", name), field("Moment", phase), field("Format", type)), facts, code, h("div", { class: "row" }, load, h("span", { class: "soft", id: "aide-script" }, "Échap puis Tab quitte l'éditeur. NetOpsKit n'exécute jamais ce code. N'y écrivez pas de mot de passe."))], "Valider", () => done({ ...item, name: name.value.trim(), phase: phase.value, type: type.value, content: code.text.value }), true);
    code.set(item.content);
  }
  function scriptsEditor() {
    return group("Vos scripts", config.scripts.length ? sortable(config.scripts, (item, index) => h("div", { class: "row" }, check("", "", item.enabled, { "aria-label": `Activer ${item.name}`, onchange: event => { item.enabled = event.target.checked; changed(); } }), h("span", {}, h("b", {}, item.name), h("small", { class: "soft" }, ` ${item.type}. ${PHASES[item.phase].label}`)), h("span", { class: "push row" }, button("Modifier", () => editScript(item, next => { config.scripts = config.scripts.map((other, at) => at === index ? next : other); changed(true); }), "plain"), cut("scripts", index))), (from, to) => { config.scripts = moved(config.scripts, from, to); changed(true); }) : h("p", { class: "empty" }, "Aucun script. Écrivez-en un, ou ajoutez-en depuis la bibliothèque de scripts."),
      h("div", { class: "row" }, button("Ajouter un script", () => editScript(newScriptItem(), item => add("scripts", item)), "primary"), button("Ouvrir la bibliothèque", () => emit("windows-tab", "library"))), h("p", { class: "soft" }, "Les scripts d'un même moment s'exécutent dans l'ordre de la liste."));
  }
  function summaryView() {
    const kinds = Object.entries(LEVELS).map(([level, name]) => [level, name, problems.filter(item => item.level === level)]).filter(([, , list]) => list.length), danger = destructive(config), secrets = secretsIn(config);
    const issue = item => h("li", {}, h("span", {}, h("b", { class: mark(item.level) }, item.text), h("br"), item.effect, " ", item.fix), h("span", { class: "row" }, item.repair && button(item.repair.label, () => { item.repair.apply(config); config = clean({ ...config }); refresh(true); }), item.section !== "summary" && button("Ouvrir", () => go(item.section), "plain")));
    return [group("Exporter", h("div", { class: "row" }, button("Télécharger autounattend.xml", exports.xml, "primary"), button("Pack ZIP complet", exports.zip, "primary"), button("Copier le XML", exports.copyXml), button("Prévisualiser", () => { root.classList.remove("no-preview"); show("preview"); view.expand(); }), button("Scripts seuls", exports.scripts), button("Configuration JSON", exports.json), button("Lire le guide", () => dialog("README.txt", h("pre", { tabindex: 0 }, readme(config, neededFiles(config).map(name => ({ name, present: attachments.has(name) })))), [], true, "Fermer"))),
      h("div", { class: "row" }, button("Enregistrer", () => store()), button("Enregistrer comme modèle", () => store("model")), button("Dupliquer", duplicate)), h("p", { class: "soft" }, "Le JSON et les enregistrements ne contiennent ni mot de passe ni clé de produit.")),
      danger.length > 0 && h("div", { class: "danger-note" }, h("b", {}, "Opérations destructives"), h("ul", {}, danger.map(text => h("li", {}, text)))), secrets.length > 0 && h("p", { class: "warn" }, `Informations sensibles dans le fichier XML : ${secrets.join(", ")}.`),
      kinds.map(([, name, list]) => group(`${name}${list.length > 1 ? "s" : ""} (${list.length})`, h("ul", { class: "lines issues" }, list.map(issue)))),
      group("Votre configuration", SECTIONS.slice(0, -1).map(([key, name]) => { const list = changes(config, key); return h("div", { class: "recap" }, h("div", { class: "row" }, h("h3", {}, name), button("Modifier", () => go(key), "plain")), list.length ? h("dl", {}, list.flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)])) : h("p", { class: "soft" }, "Valeurs par défaut")); }))];
  }
  function drawForm() {
    const active = form.contains(document.activeElement) && document.activeElement.name, index = SECTIONS.findIndex(([key]) => key === section), [, name, , text] = SECTIONS[index];
    const hidden = advanced() ? [] : [...FIELDS.filter(f => f.section === section && f.advanced && isShown(f, config) && config[f.key] !== f.default), ...TWEAKS.filter(item => item.section === section && item.advanced && config.tweaks[item.id])];
    form.replaceChildren(...[h("header", { class: "row" }, h("div", {}, h("h2", {}, name), h("p", { class: "soft" }, text)), section !== "summary" && h("span", { class: "push" }, button("Réinitialiser", async () => { if (!changes(config, section).length || await confirm("Réinitialiser cette rubrique ?", `« ${name} » reprendra ses valeurs par défaut.`, "Réinitialiser")) { reset(config, section); changed(true); } }, "plain"))),
      hidden.length > 0 && h("p", { class: "warn" }, `${plural(hidden.length, "réglage avancé modifié", "réglages avancés modifiés")} : ${hidden.map(item => item.label).join(", ")}. `, button("Les afficher", () => { config.mode = "advanced"; heading(); changed(true); }, "plain")),
      fields(section), SPECIAL[section]?.(),
      h("div", { class: "row steps-row" }, index > 0 && button(`← ${SECTIONS[index - 1][1]}`, () => go(SECTIONS[index - 1][0])), index < SECTIONS.length - 1 && h("span", { class: "push" }, button(`${SECTIONS[index + 1][1]} →`, () => go(SECTIONS[index + 1][0]), "primary")))].flat(3).filter(Boolean));
    if (active) form.querySelector(`[name="${CSS.escape(active)}"]`)?.focus();
  }
  const modes = select("", [["simple", "Mode simplifié"], ["advanced", "Mode avancé"]], "simple", { "aria-label": "Mode", onchange: event => { config.mode = event.target.value; changed(true); } });
  const status = h("span", { class: "soft" }), label = h("b", {}), toggle = button("Masquer l'aperçu", () => { const off = root.classList.toggle("no-preview"); toggle.textContent = off ? "Afficher l'aperçu" : "Masquer l'aperçu"; if (!off) drawPreview(); });
  title.append(label, status, h("span", { class: "push row" }, modes, toggle, button("Nouvelle", () => open(defaults())), button("Enregistrer", () => store(), "primary")));
  function heading() { label.textContent = config.name || "Sans nom"; status.textContent = !id ? "Brouillon, pas encore enregistré" : dirty() ? "Modifications non enregistrées" : "Enregistrée"; modes.value = config.mode; }

  const views = h("div", { class: "views", role: "group", "aria-label": "Partie affichée" }, [["nav", "Rubriques"], ["form", "Réglages"], ["preview", "Aperçu"]].map(([key, name]) => h("button", { type: "button", "data-view": key, onclick: () => show(key) }, name)));
  function show(key) { root.dataset.view = key; [...views.children].forEach(el => el.setAttribute("aria-pressed", el.dataset.view === key)); if (key === "preview") { root.classList.remove("no-preview"); toggle.textContent = "Masquer l'aperçu"; drawPreview(); } }
  const root = h("div", { class: "studio" }, title, views, h("div", { class: "studio-nav stack" }, finder, found, bar, nav), h("div", { class: "studio-form" }, form), h("aside", { class: "studio-preview stack", "aria-label": "Aperçu" }, validity, view));

  /** Ouvre une configuration, après confirmation si des changements seraient perdus */
  async function open(next, { item = null, unsaved = false } = {}) {
    if (dirty() && !await confirm("Remplacer la configuration ouverte ?", "Ses dernières modifications ne sont pas enregistrées et seront perdues.", "Remplacer")) return false;
    config = clean(next); id = item; attachments.clear();
    base = unsaved ? "" : snapshot(); visited = new Set(["general"]); section = "general";
    refresh(true); show("form");
    return true;
  }
  const start = readDraft();
  if (start) { config = start.config; id = start.id; base = start.base; visited = new Set(start.visited); section = start.section; } else base = snapshot();
  show("form"); problems = validate(config); drawNav(); drawPreview(); heading(); drawForm();
  return Object.assign(root, { open, addScript(item) { add("scripts", newScriptItem(item)); }, addSoftware(list) { const fresh = list.filter(item => !config.software.some(other => other.id === item.id)); config.software = [...config.software, ...fresh]; changed(true); return fresh.length; }, forget(gone) { if (id === gone) { id = null; base = ""; keep(); heading(); } }, current: () => ({ config, id, dirty: dirty() }), go });
}
