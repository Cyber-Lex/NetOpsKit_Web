// Pack ZIP d'un déploiement : fichier de réponses, scripts, ressources, configuration et guide
import { EDITIONS, FEATURES, PHASES, APPS } from "./catalog.js";
import { changes, SECTIONS, secretsIn, withoutSecrets } from "./model.js";
import { fileName } from "./scripts.js";
import { build } from "./unattend.js";
import { destructive } from "./validate.js";

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export const crc32 = bytes => { let crc = ~0; for (const byte of bytes) crc = TABLE[(crc ^ byte) & 255] ^ (crc >>> 8); return ~crc >>> 0; };
/** Refuse un chemin qui sortirait du dossier d'extraction */
export function safePath(path) {
  if (!path || path.length > 200 || /[\\:*?"<>|\x00-\x1f]/.test(path) || path.split("/").some(part => !part || part === "." || part === ".." || /[. ]$/.test(part))) throw new Error(`Nom de fichier refusé dans le pack : ${path}`);
  return path;
}
/** Archive sans compression, identique à chaque génération. shortcut: 4 Go au plus et tout en mémoire, à revoir si l'on embarque des images ISO */
export function zip(files) {
  const parts = [], central = [], names = new Set();
  let offset = 0;
  for (const { path, data } of files) {
    if (names.has(safePath(path).toLowerCase())) throw new Error(`Deux fichiers du pack portent le même nom : ${path}`);
    names.add(path.toLowerCase());
    const name = new TextEncoder().encode(path), bytes = typeof data === "string" ? new TextEncoder().encode(data) : data, head = new DataView(new ArrayBuffer(26));
    // Version 2.0, noms en UTF-8, sans compression, 1er janvier 1980
    [20, 0x800, 0, 0, 0x21].forEach((value, index) => head.setUint16(index * 2, value, true));
    [crc32(bytes), bytes.length, bytes.length].forEach((value, index) => head.setUint32(10 + index * 4, value, true));
    head.setUint16(22, name.length, true);
    const common = new Uint8Array(head.buffer), tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, offset, true);
    parts.push(Uint8Array.of(80, 75, 3, 4), common, name, bytes);
    central.push(Uint8Array.of(80, 75, 1, 2, 20, 0), common, new Uint8Array(tail.buffer), name);
    offset += 30 + name.length + bytes.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const part of [...parts, ...central, new Uint8Array(end.buffer)]) { out.set(part, at); at += part.length; }
  return out;
}

export const envelope = (kind, data) => `${JSON.stringify({ format: "netopskit-windows", version: 1, kind, data }, null, 2)}\n`;
export const configJson = config => envelope("config", withoutSecrets(config));

export function readme(config, resources = []) {
  const line = "-".repeat(60), list = items => items.length ? items.map(item => `  - ${item}`) : ["  - Aucun"], danger = destructive(config), secrets = secretsIn(config);
  const scripts = config.scripts.filter(item => item.enabled), online = config.software.some(item => !item.file);
  return [`${config.name}`, "=".repeat(Math.min(60, config.name.length)), ...(config.description ? [config.description] : []), "", "Pack de déploiement Windows préparé avec NetOpsKit. Il n'a pas été essayé par NetOpsKit : testez-le dans une VM.", "",
    ...(danger.length ? ["ATTENTION : OPÉRATIONS DESTRUCTIVES", line, ...danger.map(item => `  ! ${item}`), "  ! Débranchez tous les disques à conserver avant de démarrer.", ""] : []),
    "CONTENU", line, "  autounattend.xml                  fichier de réponses lu par Windows", "  Scripts/                          copie des scripts, déjà inclus dans le fichier XML", "  Resources/                        fichiers à copier avec le fichier XML", "  Configuration/configuration.json  à réimporter dans NetOpsKit, sans mot de passe ni clé", "",
    "PRÉREQUIS", line, `  - Windows ${config.windows}, édition ${EDITIONS.find(item => item.id === config.edition).label}, ${{ amd64: "x64", arm64: "ARM64", "amd64,arm64": "x64 ou ARM64", x86: "x86" }[config.arch]}`, "  - Une image ISO officielle de Microsoft : https://www.microsoft.com/software-download", ...(config.languageMode === "auto" ? [`  - Une image dans la langue ${config.language}`] : []), ...(online ? ["  - Une connexion Internet pendant la première ouverture de session"] : []), ...(config.keyMode === "generic" ? ["  - Une licence Windows : la clé générique du fichier n'active rien"] : []), "",
    "PRÉPARER LE SUPPORT", line, ...(config.media === "iso" ? ["  1. Créez une petite image ISO qui contient autounattend.xml et le dossier Resources, à la racine.", "  2. Dans la VM, branchez l'ISO de Windows et cette seconde ISO sur deux lecteurs.", "  3. Démarrez la VM sur l'ISO de Windows."] : ["  1. Créez une clé USB d'installation avec l'outil de Microsoft.", "  2. Copiez autounattend.xml et le dossier Resources à la racine de la clé.", "  3. Démarrez le PC sur la clé. Sa lettre de lecteur n'a pas d'importance."]), "  Le fichier doit s'appeler exactement autounattend.xml.", ...(config.keyMode === "custom" || secrets.length ? ["  Retirez-le du support après l'installation : il contient des informations sensibles."] : []), "",
    "CE QUI SERA FAIT", line, ...SECTIONS.flatMap(([id, title]) => { const items = ["software", "scripts", "apps", "features"].includes(id) ? [] : changes(config, id).filter(([, value]) => value !== "Renseigné"); return items.length ? [`  ${title}`, ...items.map(([name, value]) => `    ${name} : ${value}`)] : []; }), "",
    "APPLICATIONS RETIRÉES", line, ...list(APPS.filter(app => config.removeApps.includes(app.id)).map(app => app.name)), "", "FONCTIONNALITÉS ACTIVÉES", line, ...list(FEATURES.filter(item => config.features.includes(item.id)).map(item => item.name)), "",
    "LOGICIELS INSTALLÉS", line, ...list(config.software.map(item => `${item.name} (${item.file ? `fichier ${item.file}` : item.id})`)), "", "SCRIPTS PERSONNALISÉS", line, ...list(scripts.map(item => `${item.name} : ${PHASES[item.phase].label}`)), "",
    ...(resources.length ? ["FICHIERS À FOURNIR DANS RESOURCES", line, ...list(resources.map(item => `${item.name}${item.present ? "" : " (absent de ce pack : ajoutez-le vous-même)"}`)), ""] : []),
    "RISQUES", line, "  - Les scripts s'exécutent avec tous les droits. Relisez ceux que vous n'avez pas écrits.", ...(secrets.length ? ["  - Le fichier XML contient des secrets lisibles, même encodés. Ne le partagez pas."] : []), "  - Après l'installation, les journaux sont dans C:\\Windows\\Setup\\Scripts et C:\\Windows\\Panther.", "",
    "ESSAYER DANS UNE VM", line, "  1. Créez une VM neuve avec un disque vide de 64 Go, 4 Go de mémoire, l'UEFI, Secure Boot et un TPM virtuel.", "  2. Créez une image ISO avec autounattend.xml et Resources à la racine, puis branchez-la avec l'ISO de Windows.", "  3. Démarrez, laissez faire, puis relisez les journaux.", "  4. Vérifiez les comptes, la langue, les logiciels et le réseau avant de passer à un vrai PC.", ""].join("\r\n");
}

/** Ressources attendues à côté du fichier de réponses */
export const neededFiles = config => [...new Set([config.wallpaper === "file" && config.wallpaperFile, ...config.software.map(item => item.file)].filter(Boolean))];
/** Fichiers du pack. attachments : Map nom -> octets, gardés seulement en mémoire */
export function packFiles(config, attachments = new Map()) {
  const { xml, files } = build(config), needed = neededFiles(config);
  // Le profil Wi-Fi contient le mot de passe : il reste dans le fichier XML
  const scripts = files.filter(item => !item.path.endsWith("\\Wifi.xml")).map(item => ({ path: `Scripts/${item.path.split("\\").at(-1)}`, data: `${/\.(ps1|reg)$/.test(item.path) ? "\ufeff" : ""}${item.text.replace(/\r?\n/g, "\r\n")}\r\n` }));
  const pe = config.scripts.filter(item => item.enabled && item.phase === "pe" && item.content.trim()).map((item, index) => ({ path: `Scripts/WindowsPE-${index + 1}-${fileName(item.name)}.cmd`, data: item.content.replace(/\r?\n/g, "\r\n") }));
  return [{ path: "autounattend.xml", data: xml }, ...scripts, ...pe, ...needed.filter(name => attachments.has(name)).map(name => ({ path: `Resources/${name}`, data: attachments.get(name) })),
    { path: "Resources/LISEZMOI.txt", data: needed.length ? `Fichiers attendus ici :\r\n${needed.map(name => `- ${name}`).join("\r\n")}\r\n` : "Aucun fichier n'est nécessaire pour cette configuration.\r\n" },
    { path: "Configuration/configuration.json", data: configJson(config) }, { path: "README.txt", data: `\ufeff${readme(config, needed.map(name => ({ name, present: attachments.has(name) })))}` }];
}
