-- Images des projets, par ordre de priorité : la tienne, la photo du site, une capture du dépôt, une illustration de l'IA.
ALTER TABLE projets ADD COLUMN image_main TEXT;          -- image envoyée par toi (data:image/…)
ALTER TABLE projets ADD COLUMN image_main_maj TEXT;
ALTER TABLE projets ADD COLUMN image_depot TEXT;         -- capture trouvée dans le dépôt (README, dossier de captures, apercu.png…)
ALTER TABLE projets ADD COLUMN image_depot_chemin TEXT;  -- d'où elle vient
ALTER TABLE projets ADD COLUMN image_depot_maj TEXT;
ALTER TABLE projets ADD COLUMN illustration TEXT;        -- maquette de l'écran dessinée par l'IA (SVG filtré)
ALTER TABLE projets ADD COLUMN illustration_maj TEXT;
ALTER TABLE projets ADD COLUMN illustration_pour TEXT;   -- état du projet quand elle a été dessinée (évite de redessiner pour rien)
ALTER TABLE projets ADD COLUMN apercu_http INTEGER;      -- réponse du site à la dernière photo (404 = adresse périmée)
-- Relance la découverte une fois pour chercher les captures dans les dépôts déjà connus
-- (le logo et le nom choisis à la main restent intacts : la découverte les respecte).
UPDATE projets SET decouverte_pour = NULL;
