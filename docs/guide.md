# Guide de NetOpsKit Web

Pour installer, voir la [page d'accueil](../README.md#installer).
## Mot de passe

Il est tiré au sort au premier démarrage : `docker compose logs` l'affiche. Pour le choisir soi-même, remplir `NETOPSKIT_PASSWORD` dans `.env` avant ce premier démarrage.

## Réglages

Ils sont dans le fichier `.env`, à créer en copiant `.env.example`. Relancer ensuite `docker compose up -d`.

Si le port 69 ou 514 est déjà pris sur la machine, changer `NETOPSKIT_TFTP` ou `NETOPSKIT_SYSLOG`. TFTP et Syslog se démarrent depuis l'interface, ou automatiquement (Paramètres).

## HTTPS

NetOpsKit ne répond qu'en HTTPS. Son certificat est auto-signé : le navigateur affiche un avertissement au premier accès. Pour utiliser le vôtre, remplacez `tls.crt` et `tls.key` dans le volume, puis redémarrez.

## Accès depuis d'autres postes

Par défaut, l'interface n'est visible que depuis la machine elle-même. Pour l'ouvrir au réseau, dans `.env` :

```
NETOPSKIT_BIND=0.0.0.0
```

N'exposez pas NetOpsKit sur Internet : qui a le mot de passe peut réinitialiser vos équipements.

## Console série

- **Câble sur votre poste** : Chrome ou Edge. Le navigateur demande quel port utiliser.
- **Câble sur le serveur** (Linux) : décommenter `devices` dans `compose.yaml`.

## Playbooks Ansible

L'outil Ansible crée, importe, vérifie et lance des playbooks sur les équipements cochés dans l'inventaire. NetOpsKit fournit l'adresse et les identifiants ; `hosts:` accepte `all`, `cisco` ou un type (`routeur`, `switch`, `switch_l3`, `firewall`, `serveur`, `pc`, `autre`).

- Collections fournies : `cisco.ios`, `ansible.netcommon`, `ansible.utils`, `ansible.posix`. Pour en ajouter une, complétez la ligne `ansible-galaxy` du `Dockerfile`, puis `docker compose up -d --build`.
- « Simulation » correspond à `--check --diff`. Les commandes `show` sont exécutées quand même.
- Un playbook peut exécuter des commandes dans le conteneur de NetOpsKit, et donc y lire tous les identifiants enregistrés. N'importez que des playbooks de confiance.

## Déploiement Windows

Prépare un fichier `autounattend.xml` pour Windows 10 ou 11, avec comptes, réglages, logiciels et scripts.

1. Partez d'un modèle ou d'une configuration vide, puis parcourez les rubriques. Le mode avancé ajoute des réglages sans perdre les autres.
2. Dans « Résumé et génération », corrigez les erreurs et téléchargez le pack ZIP.
3. Copiez `autounattend.xml` et `Resources/` à la racine de la clé USB d'installation. Pour une VM, mettez-les dans une petite image ISO branchée en second lecteur.
4. Essayez d'abord dans une VM neuve : disque vide de 64 Go, 4 Go de mémoire, UEFI, Secure Boot et TPM virtuel. Les journaux sont dans `C:\Windows\Setup\Scripts` et `C:\Windows\Panther`.

- Par défaut, le disque se choisit à la main. L'effacement automatique demande une confirmation à chaque export, et refuse un disque USB ou un disque déjà partitionné.
- Les mots de passe et la clé de produit restent dans le navigateur : ils ne sont ni enregistrés, ni mis dans le JSON. Le fichier XML, lui, les contient de façon lisible, même encodés : effacez-le de la clé après usage.
- N'écrivez pas de mot de passe dans un script : son texte est enregistré tel quel, chiffré sur le serveur mais lisible dans le brouillon du navigateur et dans les exports.
- Dans un XML importé, les mots de passe et les commandes qui semblent en contenir sont vidés à l'enregistrement. L'export est alors bloqué : importez de nouveau l'original, ou retirez ces éléments.
- NetOpsKit n'exécute aucun script. Il signale les commandes courantes qui effacent un disque, mais ne juge pas le reste : relisez tout fichier venu d'ailleurs.

## Données

Tout est dans le volume `donnees` (`/data`) : base SQLite, sauvegardes, fichiers TFTP, journaux Syslog. Les mots de passe, les clés SSH, les configurations générées, les playbooks et les éléments du déploiement Windows y sont chiffrés avec `/data/secret.key` ; sans ce fichier ils sont perdus, copiez donc le volume entier :

```sh
docker compose stop
docker run --rm -v netopskit_donnees:/data -v "$PWD":/copie alpine tar czf /copie/netopskit-donnees.tgz -C /data .
docker compose start
```

Cette copie et les sauvegardes d'équipements contiennent des secrets : gardez-les en lieu sûr.

Pour écrire les sauvegardes sur un NAS, montez-le sur la machine puis décommentez la ligne correspondante de `compose.yaml`. Le compte n° 1000 doit pouvoir y écrire.

## À savoir

- **Docker Desktop et OrbStack (Mac, Windows)** : Syslog voit tous les messages arriver de l'adresse interne de Docker, pas de celle de l'équipement. Pour distinguer les équipements, utilisez un serveur Linux.
- **Clé SSH changée** : NetOpsKit retient la clé de chaque équipement et refuse la connexion si elle change. Après un remplacement, utilisez « Oublier la clé SSH » dans l'inventaire.
- **Restaurer une sauvegarde** ajoute ses commandes à la configuration en place, sans effacer le reste.
- Les cartes `.netmap` du logiciel de bureau s'importent dans Supervision.

## Serveur sans Internet

Sur une machine connectée, `sh livrer.sh` crée dans `dist/` un kit par type de processeur : `netopskit-amd64.tar` (Intel, AMD) et `netopskit-arm64.tar`. Copier le bon sur le serveur, puis :

```sh
tar xf netopskit-amd64.tar && cd netopskit
sh installer.sh --reseau
```
