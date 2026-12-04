const champs = ["retourSemaine", "atelier", "jetonId", "jetonSecret"];
const DEFAUTS = { retourSemaine: "jours" };
chrome.storage.local.get("options").then(({ options }) => {
  for (const c of champs) document.getElementById(c).value = (options && options[c]) || DEFAUTS[c] || "";
});
// Le choix du retour s'applique tout de suite (sans « Enregistrer »).
document.getElementById("retourSemaine").addEventListener("change", async (e) => {
  const { options } = await chrome.storage.local.get("options");
  await chrome.storage.local.set({ options: { ...(options || {}), retourSemaine: e.target.value } });
  document.getElementById("message").textContent = "Retour de la semaine enregistré.";
});
document.getElementById("garder").addEventListener("click", async () => {
  const options = Object.fromEntries(champs.map((c) => [c, document.getElementById(c).value.trim()]));
  await chrome.storage.local.set({ options });
  document.getElementById("message").textContent = "Enregistré.";
});
