// node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const [model, unattend, validate, pack, templates, scripts, software, catalog, importer] = await Promise.all(["model", "unattend", "validate", "pack", "templates", "scripts", "software", "catalog", "importer"].map(name => import(`../static/js/windows/${name}.js`)));
const config = data => model.clean({ ...model.defaults(), ...data }), { build } = unattend;
const errors = value => validate.blocking(validate.validate(value)).map(item => item.text).join("\n");
const parse = tree => { const read = node => typeof node === "string" ? node : { n: node.n, ns: node.a.xmlns, a: Object.fromEntries(Object.entries(node.a).filter(([key]) => !key.startsWith("xmlns"))), c: node.c.map(read) }; return read(tree); };
const SECRETS = { keyMode: "custom", productKey: "BCDFG-HJKMN-PQRTV-WXY23-46789", wifiMode: "profile", ssid: "Atelier", wifiPassword: "MotDePasseWifi", accountMode: "auto", accounts: [{ name: "Alice", password: "MotDePasseAlice" }] };

test("chaque modèle est valide, sans effacement ni secret", () => {
  for (const item of templates.TEMPLATES) { const value = item.config(); assert.equal(errors(value), "", item.name); assert.deepEqual(validate.destructive(value), []); assert.deepEqual(model.secretsIn(value), []); }
  assert.ok(templates.TEMPLATES.find(item => item.id === "office").config().software.length > 4);
});
test("le fichier est identique à chaque génération, en ASCII et avec des fins de ligne Windows", () => {
  const value = config({ ...SECRETS, name: "Été <&> \"'" });
  assert.equal(build(value).xml, build(value).xml);
  assert.match(build(value).xml, /^[\x09\x0a\x0d\x20-\x7e]*$/);
  assert.doesNotMatch(build(value).xml, /[^\r]\n/);
});
test("une valeur ne peut pas ajouter d'élément XML", () => {
  const { xml } = build(config({ owner: "</FullName><Evil>&\"'\u0001" }));
  assert.doesNotMatch(xml, /<Evil>/);
  assert.match(xml, /&lt;\/FullName&gt;&lt;Evil&gt;&amp;"'</);
});
test("les secrets restent hors du JSON, du guide, des scripts et de l'aperçu", () => {
  const value = config(SECRETS), secret = /MotDePasse|HJKMN-PQRTV/, files = pack.packFiles(value);
  assert.match(files.find(item => item.path === "autounattend.xml").data, /MotDePasseWifi/);
  for (const item of files.filter(item => item.path !== "autounattend.xml")) assert.doesNotMatch(item.data, secret, item.path);
  assert.doesNotMatch(build(model.masked(value)).xml, secret);
  assert.doesNotMatch(JSON.stringify(model.withoutSecrets(value)), secret);
  assert.match(errors(model.clean(model.withoutSecrets(value))), /ressaisir/);
  const kept = config({ preserved: [{ pass: "oobeSystem", component: "Microsoft-Windows-Shell-Setup", node: unattend.el("UserAccounts", unattend.el("AdministratorPassword", unattend.el("Value", "MotDePasseAdmin"))) }] });
  assert.doesNotMatch(JSON.stringify(model.withoutSecrets(kept)) + build(model.masked(kept)).xml, secret);
});
test("fichier importé piégé : objets internes intacts, effacement et secrets signalés", () => {
  const { el } = unattend, SHELL = "Microsoft-Windows-Shell-Setup", kept = (node, component = SHELL, pass = "oobeSystem") => config({ preserved: [{ pass, component, node }] });
  for (const component of ["pirate", "__proto__", "constructor"]) for (const pass of ["constructor", "specialize"]) build(kept(el("A", "x"), component, pass));
  assert.equal({}.pirate, undefined);
  assert.deepEqual(kept({ n: ["DiskConfiguration"], a: {}, c: ["x"] }).preserved, []);
  for (const command of ["cmd /c format /q c: /y", "diskpart /s x.txt", "powershell Clear-Disk 0"]) assert.equal(validate.destructive(kept(el("FirstLogonCommands", el("SynchronousCommand", el("CommandLine", command))))).length, 1, command);
  for (const node of [el("FirstLogonCommands", el("SynchronousCommand", el("CommandLine", "net user bob Hunter2 /add"))), el("UserAccounts", el("AdministratorPassword", el("Value", "Hunter2"), el("PlainText", "true")))]) {
    const value = kept(node), saved = model.clean(model.withoutSecrets(value));
    assert.equal(model.secretsIn(value).length, 1);
    assert.doesNotMatch(JSON.stringify(saved) + build(model.masked(value)).xml, /Hunter2/);
    assert.match(errors(saved), /n'a pas été enregistré/);
  }
});
test("empreinte SHA-256 hostile : reste une chaîne PowerShell", () => {
  const script = scripts.newScript({ blocks: [scripts.newBlock("exe", { path: "a.exe", sha256: "'; calc; '" })] });
  assert.match(scripts.toPowerShell(script), /-ne '{3}; CALC; '{3}\)/);
});
test("le disque n'est effacé que sur demande, avec garde-fou", () => {
  assert.doesNotMatch(build(config({})).xml, /diskpart|DiskConfiguration/);
  const value = config({ diskMode: "auto", partitions: [{ label: "Données", size: 100, letter: "D" }] }), { xml } = build(value);
  assert.ok(validate.destructive(value).length);
  assert.match(xml, /Partitions \^&gt; 0/);
  assert.ok(xml.indexOf("nok-check.vbs") < xml.indexOf("select disk 0"));
  assert.match(xml, /<PartitionID>3</);
  assert.equal(unattend.diskpart(value).filter(line => line === "shrink minimum=103400").length, 1);
  assert.match(errors(config({ diskMode: "auto", layout: "mbr" })), /UEFI/);
  assert.match(errors(config({ diskMode: "auto", partitions: [{ size: 0 }] })), /reste/);
});
test("Windows PE : lignes courtes et caractères spéciaux protégés", () => {
  const lines = unattend.writeInPE("X:\\a.cmd", ["echo 100% & \"x\" | y > z ^ (w)", ...Array(40).fill("rem abcdefghijklmnopqrstuvwxyz")]);
  assert.ok(lines.every(line => line.length <= 255));
  assert.match(lines[0], /echo:echo 100\^% \^& \^"x\^" \^\| y \^> z \^\^ \^\(w\^\)/);
  assert.throws(() => unattend.writeInPE("X:\\a.cmd", ["x".repeat(300)]), /trop longue/);
});
test("chaînes PowerShell et CMD échappées", () => {
  assert.equal(scripts.psq("l'été ’; calc"), "'l''été ’’; calc'");
  assert.equal(scripts.cmdEcho("a & b % > c"), "a ^& b %% ^> c");
  assert.equal(scripts.cmdArgs('/x "a & b" & calc'), '/x "a & b" ^& calc');
  const script = scripts.newScript({ blocks: [scripts.newBlock("message", { text: "'; Remove-Item C:\\ #" })] });
  assert.match(scripts.toPowerShell(script), /Write-Host '''; Remove-Item C:\\ #'/);
});
test("arrêt à la première erreur : comptée une seule fois", () => {
  const script = scripts.newScript({ blocks: [scripts.newBlock("message", { text: "a" })] }), count = () => scripts.toPowerShell(script).split("$script:errors++").length - 1;
  assert.equal(count(), 2);
  script.options.stopOnError = true;
  assert.equal(count(), 1);
});
test("les actions impossibles en CMD sont refusées clairement", () => {
  const script = scripts.newScript({ format: "cmd", blocks: [scripts.newBlock("shortcut", { name: "a", target: "https://exemple.fr" })] });
  assert.match(scripts.checkScript(script).find(item => item.level === "error").text, /PowerShell/);
  assert.throws(() => scripts.toCmd(script), /PowerShell/);
});
test("incompatibilités et réglages non valides signalés", () => {
  for (const [data, expected] of [[{ edition: "home", features: ["Microsoft-Hyper-V-All"] }, /Famille/], [{ arch: "x86" }, /32 bits/], [{ accountMode: "auto" }, /administrateur/], [{ ipMode: "static", ip: "300.1.1.1/24" }, /IP fixe/], [{ nameMode: "fixed", computerName: "PC été" }, /ordinateur/], [{ wifiMode: "profile", ssid: "x", wifiPassword: "court" }, /Wi-Fi/], [{ software: [{ id: "pas valide", name: "x" }] }, /source/], [{ scripts: [{ name: "w", type: "ps1", phase: "system", content: "winget install x" }] }, /WinGet/]]) assert.match(errors(config(data)), expected);
  const broken = config({ arch: "x86" }), fix = validate.blocking(validate.validate(broken))[0].repair;
  fix.apply(broken);
  assert.equal(errors(broken), "");
});
test("export JSON puis import : même configuration, champs inconnus ignorés", () => {
  const value = templates.TEMPLATES.find(item => item.id === "dev").config();
  assert.deepEqual(importer.importJson(pack.configJson(value)).data, value);
  const odd = model.clean(JSON.parse('{"__proto__":{"x":1},"evil":1,"edition":"zzz","accounts":"non","tweaks":{"constructor":true}}'));
  assert.deepEqual([odd.evil, odd.edition, odd.accounts, odd.tweaks, {}.x], [undefined, "pro", [], {}, undefined]);
  assert.throws(() => importer.importJson('{"format":"autre"}'), /ne vient pas/);
});
test("export XML puis import : rien n'est perdu, une modification est signalée", () => {
  const value = config({ ...SECRETS, scripts: [{ name: "a", type: "ps1", phase: "system", content: "'é & <b>'" }], software: software.entries(["7zip.7zip"]) }), tree = parse(build(value).tree), back = importer.importTree(tree);
  assert.deepEqual(back.config, value);
  assert.deepEqual(back.notes, []);
  tree.c[0].c[0].c.pop();
  assert.match(importer.importTree(tree).notes[0].text, /modifié/);
});
test("fichier d'une autre origine : connu repris, inconnu gardé", () => {
  const { el } = unattend, component = (name, ...c) => ({ n: "component", a: { name, processorArchitecture: "amd64" }, c });
  const tree = el("unattend", { n: "settings", a: { pass: "specialize" }, c: [component("Microsoft-Windows-Shell-Setup", el("ComputerName", "PC-1"), el("CopyProfile", "true"))] }, { n: "settings", a: { pass: "windowsPE" }, c: [component("Microsoft-Windows-Setup", el("DiskConfiguration", el("Disk", el("DiskID", "0"))))] }, el("Autre"));
  const { config: value, notes } = importer.importTree(tree);
  assert.equal(value.computerName, "PC-1");
  assert.match(build(value).xml, /<CopyProfile>true/);
  assert.match(build(value).xml, /<DiskConfiguration>/);
  assert.ok(validate.destructive(value).length);
  assert.match(notes.map(item => item.text).join(), /non repris : Autre/);
  assert.throws(() => importer.importTree(el("html")), /unattend/);
});
test("fichier du générateur de référence : réglages relus dans son adresse", () => {
  const { config: value, notes } = importer.importTree(unattend.el("unattend"), ["https://schneegans.de/windows/unattend-generator/?LanguageMode=Unattended&UILanguage=fr-FR&Locale=fr-FR&Keyboard=0000040c&UserAccountMode=Unattended&AccountName0=Admin&AccountGroup0=Administrators&AccountPassword0=x&ShowFileExtensions=true&RemoveSolitaire=true&PartitionMode=Unattended&LockScreenMode=Default&Inconnu=oui"]);
  assert.equal(value.accounts[0].name, "Admin");
  assert.ok(value.tweaks.showExtensions && value.removeApps.includes("Solitaire"));
  assert.equal(value.diskMode, "manual");
  assert.match(notes.map(item => item.text).join(), /Inconnu/);
});
test("ZIP : contenu, somme de contrôle et chemins dangereux", () => {
  assert.equal(pack.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const data = pack.zip([{ path: "Scripts/é.ps1", data: "a" }]);
  assert.deepEqual([...data.slice(0, 4)], [80, 75, 3, 4]);
  for (const path of ["../a", "/a", "a\\b", "C:/a", "a/../b", "a."]) assert.throws(() => pack.zip([{ path, data: "" }]), /refusé/);
  assert.throws(() => pack.zip([{ path: "a", data: "" }, { path: "A", data: "" }]), /même nom/);
  const files = pack.packFiles(config({ wallpaper: "file", wallpaperFile: "fond.png" }), new Map([["fond.png", Uint8Array.of(1)]])).map(item => item.path);
  for (const path of ["autounattend.xml", "README.txt", "Configuration/configuration.json", "Resources/fond.png", "Scripts/Specialize.ps1"]) assert.ok(files.includes(path), path);
});
test("catalogue cohérent", () => {
  const apps = new Set(catalog.APPS.map(item => item.id));
  assert.ok(Object.values(catalog.APP_PROFILES).flat().every(id => apps.has(id) && id !== "Store"));
  assert.equal(new Set(catalog.TWEAKS.map(item => item.id)).size, catalog.TWEAKS.length);
  assert.ok(software.SOFTWARE.every(item => software.WINGET_ID.test(item.id)));
});
test("chaque script de la bibliothèque est complet, avec ses paramètres échappés", async () => {
  const library = await import("../static/js/windows/library.js");
  for (const item of library.LIBRARY) { assert.deepEqual(scripts.checkScript(library.toScript(item)).filter(found => found.level === "error"), [], item.name); assert.ok(library.LIBRARY_CATEGORIES.includes(item.category) && catalog.PHASES[item.phase]); }
  assert.match(library.textOf(library.LIBRARY.find(item => item.id === "path"), { folder: "C:\\l'été" }), /\$folder = 'C:\\l''été'/);
});
