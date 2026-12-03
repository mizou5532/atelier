import { useState } from "react";
import { api } from "../api";

const versOctets = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

/** Réglages → activer les notifications de resets sur cet appareil (iPhone : depuis l'app installée sur l'écran d'accueil). */
export function ReglageNotifications() {
  const [etat, setEtat] = useState<string | null>(null);
  const [actif, setActif] = useState(false);

  const activer = async () => {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setEtat("Ce navigateur ne reçoit pas les notifications. Sur l'iPhone, ouvre Atelier depuis l'icône de l'écran d'accueil.");
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") { setEtat("Notifications refusées par le navigateur. Tu peux les permettre dans ses réglages."); return; }
      const { cle } = await api.cleNotifications();
      if (!cle) { setEtat("Les notifications ne sont pas encore configurées sur Atelier (clé manquante)."); return; }
      const enregistrement = await navigator.serviceWorker.ready;
      const abonnement = await enregistrement.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: versOctets(cle) });
      await api.abonner(abonnement.toJSON());
      setActif(true);
      setEtat("Notifications activées sur cet appareil.");
    } catch {
      setEtat("L'activation n'a pas marché. Réessaie dans un moment.");
    }
  };

  return (
    <section className="carte">
      <h2>Notifications de resets</h2>
      <p className="discret">Une alerte quand un reset est annoncé, à réclamer ou arrivé sur un de tes comptes. Rien entre 23 h et 7 h, sauf la fin d'un reset à réclamer.</p>
      <div className="choix">
        <button type="button" onClick={activer}>Recevoir les notifications de resets</button>
        {actif && <button type="button" className="bouton-doux" onClick={() => api.essaiNotification().then(() => setEtat("Essai envoyé : il arrive d'ici quelques minutes."), () => setEtat("Essai impossible."))}>Envoyer un essai</button>}
      </div>
      {etat && <p className="carte-note" role="status">{etat}</p>}
    </section>
  );
}
