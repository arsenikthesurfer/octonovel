// Octonovel topluluk özellikleri: giriş/kayıt, kullanıcı menüsü, yorumlar, puan.
// Sadece sunucu (API) modunda çalışır; GitHub Pages sürümünde hiçbir şey yapmaz.
(() => {
  "use strict";
  const O = window.Octo;
  if (!O) return;
  const { esc } = O;
  let me = null;

  const ROLE_LABEL = { admin: "Yönetici", translator: "Çevirmen" };
  const roleBadge = (role) => (ROLE_LABEL[role] ? `<span class="role-badge ${role}">${ROLE_LABEL[role]}</span>` : "");
  const toast = (msg, bad) => {
    const t = document.createElement("div");
    t.className = "toast" + (bad ? " bad" : "");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add("out"), 2600);
    setTimeout(() => t.remove(), 3100);
  };

  // ---------------------------------------------------------------- kullanıcı alanı
  function renderUserArea() {
    const el = document.getElementById("userArea");
    if (!el) return;
    if (!O.api) { el.hidden = true; return; }
    el.hidden = false;
    if (!me) {
      el.innerHTML = `<button class="btn small-btn" id="loginBtn">Giriş yap</button>`;
      el.querySelector("#loginBtn").onclick = () => openAuth("login");
      return;
    }
    const canPanel = me.role === "admin" || me.role === "translator";
    el.innerHTML = `
      <div class="user-menu">
        <button class="user-btn" id="userBtn" aria-haspopup="true" aria-expanded="false">
          <span class="avatar">${esc(me.username[0].toUpperCase())}</span><span class="uname">${esc(me.username)}</span>
        </button>
        <div class="user-pop" id="userPop" hidden>
          <div class="user-pop-head"><b>${esc(me.username)}</b>${roleBadge(me.role)}</div>
          ${canPanel ? `<a href="/panel">Yönetim paneli</a>` : ""}
          <a href="/kutuphane">Kütüphanem</a>
          <button id="pwBtn">Parolamı değiştir</button>
          <button id="tfaBtn">İki adımlı doğrulama${me.twoFactor ? " ✓" : ""}</button>
          <button id="logoutBtn">Çıkış yap</button>
          <button id="delBtn" class="danger-link">Hesabımı sil</button>
        </div>
      </div>`;
    const btn = el.querySelector("#userBtn"), pop = el.querySelector("#userPop");
    btn.onclick = (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; btn.setAttribute("aria-expanded", !pop.hidden); };
    pop.onclick = (e) => { if (e.target.closest("a, button")) pop.hidden = true; };
    el.querySelector("#logoutBtn").onclick = async () => {
      await O.apiPost("/api/auth/logout").catch(() => {});
      me = null;
      O.librarySync && O.librarySync(null);
      renderUserArea();
      O.route();
      toast("Çıkış yaptın.");
    };
    el.querySelector("#pwBtn").onclick = openPassword;
    el.querySelector("#tfaBtn").onclick = open2fa;
    el.querySelector("#delBtn").onclick = openDelete;
  }

  // Menü dışına tıklayınca kapat (tek dinleyici)
  document.addEventListener("click", () => {
    const pop = document.getElementById("userPop");
    if (pop) pop.hidden = true;
  });

  // ---------------------------------------------------------------- pencere (modal)
  function modal(html) {
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}<button class="modal-x" aria-label="Kapat">×</button></div>`;
    const close = () => { wrap.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
    wrap.querySelector(".modal-x").onclick = close;
    document.addEventListener("keydown", onKey);
    document.body.appendChild(wrap);
    const first = wrap.querySelector("input");
    if (first) first.focus();
    return { el: wrap, close };
  }

  function openAuth(mode = "login") {
    const m = modal(`
      <div class="auth-tabs"><button data-mode="login">Giriş yap</button><button data-mode="register">Kayıt ol</button></div>
      <form class="auth-form" novalidate>
        <div class="reg-only"><label>Kullanıcı adı<input name="username" autocomplete="username" maxlength="24" placeholder="harf, rakam ve _"></label></div>
        <label class="login-only">Kullanıcı adı<input name="login" autocomplete="username" maxlength="24"></label>
        <label class="pw-row">Parola<input name="password" type="password" maxlength="200"></label>
        <div class="totp-step" hidden>
          <p class="muted small">Bu hesapta iki adımlı doğrulama açık. Telefonundaki doğrulama uygulamasında görünen 6 haneli kodu gir.</p>
          <label>Doğrulama kodu<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="40" placeholder="123 456"></label>
          <p class="muted small">Telefonun yanında değilse kurtarma kodlarından birini de yazabilirsin.</p>
        </div>
        <p class="form-error" hidden></p>
        <button class="btn primary block" type="submit"></button>
        <p class="muted small reg-only">Kayıt olarak <a href="/kullanim-kosullari" target="_blank">Kullanım Koşulları</a>'nı kabul etmiş ve <a href="/gizlilik" target="_blank">Gizlilik Politikası</a>'nı okumuş olursun.</p>
        <p class="muted small login-only">Parolanı mı unuttun? Discord sunucumuzdan ya da <a href="/iletisim" target="_blank">iletişim</a> sayfasından yöneticilere yaz; kimliğini doğruladıktan sonra geçici parola verirler.</p>
      </form>`);
    const form = m.el.querySelector("form"), err = form.querySelector(".form-error");
    let needCode = false;
    const setMode = (md) => {
      mode = md;
      needCode = false;
      form.querySelector(".totp-step").hidden = true;
      form.querySelector(".pw-row").hidden = false;
      form.login.readOnly = false;
      m.el.querySelectorAll(".auth-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.mode === md));
      form.querySelectorAll(".reg-only").forEach((x) => (x.hidden = md !== "register"));
      form.querySelectorAll(".login-only").forEach((x) => (x.hidden = md !== "login"));
      form.password.autocomplete = md === "register" ? "new-password" : "current-password";
      form.querySelector("button[type=submit]").textContent = md === "register" ? "Kayıt ol" : "Giriş yap";
      err.hidden = true;
      (md === "register" ? form.username : form.login).focus();
    };
    m.el.querySelectorAll(".auth-tabs button").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
    setMode(mode);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const submit = form.querySelector("button[type=submit]");
      submit.disabled = true;
      err.hidden = true;
      try {
        const r = mode === "register"
          ? await O.apiPost("/api/auth/register", { username: form.username.value.trim(), password: form.password.value })
          : await O.apiPost("/api/auth/login", {
            login: form.login.value.trim(), password: form.password.value,
            ...(needCode && form.code.value.trim() ? { code: form.code.value.trim() } : {}),
          });
        me = r.user;
        m.close();
        renderUserArea();
        O.route();
        O.librarySync && O.librarySync(me);
        toast(mode === "register" ? `Hoş geldin, ${me.username}!` : `Tekrar hoş geldin, ${me.username}!`);
      } catch (ex) {
        // Parola doğru, ikinci adım isteniyor: kod alanını göster
        if (mode === "login" && ex.data && ex.data.totp) {
          const first = !needCode;
          needCode = true;
          form.querySelector(".totp-step").hidden = false;
          form.querySelector(".pw-row").hidden = true;
          form.login.readOnly = true;
          form.code.value = "";
          form.code.focus();
          if (first) { submit.disabled = false; return; }
        }
        err.textContent = ex.message;
        err.hidden = false;
      } finally { submit.disabled = false; }
    };
  }

  // ---------------------------------------------------------------- iki adımlı doğrulama
  function recoveryHTML(codes) {
    return `<p>Bu <b>kurtarma kodlarını</b> şimdi güvenli bir yere kaydet (parola yöneticisi, kâğıt). Telefonunu kaybedersen her biriyle
      <b>bir kez</b> giriş yapabilirsin. Bu kodlar bir daha gösterilmeyecek.</p>
      <pre class="recovery-codes">${codes.map(esc).join("\n")}</pre>
      <div class="row-gap"><button class="btn small-btn" data-copy>Kopyala</button><button class="btn small-btn" data-dl>Dosya olarak indir</button></div>`;
  }
  function wireRecovery(root, codes) {
    const text = `Octonovel kurtarma kodları (${me.username})\nHer kod bir kez kullanılabilir.\n\n${codes.join("\n")}\n`;
    root.querySelector("[data-copy]").onclick = () => navigator.clipboard.writeText(text).then(() => toast("Kopyalandı."), () => toast("Kopyalanamadı; elle seç.", true));
    root.querySelector("[data-dl]").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
      a.download = "octonovel-kurtarma-kodlari.txt";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  function open2fa() {
    if (me.twoFactor) {
      const m = modal(`
        <h2 class="modal-title">İki adımlı doğrulama <span class="role-badge ok">Açık</span></h2>
        <p class="muted small">Girişte parolanın yanında telefonundaki 6 haneli kod da isteniyor.</p>
        <form class="auth-form">
          <label>Parola<input name="password" type="password" autocomplete="current-password"></label>
          <label>Doğrulama kodu ya da kurtarma kodu<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="40"></label>
          <p class="form-error" hidden></p>
          <div class="out"></div>
          <button class="btn block" type="submit" data-act="recovery">Yeni kurtarma kodları üret</button>
          <button class="btn block danger" type="submit" data-act="disable">İki adımlı doğrulamayı kapat</button>
        </form>`);
      const form = m.el.querySelector("form"), err = form.querySelector(".form-error");
      form.onsubmit = async (e) => {
        e.preventDefault();
        const act = e.submitter && e.submitter.dataset.act;
        err.hidden = true;
        try {
          const body = { password: form.password.value, code: form.code.value.trim() };
          if (act === "disable") {
            await O.apiPost("/api/me/2fa/disable", body);
            await O.refreshMe();
            m.close();
            toast("İki adımlı doğrulama kapatıldı.");
          } else {
            const r = await O.apiPost("/api/me/2fa/recovery", body);
            const out = form.querySelector(".out");
            out.innerHTML = recoveryHTML(r.recoveryCodes);
            wireRecovery(out, r.recoveryCodes);
            form.querySelectorAll("label, [data-act]").forEach((x) => (x.hidden = true));
          }
        } catch (ex) { err.textContent = ex.message; err.hidden = false; }
      };
      return;
    }
    const m = modal(`
      <h2 class="modal-title">İki adımlı doğrulamayı aç</h2>
      <p class="muted small">Açınca girişte parolanın yanında telefonundaki bir uygulamanın ürettiği 6 haneli kod da istenir.
        Parolan ele geçse bile hesabına girilemez. Google Authenticator, Microsoft Authenticator, Aegis ya da 2FAS gibi
        ücretsiz bir uygulama kullanabilirsin.</p>
      <form class="auth-form" data-step="1">
        <label>Önce parolanı gir<input name="password" type="password" autocomplete="current-password"></label>
        <p class="form-error" hidden></p>
        <button class="btn primary block" type="submit">Devam</button>
      </form>`);
    const form = m.el.querySelector("form"), err = () => m.el.querySelector(".form-error");
    form.onsubmit = async (e) => {
      e.preventDefault();
      err().hidden = true;
      try {
        const r = await O.apiPost("/api/me/2fa/setup", { password: form.password.value });
        const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.qr)}`;
        form.outerHTML = `<form class="auth-form">
          <ol class="steps">
            <li>Telefonunda doğrulama uygulamasını aç ve <b>QR kodu tara</b>:</li>
          </ol>
          <img class="qr" src="${qr}" alt="İki adımlı doğrulama QR kodu" width="200" height="200">
          <details class="small"><summary>Tarayamıyor musun? Anahtarı elle gir</summary>
            <code class="secret">${esc(r.secret.replace(/(.{4})/g, "$1 ").trim())}</code></details>
          <ol class="steps" start="2"><li>Uygulamada beliren <b>6 haneli kodu</b> yaz:</li></ol>
          <label>Doğrulama kodu<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456"></label>
          <p class="form-error" hidden></p>
          <button class="btn primary block" type="submit">Aç</button>
        </form>`;
        const f2 = m.el.querySelector("form");
        f2.code.focus();
        f2.onsubmit = async (ev) => {
          ev.preventDefault();
          err().hidden = true;
          try {
            const res = await O.apiPost("/api/me/2fa/enable", { code: f2.code.value.trim() });
            await O.refreshMe();
            f2.outerHTML = `<div class="auth-form"><p><b>İki adımlı doğrulama açıldı.</b> Diğer cihazlardaki oturumların kapatıldı.</p>
              ${recoveryHTML(res.recoveryCodes)}<button class="btn primary block" data-done>Kaydettim, kapat</button></div>`;
            const done = m.el.querySelector(".auth-form");
            wireRecovery(done, res.recoveryCodes);
            done.querySelector("[data-done]").onclick = () => { m.close(); O.route(); };
          } catch (ex) { err().textContent = ex.message; err().hidden = false; }
        };
      } catch (ex) { err().textContent = ex.message; err().hidden = false; }
    };
  }

  function openPassword() {
    const m = modal(`
      <h2 class="modal-title">Parolamı değiştir</h2>
      <form class="auth-form">
        <label>Mevcut parola<input name="current" type="password" autocomplete="current-password"></label>
        <label>Yeni parola (en az 8 karakter)<input name="next" type="password" autocomplete="new-password"></label>
        <p class="form-error" hidden></p>
        <button class="btn primary block" type="submit">Değiştir</button>
        <p class="muted small">Diğer cihazlardaki oturumların kapanır.</p>
      </form>`);
    const form = m.el.querySelector("form"), err = form.querySelector(".form-error");
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await O.apiPost("/api/me/password", { current: form.current.value, next: form.next.value });
        m.close();
        toast("Parolan değiştirildi.");
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    };
  }

  function openDelete() {
    const m = modal(`
      <h2 class="modal-title">Hesabımı sil</h2>
      <form class="auth-form">
        <p>Hesabın, yorumların ve puanların <b>kalıcı olarak</b> silinir. Bu işlem geri alınamaz.</p>
        <label>Onaylamak için parolan<input name="password" type="password" autocomplete="current-password"></label>
        <p class="form-error" hidden></p>
        <button class="btn primary block danger" type="submit">Hesabımı kalıcı olarak sil</button>
      </form>`);
    const form = m.el.querySelector("form"), err = form.querySelector(".form-error");
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await O.apiPost("/api/me/delete", { password: form.password.value });
        m.close();
        me = null;
        O.librarySync && O.librarySync(null);
        renderUserArea();
        O.route();
        toast("Hesabın silindi.");
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    };
  }

  // ---------------------------------------------------------------- yorumlar
  const fmtBody = (t) => esc(t).replace(/\n/g, "<br>");

  async function mountComments(el, target) {
    if (!el) return;
    const q = `series=${encodeURIComponent(target.series)}${target.chapter != null ? `&chapter=${encodeURIComponent(target.chapter)}` : ""}`;
    el.innerHTML = `<h2>Yorumlar</h2><div class="empty">Yorumlar yükleniyor…</div>`;
    let list;
    try { list = await O.apiGet(`/api/comments?${q}`); }
    catch { el.innerHTML = `<h2>Yorumlar</h2><div class="empty">Yorumlar yüklenemedi.</div>`; return; }

    const roots = list.filter((c) => !c.parentId).reverse(); // en yeni üstte
    const replies = (id) => list.filter((c) => c.parentId === id);
    const visibleCount = list.filter((c) => !c.deleted).length;

    const one = (c) => `
      <div class="cmt ${c.deleted ? "deleted" : ""}" data-id="${c.id}">
        <div class="cmt-head">
          ${c.deleted ? `<span class="muted">Silinmiş yorum</span>` : `<b>${esc(c.user)}</b>${roleBadge(c.role)}`}
          <time>${O.ago(Date.parse(c.createdAt))}${c.editedAt ? " · düzenlendi" : ""}</time>
        </div>
        ${c.deleted ? "" : c.spoiler
          ? `<div class="cmt-body spoiler" tabindex="0" title="Görmek için tıkla"><span class="spoiler-tag">Spoiler – görmek için tıkla</span><div>${fmtBody(c.body)}</div></div>`
          : `<div class="cmt-body">${fmtBody(c.body)}</div>`}
        ${c.deleted ? "" : `<div class="cmt-actions">
          ${me ? `<button data-act="reply">Yanıtla</button>` : ""}
          ${c.mine ? `<button data-act="edit">Düzenle</button>` : ""}
          ${c.mine || (me && me.role === "admin") ? `<button data-act="delete">Sil</button>` : ""}
          ${me && !c.mine ? `<button data-act="report">Şikâyet et</button>` : ""}
        </div>`}
      </div>`;

    el.innerHTML = `
      <h2>Yorumlar <span class="count">${visibleCount}</span></h2>
      ${me ? formHTML("Ne düşünüyorsun?") : `<div class="cmt-login"><span>Yorum yapmak için giriş yap.</span><button class="btn small-btn" data-act="login">Giriş yap / Kayıt ol</button></div>`}
      <div class="cmt-list">${roots.length ? roots.map((c) => `
        <div class="cmt-thread">${one(c)}<div class="cmt-replies">${replies(c.id).map(one).join("")}</div></div>`).join("")
        : `<div class="empty">İlk yorumu sen yaz!</div>`}</div>`;

    const reload = () => mountComments(el, target);
    const send = async (form, parentId) => {
      const body = form.body.value.trim();
      if (!body) return;
      const btn = form.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        await O.apiPost("/api/comments", { series: target.series, chapter: target.chapter ?? null, parentId: parentId || null, body, spoiler: form.spoiler.checked });
        reload();
      } catch (ex) { toast(ex.message, true); btn.disabled = false; }
    };
    const top = el.querySelector(":scope > form.cmt-form");
    if (top) top.onsubmit = (e) => { e.preventDefault(); send(top); };

    el.onclick = async (e) => {
      const sp = e.target.closest(".spoiler");
      if (sp) { sp.classList.add("open"); return; }
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      const act = b.dataset.act;
      if (act === "login") return openAuth("login");
      const box = b.closest(".cmt"), id = Number(box.dataset.id), c = list.find((x) => x.id === id);
      if (act === "reply") {
        if (box.nextElementSibling && box.nextElementSibling.matches("form.cmt-form")) return;
        box.insertAdjacentHTML("afterend", formHTML(`${c.user} kullanıcısına yanıt…`, true));
        const f = box.nextElementSibling;
        f.body.focus();
        f.onsubmit = (ev) => { ev.preventDefault(); send(f, id); };
        f.querySelector("[data-act=cancel]").onclick = () => f.remove();
      } else if (act === "edit") {
        box.querySelector(".cmt-body").outerHTML = formHTML("", true, c.body, c.spoiler);
        const f = box.querySelector("form");
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          try { await O.apiCall("PUT", `/api/comments/${id}`, { body: f.body.value, spoiler: f.spoiler.checked }); reload(); }
          catch (ex) { toast(ex.message, true); }
        };
        f.querySelector("[data-act=cancel]").onclick = reload;
      } else if (act === "delete") {
        if (!confirm("Bu yorum silinsin mi?")) return;
        try { await O.apiCall("DELETE", `/api/comments/${id}`); reload(); } catch (ex) { toast(ex.message, true); }
      } else if (act === "report") {
        const reason = prompt("Şikâyet sebebi (isteğe bağlı):", "");
        if (reason === null) return;
        try { await O.apiPost(`/api/comments/${id}/report`, { reason }); toast("Şikâyetin yöneticilere iletildi."); }
        catch (ex) { toast(ex.message, true); }
      }
    };
  }

  function formHTML(placeholder, inline, value = "", spoiler = false) {
    return `<form class="cmt-form ${inline ? "inline" : ""}">
      <textarea name="body" maxlength="2000" rows="${inline ? 2 : 3}" placeholder="${esc(placeholder)}" required>${esc(value)}</textarea>
      <div class="cmt-form-row">
        <label class="chk"><input type="checkbox" name="spoiler" ${spoiler ? "checked" : ""}> Spoiler içeriyor</label>
        ${inline ? `<button type="button" class="btn small-btn" data-act="cancel">Vazgeç</button>` : ""}
        <button type="submit" class="btn primary small-btn">Gönder</button>
      </div>
    </form>`;
  }

  // ---------------------------------------------------------------- puan
  async function mountRating(el, s) {
    if (!el) return;
    let mine = null;
    if (me) { try { mine = (await O.apiGet(`/api/series/${encodeURIComponent(s.id)}/my-rating`)).score; } catch { /* yok say */ } }
    // Yıldızlar bir kez çizilir; üzerine gelince sadece sınıflar değişir (tıklanan düğme yerinde kalsın)
    el.innerHTML = `<div class="rate-box" role="group" aria-label="Seriyi puanla">
      <span class="rate-label"></span>
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" aria-label="${n} yıldız">${O.star}</button>`).join("")}
    </div>`;
    const label = el.querySelector(".rate-label"), stars = [...el.querySelectorAll("button[data-n]")];
    const draw = (hover) => {
      const v = hover ?? mine ?? 0;
      label.textContent = mine ? "Puanın:" : "Puanla:";
      stars.forEach((b) => {
        b.classList.toggle("on", +b.dataset.n <= v);
        b.setAttribute("aria-pressed", String(+b.dataset.n === mine));
      });
    };
    draw();
    el.onmouseover = (e) => { const b = e.target.closest("button[data-n]"); if (b) draw(+b.dataset.n); };
    el.onmouseleave = () => draw();
    el.onclick = async (e) => {
      const b = e.target.closest("button[data-n]");
      if (!b) return;
      if (!me) return openAuth("login");
      try {
        const r = await O.apiCall("PUT", `/api/series/${encodeURIComponent(s.id)}/rating`, { score: +b.dataset.n });
        mine = r.score;
        s.rating = r.rating;
        s.ratingCount = r.ratingCount;
        const big = document.querySelector(".big-rating");
        const html = `${O.star}<b>${r.rating.toFixed(1)}</b><span>/ 5 · ${r.ratingCount} oy</span>`;
        if (big) big.innerHTML = html;
        else el.closest(".rating-row")?.insertAdjacentHTML("afterbegin", `<div class="big-rating">${html}</div>`);
        draw();
        toast("Puanın kaydedildi.");
      } catch (ex) { toast(ex.message, true); }
    };
  }

  // ---------------------------------------------------------------- bağlama
  O.hooks.comments = mountComments;
  O.hooks.rating = mountRating;
  O.openAuth = openAuth;
  O.open2fa = open2fa;
  // Rol değişmiş olabilir (ör. admin çevirmen yaptı): oturum bilgisini sunucudan tazele
  O.refreshMe = async () => {
    try { me = (await O.apiGet("/api/me")).user; } catch { /* ağ hatası: eskisini koru */ }
    renderUserArea();
    return me;
  };
  O.toast = toast;
  Object.defineProperty(O, "me", { get: () => me });
  const prevReady = O.hooks.ready;
  O.hooks.ready = async () => {
    if (prevReady) await prevReady();
    if (O.api) {
      try { me = (await O.apiGet("/api/me")).user; } catch { me = null; }
    }
    renderUserArea();
    // Sayfayı bekletmeden arka planda eşitle
    if (me && O.librarySync) O.librarySync(me);
  };
})();
