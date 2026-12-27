// Playbooks Ansible : bibliothèque, éditeur, lancement et historique
import { S, act, api, button, check, confirm, date, dialog, devicePicker, duration, field, formDialog, group, h, input, jobList, launched, on, page, pickFile, plural, readText, save, select, table, tabs, toast } from "./core.js";

// Tâches prêtes à compléter, ajoutées à la fin du playbook
const SNIPPETS = {
  "Commande show": `    - name: Lire l'état
      cisco.ios.ios_command:
        commands:
          - show ip interface brief
      register: resultat
`,
  "Afficher un résultat": `    - name: Afficher le résultat
      ansible.builtin.debug:
        var: resultat.stdout_lines
`,
  "Lignes de configuration": `    - name: Appliquer des commandes
      cisco.ios.ios_config:
        lines:
          - no ip http server
          - service password-encryption
        save_when: changed
`,
  "Configurer une interface": `    - name: Configurer une interface
      cisco.ios.ios_config:
        parents: interface GigabitEthernet0/1
        lines:
          - description Liaison
          - no shutdown
`,
  "Enregistrer la configuration": `    - name: Enregistrer la configuration
      cisco.ios.ios_config:
        save_when: always
`,
  "Commande sur un serveur Linux": `    - name: Exécuter une commande
      ansible.builtin.command: uptime
      register: resultat
`,
};
const EMPTY = `- name: Nouveau playbook
  hosts: cisco
  gather_facts: false
  tasks:
`;
const STATES = { running: ["soft", "En cours"], success: ["ok", "Réussi"], error: ["bad", "Échec"] };
const state = status => h("span", { class: STATES[status][0] }, STATES[status][1]);

export function codeEditor(label = "Contenu du playbook", rows = 26, help = "aide-editeur") {
  const text = h("textarea", { rows, wrap: "off", spellcheck: "false", autocapitalize: "off", "aria-label": label, "aria-describedby": help });
  const numbers = h("pre", { "aria-hidden": "true" });
  let wrong = null, leave = false;
  const draw = () => {
    numbers.replaceChildren(...text.value.split("\n").map((_, index) => h("span", { class: index + 1 === wrong ? "wrong" : "" }, `${index + 1}\n`)));
    numbers.scrollTop = text.scrollTop;
  };
  // execCommand : la seule insertion qui garde l'annulation (Ctrl+Z) du navigateur
  const type = value => { text.focus(); document.execCommand("insertText", false, value); };
  text.addEventListener("input", () => { wrong = null; draw(); });
  text.addEventListener("scroll", () => { numbers.scrollTop = text.scrollTop; });
  text.addEventListener("keydown", event => {
    if (event.key === "Escape") { leave = true; return; }  // Échap puis Tab quitte l'éditeur au clavier
    if (event.key === "Tab" && !leave && !event.shiftKey) { event.preventDefault(); type("  "); }
    else if (event.key === "Enter" && !event.isComposing) {
      const line = text.value.slice(0, text.selectionStart).split("\n").at(-1);
      event.preventDefault();
      type(`\n${line.match(/^ */)[0]}${/:\s*$/.test(line) ? "  " : ""}`);
    }
    leave = false;
  });
  return Object.assign(h("div", { class: "code" }, numbers, text), {
    text,
    set(value) { text.value = value; wrong = null; draw(); text.scrollTop = 0; },
    append(value) { text.setSelectionRange(text.value.length, text.value.length); type((text.value && !text.value.endsWith("\n") ? "\n" : "") + value); text.scrollTop = text.scrollHeight; },
    mark(line) {
      wrong = line;
      draw();
      if (!line) return;
      const start = text.value.split("\n").slice(0, line - 1).join("\n").length + (line > 1);
      text.focus();
      text.setSelectionRange(start, start);
      text.scrollTop = (line - 6) * parseFloat(getComputedStyle(text).lineHeight);
    },
  });
}

export function ansiblePage() {
  const jobs = jobList(["playbook"], "Le journal du playbook s'affichera ici."), list = h("div", { class: "scroll tall" }), runs = h("div", { class: "scroll tall" });
  let library = [];

  // Lancement
  function launch(playbook, chosen = []) {
    const picker = devicePicker(chosen, null);
    formDialog(`Lancer « ${playbook.name} »`, [picker, field("Variables à remplacer, en YAML (facultatif)", h("textarea", { name: "variables", rows: 3, spellcheck: "false", placeholder: "serveur_ntp: 10.0.0.5" })),
      check("Simulation : montrer ce qui changerait, sans rien modifier", "simulation"), h("p", { class: "soft" }, "La ligne « hosts: » du playbook choisit ensuite parmi les équipements cochés.")], "Lancer", async data => {
      if (!picker.ids().length) throw new Error("Choisissez au moins un équipement.");
      launched(jobs, await api("POST", `playbooks/${playbook.id}/run`, { ...data, device_ids: picker.ids() }));
      view.pick(1);
    }, true);
  }

  // Éditeur
  const code = codeEditor(), problem = h("div", { role: "status" });
  const name = input("name", { required: true, maxlength: 100 }), description = input("description", { maxlength: 300 });
  const snippet = select("", Object.keys(SNIPPETS), null, { "aria-label": "Tâche à ajouter" });
  let editing = null, saved = "";
  const current = () => ({ name: name.value.trim(), description: description.value.trim(), content: code.text.value });
  const dirty = () => !editor.hidden && JSON.stringify(current()) !== saved;
  async function verify() {
    problem.replaceChildren(h("p", { class: "soft" }, "Vérification…"));
    try {
      const result = await api("POST", "playbooks/check", { content: code.text.value });
      code.mark(result.line);
      problem.replaceChildren(result.ok ? h("p", { class: "ok" }, "Syntaxe correcte.") : h("div", { class: "log", style: "height: auto; max-height: 200px" }, h("div", { class: "error" }, result.message)));
      return result.ok;
    } catch (error) { problem.replaceChildren(); throw error; }
  }
  async function store() {
    if (!name.reportValidity()) return false;
    if (!code.text.value.trim()) throw new Error("Le playbook est vide.");
    const data = current();
    if (editing) await api("PUT", `playbooks/${editing}`, data);
    else editing = (await api("POST", "playbooks", data)).id;
    saved = JSON.stringify(data);
    toast("Playbook enregistré", "success");
    return true;
  }
  const editor = h("div", { class: "stack", hidden: true }, h("div", { class: "fields" }, field("Nom", name), field("Description", description)),
    h("div", { class: "with-panel" }, h("div", { class: "stack" }, code, problem,
      h("div", { class: "row" }, button("Enregistrer", store, "primary"), button("Vérifier la syntaxe", verify), button("Enregistrer et lancer", async () => { if (await verify() && await store()) launch({ id: editing, name: name.value }); }),
        h("span", { class: "push" }, button("Fermer", async () => { if (!dirty() || await confirm("Fermer sans enregistrer ?", "Vos dernières modifications seront perdues.", "Fermer sans enregistrer")) show(false); })))),
    h("div", { class: "stack wide" }, group("Ajouter une tâche", snippet, h("div", {}, button("Ajouter à la fin", () => code.append(SNIPPETS[snippet.value])))),
      group("Groupes pour « hosts: »", h("dl", {}, [["all", "Tous les équipements cochés"], ["cisco", "Routeurs et switches Cisco"], ...Object.entries(S.catalogue.playbook_groups).map(([kind, group]) => [group, `Type ${kind}`])].map(([key, text]) => [h("dt", { class: "mono" }, key), h("dd", {}, text)])),
        h("p", { class: "soft" }, "L'adresse et les identifiants viennent de l'inventaire : ne les écrivez pas dans le playbook."), h("p", { class: "soft", id: "aide-editeur" }, "Tab ajoute deux espaces. Pour sortir de l'éditeur au clavier : Échap, puis Tab.")))));
  function show(open) { editor.hidden = !open; browse.hidden = open; if (!open) act(null, refresh); }
  function edit(playbook, id = null) {
    editing = id;
    name.value = playbook.name; description.value = playbook.description;
    problem.replaceChildren();
    show(true);
    code.set(playbook.content);
    saved = id ? JSON.stringify(current()) : "";
    view.pick(0);
    name.focus();
  }
  const free = wanted => { let result = wanted, number = 2; while (library.some(item => item.name === result)) result = `${wanted} (${number++})`; return result; };
  const read = id => api("GET", `playbooks/${id}`);
  const create = () => {
    const pick = model => () => { box.close(); edit({ ...model, name: free(model.name) }); };
    const box = dialog("Nouveau playbook", h("ul", { class: "lines" }, [{ name: "Playbook vide", description: "Pour partir de zéro.", content: EMPTY }, ...S.catalogue.playbook_models].map(model => h("li", {}, h("span", {}, model.name), button("Choisir", pick(model), "plain"), h("small", {}, model.description)))));
  };
  const browse = h("div", { class: "stack" }, h("div", { class: "row" }, button("Nouveau playbook", create, "primary"), button("Importer un fichier", () => pickFile(".yml,.yaml", async file => edit({ name: free(file.name.replace(/\.ya?ml$/i, "")), description: "", content: await readText(file) })))), list);
  window.addEventListener("beforeunload", event => { if (dirty()) event.preventDefault(); });

  // Historique
  async function detail(id) {
    const run = await api("GET", `playbook-runs/${id}`), failed = run.recap.filter(row => row.failed || row.unreachable).map(row => row.id).filter(Boolean);
    const playbook = library.find(item => item.id === run.playbook_id);
    const again = playbook && failed.length ? button("Relancer sur ceux en erreur", () => { box.close(); launch(playbook, failed); }, "primary") : null;
    const box = dialog(run.name, h("div", { class: "stack" }, h("p", {}, state(run.status), ` le ${date(run.created_at)}. ${run.message}`),
      run.recap.length > 0 && h("div", { class: "scroll", style: "max-height: 220px" }, table(["Équipement", "Résultat", "Réussies", "Modifiées", "Ignorées", "Échecs"], run.recap.map(row => h("tr", {}, h("td", {}, row.host), h("td", {}, row.unreachable ? h("span", { class: "bad" }, "Injoignable") : row.failed ? h("span", { class: "bad" }, "Échec") : row.changed ? h("span", { class: "warn" }, "Modifié") : h("span", { class: "ok" }, "Inchangé")),
        ...["ok", "changed", "skipped", "failed"].map(key => h("td", { class: "num" }, row[key])))))),
      h("div", { class: "log", tabindex: 0 }, run.lines.map(line => h("div", { class: line.level }, line.text)))), [button("Télécharger le journal", () => save(`${run.name}.txt`, run.lines.map(line => line.text).join("\n"))), again].filter(Boolean), true, "Fermer");
  }
  async function refresh() {
    let done;
    [library, done] = await Promise.all([api("GET", "playbooks"), api("GET", "playbook-runs")]);
    list.replaceChildren(table(["Nom", "Description", "Modifié", "Dernière exécution", ""], library.map(item => h("tr", {}, h("td", {}, item.name), h("td", { class: "soft" }, item.description), h("td", { class: "num" }, date(item.updated_at)), h("td", { class: "num" }, item.status ? [state(item.status), ` ${date(item.last_run)}`] : "Jamais"),
      h("td", { class: "end" }, button("Lancer", () => launch(item), "plain"), button("Modifier", async () => edit(await read(item.id), item.id), "plain"), button("Dupliquer", async () => { const copy = await read(item.id); edit({ ...copy, name: free(`${copy.name} (copie)`) }); }, "plain"),
        button("Exporter", async () => save(`${item.name}.yml`, (await read(item.id)).content), "plain"), button("Supprimer", async () => { if (await confirm("Supprimer ce playbook ?", `${item.name}\nSes exécutions passées restent dans l'historique.`, "Supprimer")) await api("DELETE", `playbooks/${item.id}`); }, "plain bad")))),
    "Aucun playbook. Créez-en un à partir d'un modèle, ou importez un fichier .yml."));
    runs.replaceChildren(table(["Date", "Playbook", "Équipements", "Résultat", "Durée", ""], done.map(run => h("tr", {}, h("td", { class: "num" }, date(run.created_at)), h("td", {}, run.name, run.simulation ? h("span", { class: "soft" }, " (simulation)") : ""), h("td", { title: run.targets }, run.targets.length > 40 ? plural(run.targets.split(", ").length, "équipement") : run.targets),
      h("td", { title: run.message }, state(run.status)), h("td", { class: "num" }, run.duration == null ? "–" : duration(run.duration)), h("td", { class: "end" }, run.status !== "running" && [button("Voir", () => detail(run.id), "plain"), button("Supprimer", () => api("DELETE", `playbook-runs/${run.id}`), "plain bad")]))),
    "Aucune exécution. Lancez un playbook depuis l'onglet Playbooks."));
  }
  const view = tabs([["Playbooks", [browse, editor]], ["Exécutions", h("div", { class: "stack wide" }, group("Suivi en direct", jobs), group("Historique", runs))]]);
  const root = page("Ansible", "Playbooks Ansible", view);
  on("playbooks state", () => !root.closest("[hidden]") && act(null, refresh));
  return Object.assign(root, { show: () => act(null, refresh) });
}
