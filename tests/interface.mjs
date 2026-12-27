// Essai de l'interface dans Chrome : node tests/interface.mjs https://127.0.0.1:18080 motdepasse dossier-des-captures
// À lancer sur une instance d'essai : le scénario crée des éléments
// Un 4e argument limite l'essai à un parcours (pages, configuration ou scripts) : les trois peuvent tourner en même temps
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, password, shots, only] = process.argv.slice(2), sleep = ms => new Promise(done => setTimeout(done, ms));
mkdirSync(shots, { recursive: true });
const downloads = mkdtempSync(join(tmpdir(), "nok-fichiers-"));
const chrome = spawn(process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${mkdtempSync(join(tmpdir(), "nok-chrome-"))}`, "--ignore-certificate-errors", "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const endpoint = await new Promise((done, fail) => { let text = ""; chrome.stderr.on("data", data => { text += data; const found = text.match(/ws:\/\/\S+/); if (found) done(found[0]); }); setTimeout(() => fail(new Error("Chrome ne démarre pas")), 15000).unref(); });
const socket = new WebSocket(endpoint), waiting = new Map(), problems = [];
await new Promise(done => { socket.onopen = done; });
let number = 0, session;
const send = (method, params = {}) => new Promise((done, fail) => { waiting.set(++number, [done, fail]); socket.send(JSON.stringify({ id: number, method, params, sessionId: session })); });
socket.onmessage = event => {
  const data = JSON.parse(event.data);
  if (data.id) { const [done, fail] = waiting.get(data.id); waiting.delete(data.id); return data.error ? fail(new Error(data.error.message)) : done(data.result); }
  if (data.method === "Runtime.exceptionThrown") problems.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text);
  if (data.method === "Runtime.consoleAPICalled" && data.params.type === "error") problems.push(data.params.args.map(item => item.value || item.description).join(" "));
  if (data.method === "Log.entryAdded" && data.params.entry.level === "error") problems.push(`${data.params.entry.text} ${data.params.entry.url || ""}`);
};
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }));
for (const name of ["Page", "Runtime", "Log"]) await send(`${name}.enable`);
await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads }).catch(() => send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads }));
const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const run = async code => { const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text); return result.value; };
const until = async (code, label = code) => { for (let i = 0; i < 80; i++) { if (await run(`return !!(${code})`)) return; await sleep(100); } await shot("echec"); throw new Error(`Attente dépassée : ${label}`); };
const shot = async name => { const { data } = await send("Page.captureScreenshot"); writeFileSync(join(shots, `${name}.png`), Buffer.from(data, "base64")); };
// Outils placés dans la page ; seuls les éléments visibles comptent
const TOOLS = `window.seen = el => el.checkVisibility(); window.scope = () => [...document.querySelectorAll("dialog[open]")].at(-1) || document.querySelector("main > .page:not([hidden])");
window.press = (text, root = scope()) => { const el = [...root.querySelectorAll("button, a")].find(item => seen(item) && item.textContent.trim() === text) || [...root.querySelectorAll("button, a")].find(item => seen(item) && item.textContent.includes(text)); if (!el) throw new Error("Bouton absent : " + text); if (el.disabled) throw new Error("Bouton inactif : " + text); el.click(); };
window.put = (name, value, root = scope()) => { const el = [...root.querySelectorAll('[name="' + name + '"]')].find(seen); if (!el) throw new Error("Champ absent : " + name); if (el.type === "checkbox") { if (el.checked !== value) el.click(); return; } el.value = value; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
window.tab = name => [...document.querySelectorAll('.page:not([hidden]) [role=tab]')].find(el => el.textContent === name).click();
window.section = name => { const el = [...document.querySelectorAll(".studio-nav nav button")].find(item => item.textContent.includes(name)); el.click(); };
window.give = (name, text) => { const real = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type !== "file") return real.call(this); HTMLInputElement.prototype.click = real; const data = new DataTransfer(); data.items.add(new File([text], name)); this.files = data.files; this.dispatchEvent(new Event("change")); }; };`;
const file = async pattern => { for (let i = 0; i < 60; i++) { const name = readdirSync(downloads).filter(item => pattern.test(item) && !item.endsWith(".crdownload")).sort().at(-1); if (name) return readFileSync(join(downloads, name)); await sleep(100); } throw new Error(`Fichier non téléchargé : ${pattern}`); };
let part = "";
const step = async (name, action) => { if (only && part && part !== only) return; await action(); assert.equal(await run(`const page = document.querySelector("main > .page:not([hidden])"), walk = page && document.createTreeWalker(page, NodeFilter.SHOW_TEXT); while (walk?.nextNode()) if (/^(false|true|undefined|null|NaN|\\[object .*)$/.test(walk.currentNode.data.trim()) && !walk.currentNode.parentElement.closest(".code-view, pre, textarea")) return walk.currentNode.parentElement.outerHTML; return "";`), "", "texte parasite"); console.log(`✔ ${name}`); };
const xml = () => run(`return [...document.querySelectorAll(".studio .code-view > div")].map(el => el.textContent).join("\\n")`);

try {
  await size(1440, 900);
  await send("Page.navigate", { url });
  await until(`document.querySelector("[name=password]")`);
  await run(`document.querySelector("[name=password]").value = ${JSON.stringify(password)}; document.querySelector("form button").click();`);
  await until(`document.querySelector(".side")`);
  await run(TOOLS);
  part = "pages";
  await step("toutes les pages existantes s'ouvrent encore", async () => { for (const path of await run(`return [...document.querySelectorAll(".side nav a")].map(a => a.hash)`)) { await run(`location.hash = ${JSON.stringify(path)}`); await sleep(120); assert.ok(await run(`return document.querySelectorAll("main > .page:not([hidden])").length === 1`), path); } });
  part = "";
  await run(`location.hash = "#windows"`);
  await until(`document.querySelectorAll('[role=tab]').length >= 8 && document.querySelector(".studio")`);
  await sleep(300); await shot("01-tableau-de-bord");
  part = "pages";
  await step("les huit espaces s'affichent", async () => { let n = 2; for (const name of ["Générateur Windows", "Générateur de scripts", "Bibliothèque de logiciels", "Bibliothèque de scripts", "Mes configurations", "Modèles prédéfinis", "Importation et exportation"]) { await run(`tab(${JSON.stringify(name)})`); await sleep(350); await shot(`0${n++}-${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z]+/g, "-").toLowerCase()}`); } });
  part = "";
  await step("configuration française minimale exportée", async () => { await run(`tab("Générateur Windows"); section("Résumé")`); await sleep(400); await run(`press("Télécharger autounattend.xml")`); const text = (await file(/^autounattend.*xml$/)).toString(); assert.match(text, /<UserLocale>fr-FR/); assert.doesNotMatch(text, /DiskConfiguration|diskpart/); });
  part = "pages";
  await step("chaque rubrique s'affiche en mode simple et avancé, sans perte", async () => {
    await run(`section("Informations"); put("name", "Poste d'essai"); put("tags", "essai")`);
    const names = await run(`return [...document.querySelectorAll(".studio-nav nav button > span:nth-of-type(2)")].map(el => el.firstChild.textContent)`);
    assert.equal(names.length, 14);
    for (const mode of ["advanced", "simple"]) { await run(`const el = document.querySelector('.studio select[aria-label=Mode]'); el.value = "${mode}"; el.dispatchEvent(new Event("change"));`); for (const name of names) { await run(`section(${JSON.stringify(name)})`); await sleep(60); assert.equal(await run(`return document.querySelector(".studio-form h2").textContent`), name); if (mode === "advanced") await shot(`rubrique-${String(names.indexOf(name) + 1).padStart(2, "0")}`); } }
    await run(`section("Informations")`); assert.equal(await run(`return document.querySelector('.studio [name="name"]').value`), "Poste d'essai");
  });
  part = "configuration";
  await step("plusieurs comptes, mots de passe masqués et absents du brouillon", async () => {
    await run(`section("Informations"); put("name", "Poste d'essai"); section("Comptes"); put("accountMode", "auto"); press("Ajouter un compte"); press("Ajouter un compte"); put("account-0", "Alice"); put("account-1", "Bob"); document.querySelectorAll(".studio-form [type=password]").forEach(el => { el.value = "SecretEssai9"; el.dispatchEvent(new Event("input")); })`);
    await sleep(700);
    const text = await xml(); assert.match(text, /<Name>Alice/); assert.match(text, /<Name>Bob/); assert.doesNotMatch(text, /SecretEssai9|UwBlAGMAcgBl/);
    assert.ok(!await run(`return JSON.stringify(localStorage).includes("SecretEssai9")`));
    await shot("comptes");
  });
  await step("logiciels ajoutés depuis la bibliothèque", async () => { await run(`tab("Bibliothèque de logiciels"); press("PC bureautique"); press("Ajouter à la configuration Windows")`); await run(`tab("Générateur Windows"); section("Logiciels")`); await until(`document.querySelectorAll(".studio .chips button").length >= 5`); });
  await step("édition Famille et Hyper-V : erreur, puis correction en un clic", async () => {
    await run(`section("Fonctionnalités"); put("feature-Microsoft-Hyper-V-All", true); section("Informations"); put("edition", "home"); section("Résumé")`); await sleep(500);
    assert.match(await run(`return document.querySelector(".studio-form").textContent`), /Hyper-V n'existe pas dans l'édition Famille/); await shot("resume-erreur");
    await run(`press("Télécharger autounattend.xml")`); await until(`document.querySelector(".toast.error")`);
    await run(`press("La retirer")`); await sleep(400); assert.doesNotMatch(await run(`return document.querySelector(".studio-form").textContent`), /n'existe pas dans l'édition/);
  });
  await step("effacement de disque : confirmation obligatoire avant l'export", async () => {
    await run(`section("Disques"); put("diskMode", "auto"); press("Ajouter une partition")`); await sleep(400); await shot("disque");
    const before = readdirSync(downloads).length; await run(`section("Résumé"); press("Pack ZIP complet")`); await until(`document.querySelector("dialog[open]")`); await shot("confirmation");
    await run(`press("Exporter quand même")`); await sleep(500); assert.equal(readdirSync(downloads).length, before, "export sans confirmation");
    await run(`put("understood", true); press("Exporter quand même")`); const data = await file(/\.zip$/); assert.deepEqual([...data.subarray(0, 4)], [80, 75, 3, 4]); assert.ok(!data.subarray(data.indexOf("Configuration/configuration.json")).toString().includes("SecretEssai9"));
    await until(`!document.querySelector("dialog[open]")`); await run(`section("Disques"); put("diskMode", "manual")`);
  });
  await step("enregistrée, rechargée, rouverte : mots de passe à ressaisir", async () => {
    await run(`press("Enregistrer")`); await until(`document.querySelector(".toast.success")`);
    await run(`window.old = true`); await send("Page.reload"); await until(`!window.old && document.querySelectorAll("[role=tab]").length >= 8`); await run(TOOLS);
    await run(`tab("Mes configurations")`); await until(`[...document.querySelectorAll("td")].some(el => el.textContent === "Poste d'essai")`); await shot("mes-configurations");
    await run(`press("Ouvrir")`); await sleep(500); await run(`section("Comptes")`); assert.match(await run(`return document.querySelector(".studio-form").textContent`), /Mot de passe à ressaisir/);
  });
  part = "scripts";
  await step("script autonome : blocs, clavier, CMD et enregistrement", async () => {
    await run(`tab("Générateur de scripts"); press("Créer un dossier")`); await run(`const el = document.querySelector(".builder .fields.top input"); el.value = "C:\\\\Outils"; el.dispatchEvent(new Event("input")); press("Afficher un message")`);
    await run(`const el = document.querySelector(".builder .fields.top textarea"); el.value = "Bonjour l'été"; el.dispatchEvent(new Event("input"));`); await sleep(400);
    assert.match(await run(`return document.querySelector(".builder .code-view").textContent`), /New-Item -ItemType Directory[^]*Bonjour l''été/); await shot("script");
    await run(`document.querySelector('.builder [data-step="1:-1"]').click()`); assert.match(await run(`return document.querySelector(".builder .sortable li").textContent`), /Bonjour/);
    await run(`press("Créer un raccourci"); const el = [...document.querySelectorAll(".builder select")][0]; el.value = "cmd"; el.dispatchEvent(new Event("change"));`); await sleep(300); assert.match(await run(`return document.querySelector(".builder").textContent`), /Impossible en CMD/);
  });
  await step("modèle utilisé puis modifié", async () => { await run(`tab("Modèles prédéfinis"); [...document.querySelectorAll(".cards .entry")].find(el => el.textContent.includes("Développeur")).querySelector("button.primary").click()`); await sleep(500); if (await run(`return !!document.querySelector("dialog[open]")`)) await run(`press("Remplacer")`); await until(`document.querySelector('.studio [name="name"]')?.value === "Développeur"`); await run(`put("windows", "10")`); await sleep(400); assert.match(await run(`return document.querySelector(".studio-nav").textContent`), /modifié/); });
  const sample = (await file(/^autounattend.*xml$/)).toString();
  const bring = async (name, text) => { await run(`tab("Importation et exportation"); give(${JSON.stringify(name)}, ${JSON.stringify(text)}); press("Choisir un fichier")`); await sleep(500); return run(`return scope().querySelector(".cols [role=status]").textContent + " | " + [...document.querySelectorAll(".toast")].map(el => el.textContent).join(" ")`); };
  await step("XML de NetOpsKit réimporté", async () => { assert.match(await bring("autounattend.xml", sample), /Configuration NetOpsKit complète/); await shot("import"); });
  await step("XML invalide, DOCTYPE et mauvais format refusés", async () => { assert.match(await bring("a.xml", "<unattend><a></unattend>"), /XML non valide/); assert.match(await bring("a.xml", '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>'), /refusé par sécurité/); assert.match(await bring("a.xml", "<a/>"), /fichier de réponses/); assert.match(await bring("a.json", "{}"), /ne vient pas/); });
  if (process.env.REFERENCE_XML) await step("fichier du site de référence importé", async () => { assert.match(await bring("reference.xml", readFileSync(process.env.REFERENCE_XML, "utf8")), /Christoph Schneegans/); await shot("import-reference"); });
  await step("script importé sans être exécuté", async () => { assert.match(await bring("a.ps1", "window.pirate = 1"), /sans être exécuté/); assert.ok(!await run(`return window.pirate`)); });
  part = "pages";
  await size(390, 844); await sleep(300);
  await step("téléphone : aucun débordement horizontal", async () => { for (const name of ["Tableau de bord", "Générateur Windows", "Générateur de scripts", "Bibliothèque de logiciels", "Bibliothèque de scripts", "Mes configurations", "Modèles prédéfinis", "Importation et exportation"]) { await run(`tab(${JSON.stringify(name)})`); await sleep(200); await shot(`mobile-${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z]+/g, "-").toLowerCase()}`); const wide = await run(`return document.documentElement.scrollWidth - innerWidth`); assert.ok(wide <= 0, `${name} dépasse de ${wide} px`); } });
  part = "";
  await step("aucune erreur dans la console", async () => assert.deepEqual(problems.filter(text => !/status of 4\d\d/.test(text)), []));
} finally { if (problems.length) console.log("Console :", problems); chrome.kill(); }
