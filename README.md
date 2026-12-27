<div align="center">
  <img src="assets/banniere.png" alt="NetOpsKit : votre réseau, dans un seul onglet">
</div>

<h1 align="center">NetOpsKit Web — la boîte à outils de l'administrateur réseau</h1>

<p align="center"><i>« Un terminal ici, un serveur TFTP là, trois fichiers de configuration sur le bureau… »</i></p>

<div align="center">

<a href="LICENSE">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Licence-Apache_2.0-blue?style=for-the-badge&amp;labelColor=30363d"/>
    <img src="https://img.shields.io/badge/Licence-Apache_2.0-blue?style=for-the-badge" alt="Licence Apache 2.0"/>
  </picture>
</a>
<a href="https://github.com/Cyber-Lex/NetOpsKit_Web/stargazers">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/github/stars/Cyber-Lex/NetOpsKit_Web?style=for-the-badge&amp;color=yellow&amp;label=Étoiles&amp;labelColor=30363d"/>
    <img src="https://img.shields.io/github/stars/Cyber-Lex/NetOpsKit_Web?style=for-the-badge&amp;color=yellow&amp;label=Étoiles" alt="Étoiles"/>
  </picture>
</a>
<a href="https://github.com/Cyber-Lex/NetOpsKit_Web/actions/workflows/image.yml">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/github/actions/workflow/status/Cyber-Lex/NetOpsKit_Web/image.yml?branch=main&amp;style=for-the-badge&amp;label=Image&amp;labelColor=30363d"/>
    <img src="https://img.shields.io/github/actions/workflow/status/Cyber-Lex/NetOpsKit_Web/image.yml?branch=main&amp;style=for-the-badge&amp;label=Image" alt="État de la construction de l'image"/>
  </picture>
</a>

<br/>

<a href="https://github.com/Cyber-Lex/NetOpsKit_Web/pkgs/container/netopskit_web">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Docker-amd64_|_arm64-2496ED?style=for-the-badge&amp;logo=docker&amp;logoColor=white&amp;labelColor=30363d"/>
    <img src="https://img.shields.io/badge/Docker-amd64_|_arm64-2496ED?style=for-the-badge&amp;logo=docker&amp;logoColor=white" alt="Image Docker amd64 et arm64"/>
  </picture>
</a>
<a href="docs/guide.md#playbooks-ansible">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Ansible-inclus-EE0000?style=for-the-badge&amp;logo=ansible&amp;logoColor=white&amp;labelColor=30363d"/>
    <img src="https://img.shields.io/badge/Ansible-inclus-EE0000?style=for-the-badge&amp;logo=ansible&amp;logoColor=white" alt="Ansible inclus"/>
  </picture>
</a>
<a href="docs/guide.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Guide-docs-6f7f4f?style=for-the-badge&amp;labelColor=30363d"/>
    <img src="https://img.shields.io/badge/Guide-docs-6f7f4f?style=for-the-badge" alt="Guide"/>
  </picture>
</a>

</div>

---

![Carte de supervision](assets/supervision.png)

<table>
  <tr>
    <td><img src="assets/ansible.png" alt="Éditeur de playbooks Ansible"></td>
    <td><img src="assets/terminal.png" alt="Terminal SSH dans le navigateur"></td>
  </tr>
</table>

---

## Installer

**Il faut** [Docker](https://docs.docker.com/get-docker/) avec Docker Compose. Rien à configurer : l'image est déjà construite, pour Intel, AMD et ARM.

**Linux et macOS**

```sh
curl -fsSL https://raw.githubusercontent.com/Cyber-Lex/NetOpsKit_Web/main/installer.sh -o installer.sh
sh installer.sh
```

L'adresse et le mot de passe s'affichent à la fin. Pour ouvrir NetOpsKit aux autres postes du réseau : `sh installer.sh --reseau`.

**Windows, ou avec Docker Compose directement**

```sh
git clone https://github.com/Cyber-Lex/NetOpsKit_Web.git
cd NetOpsKit_Web
docker compose up -d
docker compose logs      # affiche le mot de passe
```

Ouvrir ensuite <https://localhost:8080>. Le certificat est auto-signé : le navigateur affiche un avertissement au premier accès.

**Mettre à jour**, dans le dossier d'installation. Les données et les réglages sont conservés :

```sh
docker compose pull && docker compose up -d
```

→ **[Guide complet](docs/guide.md)** · **[Serveur sans Internet](docs/guide.md#serveur-sans-internet)**

---

## Qu'est-ce que NetOpsKit ?

Un seul conteneur qui réunit les outils du quotidien pour gérer des routeurs, des switches et des pare-feu : s'y connecter, préparer leur configuration, les sauvegarder, les mettre à jour et les surveiller. Tout se passe dans le navigateur, et vos données restent sur votre machine.

| Outil | Ce qu'il fait |
|-------|---------------|
| **SSH** et **Console** | Terminal dans le navigateur, port série compris, avec injection de configurations longues |
| **Base**, **Switch**, **CME**, **Stormshield** | Génèrent une configuration prête à injecter à partir d'un formulaire |
| **Maintenance** | Sauvegarde, restaure et réinitialise, à la demande ou à heure fixe |
| **Mise à jour** | Envoie et installe une image IOS |
| **TFTP** et **Syslog** | Serveurs intégrés, à démarrer d'un clic |
| **Supervision** | Carte du réseau, découverte par scan et état en direct par ping ; une adresse IP suffit |
| **Ansible** | Écrit, vérifie, simule et lance des playbooks sur l'inventaire |
| **Déploiement Windows** | Prépare une installation automatique de Windows 10 ou 11 : comptes, réglages, logiciels et scripts |

---

## Pourquoi NetOpsKit ?

**Prêt tout de suite.** Une commande, un conteneur, aucune base de données à installer.

**Un seul inventaire.** L'équipement ajouté une fois sert au terminal, aux sauvegardes, à la carte et aux playbooks.

**Rapide.** Les playbooks traitent 20 équipements en parallèle : 41 équipements simulés en moins de 6 secondes.

**Prudent.** HTTPS obligatoire, identifiants chiffrés, refus d'un équipement dont la clé SSH a changé, conteneur sans droits d'administrateur.

---

## Architecture

```mermaid
flowchart LR
  N[Navigateur] -- "HTTPS 8080" --> A
  subgraph C[Conteneur NetOpsKit]
    A[Serveur FastAPI] --> T[Tâches et terminaux]
    A --> P[Ansible]
    A --> D[(Volume /data<br/>SQLite, sauvegardes)]
  end
  T -- "SSH, série, ping" --> E[Équipements]
  P -- SSH --> E
  E -- "TFTP 69, Syslog 514" --> C
```

`netopskit/` contient le serveur en Python, `static/` l'interface en JavaScript, sans étape de construction.

---

## Documentation

| Sujet | Page |
|-------|------|
| Mot de passe, ports, HTTPS | [Réglages](docs/guide.md#réglages) |
| Ouvrir l'accès au réseau | [Accès depuis d'autres postes](docs/guide.md#accès-depuis-dautres-postes) |
| Câble console | [Console série](docs/guide.md#console-série) |
| Groupes, modèles et collections | [Playbooks Ansible](docs/guide.md#playbooks-ansible) |
| Installer Windows automatiquement | [Déploiement Windows](docs/guide.md#déploiement-windows) |
| Copier et restaurer les données | [Données](docs/guide.md#données) |

---

## Contribuer

```sh
git clone https://github.com/Cyber-Lex/NetOpsKit_Web.git
cd NetOpsKit_Web
docker compose up -d --build      # construit l'image depuis vos sources
node --test tests/*.test.mjs      # vérifie le module Windows (Node 22 ou plus récent)
```

Signalez un problème ou proposez une idée dans les [issues](https://github.com/Cyber-Lex/NetOpsKit_Web/issues). N'y collez ni mot de passe, ni configuration réelle.

---

## Avertissement

N'utilisez NetOpsKit que sur des équipements que vous avez le droit d'administrer. Il peut les réinitialiser ou changer leur configuration : essayez d'abord hors production. Ne l'exposez pas sur Internet. L'auteur n'est pas responsable de l'usage qui en est fait.

---

## Licence

[Apache 2.0](LICENSE). Copyright 2026 **CyberLex**.
