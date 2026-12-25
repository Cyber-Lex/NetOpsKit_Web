"""Démarrage : python -m netopskit"""
import datetime
import ipaddress
import os
import socket

import uvicorn

from .store import DATA, store


def certificate():
    """Certificat auto-signé, créé une fois et gardé dans le volume"""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    cert_path, key_path = DATA / "tls.crt", DATA / "tls.key"
    if not (cert_path.exists() and key_path.exists()):
        key = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "NetOpsKit")])
        start = datetime.datetime.now(datetime.timezone.utc)
        names = [x509.DNSName("localhost"), x509.DNSName(socket.gethostname()), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(start).not_valid_after(start + datetime.timedelta(days=825))
                .add_extension(x509.SubjectAlternativeName(names), False)
                .add_extension(x509.ExtendedKeyUsage([x509.ExtendedKeyUsageOID.SERVER_AUTH]), False).sign(key, hashes.SHA256()))
        with os.fdopen(os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f:
            f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return {"ssl_certfile": cert_path, "ssl_keyfile": key_path}


password = store.init_password()
if password:
    print(f"\n  Mot de passe NetOpsKit : {password}\n  (affiché une seule fois ; modifiable dans Paramètres)\n", flush=True)
# shortcut: un seul processus, car les sessions et les journaux sont en mémoire ; à revoir pour des dizaines d'utilisateurs
uvicorn.run("netopskit.app:app", host="0.0.0.0", port=8080, log_level="warning", timeout_graceful_shutdown=3, **certificate())
