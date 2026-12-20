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
    el.querySelector("#logoutBtn").onclick = logout;
    el.querySelector("#pwBtn").onclick = openPassword;
    el.querySelector("#tfaBtn").onclick = open2fa;
    el.querySelector("#delBtn").onclick = openDelete;
  }

  // Çıkış: önce kitaplıkta bekleyen değişiklik hesaba kaydedilir (çıkışta bu tarayıcıdan silinir).
  // Çıkış isteği başarısızsa arayüz oturum açık kalır ve kullanıcı bilgilendirilir.
  let loggingOut = false;
  async function logout() {
    if (loggingOut) return;
    loggingOut = true;
    try {
      const saved = O.libraryFlush ? await O.libraryFlush() : true;
      if (!saved && !confirm("Kütüphanendeki son değişiklikler (favoriler, kaldığın yer) hesabına kaydedilemedi; çıkarsan bu tarayıcıdan silinecek. Yine de çıkılsın mı?")) {
        toast("Çıkış iptal edildi. Bağlantını kontrol edip tekrar dene.", true);
        return;
      }
      try { await O.apiPost("/api/auth/logout"); }
      catch (ex) {
        // 401: oturum zaten kapanmış; diğer hatalarda çıkış gerçekleşmedi
        if (ex.status !== 401) { toast(`Çıkış yapılamadı: ${ex.status ? ex.message : "bağlantı kurulamadı"}. Tekrar dene.`, true); return; }
      }
      me = null;
      O.librarySync && O.librarySync(null);
      // Paneldeki kurtarma taslakları da bu tarayıcıdan silinsin
      try { Object.keys(localStorage).filter((k) => k.startsWith("panel-taslak:")).forEach((k) => localStorage.removeItem(k)); } catch { /* yok say */ }
      renderUserArea();
      O.route();
      toast("Çıkış yaptın.");
    } finally { loggingOut = false; }
  }

  // Menü dışına tıklayınca kapat (tek dinleyici)
  document.addEventListener("click", () => {
    const pop = document.getElementById("userPop");
    if (pop) pop.hidden = true;
  });

  // ---------------------------------------------------------------- pencere (modal)
  // Erişilebilir pencere: adı (başlıktan ya da label), Tab/Shift+Tab içeride döner, Escape kapatır,
  // kapanınca odak pencereyi açan öğeye geri döner.
  let modalSeq = 0;
  function modal(html, label) {
    const opener = document.activeElement;
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    const id = `modalTitle${++modalSeq}`;
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" tabindex="-1">${html}<button class="modal-x" aria-label="Kapat">×</button></div>`;
    const box = wrap.querySelector(".modal");
    const title = box.querySelector(".modal-title");
    if (title) { title.id = id; box.setAttribute("aria-labelledby", id); }
    else box.setAttribute("aria-label", label || "Pencere");
    const focusables = () => [...box.querySelectorAll("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])")]
      .filter((x) => !x.disabled && x.offsetParent !== null);
    const close = () => {
      wrap.remove();
      document.removeEventListener("keydown", onKey, true);
      if (opener && opener.isConnected && opener.focus) opener.focus();
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) { e.preventDefault(); box.focus(); return; }
      const first = f[0], last = f[f.length - 1];
      if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
    wrap.querySelector(".modal-x").onclick = close;
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(wrap);
    const first = wrap.querySelector("input");
    (first || box).focus();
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
      </form>`, "Giriş yap ya da kayıt ol");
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

  // Ana yorumlar en yeniden eskiye sayfa sayfa gelir ("Daha eski yorumlar"). Yorum yazma, düzenleme,
  // silme yalnız ilgili yorumu günceller; açık başka taslaklar (ana form, yanıtlar) kaybolmaz.
  async function mountComments(el, target) {
    if (!el) return;
    const base = `/api/comments?series=${encodeURIComponent(target.series)}${target.chapter != null ? `&chapter=${encodeURIComponent(target.chapter)}` : ""}`;
    el.innerHTML = `<h2>Yorumlar</h2><div class="empty">Yorumlar yükleniyor…</div>`;
    let page;
    try { page = await O.apiGet(base); }
    catch { if (el.isConnected) el.innerHTML = `<h2>Yorumlar</h2><div class="empty">Yorumlar yüklenemedi. <button class="btn small-btn" data-act="retry">Tekrar dene</button></div>`;
      el.onclick = (e) => { if (e.target.closest("[data-act=retry]")) mountComments(el, target); };
      return; }
    if (!el.isConnected) return;

    const list = new Map();          // id -> yorum
    let total = page.total || 0, more = page.more, loadingMore = false;
    const add = (items) => items.forEach((c) => list.set(c.id, c));
    add(page.comments);

    const one = (c) => `
      <div class="cmt ${c.deleted ? "deleted" : ""}" data-id="${c.id}">
        <div class="cmt-head">
          ${c.deleted ? `<span class="muted">Silinmiş yorum</span>` : `<b>${esc(c.user)}</b>${roleBadge(c.role)}`}
          <time>${O.ago(Date.parse(c.createdAt))}${c.editedAt ? " · düzenlendi" : ""}</time>
        </div>
        ${bodyHTML(c)}
        ${c.deleted ? "" : `<div class="cmt-actions">
          ${me ? `<button data-act="reply">Yanıtla</button>` : ""}
          ${c.mine ? `<button data-act="edit">Düzenle</button>` : ""}
          ${c.mine || (me && me.role === "admin") ? `<button data-act="delete">Sil</button>` : ""}
          ${me && !c.mine ? `<button data-act="report">Şikâyet et</button>` : ""}
        </div>`}
      </div>`;
    const thread = (c) => `<div class="cmt-thread" data-thread="${c.id}">${one(c)}<div class="cmt-replies">${
      [...list.values()].filter((r) => r.parentId === c.id).sort((x, y) => x.id - y.id).map(one).join("")}</div></div>`;
    const rootsOf = (items) => items.filter((c) => !c.parentId).sort((x, y) => y.id - x.id);

    el.innerHTML = `
      <h2>Yorumlar <span class="count"></span></h2>
      ${me ? formHTML("Ne düşünüyorsun?") : `<div class="cmt-login"><span>Yorum yapmak için giriş yap.</span><button class="btn small-btn" data-act="login">Giriş yap / Kayıt ol</button></div>`}
      <div class="cmt-list"></div>
      <div class="cmt-more"></div>`;
    const listEl = el.querySelector(".cmt-list"), moreEl = el.querySelector(".cmt-more"), countEl = el.querySelector(".count");
    const sync = () => {
      countEl.textContent = total;
      if (!listEl.querySelector(".cmt-thread")) listEl.innerHTML = `<div class="empty">İlk yorumu sen yaz!</div>`;
      else listEl.querySelector(":scope > .empty")?.remove();
      moreEl.innerHTML = more ? `<button class="btn small-btn" data-act="more">Daha eski yorumlar</button>` : "";
    };
    listEl.innerHTML = rootsOf(page.comments).map(thread).join("");
    sync();

    // Tek yorumun kutusunu yerinde yeniden çiz (yanıtları ve diğer formlar yerinde kalır)
    const redraw = (c) => {
      const box = listEl.querySelector(`.cmt[data-id="${c.id}"]`);
      if (box) box.outerHTML = one(c);
    };
    const send = async (form, parentId) => {
      const body = form.body.value.trim();
      if (!body) return;
      const btn = form.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        const c = await O.apiPost("/api/comments", { series: target.series, chapter: target.chapter ?? null, parentId: parentId || null, body, spoiler: form.spoiler.checked });
        list.set(c.id, c);
        total++;
        if (c.parentId) {
          listEl.querySelector(`[data-thread="${c.parentId}"] .cmt-replies`)?.insertAdjacentHTML("beforeend", one(c));
          if (form.classList.contains("inline")) form.remove();
        } else {
          listEl.insertAdjacentHTML("afterbegin", thread(c));
          form.reset();
        }
        sync();
      } catch (ex) { toast(ex.message, true); }
      finally { btn.disabled = false; }
    };
    const top = el.querySelector(":scope > form.cmt-form");
    if (top) top.onsubmit = (e) => { e.preventDefault(); send(top); };

    el.onclick = async (e) => {
      const sp = e.target.closest(".spoiler-tag");
      if (sp) { sp.closest(".spoiler").classList.add("open"); sp.setAttribute("aria-expanded", "true"); return; }
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      const act = b.dataset.act;
      if (act === "login") return openAuth("login");
      if (act === "more") {
        if (loadingMore) return;
        loadingMore = true; b.disabled = true;
        const last = rootsOf([...list.values()]).at(-1);
        try {
          const p = await O.apiGet(`${base}&before=${last ? last.id : 0}`);
          add(p.comments);
          more = p.more;
          listEl.insertAdjacentHTML("beforeend", rootsOf(p.comments).map(thread).join(""));
          sync();
        } catch (ex) { toast(ex.message, true); b.disabled = false; }
        finally { loadingMore = false; }
        return;
      }
      const box = b.closest(".cmt");
      if (!box) return;
      const id = Number(box.dataset.id), c = list.get(id);
      if (!c) return;
      if (act === "reply") {
        const th = box.closest(".cmt-thread"), rootId = Number(th.dataset.thread);
        const open = th.querySelector(":scope > form.cmt-form.inline");
        if (open) { open.body.focus(); return; }
        th.querySelector(":scope > .cmt-replies").insertAdjacentHTML("afterend", formHTML(`${c.user} kullanıcısına yanıt…`, true));
        const f = th.querySelector(":scope > form.cmt-form.inline");
        f.body.focus();
        f.onsubmit = (ev) => { ev.preventDefault(); send(f, rootId); };
        f.querySelector("[data-act=cancel]").onclick = () => f.remove();
      } else if (act === "edit") {
        // Düzenleyici zaten açıksa yeniden açma
        if (box.querySelector("form.cmt-form")) { box.querySelector("form.cmt-form").body.focus(); return; }
        const bodyEl = box.querySelector(".cmt-body");
        if (!bodyEl) return;
        bodyEl.outerHTML = formHTML("", true, c.body, c.spoiler);
        const f = box.querySelector("form");
        f.body.focus();
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          const btn = f.querySelector("button[type=submit]");
          btn.disabled = true;
          try {
            const upd = await O.apiCall("PUT", `/api/comments/${id}`, { body: f.body.value, spoiler: f.spoiler.checked });
            Object.assign(c, { body: upd.body, spoiler: upd.spoiler, editedAt: upd.editedAt });
            redraw(c);
          } catch (ex) { toast(ex.message, true); btn.disabled = false; }
        };
        f.querySelector("[data-act=cancel]").onclick = () => redraw(c);
      } else if (act === "delete") {
        if (!confirm("Bu yorum silinsin mi?")) return;
        try {
          await O.apiCall("DELETE", `/api/comments/${id}`);
          Object.assign(c, { deleted: true, body: "", user: null, role: null });
          total = Math.max(0, total - 1);
          redraw(c);
          sync();
        } catch (ex) { toast(ex.message, true); }
      } else if (act === "report") {
        const reason = prompt("Şikâyet sebebi (isteğe bağlı):", "");
        if (reason === null) return;
        try { await O.apiPost(`/api/comments/${id}/report`, { reason }); toast("Şikâyetin yöneticilere iletildi."); }
        catch (ex) { toast(ex.message, true); }
      }
    };
  }

  // Spoiler: metin bulanık; üstündeki gerçek düğme (Enter/Boşluk ile de) açar
  const bodyHTML = (c) => (c.deleted ? "" : c.spoiler
    ? `<div class="cmt-body spoiler"><button type="button" class="spoiler-tag" aria-expanded="false">Spoiler – görmek için tıkla</button><div>${fmtBody(c.body)}</div></div>`
    : `<div class="cmt-body">${fmtBody(c.body)}</div>`);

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
    if (!el.isConnected) return;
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
        // Yanıt geldiğinde başka seriye geçilmişse yalnız bu serinin verisini güncelle, ekrana dokunma
        if (!el.isConnected) return;
        const row = el.closest(".rating-row");
        const big = row && row.querySelector(".big-rating");
        const html = `${O.star}<b>${r.rating.toFixed(1)}</b><span>/ 5 · ${r.ratingCount} oy</span>`;
        if (big) big.innerHTML = html;
        else if (row) row.insertAdjacentHTML("afterbegin", `<div class="big-rating">${html}</div>`);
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
