// The Vault (bottom of the home page): two video guides behind a door. Click the door to open or close it.
(function () {
  const vault = document.getElementById("vault"), door = document.getElementById("vault-door"), body = document.getElementById("vault-body");
  if (!vault) return;
  const videos = [...body.querySelectorAll("video")];
  function set(open) {
    vault.classList.toggle("open", open);
    door.setAttribute("aria-expanded", String(open));
    door.querySelector(".vault-state").textContent = open ? "Close" : "Open";
    body.hidden = !open;
    if (!open) videos.forEach((v) => v.pause());
  }
  door.addEventListener("click", () => set(body.hidden));
  // one film at a time
  videos.forEach((v) => v.addEventListener("play", () => videos.forEach((o) => o !== v && o.pause())));
  // "Watch it" in the host-a-world box: back to the home page (data-back does that), then open the vault there
  const fromJoin = document.getElementById("vault-from-join");
  if (fromJoin) fromJoin.addEventListener("click", () => setTimeout(() => { set(true); vault.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60));
})();
