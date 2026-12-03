-- Quotas IA v2 (conception du 3 décembre 2026) : quatre comptes, lecture à l'écran, veille des resets.
-- Ajouts seulement.

ALTER TABLE comptes_ia ADD COLUMN courriel TEXT;
ALTER TABLE comptes_ia ADD COLUMN ouvrir TEXT;
ALTER TABLE quotas ADD COLUMN origine TEXT;

UPDATE comptes_ia SET nom = 'Google 1' WHERE id = 3 AND nom = 'Google (Antigravity)';
INSERT OR IGNORE INTO comptes_ia (id, nom, type, ordre) VALUES (4, 'Google 2', 'google', 4);
UPDATE comptes_ia SET ouvrir = 'https://claude.ai/code' WHERE type = 'claude' AND ouvrir IS NULL;
UPDATE comptes_ia SET ouvrir = 'https://antigravity.google.com/remote' WHERE type = 'google' AND ouvrir IS NULL;

UPDATE quotas SET origine = CASE source WHEN 'main' THEN 'main' ELSE 'barre' END WHERE origine IS NULL;

-- Association courriel → compte, pour Claude et Google (remplace courriels_claude, qui est gardée telle quelle).
CREATE TABLE courriels_ia (
  courriel TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('claude','google')),
  compte_id INTEGER REFERENCES comptes_ia(id),
  PRIMARY KEY (courriel, type)
);
INSERT INTO courriels_ia (courriel, type, compte_id) SELECT courriel, 'claude', compte_id FROM courriels_claude;

-- Un quota qui remonte avant son heure prévue (sert à confirmer un reset, ou à repérer un reset surprise).
CREATE TABLE remontees (
  compte_id INTEGER NOT NULL REFERENCES comptes_ia(id),
  fenetre TEXT NOT NULL,
  avant_reste INTEGER NOT NULL,
  apres_reste INTEGER NOT NULL,
  le TEXT NOT NULL,
  traitee INTEGER NOT NULL DEFAULT 0
);

-- Veille des resets annoncés.
CREATE TABLE annonces_reset (
  id TEXT PRIMARY KEY,
  produit TEXT NOT NULL CHECK (produit IN ('claude','antigravity')),
  type TEXT NOT NULL CHECK (type IN ('fait','prevu','a_reclamer','prevision')),
  annonce_le TEXT NOT NULL,
  reset_le TEXT,
  limite_le TEXT,
  portee TEXT NOT NULL DEFAULT '[]',
  lien TEXT,
  texte TEXT NOT NULL DEFAULT '',
  sources TEXT NOT NULL DEFAULT '[]',
  vue_le TEXT NOT NULL,
  notifiee INTEGER NOT NULL DEFAULT 0,
  rappel_envoye INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sources_reset (
  nom TEXT PRIMARY KEY,
  empreinte TEXT,
  analyse_le TEXT,
  derniere_reussite TEXT,
  erreur TEXT,
  erreur_depuis TEXT
);

CREATE TABLE reclames (
  annonce_id TEXT NOT NULL REFERENCES annonces_reset(id),
  compte_id INTEGER NOT NULL REFERENCES comptes_ia(id),
  PRIMARY KEY (annonce_id, compte_id)
);

CREATE TABLE arrivees_reset (
  annonce_id TEXT NOT NULL REFERENCES annonces_reset(id),
  compte_id INTEGER NOT NULL REFERENCES comptes_ia(id),
  le TEXT NOT NULL,
  PRIMARY KEY (annonce_id, compte_id)
);

-- Notifications web.
CREATE TABLE abonnements_push (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  cree_le TEXT NOT NULL
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  titre TEXT NOT NULL,
  corps TEXT NOT NULL,
  a_envoyer_le TEXT NOT NULL,
  envoyee_le TEXT
);
