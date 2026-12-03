/** Réglages → installer l'extension Chrome (lecture des quotas à l'écran, changement de compte d'un clic). */
export function ReglageExtension() {
  return (
    <section className="carte">
      <h2>Extension Chrome</h2>
      <p className="discret">Elle lit tes quotas quand tu ouvres ta page Usage sur claude.ai ou « View Usage » dans Antigravity, et le bouton « Ouvrir » change de compte pour toi. Elle n'envoie rien à Google ni à Anthropic, et tes sessions restent sur ton Mac.</p>
      <p><a className="bouton-doux" href="/atelier-extension.zip" download>Télécharger l'extension</a></p>
      <ol className="etapes">
        <li>Double-clique le fichier téléchargé pour le décompresser.</li>
        <li>Dans Chrome, va à <code>chrome://extensions</code> et active « Mode développeur » (en haut à droite).</li>
        <li>Clique « Charger l'extension non empaquetée » et choisis le dossier décompressé.</li>
        <li>Épingle l'extension (icône de casse-tête), puis connecte-toi une fois à chaque compte Claude et ouvre « View Usage » une fois avec chaque compte Google.</li>
      </ol>
      <p className="discret">Pour une nouvelle version : retélécharge, remplace le dossier, puis clique la flèche « Recharger » de l'extension.</p>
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
