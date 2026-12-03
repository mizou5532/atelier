"""Tests du lecteur de l'écran /usage de Claude Code (exemples d'écrans réels de Claude Code)."""
import unittest
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from lecteur_usage import lire_ecran, lire_reinitialisation

MAINTENANT = datetime(2026, 12, 3, 17, 0, tzinfo=timezone.utc)  # 12 h à Montréal
TORONTO = ZoneInfo("America/Toronto")


def heure(texte):
    return datetime.fromtimestamp(texte, tz=timezone.utc)


class LectureEcran(unittest.TestCase):
    def test_ecran_complet(self):
        ecran = """
        Settings: Status   Config   Usage (tab to cycle)

        Current session
        1% used  (Resets 5am (Europe/Vienna))
        Current week (all models)
        40% used  (Resets Dec 6 at 12am (Europe/Vienna))
        Current week (Sonnet only)
        12% used (Resets Dec 6 at 12am (Europe/Vienna))

        Account: Un@Exemple.ca
        Org: Example Org
        """
        r = lire_ecran(ecran, MAINTENANT)
        self.assertEqual(r["courriel"], "un@exemple.ca")
        noms = [(f["fenetre"], f["reste"]) for f in r["fenetres"]]
        self.assertEqual(noms, [("session", 99), ("semaine", 60), ("semaine · Sonnet", 88)])
        vienne = ZoneInfo("Europe/Vienna")
        self.assertEqual(heure(r["fenetres"][0]["reinit_le"]), datetime(2026, 12, 4, 5, 0, tzinfo=vienne))
        self.assertEqual(heure(r["fenetres"][1]["reinit_le"]), datetime(2026, 12, 6, 0, 0, tzinfo=vienne))

    def test_couleurs_et_cadres(self):
        ecran = "\x1b[35mCurrent session\x1b[0m\n│ 40% used  (Resets 11am)          │\nCurrent week (all models)\n10% used  (Resets Nov 27)\n\x1b[0m"
        r = lire_ecran(ecran, MAINTENANT)
        self.assertEqual([(f["fenetre"], f["reste"]) for f in r["fenetres"]], [("session", 60), ("semaine", 90)])
        # « 11am » sans fuseau : heure de Montréal; déjà passée aujourd'hui → demain
        self.assertEqual(heure(r["fenetres"][0]["reinit_le"]), datetime(2026, 12, 4, 11, 0, tzinfo=TORONTO))
        # « Nov 27 » déjà passé cette année → l'an prochain
        self.assertEqual(heure(r["fenetres"][1]["reinit_le"]), datetime(2027, 11, 27, 0, 0, tzinfo=TORONTO))

    def test_pourcentage_restant_et_opus(self):
        ecran = "Current session\n72% left · Resets in 2h\nCurrent week (Opus)\n5% used (Resets Dec 9)"
        r = lire_ecran(ecran, MAINTENANT)
        self.assertEqual([(f["fenetre"], f["reste"]) for f in r["fenetres"]], [("session", 72), ("semaine · Opus", 95)])
        self.assertEqual(r["fenetres"][0]["reinit_le"], int(MAINTENANT.timestamp()) + 7200)

    def test_ecran_sur_une_ligne_et_curseur(self):
        # Le terminal place le texte avec des déplacements du curseur au lieu de retours à la ligne.
        ecran = ("\x1b[2J\x1b[3;1HCurrent session\x1b[4;3H1% used  (Resets 5am (Europe/Vienna))"
                 "\x1b[5;1HCurrent week (all models)\x1b[6;3H40% used  (Resets Dec 6 at 12am (Europe/Vienna))")
        r = lire_ecran(ecran, MAINTENANT)
        self.assertEqual([(f["fenetre"], f["reste"]) for f in r["fenetres"]], [("session", 99), ("semaine", 60)])
        plat = "Current session 1% used (Resets 5am (Europe/Vienna)) Current week (all models) 40% used (Resets Dec 6) Account: a@b.ca"
        r = lire_ecran(plat, MAINTENANT)
        self.assertEqual([(f["fenetre"], f["reste"]) for f in r["fenetres"]], [("session", 99), ("semaine", 60)])
        self.assertEqual(r["courriel"], "a@b.ca")
        self.assertIsNotNone(r["fenetres"][1]["reinit_le"])

    def test_dernier_affichage_gagne(self):
        ecran = "Current session\nLoading…\nCurrent session\n30% used (Resets in 1h)\nCurrent week (all models)\n5% used (Resets Dec 9)"
        r = lire_ecran(ecran, MAINTENANT)
        self.assertEqual(r["fenetres"][0]["reste"], 70)

    def test_ecran_illisible(self):
        self.assertIsNone(lire_ecran("Welcome to Claude Code\n> ", MAINTENANT))
        self.assertIsNone(lire_ecran("", MAINTENANT))

    def test_reinitialisations(self):
        m = MAINTENANT
        self.assertEqual(lire_reinitialisation("in 11m", m), int(m.timestamp()) + 660)
        self.assertEqual(lire_reinitialisation("in 1 hour", m), int(m.timestamp()) + 3600)
        self.assertEqual(lire_reinitialisation("in 2 days", m), int(m.timestamp()) + 172800)
        self.assertEqual(lire_reinitialisation("now", m), int(m.timestamp()))
        self.assertEqual(heure(lire_reinitialisation("1:10pm (Asia/Seoul)", m)), datetime(2026, 12, 4, 13, 10, tzinfo=ZoneInfo("Asia/Seoul")))
        self.assertEqual(heure(lire_reinitialisation("at 23:30 (UTC)", m)), datetime(2026, 12, 3, 23, 30, tzinfo=timezone.utc))
        self.assertEqual(heure(lire_reinitialisation("Dec 24 at 3:59pm (Europe/Paris)", m)), datetime(2026, 12, 24, 15, 59, tzinfo=ZoneInfo("Europe/Paris")))
        self.assertIsNone(lire_reinitialisation("tomorrow", m))
        self.assertIsNone(lire_reinitialisation("bientôt", m))
        self.assertIsNone(lire_reinitialisation("5pm (Fuseau/Inconnu)", m))


if __name__ == "__main__":
    unittest.main()
