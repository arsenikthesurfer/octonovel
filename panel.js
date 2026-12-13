// Octonovel yönetim paneli (/panel). Sadece sunucu (API) modunda, çevirmen ve yöneticiler için.
(() => {
  "use strict";
  const O = window.Octo;
  if (!O) return;
  const { esc, app } = O;
  const api = O.apiCall;

  const isAdmin = () => O.me && O.me.role === "admin";
  const fmtDate = (d) => (d ? new Date(d).toLocaleString("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
  // <input type="datetime-local"> değeri (yerel saat) <-> ISO
  const toLocalInput = (d) => {
    if (!d) return "";
    const x = new Date(d);
    const pad = (n) => String(n).padStart(2, "0");
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
  };
  const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
  const toast = (m, bad) => (O.toast ? O.toast(m, bad) : alert(m));
  const go = (h) => O.go(h);

  // Ortak kabuk: sol menü + içerik
  function shell(active, body) {
    const tabs = [
      ["istatistik", "İstatistikler", isAdmin()],
      ["seriler", "Seriler", true],
      ["duyurular", "Duyurular", isAdmin()],
      ["blog", "Blog", isAdmin()],
      ["kullanicilar", "Kullanıcılar", isAdmin()],
      ["sikayetler", "Şikâyetler", isAdmin()],
    ].filter((t) => t[2]);
    app.innerHTML = `<div class="wrap panel-wrap">
      <aside class="panel-nav">
        <div class="panel-nav-head">Yönetim paneli<small>${esc(O.me.username)} · ${isAdmin() ? "Yönetici" : "Çevirmen"}</small></div>
        ${tabs.map(([k, l]) => `<a href="/panel/${k}" class="${active === k ? "active" : ""}">${l}${k === "sikayetler" ? ` <span class="badge-n" id="repCount"></span>` : ""}</a>`).join("")}
        <a href="/">← Siteye dön</a>
      </aside>
      <section class="panel-main" id="panelMain">${O.me.twoFactor ? "" : `<div class="tfa-banner"><p><b>Hesabını koru:</b> Panele erişimi olan hesaplarda iki adımlı doğrulama açık olmalı. Parolan ele geçse bile kimse hesabına giremez.</p><button class="btn small-btn primary" id="tfaOpen">Şimdi aç</button></div>`}${body}</section>
    </div>`;
    const tfa = document.getElementById("tfaOpen");
    if (tfa) tfa.onclick = () => O.open2fa && O.open2fa();
    if (isAdmin()) {
      api("GET", "/api/panel/stats").then((s) => {
        const el = document.getElementById("repCount");
        if (el && s.open_reports) el.textContent = s.open_reports;
      }).catch(() => {});
    }
    return document.getElementById("panelMain");
  }
  const loading = (active) => shell(active, `<div class="empty">Yükleniyor…</div>`);
  const failView = (active, ex) => shell(active, `<div class="empty">Bir hata oluştu: ${esc(ex.message)}</div>`);

  // Basit form okuyucu: name -> değer (checkbox -> boolean)
  function formData(form) {
    const o = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      o[el.name] = el.type === "checkbox" ? el.checked : el.value;
    }
    return o;
  }
  async function submitWith(form, fn) {
    const btn = form.querySelector("button[type=submit]");
    const err = form.querySelector(".form-error");
    if (btn) btn.disabled = true;
    if (err) err.hidden = true;
    try { await fn(formData(form)); }
    catch (ex) { if (err) { err.textContent = ex.message; err.hidden = false; } else toast(ex.message, true); }
    finally { if (btn) btn.disabled = false; }
  }

  // ================================================================ seriler
  async function viewSeriesList() {
    loading("seriler");
    let rows;
    try { rows = await api("GET", "/api/panel/series"); } catch (ex) { return failView("seriler", ex); }
    const stats = isAdmin() ? await api("GET", "/api/panel/stats").catch(() => null) : null;
    shell("seriler", `
      ${stats ? `<div class="stat-row">
        <div><b>${stats.views_today}</b><span>bugünkü okunma</span></div>
        <div><b>${stats.series}</b><span>seri</span></div>
        <div><b>${stats.chapters}</b><span>yayında bölüm</span></div>
        <div><b>${stats.users}</b><span>üye</span></div>
        <div><b>${stats.comments}</b><span>yorum</span></div>
      </div>` : ""}
      <div class="panel-head"><h1>Seriler</h1>${isAdmin() ? `<a class="btn primary" href="/panel/seri/yeni">+ Yeni seri</a>` : ""}</div>
      ${rows.length ? `<table class="ptable">
        <thead><tr><th>Seri</th><th>Tür</th><th>Bölüm</th><th>Taslak</th><th>Güncelleme</th></tr></thead>
        <tbody>${rows.map((s) => `<tr>
          <td><a href="/panel/seri/${s.id}"><b>${esc(s.title)}</b></a>${s.featured ? ` <span class="role-badge">Slider</span>` : ""}<br><small class="muted">/${esc(s.slug)}</small></td>
          <td>${s.type === "manga" ? "Manga" : "Novel"}</td><td>${s.chapter_count}</td><td>${s.draft_count || ""}</td>
          <td><small>${fmtDate(s.updated_at)}</small></td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">${isAdmin() ? "Henüz seri yok. “Yeni seri” ile başla." : "Sana atanmış bir seri yok. Yöneticiden seni bir seriye eklemesini iste."}</div>`}`);
  }

  // Görsel alanı: adres yazılabilir ya da bilgisayardan yüklenir (sunucumuza kaydedilir)
  const imageField = (name, label, val) => `
    <div class="span2 img-field" data-img="${name}">
      <label>${label}<input name="${name}" maxlength="500" placeholder="Yükle düğmesini kullan ya da https://..." value="${esc(val || "")}"></label>
      <div class="img-row">
        <img class="img-prev" alt="" hidden>
        <label class="btn small-btn img-up">Bilgisayardan yükle<input type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
        <small class="muted img-note"></small>
      </div>
    </div>`;
  function wireImageFields(form) {
    form.querySelectorAll("[data-img]").forEach((box) => {
      const input = box.querySelector(`input[name=${box.dataset.img}]`);
      const file = box.querySelector("input[type=file]");
      const prev = box.querySelector(".img-prev"), note = box.querySelector(".img-note");
      const show = () => {
        const v = input.value.trim();
        prev.hidden = !v;
        if (v) prev.src = v;
        note.textContent = /^https?:\/\//i.test(v) && !v.startsWith(location.origin)
          ? "Bu görsel başka bir siteden geliyor. Ziyaretçilerin gizliliği ve görselin kaybolmaması için bilgisayarına indirip buradan yüklemen önerilir."
          : "";
      };
      prev.addEventListener("error", () => { prev.hidden = true; });
      input.addEventListener("change", show);
      show();
      file.addEventListener("change", async () => {
        const f = file.files[0];
        file.value = "";
        if (!f) return;
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return toast("Sadece JPEG, PNG veya WebP yüklenebilir.", true);
        if (f.size > 2 * 1024 * 1024) return toast("Görsel en fazla 2 MB olabilir. Daha küçük boyutta kaydedip tekrar dene.", true);
        const lbl = box.querySelector(".img-up");
        lbl.classList.add("busy");
        try {
          const r = await fetch("/api/panel/upload", { method: "POST", credentials: "same-origin", headers: { "Content-Type": f.type }, body: f });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data.error || `Yükleme başarısız (${r.status})`);
          input.value = data.url;
          show();
          toast("Görsel yüklendi. Kaydetmeyi unutma.");
        } catch (ex) { toast(ex.message, true); }
        finally { lbl.classList.remove("busy"); }
      });
    });
  }

  function seriesForm(s = {}) {
    const g = (s.genres || []).join(", ");
    return `<form class="pf" id="seriesForm">
      <div class="pf-grid">
        <label class="span2">Başlık<input name="title" required maxlength="200" value="${esc(s.title || "")}"></label>
        <label>Adres (slug)<input name="slug" maxlength="80" placeholder="boş bırakırsan başlıktan üretilir" value="${esc(s.slug || "")}"></label>
        <label>Tür<select name="type"><option value="novel">Novel</option><option value="manga" ${s.type === "manga" ? "selected" : ""}>Manga</option></select></label>
        <label>Yazar<input name="author" maxlength="200" value="${esc(s.author || "")}"></label>
        <label>Çizer (manga)<input name="artist" maxlength="200" value="${esc(s.artist || "")}"></label>
        <label>Durum<select name="status">${["Devam ediyor", "Tamamlandı", "Ara verildi", "Bırakıldı"].map((x) => `<option ${s.status === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>Yıl<input name="year" type="number" min="1000" max="3000" value="${esc(s.year ?? "")}"></label>
        <label class="span2">Kategoriler (virgülle)<input name="genres" maxlength="400" placeholder="Fantastik, Macera, Xianxia" value="${esc(g)}"></label>
        <label class="span2">Özet<textarea name="synopsis" rows="4" maxlength="5000">${esc(s.synopsis || "")}</textarea></label>
        ${imageField("cover", "Kapak görseli (isteğe bağlı, dikey; ör. 600×900)", s.cover_url)}
        ${imageField("banner", "Slider arka planı (isteğe bağlı, yatay; ör. 1600×600)", s.banner_url)}
        <label>Kapak rengi<input name="color" type="color" value="${esc(s.color || "#3d405b")}"></label>
        <label>Yazı rengi<input name="accent" type="color" value="${esc(s.accent || "#f2cc8f")}"></label>
        <label class="chk span2"><input type="checkbox" name="featured" ${s.featured ? "checked" : ""}> Ana sayfa slider'ında göster</label>
      </div>
      <p class="form-error" hidden></p>
      <div class="pf-actions"><button class="btn primary" type="submit">Kaydet</button></div>
    </form>`;
  }
  const seriesPayload = (d) => ({
    title: d.title, slug: d.slug.trim() || undefined, type: d.type, author: d.author, artist: d.artist || null,
    status: d.status, year: d.year ? Number(d.year) : null,
    genres: d.genres.split(",").map((x) => x.trim()).filter(Boolean),
    synopsis: d.synopsis, cover: d.cover.trim() || null, banner: d.banner.trim() || null,
    color: d.color, accent: d.accent, featured: d.featured,
  });

  async function viewSeriesNew() {
    if (!isAdmin()) return go("/panel");
    const main = shell("seriler", `<a class="back-link" href="/panel/seriler">← Seriler</a><h1>Yeni seri</h1>${seriesForm()}`);
    const form = main.querySelector("#seriesForm");
    wireImageFields(form);
    form.onsubmit = (e) => {
      e.preventDefault();
      submitWith(form, async (d) => {
        const s = await api("POST", "/api/panel/series", seriesPayload(d));
        toast("Seri oluşturuldu. Şimdi ilk bölümü ekleyebilirsin.");
        O.refresh();
        go(`/panel/seri/${s.id}`);
      });
    };
  }

  const chapterState = (c) => {
    if (c.status === "draft") return `<span class="st draft">Taslak</span>`;
    if (c.published_at && new Date(c.published_at) > new Date()) return `<span class="st sched">Zamanlandı · ${fmtDate(c.published_at)}</span>`;
    return `<span class="st live">Yayında</span>`;
  };

  async function viewSeriesEdit(id) {
    loading("seriler");
    let s, chapters, members = [];
    try {
      [s, chapters] = await Promise.all([api("GET", `/api/panel/series/${id}`), api("GET", `/api/panel/series/${id}/chapters`)]);
      if (isAdmin()) members = await api("GET", `/api/panel/series/${id}/members`);
    } catch (ex) { return failView("seriler", ex); }
    const unit = s.type === "manga" ? "sayfa" : "karakter";
    const main = shell("seriler", `
      <a class="back-link" href="/panel/seriler">← Seriler</a>
      <div class="panel-head"><h1>${esc(s.title)}</h1>
        <div class="row-gap"><a class="btn" href="/seri/${esc(s.slug)}">Sitede gör</a><a class="btn primary" href="/panel/seri/${s.id}/bolum/yeni">+ Yeni bölüm</a></div></div>
      <h2>Bölümler</h2>
      ${chapters.length ? `<table class="ptable">
        <thead><tr><th>No</th><th>Başlık</th><th>Durum</th><th>Uzunluk</th><th>Ekleyen</th><th></th></tr></thead>
        <tbody>${chapters.map((c) => `<tr>
          <td><b>${esc(c.number)}</b></td>
          <td><a href="/panel/seri/${s.id}/bolum/${c.id}">${esc(c.title || "(başlıksız)")}</a></td>
          <td>${chapterState(c)}</td>
          <td><small>${s.type === "manga" ? c.image_count : Number(c.length).toLocaleString("tr-TR")} ${unit}</small></td>
          <td><small>${esc(c.created_by || "—")}</small></td>
          <td class="t-right"><button class="link-btn danger" data-del="${c.id}" data-n="${esc(c.number)}">Sil</button></td>
        </tr>`).join("")}</tbody></table>` : `<div class="empty">Henüz bölüm yok.</div>`}
      ${isAdmin() ? `
        <h2>Çevirmenler</h2>
        <form class="pf inline-form" id="membersForm">
          <input name="usernames" placeholder="kullanıcı adları, virgülle" value="${esc(members.map((m) => m.username).join(", "))}">
          <button class="btn" type="submit">Kaydet</button>
          <p class="form-error" hidden></p>
        </form>
        <p class="muted small">Buradaki kişiler bu seriye bölüm ekleyip düzenleyebilir. Önce Kullanıcılar sekmesinden "Çevirmen" rolü verilmeli.</p>
        <h2>Seri bilgileri</h2>${seriesForm(s)}
        <div class="danger-zone"><b>Seriyi sil</b><p class="muted small">Tüm bölümler, yorumlar ve puanlar da silinir. Geri alınamaz.</p><button class="btn danger" id="delSeries">Seriyi sil</button></div>` : ""}`);

    main.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`${b.dataset.n}. bölüm kalıcı olarak silinsin mi?`)) return;
      try { await api("DELETE", `/api/panel/chapters/${b.dataset.del}`); toast("Bölüm silindi."); O.refresh(); viewSeriesEdit(id); }
      catch (ex) { toast(ex.message, true); }
    }));
    if (!isAdmin()) return;
    const mf = main.querySelector("#membersForm");
    mf.onsubmit = (e) => {
      e.preventDefault();
      submitWith(mf, async (d) => {
        await api("PUT", `/api/panel/series/${id}/members`, { usernames: d.usernames.split(",").map((x) => x.trim()).filter(Boolean) });
        toast("Çevirmenler güncellendi.");
      });
    };
    const sf = main.querySelector("#seriesForm");
    wireImageFields(sf);
    sf.onsubmit = (e) => {
      e.preventDefault();
      submitWith(sf, async (d) => {
        await api("PUT", `/api/panel/series/${id}`, seriesPayload(d));
        toast("Seri bilgileri kaydedildi.");
        O.refresh();
        viewSeriesEdit(id);
      });
    };
    main.querySelector("#delSeries").onclick = async () => {
      if (prompt(`Silmek için seri adresini yaz: ${s.slug}`) !== s.slug) return;
      try { await api("DELETE", `/api/panel/series/${id}`); toast("Seri silindi."); O.refresh(); go("/panel/seriler"); }
      catch (ex) { toast(ex.message, true); }
    };
  }

  // ================================================================ bölüm düzenleyici
  async function viewChapter(seriesId, chId) {
    loading("seriler");
    let s, c = null, list = [];
    try {
      s = await api("GET", `/api/panel/series/${seriesId}`);
      if (chId !== "yeni") c = await api("GET", `/api/panel/chapters/${chId}`);
      else list = await api("GET", `/api/panel/series/${seriesId}/chapters`);
    } catch (ex) { return failView("seriler", ex); }
    const manga = s.type === "manga";
    const nextNo = list.length ? Math.floor(Math.max(...list.map((x) => Number(x.number)))) + 1 : 1;
    const mode = !c ? "draft" : c.status === "draft" ? "draft" : c.published_at && new Date(c.published_at) > new Date() ? "schedule" : "published";

    const main = shell("seriler", `
      <a class="back-link" href="/panel/seri/${s.id}">← ${esc(s.title)}</a>
      <h1>${c ? `${esc(c.number)}. bölümü düzenle` : "Yeni bölüm"}</h1>
      <form class="pf" id="chForm">
        <div class="pf-grid">
          <label>Bölüm no<input name="number" type="number" step="0.01" min="0" required value="${esc(c ? c.number : nextNo)}"></label>
          <label class="span2">Başlık<input name="title" maxlength="300" value="${esc(c ? c.title : "")}"></label>
          <label>Durum<select name="mode">
            <option value="draft" ${mode === "draft" ? "selected" : ""}>Taslak (sadece ekip görür)</option>
            <option value="published" ${mode === "published" ? "selected" : ""}>Yayınla</option>
            <option value="schedule" ${mode === "schedule" ? "selected" : ""}>İleri tarihte yayınla</option>
          </select></label>
          <label class="sched-only">Yayın zamanı<input name="publishedAt" type="datetime-local" value="${esc(toLocalInput(c && c.published_at))}"></label>
        </div>
        ${manga ? `
          <label>Sayfa görselleri (her satıra bir adres, okunma sırasıyla)
            <textarea name="images" rows="10" spellcheck="false" placeholder="https://.../sayfa-01.jpg">${esc(c ? c.images.join("\n") : "")}</textarea></label>`
        : `
          <div class="editor-tools">
            <label class="file-btn">📄 Dosyadan yükle (.txt / .md)<input type="file" id="fileIn" accept=".txt,.md,text/plain,text/markdown"></label>
            <span class="muted small">Paragraflar arasında boş satır bırak · **kalın** · *italik* · sahne geçişi için tek satıra ***</span>
            <button type="button" class="btn small-btn" id="pvBtn">Önizleme</button>
          </div>
          <div class="editor">
            <textarea name="body" id="bodyIn" rows="22" placeholder="Bölüm metni…">${esc(c ? c.body : "")}</textarea>
            <article class="novel preview" id="pvOut" hidden></article>
          </div>
          <p class="muted small" id="wc"></p>`}
        <p class="form-error" hidden></p>
        <div class="pf-actions"><button class="btn primary" type="submit">Kaydet</button>
          ${c && c.status === "published" ? `<a class="btn" href="/seri/${esc(s.slug)}">Sitede gör</a>` : ""}</div>
      </form>`);

    const form = main.querySelector("#chForm");
    const sched = form.querySelector(".sched-only");
    const syncMode = () => { sched.hidden = form.mode.value !== "schedule"; };
    form.mode.onchange = syncMode;
    syncMode();

    if (!manga) {
      const body = form.querySelector("#bodyIn"), wc = main.querySelector("#wc"), pv = main.querySelector("#pvOut");
      const count = () => {
        const words = body.value.trim() ? body.value.trim().split(/\s+/).length : 0;
        wc.textContent = `${words.toLocaleString("tr-TR")} kelime · ~${Math.max(1, Math.round(words / 200))} dk okuma`;
      };
      body.oninput = count;
      count();
      main.querySelector("#pvBtn").onclick = () => {
        const show = pv.hidden;
        pv.hidden = !show;
        body.hidden = show;
        if (show) pv.innerHTML = `<h2>${esc(form.title.value)}</h2>${O.renderBody(body.value)}`;
        main.querySelector("#pvBtn").textContent = show ? "Düzenle" : "Önizleme";
      };
      main.querySelector("#fileIn").onchange = (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 2 * 1024 * 1024) return toast("Dosya çok büyük (en fazla 2 MB).", true);
        const r = new FileReader();
        r.onload = () => {
          if (body.value.trim() && !confirm("Mevcut metnin yerine dosyadaki metin konsun mu?")) return;
          body.value = String(r.result);
          count();
        };
        r.readAsText(f, "utf-8");
      };
    }

    form.onsubmit = (e) => {
      e.preventDefault();
      submitWith(form, async (d) => {
        const payload = { number: Number(d.number), title: d.title };
        if (d.mode === "draft") { payload.status = "draft"; payload.publishedAt = null; }
        else if (d.mode === "published") {
          payload.status = "published";
          // Daha önce zamanlanmışsa ya da hiç yayınlanmamışsa şimdi yayınla. Tarihi sunucu koyar (null):
          // bilgisayarın saati ileride olsa bile bölüm "zamanlanmış" kalmaz.
          if (!c || !c.published_at || new Date(c.published_at) > new Date() || c.status === "draft") payload.publishedAt = null;
        } else {
          if (!d.publishedAt) throw new Error("Yayın zamanını seç.");
          if (new Date(d.publishedAt) <= new Date()) throw new Error("Yayın zamanı ileri bir tarih olmalı.");
          payload.status = "published";
          payload.publishedAt = fromLocalInput(d.publishedAt);
        }
        if (manga) payload.images = d.images.split("\n").map((x) => x.trim()).filter(Boolean);
        else payload.body = d.body;
        const saved = c
          ? await api("PUT", `/api/panel/chapters/${c.id}`, payload)
          : await api("POST", `/api/panel/series/${seriesId}/chapters`, payload);
        toast(payload.status === "draft" ? "Taslak kaydedildi." : d.mode === "schedule" ? "Bölüm zamanlandı." : "Bölüm yayınlandı.");
        O.refresh();
        if (!c) go(`/panel/seri/${seriesId}/bolum/${saved.id}`);
        else c = saved;
      });
    };
  }

  // ================================================================ duyurular
  async function viewAnnouncements() {
    loading("duyurular");
    let rows;
    try { rows = await api("GET", "/api/panel/announcements"); } catch (ex) { return failView("duyurular", ex); }
    const main = shell("duyurular", `
      <h1>Duyurular</h1>
      <form class="pf" id="annForm">
        <div class="pf-grid">
          <label class="span2">Başlık<input name="title" required maxlength="200"></label>
          <label class="span2">Metin<textarea name="body" rows="2" maxlength="2000"></textarea></label>
          <label>Önem<select name="kind"><option value="info">Normal</option><option value="important">Önemli (sarı)</option></select></label>
          <label>Bağlantı (isteğe bağlı)<input name="link" maxlength="500" placeholder="https://... ya da /seri/..."></label>
          <label>Bağlantı yazısı<input name="linkText" maxlength="60" placeholder="Detaylar"></label>
        </div>
        <p class="form-error" hidden></p>
        <div class="pf-actions"><button class="btn primary" type="submit">Duyuru ekle</button></div>
      </form>
      <table class="ptable">
        <thead><tr><th>Duyuru</th><th>Tarih</th><th>Yayında</th><th></th></tr></thead>
        <tbody>${rows.map((a) => `<tr>
          <td><b>${esc(a.title)}</b>${a.kind === "important" ? ` <span class="role-badge admin">Önemli</span>` : ""}<br><small class="muted">${esc(a.body)}</small></td>
          <td><small>${fmtDate(a.created_at)}</small></td>
          <td><label class="switch-sm"><input type="checkbox" data-toggle="${a.id}" ${a.active ? "checked" : ""}></label></td>
          <td class="t-right"><button class="link-btn danger" data-del="${a.id}">Sil</button></td></tr>`).join("") || `<tr><td colspan="4" class="muted">Henüz duyuru yok.</td></tr>`}</tbody>
      </table>`);
    const form = main.querySelector("#annForm");
    form.onsubmit = (e) => {
      e.preventDefault();
      submitWith(form, async (d) => {
        await api("POST", "/api/panel/announcements", { title: d.title, body: d.body, kind: d.kind, link: d.link || null, linkText: d.linkText || null });
        toast("Duyuru eklendi.");
        O.refresh();
        viewAnnouncements();
      });
    };
    main.querySelectorAll("[data-toggle]").forEach((x) => (x.onchange = async () => {
      try { await api("PUT", `/api/panel/announcements/${x.dataset.toggle}`, { active: x.checked }); O.refresh(); }
      catch (ex) { toast(ex.message, true); x.checked = !x.checked; }
    }));
    main.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Duyuru silinsin mi?")) return;
      try { await api("DELETE", `/api/panel/announcements/${b.dataset.del}`); O.refresh(); viewAnnouncements(); }
      catch (ex) { toast(ex.message, true); }
    }));
  }

  // ================================================================ blog
  async function viewPosts() {
    loading("blog");
    let rows;
    try { rows = await api("GET", "/api/panel/posts"); } catch (ex) { return failView("blog", ex); }
    shell("blog", `
      <div class="panel-head"><h1>Blog</h1><a class="btn primary" href="/panel/blog/yeni">+ Yeni yazı</a></div>
      <table class="ptable">
        <thead><tr><th>Yazı</th><th>Yazar</th><th>Tarih</th><th>Durum</th><th></th></tr></thead>
        <tbody>${rows.map((p) => `<tr>
          <td><a href="/panel/blog/${p.id}"><b>${esc(p.title)}</b></a><br><small class="muted">/${esc(p.slug)}</small></td>
          <td>${esc(p.author_name)}</td><td><small>${fmtDate(p.published_at)}</small></td>
          <td>${p.draft ? `<span class="st draft">Taslak</span>` : `<span class="st live">Yayında</span>`}</td>
          <td class="t-right"><a class="link-btn" href="/panel/blog/${p.id}">Düzenle</a> · <button class="link-btn danger" data-del="${p.id}" data-t="${esc(p.title)}">Sil</button></td></tr>`).join("") || `<tr><td colspan="5" class="muted">Henüz yazı yok.</td></tr>`}</tbody>
      </table>`);
    app.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`"${b.dataset.t}" yazısı kalıcı olarak silinsin mi?`)) return;
      try { await api("DELETE", `/api/panel/posts/${b.dataset.del}`); toast("Yazı silindi."); O.refresh(); viewPosts(); }
      catch (ex) { toast(ex.message, true); }
    }));
  }

  async function viewPost(id) {
    loading("blog");
    let p = null;
    try { if (id !== "yeni") p = await api("GET", `/api/panel/posts/${id}`); } catch (ex) { return failView("blog", ex); }
    const main = shell("blog", `
      <a class="back-link" href="/panel/blog">← Blog</a>
      <h1>${p ? "Yazıyı düzenle" : "Yeni yazı"}</h1>
      <form class="pf" id="postForm">
        <div class="pf-grid">
          <label class="span2">Başlık<input name="title" required maxlength="200" value="${esc(p ? p.title : "")}"></label>
          <label>Adres (slug)<input name="slug" maxlength="80" placeholder="boş bırakırsan başlıktan" value="${esc(p ? p.slug : "")}"></label>
          <label>Yazar<input name="author" maxlength="100" value="${esc(p ? p.author_name : O.me.username)}"></label>
          <label class="span2">Kısa özet<input name="excerpt" maxlength="500" value="${esc(p ? p.excerpt : "")}"></label>
        </div>
        <label>Yazı<textarea name="body" rows="16">${esc(p ? p.body : "")}</textarea></label>
        <label class="chk"><input type="checkbox" name="draft" ${!p || p.draft ? "checked" : ""}> Taslak (yayınlama)</label>
        <p class="form-error" hidden></p>
        <div class="pf-actions"><button class="btn primary" type="submit">Kaydet</button>
          ${p ? `<button class="btn danger" type="button" id="delPost">Sil</button>` : ""}</div>
      </form>`);
    const form = main.querySelector("#postForm");
    form.onsubmit = (e) => {
      e.preventDefault();
      submitWith(form, async (d) => {
        const payload = { title: d.title, author: d.author, excerpt: d.excerpt, body: d.body, draft: d.draft };
        if (d.slug.trim()) payload.slug = d.slug.trim();
        if (p && p.draft && !d.draft) payload.publishedAt = new Date().toISOString(); // ilk yayın tarihi
        const saved = p ? await api("PUT", `/api/panel/posts/${p.id}`, payload) : await api("POST", "/api/panel/posts", payload);
        toast(d.draft ? "Taslak kaydedildi." : "Yazı yayında.");
        O.refresh();
        if (!p) go(`/panel/blog/${saved.id}`); else p = saved;
      });
    };
    const del = main.querySelector("#delPost");
    if (del) del.onclick = async () => {
      if (!confirm("Yazı silinsin mi?")) return;
      try { await api("DELETE", `/api/panel/posts/${p.id}`); O.refresh(); go("/panel/blog"); } catch (ex) { toast(ex.message, true); }
    };
  }

  // ================================================================ kullanıcılar
  async function viewUsers(q = "") {
    loading("kullanicilar");
    let rows;
    try { rows = await api("GET", `/api/panel/users?q=${encodeURIComponent(q)}`); } catch (ex) { return failView("kullanicilar", ex); }
    const main = shell("kullanicilar", `
      <h1>Kullanıcılar</h1>
      <form class="pf inline-form" id="uSearch"><input name="q" placeholder="Kullanıcı adı ara" value="${esc(q)}"><button class="btn" type="submit">Ara</button></form>
      <table class="ptable">
        <thead><tr><th>Kullanıcı</th><th>Kayıt</th><th>Yorum</th><th>Rol</th><th>Durum</th></tr></thead>
        <tbody>${rows.map((u) => `<tr>
          <td><b>${esc(u.username)}</b>${u.two_factor ? ` <span class="role-badge ok" title="İki adımlı doğrulama açık">2FA</span>` : ""}</td>
          <td><small>${fmtDate(u.created_at)}</small></td><td>${u.comment_count}</td>
          <td><select data-role="${u.id}" ${u.id === O.me.id ? "disabled" : ""}>
            ${[["reader", "Okur"], ["translator", "Çevirmen"], ["admin", "Yönetici"]].map(([v, l]) => `<option value="${v}" ${u.role === v ? "selected" : ""}>${l}</option>`).join("")}
          </select></td>
          <td>${u.id === O.me.id ? `<small class="muted">sen</small>` : `<button class="link-btn ${u.banned ? "" : "danger"}" data-ban="${u.id}" data-on="${u.banned ? 1 : 0}">${u.banned ? "Askıyı kaldır" : "Askıya al"}</button><br><button class="link-btn" data-reset="${u.id}" data-name="${esc(u.username)}">Parola sıfırla</button>${u.two_factor ? `<br><button class="link-btn" data-tfa="${u.id}" data-name="${esc(u.username)}">2FA'yı kapat</button>` : ""}`}</td>
        </tr>`).join("") || `<tr><td colspan="5" class="muted">Kullanıcı bulunamadı.</td></tr>`}</tbody>
      </table>
      <p class="muted small">Okur: yorum ve puan. Çevirmen: atandığı serilere bölüm ekler. Yönetici: her şey. Askıya alınan kullanıcının oturumu kapanır, giriş yapamaz. Parolasını unutan kullanıcıya "Parola sıfırla" ile geçici parola verip (Discord DM vb.) iletebilirsin; kullanıcı girince menüden değiştirmeli.</p>`);
    const sf = main.querySelector("#uSearch");
    sf.onsubmit = (e) => { e.preventDefault(); viewUsers(sf.q.value.trim()); };
    main.querySelectorAll("[data-role]").forEach((sel) => {
      const before = sel.value;
      sel.onchange = async () => {
        if (sel.value === "admin" && !confirm("Bu kullanıcıya YÖNETİCİ yetkisi verilsin mi? Her şeyi değiştirebilir.")) { sel.value = before; return; }
        try { await api("PUT", `/api/panel/users/${sel.dataset.role}`, { role: sel.value }); toast("Rol güncellendi."); }
        catch (ex) { toast(ex.message, true); sel.value = before; }
      };
    });
    main.querySelectorAll("[data-reset]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`${b.dataset.name} kullanıcısının parolası sıfırlansın mı? Açık oturumları kapanır. Bunu sadece kullanıcının kendisi olduğundan emin olduğunda yap.`)) return;
      try {
        const r = await api("POST", `/api/panel/users/${b.dataset.reset}/reset-password`);
        prompt(`${r.username} için geçici parola (sadece şimdi gösteriliyor, kopyala):`, r.password);
      } catch (ex) { toast(ex.message, true); }
    }));
    main.querySelectorAll("[data-tfa]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`${b.dataset.name} kullanıcısının iki adımlı doğrulaması kapatılsın mı? Bunu sadece telefonunu ve kurtarma kodlarını kaybettiğinden ve gerçekten o kişi olduğundan emin olduğunda yap.`)) return;
      try { await api("POST", `/api/panel/users/${b.dataset.tfa}/reset-2fa`); toast("İki adımlı doğrulama kapatıldı; kullanıcı yalnız parolayla girip yeniden açmalı."); viewUsers(q); }
      catch (ex) { toast(ex.message, true); }
    }));
    main.querySelectorAll("[data-ban]").forEach((b) => (b.onclick = async () => {
      const ban = b.dataset.on !== "1";
      if (ban && !confirm("Kullanıcı askıya alınsın mı?")) return;
      try { await api("PUT", `/api/panel/users/${b.dataset.ban}`, { banned: ban }); viewUsers(q); }
      catch (ex) { toast(ex.message, true); }
    }));
  }

  // ================================================================ istatistikler
  const PAGE_NAMES = {
    "/": "Ana sayfa", "/seriler": "Seriler", "/blog": "Blog", "/sss": "SSS", "/ekibe-katil": "Ekibe Katıl",
    "/kutuphane": "Kütüphanem", "/gizlilik": "Gizlilik", "/cerezler": "Çerezler",
    "/kullanim-kosullari": "Kullanım Koşulları", "/iletisim": "İletişim & Telif", diger: "Diğer / bulunamayan",
  };
  const DEVICE_NAMES = { mobil: "Telefon", masaustu: "Bilgisayar", tablet: "Tablet" };
  const nf = (n) => Number(n || 0).toLocaleString("tr-TR");
  const dayLabel = (d, long) => new Date(d + "T12:00:00").toLocaleDateString("tr-TR", long ? { day: "numeric", month: "long", weekday: "short" } : { day: "numeric", month: "short" });
  function pageName(p) {
    if (PAGE_NAMES[p.path]) return PAGE_NAMES[p.path];
    const [, kind, slug] = p.path.split("/");
    const t = p.series || slug;
    return kind === "seri" ? `Seri sayfası: ${t}` : kind === "oku" ? `Okuma: ${t}` : kind === "blog" ? `Blog: ${slug}` : p.path;
  }
  // Tek seri, tek eksen: günlük tekil ziyaretçi. Görüntüleme sayısı ipucunda ve tabloda.
  // W: kabın gerçek genişliği (piksel); yazılar her ekranda aynı boyda kalsın diye ölçekleme yok
  function dailyChart(daily, W = 720) {
    const H = W < 500 ? 200 : 220, L = 34, R = 8, T = 12, B = 26;
    const max = Math.max(1, ...daily.map((d) => d.visitors));
    const step = Math.pow(10, Math.floor(Math.log10(max)));
    const top = Math.ceil(max / step) * step;
    const n = daily.length, slot = (W - L - R) / n, gap = n > 45 ? 1 : 2, bw = Math.max(1, slot - gap);
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const base = y(0);
    const bar = (x, v) => {
      const yt = y(v), h = base - yt;
      if (h <= 0) return "";
      const r = Math.min(4, bw / 2, h);
      return `<path class="st-bar" d="M${x},${base}V${yt + r}Q${x},${yt} ${x + r},${yt}H${x + bw - r}Q${x + bw},${yt} ${x + bw},${yt + r}V${base}Z"/>`;
    };
    const grid = [0, top / 2, top].map((v) => `<line class="st-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="st-ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${nf(v)}</text>`).join("");
    const ticks = [0, Math.floor((n - 1) / 2), n - 1].map((i) => `<text class="st-ax" x="${L + slot * i + bw / 2}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}">${dayLabel(daily[i].day)}</text>`).join("");
    const bars = daily.map((d, i) => bar(L + slot * i, d.visitors)).join("");
    const hits = daily.map((d, i) => `<rect class="st-hit" data-i="${i}" x="${L + slot * i}" y="${T}" width="${slot}" height="${base - T}"/>`).join("");
    return `<div class="st-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Son ${n} günün günlük tekil ziyaretçi sayısı">${grid}${bars}${ticks}<line class="st-base" x1="${L}" x2="${W - R}" y1="${base}" y2="${base}"/>${hits}</svg><div class="st-tip" hidden></div></div>`;
  }
  function wireChart(root, daily) {
    const box = root.querySelector(".st-chart"), tip = box.querySelector(".st-tip");
    box.querySelectorAll(".st-hit").forEach((h) => {
      const show = () => {
        const d = daily[+h.dataset.i];
        box.querySelectorAll(".st-hit.on").forEach((x) => x.classList.remove("on"));
        h.classList.add("on");
        tip.innerHTML = `<b>${dayLabel(d.day, true)}</b><span>${nf(d.visitors)} ziyaretçi</span><span>${nf(d.pageviews)} görüntüleme</span>`;
        tip.hidden = false;
        const br = box.getBoundingClientRect(), hr = h.getBoundingClientRect();
        const x = Math.min(Math.max(hr.left + hr.width / 2 - br.left, 70), br.width - 70);
        tip.style.left = `${x}px`;
      };
      h.addEventListener("mouseenter", show);
      h.addEventListener("click", show);
    });
    box.addEventListener("mouseleave", () => { tip.hidden = true; box.querySelectorAll(".st-hit.on").forEach((x) => x.classList.remove("on")); });
  }
  const listTable = (title, head, rows, empty) => `<section class="st-card"><h2>${title}</h2>${rows.length
    ? `<table class="ptable st-table"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    : `<p class="muted small">${empty}</p>`}</section>`;

  async function viewStats(days) {
    if (![7, 30, 90].includes(days)) days = 30;
    loading("istatistik");
    let a;
    try { a = await api("GET", `/api/panel/analytics?days=${days}`); } catch (ex) { return failView("istatistik", ex); }
    const today = a.daily[a.daily.length - 1] || { visitors: 0, pageviews: 0 };
    const sum = (k) => a.daily.reduce((t, d) => t + d[k], 0);
    const devTotal = a.devices.reduce((t, d) => t + d.count, 0) || 1;
    const main = shell("istatistik", `
      <div class="st-head"><h1>İstatistikler</h1>
        <div class="st-range" role="group" aria-label="Dönem">${[7, 30, 90].map((d) => `<a class="btn small-btn ${d === days ? "primary" : ""}" href="/panel/istatistik/${d}">${d} gün</a>`).join("")}</div>
      </div>
      <div class="st-tiles">
        <div class="st-tile"><small>Bugün ziyaretçi</small><b>${nf(today.visitors)}</b></div>
        <div class="st-tile"><small>Bugün görüntüleme</small><b>${nf(today.pageviews)}</b></div>
        <div class="st-tile"><small>${days} günde ziyaretçi</small><b>${nf(sum("visitors"))}</b></div>
        <div class="st-tile"><small>${days} günde görüntüleme</small><b>${nf(sum("pageviews"))}</b></div>
        <div class="st-tile"><small>Kayıtlı üye</small><b>${nf(a.users.total)}</b>${a.users.recent ? `<span>+${nf(a.users.recent)} bu dönemde</span>` : ""}</div>
      </div>
      <section class="st-card"><h2>Günlük tekil ziyaretçi</h2><div id="stChart"></div>
        <details class="st-details"><summary>Tablo olarak göster</summary>
          <table class="ptable st-table"><thead><tr><th>Gün</th><th class="num">Ziyaretçi</th><th class="num">Görüntüleme</th></tr></thead>
          <tbody>${a.daily.slice().reverse().map((d) => `<tr><td>${dayLabel(d.day, true)}</td><td class="num">${nf(d.visitors)}</td><td class="num">${nf(d.pageviews)}</td></tr>`).join("")}</tbody></table>
        </details>
      </section>
      <div class="st-grid2">
        ${listTable("En çok gezilen sayfalar", ["Sayfa", "Görüntüleme"], a.pages.map((p) => [esc(pageName(p)), nf(p.count)]), "Henüz veri yok.")}
        ${listTable("En çok okunan bölümler", ["Bölüm", "Okunma"], a.chapters.map((c) => [`${esc(c.series)} · ${esc(String(c.number).replace(".", ","))}. bölüm`, nf(c.count)]), "Bu dönemde okunan bölüm yok.")}
        ${listTable("Nereden geldiler", ["Site", "Ziyaret"], a.referrers.map((r) => [esc(r.host), nf(r.count)]), "Başka bir siteden gelen ziyaret yok (doğrudan girişler burada görünmez).")}
        ${listTable("Cihazlar", ["Cihaz", "Ziyaretçi", "Oran"], a.devices.map((d) => [DEVICE_NAMES[d.kind] || esc(d.kind), nf(d.count), `%${Math.round((d.count / devTotal) * 100)}`]), "Henüz veri yok.")}
      </div>
      ${listTable("Arama motoru ve önizleme botları", ["Bot", "Son ziyaret", "Son baktığı sayfa", `${days} günde istek`],
        a.bots.map((b) => [/sahte/.test(b.bot) ? `<span class="muted">${esc(b.bot)}</span>` : `<b>${esc(b.bot)}</b>`, esc(O.ago(Date.parse(b.last_seen))), `<code>${esc(b.last_path || "/")}</code>`, nf(b.hits)]),
        "Henüz hiçbir bot gelmedi. Google genelde site haritası gönderildikten sonraki birkaç gün içinde uğrar.")}
      <p class="muted small st-note">Botlar: Google, Bing, Yandex ve Apple botları IP adresinden doğrulanır; kendini öyle tanıtıp doğrulanamayanlar "sahte" olarak ayrı gösterilir. Discord, WhatsApp gibi önizleme botları, sitenin bağlantısı oralarda paylaşıldığında gelir. Ziyaretçi: aynı kişi aynı gün içinde bir kez sayılır (çerez kullanılmaz, IP adresi saklanmaz). Tarayıcısında "izlenme" tercihini kapatanlar ve arama motoru botları sayılmaz. Günler İstanbul saatine göredir.</p>`);
    const holder = main.querySelector("#stChart");
    const draw = () => {
      if (!holder.isConnected) return removeEventListener("resize", onResize);
      holder.innerHTML = dailyChart(a.daily, Math.max(280, Math.round(holder.clientWidth)));
      wireChart(holder, a.daily);
    };
    let t = 0;
    const onResize = () => { clearTimeout(t); t = setTimeout(draw, 150); };
    addEventListener("resize", onResize);
    draw();
  }

  // ================================================================ şikâyetler
  async function viewReports() {
    loading("sikayetler");
    let rows;
    try { rows = await api("GET", "/api/panel/reports"); } catch (ex) { return failView("sikayetler", ex); }
    const main = shell("sikayetler", `
      <h1>Şikâyetler</h1>
      ${rows.length ? rows.map((r) => `<div class="report">
        <div class="report-head"><b>${esc(r.author)}</b> yazdı · <a href="/${r.chapter != null ? `oku/${esc(r.series)}` : `seri/${esc(r.series)}`}">${esc(r.series)}${r.chapter != null ? ` · ${esc(r.chapter)}. bölüm` : ""}</a>
          <small class="muted">${fmtDate(r.created_at)}</small></div>
        <blockquote>${r.deleted ? "<i>(zaten silinmiş)</i>" : esc(r.body)}</blockquote>
        <div class="muted small">Şikâyet eden: <b>${esc(r.reporter)}</b>${r.reason ? ` — “${esc(r.reason)}”` : ""}</div>
        <div class="row-gap"><button class="btn danger small-btn" data-res="${r.id}" data-del="1">Yorumu sil</button><button class="btn small-btn" data-res="${r.id}">Yoksay</button></div>
      </div>`).join("") : `<div class="empty">Bekleyen şikâyet yok. 🎉</div>`}`);
    main.querySelectorAll("[data-res]").forEach((b) => (b.onclick = async () => {
      try { await api("POST", `/api/panel/reports/${b.dataset.res}/resolve`, { deleteComment: !!b.dataset.del }); viewReports(); }
      catch (ex) { toast(ex.message, true); }
    }));
  }

  // ================================================================ yönlendirme
  O.routes.panel = (parts) => {
    if (!O.api) { app.innerHTML = `<div class="wrap"><div class="empty" style="margin:48px 0">Yönetim paneli sadece sunucu sürümünde çalışır.</div></div>`; return; }
    // Panele ilk girişte rolü sunucudan tazele (sonradan çevirmen/yönetici yapılmış olabilir)
    if (!openPanel.fresh && O.refreshMe) {
      openPanel.fresh = true;
      app.innerHTML = `<div class="wrap"><div class="empty" style="margin:48px 0">Yükleniyor…</div></div>`;
      const want = location.pathname;
      O.refreshMe().finally(() => { if (location.pathname === want) openPanel(parts); });
      return;
    }
    return openPanel(parts);
  };
  // Panelden çıkınca bir dahaki girişte yine tazele
  addEventListener("octo:nav", () => { if (!location.pathname.startsWith("/panel")) openPanel.fresh = false; });

  function openPanel(parts) {
    if (!O.me) {
      app.innerHTML = `<div class="wrap"><div class="empty" style="margin:48px 0">Panele girmek için giriş yap. <button class="btn small-btn" id="pLogin">Giriş yap</button></div></div>`;
      document.getElementById("pLogin").onclick = () => O.openAuth && O.openAuth("login");
      return;
    }
    if (O.me.role === "reader") {
      app.innerHTML = `<div class="wrap"><div class="empty" style="margin:48px 0">Panel sadece çevirmen ve yöneticiler içindir. Ekibe katılmak için <a class="link" href="/ekibe-katil">başvur</a>.</div></div>`;
      return;
    }
    document.title = `Yönetim paneli — ${O.SITE.name}`;
    const [section, a, b, c] = parts;
    if (!section || section === "seriler") return void viewSeriesList();
    if (section === "seri" && a === "yeni") return void viewSeriesNew();
    if (section === "seri" && a && b === "bolum" && c) return void viewChapter(a, c);
    if (section === "seri" && a) return void viewSeriesEdit(a);
    if (!isAdmin()) return void go("/panel");
    if (section === "duyurular") return void viewAnnouncements();
    if (section === "blog" && a) return void viewPost(a);
    if (section === "blog") return void viewPosts();
    if (section === "kullanicilar") return void viewUsers();
    if (section === "sikayetler") return void viewReports();
    if (section === "istatistik") return void viewStats(Number(a) || 30);
    go("/panel");
  }
})();
