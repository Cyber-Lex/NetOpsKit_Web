// Modèle d'une configuration Windows : sections, champs, valeurs par défaut, relecture et secrets
import { APPS, EDITIONS, FEATURES, PHASES, TWEAKS, findTweak } from "./catalog.js";
import { COUNTRIES, KEYBOARDS, LANGUAGES, LOCALES, TIMEZONES } from "./regions.js";

// [identifiant, titre, icône, description]
export const SECTIONS = [
  ["general", "Informations générales", "Base", "Nom de la configuration, version de Windows et type de machine."],
  ["region", "Langue et région", "Région", "Langue de Windows, clavier, pays et fuseau horaire."],
  ["install", "Installation de Windows", "PC", "Clé, image à installer et options du programme d'installation."],
  ["disk", "Disques et partitions", "Disque", "Choix du disque à la main, ou partitionnement automatique."],
  ["accounts", "Comptes utilisateurs", "Comptes", "Comptes locaux, mots de passe et connexion automatique."],
  ["network", "Nom et réseau", "Supervision", "Nom de l'ordinateur, groupe de travail, adresse IP et Wi-Fi."],
  ["oobe", "Première utilisation", "Accueil", "Écrans affichés au premier démarrage."],
  ["look", "Personnalisation", "Apparence", "Couleurs, barre des tâches, bureau et Explorateur."],
  ["apps", "Applications préinstallées", "Applications", "Applications de Windows à garder ou à retirer."],
  ["features", "Fonctionnalités Windows", "Fonctionnalités", "Composants facultatifs à activer."],
  ["privacy", "Confidentialité et système", "Confidentialité", "Suggestions, données envoyées, alimentation et préférences."],
  ["software", "Logiciels", "Logiciels", "Installés automatiquement à la première connexion."],
  ["scripts", "Scripts personnalisés", "Scripts", "Vos propres commandes, au moment voulu."],
  ["summary", "Résumé et génération", "Résumé", "Vérification, aperçu et export."],
];

let names;
try { names = { language: new Intl.DisplayNames("fr", { type: "language" }), region: new Intl.DisplayNames("fr", { type: "region" }) }; } catch { names = null; }
const titled = text => text[0].toUpperCase() + text.slice(1);
const languageName = id => titled(names?.language.of(id) || id);
const byName = (a, b) => a[1].localeCompare(b[1], "fr");
const regionOf = new Map(LOCALES.map(([id, , , geo]) => [geo, id.split("-").at(-1)]));
export const LISTS = {
  languages: LANGUAGES.map(id => [id, languageName(id)]).sort(byName),
  locales: LOCALES.map(([id]) => [id, languageName(id)]).sort(byName),
  keyboards: KEYBOARDS,
  countries: COUNTRIES.map(([id, name]) => [id, regionOf.has(id) && names?.region.of(regionOf.get(id)) || name]).sort(byName),
  timezones: TIMEZONES,
};
export const localeOf = id => LOCALES.find(item => item[0] === id);

const text = (section, group, key, label, extra = {}) => ({ section, group, key, label, type: "text", default: "", max: 200, ...extra });
const pick = (section, group, key, label, options, value, extra = {}) => ({ section, group, key, label, type: "select", options, default: value, ...extra });
const flag = (section, group, key, label, value, extra = {}) => ({ section, group, key, label, type: "check", default: value, ...extra });
const num = (section, group, key, label, value, min, max, extra = {}) => ({ section, group, key, label, type: "number", default: value, min, max, ...extra });
const auto = c => c.diskMode === "auto", wifi = c => c.wifiMode === "profile", fixedIp = c => c.ipMode === "static", unattended = c => c.languageMode === "auto";

// when : champ affiché et utilisé seulement si la condition est vraie ; advanced : réservé au mode avancé
export const FIELDS = [
  text("general", "Configuration", "name", "Nom de la configuration", { default: "Nouvelle configuration", max: 100, required: true }),
  text("general", "Configuration", "description", "Description", { max: 500, full: true }),
  text("general", "Configuration", "author", "Auteur", { advanced: true, max: 100 }),
  text("general", "Configuration", "revision", "Version de la configuration", { default: "1.0", advanced: true, max: 20 }),
  text("general", "Configuration", "tags", "Étiquettes, séparées par des virgules", { placeholder: "atelier, portable" }),
  pick("general", "Windows à installer", "windows", "Version", [["11", "Windows 11"], ["10", "Windows 10"]], "11", { help: "Le support standard de Windows 10 est terminé depuis octobre 2025." }),
  pick("general", "Windows à installer", "edition", "Édition", EDITIONS.map(item => [item.id, item.label]), "pro", { help: "Elle doit être présente dans l'image ISO utilisée." }),
  pick("general", "Windows à installer", "arch", "Architecture", [["amd64", "x64 (Intel, AMD)"], ["arm64", "ARM64"], ["amd64,arm64", "x64 et ARM64"], ["x86", "x86, 32 bits"]], "amd64", { advanced: true }),
  pick("general", "Machine", "machine", "Type de machine", [["physical", "PC physique"], ["hyperv", "VM Hyper-V"], ["virtualbox", "VM VirtualBox"], ["vmware", "VM VMware"], ["kvm", "VM KVM ou Proxmox (VirtIO)"], ["parallels", "VM Parallels"]], "physical", { help: "Pour une VM, les outils invités sont installés si leur image ISO est branchée à la première connexion." }),
  pick("general", "Machine", "media", "Déploiement", [["usb", "Clé USB d'installation"], ["iso", "Image ISO jointe à une VM"]], "usb"),
  text("general", "Propriétaire", "owner", "Propriétaire enregistré", { advanced: true, max: 100 }), text("general", "Propriétaire", "organization", "Organisation", { advanced: true, max: 100 }),

  pick("region", "Langue", "languageMode", "Réglages de langue", [["auto", "Automatiques"], ["ask", "Demandés pendant l'installation"]], "auto"),
  pick("region", "Langue", "language", "Langue d'affichage", LISTS.languages, "fr-FR", { when: unattended, search: true, help: "Doit être celle de votre image ISO." }),
  pick("region", "Langue", "setupLanguage", "Langue du programme d'installation", [["", "La même"], ...LISTS.languages], "", { when: unattended, search: true, advanced: true }),
  pick("region", "Langue", "locale", "Format régional", LISTS.locales, "fr-FR", { when: unattended, search: true, help: "Dates, nombres et monnaie." }),
  pick("region", "Langue", "keyboard", "Clavier", [["", "Celui du format régional"], ...LISTS.keyboards], "", { when: unattended, search: true }),
  pick("region", "Lieu", "country", "Pays", [["", "Celui du format régional"], ...LISTS.countries], "", { when: unattended, search: true, advanced: true }),
  pick("region", "Lieu", "timezone", "Fuseau horaire", [["", "Choisi par Windows"], ...LISTS.timezones], "Romance Standard Time", { search: true }),

  pick("install", "Licence", "keyMode", "Clé de produit", [["generic", "Clé générique de l'édition choisie"], ["custom", "Ma clé de produit"], ["firmware", "Clé enregistrée dans le PC (BIOS ou UEFI)"], ["ask", "Demandée pendant l'installation"]], "generic", { help: "Une clé générique choisit l'édition mais n'active pas Windows : il faudra une licence." }),
  text("install", "Licence", "productKey", "Votre clé", { when: c => c.keyMode === "custom", secret: true, placeholder: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX", max: 29 }),
  pick("install", "Image", "imageMode", "Image à installer", [["auto", "D'après la clé de produit"], ["index", "Par son numéro"], ["name", "Par son nom"]], "auto", { advanced: true, help: "« dism /Get-WimInfo /WimFile:D:\\sources\\install.wim » donne le numéro et le nom des images." }),
  num("install", "Image", "imageIndex", "Numéro de l'image", 1, 1, 99, { advanced: true, when: c => c.imageMode === "index" }), text("install", "Image", "imageName", "Nom de l'image", { advanced: true, placeholder: "Windows 11 Pro", when: c => c.imageMode === "name" }),
  flag("install", "Programme d'installation", "dynamicUpdate", "Chercher les mises à jour du programme d'installation", true, { advanced: true, help: "Décochez pour accélérer une installation hors ligne." }),
  flag("install", "Programme d'installation", "configurationSet", "Utiliser les dossiers $OEM$ du support", false, { advanced: true, help: "Réglage UseConfigurationSet : copie les fichiers et pilotes ajoutés au support." }),
  flag("install", "Programme d'installation", "bypassRequirements", "Ignorer les prérequis de Windows 11 (TPM, Secure Boot, mémoire)", false, { advanced: true, win: ["11"], help: "Non pris en charge par Microsoft : les mises à jour ne sont pas garanties. Pratique pour une VM de test." }),

  pick("disk", "Méthode", "diskMode", "Partitionnement", [["manual", "Manuel : je choisis pendant l'installation"], ["auto", "Automatique : effacer un disque entier"]], "manual"),
  num("disk", "Disque à effacer", "diskId", "Numéro du disque", 0, 0, 99, { when: auto, help: "0 est souvent le premier disque interne, mais rien ne le garantit : ne laissez branché que le disque voulu." }),
  pick("disk", "Disque à effacer", "layout", "Démarrage", [["gpt", "UEFI (GPT)"], ["mbr", "BIOS hérité (MBR)"]], "gpt", { when: auto }),
  flag("disk", "Disque à effacer", "diskGuard", "Refuser un disque qui contient déjà des partitions", true, { when: auto, full: true, help: "Garde-fou : l'installation s'arrête sans rien effacer. Un disque USB est toujours refusé." }),
  num("disk", "Tailles", "efiSize", "Partition système (Mo)", 300, 100, 2048, { when: auto, advanced: true, help: "Microsoft demande 200 Mo au moins, 300 Mo sur les disques en secteurs de 4 Ko." }),
  num("disk", "Tailles", "windowsSize", "Partition Windows (Go, 0 : tout le reste)", 0, 0, 65536, { when: auto }),
  flag("disk", "Tailles", "recovery", "Créer une partition de récupération", true, { when: auto, help: "Sans elle, Windows garde ses outils de dépannage sur sa propre partition." }),
  num("disk", "Tailles", "recoverySize", "Partition de récupération (Mo)", 1000, 500, 10240, { when: c => auto(c) && c.recovery, advanced: true }),
  num("disk", "Tailles", "diskSize", "Taille du disque, pour le schéma (Go)", 512, 32, 65536, { when: auto, help: "Sert au schéma et aux vérifications, pas à l'installation." }),

  pick("accounts", "Méthode", "accountMode", "Création des comptes", [["ask", "Demandée au premier démarrage"], ["local", "Demandée, avec un compte local"], ["auto", "Automatique, avec les comptes ci-dessous"]], "ask", { help: "Sur les versions récentes de Windows 11, seule la création automatique garantit un compte local." }),
  pick("accounts", "Connexion automatique", "autologon", "Première connexion", [["", "Manuelle"], ["first", "Automatique, avec le premier administrateur"]], "", { when: c => c.accountMode === "auto", help: "Lance sans attendre les logiciels et scripts de la première connexion." }),
  num("accounts", "Connexion automatique", "autologonCount", "Nombre de connexions automatiques", 1, 1, 99, { advanced: true, when: c => c.accountMode === "auto" && c.autologon === "first" }),
  flag("accounts", "Mots de passe", "encodePasswords", "Encoder les mots de passe dans le fichier", true, { advanced: true, when: c => c.accountMode === "auto", help: "Un simple encodage Base64 : il évite une lecture par-dessus l'épaule, mais ne protège rien. Le fichier reste secret." }),
  flag("accounts", "Mots de passe", "cleanSecrets", "Effacer du PC les fichiers qui contiennent des secrets", true, { help: "À la première connexion d'un administrateur : le fichier de réponses et le profil Wi-Fi. La clé USB, elle, garde sa copie." }),

  pick("network", "Nom de l'ordinateur", "nameMode", "Nom", [["auto", "Choisi par Windows"], ["fixed", "Imposé"], ["pattern", "Composé pour chaque PC"]], "auto"),
  text("network", "Nom de l'ordinateur", "computerName", "Nom imposé", { when: c => c.nameMode === "fixed", placeholder: "PC-ACCUEIL", max: 15 }),
  text("network", "Nom de l'ordinateur", "namePattern", "Modèle du nom", { when: c => c.nameMode === "pattern", default: "PC-{SERIE}", max: 40, help: "{SERIE} : numéro de série ; {MAC} : adresse de la carte réseau ; {HASARD} : 6 caractères. Coupé à 15 caractères." }),
  text("network", "Nom de l'ordinateur", "workgroup", "Groupe de travail", { advanced: true, placeholder: "WORKGROUP", max: 15 }),
  pick("network", "Adresse IP", "ipMode", "Adresse", [["dhcp", "Automatique (DHCP)"], ["static", "Fixe"]], "dhcp", { advanced: true }),
  text("network", "Adresse IP", "interface", "Carte réseau", { default: "Ethernet", advanced: true, when: c => fixedIp(c) || !!c.dns, help: "Nom de la carte dans Windows, ou son adresse MAC (00-11-22-33-44-55), plus sûre s'il y a plusieurs cartes." }),
  text("network", "Adresse IP", "ip", "Adresse et masque", { advanced: true, when: fixedIp, placeholder: "192.168.1.50/24" }), text("network", "Adresse IP", "gateway", "Passerelle", { advanced: true, when: fixedIp, placeholder: "192.168.1.1" }),
  text("network", "Adresse IP", "dns", "Serveurs DNS, séparés par des virgules", { advanced: true, placeholder: "192.168.1.1, 9.9.9.9" }),
  pick("network", "Wi-Fi", "wifiMode", "Wi-Fi", [["ask", "Demandé au premier démarrage"], ["skip", "Écran masqué"], ["profile", "Se connecter à ce réseau"]], "ask"),
  text("network", "Wi-Fi", "ssid", "Nom du réseau (SSID)", { when: wifi, max: 32 }), pick("network", "Wi-Fi", "wifiAuth", "Sécurité", [["WPA2PSK", "WPA2"], ["WPA3SAE", "WPA3"], ["open", "Aucune"]], "WPA2PSK", { when: wifi }),
  text("network", "Wi-Fi", "wifiPassword", "Mot de passe du Wi-Fi", { when: c => wifi(c) && c.wifiAuth !== "open", secret: true, max: 63 }), flag("network", "Wi-Fi", "wifiHidden", "Réseau masqué", false, { when: wifi, advanced: true }),

  flag("oobe", "Écrans", "hideEula", "Accepter le contrat de licence", true, { help: "Masque son écran. En le cochant, vous l'acceptez pour l'utilisateur." }),
  flag("oobe", "Écrans", "hideOem", "Masquer l'enregistrement du constructeur", true),
  pick("oobe", "Confidentialité", "express", "Paramètres de confidentialité", [["off", "Tous désactivés, sans demander"], ["on", "Tous activés, sans demander"], ["ask", "Demandés à l'utilisateur"]], "off", { help: "Localisation, diagnostic, identifiant de publicité, saisie et reconnaissance vocale." }),

  text("look", "Couleurs", "accent", "Couleur d'accentuation", { type: "color" }),
  pick("look", "Fond d'écran", "wallpaper", "Fond d'écran", [["", "Celui de Windows"], ["color", "Couleur unie"], ["file", "Image"]], ""),
  text("look", "Fond d'écran", "wallpaperColor", "Couleur du fond", { type: "color", default: "#23251f", when: c => c.wallpaper === "color" }),
  text("look", "Fond d'écran", "wallpaperFile", "Image", { type: "file", accept: ".jpg,.jpeg,.png,.bmp", when: c => c.wallpaper === "file", help: "Ajoutée au dossier Resources du pack ZIP, à copier avec le fichier XML." }),

  flag("software", "Installation", "softwareAllUsers", "Installer pour tous les utilisateurs quand c'est possible", true),
  pick("scripts", "Fin de la première connexion", "restart", "Redémarrer le PC", [["needed", "Si une installation le demande"], ["always", "Toujours"], ["never", "Jamais"]], "needed"),
];
export const findField = key => FIELDS.find(f => f.key === key);
export const SECRET_KEYS = FIELDS.filter(f => f.secret).map(f => f.key);

export const newAccount = (data = {}) => ({ name: "", displayName: "", group: "Administrators", password: "", ...data });
export const newScriptItem = (data = {}) => ({ name: "Script", type: "ps1", phase: "firstlogon", content: "", enabled: true, ...data });
const LISTS_EMPTY = () => ({ inputs: [], partitions: [], accounts: [], removeApps: [], features: [], software: [], scripts: [], tweaks: {}, preserved: [] });
/** Listes propres à chaque section, pour la réinitialiser */
export const SECTION_LISTS = { region: ["inputs"], disk: ["partitions"], accounts: ["accounts"], apps: ["removeApps"], features: ["features"], software: ["software"], scripts: ["scripts"] };
export const defaults = () => ({ ...Object.fromEntries(FIELDS.map(f => [f.key, f.default])), mode: "simple", ...LISTS_EMPTY() });
export const recommended = () => Object.fromEntries(TWEAKS.filter(tweak => tweak.recommended).map(tweak => [tweak.id, true]));

const str = (value, max = 200) => (typeof value === "string" || typeof value === "number" ? `${value}` : "").slice(0, max);
const list = (value, max = 100) => Array.isArray(value) ? value.slice(0, max).filter(item => item !== null && item !== undefined) : [];
const known = (value, items) => list(value, 500).filter((id, index, all) => items.some(item => item.id === id) && all.indexOf(id) === index);
const whole = (value, min, max, fallback) => Number.isFinite(+value) && value !== "" && value !== null ? Math.min(max, Math.max(min, Math.round(+value))) : fallback;
function cleanNode(node, depth = 0) {
  if (typeof node === "string") return node.slice(0, 500000);
  if (!node || depth > 40 || typeof node.n !== "string" || !/^[A-Za-z_][\w.-]*$/.test(node.n)) return null;
  return { n: node.n, a: Object.fromEntries(Object.entries(node.a || {}).filter(([key, value]) => /^[A-Za-z_][\w.:-]*$/.test(key) && typeof value === "string")), c: list(node.c, 5000).map(child => cleanNode(child, depth + 1)).filter(child => child !== null) };
}

/** Relit une configuration enregistrée ou importée : ne garde que ce qui est connu, avec le bon type */
export function clean(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Ce fichier ne contient pas de configuration Windows.");
  const config = defaults();
  for (const f of FIELDS) {
    if (!Object.hasOwn(data, f.key)) continue;
    const value = data[f.key];
    if (f.type === "check") config[f.key] = value === true;
    else if (f.type === "number") config[f.key] = whole(value, f.min, f.max, f.default);
    else if (f.type === "select") { if (f.options.some(([id]) => id === value)) config[f.key] = value; }
    else if (f.type === "color") config[f.key] = /^#[0-9a-f]{6}$/i.test(value) ? value : f.default;
    else config[f.key] = str(value, f.max);
  }
  config.mode = data.mode === "advanced" ? "advanced" : "simple";
  config.inputs = list(data.inputs, 8).filter(item => localeOf(item?.locale)).map(item => ({ locale: item.locale, keyboard: LISTS.keyboards.some(([id]) => id === item.keyboard) ? item.keyboard : "", pack: item.pack === true }));
  config.partitions = list(data.partitions, 8).map(item => ({ label: str(item.label, 32), size: whole(item.size, 0, 65536, 0), letter: /^[D-Z]$/.test(item.letter) ? item.letter : "" }));
  config.accounts = list(data.accounts, 20).map(item => ({ ...newAccount(), name: str(item.name, 64), displayName: str(item.displayName, 256), group: item.group === "Users" ? "Users" : "Administrators", password: str(item.password, 127), ...(item.lost === true ? { lost: true } : {}) }));
  config.removeApps = known(data.removeApps, APPS);
  config.features = known(data.features, FEATURES);
  config.software = list(data.software, 300).filter(item => str(item?.id)).map(item => ({ id: str(item.id), name: str(item.name || item.id, 100), ...(item.file ? { file: str(item.file), args: str(item.args, 1000) } : {}) })).filter((item, index, all) => all.findIndex(other => other.id === item.id) === index);
  config.scripts = list(data.scripts).filter(item => Object.hasOwn(PHASES, item?.phase) && PHASES[item.phase].types.includes(item.type)).map(item => ({ name: str(item.name || "Script", 100), type: item.type, phase: item.phase, content: str(item.content, 500000), enabled: item.enabled !== false }));
  for (const [id, value] of Object.entries(data.tweaks || {})) {
    const tweak = findTweak(id);
    if (tweak && (tweak.options ? value && tweak.options.some(([option]) => option === value) : value === true)) config.tweaks[id] = value;
  }
  config.preserved = list(data.preserved, 200).map(item => ({ pass: str(item.pass, 20), component: str(item.component, 100), node: cleanNode(item.node), ...(item.lost === true ? { lost: true } : {}) })).filter(item => item.node?.n && /^[a-zA-Z]+$/.test(item.pass) && /^[A-Z][\w.-]*$/.test(item.component)); // Majuscule : écarte « constructor » et « __proto__ »
  return config;
}

// shortcut: une commande est jugée secrète d'après ses mots, à compléter si une forme de mot de passe échappe à la liste
const SECRET_NODE = /password|productkey|credentials/i, SECRET_COMMAND = /passw|pwd|secret|token|credential|securestring|cmdkey|\bnet1?(\.exe)?\s+(user|use)\b|slmgr.*[/-]ipk|\s[/-](p|rp|pass)[: ]/i;
const isSecret = node => SECRET_NODE.test(node.n) || /^(CommandLine|Path)$/.test(node.n) && SECRET_COMMAND.test(node.c.join(""));
const hideNode = (node, mask) => typeof node === "string" ? node : { ...node, c: isSecret(node) ? hideText(node.c, mask) : node.c.map(child => hideNode(child, mask)) };
const hideText = (children, mask) => children.map(child => typeof child === "string" ? child.trim() && mask : { ...child, c: child.n === "PlainText" ? child.c : hideText(child.c, mask) });
const filled = node => typeof node === "string" ? !!node.trim() : node.n !== "PlainText" && node.c.some(filled);
const holds = node => typeof node !== "string" && (isSecret(node) ? filled(node) : node.c.some(holds));
/** Copie sans mot de passe ni clé : la seule qui soit enregistrée ou exportée en JSON */
export const withoutSecrets = config => ({ ...config, ...Object.fromEntries(SECRET_KEYS.map(key => [key, ""])), accounts: config.accounts.map(({ password, ...rest }) => ({ ...rest, password: "", ...(password ? { lost: true } : {}) })), preserved: config.preserved.map(item => ({ ...item, node: hideNode(item.node, ""), ...(holds(item.node) ? { lost: true } : {}) })) });
/** Copie dont les secrets sont remplacés par des points, pour l'aperçu */
export const masked = config => ({ ...config, ...Object.fromEntries(SECRET_KEYS.map(key => [key, config[key] && "••••••••"])), encodePasswords: false, accounts: config.accounts.map(item => ({ ...item, password: item.password && "••••••••" })), preserved: config.preserved.map(item => ({ ...item, node: hideNode(item.node, "••••••••") })) });
/** Secrets présents dans le fichier exporté */
export const secretsIn = config => [config.keyMode === "custom" && config.productKey && "votre clé de produit", config.wifiMode === "profile" && config.wifiAuth !== "open" && config.wifiPassword && "le mot de passe du Wi-Fi",
  ...(config.accountMode === "auto" ? config.accounts.filter(item => item.password).map(item => `le mot de passe de ${item.name || "un compte"}`) : []), config.preserved.some(item => holds(item.node)) && "un secret repris du fichier importé"].filter(Boolean);

export const isShown = (f, config) => (!f.when || f.when(config)) && (!f.win || f.win.includes(config.windows));
export const label = (f, value) => f.type === "check" ? value ? "Oui" : "Non" : f.secret ? value ? "Renseigné" : "" : f.options ? f.options.find(([id]) => id === value)?.[1] ?? `${value}` : `${value}`;
/** Réglages qui diffèrent des valeurs par défaut : [nom, valeur] */
export function changes(config, section) {
  const found = FIELDS.filter(f => f.section === section && isShown(f, config) && config[f.key] !== f.default).map(f => [f.label, label(f, config[f.key]) || "(vide)"]);
  for (const tweak of TWEAKS) if (tweak.section === section && config.tweaks[tweak.id] && (!tweak.win || tweak.win.includes(config.windows))) found.push([tweak.label, tweak.options ? tweak.options.find(([id]) => id === config.tweaks[tweak.id])[1] : "Oui"]);
  const add = (name, items) => items.length && found.push([name, items.join(", ")]);
  if (section === "region" && config.languageMode === "auto") add("Autres langues et claviers", config.inputs.map(item => languageName(item.locale)));
  if (section === "disk" && config.diskMode === "auto") add("Partitions de données", config.partitions.map(item => `${item.label || "Données"} (${item.size ? `${item.size} Go` : "le reste"})`));
  if (section === "accounts" && config.accountMode === "auto") add("Comptes", config.accounts.map(item => `${item.name || "sans nom"} (${item.group === "Users" ? "standard" : "administrateur"})`));
  if (section === "apps") add("Applications retirées", APPS.filter(app => config.removeApps.includes(app.id)).map(app => app.name));
  if (section === "features") add("Fonctionnalités activées", FEATURES.filter(item => config.features.includes(item.id)).map(item => item.name));
  if (section === "software") add("Logiciels", config.software.map(item => item.name));
  if (section === "scripts") add("Scripts", config.scripts.filter(item => item.enabled).map(item => `${item.name} (${PHASES[item.phase].label.toLowerCase()})`));
  return found;
}
/** Rend à une section ses valeurs par défaut */
export function reset(config, section) {
  const base = defaults();
  for (const f of FIELDS) if (f.section === section) config[f.key] = base[f.key];
  for (const key of SECTION_LISTS[section] || []) config[key] = base[key];
  for (const tweak of TWEAKS) if (tweak.section === section) delete config.tweaks[tweak.id];
}
