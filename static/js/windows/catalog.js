// Ce que Windows permet de régler : éditions, applications préinstallées, fonctionnalités et préférences.
// Sélecteurs d'applications et clés de registre recoupés avec unattend-generator, © Christoph Schneegans, licence MIT

// Clés génériques publiées par Microsoft : elles choisissent l'édition, elles n'activent pas Windows
export const EDITIONS = [
  ["home", "Famille", "Home", "YTMG3-N6DKC-DKB77-7M9GH-8HVX7"], ["home_n", "Famille N", "Home N", "4CPRK-NM3K3-X6XXQ-RXX86-WXCHW"],
  ["home_single", "Famille Unilingue", "Home Single Language", "BT79Q-G7N6G-PGBYW-4YWX6-6F4BT"],
  ["pro", "Professionnel", "Pro", "VK7JG-NPHTM-C97JM-9MPGT-3V66T"], ["pro_n", "Professionnel N", "Pro N", "2B87N-8KFHP-DKV6R-Y2C8J-PKCKT"],
  ["pro_workstations", "Professionnel pour stations de travail", "Pro for Workstations", "DXG7C-N36C4-C4HTG-X4T3X-2YV77"],
  ["pro_education", "Professionnel Éducation", "Pro Education", "8PTT6-RNW4C-6V7J2-C2D3X-MHBPB"],
  ["education", "Éducation", "Education", "YNMGQ-8RYV3-4PGQ3-C8XTP-7CFBY"], ["education_n", "Éducation N", "Education N", "84NGF-MHBT6-FXBX8-QWJK7-DRR8H"],
  ["enterprise", "Entreprise", "Enterprise", "XGVPP-NMH47-7TTHJ-W3FW7-8HV2C"], ["enterprise_n", "Entreprise N", "Enterprise N", "WGGHN-J84D6-QYCPR-T7PJ7-X766F"],
].map(([id, label, name, key]) => ({ id, label, name, key }));
export const isHome = edition => edition.startsWith("home");

// [identifiant, nom, catégorie, description, versions, étapes, impact] ; étapes : p: application, c: composant, f: fonctionnalité
const ALL = ["10", "11"];
export const APPS = [
  ["Clipchamp", "Clipchamp", "Multimédia", "Montage vidéo en ligne", ["11"], ["p:Clipchamp.Clipchamp"]],
  ["ZuneMusic", "Lecteur multimédia", "Multimédia", "Lecteur audio et vidéo moderne", ALL, ["p:Microsoft.ZuneMusic"], "Installez un autre lecteur, comme VLC."],
  ["WindowsMediaPlayer", "Windows Media Player (ancien)", "Multimédia", "Ancien lecteur", ALL, ["c:Media.WindowsMediaPlayer"]],
  ["ZuneVideo", "Films et TV", "Multimédia", "Lecteur de films", ALL, ["p:Microsoft.ZuneVideo"]],
  ["Photos", "Photos", "Multimédia", "Visionneuse d'images", ALL, ["p:Microsoft.Windows.Photos"], "Plus de visionneuse d'images par défaut."],
  ["Camera", "Caméra", "Multimédia", "Prise de vue", ALL, ["p:Microsoft.WindowsCamera"]],
  ["VoiceRecorder", "Magnétophone", "Multimédia", "Enregistreur vocal", ALL, ["p:Microsoft.WindowsSoundRecorder"]],
  ["Paint", "Paint", "Multimédia", "Dessin simple", ALL, ["c:Microsoft.Windows.MSPaint", "p:Microsoft.Paint"]],
  ["Paint3D", "Paint 3D", "Multimédia", "Dessin en 3D", ["10"], ["p:Microsoft.MSPaint"]],
  ["3DViewer", "Visionneuse 3D", "Multimédia", "Modèles 3D", ["10"], ["p:Microsoft.Microsoft3DViewer"]],
  ["XboxApps", "Applications Xbox", "Jeux", "Xbox, Game Bar et identité Xbox", ALL, ["p:Microsoft.Xbox.TCUI", "p:Microsoft.XboxApp", "p:Microsoft.XboxGameOverlay", "p:Microsoft.XboxGamingOverlay", "p:Microsoft.XboxIdentityProvider", "p:Microsoft.XboxSpeechToTextOverlay", "p:Microsoft.GamingApp"], "Les jeux du Microsoft Store et du Game Pass ne pourront plus se connecter."],
  ["GameAssist", "Edge Game Assist", "Jeux", "Navigateur en surimpression des jeux", ["11"], ["p:Microsoft.Edge.GameAssist"]],
  ["Solitaire", "Solitaire", "Jeux", "Jeux de cartes avec publicités", ALL, ["p:Microsoft.MicrosoftSolitaireCollection"]],
  ["Teams", "Teams personnel", "Communication", "Version grand public de Teams", ["11"], ["p:MicrosoftTeams", "p:MSTeams"], "La version professionnelle peut être réinstallée depuis les logiciels."],
  ["Outlook", "Outlook pour Windows", "Communication", "Nouvelle messagerie", ["11"], ["p:Microsoft.OutlookForWindows"]],
  ["MailCalendar", "Courrier et Calendrier", "Communication", "Ancienne messagerie", ALL, ["p:microsoft.windowscommunicationsapps"]],
  ["People", "Contacts", "Communication", "Carnet d'adresses", ALL, ["p:Microsoft.People"]],
  ["Skype", "Skype", "Communication", "Service arrêté par Microsoft", ["10"], ["p:Microsoft.SkypeApp"]],
  ["YourPhone", "Lien avec Windows", "Communication", "Relie un téléphone au PC", ALL, ["p:Microsoft.YourPhone"]],
  ["Copilot", "Copilot", "Assistants et suggestions", "Assistant de Microsoft", ["11"], ["p:Microsoft.Copilot"]],
  ["Cortana", "Cortana", "Assistants et suggestions", "Ancien assistant", ALL, ["p:Microsoft.549981C3F5F10"]],
  ["BingSearch", "Recherche Bing", "Assistants et suggestions", "Résultats web dans la recherche", ["11"], ["p:Microsoft.BingSearch"]],
  ["News", "Actualités", "Assistants et suggestions", "Fil MSN", ["11"], ["p:Microsoft.BingNews"]],
  ["Weather", "Météo", "Assistants et suggestions", "Prévisions MSN", ALL, ["p:Microsoft.BingWeather"]],
  ["GetStarted", "Astuces", "Assistants et suggestions", "Présentation de Windows", ALL, ["p:Microsoft.Getstarted"]],
  ["GetHelp", "Obtenir de l'aide", "Assistants et suggestions", "Support de Microsoft", ALL, ["p:Microsoft.GetHelp"], "Sert aussi aux utilitaires de résolution des problèmes de Windows 11."],
  ["FeedbackHub", "Hub de commentaires", "Assistants et suggestions", "Avis envoyés à Microsoft", ALL, ["p:Microsoft.WindowsFeedbackHub"]],
  ["Office365", "Microsoft 365", "Bureautique", "Raccourci vers Office en ligne", ALL, ["p:Microsoft.MicrosoftOfficeHub"]],
  ["OneNote", "OneNote pour Windows 10", "Bureautique", "Ancienne version de OneNote", ["10"], ["p:Microsoft.Office.OneNote"]],
  ["OneDrive", "OneDrive", "Bureautique", "Synchronisation de fichiers", ALL, ["x:OneDrive"], "Les dossiers ne seront plus sauvegardés en ligne."],
  ["ToDo", "To Do", "Bureautique", "Listes de tâches", ["11"], ["p:Microsoft.Todos"]],
  ["StickyNotes", "Pense-bêtes", "Bureautique", "Notes sur le bureau", ALL, ["p:Microsoft.MicrosoftStickyNotes"]],
  ["PowerAutomate", "Power Automate", "Bureautique", "Automatisation de tâches", ["11"], ["p:Microsoft.PowerAutomateDesktop"]],
  ["WordPad", "WordPad", "Bureautique", "Éditeur RTF, retiré depuis Windows 11 24H2", ALL, ["c:Microsoft.Windows.WordPad"]],
  ["Notepad", "Bloc-notes moderne", "Bureautique", "Éditeur de texte", ["11"], ["p:Microsoft.WindowsNotepad"], "L'ancien Bloc-notes prend sa place."],
  ["Maps", "Cartes", "Outils", "Cartes hors ligne", ALL, ["p:Microsoft.WindowsMaps"]],
  ["Clock", "Horloge", "Outils", "Alarmes et minuteur", ALL, ["p:Microsoft.WindowsAlarms"]],
  ["Calculator", "Calculatrice", "Outils", "Calculatrice", ALL, ["p:Microsoft.WindowsCalculator"], "Aucune autre calculatrice n'est fournie."],
  ["SnippingTool", "Capture d'écran", "Outils", "Captures d'écran", ALL, ["p:Microsoft.ScreenSketch", "f:Microsoft-SnippingTool", "c:Microsoft.Windows.SnippingTool"], "Le raccourci Win + Maj + S ne fonctionnera plus."],
  ["QuickAssist", "Assistance rapide", "Outils", "Aide à distance", ALL, ["c:App.Support.QuickAssist", "p:MicrosoftCorporationII.QuickAssist"]],
  ["StepsRecorder", "Enregistreur d'actions", "Outils", "Ancien outil de support", ALL, ["c:App.StepsRecorder"]],
  ["MathInputPanel", "Panneau de saisie mathématique", "Outils", "Écriture de formules", ALL, ["c:MathRecognizer"]],
  ["Family", "Famille", "Outils", "Contrôle parental", ["11"], ["p:MicrosoftCorporationII.MicrosoftFamily"]],
  ["MixedReality", "Réalité mixte", "Outils", "Casques Windows", ["10"], ["p:Microsoft.MixedReality.Portal"]],
  ["DevHome", "Dev Home", "Développement", "Abandonné par Microsoft", ["11"], ["p:Microsoft.Windows.DevHome"]],
  ["WindowsTerminal", "Terminal Windows", "Développement", "Terminal à onglets", ["11"], ["p:Microsoft.WindowsTerminal"], "L'ancienne console prend sa place."],
  ["PowerShellISE", "PowerShell ISE", "Développement", "Ancien éditeur de scripts", ALL, ["c:Microsoft.Windows.PowerShell.ISE"]],
  ["PowerShell2", "PowerShell 2.0", "Développement", "Version obsolète, déconseillée par Microsoft", ALL, ["f:MicrosoftWindowsPowerShellV2Root"]],
  ["InternetExplorer", "Internet Explorer", "Système", "Navigateur abandonné", ALL, ["c:Browser.InternetExplorer"]],
  ["Recall", "Recall", "Système", "Captures d'écran analysées par l'IA, sur les PC Copilot+", ["11"], ["f:Recall"]],
  ["Store", "Microsoft Store", "Système", "Boutique d'applications", ALL, ["p:Microsoft.WindowsStore", "p:Microsoft.StorePurchaseApp"], "Les applications et WinGet ne se mettront plus à jour, et le Store est difficile à réinstaller."],
].map(([id, name, category, text, win, steps, impact = ""]) => ({ id, name, category, text, win, steps, impact }));

const LIGHT = ["Clipchamp", "Solitaire", "News", "Weather", "BingSearch", "GetStarted", "FeedbackHub", "Office365", "Skype", "MixedReality", "3DViewer", "Paint3D", "People", "Maps", "Cortana", "Teams", "PowerShell2", "DevHome", "GameAssist"];
export const APP_PROFILES = {
  "Windows standard": [], "Windows allégé": [...LIGHT, "Copilot", "XboxApps", "ToDo", "PowerAutomate", "YourPhone", "Family", "MailCalendar", "ZuneVideo", "StepsRecorder", "MathInputPanel"],
  "Windows bureautique": ["Solitaire", "Clipchamp", "XboxApps", "GameAssist", "Skype", "MixedReality", "3DViewer", "Paint3D", "Cortana", "DevHome", "PowerShell2", "FeedbackHub", "GetStarted"],
  "Windows développement": LIGHT.filter(id => id !== "PowerShell2").concat("XboxApps", "MailCalendar", "Family"),
  "Windows professionnel": [...LIGHT, "XboxApps", "Family", "ZuneVideo", "MailCalendar"],
};

// kind f : Enable-WindowsOptionalFeature ; c : Add-WindowsCapability, téléchargé par Windows Update
export const FEATURES = [
  { id: "NetFx3", name: ".NET Framework 3.5", kind: "f", text: "Pour les logiciels anciens. Pris sur le support d'installation, sinon téléchargé." },
  { id: "Microsoft-Hyper-V-All", name: "Hyper-V", kind: "f", pro: true, virtual: true, text: "Machines virtuelles de Microsoft." },
  { id: "Containers-DisposableClientVM", name: "Windows Sandbox", kind: "f", pro: true, virtual: true, text: "Bureau jetable pour essayer un logiciel." },
  { id: "VirtualMachinePlatform", name: "Plateforme de machine virtuelle", kind: "f", virtual: true, text: "Nécessaire à WSL 2." },
  { id: "Microsoft-Windows-Subsystem-Linux", name: "WSL", kind: "f", needs: ["VirtualMachinePlatform"], text: "Linux dans Windows. Une distribution s'installe ensuite avec « wsl --install »." },
  { id: "HypervisorPlatform", name: "Plateforme de l'hyperviseur", kind: "f", virtual: true, text: "Pour VMware, VirtualBox ou les émulateurs Android à côté d'Hyper-V." },
  { id: "OpenSSH.Client", name: "Client OpenSSH", kind: "c", text: "Commandes ssh, scp et sftp. Présent d'origine sur la plupart des versions." },
  { id: "OpenSSH.Server", name: "Serveur OpenSSH", kind: "c", text: "Accepte des connexions SSH vers ce poste. Le service reste à démarrer." },
  { id: "TelnetClient", name: "Client Telnet", kind: "f", text: "Tests de ports et vieux équipements. Rien n'y est chiffré." },
  { id: "TFTP", name: "Client TFTP", kind: "f", text: "Transferts vers des équipements réseau." },
  { id: "IIS-WebServerRole", name: "Serveur web IIS", kind: "f", text: "Serveur web de Microsoft." },
  { id: "MediaPlayback", name: "Fonctionnalités multimédias", kind: "f", text: "Déjà actives, sauf sur les éditions N." },
  { id: "Rsat.ActiveDirectory.DS-LDS.Tools", name: "Outils Active Directory (RSAT)", kind: "c", pro: true, text: "Administration d'un domaine à distance." },
  { id: "Rsat.GroupPolicy.Management.Tools", name: "Gestion des stratégies de groupe (RSAT)", kind: "c", pro: true, text: "Console GPMC." },
];

// Préférences. reg : [clé, nom, type, valeur] ou fonction de la valeur choisie ; cmd : commandes ; HKCU s'applique à tous les futurs comptes.
// cmd et reg donnent des lignes valables dans PowerShell comme dans CMD ; ps : PowerShell seulement ; first : après la première connexion
// once : à faire dans la session de l'utilisateur, car Windows ignore ce réglage dans le profil par défaut ; explorer : relance l'Explorateur
const CV = "Software\\Microsoft\\Windows\\CurrentVersion", ADV = `HKCU\\${CV}\\Explorer\\Advanced`, THEME = `HKCU\\${CV}\\Themes\\Personalize`, POL = "HKLM\\SOFTWARE\\Policies\\Microsoft";
const dw = (key, name, value) => [key, name, "REG_DWORD", value];
const icon = (id, label, guid, shown = 1) => ({ id, group: "Icônes du bureau", section: "look", label, once: true, explorer: true, reg: [dw(`HKCU\\${CV}\\Explorer\\HideDesktopIcons\\NewStartPanel`, guid, 1 - shown)] });
const minutes = [["", "Par défaut de Windows"], ["5", "5 minutes"], ["10", "10 minutes"], ["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 heure"], ["0", "Jamais"]];
export const TWEAKS = [
  { id: "theme", section: "look", group: "Couleurs", label: "Mode", options: [["", "Par défaut de Windows"], ["dark", "Sombre"], ["light", "Clair"]], once: true, explorer: true, reg: v => ["SystemUsesLightTheme", "AppsUseLightTheme"].map(name => dw(THEME, name, v === "light" ? 1 : 0)) },
  { id: "noTransparency", section: "look", group: "Couleurs", label: "Désactiver la transparence", help: "Allège l'affichage sur les PC modestes et les machines virtuelles.", once: true, reg: [dw(THEME, "EnableTransparency", 0)] },
  { id: "taskbarLeft", section: "look", group: "Barre des tâches et menu Démarrer", win: ["11"], label: "Aligner la barre des tâches à gauche", reg: [dw(ADV, "TaskbarAl", 0)] },
  { id: "search", section: "look", group: "Barre des tâches et menu Démarrer", label: "Recherche dans la barre des tâches", options: [["", "Par défaut de Windows"], ["0", "Masquée"], ["1", "Icône seule"], ["2", "Zone de saisie"]], once: true, explorer: true, reg: v => [dw(`HKCU\\${CV}\\Search`, "SearchboxTaskbarMode", +v)] },
  { id: "noTaskView", section: "look", group: "Barre des tâches et menu Démarrer", label: "Masquer le bouton Vue des tâches", reg: [dw(ADV, "ShowTaskViewButton", 0)] },
  { id: "noWidgets", section: "look", group: "Barre des tâches et menu Démarrer", label: "Retirer les widgets", help: "Actualités et météo dans la barre des tâches. Appliqué par une stratégie : l'utilisateur ne peut pas les remettre.", reg: [dw(`${POL}\\Dsh`, "AllowNewsAndInterests", 0), dw(`${POL}\\Windows\\Windows Feeds`, "EnableFeeds", 0)] },
  { id: "endTask", section: "look", group: "Barre des tâches et menu Démarrer", win: ["11"], label: "Ajouter « Fin de tâche » au clic droit", reg: [dw(`${ADV}\\TaskbarDeveloperSettings`, "TaskbarEndTask", 1)] },
  { id: "emptyStart", section: "look", group: "Barre des tâches et menu Démarrer", win: ["11"], label: "Vider les épingles du menu Démarrer", help: "L'utilisateur ne pourra pas épingler durablement ses propres applications tant que cette stratégie est en place.", advanced: true, ps: "$key = 'HKLM:\\SOFTWARE\\Microsoft\\PolicyManager\\current\\device\\Start'\nNew-Item -Path $key -Force | Out-Null\nSet-ItemProperty -LiteralPath $key -Name 'ConfigureStartPins' -Value '{\"pinnedList\":[]}' -Type String" },
  icon("iconPC", "Afficher Ce PC", "{20d04fe0-3aea-1069-a2d8-08002b30309d}"), icon("iconFiles", "Afficher le dossier de l'utilisateur", "{59031a47-3f72-44a7-89c5-5595fe6b30ee}"),
  icon("iconNetwork", "Afficher Réseau", "{f02c1a0d-be21-4350-88b0-7367fc96ef3c}"), icon("iconPanel", "Afficher le Panneau de configuration", "{5399e694-6ce5-4d6c-8fce-1d8870fdcba0}"),
  icon("noRecycleBin", "Masquer la Corbeille", "{645ff040-5081-101b-9f08-00aa002f954e}", 0),
  { id: "showExtensions", section: "look", group: "Explorateur de fichiers", recommended: true, label: "Afficher les extensions des fichiers", help: "Aide à repérer un faux document, comme « facture.pdf.exe ».", reg: [dw(ADV, "HideFileExt", 0)] },
  { id: "hiddenFiles", section: "look", group: "Explorateur de fichiers", label: "Fichiers cachés", options: [["", "Masqués (par défaut)"], ["hidden", "Affichés"], ["system", "Affichés, fichiers système compris"]], reg: v => [dw(ADV, "Hidden", 1), ...(v === "system" ? [dw(ADV, "ShowSuperHidden", 1)] : [])] },
  { id: "launchPC", section: "look", group: "Explorateur de fichiers", label: "Ouvrir l'Explorateur sur Ce PC", once: true, reg: [dw(ADV, "LaunchTo", 1)] },
  { id: "noRecent", section: "look", group: "Explorateur de fichiers", label: "Masquer les fichiers récents et les dossiers fréquents", reg: [dw(`HKCU\\${CV}\\Explorer`, "ShowRecent", 0), dw(`HKCU\\${CV}\\Explorer`, "ShowFrequent", 0), dw(ADV, "Start_TrackDocs", 0)] },
  { id: "classicMenu", section: "look", group: "Explorateur de fichiers", win: ["11"], label: "Retrouver l'ancien menu du clic droit", once: true, explorer: true, reg: [["HKCU\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32", null, "REG_SZ", null]] },
  { id: "noNotifications", section: "look", group: "Notifications et saisie", label: "Désactiver les notifications des applications", help: "Les messages et rappels ne s'afficheront plus. L'utilisateur peut les remettre dans Paramètres.", reg: [dw(`HKCU\\${CV}\\PushNotifications`, "ToastEnabled", 0)] },
  { id: "numLock", section: "look", group: "Notifications et saisie", label: "Activer le pavé numérique au démarrage", reg: [["HKCU\\Control Panel\\Keyboard", "InitialKeyboardIndicators", "REG_SZ", "2"], ["HKU\\.DEFAULT\\Control Panel\\Keyboard", "InitialKeyboardIndicators", "REG_SZ", "2"]] },
  { id: "noMouseAcceleration", section: "look", group: "Notifications et saisie", label: "Désactiver l'accélération de la souris", reg: ["MouseSpeed", "MouseThreshold1", "MouseThreshold2"].map(name => ["HKCU\\Control Panel\\Mouse", name, "REG_SZ", "0"]) },
  { id: "noStickyKeys", section: "look", group: "Notifications et saisie", label: "Désactiver le raccourci des touches rémanentes", help: "Cinq appuis sur Maj n'ouvrent plus la question d'accessibilité.", reg: [["HKCU\\Control Panel\\Accessibility\\StickyKeys", "Flags", "REG_SZ", "10"]] },

  { id: "noSuggestions", section: "privacy", group: "Suggestions et publicité", recommended: true, label: "Désactiver les suggestions et applications sponsorisées", help: "Le menu Démarrer ne propose plus d'installer des jeux ou des essais. La stratégie associée n'agit pleinement que sur Entreprise et Éducation.", reg: [...["ContentDeliveryAllowed", "OEMPreInstalledAppsEnabled", "PreInstalledAppsEnabled", "PreInstalledAppsEverEnabled", "SilentInstalledAppsEnabled", "SoftLandingEnabled", "SubscribedContentEnabled", "SubscribedContent-310093Enabled", "SubscribedContent-338387Enabled", "SubscribedContent-338388Enabled", "SubscribedContent-338389Enabled", "SubscribedContent-338393Enabled", "SubscribedContent-353694Enabled", "SubscribedContent-353696Enabled", "SubscribedContent-353698Enabled", "SystemPaneSuggestionsEnabled"].map(name => dw(`HKCU\\${CV}\\ContentDeliveryManager`, name, 0)), dw(`${POL}\\Windows\\CloudContent`, "DisableWindowsConsumerFeatures", 1)] },
  { id: "noAdId", section: "privacy", group: "Suggestions et publicité", recommended: true, label: "Désactiver l'identifiant de publicité", help: "Les publicités restent, mais ne sont plus personnalisées par application.", reg: [dw(`HKCU\\${CV}\\AdvertisingInfo`, "Enabled", 0), dw(`${POL}\\Windows\\AdvertisingInfo`, "DisabledByGroupPolicy", 1)] },
  { id: "noTailored", section: "privacy", group: "Suggestions et publicité", recommended: true, label: "Désactiver les expériences personnalisées", help: "Microsoft n'utilise plus les données de diagnostic pour ses conseils et recommandations.", reg: [dw(`HKCU\\${CV}\\Privacy`, "TailoredExperiencesWithDiagnosticDataEnabled", 0)] },
  { id: "noBing", section: "privacy", group: "Suggestions et publicité", label: "Retirer les résultats web de la recherche", help: "La recherche du menu Démarrer se limite au PC.", reg: [dw("HKCU\\Software\\Policies\\Microsoft\\Windows\\Explorer", "DisableSearchBoxSuggestions", 1)] },
  { id: "noEdgeWelcome", section: "privacy", group: "Suggestions et publicité", label: "Sauter l'accueil de Microsoft Edge", reg: [dw(`${POL}\\Edge`, "HideFirstRunExperience", 1)] },
  { id: "minTelemetry", section: "privacy", group: "Données envoyées à Microsoft", label: "Limiter le diagnostic aux données obligatoires", help: "Paramètres affichera « géré par votre organisation ».", reg: [dw(`${POL}\\Windows\\DataCollection`, "AllowTelemetry", 1)] },
  { id: "noActivity", section: "privacy", group: "Données envoyées à Microsoft", label: "Désactiver l'historique d'activité", reg: ["EnableActivityFeed", "PublishUserActivities", "UploadUserActivities"].map(name => dw(`${POL}\\Windows\\System`, name, 0)) },
  { id: "noFeedback", section: "privacy", group: "Données envoyées à Microsoft", label: "Ne plus demander d'avis sur Windows", reg: [dw("HKCU\\Software\\Microsoft\\Siuf\\Rules", "NumberOfSIUFInPeriod", 0)] },
  { id: "noLocation", section: "privacy", group: "Données envoyées à Microsoft", label: "Désactiver la localisation", help: "Localiser mon appareil, la météo locale et le fuseau horaire automatique ne marcheront plus.", reg: [dw(`${POL}\\Windows\\LocationAndSensors`, "DisableLocation", 1)] },
  { id: "noRecall", section: "privacy", group: "Données envoyées à Microsoft", win: ["11"], label: "Interdire les captures de Recall", help: "Concerne les PC Copilot+.", reg: [dw(`${POL}\\Windows\\WindowsAI`, "DisableAIDataAnalysis", 1)] },
  { id: "noBackgroundApps", section: "privacy", group: "Données envoyées à Microsoft", label: "Bloquer les applications du Store en arrière-plan", help: "Économise la batterie, mais les messageries du Store ne préviendront plus.", reg: [dw(`${POL}\\Windows\\AppPrivacy`, "LetAppsRunInBackground", 2)] },
  { id: "plan", section: "privacy", group: "Alimentation", label: "Mode d'alimentation", options: [["", "Par défaut de Windows"], ["SCHEME_BALANCED", "Équilibré"], ["SCHEME_MIN", "Performances élevées"], ["SCHEME_MAX", "Économie d'énergie"]], cmd: v => [`powercfg.exe /setactive ${v}`] },
  { id: "screenOff", section: "privacy", group: "Alimentation", label: "Éteindre l'écran, sur secteur", options: minutes, cmd: v => [`powercfg.exe /change monitor-timeout-ac ${v}`] },
  { id: "sleep", section: "privacy", group: "Alimentation", label: "Mise en veille, sur secteur", options: minutes, cmd: v => [`powercfg.exe /change standby-timeout-ac ${v}`] },
  { id: "noHibernate", section: "privacy", group: "Alimentation", label: "Désactiver la veille prolongée", help: "Libère plusieurs gigaoctets. Un portable vidé pendant une veille perdra le travail en cours.", cmd: ["powercfg.exe /hibernate off"] },
  { id: "noFastStartup", section: "privacy", group: "Alimentation", label: "Désactiver le démarrage rapide", help: "Chaque arrêt est complet : utile en double démarrage et pour appliquer les mises à jour.", reg: [dw("HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power", "HiberbootEnabled", 0)] },
  { id: "noAutoReboot", section: "privacy", group: "Préférences système", label: "Ne pas redémarrer pour une mise à jour si une session est ouverte", help: "Les mises à jour continuent de s'installer ; redémarrez vous-même régulièrement.", reg: [dw(`${POL}\\Windows\\WindowsUpdate\\AU`, "AUOptions", 4), dw(`${POL}\\Windows\\WindowsUpdate\\AU`, "NoAutoRebootWithLoggedOnUsers", 1)] },
  { id: "restore", section: "privacy", group: "Préférences système", label: "Activer les points de restauration", first: true, ps: "Enable-ComputerRestore -Drive 'C:\\'" },
  { id: "longPaths", section: "privacy", group: "Préférences système", label: "Autoriser les chemins de plus de 260 caractères", reg: [dw("HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem", "LongPathsEnabled", 1)] },
  { id: "remoteSigned", section: "privacy", group: "Préférences système", label: "Autoriser les scripts PowerShell locaux", help: "Règle RemoteSigned : un script téléchargé doit toujours être signé.", reg: [["HKLM\\SOFTWARE\\Microsoft\\PowerShell\\1\\ShellIds\\Microsoft.PowerShell", "ExecutionPolicy", "REG_SZ", "RemoteSigned"]] },
  { id: "rdp", section: "privacy", group: "Préférences système", pro: true, label: "Activer le Bureau à distance", help: "Ouvre le port 3389 dans le pare-feu. À réserver aux comptes avec un mot de passe solide.", reg: [dw("HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server", "fDenyTSConnections", 0)], cmd: ['netsh.exe advfirewall firewall set rule group="@FirewallAPI.dll,-28752" new enable=yes'] },
  { id: "ping", section: "privacy", group: "Préférences système", label: "Répondre au ping", help: "Permet à la Supervision de NetOpsKit de voir ce poste.", cmd: ['netsh.exe advfirewall firewall add rule name="Ping IPv4" "protocol=icmpv4:8,any" dir=in action=allow', 'netsh.exe advfirewall firewall add rule name="Ping IPv6" "protocol=icmpv6:128,any" dir=in action=allow'] },
  { id: "noAutoRun", section: "privacy", group: "Préférences système", label: "Bloquer l'exécution automatique des clés USB", help: "Protection supplémentaire contre les clés piégées.", reg: [dw(`HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer`, "NoDriveTypeAutoRun", 255)] },
  { id: "passwordForever", section: "privacy", group: "Préférences système", label: "Ne jamais faire expirer les mots de passe locaux", help: "Windows les fait expirer au bout de 42 jours.", cmd: ["net.exe accounts /maxpwage:unlimited"] },
];
export const findTweak = id => TWEAKS.find(tweak => tweak.id === id);
const lines = (item, value) => !item ? [] : typeof item === "function" ? item(value) : item;
/** Commandes d'une préférence : pour la machine et pour l'utilisateur (hive : racine du registre à utiliser pour ce dernier) */
export function tweakCommands(tweak, value, hive = "HKCU") {
  const machine = [], user = [];
  for (const [key, name, type, data] of lines(tweak.reg, value)) {
    const mine = key.startsWith("HKCU\\");
    (mine ? user : machine).push(`reg.exe add "${mine ? hive + key.slice(4) : key}" ${name === null ? "/ve" : `/v "${name}"`} /t ${type}${data === null ? "" : ` /d "${data}"`} /f`);
  }
  machine.push(...lines(tweak.cmd, value));
  return { machine, user };
}

// Moments d'exécution d'un script
export const PHASES = {
  pe: { label: "Avant l'installation (Windows PE)", types: ["cmd"], rights: "Système, dans le mini-Windows du support d'installation", limits: "Ni PowerShell, ni WinGet. Le disque peut ne pas exister encore. Lignes de 200 caractères au plus.", network: "Selon les pilotes du support", winget: false, profile: "Aucun profil n'existe." },
  system: { label: "Configuration du système, avant les comptes", types: ["ps1", "cmd", "bat", "reg"], rights: "Système, tous les droits", limits: "Aucune fenêtre interactive : un script qui attend une réponse bloque l'installation.", network: "Souvent, en Ethernet", winget: false, profile: "HKCU désigne le compte Système, pas les utilisateurs." },
  defaultuser: { label: "Modèle des futurs comptes", types: ["ps1", "cmd", "bat", "reg"], rights: "Système, tous les droits", limits: "Le registre du profil par défaut est chargé dans HKU\\DefaultUser : écrivez là plutôt que dans HKCU.", network: "Souvent, en Ethernet", winget: false, profile: "S'applique à tous les comptes créés ensuite." },
  firstlogon: { label: "Première connexion", types: ["ps1", "cmd", "bat", "reg"], rights: "Premier compte connecté, élevé s'il est administrateur", limits: "Une seule fois, avant l'affichage du bureau. Avec un compte standard, Windows demande une confirmation.", network: "Oui, si le poste est connecté", winget: true, profile: "HKCU désigne ce premier compte seulement." },
  useronce: { label: "Première connexion de chaque compte", types: ["ps1", "cmd", "bat", "reg"], rights: "L'utilisateur, sans élévation", limits: "Pas de modification du système.", network: "Oui, si le poste est connecté", winget: true, profile: "HKCU désigne le compte qui se connecte." },
};
