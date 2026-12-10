// Dersaadet: reads places.json and renders the page.

const $ = (id) => document.getElementById(id);

// Escape text before inserting it into HTML
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const compareTr = (a, b) => a.localeCompare(b, "tr");
const average = (list) => (list.length ? list.reduce((sum, p) => sum + p.rating, 0) / list.length : 0);
const oneDecimal = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Parses "2026-03-14" as a local date (new Date("2026-03-14") would treat it as UTC)
const isValidDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const parseDate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const formatDate = (s) => parseDate(s).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });

// Place types, shown on the page as they are written here
const TYPES = ["Müze", "Saray", "Cami", "Tarihi yapı", "Park ve koru", "Cadde ve çarşı", "Yeme içme", "Diğer"];

let DATA = { places: [], hotels: [] }; // raw contents of places.json
let PLACES = [];
let HOTELS = [];

// Hooks that admin.js overrides in owner mode; visitors always use these defaults
const hooks = {
  loadJson: async () => {
    const res = await fetch("places.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    return res.json();
  },
  photoSrc: (path) => path,
};
const state = { district: "Tümü", type: "Tümü", query: "", sort: "rating-desc", openId: null };

/* ---------- Data ---------- */

async function loadData() {
  try {
    applyData(await hooks.loadJson());
  } catch (err) {
    $("list").innerHTML =
      '<div class="empty">Veri yüklenemedi. Sayfayı dosyadan çift tıklayarak değil, bir sunucu üzerinden aç (ör. VS Code Live Server).</div>';
    console.error(err);
  }
}

function applyData(data) {
  DATA = { places: data.places || [], hotels: data.hotels || [] };
  PLACES = DATA.places.map((p, i) => ({
    id: "p" + i,
    name: String(p.name),
    district: String(p.district),
    rating: Number(p.rating),
    type: TYPES.includes(p.type) ? p.type : "Diğer",
    date: isValidDate(p.date) ? p.date : "",
    photos: Array.isArray(p.photos) ? p.photos.map(String) : [],
  }));
  HOTELS = DATA.hotels;
  renderAll();
}

/* ---------- Summary and districts ---------- */

function districtGroups() {
  const groups = {};
  for (const p of PLACES) (groups[p.district] ??= []).push(p);
  return Object.entries(groups)
    .map(([district, list]) => ({ district, count: list.length, avg: average(list) }))
    .sort((a, b) => b.count - a.count || b.avg - a.avg);
}

function renderStats() {
  const items = [
    [PLACES.length, "mekan gezildi"],
    [districtGroups().length, "semt"],
    [oneDecimal(average(PLACES)) + " / 10", "ortalama puan"],
    [PLACES.filter((p) => p.rating === 10).length, "tam puanlık yer"],
    [PLACES.reduce((sum, p) => sum + p.photos.length, 0), "fotoğraf"],
  ];
  $("stats").innerHTML = items.map(([value, label]) => `<div><b>${esc(value)}</b><span>${label}</span></div>`).join("");
}

function renderDistrictChips() {
  const all = [{ district: "Tümü", count: PLACES.length }, ...districtGroups()];
  $("dchips").innerHTML = all
    .map((g) => `<button class="chip" type="button" data-s="${esc(g.district)}" aria-pressed="${g.district === state.district}">${esc(g.district)} · ${g.count}</button>`)
    .join("");
}

function renderDistrictBars() {
  const groups = districtGroups();
  if (!groups.length) {
    $("dtitle").textContent = "Semtler";
    $("dnote").textContent = "Henüz mekan yok.";
    $("rows").innerHTML = "";
    return;
  }
  const max = Math.max(...groups.map((g) => g.count));
  const best = [...groups].sort((a, b) => b.avg - a.avg)[0];
  const top = groups[0];
  $("dtitle").textContent = `En çok ${top.district}’ta gezdim`;
  $("dnote").textContent = `${groups.length} semtte ${PLACES.length} yer var. ${top.district} ${top.count} mekanla başı çekiyor; ortalaması en yüksek semt ${oneDecimal(best.avg)} ile ${best.district}. Bir semte dokununca listede yalnızca orası görünür.`;
  $("rows").innerHTML = groups
    .map(
      (g) => `<button class="row" type="button" data-s="${esc(g.district)}">
        <b>${esc(g.district)}</b>
        <div class="bar"><span style="width:${((g.count / max) * 100).toFixed(1)}%"></span></div>
        <em>${g.count} yer · ort. ${oneDecimal(g.avg)}</em>
      </button>`
    )
    .join("");
}

/* ---------- Place cards ---------- */

function getSorter() {
  const byDate = (dir) => (a, b) =>
    !a.date - !b.date || (a.date && b.date ? dir * a.date.localeCompare(b.date) : 0) || compareTr(a.name, b.name);
  return {
    "rating-desc": (a, b) => b.rating - a.rating || compareTr(a.name, b.name),
    "rating-asc": (a, b) => a.rating - b.rating || compareTr(a.name, b.name),
    "date-desc": byDate(-1),
    "date-asc": byDate(1),
    name: (a, b) => compareTr(a.name, b.name),
  }[state.sort];
}

function renderCard(p) {
  const cover = p.photos[0];
  return `<article class="card${cover ? " has" : ""}">
    ${cover ? `<div class="cover"><img src="${esc(hooks.photoSrc(cover))}" alt="" loading="lazy"><span>${p.photos.length} fotoğraf</span></div>` : ""}
    <div class="stamp${p.rating === 10 ? " top" : ""}" aria-label="Puan ${p.rating} / 10">${p.rating}</div>
    <h3><button class="open" type="button" data-open="${p.id}">${esc(p.name)}</button></h3>
    <div class="meta"><span>${esc(p.district)}</span><span>${esc(p.type)}</span></div>
    <span class="date${p.date ? "" : " none"}">${p.date ? formatDate(p.date) : "Tarih girilmedi"}</span>
    <div class="meter" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < p.rating ? "on" : ""}"></i>`).join("")}</div>
  </article>`;
}

function renderList() {
  const q = state.query.toLocaleLowerCase("tr");
  const list = PLACES.filter(
    (p) =>
      (state.district === "Tümü" || p.district === state.district) &&
      (state.type === "Tümü" || p.type === state.type) &&
      (!q || p.name.toLocaleLowerCase("tr").includes(q))
  ).sort(getSorter());

  $("count").textContent = list.length + " mekan";
  $("list").innerHTML = list.length
    ? list.map(renderCard).join("")
    : '<div class="empty">Bu süzgece uyan mekan yok. Semt ya da türü değiştirmeyi dene.</div>';
}

/* ---------- Visit calendar ---------- */

function renderCalendar() {
  const dated = PLACES.filter((p) => p.date).sort((a, b) => b.date.localeCompare(a.date) || compareTr(a.name, b.name));
  const missing = PLACES.length - dated.length;

  $("calnote").textContent = dated.length
    ? `${dated.length} ziyaretin tarihi girildi${missing ? `, ${missing} mekan tarih bekliyor` : ""}. İlk ziyaret ${formatDate(dated.at(-1).date)}, son ziyaret ${formatDate(dated[0].date)}.`
    : "Henüz hiçbir mekana tarih girilmedi. Tarihli ziyaretler burada aya göre sıralanır.";

  const months = [];
  for (const p of dated) {
    const key = p.date.slice(0, 7);
    let month = months.find((m) => m.key === key);
    if (!month) months.push((month = { key, places: [] }));
    month.places.push(p);
  }

  $("months").innerHTML = months.length
    ? months
        .map(
          (m) => `<div class="month">
          <h3>${parseDate(m.key + "-01").toLocaleDateString("tr-TR", { month: "long", year: "numeric" })}</h3>
          ${m.places
            .map(
              (p) => `<button class="visit" type="button" data-open="${p.id}">
              <span class="d">${parseDate(p.date).getDate()}</span>
              <span class="th">${p.photos[0] ? `<img src="${esc(hooks.photoSrc(p.photos[0]))}" alt="" loading="lazy">` : ""}</span>
              <span><b>${esc(p.name)}</b><small>${esc(p.district)} · ${p.photos.length} fotoğraf</small></span>
              <em>${p.rating}/10</em>
            </button>`
            )
            .join("")}
        </div>`
        )
        .join("")
    : '<div class="empty">Takvim boş. Tarihli ziyaretler burada aya göre görünecek.</div>';
}

/* ---------- Hotels ---------- */

function renderHotels() {
  if (!HOTELS.length) return;
  const favorite = HOTELS.reduce((a, b) => (b.rating > a.rating ? b : a));
  $("hsub").textContent = `${HOTELS.length} otelde kaldım; favorim ${favorite.rating} puanla ${favorite.name}.`;
  $("hotels").innerHTML = [...HOTELS]
    .sort((a, b) => b.rating - a.rating)
    .map(
      (h) => `<article class="ticket">
        <div class="l"><small>Konaklama</small><h3>${esc(h.name)}</h3><p>${esc(h.district)}</p></div>
        <div class="r"><div><b>${esc(h.rating)}</b><span>/ 10 puan</span></div></div>
      </article>`
    )
    .join("");
}

function renderAll() {
  renderStats();
  renderDistrictChips();
  renderList();
  renderDistrictBars();
  renderCalendar();
  renderHotels();
}

/* ---------- Place dialog and photo viewer ---------- */

const dialog = $("dlg");
const findPlace = (id) => PLACES.find((p) => p.id === id);

function openDialog(id) {
  const p = findPlace(id);
  if (!p) return;
  state.openId = id;
  $("dtitle2").textContent = p.name;
  $("dsub").textContent = `${p.district} · ${p.type} · ${p.rating}/10`;
  $("dshow").textContent = p.date ? `Ziyaret: ${formatDate(p.date)}` : "Ziyaret tarihi girilmedi.";
  $("dshow").className = "date" + (p.date ? "" : " none");
  $("gal").innerHTML = p.photos.length
    ? p.photos
        .map(
          (src, i) => `<div class="ph"><button class="v" type="button" data-lb="${i}" aria-label="Fotoğraf ${i + 1}">
            <img src="${esc(hooks.photoSrc(src))}" alt="${esc(p.name)} fotoğrafı ${i + 1}" loading="lazy"></button></div>`
        )
        .join("")
    : '<div class="empty" style="grid-column:1/-1">Bu mekan için henüz fotoğraf yok.</div>';
  if (!dialog.open) dialog.showModal();
  document.dispatchEvent(new CustomEvent("placeopen", { detail: { id, index: Number(id.slice(1)) } }));
}

function closeDialog() {
  closeViewer();
  dialog.close();
}

let photoIndex = 0;
function showPhoto() {
  const p = findPlace(state.openId);
  if (!p || !p.photos.length) return closeViewer();
  photoIndex = (photoIndex + p.photos.length) % p.photos.length;
  $("lbimg").src = hooks.photoSrc(p.photos[photoIndex]);
  $("lbimg").alt = `${p.name} fotoğrafı ${photoIndex + 1} / ${p.photos.length}`;
}
function openViewer(i) {
  photoIndex = i;
  dialog.appendChild($("lb"));
  $("lb").classList.add("on");
  showPhoto();
  $("lbx").focus();
}
function closeViewer() {
  $("lb").classList.remove("on");
}

/* ---------- Events ---------- */

$("type").innerHTML = ["Tümü", ...TYPES].map((t) => `<option value="${t}">${t === "Tümü" ? "Tüm türler" : t}</option>`).join("");

document.addEventListener("click", (e) => {
  const opener = e.target.closest("[data-open]");
  if (opener) return openDialog(opener.dataset.open);

  const district = e.target.closest("[data-s]");
  if (district) {
    state.district = district.dataset.s;
    renderDistrictChips();
    renderList();
    if (district.classList.contains("row")) $("places").scrollIntoView();
  }
});

$("q").addEventListener("input", (e) => {
  state.query = e.target.value.trim();
  renderList();
});
$("type").addEventListener("change", (e) => {
  state.type = e.target.value;
  renderList();
});
$("sort").addEventListener("change", (e) => {
  state.sort = e.target.value;
  renderList();
});

$("dclose").addEventListener("click", closeDialog);
dialog.addEventListener("click", (e) => e.target === dialog && closeDialog());
$("gal").addEventListener("click", (e) => {
  const thumb = e.target.closest("[data-lb]");
  if (thumb) openViewer(Number(thumb.dataset.lb));
});

$("lbp").addEventListener("click", () => { photoIndex--; showPhoto(); });
$("lbn").addEventListener("click", () => { photoIndex++; showPhoto(); });
$("lbx").addEventListener("click", closeViewer);
$("lb").addEventListener("click", (e) => e.target.id === "lb" && closeViewer());
document.addEventListener("keydown", (e) => {
  if (!$("lb").classList.contains("on")) return;
  if (e.key === "ArrowLeft") { photoIndex--; showPhoto(); }
  if (e.key === "ArrowRight") { photoIndex++; showPhoto(); }
  if (e.key === "Escape") { e.preventDefault(); closeViewer(); }
});

// Owner mode: admin.js is only loaded in a browser that has signed in (or via #admin)
const ADMIN_KEY = "dersaadet-token";
let ownerMode = location.hash === "#admin";
try {
  ownerMode = ownerMode || !!localStorage.getItem(ADMIN_KEY);
} catch (e) {}

let adminLoaded = false;
function loadAdmin(done) {
  if (adminLoaded) return done?.();
  adminLoaded = true;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "admin.css";
  document.head.appendChild(css);
  const js = document.createElement("script");
  js.src = "admin.js";
  js.onload = js.onerror = () => done?.();
  document.body.appendChild(js);
}

if (ownerMode) loadAdmin(loadData);
else loadData();

// Typing #admin into the address bar on an open page does not reload it
window.addEventListener("hashchange", () => {
  if (location.hash === "#admin") loadAdmin();
});