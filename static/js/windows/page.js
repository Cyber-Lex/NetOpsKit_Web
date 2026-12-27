// Page « Déploiement Windows » : le contenu n'est chargé qu'à la première ouverture
import { act, h, page } from "../core.js";

export function windowsPage() {
  const body = h("div", {}, h("p", { class: "soft" }, "Chargement…"));
  let opened;
  return Object.assign(page("Déploiement Windows", "Déploiement Windows", body), {
    show() {
      act(null, async () => {
        opened ||= import("./workspace.js").then(module => module.workspace());
        try { const view = await opened; if (view !== body.firstChild) body.replaceChildren(view); } catch (error) { opened = null; body.replaceChildren(h("p", { class: "bad" }, "Le module n'a pas pu être chargé. Revenez sur cette page pour réessayer.")); throw error; }
      });
    },
  });
}
