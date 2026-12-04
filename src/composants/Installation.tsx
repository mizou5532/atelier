/** Réglages → installer l'extension Chrome (lecture des quotas à l'écran, changement de compte d'un clic). */
export function ReglageExtension() {
  const commande = "irm https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension.ps1 | iex";
  const commandeMac = "curl -fsSL https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension-mac.sh | bash";
  return (
    <section className="carte">
      <h2>Extension Chrome</h2>
      <p className="discret">Elle lit tes quotas chaque fois que tu les vois sur claude.ai (page Usage ou sous une conversation) ou dans « View Usage » d'Antigravity, et le bouton « Ouvrir » change de compte pour toi. Elle n'envoie rien à Google ni à Anthropic, et tes sessions restent sur ton ordinateur.</p>
      <p><strong>Sur Windows (avec mises à jour automatiques) :</strong></p>
      <ol className="etapes">
        <li>Ouvre PowerShell (touche Windows, tape « PowerShell », Entrée).</li>
        <li>Colle cette ligne, puis Entrée : <code>{commande}</code> <button type="button" className="bouton-doux" onClick={() => navigator.clipboard?.writeText(commande)}>Copier</button></li>
        <li>Chrome s'ouvre sur <code>chrome://extensions</code> : retire l'ancienne « Atelier – quotas », active « Mode développeur », clique « Charger l'extension non empaquetée » et colle le chemin (déjà copié).</li>
      </ol>
      <p className="discret">C'est tout : ensuite, chaque nouvelle version s'installe toute seule (vérification toutes les 30 minutes, sans fenêtre), et la fenêtre de l'extension a un bouton « Mettre à jour maintenant ».</p>
      <p className="discret">Une fenêtre de terminal s'ouvre et se referme toute seule de temps en temps ? Elle vient d'une installation d'avant le 4 décembre : recolle la ligne ci-dessus une fois dans PowerShell, et elle ne reviendra plus.</p>
      <p><strong>Sur Mac (avec mises à jour automatiques) :</strong></p>
      <ol className="etapes">
        <li>Ouvre le Terminal (Cmd+Espace, tape « Terminal », Entrée).</li>
        <li>Colle cette ligne, puis Entrée : <code>{commandeMac}</code> <button type="button" className="bouton-doux" onClick={() => navigator.clipboard?.writeText(commandeMac)}>Copier</button></li>
        <li>Dans Chrome, <code>chrome://extensions</code> : retire l'ancienne « Atelier – quotas », active « Mode développeur », clique « Charger l'extension non empaquetée », appuie sur Cmd+Maj+G, colle le chemin (déjà copié), Entrée, puis « Sélectionner ».</li>
      </ol>
      <p className="discret">Sans installation : <a href="/atelier-extension.zip" download>Télécharger l'extension</a> (mise à jour à la main).</p>
    </section>
  );
}

/** Réglages → installer le service du serveur maison (Claude Code qui lit /usage pour tes deux comptes Claude). */
export function ReglageServeur() {
  return (
    <section className="carte">
      <h2>Service du serveur maison</h2>
      <p className="discret">Facultatif : ton serveur lit les quotas de tes deux comptes Claude toutes les 15 minutes avec Claude Code, même quand tu n'ouvres rien.</p>
      <ol className="etapes">
        <li>Crée le jeton : dans le <a href="https://one.dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">tableau de bord Cloudflare Zero Trust</a>, Access → Service credentials → « Create Service Token », nom <code>atelier-serveur</code>, durée « Non-expiring ». Garde la page ouverte : le secret ne s'affiche qu'une fois.</li>
        <li>Autorise-le : Access → Applications → « atelier » → Policies → « Add a policy », action <strong>Service Auth</strong>, Include → Service Token → <code>atelier-serveur</code>.</li>
        <li>Sur ton Mac, ouvre le Terminal et tape : <code>ssh volcan@serveur</code></li>
        <li>Puis : <code>git clone https://github.com/mizou5532/atelier.git ~/services/atelier-src &amp;&amp; ~/services/atelier-src/serveur/installer.sh</code></li>
        <li>Colle l'identifiant (Client ID) et le secret (Client Secret) du jeton quand le script les demande, puis connecte tes deux comptes Claude comme il l'explique.</li>
      </ol>
    </section>
  );
}
