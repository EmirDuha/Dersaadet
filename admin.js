// Dersaadet owner tools. Loaded by script.js only in a browser that has signed in
// (or when the page is opened with #admin). Visitors never download this file.
//
// Edits are kept in this browser first. "Gönder" sends all of them to the repo
// as a single commit through the GitHub API; GitHub Pages then rebuilds the
// public site (usually 1-2 minutes).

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

  // The last commit we know is on GitHub, and the places.json inside it
  const repo = { sha: null, treeSha: null, json: null };
  // Local copy with the edits that have not been sent yet
  let work = null;
  // Resized photos waiting to be uploaded: path -> Blob
  const pendingPhotos = {};
  // What changed, for the list in the bar and the commit message: [{ kind, name }]
  let changes = [];
  // Photos shown from memory until GitHub serves them: path -> object URL
  const previews = {};

  /* ---------- Small helpers ---------- */

  const el = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };

  const clone = (obj) => JSON.parse(JSON.stringify(obj));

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

  const ghJson = async (path, options) => (await gh(path, options)).json();
  const post = (path, body) => ghJson(path, { method: "POST", body: JSON.stringify(body) });

  // Reads the newest commit on the branch and the places.json inside it
  async function loadRepo() {
    const ref = await ghJson(`/git/ref/heads/${BRANCH}`);
    const commit = await ghJson(`/git/commits/${ref.object.sha}`);
    const res = await gh(`/contents/places.json?ref=${ref.object.sha}`, {
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    const json = JSON.parse(await res.text());
    json.places ??= [];
    json.hotels ??= [];
    repo.sha = ref.object.sha;
    repo.treeSha = commit.tree.sha;
    repo.json = json;
    work = clone(json);
    changes = [];
    return work;
  }

  const blobToBase64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });

  // Writes all files as one commit on top of repo.sha.
  // files = [{ path, text } | { path, blob } | { path, remove: true }]
  // The branch is moved without force, so GitHub refuses (422) if someone
  // else pushed in the meantime instead of silently overwriting their work.
  async function commit(message, files, onProgress) {
    const tree = [];
    let uploaded = 0;
    const photoCount = files.filter((f) => f.blob).length;
    for (const f of files) {
      if (f.remove) {
        tree.push({ path: f.path, mode: "100644", type: "blob", sha: null });
        continue;
      }
      if (f.blob) onProgress?.(`Fotoğraf yükleniyor (${++uploaded}/${photoCount})…`);
      const body = f.blob ? { content: await blobToBase64(f.blob), encoding: "base64" } : { content: f.text, encoding: "utf-8" };
      const blob = await post("/git/blobs", body);
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    onProgress?.("Commit oluşturuluyor…");
    const newTree = await post("/git/trees", { base_tree: repo.treeSha, tree });
    const newCommit = await post("/git/commits", { message, tree: newTree.sha, parents: [repo.sha] });
    await gh(`/git/refs/heads/${BRANCH}`, { method: "PATCH", body: JSON.stringify({ sha: newCommit.sha, force: false }) });
    repo.sha = newCommit.sha;
    repo.treeSha = newTree.sha;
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

  /* ---------- Change list ---------- */

  function record(kind, name, oldName = name) {
    const i = changes.findIndex((c) => c.name === oldName);
    const prev = i >= 0 ? changes[i] : null;
    if (kind === "Update") {
      if (prev) prev.name = name; // an added or already updated place stays one entry
      else changes.push({ kind, name });
    } else if (kind === "Delete") {
      if (prev) changes.splice(i, 1);
      if (prev?.kind !== "Add") changes.push({ kind, name }); // adding then deleting cancels out
    } else {
      changes.push({ kind, name });
    }
    updateBar();
  }

  const KIND_TR = { Add: "Eklendi", Update: "Değiştirildi", Delete: "Silindi" };

  function commitMessage() {
    if (changes.length === 1) return `${changes[0].kind} ${changes[0].name}`;
    return `Update places (${changes.length} changes)\n\n` + changes.map((c) => `- ${c.kind} ${c.name}`).join("\n");
  }

  /* ---------- Bar ---------- */

  let bar = null;

  function buildBar() {
    bar = el(`<div class="adm-bar">
      <div class="adm-list" hidden><ul></ul></div>
      <button type="button" class="adm-count" data-a="list" aria-expanded="false"></button>
      <button type="button" data-a="new">Yeni yer ekle</button>
      <button type="button" class="adm-send" data-a="send">Gönder</button>
      <button type="button" data-a="discard">Geri al</button>
      <button type="button" data-a="logout">Çıkış yap</button>
    </div>`);
    bar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-a]");
      if (!btn || btn.disabled) return;
      const a = btn.dataset.a;
      if (a === "list") toggleList();
      if (a === "new") openEditor(null);
      if (a === "send") publish();
      if (a === "discard") confirmTwice(btn, "Hepsi silinsin mi?", discard);
      if (a === "logout") changes.length ? confirmTwice(btn, "Gönderilmemiş değişiklikler silinecek. Emin misin?", logout) : logout();
    });
    document.body.appendChild(bar);
    updateBar();
  }

  // A button that must be pressed twice; the second press runs the action
  function confirmTwice(btn, question, action) {
    if (btn.dataset.armed) {
      delete btn.dataset.armed;
      action();
      return;
    }
    const label = btn.textContent;
    btn.dataset.armed = "1";
    btn.textContent = question;
    setTimeout(() => {
      if (btn.dataset.armed) {
        delete btn.dataset.armed;
        btn.textContent = label;
      }
    }, 4000);
  }

  function toggleList(force) {
    const box = bar.querySelector(".adm-list");
    const open = force ?? box.hidden;
    box.hidden = !open || !changes.length;
    bar.querySelector(".adm-count").setAttribute("aria-expanded", String(!box.hidden));
  }

  function updateBar() {
    if (!bar) return;
    const n = changes.length;
    bar.classList.toggle("dirty", n > 0);
    bar.querySelector(".adm-count").textContent = n ? `${n} değişiklik gönderilmedi` : "Her şey gönderildi";
    bar.querySelector(".adm-count").disabled = !n;
    bar.querySelector('[data-a="send"]').disabled = !n;
    bar.querySelector('[data-a="discard"]').disabled = !n;
    bar.querySelector(".adm-list ul").innerHTML = changes
      .map((c) => `<li><b>${KIND_TR[c.kind]}:</b> ${esc(c.name)}</li>`)
      .join("");
    if (!n) toggleList(false);
  }

  function setBarBusy(busy, text) {
    bar.querySelectorAll("button").forEach((b) => (b.disabled = busy || (b.dataset.a !== "new" && b.dataset.a !== "logout" && !changes.length)));
    if (busy) bar.querySelector(".adm-count").textContent = text;
    else updateBar();
  }

  /* ---------- Publish / discard ---------- */

  async function publish() {
    if (!changes.length) return;
    const used = new Set(work.places.flatMap((p) => p.photos || []));
    const files = [];
    for (const [path, blob] of Object.entries(pendingPhotos)) {
      if (used.has(path)) files.push({ path, blob });
    }
    // Photos that were in the repo but no place uses any more are deleted
    for (const path of new Set(repo.json.places.flatMap((p) => p.photos || []))) {
      if (!used.has(path) && path.startsWith("img/")) files.push({ path, remove: true });
    }
    files.push({ path: "places.json", text: JSON.stringify(work, null, 2) + "\n" });

    const count = changes.length;
    setBarBusy(true, "Gönderiliyor…");
    try {
      await commit(commitMessage(), files, (text) => setBarBusy(true, text));
      repo.json = clone(work);
      for (const path of Object.keys(pendingPhotos)) delete pendingPhotos[path];
      changes = [];
      setBarBusy(false);
      toast(`${count} değişiklik gönderildi. Herkese açık sitede görünmesi 1–2 dakika sürebilir.`);
    } catch (err) {
      console.error(err);
      setBarBusy(false);
      toast(
        err.status === 422 || err.status === 409
          ? "Repo bu sırada başka bir yerden değişti (ör. bilgisayarından push). Değişiklikleri not alıp Geri al'a bas, sayfayı yenile ve tekrar yap."
          : errorText(err),
        true
      );
    }
  }

  function discard() {
    work = clone(repo.json);
    for (const path of Object.keys(pendingPhotos)) delete pendingPhotos[path];
    changes = [];
    applyData(work);
    if (dialog.open) dialog.close();
    updateBar();
    toast("Gönderilmemiş değişiklikler geri alındı.");
  }

  function errorText(err) {
    if (err.status === 401) return "Anahtarın geçersiz ya da süresi dolmuş. Çıkış yapıp yeniden giriş yap.";
    if (err.status === 403 || err.status === 404) return "Anahtarın bu repoya yazma izni yok.";
    return "Gönderilemedi. İnternet bağlantını kontrol edip tekrar dene; değişikliklerin duruyor.";
  }

  /* ---------- Owner mode setup ---------- */

  function enterOwnerMode() {
    const publicLoad = hooks.loadJson;
    hooks.loadJson = async () => {
      if (work) return work;
      try {
        return await loadRepo();
      } catch (err) {
        toast(err.status === 401 ? "Anahtarın geçersiz ya da süresi dolmuş. Çıkış yapıp yeniden giriş yap." : "Repodan okunamadı; sitedeki kopya gösteriliyor.", true);
        return publicLoad();
      }
    };
    hooks.photoSrc = (path) => previews[path] || (path.startsWith("img/") ? RAW + encodeURI(path) : path);

    buildBar();

    // An "edit" button in the header of the place dialog
    document.addEventListener("placeopen", (e) => {
      const header = document.querySelector("#dlg .dh");
      let btn = header.querySelector(".adm-edit");
      if (!btn) {
        btn = el('<button type="button" class="adm-edit">Düzenle</button>');
        header.insertBefore(btn, $("dclose"));
      }
      btn.hidden = !work;
      btn.onclick = () => openEditor(e.detail.index);
    });

    // Warn before leaving the page with unsent edits
    window.addEventListener("beforeunload", (e) => {
      if (changes.length) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  function logout() {
    changes = [];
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
        const info = await ghJson("");
        if (!info.permissions?.push) throw Object.assign(new Error("no push"), { status: 403 });
        localStorage.setItem(ADMIN_KEY, token);
        box.close();
        box.remove();
        history.replaceState(null, "", location.pathname);
        enterOwnerMode();
        await loadData();
        toast("Giriş yapıldı. Değişikliklerin önce burada birikir, hazır olunca Gönder'e bas.");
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
          <p class="adm-hint">Fotoğraflar ${MAX_SIDE} piksele küçültülür. İlk fotoğraf kapak olur.</p>
        </fieldset>
        <p class="adm-status" aria-live="polite"></p>
        <div class="adm-actions">
          <button type="submit" class="adm-primary">Tamam</button>
          <button type="button" class="adm-ghost" data-a="close">Vazgeç</button>
          <button type="button" class="adm-danger" data-a="delete">Mekanı sil</button>
        </div>
        <p class="adm-hint">Değişiklikler önce bu tarayıcıda birikir; alttaki çubuktan Gönder'e basınca repoya gider.</p>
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
    editor.querySelector('[data-a="delete"]').addEventListener("click", (e) =>
      confirmTwice(e.currentTarget, "Emin misin? Tekrar bas", onDelete)
    );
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
          ${p.file || pendingPhotos[p.path] ? '<span class="adm-new">Yeni</span>' : ""}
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

  function setBusy(busy) {
    editor.querySelectorAll("button, input, select").forEach((x) => (x.disabled = busy));
  }

  function openEditor(index) {
    if (!work) return toast("Repo henüz okunamadı; sayfayı yenileyip tekrar dene.", true);
    if (!editor) buildEditor();
    const place = index === null ? null : work.places[index];
    editor.state = { index, photos: (place?.photos || []).map((path) => ({ path })) };
    editor.querySelector("#adm-ed-t").textContent = place ? `${place.name} düzenleniyor` : "Yeni yer ekle";
    editor.querySelector("#adm-name").value = place?.name ?? "";
    editor.querySelector("#adm-district").value = place?.district ?? "";
    editor.querySelector("#adm-type").value = place?.type ?? "Tarihi yapı";
    editor.querySelector("#adm-rating").value = place?.rating ?? 8;
    editor.querySelector("#adm-date").value = place?.date ?? "";
    editor.querySelector("#adm-date").max = today();
    editor.querySelector("#adm-districts").innerHTML = [...new Set(work.places.map((p) => p.district))]
      .map((d) => `<option value="${esc(d)}">`)
      .join("");
    const del = editor.querySelector('[data-a="delete"]');
    del.hidden = !place;
    del.textContent = "Mekanı sil";
    delete del.dataset.armed;
    setStatus("");
    setBusy(false);
    drawPhotos();
    if (dialog.open) dialog.close();
    editor.showModal();
    editor.querySelector("#adm-name").focus();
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
    if (work.places.some((p, i) => i !== s.index && p.name === name)) return setStatus("Bu adda bir mekan zaten var.", true);

    setBusy(true);
    try {
      // New photos are resized now and uploaded later with "Gönder"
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
          setBusy(false);
          return setStatus("Bir fotoğraf açılamadı. iPhone'un HEIC dosyalarını JPEG olarak paylaşmayı dene.", true);
        }
        const path = `img/${slugify(name)}-${stamp}-${n}.jpg`;
        pendingPhotos[path] = blob;
        previews[path] = URL.createObjectURL(blob);
        photos.push(path);
      }

      const place = { name, district, rating, type, date, photos };
      if (s.index === null) {
        work.places.push(place);
        record("Add", name);
      } else {
        const oldName = work.places[s.index].name;
        work.places[s.index] = place;
        record("Update", name, oldName);
      }

      applyData(work);
      editor.close();
      openDialog("p" + (s.index === null ? work.places.length - 1 : s.index));
      toast("Değişiklik eklendi. Bitirince alttan Gönder'e bas.");
    } finally {
      setBusy(false);
    }
  }

  function onDelete() {
    const s = editor.state;
    const [removed] = work.places.splice(s.index, 1);
    record("Delete", removed.name);
    applyData(work);
    editor.close();
    toast(`${removed.name} silinecek. Gönder'e basınca repodan da kalkar.`);
  }

  /* ---------- Start ---------- */

  if (token) enterOwnerMode();
  else if (location.hash === "#admin") showLogin();

  window.addEventListener("hashchange", () => {
    if (location.hash === "#admin" && !token && !document.querySelector(".adm-login")) showLogin();
  });
})();