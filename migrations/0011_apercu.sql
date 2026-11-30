-- Aperçu : une photo de la page d'accueil du site de chaque projet, prise par Atelier (navigateur de Cloudflare).
ALTER TABLE projets ADD COLUMN apercu TEXT;        -- image en « data:image/jpeg;base64,… »
ALTER TABLE projets ADD COLUMN apercu_maj TEXT;    -- quand la photo a été prise (sert à rafraîchir l'image)
ALTER TABLE projets ADD COLUMN apercu_site TEXT;   -- l'adresse photographiée
ALTER TABLE projets ADD COLUMN apercu_essai TEXT;  -- dernier essai, réussi ou non (évite de réessayer en boucle)
ALTER TABLE projets ADD COLUMN apercu_etat TEXT CHECK (apercu_etat IN ('ok','cadenas','echec'));
-- Description courte du dépôt, telle qu'écrite sur GitHub.
ALTER TABLE depots ADD COLUMN description TEXT;
