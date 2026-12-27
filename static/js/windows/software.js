// Logiciels installables : identifiants vérifiés dans l'index officiel de WinGet le 27/12/2026
// [identifiant, nom, éditeur, description, portée] ; portée « user » : pour le seul compte qui installe ; « both » : au choix ; « noadmin » : refuse les droits administrateur ; vide : toute la machine
const LIST = {
  Navigateurs: [
    ["Google.Chrome", "Google Chrome", "Google", "Navigateur de Google"],
    ["Mozilla.Firefox.fr", "Mozilla Firefox (français)", "Mozilla", "Navigateur libre, interface en français"],
    ["Mozilla.Firefox", "Mozilla Firefox (anglais)", "Mozilla", "Navigateur libre, interface en anglais"],
    ["Brave.Brave", "Brave", "Brave Software", "Navigateur qui bloque publicités et traceurs", "both"],
    ["Microsoft.Edge", "Microsoft Edge", "Microsoft", "Déjà présent dans Windows ; le met à jour"],
    ["Opera.Opera", "Opera", "Opera Software", "Navigateur avec messageries intégrées", "both"],
    ["Vivaldi.Vivaldi", "Vivaldi", "Vivaldi Technologies", "Navigateur très personnalisable", "both"],
  ],
  Utilitaires: [
    ["7zip.7zip", "7-Zip", "Igor Pavlov", "Archives ZIP, 7z, RAR et autres"],
    ["RARLab.WinRAR", "WinRAR", "win.rar GmbH", "Archives RAR et ZIP, version d'essai"],
    ["Microsoft.PowerToys", "PowerToys", "Microsoft", "Outils pour utilisateurs avancés", "both"],
    ["voidtools.Everything", "Everything", "voidtools", "Recherche de fichiers instantanée"],
    ["Notepad++.Notepad++", "Notepad++", "Notepad++ Team", "Éditeur de texte et de code"],
    ["Rufus.Rufus", "Rufus", "Pete Batard", "Crée des clés USB amorçables"],
    ["ShareX.ShareX", "ShareX", "ShareX Team", "Captures d'écran et enregistrements", "both"],
    ["SumatraPDF.SumatraPDF", "Sumatra PDF", "Krzysztof Kowalczyk", "Lecteur PDF léger", "both"],
    ["KeePassXCTeam.KeePassXC", "KeePassXC", "KeePassXC Team", "Coffre de mots de passe local"],
    ["Bitwarden.Bitwarden", "Bitwarden", "Bitwarden", "Coffre de mots de passe synchronisé", "both"],
  ],
  Multimédia: [
    ["VideoLAN.VLC", "VLC", "VideoLAN", "Lit la plupart des formats audio et vidéo"],
    ["OBSProject.OBSStudio", "OBS Studio", "OBS Project", "Enregistrement et diffusion en direct"],
    ["Spotify.Spotify", "Spotify", "Spotify", "Musique en ligne", "noadmin"],
    ["Audacity.Audacity", "Audacity", "Audacity", "Enregistrement et montage audio"],
    ["HandBrake.HandBrake", "HandBrake", "HandBrake Team", "Conversion de vidéos"],
    ["GIMP.GIMP.3", "GIMP", "GIMP Team", "Retouche d'images", "both"],
    ["Inkscape.Inkscape", "Inkscape", "Inkscape", "Dessin vectoriel"],
  ],
  Communication: [
    ["Discord.Discord", "Discord", "Discord", "Discussion vocale et écrite", "user"],
    ["Microsoft.Teams", "Microsoft Teams", "Microsoft", "Réunions et messagerie"],
    ["Zoom.Zoom", "Zoom Workplace", "Zoom", "Réunions vidéo"],
    ["SlackTechnologies.Slack", "Slack", "Slack Technologies", "Messagerie d'équipe", "user"],
    ["Telegram.TelegramDesktop", "Telegram", "Telegram", "Messagerie", "user"],
    ["OpenWhisperSystems.Signal", "Signal", "Signal Messenger", "Messagerie chiffrée", "user"],
    ["Mozilla.Thunderbird.fr", "Thunderbird (français)", "Mozilla", "Courrier et agenda"],
  ],
  Développement: [
    ["Microsoft.VisualStudioCode", "Visual Studio Code", "Microsoft", "Éditeur de code", "both"],
    ["Git.Git", "Git", "Git Community", "Gestion de versions", "both"],
    ["OpenJS.NodeJS.LTS", "Node.js LTS", "OpenJS Foundation", "JavaScript hors du navigateur"],
    ["Python.Python.3.14", "Python 3.14", "Python Software Foundation", "Langage Python", "both"],
    ["Docker.DockerDesktop", "Docker Desktop", "Docker", "Conteneurs ; demande WSL 2 ou Hyper-V"],
    ["Microsoft.WindowsTerminal", "Windows Terminal", "Microsoft", "Terminal à onglets, déjà présent dans Windows 11", "user"],
    ["Microsoft.PowerShell", "PowerShell 7", "Microsoft", "Version moderne de PowerShell"],
    ["GitHub.GitHubDesktop", "GitHub Desktop", "GitHub", "Git avec une interface graphique", "both"],
    ["GitHub.cli", "GitHub CLI", "GitHub", "GitHub en ligne de commande"],
  ],
  Bureautique: [
    ["TheDocumentFoundation.LibreOffice", "LibreOffice", "The Document Foundation", "Suite bureautique libre"],
    ["Adobe.Acrobat.Reader.64-bit", "Adobe Acrobat Reader", "Adobe", "Lecteur PDF"],
    ["ONLYOFFICE.DesktopEditors", "ONLYOFFICE", "Ascensio System", "Suite bureautique, formats Microsoft Office"],
    ["Notion.Notion", "Notion", "Notion Labs", "Notes et bases de données partagées", "user"],
    ["Obsidian.Obsidian", "Obsidian", "Obsidian", "Notes en Markdown", "both"],
  ],
  Gaming: [
    ["Valve.Steam", "Steam", "Valve", "Boutique et bibliothèque de jeux"],
    ["EpicGames.EpicGamesLauncher", "Epic Games Launcher", "Epic Games", "Boutique et bibliothèque de jeux"],
    ["GOG.Galaxy", "GOG Galaxy", "GOG.com", "Boutique de jeux sans DRM"],
  ],
  "Réseau et dépannage": [
    ["PuTTY.PuTTY", "PuTTY", "Simon Tatham", "Client SSH et série"],
    ["WinSCP.WinSCP", "WinSCP", "Martin Prikryl", "Transferts SFTP et SCP", "both"],
    ["WiresharkFoundation.Wireshark", "Wireshark", "Wireshark Foundation", "Analyse réseau ; la capture demande d'installer Npcap à la main"],
    ["Famatech.AdvancedIPScanner", "Advanced IP Scanner", "Famatech", "Découverte des postes d'un réseau"],
    ["WireGuard.WireGuard", "WireGuard", "WireGuard", "Client VPN"],
    ["OpenVPNTechnologies.OpenVPNConnect", "OpenVPN Connect", "OpenVPN", "Client VPN"],
    ["TeamViewer.TeamViewer", "TeamViewer", "TeamViewer", "Prise en main à distance"],
    ["AnyDesk.AnyDesk", "AnyDesk", "AnyDesk", "Prise en main à distance"],
    ["Microsoft.Sysinternals.Suite", "Sysinternals", "Microsoft", "Outils de diagnostic de Windows"],
    ["CPUID.CPU-Z", "CPU-Z", "CPUID", "Détail du processeur et de la mémoire"],
    ["CrystalDewWorld.CrystalDiskInfo", "CrystalDiskInfo", "Crystal Dew World", "État de santé des disques"],
    ["Oracle.VirtualBox", "VirtualBox", "Oracle", "Machines virtuelles"],
  ],
  "Composants et runtimes": [
    ["Microsoft.VCRedist.2015+.x64", "Visual C++ (x64)", "Microsoft", "Bibliothèques demandées par beaucoup de logiciels"],
    ["Microsoft.VCRedist.2015+.x86", "Visual C++ (x86)", "Microsoft", "La même chose pour les logiciels 32 bits"],
    ["Microsoft.DotNet.Runtime.10", ".NET Runtime 10", "Microsoft", "Applications .NET en console"],
    ["Microsoft.DotNet.DesktopRuntime.10", ".NET Desktop Runtime 10", "Microsoft", "Applications .NET avec fenêtres"],
    ["Microsoft.DotNet.DesktopRuntime.8", ".NET Desktop Runtime 8", "Microsoft", "Version précédente, encore courante"],
    ["EclipseAdoptium.Temurin.21.JRE", "Java 21 (Temurin JRE)", "Eclipse Adoptium", "Exécute les applications Java"],
    ["EclipseAdoptium.Temurin.25.JRE", "Java 25 (Temurin JRE)", "Eclipse Adoptium", "Exécute les applications Java récentes"],
  ],
};
export const SOFTWARE = [
  ...Object.entries(LIST).flatMap(([category, items]) => items.map(([id, name, publisher, text, scope = ""]) => ({ id, name, publisher, text, scope, category }))),
  // Son manifeste exige de choisir un dossier d'installation : pas d'installation silencieuse fiable
  { id: "Blizzard.BattleNet", name: "Battle.net", publisher: "Blizzard", text: "Boutique et bibliothèque de jeux", scope: "", category: "Gaming", manual: "Son installateur demande un dossier et une confirmation : à installer à la main." },
];
export const CATEGORIES = Object.keys(LIST);
export const findSoftware = id => SOFTWARE.find(item => item.id === id);
// Entrée enregistrée dans une configuration ou un pack
export const entry = ({ id, name, file, args }) => file ? { id, name, file, args: args || "" } : { id, name };
export const entries = ids => ids.map(id => entry(findSoftware(id)));
export const WINGET_ID = /^[A-Za-z0-9][\w+-]*(\.[\w+-]+)+$/;

export const PACKS = [
  ["PC personnel", "Navigation, courrier, musique et vidéo", ["Mozilla.Firefox.fr", "7zip.7zip", "VideoLAN.VLC", "TheDocumentFoundation.LibreOffice", "Mozilla.Thunderbird.fr"]],
  ["PC bureautique", "Documents, PDF et réunions", ["Google.Chrome", "7zip.7zip", "Adobe.Acrobat.Reader.64-bit", "TheDocumentFoundation.LibreOffice", "Microsoft.Teams", "Zoom.Zoom"]],
  ["PC gaming", "Boutiques de jeux et composants", ["Valve.Steam", "EpicGames.EpicGamesLauncher", "GOG.Galaxy", "Discord.Discord", "Microsoft.VCRedist.2015+.x64", "Microsoft.VCRedist.2015+.x86"]],
  ["PC développeur", "Éditeur, Git, langages et conteneurs", ["Microsoft.VisualStudioCode", "Git.Git", "Microsoft.PowerShell", "OpenJS.NodeJS.LTS", "Python.Python.3.14", "Docker.DockerDesktop", "7zip.7zip"]],
  ["PC technicien", "Réseau, diagnostic et clés USB", ["PuTTY.PuTTY", "WinSCP.WinSCP", "WiresharkFoundation.Wireshark", "Notepad++.Notepad++", "Microsoft.Sysinternals.Suite", "Rufus.Rufus", "CrystalDewWorld.CrystalDiskInfo", "7zip.7zip"]],
  ["PC multimédia", "Image, son et vidéo", ["VideoLAN.VLC", "OBSProject.OBSStudio", "Audacity.Audacity", "HandBrake.HandBrake", "GIMP.GIMP.3", "Inkscape.Inkscape"]],
  ["PC minimaliste", "Le strict nécessaire", ["Mozilla.Firefox.fr", "7zip.7zip"]],
].map(([name, text, ids]) => ({ name, text, software: entries(ids) }));
