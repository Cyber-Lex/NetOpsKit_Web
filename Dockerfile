FROM python:3.13-slim
LABEL org.opencontainers.image.title="NetOpsKit Web" org.opencontainers.image.authors="CyberLex" org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.source="https://github.com/Cyber-Lex/NetOpsKit_Web"

# ping : supervision et scan ; tzdata : heure locale des tâches planifiées ; ssh et sshpass : serveurs Linux avec Ansible
RUN apt-get update && apt-get install -y --no-install-recommends iputils-ping tzdata openssh-client sshpass && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN ansible-galaxy collection install --no-cache -p /usr/share/ansible/collections cisco.ios:12.0.0 ansible.netcommon:8.8.1 ansible.utils:6.1.1 ansible.posix:2.2.2 \
    && cd /usr/share/ansible/collections/ansible_collections && rm -rf */*/docs */*/tests */*/changelogs

COPY netopskit netopskit
COPY static static
RUN python -m compileall -q netopskit  # Démarrage plus rapide

RUN useradd --uid 1000 --groups dialout --create-home netopskit && mkdir -p /data/backups && chown -R netopskit /data \
    && install -d -o netopskit -m 700 /home/netopskit/.ssh && install -o netopskit -m 600 netopskit/ansible/ssh_config /home/netopskit/.ssh/config
USER netopskit
VOLUME /data
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080 69/udp 514/udp

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD ["python", "-c", "import ssl,urllib.request as u;u.urlopen('https://127.0.0.1:8080/api/health',context=ssl._create_unverified_context(),timeout=4)"]
CMD ["python", "-m", "netopskit"]
