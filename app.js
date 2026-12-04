
(() => {
  const cfg = window.CLAN_EL_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  const authView = $("#auth-view");
  const appView = $("#app-view");

  let supabase, currentUser, profile, settings;
  let authReady = false;
  let sessionUserId = null;
  let membersCache = [];
  let attendanceCache = [];
  let toastTimer = null;

  // Tambahkan menu Akun tanpa perlu mengubah index.html.
  const navTabs = $(".nav-tabs");
  if (navTabs && ! $('[data-page="account"]')) {
    const accountTab = document.createElement("button");
    accountTab.className = "nav-tab";
    accountTab.dataset.page = "account";
    accountTab.textContent = "Akun";
    navTabs.appendChild(accountTab);
  }

  if (appView && !$("#page-account")) {
    const accountPage = document.createElement("section");
    accountPage.id = "page-account";
    accountPage.className = "page hidden";
    accountPage.innerHTML = `
      <article class="panel settings-panel">
        <div class="eyebrow">ACCOUNT SECURITY</div>
        <h2>Pengaturan akun</h2>
        <p class="muted">
          Ubah password akun Clan EL kamu di sini.
        </p>

        <form id="account-password-form" class="settings-form">
          <label>
            Password baru
            <input
              name="password"
              type="password"
              required
              minlength="8"
              autocomplete="new-password"
            >
          </label>

          <label>
            Ulangi password baru
            <input
              name="confirm_password"
              type="password"
              required
              minlength="8"
              autocomplete="new-password"
            >
          </label>

          <button class="primary" type="submit">
            Simpan password
          </button>
        </form>

        <div id="account-message" class="notice hidden" role="status"></div>
      </article>
    `;
    appView.appendChild(accountPage);
  }

  // Indikator loading untuk tombol.
  function setButtonLoading(button, loading, label = "Memproses…") {
    if (!button) return;

    if (loading) {
      if (!button.dataset.originalText) {
        button.dataset.originalText = button.innerHTML;
      }

      button.disabled = true;
      button.innerHTML = `
        <span class="button-spinner"
          style="
            display:inline-block;
            width:14px;
            height:14px;
            margin-right:8px;
            border:2px solid currentColor;
            border-right-color:transparent;
            border-radius:50%;
            vertical-align:-2px;
            animation:clanSpin .7s linear infinite;
          ">
        </span>
        ${label}
      `;
    } else {
      button.disabled = false;

      if (button.dataset.originalText) {
        button.innerHTML = button.dataset.originalText;
        delete button.dataset.originalText;
      }
    }
  }

  if (!$("#clan-loading-style")) {
    const style = document.createElement("style");
    style.id = "clan-loading-style";
    style.textContent = `
      @keyframes clanSpin {
        to { transform: rotate(360deg); }
      }
    `;
    document.head.appendChild(style);
  }

  function normalizeRole(value) {
    const role = String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-");

    if (role === "coowner") return "co-owner";
    return role;
  }

  const roleRank = {
    member: 0,
    admin: 1,
    "co-owner": 2,
    owner: 3
  };

  const isAdmin = () =>
    (roleRank[normalizeRole(profile?.role)] ?? -1) >= 1;

  const jakartaDate = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());

  const fmtDate = (v) =>
    v
      ? new Date(v + "T00:00:00+07:00").toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Jakarta"
        })
      : "—";

  const fmtTime = (v) =>
    v
      ? new Date(v).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Jakarta"
        })
      : "—";

  function message(el, text, error = false) {
    if (!el) return;

    el.textContent = text;
    el.classList.remove("hidden", "error");

    if (error) el.classList.add("error");
  }

  function toast(text) {
    const el = $("#global-message");
    if (!el) return;

    el.textContent = String(text || "Terjadi kesalahan.");
    el.classList.remove("hidden");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(
      () => el.classList.add("hidden"),
      3500
    );
  }

  function requireClient() {
    if (!authReady || !supabase?.auth) {
      throw new Error(
        "Koneksi Supabase belum siap. Muat ulang halaman atau periksa konfigurasi deployment."
      );
    }
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function csvDownload(rows, name) {
    if (!rows.length) {
      toast("Belum ada data untuk diekspor.");
      return;
    }

    const cols = Object.keys(rows[0]);
    const csv = [
      cols.join(","),
      ...rows.map(r =>
        cols.map(k =>
          '"' + String(r[k] ?? "").replace(/"/g, '""') + '"'
        ).join(",")
      )
    ].join("\r\n");

    const a = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob(["\ufeff" + csv], {
        type: "text/csv;charset=utf-8"
      })
    );

    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setAuthTab(tab) {
    $$("[data-auth-tab]").forEach(b =>
      b.classList.toggle("active", b.dataset.authTab === tab)
    );

    $("#login-form").classList.toggle("hidden", tab !== "login");
    $("#signup-form").classList.toggle("hidden", tab !== "signup");
    $("#forgot-form").classList.add("hidden");
    $("#auth-message").classList.add("hidden");
  }

  function showRecovery() {
    authView.classList.add("hidden");
    appView.classList.add("hidden");
    $("#recovery-view").classList.remove("hidden");
  }

  function hideRecovery() {
    $("#recovery-view").classList.add("hidden");
    authView.classList.remove("hidden");
    setAuthTab("login");
  }

  $$("[data-auth-tab]").forEach(b =>
    b.addEventListener("click", () =>
      setAuthTab(b.dataset.authTab)
    )
  );

  $("#show-forgot").addEventListener("click", () => {
    $("#login-form").classList.add("hidden");
    $("#signup-form").classList.add("hidden");
    $("#forgot-form").classList.remove("hidden");
    $("#auth-message").classList.add("hidden");
  });

  $("#back-to-login").addEventListener("click", () =>
    setAuthTab("login")
  );

  function setPage(page) {
    $$(".page").forEach(p =>
      p.classList.toggle("hidden", p.id !== "page-" + page)
    );

    $$(".nav-tab").forEach(b =>
      b.classList.toggle("active", b.dataset.page === page)
    );
  }

  $$(".nav-tab").forEach(b =>
    b.addEventListener("click", () =>
      setPage(b.dataset.page)
    )
  );

  async function loadProfile() {
    const { data, error } = await supabase
      .from("profiles")
      .select("id,display_name,member_code,role")
      .eq("id", currentUser.id)
      .single();

    if (error) throw error;
    profile = data;
  }

  async function boot() {
    const authButtons = [
      $("#login-form button[type=submit]"),
      $("#signup-form button[type=submit]")
    ].filter(Boolean);

    authButtons.forEach(b => b.disabled = true);

    if (
      !cfg.supabaseUrl ||
      cfg.supabaseUrl.includes("YOUR_") ||
      !cfg.supabaseAnonKey ||
      cfg.supabaseAnonKey.includes("YOUR_")
    ) {
      authView.classList.remove("hidden");
      message(
        $("#auth-message"),
        "Konfigurasi Supabase belum tersedia. Periksa GitHub Actions Secrets SUPABASE_URL dan SUPABASE_ANON_KEY, lalu jalankan deployment ulang.",
        true
      );
      return;
    }

    if (
      !window.supabase ||
      typeof window.supabase.createClient !== "function"
    ) {
      authView.classList.remove("hidden");
      message(
        $("#auth-message"),
        "Library Supabase gagal dimuat. Periksa koneksi internet atau pemblokir konten, lalu muat ulang halaman.",
        true
      );
      return;
    }

    supabase = window.supabase.createClient(
      cfg.supabaseUrl,
      cfg.supabaseAnonKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      }
    );

    authReady = true;
    authButtons.forEach(b => b.disabled = false);

    supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        showRecovery();
        return;
      }

      Promise.resolve()
        .then(() => handleSession(session))
        .catch(e => showAuthError(e));
    });

    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;

    if (
      new URLSearchParams(window.location.search).has("reset") ||
      window.location.hash.includes("type=recovery")
    ) {
      showRecovery();
    } else {
      await handleSession(data?.session || null);
    }
  }

  async function handleSession(session) {
    if (session?.user) {
      if (
        sessionUserId === session.user.id &&
        !appView.classList.contains("hidden")
      ) return;

      sessionUserId = session.user.id;
      currentUser = session.user;

      try {
        await showApp();
      } catch (e) {
        sessionUserId = null;
        currentUser = null;
        profile = null;
        appView.classList.add("hidden");
        authView.classList.remove("hidden");
        showAuthError(e);
      }
    } else {
      sessionUserId = null;
      currentUser = null;
      profile = null;

      appView.classList.add("hidden");
      authView.classList.remove("hidden");
      $("#user-chip").classList.add("hidden");
    }
  }

  function showAuthError(error) {
    message(
      $("#auth-message"),
      error?.message || "Gagal memuat aplikasi. Coba muat ulang halaman.",
      true
    );
  }

  async function showApp() {
    await loadProfile();

    $("#user-chip").textContent =
      profile.display_name + " · " + profile.role;

    $("#user-chip").classList.remove("hidden");
    $("#welcome-title").textContent =
      "Halo, " + profile.display_name;

    $("#welcome-subtitle").textContent =
      profile.member_code + " · " + profile.role;

    $$(".admin-only").forEach(el =>
      el.classList.toggle("hidden", !isAdmin())
    );

    $("#today-label").textContent =
      new Date().toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta"
      });

    await Promise.all([
      loadSettings(),
      loadMyAttendance()
    ]);

    await renderStats();
    setPage("attendance");

    authView.classList.add("hidden");
    appView.classList.remove("hidden");
  }

  // Login.
  $("#login-form").addEventListener("submit", async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const f = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');

    setButtonLoading(btn, true, "Memeriksa akun…");

    try {
      requireClient();

      const { error } = await supabase.auth.signInWithPassword({
        email: f.get("email"),
        password: f.get("password")
      });

      if (error) throw error;
    } catch (err) {
      message($("#auth-message"), err.message, true);
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Daftar akun.
  $("#signup-form").addEventListener("submit", async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const f = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');

    setButtonLoading(btn, true, "Membuat akun…");

    try {
      requireClient();

      const { data, error } = await supabase.auth.signUp({
        email: f.get("email"),
        password: f.get("password"),
        options: {
          data: {
            display_name: String(f.get("display_name") || "").trim()
          }
        }
      });

      if (error) throw error;

      if (data.session) {
        message(
          $("#auth-message"),
          "Pendaftaran berhasil. Menyiapkan akun…"
        );
      } else {
        message(
          $("#auth-message"),
          "Pendaftaran berhasil. Periksa email untuk konfirmasi sebelum login."
        );
      }
    } catch (err) {
      message($("#auth-message"), err.message, true);
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Lupa password.
  $("#forgot-form").addEventListener("submit", async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const f = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');

    setButtonLoading(btn, true, "Mengirim tautan…");

    try {
      requireClient();

      const redirectTo =
        window.location.origin +
        window.location.pathname +
        "?reset=1";

      const { error } = await supabase.auth.resetPasswordForEmail(
        String(f.get("email")).trim(),
        { redirectTo }
      );

      if (error) throw error;

      message(
        $("#auth-message"),
        "Jika email terdaftar, tautan pemulihan akan dikirim. Periksa inbox dan folder spam."
      );
    } catch (err) {
      message($("#auth-message"), err.message, true);
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Simpan password dari tautan pemulihan.
  $("#recovery-form").addEventListener("submit", async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const f = new FormData(form);
    const password = String(f.get("password") || "");

    if (password !== String(f.get("confirm_password") || "")) {
      message(
        $("#recovery-message"),
        "Konfirmasi password tidak sama.",
        true
      );
      return;
    }

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, "Menyimpan password…");

    try {
      requireClient();

      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      message(
        $("#recovery-message"),
        "Password berhasil diperbarui. Silakan masuk kembali dengan password baru."
      );

      await supabase.auth.signOut();

      window.history.replaceState(
        {},
        document.title,
        window.location.pathname
      );

      setTimeout(hideRecovery, 1200);
    } catch (err) {
      message($("#recovery-message"), err.message, true);
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Ganti password dari menu Akun.
  $("#account-password-form").addEventListener("submit", async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const f = new FormData(form);
    const password = String(f.get("password") || "");
    const confirmation = String(f.get("confirm_password") || "");
    const btn = form.querySelector('button[type="submit"]');

    if (password.length < 8) {
      message(
        $("#account-message"),
        "Password minimal 8 karakter.",
        true
      );
      return;
    }

    if (password !== confirmation) {
      message(
        $("#account-message"),
        "Konfirmasi password tidak sama.",
        true
      );
      return;
    }

    setButtonLoading(btn, true, "Memperbarui password…");

    try {
      requireClient();

      const { error } = await supabase.auth.updateUser({
        password
      });

      if (error) throw error;

      form.reset();

      message(
        $("#account-message"),
        "Password berhasil diperbarui."
      );
    } catch (err) {
      message($("#account-message"), err.message, true);
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Logout.
  $("#logout-btn").addEventListener("click", async () => {
    try {
      requireClient();

      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (e) {
      toast(e.message);
    }
  });

  async function loadSettings() {
    const { data, error } = await supabase
      .from("app_settings")
      .select("*")
      .eq("id", 1)
      .single();

    if (error) throw error;

    settings = data;

    $("#settings-form").elements.in_time.value =
      data.attendance_in_deadline?.slice(0, 5) || "23:59";

    $("#settings-form").elements.out_time.value =
      data.attendance_out_deadline?.slice(0, 5) || "23:59";
  }

  async function loadMyAttendance() {
    const { data, error } = await supabase
      .from("attendance")
      .select("id,work_date,check_in,check_out")
      .eq("user_id", currentUser.id)
      .order("work_date", { ascending: false })
      .limit(120);

    if (error) throw error;

    attendanceCache = data || [];
    renderMyHistory();

    const today = jakartaDate();
    const row = attendanceCache.find(
      x => x.work_date === today
    );

    $("#attendance-status").textContent = row
      ? `Masuk: ${fmtTime(row.check_in)} · Pulang: ${fmtTime(row.check_out)}`
      : "Belum ada absensi hari ini.";

    $("#checkin-btn").disabled = !!row?.check_in;
    $("#checkout-btn").disabled =
      !row?.check_in || !!row?.check_out;
  }

  async function renderStats() {
    const total = attendanceCache.length;
    const today = jakartaDate();

    const checked = attendanceCache.some(
      x => x.work_date === today && x.check_in
    );

    $("#stats").innerHTML = `
      <div class="stat">
        <span>ABSENSI TERCATAT</span>
        <strong>${total}</strong>
      </div>
      <div class="stat">
        <span>STATUS HARI INI</span>
        <strong>${checked ? "Hadir" : "Belum"}</strong>
      </div>
      <div class="stat">
        <span>ROLE AKUN</span>
        <strong>${escapeHtml(profile.role)}</strong>
      </div>
    `;
  }

  function renderMyHistory() {
    const rows = attendanceCache.map(x => ({
      Tanggal: fmtDate(x.work_date),
      Masuk: fmtTime(x.check_in),
      Pulang: fmtTime(x.check_out),
      Status: x.check_out
        ? "Selesai"
        : x.check_in
          ? "Masuk"
          : "—"
    }));

    $("#my-history").innerHTML = table(rows);
  }

  function table(rows) {
    if (!rows.length) {
      return '<p class="muted">Belum ada data.</p>';
    }

    const keys = Object.keys(rows[0]);

    return `
      <table>
        <thead>
          <tr>
            ${keys.map(k =>
              `<th>${escapeHtml(k)}</th>`
            ).join("")}
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              ${keys.map(k =>
                `<td>${escapeHtml(r[k])}</td>`
              ).join("")}
            </tr>
          `).join("")}
        </tbody>
      </table>
    `;
  }

  async function rpcAttendance(action) {
    const b = action === "in"
      ? $("#checkin-btn")
      : $("#checkout-btn");

    b.disabled = true;

    try {
      const { error } = await supabase.rpc(
        "record_attendance",
        { p_action: action }
      );

      if (error) throw error;

      toast(
        action === "in"
          ? "Absen masuk berhasil."
          : "Absen pulang berhasil."
      );

      await loadMyAttendance();
      await renderStats();
    } catch (e) {
      toast(e.message);
      b.disabled = false;
    }
  }

  $("#checkin-btn").addEventListener("click", () =>
    rpcAttendance("in")
  );

  $("#checkout-btn").addEventListener("click", () =>
    rpcAttendance("out")
  );

  $("#my-csv").addEventListener("click", () =>
    csvDownload(
      attendanceCache.map(x => ({
        tanggal: x.work_date,
        check_in: x.check_in,
        check_out: x.check_out
      })),
      "clan-el-riwayat-saya.csv"
    )
  );

  async function loadMembers() {
    const { data, error } = await supabase
      .from("profiles")
      .select("id,display_name,member_code,role,created_at")
      .order("display_name");

    if (error) throw error;

    membersCache = data || [];
    renderMembers();
  }

  function renderMembers() {
    const q = ($("#member-search").value || "").toLowerCase();

    const rows = membersCache.filter(m =>
      (
        m.display_name +
        " " +
        m.member_code +
        " " +
        m.role
      ).toLowerCase().includes(q)
    );

    $("#members-table").innerHTML = rows.length
      ? `
        <table>
          <thead>
            <tr>
              <th>Nama</th>
              <th>Kode</th>
              <th>Role</th>
              <th>Kelola</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(m => `
              <tr>
                <td>${escapeHtml(m.display_name)}</td>
                <td>${escapeHtml(m.member_code)}</td>
                <td>
                  <span class="role">${escapeHtml(m.role)}</span>
                </td>
                <td>
                  ${
                    canManage(m)
                      ? `
                        <button
                          class="secondary compact"
                          type="button"
                          data-edit-member="${m.id}"
                        >
                          Edit data
                        </button>

                        <select
                          class="role-select"
                          data-member="${m.id}"
                        >
                          <option value="">Ubah role…</option>
                          ${allowedRoles().map(r =>
                            `<option value="${r}">${r}</option>`
                          ).join("")}
                        </select>
                      `
                      : "—"
                  }
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `
      : '<p class="muted">Anggota tidak ditemukan.</p>';

    $$("[data-edit-member]").forEach(btn =>
      btn.addEventListener("click", () =>
        startMemberEdit(btn.dataset.editMember)
      )
    );

    $$("[data-member]").forEach(sel =>
      sel.addEventListener("change", async () => {
        if (!sel.value) return;

        const target = membersCache.find(
          m => m.id === sel.dataset.member
        );

        if (!target || !canManage(target)) {
          toast("Akses tidak diizinkan.");
          return;
        }

        try {
          const { error } = await supabase.rpc(
            "set_member_role",
            {
              p_target: sel.dataset.member,
              p_role: sel.value
            }
          );

          if (error) throw error;

          toast("Role anggota diperbarui.");
          await loadMembers();
        } catch (e) {
          toast(e.message);
          await loadMembers();
        }
      })
    );
  }

  function startMemberEdit(id) {
    const m = membersCache.find(x => x.id === id);

    if (!m || !canManage(m)) {
      toast("Akses tidak diizinkan.");
      return;
    }

    const form = $("#member-edit-form");

    form.elements.member_id.value = m.id;
    form.elements.display_name.value = m.display_name;
    form.elements.member_code.value = m.member_code;

    $("#member-edit-title").textContent =
      "Edit " + m.display_name;

    $("#member-edit-message").classList.add("hidden");
    form.classList.remove("hidden");

    form.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }

  $("#cancel-member-edit").addEventListener("click", () =>
    $("#member-edit-form").classList.add("hidden")
  );

  $("#member-edit-form").addEventListener("submit", async e => {
    e.preventDefault();

    const f = e.currentTarget;
    const btn = f.querySelector('button[type="submit"]');

    setButtonLoading(btn, true, "Menyimpan…");

    try {
      const target = membersCache.find(
        m => m.id === f.elements.member_id.value
      );

      if (!target || !canManage(target)) {
        throw new Error("Akses tidak diizinkan.");
      }

      const { error } = await supabase.rpc(
        "update_member_profile",
        {
          p_target: target.id,
          p_display_name: f.elements.display_name.value.trim(),
          p_member_code: f.elements.member_code.value.trim()
        }
      );

      if (error) throw error;

      message(
        $("#member-edit-message"),
        "Data anggota berhasil diperbarui."
      );

      toast("Data anggota berhasil diperbarui.");
      f.classList.add("hidden");

      await loadMembers();

      if (target.id === currentUser.id) {
        await loadProfile();
        await showApp();
      }
    } catch (err) {
      message(
        $("#member-edit-message"),
        err.message,
        true
      );
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Role yang boleh diberikan oleh masing-masing tingkat akses.
  function allowedRoles() {
    const role = normalizeRole(profile?.role);

    if (role === "owner") {
      return ["Co-owner", "Admin", "Member"];
    }

    if (role === "co-owner") {
      return ["Admin", "Member"];
    }

    if (role === "admin") {
      return ["Member"];
    }

    return [];
  }

  // Pemeriksaan izin mengelola anggota.
  function canManage(m) {
    if (!m || !currentUser || !profile) return false;

    const actor = normalizeRole(profile.role);
    const target = normalizeRole(m.role);

    if (m.id === currentUser.id || target === "owner") {
      return false;
    }

    if (actor === "owner") {
      return true;
    }

    if (actor === "co-owner") {
      return ["admin", "member"].includes(target);
    }

    if (actor === "admin") {
      return target === "member";
    }

    return false;
  }

  $("#member-search").addEventListener("input", renderMembers);

  async function loadAllRecords() {
    const { data, error } = await supabase
      .from("attendance")
      .select("work_date,check_in,check_out,user_id")
      .order("work_date", { ascending: false })
      .limit(2000);

    if (error) throw error;

    const map = new Map(
      membersCache.map(m => [m.id, m])
    );

    const rows = (data || []).map(x => ({
      Tanggal: fmtDate(x.work_date),
      Anggota: map.get(x.user_id)?.display_name || x.user_id,
      Kode: map.get(x.user_id)?.member_code || "",
      Masuk: fmtTime(x.check_in),
      Pulang: fmtTime(x.check_out)
    }));

    $("#records-table").innerHTML = table(rows);

    $("#all-csv").onclick = () =>
      csvDownload(
        rows.map(x => ({
          tanggal: x.Tanggal,
          anggota: x.Anggota,
          kode: x.Kode,
          masuk: x.Masuk,
          pulang: x.Pulang
        })),
        "clan-el-rekap-absensi.csv"
      );
  }

  $("#settings-form").addEventListener("submit", async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');

    setButtonLoading(btn, true, "Menyimpan…");

    try {
      const f = new FormData(form);

      const { error } = await supabase.rpc(
        "update_attendance_settings",
        {
          p_in: f.get("in_time"),
          p_out: f.get("out_time")
        }
      );

      if (error) throw error;

      await loadSettings();

      message(
        $("#settings-message"),
        "Pengaturan berhasil disimpan."
      );
    } catch (err) {
      message(
        $("#settings-message"),
        err.message,
        true
      );
    } finally {
      setButtonLoading(btn, false);
    }
  });

  $$(".nav-tab").forEach(b =>
    b.addEventListener("click", async () => {
      try {
        if (b.dataset.page === "members") {
          await loadMembers();
        }

        if (b.dataset.page === "records") {
          await loadMembers();
          await loadAllRecords();
        }

        if (b.dataset.page === "settings") {
          await loadSettings();
        }
      } catch (e) {
        toast(e.message);
      }
    })
  );

  boot().catch(e => {
    authReady = false;

    [
      $("#login-form button[type=submit]"),
      $("#signup-form button[type=submit]")
    ]
      .filter(Boolean)
      .forEach(b => b.disabled = true);

    authView.classList.remove("hidden");
    showAuthError(e);
  });
})();
