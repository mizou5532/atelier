-- Resets gratuits « à réclamer » encore disponibles sur chaque compte Claude (lus à l'écran sur claude.ai). Ajout seulement.
CREATE TABLE resets_compte (
  compte_id INTEGER PRIMARY KEY REFERENCES comptes_ia(id),
  nombre INTEGER NOT NULL,
  prochaine_fin TEXT,
  maj_le TEXT NOT NULL
);
