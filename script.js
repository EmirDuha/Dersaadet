// İstanbul defterim: veriyi data/mekanlar.json dosyasından okur ve sayfayı çizer.

const $ = (id) => document.getElementById(id);

// Dışarıdan gelen metni HTML'e güvenle koymak için
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const trSirala = (a, b) => a.localeCompare(b, "tr");
const ortalama = (liste) => (liste.length ? liste.reduce((t, m) => t + m.puan, 0) / liste.length : 0);
const birOndalik = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// "2026-03-14" gibi tarihleri yerel saatle okur (new Date("2026-03-14") UTC sayar)
const tarihGecerli = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const tarihOku = (s) => {
  const [y, a, g] = s.split("-").map(Number);
  return new Date(y, a - 1, g);
};
const tarihYaz = (s) => tarihOku(s).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });

const TURLER = ["Müze", "Saray", "Cami", "Tarihi yapı", "Park ve koru", "Cadde ve çarşı", "Yeme içme", "Diğer"];

let MEKANLAR = [];
let OTELLER = [];
const durum = { semt: "Tümü", tur: "Tümü", ara: "", sira: "pd", acik: null };

/* ---------- Veri ---------- */

async function veriYukle() {
  try {
    const cevap = await fetch("data/mekanlar.json");
    if (!cevap.ok) throw new Error(cevap.status);
    const veri = await cevap.json();
    MEKANLAR = (veri.mekanlar || []).map((m, i) => ({
      id: "m" + i,
      ad: String(m.ad),
      semt: String(m.semt),
      puan: Number(m.puan),
      tur: TURLER.includes(m.tur) ? m.tur : "Diğer",
      tarih: tarihGecerli(m.tarih) ? m.tarih : "",
      fotolar: Array.isArray(m.fotolar) ? m.fotolar.map(String) : [],
    }));
    OTELLER = veri.oteller || [];
    hepsiniCiz();
  } catch (hata) {
    $("list").innerHTML =
      '<div class="empty">Veri yüklenemedi. Sayfayı dosyadan çift tıklayarak değil, bir sunucu üzerinden aç (ör. VS Code Live Server).</div>';
    console.error(hata);
  }
}

/* ---------- Özet ve semtler ---------- */

function semtGruplari() {
  const gruplar = {};
  for (const m of MEKANLAR) (gruplar[m.semt] ??= []).push(m);
  return Object.entries(gruplar)
    .map(([semt, liste]) => ({ semt, sayi: liste.length, ort: ortalama(liste) }))
    .sort((a, b) => b.sayi - a.sayi || b.ort - a.ort);
}

function ozetCiz() {
  const kutular = [
    [MEKANLAR.length, "mekan gezildi"],
    [semtGruplari().length, "semt"],
    [birOndalik(ortalama(MEKANLAR)) + " / 10", "ortalama puan"],
    [MEKANLAR.filter((m) => m.puan === 10).length, "tam puanlık yer"],
    [MEKANLAR.reduce((t, m) => t + m.fotolar.length, 0), "fotoğraf"],
  ];
  $("stats").innerHTML = kutular.map(([sayi, yazi]) => `<div><b>${esc(sayi)}</b><span>${yazi}</span></div>`).join("");
}

function semtCiplerCiz() {
  const tum = [{ semt: "Tümü", sayi: MEKANLAR.length }, ...semtGruplari()];
  $("dchips").innerHTML = tum
    .map((g) => `<button class="chip" type="button" data-s="${esc(g.semt)}" aria-pressed="${g.semt === durum.semt}">${esc(g.semt)} · ${g.sayi}</button>`)
    .join("");
}

function semtCubuklariCiz() {
  const g = semtGruplari();
  const enCok = Math.max(...g.map((x) => x.sayi));
  const enIyi = [...g].sort((a, b) => b.ort - a.ort)[0];
  $("dtitle").textContent = `En çok ${g[0].semt}’ta gezdim`;
  $("dnote").textContent = `${g.length} semtte ${MEKANLAR.length} yer var. ${g[0].semt} ${g[0].sayi} mekanla başı çekiyor; ortalaması en yüksek semt ${birOndalik(enIyi.ort)} ile ${enIyi.semt}. Bir semte dokununca listede yalnızca orası görünür.`;
  $("rows").innerHTML = g
    .map(
      (x) => `<button class="row" type="button" data-s="${esc(x.semt)}">
        <b>${esc(x.semt)}</b>
        <div class="bar"><span style="width:${((x.sayi / enCok) * 100).toFixed(1)}%"></span></div>
        <em>${x.sayi} yer · ort. ${birOndalik(x.ort)}</em>
      </button>`
    )
    .join("");
}

/* ---------- Mekan kartları ---------- */

function siralayici() {
  const tarihe = (yon) => (a, b) =>
    !a.tarih - !b.tarih || (a.tarih && b.tarih ? yon * a.tarih.localeCompare(b.tarih) : 0) || trSirala(a.ad, b.ad);
  return {
    pd: (a, b) => b.puan - a.puan || trSirala(a.ad, b.ad),
    pa: (a, b) => a.puan - b.puan || trSirala(a.ad, b.ad),
    td: tarihe(-1),
    ta: tarihe(1),
    ad: (a, b) => trSirala(a.ad, b.ad),
  }[durum.sira];
}

function kartCiz(m) {
  const kapak = m.fotolar[0];
  return `<article class="card${kapak ? " has" : ""}">
    ${kapak ? `<div class="cover"><img src="${esc(kapak)}" alt="" loading="lazy"><span>${m.fotolar.length} fotoğraf</span></div>` : ""}
    <div class="stamp${m.puan === 10 ? " top" : ""}" aria-label="Puan ${m.puan} / 10">${m.puan}</div>
    <h3><button class="open" type="button" data-open="${m.id}">${esc(m.ad)}</button></h3>
    <div class="meta"><span>${esc(m.semt)}</span><span>${esc(m.tur)}</span></div>
    <span class="date${m.tarih ? "" : " none"}">${m.tarih ? tarihYaz(m.tarih) : "Tarih girilmedi"}</span>
    <div class="meter" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < m.puan ? "on" : ""}"></i>`).join("")}</div>
  </article>`;
}

function listeCiz() {
  const ara = durum.ara.toLocaleLowerCase("tr");
  const liste = MEKANLAR.filter(
    (m) =>
      (durum.semt === "Tümü" || m.semt === durum.semt) &&
      (durum.tur === "Tümü" || m.tur === durum.tur) &&
      (!ara || m.ad.toLocaleLowerCase("tr").includes(ara))
  ).sort(siralayici());

  $("count").textContent = liste.length + " mekan";
  $("list").innerHTML = liste.length
    ? liste.map(kartCiz).join("")
    : '<div class="empty">Bu süzgece uyan mekan yok. Semt ya da türü değiştirmeyi dene.</div>';
}

/* ---------- Gezi takvimi ---------- */

function takvimCiz() {
  const tarihli = MEKANLAR.filter((m) => m.tarih).sort((a, b) => b.tarih.localeCompare(a.tarih) || trSirala(a.ad, b.ad));
  const kalan = MEKANLAR.length - tarihli.length;

  $("calnote").textContent = tarihli.length
    ? `${tarihli.length} ziyaretin tarihi girildi${kalan ? `, ${kalan} mekan tarih bekliyor` : ""}. İlk ziyaret ${tarihYaz(tarihli.at(-1).tarih)}, son ziyaret ${tarihYaz(tarihli[0].tarih)}.`
    : "Henüz hiçbir mekana tarih girilmedi. data/mekanlar.json dosyasında \"tarih\" alanını doldurunca burada aya göre sıralanır.";

  const aylar = [];
  for (const m of tarihli) {
    const anahtar = m.tarih.slice(0, 7);
    let ay = aylar.find((a) => a.anahtar === anahtar);
    if (!ay) aylar.push((ay = { anahtar, liste: [] }));
    ay.liste.push(m);
  }

  $("months").innerHTML = aylar.length
    ? aylar
        .map(
          (ay) => `<div class="month">
          <h3>${tarihOku(ay.anahtar + "-01").toLocaleDateString("tr-TR", { month: "long", year: "numeric" })}</h3>
          ${ay.liste
            .map(
              (m) => `<button class="visit" type="button" data-open="${m.id}">
              <span class="d">${tarihOku(m.tarih).getDate()}</span>
              <span class="th">${m.fotolar[0] ? `<img src="${esc(m.fotolar[0])}" alt="" loading="lazy">` : ""}</span>
              <span><b>${esc(m.ad)}</b><small>${esc(m.semt)} · ${m.fotolar.length} fotoğraf</small></span>
              <em>${m.puan}/10</em>
            </button>`
            )
            .join("")}
        </div>`
        )
        .join("")
    : '<div class="empty">Takvim boş. Tarihli ziyaretler burada aya göre görünecek.</div>';
}

/* ---------- Oteller ---------- */

function otellerCiz() {
  if (!OTELLER.length) return;
  const favori = OTELLER.reduce((a, b) => (b.puan > a.puan ? b : a));
  $("hsub").textContent = `${OTELLER.length} otelde kaldım; favorim ${favori.puan} puanla ${favori.ad}.`;
  $("hotels").innerHTML = [...OTELLER]
    .sort((a, b) => b.puan - a.puan)
    .map(
      (o) => `<article class="ticket">
        <div class="l"><small>Konaklama</small><h3>${esc(o.ad)}</h3><p>${esc(o.semt)}</p></div>
        <div class="r"><div><b>${esc(o.puan)}</b><span>/ 10 puan</span></div></div>
      </article>`
    )
    .join("");
}

function hepsiniCiz() {
  ozetCiz();
  semtCiplerCiz();
  listeCiz();
  semtCubuklariCiz();
  takvimCiz();
  otellerCiz();
}

/* ---------- Mekan penceresi ve fotoğraf görüntüleyici ---------- */

const pencere = $("dlg");
const mekanBul = (id) => MEKANLAR.find((m) => m.id === id);

function pencereAc(id) {
  const m = mekanBul(id);
  if (!m) return;
  durum.acik = id;
  $("dtitle2").textContent = m.ad;
  $("dsub").textContent = `${m.semt} · ${m.tur} · ${m.puan}/10`;
  $("dshow").textContent = m.tarih ? `Ziyaret: ${tarihYaz(m.tarih)}` : "Ziyaret tarihi girilmedi.";
  $("dshow").className = "date" + (m.tarih ? "" : " none");
  $("gal").innerHTML = m.fotolar.length
    ? m.fotolar
        .map(
          (f, i) => `<div class="ph"><button class="v" type="button" data-lb="${i}" aria-label="Fotoğraf ${i + 1}">
            <img src="${esc(f)}" alt="${esc(m.ad)} fotoğrafı ${i + 1}" loading="lazy"></button></div>`
        )
        .join("")
    : '<div class="empty" style="grid-column:1/-1">Bu mekan için henüz fotoğraf yok.</div>';
  pencere.showModal();
}

function pencereKapat() {
  goruntuleyiciKapat();
  pencere.close();
}

let fotoSira = 0;
function fotoGoster() {
  const m = mekanBul(durum.acik);
  if (!m || !m.fotolar.length) return goruntuleyiciKapat();
  fotoSira = (fotoSira + m.fotolar.length) % m.fotolar.length;
  $("lbimg").src = m.fotolar[fotoSira];
  $("lbimg").alt = `${m.ad} fotoğrafı ${fotoSira + 1} / ${m.fotolar.length}`;
}
function goruntuleyiciAc(i) {
  fotoSira = i;
  pencere.appendChild($("lb"));
  $("lb").classList.add("on");
  fotoGoster();
  $("lbx").focus();
}
function goruntuleyiciKapat() {
  $("lb").classList.remove("on");
}

/* ---------- Olaylar ---------- */

$("tur").innerHTML = ["Tümü", ...TURLER].map((t) => `<option value="${t}">${t === "Tümü" ? "Tüm türler" : t}</option>`).join("");

document.addEventListener("click", (e) => {
  const ac = e.target.closest("[data-open]");
  if (ac) return pencereAc(ac.dataset.open);

  const semt = e.target.closest("[data-s]");
  if (semt) {
    durum.semt = semt.dataset.s;
    semtCiplerCiz();
    listeCiz();
    if (semt.classList.contains("row")) $("mekanlar").scrollIntoView();
  }
});

$("q").addEventListener("input", (e) => {
  durum.ara = e.target.value.trim();
  listeCiz();
});
$("tur").addEventListener("change", (e) => {
  durum.tur = e.target.value;
  listeCiz();
});
$("sort").addEventListener("change", (e) => {
  durum.sira = e.target.value;
  listeCiz();
});

$("dclose").addEventListener("click", pencereKapat);
pencere.addEventListener("click", (e) => e.target === pencere && pencereKapat());
$("gal").addEventListener("click", (e) => {
  const foto = e.target.closest("[data-lb]");
  if (foto) goruntuleyiciAc(Number(foto.dataset.lb));
});

$("lbp").addEventListener("click", () => { fotoSira--; fotoGoster(); });
$("lbn").addEventListener("click", () => { fotoSira++; fotoGoster(); });
$("lbx").addEventListener("click", goruntuleyiciKapat);
$("lb").addEventListener("click", (e) => e.target.id === "lb" && goruntuleyiciKapat());
document.addEventListener("keydown", (e) => {
  if (!$("lb").classList.contains("on")) return;
  if (e.key === "ArrowLeft") { fotoSira--; fotoGoster(); }
  if (e.key === "ArrowRight") { fotoSira++; fotoGoster(); }
  if (e.key === "Escape") { e.preventDefault(); goruntuleyiciKapat(); }
});

veriYukle();