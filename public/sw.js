// Service worker d'Atelier : reçoit les notifications de resets et ouvre la page Quotas au toucher.
self.addEventListener("push", (evenement) => {
  let donnees = {};
  try { donnees = evenement.data ? evenement.data.json() : {}; } catch { donnees = { corps: evenement.data ? evenement.data.text() : "" }; }
  evenement.waitUntil(self.registration.showNotification(donnees.titre || "Atelier", { body: donnees.corps || "", data: { url: "/quotas" }, lang: "fr-CA" }));
});

self.addEventListener("notificationclick", (evenement) => {
  evenement.notification.close();
  const url = (evenement.notification.data && evenement.notification.data.url) || "/quotas";
  evenement.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
    for (const f of fenetres) {
      if ("focus" in f) { if ("navigate" in f) f.navigate(url); return f.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
