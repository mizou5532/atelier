"""Lit l'écran /usage de Claude Code (bibliothèque standard seulement).

Ne lit que du texte affiché : jamais de fichier de connexion ni de jeton.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

FUSEAU_PAR_DEFAUT = "America/Toronto"
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]")
CADRES = re.compile(r"[│┃┆┊╎║─━┄┈═╭╮╯╰┌┐└┘├┤┬┴┼▕▏█▉▊▋▌▍▎▏░▒▓]")
COURRIEL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

# Libellés de Claude Code → fenêtres d'Atelier (le plus précis d'abord).
LIBELLES = [
    (re.compile(r"current\s+week\s*\(\s*sonnet(?:\s+only)?\s*\)", re.I), "semaine · Sonnet"),
    (re.compile(r"current\s+week\s*\(\s*opus\s*\)", re.I), "semaine · Opus"),
    (re.compile(r"current\s+week\s*\(\s*all\s+models\s*\)", re.I), "semaine"),
    (re.compile(r"current\s+session", re.I), "session"),
]
POURCENT = re.compile(r"(\d+(?:[.,]\d+)?)\s*%\s*(used|left|remaining)", re.I)
REINIT = re.compile(r"\bResets?\s+(.+)$", re.I)
MOIS = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}


DEPLACEMENTS = re.compile(r"\x1b\[\d*(?:;\d*)?[HfEBd]")
ETIQUETTES = re.compile(r"(current\s+session|current\s+week\s*\(|account\s*:)", re.I)


def nettoyer(texte: str) -> str:
    # Un déplacement du curseur (ligne suivante, position) vaut un retour à la ligne; le reste des codes du terminal disparaît.
    texte = DEPLACEMENTS.sub("\n", texte or "")
    texte = ANSI.sub("", texte).replace("\r", "\n")
    # Chaque libellé commence une nouvelle ligne (écran aplati sur une seule ligne).
    texte = ETIQUETTES.sub(lambda m: "\n" + m.group(0), texte)
    return "\n".join(CADRES.sub(" ", ligne).strip() for ligne in texte.split("\n"))


def _fuseau(texte: str) -> tuple[str, ZoneInfo | timezone | None]:
    """Retire « (Europe/Vienna) » de la fin et renvoie le fuseau (None si inconnu)."""
    m = re.search(r"\(([A-Za-z_]+(?:/[A-Za-z_+-]+)*)\)\s*$", texte)
    if not m:
        return texte.strip(), ZoneInfo(FUSEAU_PAR_DEFAUT)
    nom = m.group(1)
    texte = texte[: m.start()].strip()
    if nom.upper() == "UTC":
        return texte, timezone.utc
    try:
        return texte, ZoneInfo(nom)
    except (ZoneInfoNotFoundError, ValueError):
        return texte, None


def _heure(texte: str) -> tuple[int, int] | None:
    m = re.fullmatch(r"(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", texte.strip(), re.I)
    if not m:
        return None
    h, minute, suffixe = int(m.group(1)), int(m.group(2) or 0), (m.group(3) or "").lower()
    if suffixe == "pm" and h != 12:
        h += 12
    if suffixe == "am" and h == 12:
        h = 0
    return (h, minute) if h < 24 and minute < 60 else None


def lire_reinitialisation(texte: str, maintenant: datetime) -> int | None:
    """« in 2h », « 5am (Europe/Vienna) », « Dec 2 at 12am », « Nov 27 », « now » → secondes epoch (None si illisible)."""
    t = texte.strip().rstrip(".").strip()
    if re.fullmatch(r"now", t, re.I):
        return int(maintenant.timestamp())
    relatif = re.fullmatch(r"in\s+(.+)", t, re.I)
    if relatif:
        total, vu = 0, False
        for nombre, unite in re.findall(r"(\d+)\s*(d|days?|h|hours?|hrs?|m|min(?:ute)?s?)\b", relatif.group(1), re.I):
            u = unite.lower()
            total += int(nombre) * (86400 if u.startswith("d") else 3600 if u.startswith("h") else 60)
            vu = True
        return int(maintenant.timestamp()) + total if vu else None
    t, fuseau = _fuseau(t)
    if fuseau is None:
        return None
    local = maintenant.astimezone(fuseau)
    date = re.fullmatch(r"([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(?:at\s+)?(.+))?", t, re.I)
    if date and date.group(1).lower() in MOIS:
        h_m = _heure(date.group(3)) if date.group(3) else (0, 0)
        if h_m is None:
            return None
        quand = datetime(local.year, MOIS[date.group(1).lower()], int(date.group(2)), h_m[0], h_m[1], tzinfo=fuseau)
        if quand < local - timedelta(days=1):
            quand = quand.replace(year=quand.year + 1)
        return int(quand.timestamp())
    h_m = _heure(t)
    if h_m is None:
        return None
    quand = local.replace(hour=h_m[0], minute=h_m[1], second=0, microsecond=0)
    if quand <= local:
        quand += timedelta(days=1)
    return int(quand.timestamp())


def _texte_reinit(ligne: str) -> str | None:
    m = REINIT.search(ligne)
    if not m:
        return None
    t = m.group(1).strip()
    # « (Resets 5am (Europe/Vienna)) » : retirer les parenthèses fermantes en trop.
    while t.endswith(")") and t.count(")") > t.count("("):
        t = t[:-1].rstrip()
    return t


def lire_ecran(texte: str, maintenant: datetime) -> dict | None:
    """Écran de /usage → { courriel, fenetres: [{ fenetre, reste, reinit_le }] }, ou None si rien d'utile."""
    propre = nettoyer(texte)
    # Claude Code redessine l'écran : on lit le dernier affichage complet (à partir du dernier « Current session »).
    debuts = [m.start() for m in re.finditer(r"current\s+session", propre, re.I)]
    for debut in reversed(debuts):
        if POURCENT.search(propre[debut:]):
            propre = propre[debut:] + "\n" + "\n".join(l for l in propre[:debut].split("\n") if re.match(r"account\s*:", l.strip(), re.I))
            break
    lignes = [l for l in propre.split("\n") if l]
    fenetres: list[dict] = []
    courante: dict | None = None
    courriel = None
    for ligne in lignes:
        if re.match(r"account\s*:", ligne, re.I):
            m = COURRIEL.search(ligne)
            courriel = m.group(0).lower() if m else courriel
        for motif, nom in LIBELLES:
            if motif.search(ligne):
                courante = next((f for f in fenetres if f["fenetre"] == nom), None)
                if courante is None:
                    courante = {"fenetre": nom, "reste": None, "reinit_le": None}
                    fenetres.append(courante)
                break
        if courante is None:
            continue
        p = POURCENT.search(ligne)
        if p and courante["reste"] is None:
            valeur = float(p.group(1).replace(",", "."))
            reste = valeur if p.group(2).lower() in ("left", "remaining") else 100 - valeur
            courante["reste"] = max(0, min(100, round(reste, 1)))
        r = _texte_reinit(ligne)
        if r and courante["reinit_le"] is None:
            courante["reinit_le"] = lire_reinitialisation(r, maintenant)
    utiles = [f for f in fenetres if f["reste"] is not None]
    for f in utiles:
        if float(f["reste"]).is_integer():
            f["reste"] = int(f["reste"])
    if not any(f["fenetre"] in ("session", "semaine") for f in utiles):
        return None
    return {"courriel": courriel, "fenetres": utiles}
