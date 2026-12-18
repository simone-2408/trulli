// The tour owns the camera. This layer only presents real destinations and
// associated stills, including angles without a dedicated 8K photograph.
export function setupRoomNav(tour, { go, photoFor, openPhoto, closeMap }) {
  const el = key => document.getElementById("room-" + key);
  const nav = el("nav");
  const atlas = el("atlas");
  const filters = el("filters");
  const grid = el("grid");
  const focus = el("focus");
  const progress = el("progress");
  let currentRoom, currentNode, timer, lastFailed;

  function setFocus(clean) {
    document.body.classList.toggle("room-clean", clean);
    focus.setAttribute("aria-pressed", String(clean));
    focus.setAttribute("aria-label", clean ? "Mostra i comandi" : "Nascondi i comandi");
    focus.title = clean ? "Mostra i comandi (H)" : "Vista libera (H)";
    if (clean) closeMap();
    tour.setClean(clean);
  }

  function show(visible) {
    nav.hidden = !visible;
    if (!visible) {
      if (atlas.open) atlas.close();
      setFocus(false);
    }
    if (tour.active) tour.setClean(!visible || document.body.classList.contains("room-clean"));
  }

  function update(node) {
    currentNode = node;
    currentRoom = tour.rooms.find(r => r.points.includes(node));
    const { points, title } = currentRoom;
    const index = points.indexOf(node);
    el("name").textContent = title;
    el("position").textContent = (node.detail || node.label) + (node.preview ? " · Anteprima" : "");
    el("count").textContent = (index + 1) + " / " + points.length;
    el("count").hidden = el("stepper").hidden = points.length < 2;
    for (const [k, delta, label] of [["previous", -1, "Vista precedente"], ["next", 1, "Vista successiva"]]) {
      const target = points[(index + delta + points.length) % points.length];
      el(k).title = target.detail || target.label;
      el(k).setAttribute("aria-label", label + " · " + el(k).title);
      el(k).onclick = () => go(target.id);
    }
    const photo = photoFor(node);
    el("credit").hidden = !node.id.startsWith("GAR");
    el("still").hidden = !photo;
    if (photo) {
      el("still").querySelector("img").src = photo.thumbUrl;
      el("still").setAttribute("aria-label", "Foto 8K · " + photo.label);
      el("still").title = photo.label;
      el("still").onclick = () => openPhoto(photo.id);
    }
  }

  function drawCards(key) {
    for (const button of filters.children) {
      button.setAttribute("aria-pressed", String(button.dataset.key === key));
    }
    const nearby = key === "near";
    const choices = nearby
      ? currentNode.neighbors.map(id => tour.nodesById.get(id)).filter(n => n && tour.isNodeRendered(n.id))
      : tour.rooms.map(r => r.points[0]).filter(n => key === "all" || n.category === key);
    grid.replaceChildren();
    for (const point of choices) {
      const card = document.createElement("button");
      card.type = "button";
      card.dataset.nodeId = point.id;
      const thumb = document.createElement("img");
      thumb.alt = "";
      thumb.decoding = "async";
      thumb.src = "./tour_360/views/" + point.id + ".webp";
      thumb.onerror = () => {
        thumb.onerror = null;
        const photo = photoFor(point);
        if (photo) thumb.src = photo.thumbUrl;
      };
      const label = document.createElement("span");
      label.textContent = point.title || point.label;
      const detail = document.createElement("small");
      const room = tour.rooms.find(r => r.points.includes(point));
      detail.textContent = nearby ? point.detail || point.label
        : room.points.length === 1 ? "1 vista" : room.points.length + " viste";
      if (!nearby && room === currentRoom) card.setAttribute("aria-current", "location");
      card.append(thumb, label, detail);
      card.onclick = () => {
        atlas.close();
        go(point.id);
      };
      grid.appendChild(card);
    }
    grid.scrollTop = 0;
  }

  function browse() {
    if (nav.hidden || !currentNode) return;
    closeMap();
    filters.replaceChildren();
    const options = [["all", "Tutti"], ["giorno", "Zona giorno"], ["camere", "Camere"],
      ["bagni", "Bagni"], ["portali", "Accessi"], ["near", "Qui vicino"]];
    for (const [key, title] of options) {
      if (key === "near" && !currentNode.neighbors?.length) continue;
      if (!["all", "near"].includes(key) && !tour.rooms.some(r => r.points[0].category === key)) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = title;
      btn.dataset.key = key;
      btn.onclick = () => drawCards(key);
      filters.append(btn);
    }
    drawCards("all");
    atlas.showModal();
    filters.scrollLeft = 0;
  }

  tour.onLoading = (node, failed) => {
    clearTimeout(timer);
    lastFailed = failed;
    progress.hidden = !failed;
    el("retry").hidden = el("dismiss").hidden = !failed;
    progress.querySelector("span").textContent = failed
      ? "Panorama non disponibile · " + (failed.title || failed.label)
      : node ? "Apro " + (node.title || node.label) + "…" : "";
    if (node) timer = setTimeout(() => { progress.hidden = false; }, 280);
  };
  el("dismiss").onclick = () => { progress.hidden = true; };
  el("retry").onclick = () => { if (lastFailed) go(lastFailed.id); };
  el("close").onclick = () => atlas.close();
  atlas.onclick = e => {
    if (e.target !== atlas) return;
    const rect = atlas.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) atlas.close();
  };
  el("browse").onclick = browse;
  focus.onclick = () => setFocus(!tour.clean);

  function handleKey(e) {
    if (atlas.open) return true;
    if (nav.hidden || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(":popover-open")) return false;
    if (e.key.toLowerCase() === "h" || (e.key === "Escape" && tour.clean)) {
      setFocus(!tour.clean);
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      if (el("stepper").hidden) return false;
      el(e.key === "ArrowRight" ? "next" : "previous").click();
    } else if (e.key.toLowerCase() === "a") {
      if (tour.clean) setFocus(false);
      browse();
    } else return false;
    e.preventDefault();
    return true;
  }
  return { update, show, handleKey, browse, setFocus };
}
