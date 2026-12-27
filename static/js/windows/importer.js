// Import de fichiers. Rien n'est exécuté : un fichier est lu, analysé, puis reconstruit à partir des seuls champs connus
import { APPS, EDITIONS, PHASES } from "./catalog.js";
import { clean, defaults, findField, localeOf, LISTS, newAccount } from "./model.js";
import { cleanScript } from "./scripts.js";
import { EXTENSIONS, NS, PASSES, WCM, build, render } from "./unattend.js";

export const MAX_SIZE = 2 * 1024 * 1024;
const local = name => name.split(":").at(-1);

/** Texte d'un fichier selon son en-tête : UTF-8, UTF-16 ou, à défaut, Windows-1252 */
export function decode(bytes) {
  if (bytes.length > MAX_SIZE) throw new Error("Ce fichier dépasse 2 Mo.");
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}

/** Texte XML -> { tree, comments }. Le DOCTYPE est refusé : pas d'entité, donc pas de lecture de fichier ni d'expansion */
export function parseXml(text) {
  if (text.length > MAX_SIZE) throw new Error("Ce fichier dépasse 2 Mo.");
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("Ce fichier déclare un DOCTYPE ou des entités : il est refusé par sécurité.");
  const page = new DOMParser().parseFromString(text.replace(/^\ufeff/, "").trimStart(), "application/xml"), problem = page.getElementsByTagName("parsererror")[0];
  if (problem) { const [, line, column] = problem.textContent.match(/line\D*(\d+)\D+(\d+)/i) || []; throw new Error(`XML non valide${line ? `, ligne ${line}, colonne ${column}` : ""}. Une balise est sans doute mal fermée.`); }
  const comments = [];
  const read = (node, depth) => {
    if (depth > 60) throw new Error("Ce fichier XML est trop imbriqué.");
    const children = [...node.childNodes], elements = children.some(child => child.nodeType === 1);
    for (const child of children) if (child.nodeType === 8) comments.push(child.data);
    return { n: node.localName, ns: node.namespaceURI, a: Object.fromEntries([...node.attributes].filter(item => item.prefix !== "xmlns" && item.name !== "xmlns").map(item => [item.namespaceURI === WCM ? `wcm:${item.localName}` : item.localName, item.value])),
      c: elements ? children.filter(child => child.nodeType === 1).map(child => read(child, depth + 1)) : [children.filter(child => child.nodeType === 3 || child.nodeType === 4).map(child => child.data).join("")].filter(Boolean) };
  };
  for (const child of page.childNodes) if (child.nodeType === 8) comments.push(child.data);
  return { tree: read(page.documentElement, 0), comments };
}

const child = (node, name) => node?.c.find(item => local(item.n || "") === name), children = (node, name) => node?.c.filter(item => item.n === name) || [];
const textOf = node => node ? node.c.filter(item => typeof item === "string").join("").trim() : "";
const at = (node, path) => path.split("/").reduce((item, name) => child(item, name), node);
function password(node) {
  const value = textOf(child(node, "Value"));
  if (!value || textOf(child(node, "PlainText")).toLowerCase() !== "false") return value;
  try { return new TextDecoder("utf-16le").decode(Uint8Array.from(atob(value), c => c.charCodeAt(0))).replace(/(Administrator)?Password$/, ""); } catch { return ""; }
}

/** Arbre d'un fichier de réponses -> { config, known, notes: [{ level, text }] } */
export function importTree(tree, comments = [], name = "Configuration importée") {
  if (tree?.n !== "unattend" || tree.ns && tree.ns !== NS) throw new Error("Ce n'est pas un fichier de réponses Windows : l'élément « unattend » manque.");
  const ours = tree.c.find(item => item.n === "Extensions" && (item.ns || item.a.xmlns) === EXTENSIONS), link = comments.map(text => text.trim()).find(text => /^https:\/\/schneegans\.de\/windows\/unattend-generator\/(iso\/|view\/)?\?/.test(text));
  if (ours && child(ours, "Configuration")) return importOwn(tree, textOf(child(ours, "Configuration")));
  if (link) return importReference(new URL(link).searchParams, name);
  return importGeneric(tree, name);
}

// Fichier de NetOpsKit : la configuration y est incluse, les secrets sont relus à leur place
function importOwn(tree, json) {
  const config = clean(JSON.parse(json)), found = readKnown(tree), notes = [];
  if (config.keyMode === "custom") config.productKey = found.productKey;
  config.accounts.forEach(item => { const same = found.accounts.find(other => other.name === item.name); if (same?.password) { item.password = same.password; delete item.lost; } });
  const wifi = tree.c.find(item => item.n === "Extensions").c.find(item => item.n === "File" && item.a.path?.endsWith("\\Wifi.xml"));
  if (wifi && config.wifiMode === "profile") config.wifiPassword = (textOf(wifi).match(/<keyMaterial>(.*?)<\/keyMaterial>/)?.[1] || "").replace(/&#x([0-9A-F]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
  const flat = root => new Map(root.c.flatMap(part => part.n === "settings" ? part.c.flatMap(component => component.c.map(node => [`${part.a.pass} / ${component.a.name} / ${node.n} (${component.a.processorArchitecture})`, canonical(node)])) : part.c.filter(node => node.n === "File").map(node => [node.a.path, canonical(node)])));
  try {
    const before = flat(build(config).tree), after = flat(tree), changed = [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key));
    if (changed.length) notes.push({ level: "warn", text: `Ce fichier a été modifié après son export, ou vient d'une autre version de NetOpsKit. Ces parties reprennent leur valeur d'origine : ${changed.join(" ; ")}.` });
  } catch (error) { notes.push({ level: "warn", text: `Comparaison impossible avec le fichier d'origine : ${error.message}` }); }
  return { config, known: ["Configuration NetOpsKit complète"], notes };
}
const canonical = node => render({ ...node, ns: undefined, a: Object.fromEntries(Object.entries(node.a).filter(([key]) => key !== "xmlns").sort()), c: node.c.map(item => typeof item === "string" ? item.trim().replace(/\r\n/g, "\n") : { ...item, c: item.c }) }).replace(/\s+/g, " ");

const components = (tree, pass, name) => tree.c.filter(item => item.n === "settings" && item.a.pass === pass).flatMap(item => item.c).filter(item => item.a?.name === name);
function readKnown(tree) {
  const accounts = children(at(components(tree, "oobeSystem", "Microsoft-Windows-Shell-Setup")[0], "UserAccounts/LocalAccounts"), "LocalAccount").map(node => ({ node, ...newAccount({ name: textOf(child(node, "Name")), displayName: textOf(child(node, "DisplayName")), group: /admin/i.test(textOf(child(node, "Group"))) ? "Administrators" : "Users", password: password(child(node, "Password")) }) }));
  return { accounts, productKey: textOf(at(components(tree, "windowsPE", "Microsoft-Windows-Setup")[0], "UserData/ProductKey/Key")) };
}

// Fichier d'une autre origine : les réglages connus sont repris, le reste est gardé tel quel
function importGeneric(tree, name) {
  const config = { ...defaults(), name, mode: "advanced", hideEula: false, hideOem: false, express: "ask", timezone: "", languageMode: "ask", keyMode: "ask" }, known = [], notes = [], used = new Set();
  const take = (pass, component, path, apply, title) => {
    const nodes = components(tree, pass, component).map(item => at(item, path)).filter(Boolean);
    if (!nodes.length) return;
    if (new Set(nodes.map(textOf)).size > 1) notes.push({ level: "warn", text: `${title} : valeur différente selon l'architecture. Seule la première est gardée.` });
    if (apply(textOf(nodes[0]), nodes[0]) === false) return;
    nodes.forEach(node => used.add(node));
    if (!known.includes(title)) known.push(title);
  };
  const PE = "Microsoft-Windows-Setup", SHELL = "Microsoft-Windows-Shell-Setup", INTL = "Microsoft-Windows-International-Core", set = key => value => { const f = findField(key); if (f.options && !f.options.some(([id]) => id === value)) return false; config[key] = value; };
  const yes = key => value => { config[key] = value.toLowerCase() === "true"; };
  for (const [pass, component] of [["windowsPE", `${INTL}-WinPE`], ["specialize", INTL], ["oobeSystem", INTL]]) {
    take(pass, component, "UILanguage", value => { if (set("language")(value) === false) return false; config.languageMode = "auto"; }, "Langue d'affichage");
    take(pass, component, "UserLocale", value => set("locale")(value), "Format régional");
    take(pass, component, "SystemLocale", value => value === config.locale ? undefined : false, "Format régional");
    take(pass, component, "InputLocale", value => {
      const [first, ...others] = value.split(";"), id = (first.includes(":{") ? first : first.split(":").at(-1)).toLowerCase(), keyboard = LISTS.keyboards.find(([item]) => item.toLowerCase() === id);
      if (others.length || !keyboard && first !== config.locale) return false;
      config.keyboard = keyboard && keyboard[0] !== localeOf(config.locale)[2] ? keyboard[0] : "";
    }, "Clavier");
  }
  take("windowsPE", `${INTL}-WinPE`, "SetupUILanguage/UILanguage", value => value === config.language ? undefined : set("setupLanguage")(value), "Langue du programme d'installation");
  take("windowsPE", PE, "UserData/ProductKey", (_, node) => {
    const key = textOf(child(node, "Key")), edition = EDITIONS.find(item => item.key === key.toUpperCase());
    if (edition) Object.assign(config, { edition: edition.id, keyMode: "generic" });
    else if (/^0{5}(-0{5}){4}$/.test(key)) config.keyMode = "ask";
    else if (key) Object.assign(config, { keyMode: "custom", productKey: key });
    else config.keyMode = textOf(child(node, "WillShowUI")) === "Never" ? "firmware" : "ask";
  }, "Clé de produit");
  take("specialize", SHELL, "ProductKey", value => value === config.productKey && value ? undefined : false, "Clé de produit");
  take("windowsPE", PE, "UserData/AcceptEula", yes("hideEula"), "Contrat de licence");
  take("windowsPE", PE, "UserData/FullName", set("owner"), "Propriétaire");
  take("windowsPE", PE, "UserData/Organization", set("organization"), "Organisation");
  take("windowsPE", PE, "UseConfigurationSet", yes("configurationSet"), "Dossiers $OEM$");
  take("windowsPE", PE, "DynamicUpdate/Enable", yes("dynamicUpdate"), "Mises à jour du programme d'installation");
  take("windowsPE", PE, "ImageInstall/OSImage/InstallFrom/MetaData", (_, node) => {
    const key = textOf(child(node, "Key")).toUpperCase(), value = textOf(child(node, "Value"));
    if (key === "/IMAGE/INDEX" && /^\d+$/.test(value)) Object.assign(config, { imageMode: "index", imageIndex: +value });
    else if (key === "/IMAGE/NAME") Object.assign(config, { imageMode: "name", imageName: value });
    else return false;
  }, "Image à installer");
  take("specialize", SHELL, "ComputerName", value => { if (value && value !== "*") Object.assign(config, { nameMode: "fixed", computerName: value }); }, "Nom de l'ordinateur");
  for (const pass of ["specialize", "oobeSystem"]) {
    take(pass, SHELL, "TimeZone", set("timezone"), "Fuseau horaire");
    take(pass, SHELL, "RegisteredOwner", set("owner"), "Propriétaire"); take(pass, SHELL, "RegisteredOrganization", set("organization"), "Organisation");
  }
  take("specialize", "Microsoft-Windows-UnattendedJoin", "Identification/JoinWorkgroup", set("workgroup"), "Groupe de travail");
  const { accounts } = readKnown(tree);
  take("oobeSystem", SHELL, "UserAccounts/LocalAccounts", () => {
    if (!accounts.length || accounts.some(({ node }) => !/^(administrators|users)$/i.test(textOf(child(node, "Group"))) || node.c.some(item => !["Name", "DisplayName", "Group", "Password"].includes(item.n)))) return false;
    Object.assign(config, { accountMode: "auto", accounts: accounts.map(({ node, ...item }) => item) });
  }, "Comptes locaux");
  take("oobeSystem", SHELL, "AutoLogon", (_, node) => {
    const first = config.accounts.find(item => item.group === "Administrators"), count = +textOf(child(node, "LogonCount"));
    if (textOf(child(node, "Enabled")).toLowerCase() !== "true" || !first || first.name.toLowerCase() !== textOf(child(node, "Username")).toLowerCase() || first.password !== password(child(node, "Password")) || !(count >= 1 && count <= 99)) return false;
    Object.assign(config, { autologon: "first", autologonCount: count });
  }, "Connexion automatique");
  take("oobeSystem", SHELL, "OOBE/HideEULAPage", value => { config.hideEula ||= value.toLowerCase() === "true"; }, "Contrat de licence");
  take("oobeSystem", SHELL, "OOBE/HideOEMRegistrationScreen", yes("hideOem"), "Enregistrement du constructeur");
  take("oobeSystem", SHELL, "OOBE/HideWirelessSetupInOOBE", value => { if (value.toLowerCase() === "true") config.wifiMode = "skip"; }, "Écran du Wi-Fi");
  take("oobeSystem", SHELL, "OOBE/HideOnlineAccountScreens", value => { if (value.toLowerCase() === "true") { if (config.accountMode === "auto") return false; config.accountMode = "local"; } }, "Écrans du compte Microsoft");
  take("oobeSystem", SHELL, "OOBE/ProtectYourPC", value => { config.express = { 1: "on", 2: "on", 3: "off" }[value] || "ask"; }, "Paramètres de confidentialité");
  const all = tree.c.filter(item => item.n === "settings").flatMap(item => item.c).filter(item => item.a?.processorArchitecture), arches = [...new Set(all.map(item => item.a.processorArchitecture))];
  config.arch = arches.includes("amd64") && arches.includes("arm64") ? "amd64,arm64" : arches.find(item => ["amd64", "arm64", "x86"].includes(item)) || "amd64";
  if (config.arch === "x86") config.windows = "10";
  if (arches.length > 1 && !(arches.length === 2 && config.arch.includes(","))) notes.push({ level: "warn", text: `Architectures du fichier : ${arches.join(", ")}. Seule ${config.arch} est gardée.` });

  const prune = node => { if (used.has(node)) return null; if (!node.c.some(item => typeof item === "object")) return node; const rest = node.c.map(item => typeof item === "object" ? prune(item) : null).filter(Boolean); return rest.some(item => item.n !== "WillShowUI") || rest.length === node.c.length ? { ...node, c: rest } : null; };
  const seen = new Set();
  for (const part of tree.c.filter(item => item.n === "settings")) for (const component of part.c) {
    if (!PASSES.includes(part.a.pass) || !component.a?.name) { notes.push({ level: "warn", text: `Partie non reconnue et perdue : ${part.a.pass || "?"} / ${component.n}.` }); continue; }
    const place = `${part.a.pass}/${component.a.name}`;
    // Le même composant existe souvent une fois par architecture : une seule copie est gardée
    if (component.a.processorArchitecture !== config.arch.split(",")[0] && components(tree, part.a.pass, component.a.name).some(item => item !== component && item.a.processorArchitecture === config.arch.split(",")[0])) continue;
    if (seen.has(place)) notes.push({ level: "info", text: `Le composant ${component.a.name} apparaît plusieurs fois : ses éléments sont réunis.` });
    seen.add(place);
    for (const node of component.c) { const rest = prune(node); if (rest) config.preserved.push({ pass: part.a.pass, component: component.a.name, node: rest }); }
  }
  const lost = tree.c.filter(item => item.n !== "settings").map(item => item.n);
  if (lost.length) notes.push({ level: "warn", text: `Éléments hors des passes de Windows, non repris : ${lost.join(", ")}. Les commandes qui en dépendent ne marcheront plus.` });
  if (config.preserved.length) notes.push({ level: "info", text: `Gardés sans être interprétés : ${config.preserved.map(item => `${item.node.n} (${item.pass})`).join(", ")}.` });
  notes.push({ level: "info", text: "La version de Windows ne figure pas dans ce fichier : vérifiez-la dans les informations générales." });
  return { config: clean(config), known, notes };
}

// Fichier du générateur de Christoph Schneegans : ses réglages sont dans l'adresse placée en commentaire
const REF_APPS = { RemoveXboxApps: "XboxApps", RemoveOffice365: "Office365", RemoveTeams: "Teams", RemoveOutlook: "Outlook", RemoveOneDrive: "OneDrive" };
const REF_TWEAKS = { ShowFileExtensions: "showExtensions", ClassicContextMenu: "classicMenu", LaunchToThisPC: "launchPC", ShowEndTask: "endTask", DisableWidgets: "noWidgets", LeftTaskbar: "taskbarLeft", HideTaskViewButton: "noTaskView", DisableBingResults: "noBing", DisableFastStartup: "noFastStartup", EnableLongPaths: "longPaths", EnableRemoteDesktop: "rdp", AllowPowerShellScripts: "remoteSigned", PreventAutomaticReboot: "noAutoReboot", DisableAppSuggestions: "noSuggestions", HideEdgeFre: "noEdgeWelcome", DisablePointerPrecision: "noMouseAcceleration" };
const REF_ICONS = { IconThisPC: "iconPC", IconUserFiles: "iconFiles", IconNetwork: "iconNetwork", IconControlPanel: "iconPanel" };
const REF_IGNORED = /^(LanguageMode|.*Mode|DiskAssertion.*|TargetDisk.*|ObscurePasswords|ProcessorArchitecture|Icon\w+|Account\w+|AutoLogon\w*|WifiConnect\w*|DisableNotifications\w*)$/;
function importReference(params, name) {
  const get = key => params.get(key) ?? "", on = key => /^(true|on|1)$/i.test(get(key)), used = new Set(), config = { ...defaults(), name, mode: "advanced" }, notes = [], lost = [];
  const map = (key, field, table) => { used.add(key); const value = table ? table[get(key)] : get(key); if (value !== undefined && value !== "") config[field] = value; else if (get(key)) lost.push(`${key} = ${get(key)}`); };
  map("LanguageMode", "languageMode", { Unattended: "auto", Interactive: "ask" }); map("UILanguage", "language"); map("Locale", "locale"); map("GeoLocation", "country");
  used.add("Keyboard"); if (get("Keyboard") && get("Keyboard") !== localeOf(get("Locale"))?.[2]) config.keyboard = get("Keyboard");
  for (const n of [2, 3]) { used.add(`UseKeyboard${n}`).add(`Locale${n}`).add(`Keyboard${n}`); if (on(`UseKeyboard${n}`)) config.inputs.push({ locale: get(`Locale${n}`), keyboard: get(`Keyboard${n}`), pack: false }); }
  map("ProcessorArchitecture", "arch"); if (params.getAll("ProcessorArchitecture").length > 1) config.arch = "amd64,arm64";
  map("WindowsEditionMode", "keyMode", { Interactive: "ask", Generic: "generic", Custom: "custom", Firmware: "firmware" }); map("WindowsEdition", "edition"); map("ProductKey", "productKey");
  used.add("BypassRequirementsCheck").add("UseConfigurationSet"); config.bypassRequirements = on("BypassRequirementsCheck"); config.configurationSet = on("UseConfigurationSet");
  if (["Name", "Index"].includes(get("InstallFromMode"))) { config.imageMode = get("InstallFromMode").toLowerCase(); map("InstallFromName", "imageName"); map("InstallFromIndex", "imageIndex"); }
  if (get("PartitionMode") && get("PartitionMode") !== "Interactive" || get("PEMode") && get("PEMode") !== "Default") notes.push({ level: "warn", text: "Le partitionnement automatique n'est pas repris : le choix du disque redevient manuel. Réglez-le vous-même dans « Disques et partitions »." });
  for (const key of ["PartitionMode", "PEMode", "PartitionLayout", "SystemSize", "RecoveryMode", "RecoverySize", "InstallFromName", "InstallFromIndex", "InstallFromMode"]) used.add(key);
  map("ComputerNameMode", "nameMode", { Random: "auto", Custom: "fixed" }); map("ComputerName", "computerName"); map("TimeZone", "timezone"); if (get("TimeZoneMode") === "Implicit") config.timezone = "";
  map("UserAccountMode", "accountMode", { Unattended: "auto", Interactive: "ask", InteractiveLocal: "local" });
  for (let n = 0; n < 15; n++) { if (get(`AccountName${n}`)) config.accounts.push(newAccount({ name: get(`AccountName${n}`), displayName: get(`AccountDisplayName${n}`), password: get(`AccountPassword${n}`), group: get(`AccountGroup${n}`) })); }
  map("AutoLogonMode", "autologon", { Own: "first", None: "" }); lost.splice(0, lost.length, ...lost.filter(item => item !== "AutoLogonMode = None"));
  map("WifiMode", "wifiMode", { Interactive: "ask", Skip: "skip", Unattended: "profile" }); map("WifiName", "ssid"); map("WifiPassword", "wifiPassword"); map("WifiAuthentication", "wifiAuth", { Open: "open", WPA2PSK: "WPA2PSK", WPA3SAE: "WPA3SAE" }); used.add("WifiNonBroadcast"); config.wifiHidden = on("WifiNonBroadcast");
  map("ExpressSettings", "express", { DisableAll: "off", EnableAll: "on", Interactive: "ask" });
  if (get("PasswordExpirationMode") === "Unlimited") config.tweaks.passwordForever = true;
  for (const [key, id] of Object.entries(REF_TWEAKS)) { used.add(key); if (on(key)) config.tweaks[id] = true; }
  if (get("DesktopIconsMode") === "Custom") { for (const [key, id] of Object.entries(REF_ICONS)) if (on(key)) config.tweaks[id] = true; if (!on("IconRecycleBin")) config.tweaks.noRecycleBin = true; }
  used.add("HideFiles").add("TaskbarSearch").add("StartPinsMode"); const files = { None: "system", HiddenSystem: "", Hidden: "hidden" }[get("HideFiles")], search = { Hide: "0", Icon: "1", Box: "2" }[get("TaskbarSearch")];
  if (get("HideFiles") === "None") config.tweaks.hiddenFiles = files; else if (get("HideFiles") === "HiddenSystem") config.tweaks.hiddenFiles = "hidden";
  if (search) config.tweaks.search = search;
  if (get("StartPinsMode") === "Empty") config.tweaks.emptyStart = true; else if (get("StartPinsMode") === "Custom") lost.push("StartPinsMode = Custom");
  if (get("StickyKeysMode") === "Disabled") config.tweaks.noStickyKeys = true;
  if (get("ColorMode") === "Custom") { used.add("SystemColorTheme").add("AppsColorTheme").add("AccentColor"); config.tweaks.theme = get("SystemColorTheme") === "Dark" ? "dark" : "light"; if (/^#[0-9a-f]{6}$/i.test(get("AccentColor"))) config.accent = get("AccentColor"); }
  if (get("WallpaperMode") === "Solid") { used.add("WallpaperColor"); Object.assign(config, { wallpaper: "color", wallpaperColor: get("WallpaperColor") }); } else if (get("WallpaperMode") === "Script") lost.push("WallpaperMode = Script");
  for (const [key, machine] of [["VBoxGuestAdditions", "virtualbox"], ["VMwareTools", "vmware"], ["VirtIoGuestTools", "kvm"], ["ParallelsTools", "parallels"]]) { used.add(key); if (on(key)) config.machine = machine; }
  for (const key of params.keys()) if (/^Remove[A-Z]/.test(key)) { used.add(key); const id = REF_APPS[key] || key.slice(6); if (!on(key)) continue; if (APPS.some(app => app.id === id)) config.removeApps.push(id); else lost.push(key); }
  for (const [prefix, phase] of [["SystemScript", "system"], ["DefaultUserScript", "defaultuser"], ["FirstLogonScript", "firstlogon"], ["UserOnceScript", "useronce"]]) for (let n = 0; n < 30; n++) {
    const type = get(`${prefix}Type${n}`).toLowerCase(), content = get(`${prefix}${n}`);
    used.add(`${prefix}Type${n}`).add(`${prefix}${n}`);
    if (!content.trim()) continue;
    if (PHASES[phase].types.includes(type)) config.scripts.push({ name: `${prefix} ${n}`, type, phase, content, enabled: true }); else lost.push(`${prefix}${n} (${type})`);
  }
  for (const [key, value] of params) if (!used.has(key) && value && !REF_IGNORED.test(key) && !/^(false|0|Default|None|Interactive|Skip)$/i.test(value) && !lost.includes(key)) lost.push(key);
  if (lost.length) notes.push({ level: "warn", text: `Réglages sans équivalent, non repris : ${[...new Set(lost)].join(", ")}.` });
  notes.push({ level: "info", text: "Fichier du générateur de Christoph Schneegans, relu d'après ses réglages. Le fichier sera reconstruit par NetOpsKit : les scripts diffèrent, et les modifications faites à la main ne sont pas reprises. Comparez l'aperçu avec l'original." });
  return { config: clean(config), known: [...params.keys()].filter(key => used.has(key) && get(key)), notes };
}

/** Fichier JSON de NetOpsKit -> { kind, data } */
export function importJson(text) {
  let file;
  try { file = JSON.parse(text.replace(/^\ufeff/, "")); } catch { throw new Error("Ce fichier JSON est illisible."); }
  if (file?.format !== "netopskit-windows") throw new Error("Ce fichier JSON ne vient pas du module Déploiement Windows.");
  if (file.version !== 1) throw new Error("Ce fichier vient d'une version plus récente de NetOpsKit.");
  if (file.kind === "config") return { kind: "config", data: clean(file.data) };
  if (file.kind === "script") return { kind: "script", data: cleanScript(file.data) };
  if (file.kind === "pack") return { kind: "pack", data: { name: `${file.data?.name || "Pack importé"}`.slice(0, 100), text: `${file.data?.text || ""}`.slice(0, 500), software: clean({ software: file.data?.software }).software } };
  throw new Error("Ce type de fichier n'est pas pris en charge.");
}
