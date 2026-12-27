// Générateur de scripts d'installation : des blocs d'actions deviennent un script PowerShell ou CMD. Rien n'est exécuté ici
import { TWEAKS, findTweak, tweakCommands } from "./catalog.js";
import { WINGET_ID, findSoftware } from "./software.js";

// PowerShell traite aussi les apostrophes typographiques comme des guillemets : toutes sont doublées
export const psq = text => `'${`${text}`.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
const VARIABLE = /%(\w[\w()]*)%/;
const psPath = text => VARIABLE.test(text) ? `([Environment]::ExpandEnvironmentVariables(${psq(text)}))` : psq(text);
// Dans un .cmd, « % » se double, sauf autour d'une variable comme %USERPROFILE%
const percent = text => `${text}`.replace(/[\r\n]+/g, " ").replace(/%(\w[\w()]*)%|%/g, (match, name) => name ? match : "%%");
const cmdq = text => `"${percent(text).replaceAll('"', "")}"`;
const outside = (text, escape) => { let quoted = false; return [...text].map(c => { if (c === '"') quoted = !quoted; return quoted || c === '"' ? c : escape(c); }).join(""); };
export const cmdArgs = text => outside(percent(text), c => "&|<>^".includes(c) ? `^${c}` : c);
export const cmdEcho = text => `${text}`.replace(/[\r\n]+/g, " ").replaceAll("%", "%%").replace(/[&|<>^()"]/g, "^$&");
const psLines = text => text.replaceAll("\r", "").split("\n");
const minutes = seconds => Math.min(86400, Math.max(1, Math.round(+seconds) || 1));

const SHA = /^[0-9a-f]{64}$/i, PATH = /["*?<>|\r\n]/;
const path = (key, label, placeholder, extra = {}) => ({ key, label, placeholder, required: true, check: v => PATH.test(v) && "Caractère interdit dans un chemin", ...extra });
const args = { key: "args", label: "Arguments", placeholder: "/S", check: v => /[\r\n]/.test(v) && "Sur une seule ligne", help: "Voir la documentation de l'éditeur : /S, /quiet ou /VERYSILENT selon l'installateur." };
const sha = { key: "sha256", label: "Empreinte SHA-256 (facultatif)", placeholder: "Vérifiée avant l'installation", check: v => v && !SHA.test(v) && "64 caractères de 0 à 9 et de a à f" };
const psHash = (file, b) => b.sha256 ? [`if ((Get-FileHash -LiteralPath ${file} -Algorithm SHA256).Hash -ne ${psq(b.sha256.trim().toUpperCase())}) { throw "L'empreinte du fichier ne correspond pas." }`] : [];
const cmdHash = (file, b) => b.sha256 ? [`certutil.exe -hashfile ${file} SHA256 | findstr.exe /i /x "${b.sha256.trim()}" >nul || (echo L'empreinte du fichier ne correspond pas. & exit /b 1)`] : [];
const psStart = (file, list) => [`$process = Start-Process -FilePath ${file}${list ? ` -ArgumentList ${list}` : ""} -Wait -PassThru`, "Test-ExitCode $process.ExitCode"];
const msiMode = (o, b) => `${o.silent ? "/qn" : "/qb"} /norestart${b.args ? ` ${b.args}` : ""}`;
// Accolades : le format -f les réserve
const psMsi = (o, b) => `('/i "{0}" ${msiMode(o, b).replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&").replace(/[{}]/g, "$&$&")}' -f $file)`;
const otherwise = { key: "otherwise", label: "Sinon", options: [["stop", "Arrêter le script"], ["warn", "Continuer avec un avertissement"]], default: "stop" };
const TESTS = [["fileExists", "Le fichier ou dossier existe"], ["fileMissing", "Le fichier ou dossier n'existe pas"], ["appInstalled", "Le logiciel WinGet est installé"], ["appMissing", "Le logiciel WinGet n'est pas installé"], ["win11", "Windows 11"], ["win10", "Windows 10"]];
const noValue = b => ["win10", "win11"].includes(b.test);

// title : résumé affiché ; ps et cmd : lignes de code ; no : pourquoi ce format est impossible
export const BLOCKS = {
  winget: { label: "Installer un logiciel avec WinGet", group: "Installer", title: b => `Installer ${b.name || b.id || "un logiciel"}`, needs: "winget",
    fields: [{ key: "id", label: "Identifiant WinGet", required: true, placeholder: "7zip.7zip", check: v => !WINGET_ID.test(v) && "Forme attendue : Editeur.Logiciel, comme sur winget.run", help: "Donné par « winget search ». Respectez les majuscules." }, { key: "name", label: "Nom affiché", placeholder: "7-Zip" }, { key: "scope", label: "Installer pour", options: [["", "Choix de WinGet"], ["machine", "Tous les utilisateurs"], ["user", "L'utilisateur actuel"]], default: "" }],
    ps: (b, o) => [`Install-App -Id ${psq(b.id)}${b.scope ? ` -Scope ${psq(b.scope)}` : ""}`],
    cmd: (b, o) => [`winget.exe install --exact --id ${cmdq(b.id)} --source winget --accept-package-agreements --accept-source-agreements --disable-interactivity${b.scope ? ` --scope ${b.scope}` : ""}${o.silent ? " --silent" : ""}${o.skipInstalled ? " --no-upgrade" : ""}`] },
  msi: { label: "Installer un fichier MSI", group: "Installer", title: b => `Installer ${b.path || "un fichier MSI"}`, needs: "exit", fields: [path("path", "Fichier MSI", "C:\\Installations\\outil.msi"), { ...args, placeholder: "ALLUSERS=1", help: "Propriétés à ajouter. /qn et /norestart sont déjà mis." }, sha],
    ps: (b, o) => [`$file = ${psPath(b.path)}`, ...psHash("$file", b), ...psStart("'msiexec.exe'", psMsi(o, b))],
    cmd: (b, o) => [...cmdHash(cmdq(b.path), b), `start "" /wait msiexec.exe /i ${cmdq(b.path)} ${cmdArgs(msiMode(o, b))}`] },
  exe: { label: "Installer un fichier EXE", group: "Installer", title: b => `Installer ${b.path || "un fichier EXE"}`, needs: "exit", fields: [path("path", "Fichier EXE", "C:\\Installations\\outil.exe"), args, sha],
    ps: b => [`$file = ${psPath(b.path)}`, ...psHash("$file", b), ...psStart("$file", b.args && psq(b.args))],
    cmd: b => [...cmdHash(cmdq(b.path), b), `start "" /wait ${cmdq(b.path)}${b.args ? ` ${cmdArgs(b.args)}` : ""}`] },
  media: { label: "Installer depuis la clé USB ou le dossier du script", group: "Installer", title: b => `Installer ${b.file || "un fichier local"}`, needs: "media",
    fields: [path("file", "Nom du fichier", "outil.msi", { check: v => (PATH.test(v) || /[:%]|\.\./.test(v)) && "Un simple nom de fichier, sans lecteur ni « .. »", help: "Cherché dans le dossier Resources, puis à la racine de chaque lecteur : la lettre de la clé n'a pas d'importance." }), args, sha],
    ps: (b, o) => [`$file = Find-Media ${psq(b.file)}`, ...psHash("$file", b), ...(/\.msi$/i.test(b.file) ? psStart("'msiexec.exe'", psMsi(o, b)) : psStart("$file", b.args && psq(b.args)))],
    cmd: (b, o) => ['set "FICHIER="', `for %%d in ("%~dp0." "%~dp0.." C: D: E: F: G: H: I: J: K: L: M: N: O: P: Q: R: S: T: U: V: W: X: Y: Z:) do for %%f in ("%%~d\\Resources\\${percent(b.file)}" "%%~d\\${percent(b.file)}") do if not defined FICHIER if exist "%%~f" set "FICHIER=%%~f"`,
      `if not defined FICHIER (echo Fichier introuvable : ${cmdEcho(b.file)} & exit /b 2)`, ...cmdHash('"%FICHIER%"', b), /\.msi$/i.test(b.file) ? `start "" /wait msiexec.exe /i "%FICHIER%" ${cmdArgs(msiMode(o, b))}` : `start "" /wait "%FICHIER%"${b.args ? ` ${cmdArgs(b.args)}` : ""}`] },
  download: { label: "Télécharger un fichier", group: "Fichiers", title: b => `Télécharger ${b.url || "un fichier"}`,
    fields: [{ key: "url", label: "Adresse", required: true, placeholder: "https://…", check: v => !(URL.canParse(v) && new URL(v).protocol === "https:" && !/["\s]/.test(v)) && "Adresse https:// complète", help: "Préférez le site officiel de l'éditeur." }, path("to", "Enregistrer sous", "%TEMP%\\outil.exe"), sha],
    ps: b => [`$file = ${psPath(b.to)}`, `Invoke-WebRequest -Uri ${psq(b.url)} -OutFile $file -UseBasicParsing`, ...psHash("$file", b)],
    cmd: b => [`curl.exe --fail --location --proto =https --output ${cmdq(b.to)} "${b.url.replaceAll("%", "%%")}" || exit /b 1`, ...cmdHash(cmdq(b.to), b)] },
  mkdir: { label: "Créer un dossier", group: "Fichiers", title: b => `Créer ${b.path || "un dossier"}`, fields: [path("path", "Dossier", "C:\\Outils")],
    ps: b => [`New-Item -ItemType Directory -Force -Path ${psPath(b.path)} | Out-Null`], cmd: b => [`if not exist ${cmdq(b.path)} mkdir ${cmdq(b.path)}`] },
  copyFile: { label: "Copier un fichier", group: "Fichiers", title: b => `Copier ${b.from || "un fichier"}`, fields: [path("from", "Fichier", "D:\\modele.docx"), path("to", "Vers", "%PUBLIC%\\Documents")],
    ps: b => [`Copy-Item -LiteralPath ${psPath(b.from)} -Destination ${psPath(b.to)} -Force`], cmd: b => [`copy /y ${cmdq(b.from)} ${cmdq(b.to)}`] },
  copyFolder: { label: "Copier un dossier", group: "Fichiers", title: b => `Copier le dossier ${b.from || ""}`, fields: [path("from", "Dossier", "D:\\Modeles"), path("to", "Vers", "C:\\Modeles", { help: "Le contenu y est ajouté. Rien n'est supprimé." })],
    // robocopy : de 0 à 7, la copie a réussi
    ps: b => [`robocopy.exe ${psPath(b.from)} ${psPath(b.to)} /E /R:2 /W:2 /NFL /NDL /NJH`, 'if ($LASTEXITCODE -gt 7) { throw "La copie a échoué (code $LASTEXITCODE)." }'],
    cmd: b => [`robocopy.exe ${cmdq(b.from)} ${cmdq(b.to)} /E /R:2 /W:2 /NFL /NDL /NJH`, "if errorlevel 8 exit /b 1", "exit /b 0"] },
  shortcut: { label: "Créer un raccourci", group: "Fichiers", title: b => `Raccourci ${b.name || ""}`, no: "CMD ne sait pas créer de raccourci : choisissez PowerShell.",
    fields: [{ key: "name", label: "Nom", required: true, placeholder: "Intranet", check: v => (PATH.test(v) || /[\\/:%]/.test(v)) && "Caractère interdit dans un nom" }, { key: "target", label: "Cible", required: true, placeholder: "https://intranet.local ou C:\\Outils\\outil.exe", check: v => /[\r\n"]/.test(v) && "Sans guillemets, sur une seule ligne" }, { key: "place", label: "Emplacement", options: [["CommonDesktopDirectory", "Bureau de tous les comptes"], ["DesktopDirectory", "Bureau de l'utilisateur"], ["CommonPrograms", "Menu Démarrer de tous les comptes"]], default: "CommonDesktopDirectory" }],
    ps: b => [`$folder = [Environment]::GetFolderPath(${psq(b.place)})`, `$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $folder ${psq(b.name + (/^https?:/i.test(b.target) ? ".url" : ".lnk"))}))`, `$shortcut.TargetPath = ${/^https?:/i.test(b.target) ? psq(b.target) : psPath(b.target)}`, "$shortcut.Save()"] },
  pref: { label: "Régler une préférence Windows", group: "Windows", title: b => findTweak(b.tweak)?.label || "Préférence Windows",
    fields: [{ key: "tweak", label: "Préférence", options: TWEAKS.map(tweak => [tweak.id, tweak.label]), default: "showExtensions" }, { key: "value", label: "Valeur", options: b => findTweak(b.tweak)?.options?.filter(([value]) => value) || [], hidden: b => !findTweak(b.tweak)?.options }],
    ps: b => prefLines(b, true), cmd: b => prefLines(b), noIf: b => findTweak(b.tweak)?.ps && "Ce réglage demande PowerShell." },
  env: { label: "Ajouter une variable d'environnement", group: "Windows", title: b => `Variable ${b.name || ""}`, fields: [{ key: "name", label: "Nom", required: true, placeholder: "JAVA_HOME", check: v => !/^\w+$/.test(v) && "Lettres, chiffres et _ seulement" }, { key: "value", label: "Valeur", required: true, check: v => /["\r\n]/.test(v) && "Sans guillemets, sur une seule ligne", help: "Remplace la valeur existante : n'écrivez pas Path ici." }, { key: "scope", label: "Pour", options: [["Machine", "Tous les utilisateurs"], ["User", "L'utilisateur actuel"]], default: "Machine" }],
    ps: b => [`[Environment]::SetEnvironmentVariable(${psq(b.name)}, ${psq(b.value)}, ${psq(b.scope)})`], cmd: b => [`setx.exe ${b.name} ${cmdq(b.value)}${b.scope === "Machine" ? " /M" : ""}`] },
  message: { label: "Afficher un message", group: "Déroulement", title: b => b.text?.split("\n")[0] || "Message", visible: true, fields: [{ key: "text", label: "Message", type: "textarea", required: true }, { key: "pause", label: "Attendre une touche", type: "check" }],
    ps: b => [...psLines(b.text).map(line => `Write-Host ${psq(line)} -ForegroundColor Cyan`), ...(b.pause ? ["Read-Host 'Appuyez sur Entrée pour continuer' | Out-Null"] : [])], cmd: b => [...psLines(b.text).map(line => `echo(${cmdEcho(line)}`), ...(b.pause ? ["pause"] : []), "exit /b 0"] },
  wait: { label: "Attendre", group: "Déroulement", title: b => `Attendre ${minutes(b.seconds)} s`, visible: true, fields: [{ key: "seconds", label: "Secondes", type: "number", default: 10, required: true }], ps: b => [`Start-Sleep -Seconds ${minutes(b.seconds)}`], cmd: b => [`ping.exe -n ${minutes(b.seconds) + 1} 127.0.0.1 >nul`] },
  checkApp: { label: "Vérifier la présence d'un logiciel", group: "Déroulement", title: b => `Vérifier ${b.id || "un logiciel"}`, needs: "winget", fields: [{ key: "id", label: "Identifiant WinGet", required: true, placeholder: "Git.Git", check: v => !WINGET_ID.test(v) && "Forme attendue : Editeur.Logiciel" }, otherwise],
    ps: b => [`if (-not (Test-App ${psq(b.id)})) { ${fail(b, `${b.id} n'est pas installé.`)} }`], cmd: b => [`winget.exe list --exact --id ${cmdq(b.id)} --accept-source-agreements >nul 2>&1 || (${cmdFail(b, `${b.id} n'est pas installe.`)})`] },
  checkFile: { label: "Vérifier l'existence d'un fichier", group: "Déroulement", title: b => `Vérifier ${b.path || "un fichier"}`, fields: [path("path", "Fichier ou dossier", "C:\\Outils\\outil.exe"), otherwise],
    ps: b => [`if (-not (Test-Path -LiteralPath ${psPath(b.path)})) { ${fail(b, `${b.path} est introuvable.`)} }`], cmd: b => [`if not exist ${cmdq(b.path)} (${cmdFail(b, `${b.path} est introuvable.`)})`] },
  if: { label: "Condition : seulement si…", group: "Déroulement", title: b => `Si : ${TESTS.find(([id]) => id === b.test)?.[1].toLowerCase()} ${noValue(b) ? "" : b.value || ""}`, fields: [{ key: "test", label: "Condition", options: TESTS, default: "fileExists" }, { key: "value", label: "Chemin ou identifiant WinGet", required: true, hidden: noValue, check: (v, b) => b.test.startsWith("app") ? !WINGET_ID.test(v) && "Identifiant attendu : Editeur.Logiciel" : PATH.test(v) && "Caractère interdit dans un chemin" }, { key: "span", label: "S'applique aux blocs suivants, au nombre de", type: "number", default: 1, required: true }] },
  ps: { label: "Commande PowerShell", group: "Avancé", title: () => "Commande PowerShell", no: "Ce bloc contient du PowerShell : choisissez ce format, ou retirez-le.", fields: [{ key: "code", label: "Code", type: "code", required: true }], ps: b => psLines(b.code) },
  cmd: { label: "Commande CMD", group: "Avancé", title: () => "Commande CMD", fields: [{ key: "code", label: "Code", type: "code", required: true }],
    ps: b => ["$file = Join-Path $env:TEMP ('netopskit-' + [guid]::NewGuid() + '.cmd')", "[IO.File]::WriteAllLines($file, [string[]]@(", ...["@echo off", "chcp 65001 >nul", ...psLines(b.code)].map(line => `  ${psq(line)}`), "), [Text.UTF8Encoding]::new($false))", "& $env:ComSpec /d /c $file", "$code = $LASTEXITCODE", "Remove-Item -LiteralPath $file", "Test-ExitCode $code"], needs: "exit", cmd: b => psLines(b.code) },
  reboot: { label: "Redémarrer à la fin", group: "Déroulement", title: () => "Redémarrer à la fin", fields: [], ps: () => ["$script:reboot = $true"], cmd: () => ['set "REDEMARRER=1"', "exit /b 0"] },
};
const fail = (b, text) => b.otherwise === "warn" ? `Write-Warning ${psq(text)}` : `throw [OperationCanceledException]::new(${psq(text)})`;
const cmdFail = (b, text) => `echo ${cmdEcho(text)}${b.otherwise === "warn" ? "" : ' & set "ARRET=1" & exit /b 1'}`;
function prefLines(b, powershell) {
  const tweak = findTweak(b.tweak), { machine, user } = tweakCommands(tweak, b.value);
  const all = [...machine, ...user], restart = tweak.explorer ? [powershell ? "Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue" : "taskkill.exe /f /im explorer.exe >nul 2>&1 & start explorer.exe"] : [];
  return powershell ? [...(tweak.ps ? tweak.ps.split("\n") : []), ...all.flatMap(line => [line, "Test-ExitCode $LASTEXITCODE"]), ...restart] : [...all.map(line => `${line} || exit /b 1`), ...restart, "exit /b 0"];
}

export const OPTIONS = [
  ["silent", "Installation silencieuse, quand l'installateur le permet", true], ["admin", "Exiger les droits administrateur", true], ["requirements", "Vérifier la version de Windows et la présence de WinGet", true],
  ["skipInstalled", "Laisser tels quels les logiciels déjà installés", true], ["stopOnError", "S'arrêter à la première erreur", false], ["log", "Écrire un journal", true], ["progress", "Afficher la progression", true], ["reboot", "Redémarrer à la fin si une installation le demande", false],
];
export const FORMATS = { ps1: "PowerShell (.ps1)", cmd: "CMD (.cmd)", bat: "Batch (.bat)" };
export const newBlock = (type, data = {}) => ({ type, enabled: true, ...Object.fromEntries(BLOCKS[type].fields.map(f => [f.key, f.default ?? (f.type === "check" ? false : "")])), ...data });
export const newScript = (data = {}) => ({ name: "Installation", description: "", format: "ps1", options: Object.fromEntries(OPTIONS.map(([id, , value]) => [id, value])), blocks: [], ...data });
export const fromSoftware = (software, allUsers) => software.map(item => item.file ? newBlock("media", { file: item.file, args: item.args }) : newBlock("winget", { id: item.id, name: item.name, scope: allUsers && findSoftware(item.id)?.scope === "both" ? "machine" : "" }));

/** Relit un script enregistré ou importé : seuls les champs connus sont gardés */
export function cleanScript(data) {
  const text = (value, max) => `${value ?? ""}`.slice(0, max), base = newScript();
  if (!Array.isArray(data?.blocks)) throw new Error("Ce fichier ne contient pas de script NetOpsKit.");
  return { name: text(data.name || base.name, 100), description: text(data.description, 500), format: Object.hasOwn(FORMATS, data.format) ? data.format : "ps1",
    options: Object.fromEntries(OPTIONS.map(([id, , value]) => [id, typeof data.options?.[id] === "boolean" ? data.options[id] : value])),
    blocks: data.blocks.slice(0, 500).filter(b => Object.hasOwn(BLOCKS, b?.type)).map(b => ({ type: b.type, enabled: b.enabled !== false,
      ...Object.fromEntries(BLOCKS[b.type].fields.map(f => { const list = typeof f.options === "function" ? f.options(b) : f.options; return [f.key, f.type === "check" ? b[f.key] === true : list && !list.some(([id]) => id === b[f.key]) ? f.default ?? list[0]?.[0] ?? "" : f.type === "number" ? minutes(b[f.key]) : text(b[f.key], 100000)]; })) })) };
}

/** Problèmes d'un script : [{level, block, text}] */
export function checkScript(script, format = script.format) {
  const found = [], add = (level, block, text) => found.push({ level, block, text }), cmd = format !== "ps1";
  if (!script.name.trim()) add("error", null, "Donnez un nom au script.");
  if (!script.blocks.some(b => b.enabled)) add("error", null, "Ajoutez au moins une action.");
  script.blocks.forEach((b, index) => {
    if (!b.enabled) return;
    const def = BLOCKS[b.type], where = `Bloc ${index + 1}, « ${def.label} »`;
    for (const f of def.fields) {
      if (f.hidden?.(b)) continue;
      const value = `${b[f.key] ?? ""}`.trim(), problem = !value ? f.required && "à remplir" : f.check?.(value, b);
      if (problem) add("error", index, `${where} : ${f.label.toLowerCase()} – ${problem}.`);
    }
    const no = cmd && (def.no || def.noIf?.(b));
    if (no) add("error", index, `${where} : ${no}`);
    if (script.options.silent && (b.type === "exe" || b.type === "media" && !/\.msi$/i.test(b.file)) && !b.args) add("warn", index, `${where} : sans argument silencieux, l'installateur peut ouvrir une fenêtre et attendre.`);
    if (["exe", "msi", "download"].includes(b.type) && !b.sha256) add("info", index, `${where} : sans empreinte SHA-256, un fichier modifié ne serait pas détecté.`);
    if (script.options.admin && b.type === "winget" && findSoftware(b.id)?.scope === "noadmin") add("warn", index, `${where} : ${findSoftware(b.id).name} refuse les droits administrateur. Mettez-le dans un script à part, sans cette option.`);
    if (!script.options.admin && (b.type === "env" && b.scope === "Machine" || b.type === "pref" && tweakCommands(findTweak(b.tweak), b.value).machine.length)) add("warn", index, `${where} : demande les droits administrateur.`);
    if (["ps", "cmd"].includes(b.type)) add("info", index, `${where} : ce code est repris tel quel, NetOpsKit ne le vérifie pas.`);
    if (b.type === "if" && !script.blocks.slice(index + 1).some(next => next.enabled)) add("warn", index, `${where} : aucun bloc ne suit cette condition.`);
  });
  return found;
}

// Étapes actives, avec la condition qui les commande
function plan(script) {
  const steps = [];
  let condition = null, left = 0;
  for (const b of script.blocks.filter(item => item.enabled)) {
    if (b.type === "if") { condition = b; left = minutes(b.span); continue; }
    steps.push({ b, def: BLOCKS[b.type], condition: left > 0 ? condition : null });
    left--;
  }
  return steps;
}
export const fileName = name => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "script";

const PS_HELPERS = {
  exit: `# 3010 et 1641 : réussi, redémarrage demandé
function Test-ExitCode([int]$Code) {
  if ($Code -in 3010, 1641) { $script:reboot = $true }
  elseif ($Code -ne 0) { throw "Code de retour $Code" }
}`,
  media: `function Find-Media([string]$Name) {
  $roots = @($PSScriptRoot; if ($PSScriptRoot) { Split-Path $PSScriptRoot }) + [IO.DriveInfo]::GetDrives().Name | Where-Object { $_ }
  foreach ($root in $roots) {
    foreach ($path in (Join-Path $root "Resources\\$Name"), (Join-Path $root $Name)) {
      if (Test-Path -LiteralPath $path -PathType Leaf -ErrorAction SilentlyContinue) { return $path }
    }
  }
  throw "Fichier introuvable sur les lecteurs : $Name"
}`,
  winget: `# Juste après l'installation de Windows, WinGet met quelques minutes à apparaître
function Get-WinGet {
  $exe = "$env:LOCALAPPDATA\\Microsoft\\WindowsApps\\winget.exe"
  if (-not (Test-Path $exe)) {
    try { Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe } catch { Write-Warning "WinGet : $_" }
  }
  $limit = (Get-Date).AddMinutes(5)
  while (-not (Test-Path $exe)) {
    if ((Get-Date) -gt $limit) { throw [OperationCanceledException]::new("WinGet est introuvable. Installez « Programme d'installation d'application » depuis le Microsoft Store.") }
    Start-Sleep -Seconds 5
  }
  while ($true) {
    try { [Net.Dns]::GetHostEntry('cdn.winget.microsoft.com') | Out-Null; break }
    catch { if ((Get-Date) -gt $limit) { throw [OperationCanceledException]::new('Pas de connexion Internet.') }; Start-Sleep -Seconds 5 }
  }
  return $exe
}
function Test-App([string]$Id) {
  if (-not $script:winget) { $script:winget = Get-WinGet }
  & $script:winget list --exact --id $Id --accept-source-agreements | Out-Null
  return $LASTEXITCODE -eq 0
}
function Install-App([string]$Id, [string]$Scope) {
  if (-not $script:winget) { $script:winget = Get-WinGet }
  $options = @('install', '--exact', '--id', $Id, '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'__OPTIONS__)
  if ($Scope) { $options += '--scope', $Scope }
  & $script:winget @options | Out-Host
  # 0x8A150061 et 0x8A15002B : déjà installé, déjà à jour ; 0x8A150109 : réussi, redémarrage demandé
  if ($LASTEXITCODE -in -1978335135, -1978335189) { Write-Host 'Déjà installé.' }
  elseif ($LASTEXITCODE -eq -1978334967) { $script:reboot = $true }
  else { Test-ExitCode $LASTEXITCODE }
}`,
};
const PS_TESTS = { fileExists: b => `Test-Path -LiteralPath ${psPath(b.value)}`, fileMissing: b => `-not (Test-Path -LiteralPath ${psPath(b.value)})`, appInstalled: b => `Test-App ${psq(b.value)}`, appMissing: b => `-not (Test-App ${psq(b.value)})`, win11: () => "[Environment]::OSVersion.Version.Build -ge 22000", win10: () => "[Environment]::OSVersion.Version.Build -lt 22000" };

export function toPowerShell(script, { embedded = false } = {}) {
  const steps = plan(script), o = script.options, needs = new Set(steps.flatMap(s => [s.def.needs, s.b.type === "pref" && "exit", s.condition?.test.startsWith("app") && "winget"]));
  if (needs.has("winget") || needs.has("media")) needs.add("exit");
  const comment = text => text.replaceAll("#>", "# >");
  const out = ["<#", `  ${comment(script.name)}`, ...psLines(comment(script.description)).filter(Boolean).map(line => `  ${line}`), "  Script généré par NetOpsKit. Relisez-le avant de l'exécuter.", "#>", "$ErrorActionPreference = 'Stop'", "$ProgressPreference = 'SilentlyContinue'", "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }", "$script:errors = 0", "$script:reboot = $false", "$script:winget = $null", ""];
  if (o.admin) out.push("$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()", "if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {",
    ...(embedded ? ["  throw 'Les droits administrateur sont nécessaires.'"] : ["  if (-not $PSCommandPath) { throw 'Enregistrez ce script dans un fichier, ou ouvrez PowerShell en administrateur.' }", "  Start-Process -FilePath (Get-Process -Id $PID).Path -Verb RunAs -ArgumentList \"-NoProfile -ExecutionPolicy Bypass -File `\"$PSCommandPath`\"\"", "  exit"]), "}", "");
  if (o.requirements) out.push("if ([Environment]::OSVersion.Version.Build -lt 17763) { throw 'Windows 10 version 1809 ou plus récent est nécessaire.' }", "");
  if (o.log) out.push(`$log = Join-Path $env:TEMP ${psq(`${fileName(script.name)}.log`)}`, "Start-Transcript -LiteralPath $log -Append | Out-Null", "");
  for (const [id, code] of Object.entries(PS_HELPERS)) if (needs.has(id)) out.push(code.replace("__OPTIONS__", `${o.silent ? ", '--silent'" : ""}${o.skipInstalled ? ", '--no-upgrade'" : ""}`), "");
  out.push("function Invoke-Step([int]$Number, [string]$Name, [scriptblock]$Action) {", ...(o.progress ? [`  Write-Host "[$Number/${steps.length}] $Name" -ForegroundColor Yellow`] : []), "  try { & $Action }", "  catch [OperationCanceledException] { throw }", "  catch {", ...(o.stopOnError ? [] : ["    $script:errors++"]), '    Write-Warning "$Name : $_"', ...(o.stopOnError ? ["    throw [OperationCanceledException]::new(\"Arrêt à la première erreur.\")"] : []), "  }", "}", "");
  out.push("try {");
  if (o.requirements && needs.has("winget")) out.push("  $script:winget = Get-WinGet");
  let previous = null, count = 0;
  steps.forEach(({ b, def, condition }, index) => {
    if (condition && condition !== previous) out.push(`  $condition${++count} = ${PS_TESTS[condition.test](condition)}`);
    previous = condition || previous;
    // Le code n'est pas indenté : une chaîne « here-string » doit finir en début de ligne
    out.push(`  ${condition ? `if ($condition${count}) { ` : ""}Invoke-Step ${index + 1} ${psq(def.title(b))} {`, ...def.ps(b, o), `  }${condition ? " }" : ""}`);
  });
  out.push("}", "catch {", "  $script:errors++", '  Write-Warning "$_"', "}", "finally {", '  Write-Host "Terminé, avec $script:errors erreur(s)."', ...(o.log ? ['  Write-Host "Journal : $log"', "  Stop-Transcript | Out-Null"] : []), "}");
  if (embedded) return out.concat("if ($script:reboot) { $global:RestartNeeded = $true }", "").join("\n");
  const forced = steps.some(s => s.b.type === "reboot");
  if (o.reboot || forced) out.push("if ($script:reboot) { shutdown.exe /r /t 30 /c 'Redémarrage pour terminer les installations.' }");
  else out.push("if ($script:reboot) { Write-Host 'Un redémarrage est nécessaire pour terminer.' -ForegroundColor Cyan }");
  return out.concat("exit $script:errors", "").join("\n");
}

const CMD_TESTS = { fileExists: b => `if exist ${cmdq(b.value)} set "CONDITION=1"`, fileMissing: b => `if not exist ${cmdq(b.value)} set "CONDITION=1"`, appInstalled: b => `winget.exe list --exact --id ${cmdq(b.value)} --accept-source-agreements >nul 2>&1 && set "CONDITION=1"`, appMissing: b => `winget.exe list --exact --id ${cmdq(b.value)} --accept-source-agreements >nul 2>&1 || set "CONDITION=1"`, win11: () => 'if %VERSION% geq 22000 set "CONDITION=1"', win10: () => 'if %VERSION% lss 22000 set "CONDITION=1"' };

export function toCmd(script, { embedded = false } = {}) {
  const steps = plan(script), o = script.options, blocking = checkScript(script, "cmd").find(item => item.level === "error" && item.block !== null);
  if (blocking) throw new Error(blocking.text);
  const winget = steps.some(s => s.def.needs === "winget" || s.condition?.test.startsWith("app")), pause = embedded ? "" : " & pause";
  const out = ["@echo off", "chcp 65001 >nul", "setlocal EnableExtensions DisableDelayedExpansion", ...[...psLines(script.name), ...psLines(script.description).filter(Boolean), "Script généré par NetOpsKit. Relisez-le avant de l'exécuter."].map(line => `rem ${line.replaceAll("%", "%%").replace(/[&|<>^]/g, " ")}`), 'set "ERREURS=0"', 'set "REDEMARRER="', 'set "ARRET="', 'set "CONDITION="', 'set "VERSION=0"', "for /f \"tokens=3 delims=.\" %%v in ('ver') do set \"VERSION=%%v\""];
  if (o.log) out.push(`set "JOURNAL=%TEMP%\\${fileName(script.name)}.log"`);
  if (o.admin) out.push(`net.exe session >nul 2>&1 || (echo Clic droit sur ce fichier, puis « Exécuter en tant qu'administrateur ».${pause} & exit /b 1)`);
  if (o.requirements) out.push(`if %VERSION% lss 17763 (echo Windows 10 version 1809 ou plus récent est nécessaire.${pause} & exit /b 1)`, ...(winget ? [`where.exe winget.exe >nul 2>&1 || (echo WinGet est introuvable. Installez « Programme d'installation d'application » depuis le Microsoft Store.${pause} & exit /b 1)`] : []));
  out.push("");
  let previous = null;
  steps.forEach(({ condition }, index) => {
    if (condition && condition !== previous) out.push('set "CONDITION="', CMD_TESTS[condition.test](condition));
    previous = condition || previous;
    out.push(`${condition ? "if defined CONDITION " : ""}call :etape${index + 1}`, "if defined ARRET goto fin");
  });
  out.push("", ":fin", "echo Terminé, avec %ERREURS% erreur(s).", ...(o.log ? ["echo Journal : %JOURNAL%"] : []));
  if (!embedded) out.push(o.reboot || steps.some(s => s.b.type === "reboot") ? 'if defined REDEMARRER shutdown.exe /r /t 30 /c "Redémarrage pour terminer les installations."' : "if defined REDEMARRER echo Un redémarrage est nécessaire pour terminer.", "pause");
  out.push("exit /b %ERREURS%", "");
  steps.forEach(({ b, def }, index) => out.push(`:etape${index + 1}`, ...(o.progress ? [`echo [${index + 1}/${steps.length}] ${cmdEcho(def.title(b))}`] : []), `call :action${index + 1}${o.log && !def.visible ? ' >>"%JOURNAL%" 2>&1' : ""}`, "goto bilan", "", `:action${index + 1}`, "ver >nul", ...def.cmd(b, o), "exit /b", ""));
  // « ver » remet le code d'erreur à zéro. -1978335135 et -1978335189 : déjà installé, déjà à jour ; 3010, 1641 et -1978334967 : redémarrage demandé
  out.push(":bilan", 'set "CODE=%errorlevel%"', 'for %%c in (0 -1978335135 -1978335189) do if "%CODE%"=="%%c" exit /b 0', 'for %%c in (3010 1641 -1978334967) do if "%CODE%"=="%%c" (set "REDEMARRER=1" & exit /b 0)', "set /a ERREURS+=1 >nul", "echo Échec, code %CODE%", ...(o.stopOnError ? ['set "ARRET=1"'] : []), "exit /b 0", "");
  return out.join("\r\n");
}
export const toText = (script, format = script.format, options) => format === "ps1" ? toPowerShell(script, options) : toCmd(script, options);
