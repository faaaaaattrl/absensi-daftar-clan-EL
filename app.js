(() => {
  const cfg = window.CLAN_EL_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const authView = $("#auth-view"), appView = $("#app-view");
  let supabase, currentUser, profile, settings, membersCache = [], attendanceCache = [];
  const roleRank = {Member:0, Admin:1, "Co-owner":2, Owner:3};
  // Supabase Auth natively accepts email/phone. We map a validated username
  // to a reserved, non-deliverable internal email address. Never use a real
  // email or expose service_role in the browser.
  const usernameEmail = (value) => {
    const username = String(value || "").trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new Error("Username harus 3–24 karakter, hanya huruf, angka, dan underscore.");
    return `${username}@login.clanel.invalid`;
  };
  const isAdmin = () => roleRank[profile?.role] >= 1;
  const fmtDate = (v) => v ? new Date(v+"T00:00:00+07:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"}) : "—";
  const fmtTime = (v) => v ? new Date(v).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jakarta"}) : "—";
  function message(el, text, error=false){el.textContent=text;el.classList.remove("hidden","error");if(error)el.classList.add("error");}
  function toast(text){const el=$("#global-message");el.textContent=text;el.classList.remove("hidden");setTimeout(()=>el.classList.add("hidden"),3500);}
  function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
  function csvDownload(rows,name){if(!rows.length){toast("Belum ada data untuk diekspor.");return;}const cols=Object.keys(rows[0]);const csv=[cols.join(","),...rows.map(r=>cols.map(k=>'"'+String(r[k]??"").replace(/"/g,'""')+'"').join(","))].join("\r\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));a.download=name;a.click();URL.revokeObjectURL(a.href);}
  function setAuthTab(tab){$$("[data-auth-tab]").forEach(b=>b.classList.toggle("active",b.dataset.authTab===tab));$("#login-form").classList.toggle("hidden",tab!=="login");$("#signup-form").classList.toggle("hidden",tab!=="signup");$("#auth-message").classList.add("hidden");}
  $$("[data-auth-tab]").forEach(b=>b.addEventListener("click",()=>setAuthTab(b.dataset.authTab)));
  function setPage(page){$$(".page").forEach(p=>p.classList.toggle("hidden",p.id!=="page-"+page));$$(".nav-tab").forEach(b=>b.classList.toggle("active",b.dataset.page===page));}
  $$(".nav-tab").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));
  async function loadProfile(){const {data,error}=await supabase.from("profiles").select("id,username,display_name,member_code,role").eq("id",currentUser.id).single();if(error)throw error;profile=data;}
  async function boot(){
    if(!cfg.supabaseUrl || cfg.supabaseUrl.includes("YOUR_") || !cfg.supabaseAnonKey || cfg.supabaseAnonKey.includes("YOUR_")){authView.classList.remove("hidden");message($("#auth-message"),"Konfigurasi Supabase belum tersedia. Pastikan GitHub Actions Secrets SUPABASE_URL dan SUPABASE_ANON_KEY sudah diisi, lalu jalankan deployment.",true);return;}
    supabase=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    const {data:{session}}=await supabase.auth.getSession();
    if(session){currentUser=session.user;await showApp();}
    supabase.auth.onAuthStateChange(async(_event,session)=>{if(session){currentUser=session.user;try{await showApp()}catch(e){toast(e.message)}}else{currentUser=null;profile=null;appView.classList.add("hidden");authView.classList.remove("hidden");$("#user-chip").classList.add("hidden");}});
  }
  async function showApp(){
    authView.classList.add("hidden");appView.classList.remove("hidden");
    await loadProfile();
    $("#user-chip").textContent=(profile.username || currentUser.user_metadata?.username || profile.display_name)+" · "+profile.role;$("#user-chip").classList.remove("hidden");
    $("#welcome-title").textContent="Halo, "+profile.display_name;
    $("#welcome-subtitle").textContent=profile.member_code+" · "+profile.role;
    $$(".admin-only").forEach(el=>el.classList.toggle("hidden",!isAdmin()));
    $("#today-label").textContent=new Date().toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Jakarta"});
    await Promise.all([loadSettings(),loadMyAttendance()]);
    await renderStats();
    setPage("attendance");
  }
  $("#login-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const btn=e.currentTarget.querySelector("button");btn.disabled=true;try{const email=usernameEmail(f.get("username"));const {error}=await supabase.auth.signInWithPassword({email,password:f.get("password")});if(error)throw new Error("Username atau password salah.");}catch(err){message($("#auth-message"),err.message,true)}finally{btn.disabled=false;}});
  $("#signup-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const btn=e.currentTarget.querySelector("button");btn.disabled=true;try{const username=String(f.get("username")||"").trim().toLowerCase();const email=usernameEmail(username);const {data,error}=await supabase.auth.signUp({email,password:f.get("password"),options:{data:{username,display_name:f.get("display_name").trim(),member_code:f.get("member_code").trim()}}});if(error)throw error;if(data.session){currentUser=data.user;await showApp();}else message($("#auth-message"),"Pendaftaran diterima. Jika konfirmasi email masih aktif di Supabase, matikan Confirm email agar akun username tanpa email bisa langsung digunakan.");}catch(err){message($("#auth-message"),err.message,true)}finally{btn.disabled=false;}});
  $("#logout-btn").addEventListener("click",async()=>{await supabase.auth.signOut();});
  async function loadSettings(){const {data,error}=await supabase.from("app_settings").select("*").eq("id",1).single();if(error)throw error;settings=data;$("#settings-form").elements.in_time.value=data.attendance_in_deadline?.slice(0,5)||"23:59";$("#settings-form").elements.out_time.value=data.attendance_out_deadline?.slice(0,5)||"23:59";}
  async function loadMyAttendance(){const {data,error}=await supabase.from("attendance").select("id,work_date,check_in,check_out").eq("user_id",currentUser.id).order("work_date",{ascending:false}).limit(120);if(error)throw error;attendanceCache=data||[];renderMyHistory();const today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"});const row=attendanceCache.find(x=>x.work_date===today);$("#attendance-status").textContent=row?`Masuk: ${fmtTime(row.check_in)} · Pulang: ${fmtTime(row.check_out)}`:"Belum ada absensi hari ini.";$("#checkin-btn").disabled=!!row?.check_in;$("#checkout-btn").disabled=!row?.check_in||!!row?.check_out;}
  async function renderStats(){const total=attendanceCache.length;const today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"});const checked=attendanceCache.some(x=>x.work_date===today&&x.check_in);$("#stats").innerHTML=`<div class="stat"><span>ABSENSI TERCATAT</span><strong>${total}</strong></div><div class="stat"><span>STATUS HARI INI</span><strong>${checked?"Hadir":"Belum"}</strong></div><div class="stat"><span>ROLE AKUN</span><strong>${escapeHtml(profile.role)}</strong></div>`;}
  function renderMyHistory(){const rows=attendanceCache.map(x=>({Tanggal:fmtDate(x.work_date),Masuk:fmtTime(x.check_in),Pulang:fmtTime(x.check_out),Status:x.check_out?"Selesai":x.check_in?"Masuk":"—"}));$("#my-history").innerHTML=table(rows);}
  function table(rows){if(!rows.length)return '<p class="muted">Belum ada data.</p>';const keys=Object.keys(rows[0]);return `<table><thead><tr>${keys.map(k=>`<th>${escapeHtml(k)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${keys.map(k=>`<td>${escapeHtml(r[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;}
  async function rpcAttendance(action){const b=action==="in"?$("#checkin-btn"):$("#checkout-btn");b.disabled=true;try{const {error}=await supabase.rpc("record_attendance",{p_action:action});if(error)throw error;toast(action==="in"?"Absen masuk berhasil.":"Absen pulang berhasil.");await loadMyAttendance();await renderStats();}catch(e){toast(e.message);b.disabled=false;}}
  $("#checkin-btn").addEventListener("click",()=>rpcAttendance("in"));$("#checkout-btn").addEventListener("click",()=>rpcAttendance("out"));
  $("#my-csv").addEventListener("click",()=>csvDownload(attendanceCache.map(x=>({tanggal:x.work_date,check_in:x.check_in,check_out:x.check_out})),"clan-el-riwayat-saya.csv"));
  async function loadMembers(){const {data,error}=await supabase.from("profiles").select("id,display_name,member_code,role,created_at").order("display_name");if(error)throw error;membersCache=data||[];renderMembers();}
  function renderMembers(){const q=($("#member-search").value||"").toLowerCase();const rows=membersCache.filter(m=>(m.display_name+" "+m.member_code+" "+m.role).toLowerCase().includes(q));$("#members-table").innerHTML=rows.length?`<table><thead><tr><th>Nama</th><th>Kode</th><th>Role</th><th>Aksi role</th></tr></thead><tbody>${rows.map(m=>`<tr><td>${escapeHtml(m.display_name)}</td><td>${escapeHtml(m.member_code)}</td><td><span class="role">${escapeHtml(m.role)}</span></td><td>${canManage(m)?`<select class="role-select" data-member="${m.id}"><option value="">Ubah role…</option>${allowedRoles().map(r=>`<option value="${r}" ${r===m.role?"selected":""}>${r}</option>`).join("")}</select>`:"—"}</td></tr>`).join("")}</tbody></table>`:'<p class="muted">Anggota tidak ditemukan.</p>';$$("[data-member]").forEach(sel=>sel.addEventListener("change",async()=>{if(!sel.value)return;try{const {error}=await supabase.rpc("set_member_role",{p_target:sel.dataset.member,p_role:sel.value});if(error)throw error;toast("Role anggota diperbarui.");await loadMembers();}catch(e){toast(e.message);await loadMembers();}}));}
  function allowedRoles(){return profile.role==="Owner"?["Co-owner","Admin","Member"]:profile.role==="Co-owner"?["Admin","Member"]:profile.role==="Admin"?["Member"]:[];}
  function canManage(m){if(m.id===currentUser.id||m.role==="Owner")return false;if(profile.role==="Owner")return true;if(profile.role==="Co-owner")return ["Admin","Member"].includes(m.role);if(profile.role==="Admin")return m.role==="Member";return false;}
  $("#member-search").addEventListener("input",renderMembers);
  async function loadAllRecords(){const {data,error}=await supabase.from("attendance").select("work_date,check_in,check_out,user_id").order("work_date",{ascending:false}).limit(2000);if(error)throw error;const ids=[...new Set((data||[]).map(x=>x.user_id))];const map=new Map(membersCache.map(m=>[m.id,m]));const rows=(data||[]).map(x=>({Tanggal:fmtDate(x.work_date),Anggota:map.get(x.user_id)?.display_name||x.user_id,Kode:map.get(x.user_id)?.member_code||"",Masuk:fmtTime(x.check_in),Pulang:fmtTime(x.check_out)}));$("#records-table").innerHTML=table(rows);$("#all-csv").onclick=()=>csvDownload(rows.map(x=>({tanggal:x.Tanggal,anggota:x.Anggota,kode:x.Kode,masuk:x.Masuk,pulang:x.Pulang})),"clan-el-rekap-absensi.csv");}
  $("#settings-form").addEventListener("submit",async e=>{e.preventDefault();try{const f=new FormData(e.currentTarget);const {error}=await supabase.rpc("update_attendance_settings",{p_in:f.get("in_time"),p_out:f.get("out_time")});if(error)throw error;await loadSettings();message($("#settings-message"),"Pengaturan berhasil disimpan.");}catch(err){message($("#settings-message"),err.message,true);}});
  $$(".nav-tab").forEach(b=>b.addEventListener("click",async()=>{try{if(b.dataset.page==="members"){await loadMembers()}if(b.dataset.page==="records"){await loadMembers();await loadAllRecords()}if(b.dataset.page==="settings"){await loadSettings()}}catch(e){toast(e.message)}}));
  boot().catch(e=>{authView.classList.remove("hidden");message($("#auth-message"),e.message,true);});
})();