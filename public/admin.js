const tokenEl = document.querySelector("#token"),
  statusEl = document.querySelector("#status"),
  queueView = document.querySelector("#queue-view"),
  termsView = document.querySelector("#terms-view");
tokenEl.value = sessionStorage.getItem("plainword-admin-token") || "";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
// The token is optional: a person who came through Cloudflare Access and has an admin account needs none.
function auth() {
  const t = tokenEl.value.trim();
  if (!t) {
    sessionStorage.removeItem("plainword-admin-token");
    return {};
  }
  sessionStorage.setItem("plainword-admin-token", t);
  return { authorization: `Bearer ${t}` };
}
async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...auth(), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
function input(name, label, value = "", opts = "") {
  return `<label class="field"><span>${esc(label)}</span><input name="${name}" value="${esc(value)}" ${opts}></label>`;
}
function textarea(name, label, value = "", opts = "") {
  return `<label class="field full"><span>${esc(label)}</span><textarea name="${name}" rows="3" ${opts}>${esc(value)}</textarea></label>`;
}
// Inskickat enbart till granskaren; förifylls aldrig i ett publicerat fält.
function submitted(label, value) {
  return value ? `<div class="label">${esc(label)}</div><div class="value">${esc(value)}</div>` : "";
}
function publicationFields(x = {}) {
  return `<div class="grid">${input("term", "Term *", x.term, 'required maxlength="200"')}${input("rattsomrade", "Rättsområde *", x.rattsomrade || x.foreslaget_rattsomrade || "Annat", 'required maxlength="100"')}${textarea("allmansprak", "Ordbokens/allmänspråkets betydelse *", x.allmansprak || x.foreslagen_vardagsbetydelse || "", 'required maxlength="4000"')}${input("sprak_kalla_namn", "Språkkälla — namn *", x.sprak_kalla_namn || "", 'required maxlength="300"')}${input("sprak_kalla_url", "Språkkälla — URL *", x.sprak_kalla_url || "", 'required type="url" maxlength="2000"')}${textarea("institution", "Institutionens användning *", x.institution || x.foreslagen_juridisk_definition || "", 'required maxlength="4000"')}${input("institution_kalla_namn", "Institutionell källa — namn *", x.institution_kalla_namn || "", 'required maxlength="300"')}${input("institution_kalla_url", "Institutionell källa — URL *", x.institution_kalla_url || "", 'required type="url" maxlength="2000"')}${textarea("skillnad", "Skillnaden *", x.skillnad || "", 'required maxlength="4000"')}${textarea("notering", "Notering", x.notering || "", 'maxlength="2000"')}</div>`;
}
function publicationFrom(card) {
  const data = {};
  for (const el of card.querySelectorAll(".publication [name]")) data[el.name] = el.value.trim();
  return data;
}
function validate(card) {
  for (const el of card.querySelectorAll(".publication [required]"))
    if (!el.reportValidity()) return false;
  return true;
}
function renderQueue(items) {
  if (!items.length) {
    queueView.innerHTML = '<div class="empty">Kön är tom.</div>';
    return;
  }
  queueView.innerHTML = items
    .map(
      (x) =>
        `<article class="card" data-submission-id="${esc(x.id)}"><h2>${esc(x.term)}</h2><div class="meta">#${esc(x.id)} · ${esc(x.created_at || "")}${x.reviewer_note ? ` · ${esc(x.reviewer_note)}` : ""}</div><div class="label">Inskickad allmänspråklig betydelse</div><div class="value">${esc(x.foreslagen_vardagsbetydelse || "")}</div><div class="label">Inskickad institutionell användning</div><div class="value">${esc(x.foreslagen_juridisk_definition || "")}</div>${submitted("Inskickade källor och exempel", x.foreslagen_exempel)}${submitted("Inskickarens namn", x.inskickare_namn)}${submitted("Inskickarens kommentar", x.inskickare_kommentar)}<section class="publication"><h3>Publiceringspost</h3>${publicationFields(x)}</section><textarea class="note" placeholder="Intern granskningsanteckning" maxlength="2000"></textarea><div class="actions"><button class="btn primary" data-review="approve" type="button">Godkänn och publicera</button><button class="btn reject" data-review="reject" type="button">Avslå</button></div></article>`,
    )
    .join("");
}
function renderTerms(items) {
  if (!items.length) {
    termsView.innerHTML = '<div class="empty">Inga termposter.</div>';
    return;
  }
  termsView.innerHTML = items
    .map(
      (x) =>
        `<article class="card" data-term-id="${esc(x.id)}"><h2>${esc(x.term)} <span class="badge">${esc(x.status)}</span></h2><div class="meta">#${esc(x.id)} · publicerad ${esc(x.published_at || "")} · uppdaterad ${esc(x.updated_at || "")}</div><section class="publication">${publicationFields(x)}</section><div class="actions"><button class="btn primary" data-save type="button">Spara</button><button class="btn" data-status="${x.status === "published" ? "archived" : "published"}" type="button">${x.status === "published" ? "Arkivera" : "Återpublicera"}</button></div></article>`,
    )
    .join("");
}
const setupEl = document.querySelector("#setup");
function renderSetup(s) {
  // Redrawing the panel after an add or a remove must not fold it up again.
  const open = setupEl.querySelector("details")?.open ? " open" : "";
  const parts = [];
  if (!s.accessConfigured) {
    parts.push(
      '<div class="hint">Cloudflare Access är inte konfigurerat, så adminkonton är avstängda. Logga in med ADMIN_TOKEN nedan.</div>',
    );
  } else {
    if (!s.hasAdmin) {
      parts.push(
        s.signedIn
          ? `<h2>Välkommen</h2><p class="hint">Det finns inget adminkonto än. Skapa det första för <strong>${esc(s.email)}</strong>, som du är inloggad som via Cloudflare Access. Om ACCESS_FIRST_ADMIN inte är satt, fyll i ADMIN_TOKEN nedan först.</p><div class="actions"><button class="btn primary" data-claim type="button">Skapa adminkonto</button></div>`
          : '<h2>Välkommen</h2><p class="hint">Det finns inget adminkonto än. Logga in via Cloudflare Access för att skapa det första.</p>',
      );
    }
    if (s.isAdmin) {
      const rows = (s.admins || [])
        .map(
          (a) =>
            `<li>${esc(a.email)}${a.email === s.email ? "" : ` <button class="btn" data-remove="${esc(a.email)}" type="button">Ta bort</button>`}</li>`,
        )
        .join("");
      parts.push(
        `<details${open}><summary>Adminkonton</summary><ul>${rows}</ul><label class="field"><span>Lägg till e-postadress</span><input id="new-admin" type="email" maxlength="254" autocomplete="off"></label><div class="actions"><button class="btn primary" data-add type="button">Lägg till</button></div></details>`,
      );
    } else if (s.hasAdmin && s.signedIn) {
      parts.push(
        `<div class="hint">Du är inloggad som <strong>${esc(s.email)}</strong>, men det kontot är inte admin. Be en admin lägga till din e-postadress.</div>`,
      );
    }
  }
  if (!parts.length) {
    setupEl.innerHTML = "";
    setupEl.classList.add("hidden");
    return;
  }
  setupEl.innerHTML = parts.join("");
  setupEl.classList.remove("hidden");
}
async function loadSetup() {
  try {
    const s = await api("/admin/api/setup");
    renderSetup(s);
    return s;
  } catch (err) {
    setupEl.innerHTML = `<div class="hint">${esc(err.message || "Adminstatus kunde inte läsas.")}</div>`;
    setupEl.classList.remove("hidden");
    return null;
  }
}
async function changeSetup(body) {
  try {
    await api("/admin/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const s = await loadSetup();
    // Only a claim gives access to the queue and terms; add and remove leave unsaved edits alone.
    if (body.action === "claim" && s?.isAdmin) await loadAll();
  } catch (err) {
    statusEl.textContent = err.message || String(err);
  }
}
setupEl.addEventListener("click", (e) => {
  if (e.target.closest("[data-claim]")) changeSetup({ action: "claim" });
  const remove = e.target.closest("[data-remove]");
  if (remove) changeSetup({ action: "remove", email: remove.dataset.remove });
  if (e.target.closest("[data-add]")) changeSetup({ action: "add", email: setupEl.querySelector("#new-admin").value });
});
// Båda listorna ritas om från servern efter en åtgärd, så det som skrivits i de andra
// korten följer med. "saved" är kortet vars egen text just skickades.
const CARDS = "[data-submission-id], [data-term-id]";
const cardKey = (card) => `${card.dataset.submissionId ?? ""}/${card.dataset.termId ?? ""}`;
const fieldKey = (el) => el.getAttribute("name") || el.className;
function unsavedEdits(saved) {
  const edits = new Map();
  for (const card of document.querySelectorAll(CARDS)) {
    if (card === saved) continue;
    const changed = [...card.querySelectorAll("input, textarea")].filter((el) => el.value !== el.defaultValue);
    if (changed.length) edits.set(cardKey(card), changed.map((el) => [fieldKey(el), el.value]));
  }
  return edits;
}
function restoreEdits(edits) {
  for (const card of document.querySelectorAll(CARDS)) {
    const values = new Map(edits.get(cardKey(card)));
    for (const el of card.querySelectorAll("input, textarea"))
      if (values.has(fieldKey(el))) el.value = values.get(fieldKey(el));
  }
}
async function loadAll(saved) {
  statusEl.textContent = "Laddar…";
  try {
    const [q, t] = await Promise.all([api("/admin/api/queue"), api("/admin/api/terms")]);
    const edits = unsavedEdits(saved);
    renderQueue(q.submissions || []);
    renderTerms(t.terms || []);
    restoreEdits(edits);
    statusEl.textContent = `${(q.submissions || []).length} väntande · ${(t.terms || []).length} termposter.`;
  } catch (e) {
    statusEl.textContent = e.message || String(e);
  }
}
queueView.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-review]");
  if (!b) return;
  const card = b.closest("[data-submission-id]"),
    action = b.dataset.review;
  if (action === "approve" && !validate(card)) return;
  b.disabled = true;
  try {
    const body = { action, note: card.querySelector(".note").value.trim() };
    if (action === "approve") body.publication = publicationFrom(card);
    await api(`/admin/api/review/${card.dataset.submissionId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    await loadAll(card);
  } catch (err) {
    statusEl.textContent = err.message || String(err);
    b.disabled = false;
  }
});
termsView.addEventListener("click", async (e) => {
  const card = e.target.closest("[data-term-id]");
  if (!card) return;
  const id = card.dataset.termId;
  try {
    let saved;
    if (e.target.closest("[data-save]")) {
      if (!validate(card)) return;
      await api(`/admin/api/terms/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ publication: publicationFrom(card) }),
      });
      saved = card;
    } else {
      const b = e.target.closest("[data-status]");
      if (!b) return;
      await api(`/admin/api/terms/${id}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: b.dataset.status }),
      });
    }
    await loadAll(saved);
  } catch (err) {
    statusEl.textContent = err.message || String(err);
  }
});
document.querySelectorAll("[data-tab]").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("active", x === b));
    queueView.classList.toggle("hidden", b.dataset.tab !== "queue");
    termsView.classList.toggle("hidden", b.dataset.tab !== "terms");
  }),
);
const refresh = () => Promise.all([loadSetup(), loadAll()]);
document.querySelector("#load").addEventListener("click", refresh);
tokenEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") refresh();
});
// Someone who came through Access may already be an admin: show the wizard if there is none, and the queue if there is.
loadSetup().then((s) => {
  if (s?.isAdmin) loadAll();
});
