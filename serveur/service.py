#!/usr/bin/env python3
"""Service du serveur maison d'Atelier : lit /usage de Claude Code pour chaque compte et l'envoie à Atelier.

Commandes :
  python3 service.py boucle              toutes les 15 minutes (par défaut dans Docker)
  python3 service.py connecter claude1   première connexion d'un compte (interactive : /login, puis /exit)
  python3 service.py essai claude1       une lecture, affichée, sans rien envoyer

Ne lit jamais les fichiers de connexion de Claude Code : seulement ce que Claude Code affiche,
et le courriel du compte dans sa configuration (.claude.json).
"""
from __future__ import annotations

import json
import os
import pty
import re
import select
import signal
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from lecteur_usage import lire_ecran, nettoyer

DONNEES = Path(os.environ.get("DONNEES", "/donnees"))
TRAVAIL = os.environ.get("TRAVAIL", "/travail")
CLAUDE = os.environ.get("CLAUDE_BIN", "claude")


def config() -> dict:
    return {
        "atelier": os.environ.get("ATELIER_URL", "https://atelier.hamzahlal86.workers.dev").rstrip("/"),
        "jeton_id": os.environ.get("JETON_ID", ""),
        "jeton_secret": os.environ.get("JETON_SECRET", ""),
        "comptes": [c.strip() for c in os.environ.get("COMPTES", "claude1,claude2").split(",") if c.strip()],
        "intervalle": max(5, int(os.environ.get("INTERVALLE_MINUTES", "15"))),
    }


def journal(message: str) -> None:
    print(f"{datetime.now().strftime('%Y-%m-%d %H:%M')} {message}", flush=True)


def environnement(compte: str) -> dict:
    return {**os.environ, "CLAUDE_CONFIG_DIR": str(DONNEES / compte), "TERM": "xterm-256color", "COLUMNS": "120", "LINES": "50",
            "DISABLE_AUTOUPDATER": "1"}


def lire_compte(compte: str, delai: float = 45.0) -> str:
    """Lance Claude Code dans un pseudo-terminal, tape /usage et renvoie tout ce qui a été affiché."""
    (DONNEES / compte).mkdir(parents=True, exist_ok=True)
    pid, fd = pty.fork()
    if pid == 0:  # enfant : Claude Code
        try:
            os.chdir(TRAVAIL)
            os.execvpe(CLAUDE, [CLAUDE], environnement(compte))
        finally:
            os._exit(127)
    sortie: list[str] = []

    def lire_pendant(secondes: float, fini=None) -> bool:
        fin = time.monotonic() + secondes
        while time.monotonic() < fin:
            pret, _, _ = select.select([fd], [], [], 0.2)
            if not pret:
                continue
            try:
                morceau = os.read(fd, 65536)
            except OSError:
                return False
            if not morceau:
                return False
            sortie.append(morceau.decode("utf-8", "replace"))
            if fini and fini("".join(sortie)):
                return True
        return False

    try:
        lire_pendant(10, lambda t: re.search(r"(^|\n)\s*[>❯]", nettoyer(t)[-400:]) is not None)  # invite prête
        os.write(fd, b"/usage")
        time.sleep(0.4)
        os.write(fd, b"\r")
        complet = lambda t: (r := lire_ecran(t, datetime.now(timezone.utc))) is not None and {"session", "semaine"} <= {f["fenetre"] for f in r["fenetres"]}
        if lire_pendant(delai, complet):
            lire_pendant(1.5)  # laisser finir l'affichage (semaine par modèle)
        for touches in (b"\x1b", b"/exit\r"):
            try:
                os.write(fd, touches)
            except OSError:
                break
            time.sleep(0.4)
        lire_pendant(2)
    finally:
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        for _ in range(20):
            if os.waitpid(pid, os.WNOHANG) != (0, 0):
                break
            time.sleep(0.1)
        else:
            try:
                os.kill(pid, signal.SIGKILL)
                os.waitpid(pid, 0)
            except (ProcessLookupError, ChildProcessError):
                pass
        os.close(fd)
    return "".join(sortie)


def courriel_du_compte(compte: str) -> str | None:
    """Le courriel du compte connecté, lu dans la configuration de Claude Code (jamais dans le fichier de connexion)."""
    for chemin in (DONNEES / compte / ".claude.json", DONNEES / compte / ".config.json"):
        try:
            courriel = json.loads(chemin.read_text(encoding="utf-8")).get("oauthAccount", {}).get("emailAddress")
        except (OSError, ValueError, AttributeError):
            continue
        if isinstance(courriel, str) and "@" in courriel:
            return courriel.strip().lower()
    return None


class _SansRedirection(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # une redirection = le cadenas a refusé le jeton
        return None


def envoyer(lecture: dict, courriel: str, cfg: dict) -> int:
    corps = {"type": "claude", "courriel": courriel, "origine": "serveur", "fenetres": lecture["fenetres"]}
    requete = urllib.request.Request(
        f"{cfg['atelier']}/api/quotas/lecture", data=json.dumps(corps).encode("utf-8"), method="POST",
        headers={"content-type": "application/json", "user-agent": "atelier-serveur/1",
                 "CF-Access-Client-Id": cfg["jeton_id"], "CF-Access-Client-Secret": cfg["jeton_secret"]},
    )
    try:
        with urllib.request.build_opener(_SansRedirection).open(requete, timeout=20) as reponse:
            return reponse.status
    except urllib.error.HTTPError as e:
        return e.code
    except (urllib.error.URLError, TimeoutError, OSError):
        return 0


def resume(lecture: dict) -> str:
    return " · ".join(f"{f['fenetre']} {f['reste']} %" for f in lecture["fenetres"])


def un_passage(cfg: dict) -> None:
    for compte in cfg["comptes"]:
        try:
            lecture = lire_ecran(lire_compte(compte), datetime.now(timezone.utc))
        except Exception as e:  # un compte en panne n'arrête pas les autres
            journal(f"{compte} : lecture impossible ({e.__class__.__name__})")
            continue
        if lecture is None:
            journal(f"{compte} : écran /usage illisible, rien envoyé (compte connecté? lance « connecter {compte} »)")
            continue
        courriel = lecture.get("courriel") or courriel_du_compte(compte)
        if not courriel:
            journal(f"{compte} : courriel du compte inconnu, rien envoyé")
            continue
        statut = envoyer(lecture, courriel, cfg)
        etat = {204: "envoyé", 202: "envoyé (associe ce courriel dans Atelier, page Quotas)", 302: "refusé par le cadenas : vérifie le jeton"}.get(statut, f"erreur {statut}")
        journal(f"{compte} ({courriel}) : {resume(lecture)} → {etat}")


def main(args: list[str]) -> int:
    cfg = config()
    commande = args[0] if args else "boucle"
    if commande == "connecter" and len(args) == 2:
        (DONNEES / args[1]).mkdir(parents=True, exist_ok=True)
        os.chdir(TRAVAIL)
        os.execvpe(CLAUDE, [CLAUDE], environnement(args[1]))
    if commande == "essai" and len(args) == 2:
        lecture = lire_ecran(lire_compte(args[1]), datetime.now(timezone.utc))
        print(json.dumps({"lecture": lecture, "courriel": (lecture or {}).get("courriel") or courriel_du_compte(args[1])}, ensure_ascii=False, indent=2))
        return 0 if lecture else 1
    if commande == "boucle":
        if not cfg["jeton_id"] or not cfg["jeton_secret"]:
            journal("JETON_ID et JETON_SECRET manquent dans .env : relance installer.sh")
            return 1
        journal(f"Service démarré : {', '.join(cfg['comptes'])}, toutes les {cfg['intervalle']} min")
        while True:
            un_passage(cfg)
            time.sleep(cfg["intervalle"] * 60)
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
