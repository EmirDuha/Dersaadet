// Dersaadet owner tools. Loaded by script.js only in a browser that has signed in
// (or when the page is opened with #admin). Visitors never download this file.
//
// Every save is a single commit to the repo through the GitHub API, so the
// public site updates itself after GitHub Pages rebuilds (usually 1-2 minutes).

(() => {
  const OWNER = "EmirDuha";
  const REPO = "Dersaadet";
  const BRANCH = "main";
  const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
  const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
  const MAX_SIDE = 1800; // photos are resized to this many pixels on the long side
  const JPEG_QUALITY = 0.85;

  let token = "";
  try {
    token = localStorage.getItem(ADMIN_KEY) || "";
  } catch (e) {}

  // Freshly uploaded photos are shown from memory until GitHub serves them
  const previews = {};

  /* ---------- Small helpers ---------- */

  const el = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };

  const slugify = (s) =>
    s
      .toLocaleLowerCase("tr")
      .replace(/[çğıöşüâîû]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" })[c])
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "mekan";

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  function toast(text, isError = false) {
    let t = document.querySelector(".adm-toast");
    if (!t) {
      t = el('<div class="adm-toast" role="status" aria-live="polite"></div>');
    }
    // An open modal dialog sits above everything else, so the toast goes inside it
    const host = document.querySelector("dialog[open]") || document.body;
    if (t.parentElement !== host) host.appendChild(t);
    t.textContent = text;
    t.classList.toggle("err", isError);
    t.classList.add("on");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("on"), isError ? 8000 : 5000);
  }

  /* ---------- GitHub API ---------- */

  async function gh(path, options = {}) {
    const res = await fetch(path.startsWith("http") ? path : API + path, {
      ...options,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res;
  }

  // Always read places.json from the repo itself, not from the (possibly stale) Pages copy
  async function fetchRepoData() {
    const res = await gh(`/contents/places.json?ref=${BRANCH}&t=${Date.now()}`, {
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    return JSON.parse(await res.text());
  }

  const blobToBase64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });

  // Writes all changes as one commit: files = [{ path, text } | { path, blob } | { path, remove: true }]
  async function commit(message, files) {
    const ref = await (await gh(`/git/ref/heads/${BRANCH}`)).json();
    const parent = await (await gh(`/git/commits/${ref.object.sha}`)).json();

    const tree = [];
    for (const f of files) {
      if (f.remove) {
        tree.push({ path: f.path, mode: "100644", type: "blob", sha: null });
        continue;
      }
      const body = f.blob
        ? { content: await blobToBase64(f.blob), encoding: "base64" }
        : { content: f.text, encoding: "utf-8" };
      const blob = await (await gh("/git/blobs", { method: "POST", body: JSON.stringify(body) })).json();
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }

    const newTree = await (await gh("/git/trees", { method: "POST", body: JSON.stringify({ base_tree: parent.tree.sha, tree }) })).json();
    const newCommit = await (
      await gh("/git/commits", { method: "POST", body: JSON.stringify({ message, tree: newTree.sha, parents: [ref.object.sha] }) })
    ).json();
    await gh(`/git/refs/heads/${BRANCH}`, { method: "PATCH", body: JSON.stringify({ sha: newCommit.sha }) });
  }

  /* ---------- Photos ---------- */

  async function resize(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("resize"))), "image/jpeg", JPEG_QUALITY)
    );
  }

  /* ---------- Owner mode setup ---------- */

  function enterOwnerMode() {
    const publicLoad = hooks.loadJson;
    hooks.loadJson = async () => {
      try {
        return await fetchRepoData();
      } catch (err) {
        toast(err.status === 401 ? "Anahtarın geçersiz ya da süresi dolmuş. Çıkış yapıp yeniden giriş yap." : "Repodan okunamadı; sitedeki kopya gösteriliyor.", true);
        return publicLoad();
      }
    };
    hooks.photoSrc = (path) => previews[path] || (path.startsWith("img/") ? RAW + encodeURI(path) : path);

    const bar = el(`<div class="adm-bar">
      <span>Yönetici modu</span>
      <button type="button" data-a="new">Yeni yer ekle</button>
      <button type="button" data-a="logout">Çıkış yap</button>
    </div>`);
    bar.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "new") openEditor(null);
      if (a === "logout") logout();
    });
    document.body.appendChild(bar);

    // An "edit" button in the header of the place dialog
    document.addEventListener("placeopen", (e) => {
      const header = document.querySelector("#dlg .dh");
      let btn = header.querySelector(".adm-edit");
      if (!btn) {
        btn = el('<button type="button" class="adm-edit">Düzenle</button>');
        header.insertBefore(btn, $("dclose"));
      }
      btn.onclick = () => openEditor(e.detail.index);
    });
  }

  function logout() {
    try {
      localStorage.removeItem(ADMIN_KEY);
    } catch (e) {}
    location.replace(location.pathname);
  }

  /* ---------- Sign-in (only reachable through #admin) ---------- */

  function showLogin() {
    const box = el(`<dialog class="adm-dlg adm-login" aria-labelledby="adm-login-t">
      <form method="dialog">
        <h3 id="adm-login-t">Yönetici girişi</h3>
        <p>GitHub'da oluşturduğun, yalnızca Dersaadet reposuna yazma izni olan anahtarı yapıştır. Anahtar sadece bu tarayıcıda saklanır.</p>
        <label>Erişim anahtarı<input type="password" id="adm-token" autocomplete="off" spellcheck="false" required></label>
        <p class="adm-status" aria-live="polite"></p>
        <div class="adm-actions">
          <button type="submit" class="adm-primary">Giriş yap</button>
          <button type="button" class="adm-ghost" data-a="cancel">Vazgeç</button>
        </div>
      </form>
    </dialog>`);
    document.body.appendChild(box);
    const status = box.querySelector(".adm-status");

    const leave = () => {
      box.close();
      box.remove();
      history.replaceState(null, "", location.pathname);
    };
    box.querySelector('[data-a="cancel"]').onclick = leave;
    box.addEventListener("cancel", leave);

    box.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      token = box.querySelector("#adm-token").value.trim();
      if (!token) return;
      status.textContent = "Kontrol ediliyor…";
      status.classList.remove("err");
      try {
        const repo = await (await gh("")).json();
        if (!repo.permissions?.push) throw Object.assign(new Error("no push"), { status: 403 });
        localStorage.setItem(ADMIN_KEY, token);
        box.close();
        box.remove();
        history.replaceState(null, "", location.pathname);
        enterOwnerMode();
        await loadData();
        toast("Giriş yapıldı. Kartlardan düzenleyebilir, alttan yeni yer ekleyebilirsin.");
      } catch (err) {
        token = "";
        status.textContent =
          err.status === 401 ? "Anahtar geçersiz ya da süresi dolmuş." : "Bu anahtarın Dersaadet reposuna yazma izni yok.";
        status.classList.add("err");
      }
    });
    box.showModal();
  }

  /* ---------- Place editor ---------- */

  let editor = null;

  function buildEditor() {
    editor = el(`<dialog class="adm-dlg adm-editor" aria-labelledby="adm-ed-t">
      <form novalidate>
        <h3 id="adm-ed-t"></h3>
        <label>Mekan adı<input id="adm-name" required autocomplete="off"></label>
        <div class="adm-grid">
          <label>Semt<input id="adm-district" list="adm-districts" required autocomplete="off"></label>
          <label>Tür<select id="adm-type"></select></label>
          <label>Puan (1–10)<input id="adm-rating" type="number" min="1" max="10" step="1" required></label>
          <label>Ziyaret tarihi<input id="adm-date" type="date"></label>
        </div>
        <datalist id="adm-districts"></datalist>
        <fieldset>
          <legend>Fotoğraflar</legend>
          <div class="adm-photos" id="adm-photos"></div>
          <label class="adm-file">Fotoğraf seç<input id="adm-files" type="file" accept="image/*" multiple></label>
          <p class="adm-hint">Fotoğraflar yüklenmeden önce ${MAX_SIDE} piksele küçültülür. İlk fotoğraf kapak olur.</p>
        </fieldset>
        <p class="adm-status" aria-live="polite"></p>
        <div class="adm-actions">
          <button type="submit" class="adm-primary">Kaydet</button>
          <button type="button" class="adm-ghost" data-a="close">Vazgeç</button>
          <button type="button" class="adm-danger" data-a="delete">Mekanı sil</button>
        </div>
      </form>
    </dialog>`);
    document.body.appendChild(editor);
    editor.querySelector("#adm-type").innerHTML = TYPES.map((t) => `<option>${esc(t)}</option>`).join("");
    editor.querySelector('[data-a="close"]').onclick = () => editor.close();
    editor.querySelector("#adm-files").addEventListener("change", (e) => {
      for (const file of e.target.files) {
        editor.state.photos.push({ file, url: URL.createObjectURL(file) });
      }
      e.target.value = "";
      drawPhotos();
    });
    editor.querySelector("#adm-photos").addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (!b) return;
      const i = Number(b.dataset.i);
      const list = editor.state.photos;
      if (b.dataset.do === "remove") list.splice(i, 1);
      if (b.dataset.do === "first" && i > 0) list.unshift(...list.splice(i, 1));
      drawPhotos();
    });
    editor.querySelector('[data-a="delete"]').addEventListener("click", onDelete);
    editor.querySelector("form").addEventListener("submit", onSave);
  }

  function drawPhotos() {
    const list = editor.state.photos;
    editor.querySelector("#adm-photos").innerHTML = list.length
      ? list
          .map(
            (p, i) => `<figure>
          <img src="${esc(p.file ? p.url : hooks.photoSrc(p.path))}" alt="">
          ${i === 0 ? '<span class="adm-cover">Kapak</span>' : ""}
          ${p.file ? '<span class="adm-new">Yeni</span>' : ""}
          <figcaption>
            ${i > 0 ? `<button type="button" data-do="first" data-i="${i}">Kapak yap</button>` : ""}
            <button type="button" data-do="remove" data-i="${i}">Kaldır</button>
          </figcaption>
        </figure>`
          )
          .join("")
      : '<p class="adm-hint">Henüz fotoğraf yok.</p>';
  }

  function setStatus(text, isError = false) {
    const s = editor.querySelector(".adm-status");
    s.textContent = text;
    s.classList.toggle("err", isError);
  }

  function openEditor(index) {
    if (!editor) buildEditor();
    const place = index === null ? null : DATA.places[index];
    editor.state = {
      index,
      originalName: place?.name ?? null,
      originalPhotos: place?.photos ? [...place.photos] : [],
      photos: (place?.photos || []).map((path) => ({ path })),
      armedDelete: false,
    };
    editor.querySelector("#adm-ed-t").textContent = place ? `${place.name} düzenleniyor` : "Yeni yer ekle";
    editor.querySelector("#adm-name").value = place?.name ?? "";
    editor.querySelector("#adm-district").value = place?.district ?? "";
    editor.querySelector("#adm-type").value = place?.type ?? "Tarihi yapı";
    editor.querySelector("#adm-rating").value = place?.rating ?? 8;
    editor.querySelector("#adm-date").value = place?.date ?? "";
    editor.querySelector("#adm-date").max = today();
    editor.querySelector("#adm-districts").innerHTML = [...new Set(DATA.places.map((p) => p.district))]
      .map((d) => `<option value="${esc(d)}">`)
      .join("");
    const del = editor.querySelector('[data-a="delete"]');
    del.hidden = !place;
    del.textContent = "Mekanı sil";
    setStatus("");
    drawPhotos();
    if (dialog.open) dialog.close();
    editor.showModal();
    editor.querySelector("#adm-name").focus();
  }

  function setBusy(busy) {
    editor.querySelectorAll("button, input, select").forEach((x) => (x.disabled = busy));
  }

  // Finds the place being edited in the latest repo data
  function findInRepo(data) {
    const s = editor.state;
    const i = data.places.findIndex((p) => p.name === s.originalName);
    if (i < 0) throw Object.assign(new Error("missing"), { status: "missing" });
    return i;
  }

  function errorText(err) {
    if (err.status === "missing") return "Bu mekan repoda bulunamadı. Sayfayı yenileyip tekrar dene.";
    if (err.status === 401) return "Anahtarın geçersiz ya da süresi dolmuş. Çıkış yapıp yeniden giriş yap.";
    if (err.status === 403 || err.status === 404) return "Anahtarın bu repoya yazma izni yok.";
    if (err.status === 409 || err.status === 422) return "Repo bu sırada değişti. Tekrar kaydet.";
    return "Kaydedilemedi. İnternet bağlantını kontrol edip tekrar dene.";
  }

  async function onSave(e) {
    e.preventDefault();
    const s = editor.state;
    const name = editor.querySelector("#adm-name").value.trim();
    const district = editor.querySelector("#adm-district").value.trim();
    const rating = Math.round(Number(editor.querySelector("#adm-rating").value));
    const date = editor.querySelector("#adm-date").value;
    const type = editor.querySelector("#adm-type").value;

    if (!name || !district) return setStatus("Ad ve semt gerekli.", true);
    if (!(rating >= 1 && rating <= 10)) return setStatus("Puan 1 ile 10 arasında olmalı.", true);
    if (date && (!isValidDate(date) || date > today())) return setStatus("Tarih bugünden ileri olamaz.", true);

    setBusy(true);
    try {
      setStatus("Repodaki son hali alınıyor…");
      const data = await fetchRepoData();
      data.places ??= [];
      const index = s.index === null ? -1 : findInRepo(data);
      if (data.places.some((p, i) => i !== index && p.name === name)) {
        throw Object.assign(new Error("dup"), { status: "dup" });
      }

      // Resize new photos and give them file names
      const files = [];
      const photos = [];
      const stamp = Date.now();
      let n = 0;
      for (const p of s.photos) {
        if (!p.file) {
          photos.push(p.path);
          continue;
        }
        n++;
        setStatus(`Fotoğraf hazırlanıyor (${n})…`);
        let blob;
        try {
          blob = await resize(p.file);
        } catch {
          throw Object.assign(new Error("image"), { status: "image" });
        }
        const path = `img/${slugify(name)}-${stamp}-${n}.jpg`;
        files.push({ path, blob });
        previews[path] = URL.createObjectURL(blob);
        photos.push(path);
      }

      // Photos taken out of this place are deleted from the repo too
      const stillUsed = new Set(data.places.flatMap((p, i) => (i === index ? [] : p.photos || [])));
      for (const old of s.originalPhotos) {
        if (!photos.includes(old) && old.startsWith("img/") && !stillUsed.has(old)) files.push({ path: old, remove: true });
      }

      const place = { name, district, rating, type, date, photos };
      if (index < 0) data.places.push(place);
      else data.places[index] = place;
      files.push({ path: "places.json", text: JSON.stringify(data, null, 2) + "\n" });

      setStatus("Kaydediliyor…");
      await commit(index < 0 ? `Add ${name}` : `Update ${name}`, files);

      applyData(data);
      editor.close();
      openDialog("p" + (index < 0 ? data.places.length - 1 : index));
      toast("Kaydedildi. Herkese açık sitede görünmesi 1–2 dakika sürebilir.");
    } catch (err) {
      console.error(err);
      setStatus(
        err.status === "dup"
          ? "Bu adda bir mekan zaten var."
          : err.status === "image"
            ? "Bir fotoğraf açılamadı. iPhone'un HEIC dosyalarını JPEG olarak paylaşmayı dene."
            : errorText(err),
        true
      );
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    const s = editor.state;
    const btn = editor.querySelector('[data-a="delete"]');
    if (!s.armedDelete) {
      s.armedDelete = true;
      btn.textContent = "Emin misin? Tekrar bas";
      return;
    }
    setBusy(true);
    try {
      setStatus("Siliniyor…");
      const data = await fetchRepoData();
      const index = findInRepo(data);
      const [removed] = data.places.splice(index, 1);
      const stillUsed = new Set(data.places.flatMap((p) => p.photos || []));
      const files = (removed.photos || [])
        .filter((p) => p.startsWith("img/") && !stillUsed.has(p))
        .map((path) => ({ path, remove: true }));
      files.push({ path: "places.json", text: JSON.stringify(data, null, 2) + "\n" });
      await commit(`Delete ${removed.name}`, files);
      applyData(data);
      editor.close();
      toast(`${removed.name} silindi.`);
    } catch (err) {
      console.error(err);
      setStatus(errorText(err), true);
    } finally {
      setBusy(false);
    }
  }

  /* ---------- Start ---------- */

  if (token) enterOwnerMode();
  else if (location.hash === "#admin") showLogin();

  window.addEventListener("hashchange", () => {
    if (location.hash === "#admin" && !token && !document.querySelector(".adm-login")) showLogin();
  });
})();