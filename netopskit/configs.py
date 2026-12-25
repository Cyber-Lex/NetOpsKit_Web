"""Générateurs de configuration : Base, Switch, CME et Stormshield"""
import ipaddress
import re
from datetime import datetime

import jinja2

BASE_TEMPLATE = jinja2.Template("""
enable
clock set {{ current_time }}

conf t
hostname {{ hostname }}
enable secret {{ enable_secret }}
username {{ username }} privilege 15 secret {{ user_secret }}
{% if disable_cdp %}
no cdp run
{% endif %}
{% if disable_domain_lookup %}
no ip domain-lookup
{% endif %}
{% if disable_http %}
no ip http server
no ip http secure-server
ip scp server enable
{% endif %}

line con 0
 login local
 logging synchronous

line vty 0 4
 transport input ssh
 transport output ssh
 login local
 exec-timeout 5 0
 crypto key generate rsa label {{ rsa_label }} modulus {{ rsa_size }}
 ip ssh version {{ ssh_version }}

line vty 5 15
 transport input none
 transport output none
 exec-timeout 0 1


banner motd ^
{{ banner_text }}
^
""")

# Préfixe des ports, modèle, nombres de ports proposés, précision affichée après « ports »
CATALYST = (
    ("Fa0/", "2960", "24 48", ""),
    ("Gi0/", "2960G", "24", " SFP"),
    ("Gi1/0/", "2960S", "24 48", ""),
    ("Gi1/0/", "2960-X", "24 48", ""),
    ("Gi1/0/", "2960-XR", "24 48", ", Layer 3"),
    ("Gi0/", "2960-L", "24 48", ""),
    ("Fa0/", "2960-Plus", "24 48", ""),
    ("Fa0/", "3560", "24 48", ""),
    ("Gi0/", "3560E", "24 48", ""),
    ("Gi0/", "3560G", "24", " SFP"),
    ("Gi0/", "3560X", "24 48", ", Layer 3"),
    ("Gi0/", "3560-CX", "8 12", ", Layer 3"),
    ("Gi1/0/", "3650", "24 48", ", Layer 3"),
    ("Gi1/0/", "3750", "24 48", ", Layer 3"),
    ("Gi1/0/", "3750-E", "24 48", ", Layer 3"),
    ("Gi1/0/", "3750-X", "24 48", ", Layer 3"),
    ("Gi1/0/", "3850", "24 48", ", Layer 3"),
    ("Gi1/1/", "3850", "24", " SFP, Layer 3"),
    ("Gi1/1/", "4500", "24 48", ", Layer 3"),
    ("Te1/1/", "4500-X", "16 24 32 40", " SFP+, Layer 3"),
    ("Te1/1/", "4900M", "8", " SFP+, Layer 3"),
    ("Gi1/1/", "4948", "48", ", Layer 3"),
    ("Gi1/1/", "4948E", "48", ", Layer 3"),
    ("Gi1/1/", "6500", "24 48", ", Layer 3"),
    ("SFP1/1/", "6500", "24", " SFP, Layer 3"),
    ("Gi1/1/", "6800", "24 48", ", Layer 3"),
    ("Te1/1/", "6800", "24", " SFP+, Layer 3"),
    ("Gi1/0/", "9200", "24 48", ""),
    ("SFP1/0/", "9200", "24", " SFP"),
    ("Gi1/0/", "9200L", "24 48", ""),
    ("Gi1/0/", "9300", "24 48", ", Layer 3"),
    ("SFP1/0/", "9300", "24", " SFP, Layer 3"),
    ("Gi1/0/", "9300L", "24 48", ", Layer 3"),
    ("Gi1/0/", "9300X", "24 48", ", Layer 3"),
    ("Gi1/0/", "9400", "24 48", ", Layer 3"),
    ("SFP1/0/", "9400", "24", " SFP, Layer 3"),
    ("Te1/0/", "9500", "16 24 40", " SFP+, Layer 3"),
    ("Hu1/0/", "9500", "24", " QSFP, Layer 3"),
    ("Gi1/0/", "9600", "24 48", ", Layer 3"),
    ("Te1/0/", "9600", "24", " SFP+, Layer 3"),
    ("Gi1/0/", "C9200L-24T-4G", "24", ""),
    ("Gi1/0/", "C9200L-48T-4G", "48", ""),
    ("Gi1/0/", "C9300-24T", "24", ""),
    ("Gi1/0/", "C9300-48T", "48", ""),
    ("Te1/0/", "C9400-LC-24XS", "24", " SFP+"),
    ("Gi1/0/", "C9400-LC-48UX", "48", " MultiGig"),
    ("Te1/0/", "C9500-16X", "16", " SFP+"),
    ("Te1/0/", "C9500-24Y4C", "24", " SFP28"),
    ("Hu1/0/", "C9500-32C", "32", " QSFP"),
    ("Hu1/0/", "C9600-LC-24C", "24", " QSFP"),
    ("Te1/0/", "C9600-LC-48YL", "48", " SFP+"),
    ("Gi0/", "2960C-8TC-L", "8", ""),
    ("Gi0/", "2960C-12PC-L", "12", ""),
    ("Gi0/", "2960C-8PC-L", "8", ""),
    ("Gi0/", "2960C-12TC-L", "12", ""),
    ("Gi0/", "1000", "8 16 24 48", ""),
    ("Gi1/0/", "2960XR", "24 48", ""),
    ("Gi0/", "3560CX", "8 12", ""),
    ("Gi1/0/", "3650-24TD", "24", ""),
    ("Gi1/0/", "3650-48TD", "48", ""),
    ("Gi1/0/", "3850-24T", "24", ""),
    ("Gi1/0/", "3850-48T", "48", ""),
    ("Te1/1/", "4500X-16", "16", ""),
    ("Te1/1/", "4500X-32", "32", ""),
    ("Te1/0/", "9500-40X", "40", ""),
    ("Te1/0/", "9500-24Y4C", "24", " SFP28"),
    ("Te1/0/", "9600-48Y", "48", ""),
)
MODELS_PORTS = {
    f"Cisco Catalyst {model} ({count} ports{detail})": [f"{prefix}{i}" for i in range(1, int(count) + 1)]
    for prefix, model, counts, detail in CATALYST for count in counts.split()
}

SWITCH_TEMPLATE = jinja2.Template("""enable
conf t
hostname {{ hostname }}
{% for vlan in vlans %}
vlan {{ vlan.id }}
name {{ vlan.name }}
{% endfor %}
{% if not cdp %}
no cdp run
{% endif %}
{% if lldp %}
lldp run
{% endif %}
{% if logging %}
logging buffered 16384
logging console informational
{% endif %}
{% if dhcp_snooping %}
ip dhcp snooping
{% for vlan in vlans %}
ip dhcp snooping vlan {{ vlan.id }}
{% endfor %}
{% endif %}
{% if arp_inspection %}
{% for vlan in vlans %}
ip arp inspection vlan {{ vlan.id }}
{% endfor %}
{% endif %}
{% if access_ports_with_vlans %}
{% for port_data in access_ports_with_vlans %}
interface {{ port_data.port }}
 description ACCESS PORT - VLAN {{ port_data.vlan }}
 switchport mode access
 switchport access vlan {{ port_data.vlan }}
{% if port_security %}
 switchport port-security
 switchport port-security mac-address sticky
 switchport port-security violation shutdown
{% endif %}
{% endfor %}
{% endif %}
{% if trunk_ports %}
{% for port in trunk_ports %}
interface {{ port }}
 description TRUNK PORT
 switchport mode trunk
 switchport trunk allowed vlan all
{% if dhcp_snooping %}
 ip dhcp snooping trust
{% endif %}
{% if arp_inspection %}
 ip arp inspection trust
{% endif %}
{% endfor %}
{% endif %}
{% if vlan666_ports %}
{% for port in vlan666_ports %}
interface {{ port }}
 description DISABLED PORT - VLAN 666
 switchport mode access
 switchport access vlan 666
 shutdown
{% endfor %}
{% endif %}
{% if layer3_enabled %}
{{ sdm_command }}
write memory
reload
ip routing
{% endif %}

""")

FIRMWARE_FILES = {
    "7970": ["apps70.9-2-1TH1-13.sbn", "term71.default.loads", "term70.default.loads", "SIP70.9-2-1S.loads",
             "jar70sip.9-2-1TH1-13.sbn", "dsp70.9-2-1TH1-13.sbn", "cvm70sip.9-2-1TH1-13.sbn", "cnu70.9-2-1TH1-13.sbn"],
    "7962": ["term62.default.loads", "term42.default.loads", "SIP42.9-4-2SR3-1S.loads",
             "jar42sip.9-4-2ES26.sbn", "dsp42.9-4-2ES26.sbn", "cvm42sip.9-4-2ES26.sbn",
             "cnu42.9-4-2ES26.sbn", "apps42.9-4-2ES26.sbn"],
    "7965": ["apps45.9-4-2ES26.sbn", "cnu45.9-4-2ES26.sbn", "cvm45sip.9-4-2ES26.sbn",
             "dsp45.9-4-2ES26.sbn", "jar45sip.9-4-2ES26.sbn", "SIP45.9-4-2SR3-1S.loads",
             "term45.default.loads", "term65.default.loads"],
    "8865": ["apps9.2-1SR1.sbn", "term9.2.default.loads", "SIP9.2-1SR1.loads",
             "jar9.2sip.9-2-1SR1.sbn", "dsp9.2-1SR1.sbn", "cvm9.2sip.9-2-1SR1.sbn",
             "cnu9.2-1SR1.sbn"]
}

# Onglet -> (libellé, nom, exemple, adresse IP ?)
FIELDS = {
    "Téléphonie": (
        ("Interface Loopback :", "loopback_interface", "Mettre IP attendu de la lauzette", True),
        ("Interface Source :", "source_address", "LoopBack", True),
        ("NTP Server :", "ntp_server", "LoopBack", True),
        ("Translation Numérotation :", "translation_value", "861105", False),
        ("Max DN :", "max_dn", "10", False),
        ("Max Pool :", "max_pool", "5", False),
        ("Numérotation commence par :", "numbering_start", "2000", False),
        ("Pool MAC Addresses :", "pool_mac_addresses", "ex:AA:BB:CC:DD:EE:FF,11:22:33:44:55:66", False),
    ),
    "Réseau": (
        ("DHCP Pool Name :", "dhcp_pool_name", "VOICE", False),
        ("DHCP Network :", "dhcp_network", "192.168.1.0 255.255.255.0", False),
        ("DHCP Default Router :", "dhcp_default_router", "192.168.1.254", True),
        ("DHCP Option 150 IP :", "dhcp_option150", "LoopBack", True),
        ("DHCP Option 42 IP :", "dhcp_option42", "LoopBack", True),
    ),
    "Dial Peer": (
        ("Dial Peer Sortant :", "dial_peer_sortant", "100", False),
        ("Dial Peer Entrant :", "dial_peer_entrant", "101", False),
        ("Destination Pattern :", "destination_pattern", "Mettre 8", False),
        ("SIP distant :", "session_target", "@IP de la Lauzette", False),
    ),
}
# Laissés vides, ces champs prennent la valeur donnée en exemple
DEFAULTS = {"max_dn": 10, "max_pool": 5, "numbering_start": 2000, "dial_peer_sortant": 100, "dial_peer_entrant": 101}
REQUIRED = {"loopback_interface": "Interface Loopback", "source_address": "Interface Source", "translation_value": "Translation Value",
            "dhcp_network": "DHCP Network", "dhcp_default_router": "DHCP Default Router", "session_target": "Session Target"}

CME_TEMPLATE = jinja2.Template("""
enable
configure terminal

interface loopback 10
ip address {{ loopback_interface }} 255.255.255.255
description LOOP_VOIP


ip dhcp pool {{ dhcp_pool_name }}
  network {{ dhcp_network }}
  default-router {{ dhcp_default_router }}
  option 150 ip {{ dhcp_option150 }}
  option 42 ip {{ dhcp_option42 }}


voice service voip
  allow-connections sip to sip
  sip
    bind all source-interface Loopback10
    registrar server expires max 600 min 60
    rtp-port range 16384 16390

voice register global
  mode cme
  source-address {{ source_address }} port 5060
  max-dn {{ max_dn }}
  max-pool {{ max_pool }}
  date-format D/M/Y
  timezone 21
  time-format 24
  ntp {{ ntp_server }} mode directedbroadcast
  no auto-reg
  tftp-path flash:
  create profile

{% for number in numbers %}
voice register dn {{ loop.index }}
  number {{ number }}
  label {{ number }}
  name {{ number }}
{% endfor %}

{% for pool in pools %}
voice register pool {{ loop.index }}
  id mac {{ pool.mac }}
  type {{ phone_type }}{% if pool.number is not none %}
  number {{ pool.number }}{% endif %}
{% endfor %}

voice translation-rule 1
  rule 1 /^2\\(....\\)/ /{{ translation_value }}\\1/
voice translation-rule 2
  rule 1 /^{{ translation_value }}\\(....\\)/ /2\\1/
voice translation-profile SORTANT
  translate calling 1
voice translation-profile ENTRANT
  translate called 2
voice class codec 1
  codec preference 1 g711alaw
  codec preference 2 g711ulaw
  codec preference 3 g729r8

dial-peer voice {{ dial_peer_sortant }} voip
  description SORTANT
  translation-profile outgoing SORTANT
  destination-pattern {{ destination_pattern }}.........
  session protocol sipv2
  session target ipv4:{{ session_target }}
  voice-class codec 1
  no vad

dial-peer voice {{ dial_peer_entrant }} voip
  description ENTRANT
  translation-profile incoming ENTRANT
  incoming called-number .
  no vad

archive tar /xtract tftp://{{ tftp_server_ip }}/{{ firmware_files[0] }} flash:/Firmware/{{ phone_type }}/SIP/
{% for file in firmware_files %}
tftp-server flash:/Firmware/{{ phone_type }}/SIP/{{ file }} alias {{ file }}
{% endfor %}
""")

# Rôle de chaque port physique : le premier est eth0, etc.
STORMSHIELD_MODELS = {
    "SN210": ("out", "in", "dmz", "unused", "unused"),
    "SN310": ("out", "in", "dmz1", "dmz2", "unused", "unused", "unused", "unused"),
    "SN510": ("out", "in", "dmz1", "dmz2", "unused", "unused"),
    "SN710": ("out", "in", "dmz1", "dmz2", "dmz3", "dmz4", "unused", "unused"),
    "SN910": ("out", "in", "dmz1", "dmz2", "dmz3", "dmz4", "dmz5", "dmz6", "dmz7", "dmz8"),
}

SCP_CONFIG = """conf t
ip scp server enable
aaa new-model
aaa authentication login default local
aaa authorization exec default local
aaa authentication attempts login 3
"""


def is_layer3(model):
    return "Layer 3" in model or "2960-X " in model


def natural_key(port):
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", port)]


def cisco_mac(mac):
    """AA:BB:CC:DD:EE:FF -> aabb.ccdd.eeff, le format attendu par « id mac »"""
    digits = re.sub(r"[:.\-]", "", mac).lower()
    return ".".join(digits[i:i + 4] for i in range(0, 12, 4)) if re.fullmatch(r"[0-9a-f]{12}", digits) else mac


def require(values, labels):
    missing = [label for name, label in labels.items() if not str(values.get(name) or "").strip()]
    if missing:
        raise ValueError("Champs obligatoires manquants : " + ", ".join(missing))


def check_ip(value, label, prefix=False):
    try:
        (ipaddress.ip_interface if prefix else ipaddress.ip_address)(value.strip())
    except ValueError:
        raise ValueError(f"{label} : adresse IP invalide ({value})") from None


def base_config(values):
    require(values, {"hostname": "Hostname", "enable_secret": "Enable Secret", "username": "Username",
                     "user_secret": "User Secret", "rsa_label": "RSA Label"})
    banner = values.get("banner_text") or ""
    if "^" in banner:
        raise ValueError("La bannière ne peut pas contenir « ^ », qui marque sa fin")
    return BASE_TEMPLATE.render({**values, "banner_text": banner, "rsa_size": 2048, "ssh_version": values.get("ssh_version") or "2",
                                 "current_time": datetime.now().strftime("%H:%M:%S %b %d %Y")})


def parse_vlans(text):
    vlans = []
    for line in text.splitlines():
        number, separator, name = (part.strip() for part in line.partition(":"))
        if not line.strip():
            continue
        if not separator or not name or not number.isdigit() or not 1 <= int(number) <= 4094:
            raise ValueError(f"VLAN invalide : « {line.strip()} ». Format attendu : 10:ADMIN")
        vlans.append({"id": number, "name": name})
    if not any(vlan["id"] == "666" for vlan in vlans):
        vlans.append({"id": "666", "name": "POUBELLE"})
    return vlans


def switch_config(values):
    """values["ports"] : {port: "trunk", "vlan666" ou le numéro d'un VLAN}"""
    require(values, {"hostname": "Hostname"})
    model = values.get("model")
    if model not in MODELS_PORTS:
        raise ValueError("Modèle de switch inconnu")
    vlans, ports = parse_vlans(values.get("vlans") or ""), values.get("ports") or {}
    known = {vlan["id"] for vlan in vlans}
    assigned = [(port, ports[port]) for port in MODELS_PORTS[model] if port in ports]  # Dans l'ordre de la façade
    unknown = sorted({role for _, role in assigned if role not in ("trunk", "vlan666") and role not in known})
    if unknown:
        raise ValueError(f"VLAN affecté à des ports mais non déclaré : {', '.join(unknown)}")
    routing = any(family in model for family in ("3560", "3750", "3850", "4500", "6500", "9300", "9500"))
    return SWITCH_TEMPLATE.render(
        {name: bool(values.get(name)) for name in ("cdp", "lldp", "logging", "dhcp_snooping", "arp_inspection", "port_security")},
        hostname=values["hostname"].strip(), vlans=vlans,
        access_ports_with_vlans=[{"port": port, "vlan": role} for port, role in assigned if role not in ("trunk", "vlan666")],
        trunk_ports=[port for port, role in assigned if role == "trunk"],
        vlan666_ports=[port for port, role in assigned if role == "vlan666"],
        layer3_enabled=bool(values.get("layer3")) and is_layer3(model),
        sdm_command="sdm prefer routing" if routing else "sdm prefer lanbase-routing")


def cme_config(values):
    require(values, REQUIRED)
    labels = {"tftp_server_ip": "TFTP Server IP"}
    labels.update({name: label.rstrip(" :") for fields in FIELDS.values() for label, name, _, is_ip in fields if is_ip})
    for name, label in labels.items():
        if values.get(name):
            check_ip(values[name], label)
    phone = values.get("phone_type")
    if phone not in FIRMWARE_FILES:
        raise ValueError("Type de téléphone inconnu")
    names = [name for fields in FIELDS.values() for _, name, _, _ in fields] + ["tftp_server_ip"]
    values = {**values, **{name: str(values.get(name) or "") for name in names}}
    for name, default in DEFAULTS.items():
        values[name] = int(values[name]) if re.fullmatch(r"\s*\d+\s*", values[name]) else default
    if max(values["max_dn"], values["max_pool"]) > 1000:
        raise ValueError("Max DN et Max Pool : 1000 au plus")
    macs = [cisco_mac(mac.strip()) for mac in values["pool_mac_addresses"].split(",") if mac.strip()]
    numbers = [values["numbering_start"] + i for i in range(values["max_dn"])]
    external = (values.get("firmware") or "").strip()
    return CME_TEMPLATE.render(
        values, numbers=numbers, phone_type=phone,
        pools=[{"mac": macs[i] if i < len(macs) else "", "number": numbers[i] if i < len(numbers) else None}
               for i in range(values["max_pool"])],
        firmware_files=([external] if external else []) + FIRMWARE_FILES[phone])


def stormshield_config(values):
    dhcp = values.get("use_dhcp")
    require(values, {"hostname": "Nom du firewall", "password": "Mot de passe admin",
                     **({} if dhcp else {"ip_out": "Adresse IP OUT", "gateway": "Passerelle par défaut"})})
    if values.get("model") not in STORMSHIELD_MODELS:
        raise ValueError("Modèle de firewall inconnu")
    out = f"eth{STORMSHIELD_MODELS[values['model']].index('out')}"
    commands = [f"CONFIG HOSTNAME={values['hostname']}", f"CONFIG PASSWD={values['password']}"]
    if dhcp:
        commands.append(f"CONFIG INTERFACE {out} DHCP=1")
    else:
        check_ip(values["ip_out"], "Adresse IP OUT", prefix=True)
        check_ip(values["gateway"], "Passerelle par défaut")
        commands += [f"CONFIG INTERFACE {out} ADDRESS={values['ip_out']}", f"CONFIG ROUTE GATEWAY={values['gateway']}"]
        for name, key in (("PRIMARY", "dns1"), ("SECONDARY", "dns2")):
            if values.get(key):
                check_ip(values[key], f"DNS {name}")
                commands.append(f"CONFIG DNS {name}={values[key]}")
    return "\n".join(commands + ["CONFIG ACTIVATE=1"])


GENERATORS = {"Base": base_config, "Switch": switch_config, "CME": cme_config, "Stormshield": stormshield_config}


def generate(tool, values):
    for name, value in values.items():
        if isinstance(value, str) and "\n" in value and name not in ("banner_text", "vlans"):
            raise ValueError("Un champ contient un retour à la ligne")
    return GENERATORS[tool](values)


def catalogue():
    """Ce dont l'interface a besoin pour construire ses formulaires"""
    return {
        "switches": {model: {"ports": ports, "layer3": is_layer3(model)} for model, ports in sorted(MODELS_PORTS.items())},
        "cme": {title: [{"label": label.rstrip(" :"), "name": name, "example": example, "required": name in REQUIRED}
                        for label, name, example, _ in fields] for title, fields in FIELDS.items()},
        "firmware": FIRMWARE_FILES, "stormshield": STORMSHIELD_MODELS, "scp": SCP_CONFIG,
    }
