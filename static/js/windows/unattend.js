// Moteur du fichier de réponses : configuration -> arbre XML -> texte. Aucun accès à la page
// Techniques d'extraction, de renommage et d'apparence adaptées de unattend-generator, © Christoph Schneegans, licence MIT
import { APPS, EDITIONS, FEATURES, PHASES, TWEAKS, tweakCommands } from "./catalog.js";
import { localeOf, withoutSecrets } from "./model.js";
import { fromSoftware, newScript, psq, toPowerShell } from "./scripts.js";
import { findSoftware } from "./software.js";

export const NS = "urn:schemas-microsoft-com:unattend", WCM = "http://schemas.microsoft.com/WMIConfig/2002/State";
export const EXTENSIONS = "https://github.com/Cyber-Lex/NetOpsKit_Web/unattend";
export const PASSES = ["offlineServicing", "windowsPE", "generalize", "specialize", "auditSystem", "auditUser", "oobeSystem"];
const FOLDER = "C:\\Windows\\Setup\\Scripts", ADD = { "wcm:action": "add" };
const SETUP = "Microsoft-Windows-Setup", SHELL = "Microsoft-Windows-Shell-Setup", DEPLOY = "Microsoft-Windows-Deployment";

/** Nœud de l'arbre : n nom, a attributs, c enfants (nœuds ou textes) */
export const el = (n, ...c) => ({ n, a: {}, c: c.flat().filter(child => child !== null && child !== undefined && child !== false).map(child => typeof child === "object" ? child : `${child}`) });
const add = (n, ...c) => ({ ...el(n, ...c), a: { ...ADD } });
const numbered = (n, value, key) => ({ ...el(n, value), a: { ...ADD, "wcm:keyValue": `${key}` } });

// Windows Setup ne lit sûrement que l'ASCII : le reste passe en références numériques. Les caractères interdits en XML sont retirés
const escape = (text, attribute) => [...text].map(c => {
  const code = c.codePointAt(0);
  if (code < 32 && c !== "\n" && c !== "\t" || code >= 0xd800 && code <= 0xdfff || code === 0xfffe || code === 0xffff) return "";
  if (attribute && (c === '"' || code < 32) || code > 126) return `&#x${code.toString(16).toUpperCase()};`;
  return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] || c;
}).join("");
export function render(node, depth = 0) {
  const tabs = "\t".repeat(depth), attributes = Object.entries(node.a).map(([key, value]) => ` ${key}="${escape(value, true)}"`).join("");
  if (!node.c.length) return `${tabs}<${node.n}${attributes}></${node.n}>\n`;
  const inside = node.c.every(child => typeof child === "string") ? escape(node.c.join("")) : `\n${node.c.map(child => typeof child === "string" ? "" : render(child, depth + 1)).join("")}${tabs}`;
  return `${tabs}<${node.n}${attributes}>${inside}</${node.n}>\n`;
}
export const toXml = tree => `<?xml version="1.0" encoding="utf-8"?>\n${render(tree)}`.replaceAll("\n", "\r\n");

const ascii = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "_");
export const volumeLabel = text => ascii(text).replace(/["^&|<>%]/g, "").trim() || "Donnees";

/** Partitions créées, dans l'ordre du disque : tailles en Mo, null pour « le reste » */
export function layout(config) {
  const gpt = config.layout === "gpt", windows = config.windowsSize ? config.windowsSize * 1024 : null;
  return [
    { kind: "system", label: gpt ? "Système (EFI)" : "Système", size: config.efiSize }, gpt && { kind: "msr", label: "Réservée (MSR)", size: 16 }, { kind: "windows", label: "Windows", size: windows, letter: "C" },
    config.recovery && { kind: "recovery", label: "Récupération", size: config.recoverySize }, ...config.partitions.map(item => ({ kind: "data", label: item.label || "Données", size: item.size ? item.size * 1024 : null, letter: item.letter })),
  ].filter(Boolean).map((item, index) => ({ ...item, number: index + 1 }));
}
export function diskpart(config) {
  const gpt = config.layout === "gpt", parts = layout(config), after = parts.filter(item => ["recovery", "data"].includes(item.kind)).reduce((sum, item) => sum + (item.size || 0), 0);
  const size = item => item.size ? ` size=${item.size}` : "";
  return [`select disk ${config.diskId}`, "clean", `convert ${gpt ? "gpt" : "mbr"}`, ...parts.flatMap(item => ({
    system: () => gpt ? [`create partition efi${size(item)}`, 'format quick fs=fat32 label="System"'] : [`create partition primary${size(item)}`, 'format quick fs=ntfs label="System"', "active"],
    msr: () => [`create partition msr${size(item)}`],
    windows: () => [`create partition primary${size(item)}`, ...(!item.size && after ? [`shrink minimum=${after}`] : []), 'format quick fs=ntfs label="Windows"', "assign letter=W"],
    recovery: () => [`create partition primary${size(item)}`, 'format quick fs=ntfs label="Recovery"', ...(gpt ? ['set id="de94bba4-06d1-4d40-a16a-bfd50179d6ac"', "gpt attributes=0x8000000000000001"] : ["set id=27"])],
    data: () => [`create partition primary${size(item)}`, `format quick fs=ntfs label="${volumeLabel(item.label)}"`],
  })[item.kind]())];
}
// Seul le code 42 autorise l'effacement : une erreur du script de contrôle vaut un refus
function diskCheck(config) {
  const needed = Math.ceil(layout(config).reduce((sum, item) => sum + (item.size || (item.kind === "windows" ? 20480 : 0)), 0) / 1024);
  return ['Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")', "found = False", `For Each disk In wmi.ExecQuery("SELECT * FROM Win32_DiskDrive WHERE Index = ${config.diskId}")`, "found = True", 'WScript.Echo "Disk " & disk.Index & ": " & disk.Model',
    'If disk.InterfaceType = "USB" Then', 'WScript.Echo "This is a USB disk."', "WScript.Quit 1", "End If",
    ...(config.diskGuard ? ["If disk.Partitions > 0 Then", 'WScript.Echo "This disk already contains partitions."', "WScript.Quit 1", "End If"] : []),
    `If disk.Size / 1073741824 < ${needed} Then`, `WScript.Echo "This disk is smaller than ${needed} GB."`, "WScript.Quit 1", "End If", "Next",
    "If found Then WScript.Quit 42", `WScript.Echo "Disk ${config.diskId} was not found."`, "WScript.Quit 1"];
}
const diskCommand = config => ["@echo off", "wpeutil.exe UpdateBootInfo >nul", `reg.exe query HKLM\\System\\CurrentControlSet\\Control /v PEFirmwareType | find.exe "${config.layout === "gpt" ? "0x2" : "0x1"}" >nul`, `if errorlevel 1 echo This PC did not start in ${config.layout === "gpt" ? "UEFI" : "BIOS"} mode.& goto stop`,
  "cscript.exe //nologo //E:vbscript X:\\nok-check.vbs", "if %errorlevel% neq 42 goto stop", "diskpart.exe /s X:\\nok-disk.txt", "if errorlevel 1 goto stop", "exit /b 0", ":stop", "echo Windows Setup was stopped. See the message above.", "pause", "wpeutil.exe shutdown", "exit /b 1"];

const LIMIT = 255;
/** Écrit un fichier ligne par ligne depuis Windows PE, avec des commandes courtes */
export function writeInPE(path, lines) {
  // Dans une ligne de commande, « ^% » empêche le remplacement d'une variable
  const echo = lines.map(line => `echo:${line.replace(/[&^<>|()"%]/g, "^$&")}`), prefix = `cmd.exe /c ">>"${path}" (`, commands = [];
  let current = "";
  for (const item of echo) {
    if (prefix.length + item.length + 2 > LIMIT) throw new Error(`Ligne trop longue pour Windows PE : ${item.slice(5, 60)}…`);
    if (current && prefix.length + current.length + item.length + 3 > LIMIT) { commands.push(`${prefix}${current})"`); current = ""; }
    current += (current ? "&" : "") + item;
  }
  return current ? [...commands, `${prefix}${current})"`] : commands;
}

const powershell = file => `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${FOLDER}\\${file}"`;
const EXTRACT = `param([xml]$Document)
foreach ($file in $Document.GetElementsByTagName('File')) {
  $path = $file.GetAttribute('path')
  $text = $file.InnerText.Trim() -replace '\\r?\\n', "\`r\`n"
  New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
  $encoding = switch ([IO.Path]::GetExtension($path)) {
    { $_ -in '.ps1', '.xml' } { [Text.UTF8Encoding]::new($true) }
    '.reg' { [Text.UnicodeEncoding]::new($false, $true) }
    default { if ($text -match 'chcp 65001') { [Text.UTF8Encoding]::new($false) } else { [Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage) } }
  }
  [IO.File]::WriteAllText($path, $text + "\`r\`n", $encoding)
}`;
const EXTRACT_COMMAND = `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$x=[xml]::new();$x.Load($env:windir+'\\Panther\\unattend.xml');& ([scriptblock]::Create($x.unattend.Extensions.Extract)) $x"`;

/** Script qui enchaîne des étapes [titre, code] : une erreur n'empêche pas les suivantes */
const sequence = (title, log, steps, end = []) => [`# ${title}. Généré par NetOpsKit`, "$ProgressPreference = 'SilentlyContinue'", "$global:RestartNeeded = $false", "$script:number = 0", `Start-Transcript -Path "${log}" -Append | Out-Null`,
  "function Invoke-Step([string]$Name, [scriptblock]$Action) {", "  $script:number++", `  Write-Host "[$script:number/${steps.length}] $Name" -ForegroundColor Yellow`, '  try { & $Action | Out-Host } catch { Write-Warning "$Name : $_" }', "}", "",
  ...steps.flatMap(([name, code]) => [`Invoke-Step ${psq(name)} {`, code, "}"]), "Stop-Transcript | Out-Null", ...end].join("\n");

const FIND_MEDIA = name => `$file = [IO.DriveInfo]::GetDrives().Name | ForEach-Object { $_ + 'Resources\\' + ${psq(name)}; $_ + ${psq(name)} } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1`;
const guest = (test, start, iso) => `$found = $false
foreach ($root in [IO.DriveInfo]::GetDrives().Name) {
  if (${test}) { ${start}; $found = $true; $global:RestartNeeded = $true; break }
}
if (-not $found) { throw 'Image ${iso} absente : branchez-la à la VM pour installer les outils invités.' }`;
const GUESTS = {
  virtualbox: guest('Test-Path "${root}VBoxWindowsAdditions.exe"', 'Start-Process "${root}cert\\VBoxCertUtil.exe" -ArgumentList "add-trusted-publisher ${root}cert\\vbox*.cer --root ${root}cert\\vbox*.cer" -Wait; Start-Process "${root}VBoxWindowsAdditions.exe" -ArgumentList \'/S\' -Wait', "VBoxGuestAdditions.iso"),
  vmware: guest("(Get-Item \"${root}setup.exe\" -ErrorAction SilentlyContinue).VersionInfo.ProductName -eq 'VMware Tools'", "Start-Process \"${root}setup.exe\" -ArgumentList '/s /v \"/qn REBOOT=R\"' -Wait", "windows.iso de VMware"),
  kvm: guest('Test-Path "${root}virtio-win-guest-tools.exe"', "Start-Process \"${root}virtio-win-guest-tools.exe\" -ArgumentList '/passive /norestart' -Wait", "virtio-win.iso"),
  parallels: guest('Test-Path "${root}PTAgent.exe"', "Start-Process \"${root}PTAgent.exe\" -ArgumentList '/install_silent' -Wait", "prl-tools-win.iso"),
};
const NAME_TOKENS = { "{SERIE}": "(Get-CimInstance Win32_BIOS).SerialNumber", "{MAC}": "(Get-CimInstance Win32_NetworkAdapter -Filter 'PhysicalAdapter=TRUE AND MACAddress IS NOT NULL' | Select-Object -First 1).MACAddress", "{HASARD}": "-join ((48..57) + (65..90) | Get-Random -Count 6 | ForEach-Object { [char]$_ })" };
/** Nom calculé sur le PC. Windows réécrit le nom à la fin de l'étape : un processus le repose jusqu'au redémarrage */
function nameStep(pattern) {
  const parts = pattern.split(/(\{(?:SERIE|MAC|HASARD)\})/).filter(Boolean), fixed = parts.filter(part => !NAME_TOKENS[part]).join("").length, tokens = parts.filter(part => NAME_TOKENS[part]).length;
  const room = Math.max(1, Math.floor((15 - fixed) / Math.max(1, tokens)));
  return `function Get-Part([string]$Text) { $Text = $Text -replace '[^A-Za-z0-9]', ''; $Text.Substring([Math]::Max(0, $Text.Length - ${room})) }
$name = (${parts.map(part => NAME_TOKENS[part] ? `(Get-Part (${NAME_TOKENS[part]}))` : psq(part)).join(" + ")}) -replace '[^A-Za-z0-9-]', ''
$name = $name.Substring(0, [Math]::Min(15, $name.Length)).Trim('-')
if (-not $name -or $name -match '^\\d+$') { throw "Nom impossible : '$name'" }
Set-Content -LiteralPath '${FOLDER}\\ComputerName.txt' -Value $name
Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${FOLDER}\\SetComputerName.ps1"' -WindowStyle Hidden
Start-Sleep -Seconds 10
"Nom du PC : $name"`;
}
const SET_NAME = `$name = (Get-Content -LiteralPath '${FOLDER}\\ComputerName.txt' -Raw).Trim()
$control = 'Registry::HKLM\\SYSTEM\\CurrentControlSet'
while ($true) {
  Set-ItemProperty -LiteralPath "$control\\Control\\ComputerName\\ComputerName" -Name 'ComputerName' -Type String -Value $name
  Set-ItemProperty -LiteralPath "$control\\Services\\Tcpip\\Parameters" -Name 'Hostname' -Type String -Value $name
  Set-ItemProperty -LiteralPath "$control\\Services\\Tcpip\\Parameters" -Name 'NV Hostname' -Type String -Value $name
  Start-Sleep -Milliseconds 50
}`;
const hex = text => [...new TextEncoder().encode(text)].map(byte => byte.toString(16).toUpperCase().padStart(2, "0")).join("");
function wifiProfile(config) {
  const open = config.wifiAuth === "open", tree = el("WLANProfile", el("name", config.ssid), el("SSIDConfig", el("SSID", el("hex", hex(config.ssid)), el("name", config.ssid)), config.wifiHidden && el("nonBroadcast", "true")), el("connectionType", "ESS"), el("connectionMode", "auto"),
    el("MSM", el("security", el("authEncryption", el("authentication", config.wifiAuth), el("encryption", open ? "none" : "AES"), el("useOneX", "false"), config.wifiAuth === "WPA3SAE" && { ...el("transitionMode", "true"), a: { xmlns: "http://www.microsoft.com/networking/WLAN/profile/v4" } }), !open && el("sharedKey", el("keyType", "passPhrase"), el("protected", "false"), el("keyMaterial", config.wifiPassword)))));
  tree.a.xmlns = "http://www.microsoft.com/networking/WLAN/profile/v1";
  return render(tree);
}
const WIFI_STEP = `$limit = (Get-Date).AddMinutes(1)
while ((Get-Service WlanSvc -ErrorAction SilentlyContinue).Status -ne 'Running') {
  if ((Get-Date) -gt $limit) { throw 'Le service Wi-Fi ne démarre pas.' }
  Start-Service WlanSvc -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
netsh.exe wlan add profile filename="${FOLDER}\\Wifi.xml" user=all`;
const removal = (kind, ids) => {
  const list = `$names = @(${ids.map(psq).join(", ")})`;
  if (kind === "p") return `${list}\nGet-AppxProvisionedPackage -Online | Where-Object DisplayName -In $names | ForEach-Object { $_.DisplayName; $_ | Remove-AppxProvisionedPackage -AllUsers -Online | Out-Null }`;
  if (kind === "c") return `${list}\nGet-WindowsCapability -Online | Where-Object { $_.State -notin 'NotPresent', 'Removed' -and ($_.Name -split '~')[0] -in $names } | ForEach-Object { $_.Name; $_ | Remove-WindowsCapability -Online | Out-Null }`;
  return `${list}\nGet-WindowsOptionalFeature -Online | Where-Object { $_.State -notin 'Disabled', 'DisabledWithPayloadRemoved' -and $_.FeatureName -in $names } | ForEach-Object { $_.FeatureName; $_ | Disable-WindowsOptionalFeature -Online -Remove -NoRestart | Out-Null }`;
};
const featureStep = item => item.kind === "c"
  ? `Get-WindowsCapability -Online -Name '${item.id}*' | Where-Object State -NE 'Installed' | ForEach-Object { if (($_ | Add-WindowsCapability -Online -ErrorAction Stop).RestartNeeded) { $global:RestartNeeded = $true } }`
  : `${item.id === "NetFx3" ? "$source = [IO.DriveInfo]::GetDrives().Name | ForEach-Object { $_ + 'sources\\sxs' } | Where-Object { Test-Path $_ } | Select-Object -First 1\n$options = if ($source) { @{ Source = $source } } else { @{} }" : "$options = @{}"}
if ((Enable-WindowsOptionalFeature -Online -FeatureName '${item.id}' -All -NoRestart -ErrorAction Stop @options).RestartNeeded) { $global:RestartNeeded = $true }`;
const accentStep = color => `$color = 0xff${[5, 3, 1].map(at => color.slice(at, at + 2)).join("")}
$value = [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]"$color"), 0)
$accent = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent'
if (-not (Test-Path $accent)) { New-Item -Path $accent -Force | Out-Null }
Set-ItemProperty -Path $accent -Name 'StartColorMenu' -Value $value -Type DWord
Set-ItemProperty -Path $accent -Name 'AccentColorMenu' -Value $value -Type DWord
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\DWM' -Name 'AccentColor' -Value $value -Type DWord
$palette = (Get-ItemProperty -Path $accent).AccentPalette
if ($palette) {
  $palette[20], $palette[21], $palette[22] = ${[1, 3, 5].map(at => `0x${color.slice(at, at + 2)}`).join(", ")}
  Set-ItemProperty -Path $accent -Name 'AccentPalette' -Value $palette -Type Binary
}`;
const wallpaperStep = (image, color) => `Add-Type -Namespace NetOpsKit -Name Wallpaper -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool SystemParametersInfo(uint action, uint param, string value, uint flags); [DllImport("user32.dll")] public static extern bool SetSysColors(int count, int[] elements, int[] values);'
$image = ${psq(image)}
${image ? "if (-not (Test-Path -LiteralPath $image)) { throw \"Image absente : $image\" }\n" : ""}Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name 'WallPaper' -Value $image
${color ? `Set-ItemProperty -Path 'HKCU:\\Control Panel\\Colors' -Name 'Background' -Value '${[1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16)).join(" ")}'
[NetOpsKit.Wallpaper]::SetSysColors(1, @(1), @(0x${[5, 3, 1].map(at => color.slice(at, at + 2)).join("")})) | Out-Null
` : ""}[NetOpsKit.Wallpaper]::SystemParametersInfo(20, 0, $image, 3) | Out-Null`;
const lettersStep = parts => `$disk = (Get-Partition -DriveLetter C).DiskNumber
$wanted = [ordered]@{ ${parts.map(item => `'${item.number}' = '${item.letter}'`).join("; ")} }
foreach ($number in $wanted.Keys) { Get-Partition -DiskNumber $disk -PartitionNumber $number | Where-Object DriveLetter | ForEach-Object { $_ | Remove-PartitionAccessPath -AccessPath "$($_.DriveLetter):" } }
# Un lecteur optique qui occupe une lettre voulue est déplacé en fin d'alphabet
$free = [Collections.Generic.Queue[string]]@('Z', 'Y', 'X', 'W', 'V' | Where-Object { $_ -notin $wanted.Values -and -not (Test-Path "\${_}:") })
foreach ($letter in $wanted.Values) { Get-CimInstance Win32_Volume -Filter "DriveLetter='\${letter}:' AND DriveType=5" | ForEach-Object { $_ | Set-CimInstance -Property @{ DriveLetter = $free.Dequeue() + ':' } } }
foreach ($number in $wanted.Keys) { Set-Partition -DiskNumber $disk -PartitionNumber $number -NewDriveLetter $wanted[$number] }`;

const RUN = { ps1: path => `& powershell.exe -NoProfile -ExecutionPolicy Bypass -File '${path}'`, cmd: path => `& $env:ComSpec /d /c '${path}'`, bat: path => `& $env:ComSpec /d /c '${path}'`, reg: path => `reg.exe import '${path}'` };
const encoded = (password, encode) => el("Password", el("Value", encode ? btoa(String.fromCharCode(...[...`${password}Password`].flatMap(c => [...c].flatMap(unit => Array.from({ length: unit.length }, (_, i) => unit.charCodeAt(i))).flatMap(code => [code & 255, code >> 8])))) : password), el("PlainText", encode ? "false" : "true"));
const LISTS = { RunSynchronous: "Path", RunAsynchronous: "Path", FirstLogonCommands: "CommandLine", LogonCommands: "CommandLine" };

/** Ajoute un élément repris d'un fichier importé, sans jamais remplacer ce que NetOpsKit a produit */
function merge(children, node) {
  const same = children.find(child => child.n === node.n);
  if (!same) children.push(structuredClone(node));
  else if (LISTS[node.n]) same.c.unshift(...structuredClone(node.c));
  else for (const child of node.c) if (typeof child === "object") merge(same.c, child);
}

/** Fichier de réponses complet : { xml, tree, files: [{ path, text }] } */
export function build(config) {
  const settings = Object.fromEntries(PASSES.map(pass => [pass, {}])), files = [], file = (name, text) => (files.push({ path: `${FOLDER}\\${name}`, text }), `${FOLDER}\\${name}`);
  const put = (pass, component, ...nodes) => (settings[pass][component] ||= []).push(...nodes.filter(Boolean));
  const pe = [], specialize = [], defaultUser = [], userOnce = [], firstLogon = [];
  const win = item => !item.win || item.win.includes(config.windows);

  // Langue et région
  const locale = config.languageMode === "auto" && localeOf(config.locale);
  if (locale) {
    const input = (item, keyboard) => { const id = keyboard || item[2]; return id.includes(":") ? id : `${item[1]}:${id}`; };
    const inputs = [input(locale, config.keyboard), ...config.inputs.map(item => input(localeOf(item.locale), item.keyboard))].filter((item, index, all) => all.indexOf(item) === index).join(";");
    const common = () => [el("InputLocale", inputs), el("SystemLocale", config.locale), el("UILanguage", config.language), el("UserLocale", config.locale)];
    put("windowsPE", "Microsoft-Windows-International-Core-WinPE", el("SetupUILanguage", el("UILanguage", config.setupLanguage || config.language)), ...common());
    put("oobeSystem", "Microsoft-Windows-International-Core", ...common());
    if (config.country && config.country !== locale[3]) defaultUser.push(["Pays", `reg.exe add "HKU\\DefaultUser\\Control Panel\\International\\Geo" /v "Nation" /t REG_SZ /d "${config.country}" /f`]);
    for (const item of config.inputs.filter(item => item.pack)) firstLogon.push([`Langue ${item.locale}`, `if (-not (Get-Command Install-Language -ErrorAction SilentlyContinue)) { throw 'Cette version de Windows ne sait pas ajouter une langue par commande.' }\nInstall-Language -Language '${item.locale}' | Out-Null`]);
  }

  // Programme d'installation
  if (config.bypassRequirements && config.windows === "11") pe.push(...["BypassTPMCheck", "BypassSecureBootCheck", "BypassRAMCheck"].map(name => `reg.exe add "HKLM\\SYSTEM\\Setup\\LabConfig" /v ${name} /t REG_DWORD /d 1 /f`));
  const key = { generic: EDITIONS.find(item => item.id === config.edition).key, custom: config.productKey.toUpperCase(), ask: "00000-00000-00000-00000-00000" }[config.keyMode];
  const from = config.imageMode === "auto" ? null : el("InstallFrom", add("MetaData", el("Key", config.imageMode === "index" ? "/IMAGE/INDEX" : "/IMAGE/NAME"), el("Value", config.imageMode === "index" ? config.imageIndex : config.imageName)));
  const auto = config.diskMode === "auto", parts = auto ? layout(config) : [];
  put("windowsPE", SETUP, !config.dynamicUpdate && el("DynamicUpdate", el("Enable", "false"), el("WillShowUI", "Never")),
    (from || auto) && el("ImageInstall", el("OSImage", from, auto && el("InstallTo", el("DiskID", config.diskId), el("PartitionID", parts.find(item => item.kind === "windows").number)), el("WillShowUI", "OnError"))),
    el("UserData", el("ProductKey", key && el("Key", key), el("WillShowUI", { ask: "Always", firmware: "Never" }[config.keyMode] || "OnError")), config.hideEula && el("AcceptEula", "true"), config.owner && el("FullName", config.owner), config.organization && el("Organization", config.organization)),
    el("UseConfigurationSet", config.configurationSet ? "true" : "false"));
  const scripts = config.scripts.filter(item => item.enabled && item.content.trim());
  scripts.filter(item => item.phase === "pe").forEach((item, index) => pe.push(...writeInPE(`X:\\nok-${index + 1}.cmd`, item.content.replaceAll("\r", "").split("\n")), `cmd.exe /c X:\\nok-${index + 1}.cmd`));
  if (auto) pe.push(...writeInPE("X:\\nok-check.vbs", diskCheck(config)), ...writeInPE("X:\\nok-disk.txt", diskpart(config)), ...writeInPE("X:\\nok-disk.cmd", diskCommand(config)), "cmd.exe /c X:\\nok-disk.cmd");

  // Machine et réseau
  const name = { fixed: config.computerName, pattern: "TEMPNAME" }[config.nameMode];
  put("specialize", SHELL, name && el("ComputerName", name), config.timezone && el("TimeZone", config.timezone), config.keyMode === "custom" && config.productKey && el("ProductKey", key), config.owner && el("RegisteredOwner", config.owner), config.organization && el("RegisteredOrganization", config.organization));
  if (config.nameMode === "pattern") { file("SetComputerName.ps1", SET_NAME); specialize.push(["Nom de l'ordinateur", nameStep(config.namePattern)]); }
  if (config.workgroup) put("specialize", "Microsoft-Windows-UnattendedJoin", el("Identification", el("JoinWorkgroup", config.workgroup)));
  if (config.ipMode === "static") put("specialize", "Microsoft-Windows-TCPIP", el("Interfaces", add("Interface", el("Ipv4Settings", el("DhcpEnabled", "false")), el("Identifier", config.interface), el("UnicastIpAddresses", numbered("IpAddress", config.ip, 1)), config.gateway && el("Routes", add("Route", el("Identifier", "1"), el("NextHopAddress", config.gateway), el("Prefix", "0.0.0.0/0"))))));
  const dns = config.dns.split(/[,;\s]+/).filter(Boolean);
  if (dns.length) put("specialize", "Microsoft-Windows-DNS-Client", el("Interfaces", add("Interface", el("Identifier", config.interface), el("DNSServerSearchOrder", dns.map((item, index) => numbered("IpAddress", item, index + 1))))));
  if (config.wifiMode === "profile") {
    const path = file("Wifi.xml", wifiProfile(config));
    specialize.push(["Wi-Fi", `try {\n${WIFI_STEP}\n} finally { Remove-Item -LiteralPath '${path}' -Force -ErrorAction SilentlyContinue }`]);
  }
  const lettered = parts.filter(item => item.kind === "data" && item.letter);
  if (lettered.length) specialize.push(["Lettres des partitions de données", lettersStep(lettered)]);

  // Applications, préférences et apparence
  const gone = APPS.filter(app => config.removeApps.includes(app.id) && win(app)), steps = kind => gone.flatMap(app => app.steps).filter(step => step.startsWith(`${kind}:`)).map(step => step.slice(2));
  for (const [kind, title] of [["p", "Retrait des applications"], ["c", "Retrait des composants"], ["f", "Retrait des fonctionnalités"]]) if (steps(kind).length) specialize.push([title, removal(kind, steps(kind))]);
  if (gone.some(app => app.id === "OneDrive")) {
    specialize.push(["Retrait de OneDrive", "Remove-Item -Force -ErrorAction SilentlyContinue -LiteralPath 'C:\\Users\\Default\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\OneDrive.lnk', 'C:\\Windows\\System32\\OneDriveSetup.exe', 'C:\\Windows\\SysWOW64\\OneDriveSetup.exe'"]);
    defaultUser.push(["Retrait de OneDrive", "Remove-ItemProperty -LiteralPath 'Registry::HKU\\DefaultUser\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'OneDriveSetup' -Force -ErrorAction SilentlyContinue"]);
  }
  if (gone.some(app => app.id === "Teams")) specialize.push(["Retrait de Teams", 'reg.exe add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Communications" /v "ConfigureChatAutoInstall" /t REG_DWORD /d "0" /f']);
  let explorer = false;
  for (const tweak of TWEAKS.filter(item => config.tweaks[item.id] && win(item))) {
    const { machine, user } = tweakCommands(tweak, config.tweaks[tweak.id], tweak.once ? "HKCU" : "HKU\\DefaultUser"), system = [tweak.ps, ...machine].filter(Boolean);
    if (system.length) (tweak.first ? firstLogon : specialize).push([tweak.label, system.join("\n")]);
    if (user.length) (tweak.once ? userOnce : defaultUser).push([tweak.label, user.join("\n")]);
    if (tweak.once && tweak.explorer) explorer = true;
  }
  if (config.accent) { userOnce.push(["Couleur d'accentuation", accentStep(config.accent)]); explorer = true; }
  if (config.wallpaper === "color") userOnce.push(["Fond d'écran", wallpaperStep("", config.wallpaperColor)]);
  if (config.wallpaper === "file" && config.wallpaperFile) {
    const target = `C:\\Windows\\Web\\NetOpsKit${config.wallpaperFile.slice(config.wallpaperFile.lastIndexOf(".")).toLowerCase()}`;
    specialize.push(["Copie du fond d'écran", `${FIND_MEDIA(config.wallpaperFile)}\nif (-not $file) { throw 'Image introuvable dans le dossier Resources du support.' }\nCopy-Item -LiteralPath $file -Destination ${psq(target)} -Force`]);
    userOnce.push(["Fond d'écran", wallpaperStep(target)]);
  }

  // Comptes et premier démarrage
  const accounts = config.accountMode === "auto" ? config.accounts : [], first = accounts.find(item => item.group === "Administrators"), logon = config.autologon === "first" && first;
  if (accounts.length) put("oobeSystem", SHELL, el("UserAccounts", el("LocalAccounts", accounts.map(item => add("LocalAccount", encoded(item.password, config.encodePasswords && item.password), item.displayName && el("DisplayName", item.displayName), el("Group", item.group), el("Name", item.name))))));
  if (logon) put("oobeSystem", SHELL, el("AutoLogon", encoded(first.password, config.encodePasswords && first.password), el("Enabled", "true"), el("LogonCount", config.autologonCount), el("Username", first.name)));
  put("oobeSystem", SHELL, el("OOBE", config.hideEula && el("HideEULAPage", "true"), config.hideOem && el("HideOEMRegistrationScreen", "true"), config.accountMode === "local" && el("HideOnlineAccountScreens", "true"), config.wifiMode === "skip" && el("HideWirelessSetupInOOBE", "true"), config.express !== "ask" && el("ProtectYourPC", config.express === "on" ? "1" : "3")));

  // Première connexion : fonctionnalités, outils invités, logiciels
  if (logon && config.autologonCount === 1) firstLogon.unshift(["Fin de la connexion automatique", "Set-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon' -Name 'AutoLogonCount' -Type DWord -Value 0"]);
  for (const item of FEATURES.filter(item => config.features.includes(item.id))) firstLogon.push([item.name, featureStep(item)]);
  if (GUESTS[config.machine]) firstLogon.push(["Outils invités", GUESTS[config.machine]]);
  const install = (list, title, target, path) => {
    if (!list.length) return;
    const script = newScript({ name: title, blocks: fromSoftware(list, config.softwareAllUsers) });
    Object.assign(script.options, { admin: false, log: false });
    target.push([title, `& '${file(path, toPowerShell(script, { embedded: true }))}'`]);
  };
  const plain = item => !item.file && findSoftware(item.id)?.scope === "noadmin";
  install(config.software.filter(item => !plain(item)), "Logiciels", firstLogon, "Software.ps1");
  install(config.software.filter(plain), "Logiciels sans droits administrateur", userOnce, "UserSoftware.ps1");

  // Scripts personnalisés, chacun dans son processus : un « exit » n'arrête pas la suite
  const targets = { system: specialize, defaultuser: defaultUser, firstlogon: firstLogon, useronce: userOnce };
  scripts.filter(item => item.phase !== "pe").forEach((item, index) => targets[item.phase].push([item.name, RUN[item.type](file(`Custom-${String(index + 1).padStart(2, "0")}.${item.type}`, item.content.replaceAll("\r", "")))]));

  if (config.cleanSecrets && (config.keyMode === "custom" || config.wifiMode === "profile" || accounts.some(item => item.password) || config.preserved.length)) firstLogon.push(["Effacement des secrets", "Remove-Item -Force -ErrorAction SilentlyContinue -LiteralPath 'C:\\Windows\\Panther\\unattend.xml', 'C:\\Windows\\Panther\\unattend-original.xml'"]);
  if (explorer) userOnce.push(["Redémarrage de l'Explorateur", "$session = (Get-Process -Id $PID).SessionId\nGet-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object SessionId -EQ $session | Stop-Process -Force"]);
  if (userOnce.length) {
    file("UserOnce.ps1", sequence(PHASES.useronce.label, "$env:TEMP\\NetOpsKit-UserOnce.log", userOnce));
    defaultUser.push(["Première connexion de chaque compte", `reg.exe add "HKU\\DefaultUser\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce" /v "NetOpsKit" /t REG_SZ /d "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ${FOLDER}\\UserOnce.ps1" /f`]);
  }
  if (specialize.length) file("Specialize.ps1", sequence(PHASES.system.label, `${FOLDER}\\Specialize.log`, specialize));
  if (defaultUser.length) file("DefaultUser.ps1", sequence(PHASES.defaultuser.label, `${FOLDER}\\DefaultUser.log`, defaultUser));
  const restart = config.restart === "never" ? "" : "shutdown.exe /r /t 15 /c 'Redémarrage pour terminer les installations.'";
  if (firstLogon.length || config.restart === "always") file("FirstLogon.ps1", sequence(PHASES.firstlogon.label, `${FOLDER}\\FirstLogon.log`, firstLogon, !restart ? [] : [config.restart === "always" ? restart : `if ($global:RestartNeeded) { ${restart} }`]));
  const has = name => files.some(item => item.path.endsWith(`\\${name}`));
  const deploy = [files.length && EXTRACT_COMMAND, has("Specialize.ps1") && powershell("Specialize.ps1"), ...(has("DefaultUser.ps1") ? ['reg.exe load "HKU\\DefaultUser" "C:\\Users\\Default\\NTUSER.DAT"', powershell("DefaultUser.ps1"), 'reg.exe unload "HKU\\DefaultUser"'] : [])].filter(Boolean);
  const command = path => add("RunSynchronousCommand", el("Order", "0"), el("Path", path));
  if (pe.length) put("windowsPE", SETUP, el("RunSynchronous", pe.map(command)));
  if (deploy.length) put("specialize", DEPLOY, el("RunSynchronous", deploy.map(command)));
  if (has("FirstLogon.ps1")) put("oobeSystem", SHELL, el("FirstLogonCommands", add("SynchronousCommand", el("Order", "0"), el("CommandLine", powershell("FirstLogon.ps1")))));

  for (const item of config.preserved) if (settings[item.pass]) merge(settings[item.pass][item.component] ||= [], item.node);
  for (const components of Object.values(settings)) for (const children of Object.values(components)) for (const list of children.filter(child => LISTS[child.n])) list.c.forEach((child, index) => { const order = child.c?.find(item => item.n === "Order"); if (order) order.c = [`${index + 1}`]; else child.c?.unshift(el("Order", index + 1)); });

  const tree = el("unattend", PASSES.filter(pass => Object.values(settings[pass]).some(children => children.length)).map(pass => ({ n: "settings", a: { pass }, c: config.arch.split(",").flatMap(arch => Object.entries(settings[pass]).filter(([, children]) => children.length)
    .map(([component, children]) => ({ n: "component", a: { name: component, processorArchitecture: arch, publicKeyToken: "31bf3856ad364e35", language: "neutral", versionScope: "nonSxS" }, c: children }))) })),
  { n: "Extensions", a: { xmlns: EXTENSIONS }, c: [el("Configuration", JSON.stringify(withoutSecrets(config))), ...(files.length ? [el("Extract", `\n${EXTRACT}\n`)] : []), ...files.map(item => ({ n: "File", a: { path: item.path }, c: [`\n${item.text}\n`] }))] });
  tree.a = { xmlns: NS, "xmlns:wcm": WCM };
  return { tree, files, xml: toXml(tree) };
}
