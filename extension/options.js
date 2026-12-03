const champs = ["atelier", "jetonId", "jetonSecret"];
chrome.storage.local.get("options").then(({ options }) => {
  for (const c of champs) document.getElementById(c).value = (options && options[c]) || "";
});
document.getElementById("garder").addEventListener("click", async () => {
  const options = Object.fromEntries(champs.map((c) => [c, document.getElementById(c).value.trim()]));
  await chrome.storage.local.set({ options });
  document.getElementById("message").textContent = "Enregistré.";
});
