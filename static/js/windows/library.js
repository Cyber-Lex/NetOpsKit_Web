// Scripts prêts à l'emploi. Les scripts à base de blocs s'ouvrent dans le générateur ; les autres sont du PowerShell à paramètres
import { fromSoftware, newBlock, newScript, psq, toPowerShell } from "./scripts.js";
import { PACKS, entries } from "./software.js";

export const LIBRARY_CATEGORIES = ["Installations", "Composants Microsoft", "Préférences Windows", "Explorateur et dossiers", "Environnement et développement", "Contrôles et journaux"];
const MINE = "NetOpsKit", WINGET = "Internet et WinGet (Windows 10 1809 ou plus récent)";
const blocks = (id, name, text, category, list, extra = {}) => ({ id, name, text, category, language: "PowerShell", win: "Windows 10 et 11", rights: "Administrateur", phase: "firstlogon", needs: "Aucun", source: MINE, warning: "", ...extra, blocks: list });
const code = (id, name, text, category, params, write, extra = {}) => ({ id, name, text, category, language: "PowerShell", win: "Windows 10 et 11", rights: "Administrateur", phase: "firstlogon", needs: "Aucun", source: MINE, warning: "", params, ...extra, write });
const prefs = (...ids) => () => ids.map(([tweak, value = ""]) => newBlock("pref", { tweak, value }));
const install = ids => () => fromSoftware(entries(ids), true);
const text = (key, label, value) => ({ key, label, default: value });

export const LIBRARY = [
  ...PACKS.map(pack => blocks(`pack-${pack.name}`, `Installer : ${pack.name}`, `${pack.text} : ${pack.software.map(item => item.name).join(", ")}.`, "Installations", () => fromSoftware(pack.software, true), { needs: WINGET })),
  code("upgrade", "Mettre à jour tous les logiciels", "Met à jour ce que WinGet reconnaît sur ce PC.", "Installations", [], () => "winget.exe upgrade --all --source winget --accept-package-agreements --accept-source-agreements --disable-interactivity --silent\nif ($LASTEXITCODE -notin 0, -1978335189) { Write-Warning \"WinGet a renvoyé le code $LASTEXITCODE.\" }", { needs: WINGET, warning: "Ferme parfois les logiciels ouverts pendant leur mise à jour." }),
  blocks("vcredist", "Composants Visual C++", "Bibliothèques demandées par beaucoup de logiciels et de jeux, en 64 et 32 bits.", "Composants Microsoft", install(["Microsoft.VCRedist.2015+.x64", "Microsoft.VCRedist.2015+.x86"]), { needs: WINGET }),
  code("netfx3", "Activer .NET Framework 3.5", "Pour les anciens logiciels. Utilise le support d'installation s'il est branché.", "Composants Microsoft", [], () => "$source = [IO.DriveInfo]::GetDrives().Name | ForEach-Object { $_ + 'sources\\sxs' } | Where-Object { Test-Path $_ } | Select-Object -First 1\n$options = if ($source) { @{ Source = $source } } else { @{} }\nEnable-WindowsOptionalFeature -Online -FeatureName 'NetFx3' -All -NoRestart @options", { needs: "Support d'installation ou Internet" }),
  code("openssh", "Installer le serveur OpenSSH", "Ajoute le serveur, le démarre avec Windows et vérifie la règle du pare-feu.", "Composants Microsoft", [], () => "$ErrorActionPreference = 'Stop'\nGet-WindowsCapability -Online -Name 'OpenSSH.Server*' | Where-Object State -NE 'Installed' | Add-WindowsCapability -Online\nSet-Service -Name sshd -StartupType Automatic\nStart-Service -Name sshd\nGet-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' | Select-Object DisplayName, Enabled, Profile", { needs: "Internet", source: "NetOpsKit, d'après la documentation de Microsoft", warning: "Ouvre un accès à distance : tous les comptes doivent avoir un mot de passe solide." }),
  blocks("calm", "Windows sans suggestions", "Coupe les suggestions, l'identifiant de publicité et les expériences personnalisées.", "Préférences Windows", prefs(["noSuggestions"], ["noAdId"], ["noTailored"])),
  blocks("dark", "Mode sombre", "Passe Windows et les applications en sombre pour le compte actuel.", "Préférences Windows", prefs(["theme", "dark"]), { rights: "Utilisateur", phase: "useronce", warning: "L'Explorateur redémarre : ses fenêtres se ferment." }),
  blocks("workstation", "PC toujours disponible", "Écran et veille jamais coupés sur secteur, démarrage rapide désactivé.", "Préférences Windows", prefs(["screenOff", "0"], ["sleep", "0"], ["noFastStartup"]), { phase: "system", warning: "Consomme plus d'énergie : à réserver aux PC fixes et aux VM." }),
  blocks("explorer", "Explorateur plus clair", "Affiche les extensions et les fichiers cachés, ouvre sur Ce PC.", "Explorateur et dossiers", prefs(["showExtensions"], ["hiddenFiles", "hidden"], ["launchPC"]), { rights: "Utilisateur", phase: "useronce" }),
  code("folders", "Créer une arborescence", "Crée plusieurs dossiers d'un coup. Un dossier déjà présent est laissé tel quel.", "Explorateur et dossiers", [text("root", "Dossier principal", "C:\\Entreprise"), text("names", "Sous-dossiers, séparés par des virgules", "Commun, Modèles, Archives")], p => `$root = ${psq(p.root)}\n${psq(p.names)} -split ',' | ForEach-Object { New-Item -ItemType Directory -Force -Path (Join-Path $root $_.Trim()) }`),
  code("shortcut", "Raccourci vers un site", "Place un lien sur le Bureau de tous les comptes.", "Explorateur et dossiers", [text("name", "Nom", "Intranet"), text("url", "Adresse", "https://intranet.exemple.fr")], p => `$folder = [Environment]::GetFolderPath('CommonDesktopDirectory')\n$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $folder (${psq(p.name)} + '.url')))\n$shortcut.TargetPath = ${psq(p.url)}\n$shortcut.Save()`),
  code("drive", "Connecter un lecteur réseau", "Relie une lettre à un partage pour le compte actuel, avec sa propre session Windows.", "Explorateur et dossiers", [text("letter", "Lettre", "P"), text("share", "Partage", "\\\\serveur\\commun")], p => `$letter = ${psq(p.letter)}.Trim(':')\nif (Get-PSDrive -Name $letter -ErrorAction SilentlyContinue) { throw "La lettre $letter est déjà prise." }\nNew-SmbMapping -LocalPath "\${letter}:" -RemotePath ${psq(p.share)} -Persistent $true`, { rights: "Utilisateur", phase: "useronce", needs: "Accès au partage", warning: "N'écrivez pas de mot de passe dans ce script." }),
  blocks("devtools", "Outils de développement", "Git, Visual Studio Code, PowerShell 7 et Windows Terminal.", "Environnement et développement", install(["Git.Git", "Microsoft.VisualStudioCode", "Microsoft.PowerShell", "Microsoft.WindowsTerminal"]), { needs: WINGET }),
  code("path", "Ajouter un dossier au Path", "Complète le Path de la machine sans toucher au reste, et sans doublon.", "Environnement et développement", [text("folder", "Dossier", "C:\\Outils")], p => `$folder = ${psq(p.folder)}\n$key = Get-Item -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'\n# Sans développer les variables : %SystemRoot% doit rester écrit ainsi\n$path = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')\nif ($path -split ';' -contains $folder) { 'Déjà présent.'; return }\nSet-ItemProperty -LiteralPath $key.PSPath -Name 'Path' -Type ExpandString -Value ($path.TrimEnd(';') + ';' + $folder)\n'Ajouté : visible dans les fenêtres ouvertes après la prochaine connexion.'`),
  code("gitconfig", "Configurer Git", "Nom, adresse et branche par défaut du compte actuel.", "Environnement et développement", [text("name", "Nom", "Prénom Nom"), text("email", "Adresse", "nom@exemple.fr")], p => `git.exe config --global user.name ${psq(p.name)}\ngit.exe config --global user.email ${psq(p.email)}\ngit.exe config --global init.defaultBranch main\ngit.exe config --global --list`, { rights: "Utilisateur", phase: "useronce", needs: "Git installé" }),
  code("wsl", "Installer WSL", "Installe WSL sans distribution. Ajoutez-en une ensuite avec « wsl --install -d Debian ».", "Environnement et développement", [], () => "wsl.exe --install --no-distribution\n'Redémarrez le PC pour terminer.'", { win: "Windows 10 2004 et plus, Windows 11", needs: "Internet et virtualisation activée", source: "NetOpsKit, d'après la documentation de Microsoft" }),
  code("prerequisites", "Vérifier un PC avant déploiement", "Version, espace libre, réseau, WinGet, TPM et redémarrage en attente. Ne modifie rien.", "Contrôles et journaux", [text("free", "Espace libre voulu, en Go", "30")], p => `$free = ${Math.max(1, parseInt(p.free, 10) || 30)}
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$tpm = try { (Get-Tpm).TpmReady } catch { $false }
$network = try { [bool][Net.Dns]::GetHostEntry('cdn.winget.microsoft.com') } catch { $false }
[pscustomobject]@{
  'Windows 1809 ou plus' = [Environment]::OSVersion.Version.Build -ge 17763
  "Au moins $free Go libres" = $disk.FreeSpace / 1GB -ge $free
  'Internet' = $network
  'WinGet' = [bool](Get-Command winget.exe -ErrorAction SilentlyContinue)
  'TPM prêt' = $tpm
  'Aucun redémarrage en attente' = -not (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending')
} | Format-List`),
  code("inventory", "Liste des logiciels installés", "Enregistre les logiciels et leur version dans un fichier CSV.", "Contrôles et journaux", [text("file", "Fichier", "%PUBLIC%\\Documents\\logiciels.csv")], p => `$file = [Environment]::ExpandEnvironmentVariables(${psq(p.file)})
$keys = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue | Where-Object DisplayName | Sort-Object DisplayName |
  Select-Object DisplayName, DisplayVersion, Publisher, InstallDate | Export-Csv -LiteralPath $file -NoTypeInformation -Encoding UTF8 -Delimiter ';'
"Enregistré dans $file"`, { rights: "Utilisateur" }),
  code("logs", "Rassembler les journaux d'installation", "Copie les journaux de Windows Setup et de NetOpsKit dans une archive pour comprendre un échec.", "Contrôles et journaux", [text("file", "Archive", "%PUBLIC%\\Documents\\journaux-installation.zip")], p => `$file = [Environment]::ExpandEnvironmentVariables(${psq(p.file)})
$folder = Join-Path $env:TEMP ('journaux-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $folder | Out-Null
# Seulement les journaux : unattend.xml peut contenir des mots de passe
Copy-Item -Path "$env:windir\\Panther\\*.log", "$env:windir\\Panther\\UnattendGC\\*.log", "$env:windir\\Setup\\Scripts\\*.log" -Destination $folder -Force -ErrorAction SilentlyContinue
Compress-Archive -Path "$folder\\*" -DestinationPath $file -Force
Remove-Item -LiteralPath $folder -Recurse -Force
"Enregistré dans $file"`, { warning: "Les journaux contiennent des noms de comptes et de fichiers : relisez-les avant de les partager." }),
];
export const defaultsOf = item => Object.fromEntries((item.params || []).map(p => [p.key, p.default]));
/** Script du générateur correspondant : ses blocs, ou un bloc PowerShell */
export const toScript = (item, params = defaultsOf(item)) => { const script = newScript({ name: item.name.slice(0, 100), description: item.text, blocks: item.blocks ? item.blocks() : [newBlock("ps", { code: item.write(params) })] }); script.options.admin = item.rights === "Administrateur"; return script; };
export const textOf = (item, params) => toPowerShell(toScript(item, params));
