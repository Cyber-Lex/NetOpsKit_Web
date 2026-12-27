// Vérification d'une configuration. Chaque problème dit ce qui se passe et comment le régler ; rien n'est corrigé sans clic
import { APPS, FEATURES, PHASES, TWEAKS, findTweak, isHome } from "./catalog.js";
import { FIELDS, isShown, newAccount, secretsIn } from "./model.js";
import { WINGET_ID, findSoftware } from "./software.js";
import { build, layout, volumeLabel } from "./unattend.js";

export const LEVELS = { error: "Erreur", warn: "Avertissement", info: "Information", tip: "Recommandation" };
const RESERVED = ["administrator", "administrateur", "guest", "invité", "defaultaccount", "wdagutilityaccount", "system", "système", "none", "network service", "local service"];
export const ipv4 = text => /^\d{1,3}(\.\d{1,3}){3}$/.test(text) && text.split(".").every(part => +part <= 255 && `${+part}` === part);
const ipv6 = text => /^[0-9a-f:]+$/i.test(text) && text.includes(":") && URL.canParse(`http://[${text}]/`);
const toNumber = ip => ip.split(".").reduce((sum, part) => sum * 256 + +part, 0);
const badName = name => !/^[A-Za-z0-9-]{1,15}$/.test(name) || /^\d+$/.test(name) || /^-|-$/.test(name);
// Clé en 5 groupes ; Microsoft n'emploie pas les autres lettres
const KEY = /^([BCDFGHJKMNPQRTVWXY2346789]{5}-){4}[BCDFGHJKMNPQRTVWXY2346789]{5}$/i;

/** [{ level, section, text, effect, fix, repair?: { label, apply(config) } }] */
export function validate(config) {
  const found = [], add = (level, section, text, effect, fix, repair) => found.push({ level, section, text, effect, fix, ...(repair ? { repair: { label: repair[0], apply: repair[1] } } : {}) });
  const win10 = config.windows === "10", home = isHome(config.edition), arches = config.arch.split(",");

  if (!config.name.trim()) add("error", "general", "La configuration n'a pas de nom.", "Elle serait introuvable parmi les autres.", "Donnez-lui un nom.");
  if (config.arch === "x86" && !win10) add("error", "general", "Windows 11 n'existe pas en 32 bits.", "Windows ignorerait tout le fichier.", "Choisissez x64 ou Windows 10.", ["Passer en x64", c => { c.arch = "amd64"; }]);
  if (win10) add("info", "general", "Le support standard de Windows 10 est terminé depuis le 14 octobre 2025.", "Sans programme de mises à jour étendu, le PC ne reçoit plus de correctifs de sécurité.", "Préférez Windows 11 si le matériel le permet.");
  if (arches.includes("arm64") && config.software.length) add("info", "software", "Certains logiciels n'ont pas de version ARM64.", "Windows les émule, ou l'installation échoue.", "Essayez la liste sur un PC ARM avant de la déployer.");
  if (config.machine === "virtualbox" && arches.includes("arm64")) add("warn", "general", "Les outils invités de VirtualBox pour ARM64 ne portent pas le même nom.", "Ils ne seront pas installés automatiquement.", "Installez-les à la main dans la VM.");

  if (config.keyMode === "custom" && !KEY.test(config.productKey)) add("error", "install", config.productKey ? "La clé de produit n'a pas la bonne forme." : "La clé de produit manque.", "L'installation s'arrêterait pour la demander.", "Saisissez les 25 caractères. Elle n'est jamais enregistrée : il faut la ressaisir à chaque réouverture.", ["Utiliser la clé générique", c => { c.keyMode = "generic"; }]);
  if (config.keyMode === "generic") add("info", "install", "La clé générique n'active pas Windows.", "Windows s'installe, puis demande une licence.", "Prévoyez une licence numérique ou une clé après l'installation.");
  if (config.imageMode === "name" && !config.imageName.trim()) add("error", "install", "Le nom de l'image manque.", "Windows ne saurait pas quoi installer.", "Saisissez le nom donné par DISM, ou choisissez l'image d'après la clé.", ["Choisir d'après la clé", c => { c.imageMode = "auto"; }]);
  if (config.imageMode !== "auto" && config.keyMode === "generic") add("info", "install", "L'image et la clé générique doivent désigner la même édition.", "Sinon l'installation s'arrête sur une erreur de clé.", "Vérifiez l'édition avec la commande DISM indiquée sous le réglage.");
  if (config.bypassRequirements && !win10) add("warn", "install", "Les prérequis de Windows 11 seront ignorés.", "Microsoft ne prend pas ce cas en charge : des mises à jour peuvent manquer.", "Réservez ce réglage aux tests.", ["Respecter les prérequis", c => { c.bypassRequirements = false; }]);

  if (config.diskMode === "auto") {
    const parts = layout(config), rest = parts.filter(item => !item.size), used = parts.reduce((sum, item) => sum + (item.size || 0), 0), total = config.diskSize * 1024;
    add("warn", "disk", `Tout le contenu du disque ${config.diskId} sera effacé.`, "Les fichiers et systèmes présents seront perdus, sans récupération possible.", "Débranchez les autres disques et vérifiez vos sauvegardes.", ["Revenir au choix manuel", c => { c.diskMode = "manual"; }]);
    if (!config.diskGuard) add("warn", "disk", "Le garde-fou des disques déjà utilisés est désactivé.", "Un disque contenant des données sera effacé sans question.", "Laissez-le actif, sauf pour réinstaller un PC connu.", ["Réactiver le garde-fou", c => { c.diskGuard = true; }]);
    if (config.layout === "mbr" && !win10) add("error", "disk", "Windows 11 demande un démarrage UEFI (GPT).", "Un disque MBR ne convient pas.", "Choisissez UEFI (GPT).", ["Passer en GPT", c => { c.layout = "gpt"; }]);
    if (config.layout === "mbr" && parts.length > 4) add("error", "disk", "Un disque MBR accepte 4 partitions principales au plus.", "Le partitionnement échouerait après l'effacement.", "Retirez une partition ou passez en GPT.");
    if (config.layout === "mbr" && config.diskSize > 2048) add("warn", "disk", "MBR ne gère pas plus de 2 To.", "Le reste du disque serait inutilisable.", "Passez en GPT.");
    if (rest.length > 1) add("error", "disk", "Plusieurs partitions prennent « tout le reste ».", "Une seule peut le faire.", "Donnez une taille à la partition Windows ou aux partitions de données.");
    const taker = parts.findIndex(item => !item.size);
    if (rest.length === 1 && rest[0].kind === "data" && taker < parts.length - 1) add("error", "disk", "La partition qui prend le reste doit être la dernière.", "Il n'y aurait plus de place pour les suivantes.", "Descendez-la en fin de liste.");
    if (config.windowsSize && config.windowsSize < 64) add(config.windowsSize < 32 ? "error" : "warn", "disk", `${config.windowsSize} Go, c'est peu pour Windows.`, "Microsoft demande 64 Go pour Windows 11 et 32 Go pour Windows 10.", "Agrandissez la partition.", ["Mettre 100 Go", c => { c.windowsSize = 100; }]);
    if (used + (config.windowsSize ? 0 : 32768) > total) add("error", "disk", "Les partitions dépassent la taille du disque.", "Le partitionnement échouerait après l'effacement.", "Réduisez les partitions, ou corrigez la taille indiquée du disque.");
    if (config.windowsSize && !rest.length && used < total * 0.95) add("info", "disk", "Une partie du disque restera inutilisée.", "Elle pourra être partitionnée plus tard.", "Mettez une taille à 0 pour prendre tout le reste.");
    const letters = config.partitions.map(item => item.letter).filter(Boolean);
    if (new Set(letters).size < letters.length) add("error", "disk", "Deux partitions ont la même lettre.", "Une seule la recevrait.", "Choisissez des lettres différentes.");
    if (config.partitions.some(item => volumeLabel(item.label || "Données") !== (item.label || "Donnees"))) add("info", "disk", "Les accents sont retirés des noms de partition.", "Les outils de Windows PE ne les lisent pas de façon sûre.", "Renommez la partition dans Windows si besoin.");
  }
  if (config.preserved.some(item => item.node.n === "DiskConfiguration")) add("warn", "disk", "Le fichier importé partitionne le disque lui-même.", "NetOpsKit reprend ces instructions sans les vérifier : elles peuvent effacer un disque.", "Relisez l'élément DiskConfiguration dans l'aperçu.", ["Retirer ces instructions", c => { c.preserved = c.preserved.filter(item => item.node.n !== "DiskConfiguration"); }]);

  if (config.accountMode === "auto") {
    if (!config.accounts.some(item => item.group === "Administrators")) add("error", "accounts", "Aucun compte administrateur.", "Personne ne pourrait gérer ce PC, et Windows demanderait un compte.", "Ajoutez un administrateur.", ["Ajouter un administrateur", c => { c.accounts.unshift(newAccount({ name: "Admin" })); }]);
    const names = config.accounts.map(item => item.name.trim().toLowerCase());
    config.accounts.forEach((item, index) => {
      const who = item.name ? `« ${item.name} »` : `numéro ${index + 1}`;
      if (!names[index] || item.name.length > 20 || /["/\\[\]:;|=,+*?<>%@]/.test(item.name) || /\.$/.test(item.name) || item.name !== item.name.trim()) add("error", "accounts", `Le nom du compte ${who} n'est pas valide.`, "Windows refuserait de créer le compte.", "20 caractères au plus, sans espace au bord ni \" / \\ [ ] : ; | = , + * ? < > % @.");
      else if (RESERVED.includes(names[index])) add("error", "accounts", `Le nom ${who} est réservé par Windows.`, "La création du compte échouerait.", "Choisissez un autre nom.");
      else if (names.indexOf(names[index]) < index) add("error", "accounts", `Le compte ${who} est en double.`, "La création du second échouerait.", "Renommez ou retirez l'un des deux.");
      else if (config.nameMode === "fixed" && names[index] === config.computerName.toLowerCase()) add("error", "accounts", `Le compte ${who} porte le nom de l'ordinateur.`, "Windows l'interdit.", "Changez l'un des deux.");
      if (item.lost && !item.password) add("error", "accounts", `Le mot de passe du compte ${who} est à ressaisir.`, "Les mots de passe ne sont jamais enregistrés. Le compte serait créé sans protection.", "Saisissez-le de nouveau, ou confirmez que le compte n'en a pas.", ["Créer sans mot de passe", c => { delete c.accounts[index].lost; }]);
      else if (!item.password && item.group === "Administrators") add("warn", "accounts", `L'administrateur ${who} n'a pas de mot de passe.`, "Toute personne devant le PC en aurait le contrôle.", "Ajoutez un mot de passe.");
    });
    if (config.autologon) add("warn", "accounts", "La première session s'ouvrira sans mot de passe à saisir.", config.autologonCount > 1 ? `Pendant ${config.autologonCount} démarrages, le mot de passe reste lisible dans le registre.` : "Restez près du PC pendant l'installation.", "Réservez la connexion automatique à la préparation du poste.");
  } else if (config.autologon) add("info", "accounts", "La connexion automatique est ignorée.", "Elle demande des comptes créés automatiquement.", "Choisissez la création automatique des comptes.");

  if (config.nameMode === "fixed" && badName(config.computerName)) add("error", "network", "Le nom de l'ordinateur n'est pas valide.", "L'installation s'arrêterait sur une erreur.", "1 à 15 lettres sans accent, chiffres ou tirets, et pas seulement des chiffres.");
  if (config.nameMode === "fixed" && !badName(config.computerName)) add("tip", "network", "Ce nom sera le même sur tous les PC installés avec ce fichier.", "Deux PC du même nom se gênent sur le réseau.", "Pour plusieurs PC, choisissez un nom composé.");
  if (config.nameMode === "pattern") {
    const fixed = config.namePattern.replace(/\{(SERIE|MAC|HASARD)\}/g, "");
    if (!/\{(SERIE|MAC|HASARD)\}/.test(config.namePattern) || !/^[A-Za-z0-9-]*$/.test(fixed) || fixed.length > 11 || config.namePattern.startsWith("-")) add("error", "network", "Le modèle du nom n'est pas valide.", "Le PC garderait le nom TEMPNAME.", "Utilisez {SERIE}, {MAC} ou {HASARD}, avec 11 lettres, chiffres ou tirets au plus autour.", ["Utiliser PC-{SERIE}", c => { c.namePattern = "PC-{SERIE}"; }]);
  }
  if (config.workgroup && !/^[A-Za-z0-9 ._-]{1,15}$/.test(config.workgroup)) add("error", "network", "Le groupe de travail n'est pas valide.", "L'installation s'arrêterait sur une erreur.", "15 lettres sans accent, chiffres, points ou tirets au plus.");
  const [address, mask, ...more] = config.ip.split("/");
  if (config.ipMode === "static") {
    const good = ipv4(address) && /^\d+$/.test(mask) && +mask >= 1 && +mask <= 30 && !more.length;
    if (!good) add("error", "network", "L'adresse IP fixe n'est pas valide.", "Le PC n'aurait pas de réseau.", "Écrivez l'adresse et son masque, comme 192.168.1.50/24.");
    if (config.gateway && !ipv4(config.gateway)) add("error", "network", "La passerelle n'est pas valide.", "Le PC n'aurait pas Internet.", "Écrivez une adresse comme 192.168.1.1.");
    else if (good && config.gateway) { const block = 2 ** (32 - +mask); if (Math.floor(toNumber(address) / block) !== Math.floor(toNumber(config.gateway) / block)) add("warn", "network", "La passerelle n'est pas dans le réseau de l'adresse.", "Le PC n'aurait sans doute pas Internet.", "Vérifiez l'adresse, le masque et la passerelle."); }
    if (!config.gateway) add("info", "network", "Aucune passerelle.", "Le PC restera limité à son réseau local.", "Ajoutez une passerelle pour l'accès à Internet.");
    if (!config.dns) add("warn", "network", "Adresse fixe sans serveur DNS.", "Les noms de sites ne seront pas trouvés.", "Ajoutez au moins un serveur DNS.");
    add("info", "network", "L'adresse fixe vaut pour un seul PC.", "Un second PC installé avec ce fichier créerait un conflit.", "Gardez DHCP pour un déploiement en série.");
  }
  if ((config.ipMode === "static" || config.dns) && !config.interface.trim()) add("error", "network", "La carte réseau n'est pas indiquée.", "Windows ne saurait pas laquelle régler.", "Écrivez Ethernet, ou l'adresse MAC de la carte.", ["Mettre Ethernet", c => { c.interface = "Ethernet"; }]);
  if (config.dns.split(/[,;\s]+/).filter(Boolean).some(item => !ipv4(item) && !ipv6(item))) add("error", "network", "Un serveur DNS n'est pas valide.", "L'installation s'arrêterait sur une erreur.", "Écrivez des adresses séparées par des virgules.");
  if (config.wifiMode === "profile") {
    const bytes = new TextEncoder().encode(config.ssid).length;
    if (!bytes || bytes > 32) add("error", "network", "Le nom du Wi-Fi n'est pas valide.", "Le PC ne se connecterait pas.", "1 à 32 caractères ; un accent compte double.");
    if (config.wifiAuth !== "open" && !/^[\x20-\x7e]{8,63}$/.test(config.wifiPassword)) add("error", "network", config.wifiPassword ? "Le mot de passe du Wi-Fi n'est pas valide." : "Le mot de passe du Wi-Fi manque.", "Le PC ne se connecterait pas.", "8 à 63 caractères sans accent. Il n'est jamais enregistré : il faut le ressaisir à chaque réouverture.");
    if (config.wifiAuth === "open") add("warn", "network", "Ce Wi-Fi n'a pas de mot de passe.", "Les échanges peuvent être écoutés.", "Préférez un réseau WPA2 ou WPA3.");
  }
  if (config.wifiMode === "skip" && config.software.length) add("info", "network", "Le choix du Wi-Fi est masqué au premier démarrage.", "Sans câble Ethernet, les logiciels ne pourront pas être téléchargés.", "Branchez un câble, ou indiquez un réseau Wi-Fi.");
  if (!config.hideEula) add("info", "oobe", "Le contrat de licence sera affiché.", "L'installation attendra une réponse.", "Acceptez-le ici pour une installation sans attente.");
  if (config.accountMode === "local" && !win10) add("warn", "oobe", "Windows 11 peut quand même demander un compte Microsoft.", "Les versions récentes ne respectent plus toujours ce réglage.", "Créez les comptes automatiquement pour être sûr d'avoir un compte local.");

  for (const id of config.removeApps) { const app = APPS.find(item => item.id === id); if (!app.win.includes(config.windows)) add("info", "apps", `${app.name} n'existe pas dans Windows ${config.windows}.`, "Ce choix est ignoré.", "Rien à faire.", ["Le décocher", c => { c.removeApps = c.removeApps.filter(item => item !== id); }]); }
  if (config.removeApps.includes("Store")) add("warn", "apps", "Le Microsoft Store sera retiré.", "WinGet et les applications ne se mettront plus à jour, et le Store est difficile à remettre.", "Gardez-le, sauf besoin précis.", ["Garder le Store", c => { c.removeApps = c.removeApps.filter(item => item !== "Store"); }]);
  if (config.removeApps.includes("XboxApps") && config.software.some(item => /Steam|EpicGames|GOG|Xbox/i.test(item.id))) add("info", "apps", "Les applications Xbox sont retirées d'un PC de jeu.", "Le Game Pass et la barre de jeu ne marcheront pas.", "Gardez-les si vous jouez avec un compte Xbox.");
  for (const item of FEATURES.filter(feature => config.features.includes(feature.id))) {
    if (item.pro && home) add("error", "features", `${item.name} n'existe pas dans l'édition Famille.`, "L'activation échouerait.", "Choisissez l'édition Professionnel, ou retirez cette fonctionnalité.", ["La retirer", c => { c.features = c.features.filter(id => id !== item.id); }]);
    if (item.virtual && config.machine !== "physical") add("warn", "features", `${item.name} demande la virtualisation imbriquée.`, "Sans elle, la fonctionnalité s'active mais ne démarre pas.", "Activez la virtualisation imbriquée dans les réglages de la VM.");
    for (const need of item.needs || []) if (!config.features.includes(need)) { const other = FEATURES.find(feature => feature.id === need); add("warn", "features", `${item.name} a besoin de « ${other.name} ».`, "Seule l'ancienne version, WSL 1, fonctionnerait.", "Ajoutez-la.", ["L'ajouter", c => { c.features.push(need); }]); }
    if (item.id === "Containers-DisposableClientVM" && arches.includes("arm64") && win10) add("warn", "features", "Windows Sandbox n'existe pas sur Windows 10 ARM64.", "L'activation échouerait.", "Retirez-la.");
  }
  for (const [id] of Object.entries(config.tweaks)) {
    const tweak = findTweak(id);
    if (tweak.win && !tweak.win.includes(config.windows)) add("info", tweak.section, `« ${tweak.label} » ne concerne pas Windows ${config.windows}.`, "Ce réglage est ignoré.", "Rien à faire.");
    if (tweak.pro && home) add("error", tweak.section, `« ${tweak.label} » n'existe pas dans l'édition Famille.`, "Windows ignorerait ce réglage.", "Choisissez l'édition Professionnel, ou retirez-le.", ["Le retirer", c => { delete c.tweaks[id]; }]);
  }
  if (config.tweaks.rdp && config.accountMode === "auto" && config.accounts.some(item => !item.password)) add("warn", "privacy", "Bureau à distance avec un compte sans mot de passe.", "Windows refuse ces connexions à distance.", "Donnez un mot de passe à chaque compte.");
  if (config.wallpaper === "file" && !config.wallpaperFile) add("error", "look", "Aucune image choisie pour le fond d'écran.", "Le fond de Windows resterait en place.", "Choisissez une image.", ["Garder le fond de Windows", c => { c.wallpaper = ""; }]);

  for (const item of config.software) {
    const known = findSoftware(item.id);
    if (item.file ? /["*?<>|:%\\/]|\.\./.test(item.file) || !/\.(exe|msi)$/i.test(item.file) : !WINGET_ID.test(item.id)) add("error", "software", `« ${item.name} » n'a pas une source valide.`, "Il ne pourrait pas être installé.", item.file ? "Un nom de fichier .exe ou .msi, sans dossier." : "Un identifiant WinGet de la forme Editeur.Logiciel.", ["Le retirer", c => { c.software = c.software.filter(other => other.id !== item.id); }]);
    else if (known?.manual) add("error", "software", `${item.name} ne s'installe pas automatiquement.`, "Son installateur demande des réponses.", "Installez-le à la main.", ["Le retirer", c => { c.software = c.software.filter(other => other.id !== item.id); }]);
    else if (!known && !item.file) add("info", "software", `« ${item.name} » a été ajouté à la main.`, "NetOpsKit n'a pas vérifié son identifiant.", `Vérifiez-le avec « winget show --id ${item.id} ».`);
    if (item.file && !/\.msi$/i.test(item.file) && !item.args) add("warn", "software", `« ${item.name} » n'a pas d'argument silencieux.`, "Son installateur peut ouvrir une fenêtre et attendre.", "Cherchez l'argument dans la documentation de l'éditeur.");
  }
  if (config.software.some(item => !item.file)) add("info", "software", "Les logiciels sont téléchargés à la première connexion.", "Sans Internet, ils ne seront pas installés.", "Prévoyez une connexion pendant la préparation du PC.");
  if (config.accountMode !== "auto" && (config.software.length || config.features.length || config.scripts.some(item => item.enabled && item.phase === "firstlogon"))) add("tip", "accounts", "Les installations attendront la première connexion.", "Une personne devra d'abord créer le compte.", "Créez les comptes automatiquement pour ne rien avoir à faire.");

  config.scripts.forEach((item, index) => {
    if (!item.enabled) return;
    const say = (level, text, effect, fix, repair) => add(level, "scripts", `Script « ${item.name} » : ${text}`, effect, fix, repair), code = item.content;
    if (!code.trim()) return say("error", "il est vide.", "Il ne ferait rien.", "Écrivez son contenu, ou retirez-le.", ["Le retirer", c => { c.scripts.splice(index, 1); }]);
    if (item.phase === "pe" && code.split(/\r?\n/).some(line => line.length > 190)) say("error", "une ligne est trop longue pour Windows PE.", "Windows refuserait le fichier.", "Coupez les lignes à 190 caractères.");
    if (item.phase === "pe" && /[^\x00-\x7e]/.test(code)) say("warn", "il contient des accents.", "Windows PE peut mal les lire.", "Écrivez-le sans accents.");
    if (item.type === "reg" && !/^\ufeff?\s*(Windows Registry Editor Version 5\.00|REGEDIT4)/.test(code)) say("error", "ce n'est pas un fichier .reg.", "Windows refuserait de l'importer.", "La première ligne doit être « Windows Registry Editor Version 5.00 ».", ["Ajouter la première ligne", c => { c.scripts[index].content = `Windows Registry Editor Version 5.00\n\n${code}`; }]);
    if (!PHASES[item.phase].winget && /\bwinget(\.exe)?\b/i.test(code)) say("error", "WinGet n'existe pas encore à ce moment.", "La commande échouerait.", "Déplacez le script à la première connexion.", ["Le déplacer", c => { c.scripts[index].phase = "firstlogon"; }]);
    if (["system", "defaultuser"].includes(item.phase) && /HKCU:|HKEY_CURRENT_USER|\bHKCU\\/i.test(code)) say("warn", "HKCU y désigne le compte Système.", "Le réglage n'atteindrait aucun utilisateur.", "Exécutez-le à la première connexion de chaque compte.", ["Le déplacer", c => { c.scripts[index].phase = "useronce"; }]);
    if (["pe", "system", "defaultuser"].includes(item.phase) && /\b(pause|Read-Host|choice(\.exe)?)\b/i.test(code)) say("warn", "il attend une réponse.", "L'installation resterait bloquée.", "Retirez cette attente.");
    if (/\b(diskpart|Clear-Disk|Format-Volume|Initialize-Disk)\b|\bformat(\.com)?\s+[a-z]:/i.test(code)) say("warn", "il peut effacer un disque.", "NetOpsKit ne vérifie pas ce qu'il fait.", "Relisez-le et essayez-le dans une VM.");
    if (/DisableAntiSpyware|DisableRealtimeMonitoring|EnableLUA|SmartScreenEnabled|advfirewall set \w+ state off/i.test(code)) say("warn", "il touche à une protection de Windows.", "Le PC serait plus exposé.", "Retirez cette partie si elle n'est pas indispensable.");
    if (/password|passwd|mot de passe|-AsPlainText|api[_-]?key|token/i.test(code)) say("warn", "il semble contenir un secret.", "Le texte des scripts est enregistré et exporté tel quel, sans masquage.", "Retirez le secret du script.");
  });
  if (config.preserved.some(item => item.lost)) add("error", "summary", "Un secret du fichier importé n'a pas été enregistré.", "Les mots de passe et les commandes qui en contiennent sont vidés à l'enregistrement : un compte pourrait être créé sans protection.", "Importez de nouveau le fichier d'origine, ou retirez ces éléments.", ["Les retirer", c => { c.preserved = c.preserved.filter(item => !item.lost); }]);
  if (config.preserved.length) add("info", "summary", `${config.preserved.length} élément${config.preserved.length > 1 ? "s repris" : " repris"} du fichier importé sans contrôle.`, "NetOpsKit les recopie sans les comprendre.", "Relisez-les dans l'aperçu.", ["Les retirer", c => { c.preserved = []; }]);
  const secrets = secretsIn(config);
  if (secrets.length) add("warn", "summary", `Le fichier contiendra ${secrets.join(", ")}.`, "Toute personne qui a la clé USB peut les lire, même encodés.", "Gardez le fichier en lieu sûr et changez ces mots de passe après l'installation.");
  add("tip", "summary", "Essayez ce fichier dans une machine virtuelle.", "Ni le schéma ni NetOpsKit ne remplacent une vraie installation.", "Le guide du pack ZIP explique comment faire.");
  if (!found.some(item => item.level === "error")) try { build(config); } catch (error) { add("error", "summary", "Le fichier ne peut pas être généré.", error.message, "Corrigez le réglage en cause."); }
  const order = Object.keys(LEVELS);
  return found.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}
export const blocking = problems => problems.filter(item => item.level === "error");

// Repère les commandes courantes, pas une commande cachée ou composée
const WIPES = /\b(diskpart|Clear-Disk|Format-Volume|Initialize-Disk|Remove-Partition)\b|\bformat(\.com)?\s+(\/\S+\s+)*[a-z]:/i;
const texts = node => typeof node === "string" ? [node] : node.c.flatMap(texts);
/** Ce que l'export doit faire confirmer, ou une liste vide */
export const destructive = config => [
  config.diskMode === "auto" && `Le disque ${config.diskId} sera entièrement effacé, puis partitionné : ${layout(config).map(item => item.label).join(", ")}.`,
  config.diskMode === "auto" && !config.diskGuard && "Le garde-fou est désactivé : un disque contenant déjà des données sera effacé aussi.",
  config.preserved.some(item => item.node.n === "DiskConfiguration") && "Le fichier importé contient ses propres instructions de partitionnement.",
  ...config.scripts.filter(item => item.enabled && WIPES.test(item.content)).map(item => `Le script « ${item.name} » peut effacer un disque.`),
  config.preserved.some(item => texts(item.node).some(text => WIPES.test(text))) && "Une commande du fichier importé peut effacer un disque.",
].filter(Boolean);
