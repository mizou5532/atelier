"""Tests du service : un faux « claude » qui se comporte comme un terminal, et un faux Atelier local."""
import json
import os
import stat
import tempfile
import threading
import unittest
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

FAUX_CLAUDE = r'''#!/usr/bin/env python3
import sys, os, time
sortie = sys.stdout
sortie.write("\x1b[2J\x1b[1;1HWelcome to Claude Code\r\n\x1b[3;1H> ")
sortie.flush()
tampon = ""
while True:
    c = os.read(0, 1).decode(errors="replace")
    if not c:
        break
    tampon += c
    if tampon.endswith("/usage\r") or tampon.endswith("/usage\n"):
        sortie.write("\x1b[5;1HSettings: Status   Config   Usage\x1b[7;1HCurrent session\x1b[8;3H35% used  (Resets in 2h)"
                     "\x1b[9;1HCurrent week (all models)\x1b[10;3H12% used  (Resets Dec 9 at 10am (America/Toronto))"
                     "\x1b[11;1HCurrent week (Sonnet only)\x1b[12;3H3% used (Resets Dec 9 at 10am (America/Toronto))")
        sortie.flush()
    if tampon.endswith("/exit\r"):
        break
'''


class FauxAtelier(BaseHTTPRequestHandler):
    recus = []
    statut = 204

    def do_POST(self):
        corps = self.rfile.read(int(self.headers["content-length"]))
        FauxAtelier.recus.append({"chemin": self.path, "entetes": {k.lower(): v for k, v in self.headers.items()}, "corps": json.loads(corps)})
        if FauxAtelier.statut == 302:
            self.send_response(302)
            self.send_header("location", "https://equipe.cloudflareaccess.com/login")
        else:
            self.send_response(FauxAtelier.statut)
        self.end_headers()

    def log_message(self, *args):
        pass


class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dossier = tempfile.TemporaryDirectory()
        racine = Path(cls.dossier.name)
        faux = racine / "claude"
        faux.write_text(FAUX_CLAUDE)
        faux.chmod(faux.stat().st_mode | stat.S_IEXEC)
        (racine / "travail").mkdir()
        os.environ.update({"DONNEES": str(racine / "donnees"), "TRAVAIL": str(racine / "travail"), "CLAUDE_BIN": str(faux)})
        import importlib
        import service
        cls.service = importlib.reload(service)
        cls.serveur = HTTPServer(("127.0.0.1", 0), FauxAtelier)
        threading.Thread(target=cls.serveur.serve_forever, daemon=True).start()
        cls.cfg = {"atelier": f"http://127.0.0.1:{cls.serveur.server_port}", "jeton_id": "id.access", "jeton_secret": "secret", "comptes": ["claude1"], "intervalle": 15}

    @classmethod
    def tearDownClass(cls):
        cls.serveur.shutdown()
        cls.dossier.cleanup()

    def setUp(self):
        FauxAtelier.recus.clear()
        FauxAtelier.statut = 204

    def test_lecture_par_le_terminal(self):
        texte = self.service.lire_compte("claude1", delai=10)
        from lecteur_usage import lire_ecran
        r = lire_ecran(texte, datetime.now(timezone.utc))
        self.assertEqual([(f["fenetre"], f["reste"]) for f in r["fenetres"]], [("session", 65), ("semaine", 88), ("semaine · Sonnet", 97)])

    def test_envoi_avec_le_jeton(self):
        statut = self.service.envoyer({"fenetres": [{"fenetre": "session", "reste": 65, "reinit_le": None}]}, "un@exemple.ca", self.cfg)
        self.assertEqual(statut, 204)
        recu = FauxAtelier.recus[0]
        self.assertEqual(recu["chemin"], "/api/quotas/lecture")
        self.assertEqual(recu["entetes"]["cf-access-client-id"], "id.access")
        self.assertEqual(recu["entetes"]["cf-access-client-secret"], "secret")
        self.assertEqual(recu["corps"], {"type": "claude", "courriel": "un@exemple.ca", "origine": "serveur", "fenetres": [{"fenetre": "session", "reste": 65, "reinit_le": None}]})

    def test_jeton_refuse_par_le_cadenas(self):
        FauxAtelier.statut = 302
        self.assertEqual(self.service.envoyer({"fenetres": []}, "un@exemple.ca", self.cfg), 302)

    def test_atelier_injoignable(self):
        cfg = {**self.cfg, "atelier": "http://127.0.0.1:9"}
        self.assertEqual(self.service.envoyer({"fenetres": []}, "un@exemple.ca", cfg), 0)

    def test_un_passage_complet(self):
        dossier = Path(os.environ["DONNEES"]) / "claude1"
        dossier.mkdir(parents=True, exist_ok=True)
        (dossier / ".claude.json").write_text(json.dumps({"oauthAccount": {"emailAddress": "Un@Exemple.ca"}}))
        (dossier / ".credentials.json").write_text('{"jamais": "lu"}')
        self.service.un_passage(self.cfg)
        self.assertEqual(len(FauxAtelier.recus), 1)
        self.assertEqual(FauxAtelier.recus[0]["corps"]["courriel"], "un@exemple.ca")
        self.assertEqual(FauxAtelier.recus[0]["corps"]["origine"], "serveur")


if __name__ == "__main__":
    unittest.main()
