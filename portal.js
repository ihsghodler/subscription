/* Tampilan portal klien.
   Mode demo (config.api kosong atau ?demo): data fiktif dari data/klien/*.json tanpa login.
   Mode produksi: login Google → Worker memeriksa email & peran → data klien diambil lewat Worker.
   Pembatasan akses dijaga Worker; tampilan di sini hanya menyesuaikan. */
(function () {
  'use strict';
  const rp = PH.rp, $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const persen = (x, d) => (x * 100).toLocaleString('id-ID', { maximumFractionDigits: d ?? 0 }) + '%';
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const blnLabel = s => { const [y, m] = s.split('-'); return BULAN[+m - 1] + ' ' + y; };
  const tglLabel = s => { const [y, m, d] = s.split('-'); return +d + ' ' + BULAN[+m - 1] + ' ' + y; };
  const IKON = { good: '✓', warning: '!', serious: '!', critical: '✕' };
  const LBL_STATUS = { good: 'Baik', warning: 'Perhatikan', serious: 'Serius', critical: 'Kritis' };
  const status = (st, label, ikon) => `<span class="status ${st}"><i aria-hidden="true">${ikon || IKON[st]}</i>${esc(label || LBL_STATUS[st])}</span>`;

  const CFG = window.PORTAL_CONFIG || {};
  const DEMO = !CFG.api || new URLSearchParams(location.search).has('demo');
  const API = (CFG.api || '').replace(/\/+$/, '');
  const KUNCI_SESI = 'portalSesi';
  // daftar: kode klien yang boleh dibuka; email: akun yang masuk (produksi)
  const S = { peran: 'admin', kode: null, tab: 'klien', goal: null, daftar: [], email: '', cache: {} };
  const TAB_KLIEN = [['ringkasan', 'Ringkasan'], ['goals', 'Goals & trajectory'], ['keuangan', 'Laba rugi & neraca'], ['portofolio', 'Portofolio & IPS'], ['asuransi', 'Asuransi']];

  class SesiHabis extends Error {}
  const sesi = () => { try { return JSON.parse(sessionStorage.getItem(KUNCI_SESI) || 'null'); } catch { return null; } };
  async function api(path, opt = {}) {
    const s = sesi();
    const r = await fetch(API + path, { ...opt, headers: { ...(opt.headers || {}), ...(s ? { Authorization: 'Bearer ' + s.token } : {}) }, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { sessionStorage.removeItem(KUNCI_SESI); throw new SesiHabis(j.galat || 'Sesi berakhir'); }
    if (!r.ok) throw Object.assign(new Error(j.galat || 'Gangguan server (' + r.status + ')'), { status: r.status, data: j });
    return j;
  }

  async function muat(kode) {
    if (!S.cache[kode]) {
      const k = DEMO ? await fetch('data/klien/' + kode + '.json', { cache: 'no-store' }).then(r => r.json())
                     : await api('/klien/' + encodeURIComponent(kode));
      S.cache[kode] = PH.hitungKlien(k);
    }
    return S.cache[kode];
  }

  // ---------- tooltip ----------
  const tip = $('#tip');
  function tampilTip(e, html) { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; tip.style.left = x + 'px'; tip.style.top = y + 'px'; }
  function sembunyiTip() { tip.hidden = true; }
  document.addEventListener('mouseover', e => { const t = e.target.closest('[data-tip]'); if (t) tampilTip(e, t.dataset.tip); });
  document.addEventListener('mousemove', e => { const t = e.target.closest('[data-tip]'); if (t) tampilTip(e, t.dataset.tip); });
  document.addEventListener('mouseout', e => { if (e.target.closest('[data-tip]')) sembunyiTip(); });

  // ---------- grafik garis (SVG buatan sendiri) ----------
  function tickRapi(maks, n) {
    n = n || 4; if (maks <= 0) return [0];
    const kasar = maks / n, p = Math.pow(10, Math.floor(Math.log10(kasar)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= kasar);
    const out = []; for (let v = 0; v <= maks + step * 0.001; v += step) out.push(v);
    if (out[out.length - 1] < maks) out.push(out[out.length - 1] + step);
    return out;
  }
  let idGrafik = 0;
  function grafikGaris(o) {
    const id = 'g' + (++idGrafik);
    const W = o.w || 760, Hh = o.h || 300, P = Object.assign({ l: 62, r: 110, t: 14, b: 30 }, o.pad || {});
    const semuaX = [], semuaY = [o.yMin ?? 0];
    (o.seri || []).forEach(s => s.titik.forEach(([x, y]) => { semuaX.push(x); semuaY.push(y); }));
    if (o.pita) o.pita.titik.forEach(([x, lo, hi]) => { semuaX.push(x); semuaY.push(lo, hi); });
    (o.penanda || []).forEach(m => { semuaX.push(m.x); semuaY.push(m.y); });
    const x0 = Math.min(...semuaX), x1 = Math.max(...semuaX);
    const yt = o.yTick || tickRapi(Math.max(...semuaY) * 1.04, 4);
    const y0 = o.yMin ?? 0, y1 = yt[yt.length - 1];
    const sx = x => P.l + (x - x0) / Math.max(1, x1 - x0) * (W - P.l - P.r);
    const sy = y => Hh - P.b - (y - y0) / (y1 - y0) * (Hh - P.t - P.b);
    let g = `<svg class="grafik" id="${id}" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(o.aria || 'Grafik')}">`;
    g += '<g class="grid">' + yt.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${sy(v)}" y2="${sy(v)}"/>`).join('') + '</g>';
    g += yt.map(v => `<text x="${P.l - 8}" y="${sy(v) + 4}" text-anchor="end">${esc(o.fmtY ? o.fmtY(v) : v)}</text>`).join('');
    g += `<line class="dasar" x1="${P.l}" x2="${W - P.r}" y1="${sy(y0)}" y2="${sy(y0)}"/>`;
    (o.xTick || []).forEach(x => { g += `<text x="${sx(x)}" y="${Hh - P.b + 18}" text-anchor="middle">${esc(o.fmtX(x))}</text>`; });
    (o.vGaris || []).forEach(v => { g += `<line x1="${sx(v.x)}" x2="${sx(v.x)}" y1="${P.t}" y2="${Hh - P.b}" stroke="var(--sumbu)" stroke-dasharray="3 3"/><text x="${sx(v.x) + 4}" y="${P.t + 10}">${esc(v.label)}</text>`; });
    if (o.pita) {
      const t = o.pita.titik;
      const d = t.map(([x, , hi], i) => (i ? 'L' : 'M') + sx(x) + ',' + sy(hi)).join('') + t.slice().reverse().map(([x, lo]) => 'L' + sx(x) + ',' + sy(lo)).join('') + 'Z';
      g += `<path d="${d}" fill="${o.pita.warna}" opacity=".9"/>`;
    }
    (o.seri || []).forEach(s => {
      const d = s.titik.map(([x, y], i) => (i ? 'L' : 'M') + sx(x) + ',' + sy(y)).join('');
      g += `<path d="${d}" fill="none" stroke="${s.warna}" stroke-width="${s.tebal || 2}" stroke-linejoin="round" stroke-linecap="round" ${s.putus ? 'stroke-dasharray="5 4"' : ''}/>`;
      if (s.titikTampil) s.titik.forEach(([x, y]) => { g += `<circle cx="${sx(x)}" cy="${sy(y)}" r="4" fill="${s.warna}" stroke="var(--kartu)" stroke-width="2"/>`; });
      if (s.labelLangsung !== false) { const [lx, ly] = s.titik[s.titik.length - 1]; g += `<text class="lbl-langsung" x="${sx(lx) + 8}" y="${sy(ly) + 4 + (s.geserLabel || 0)}">${esc(s.nama)}</text>`; }
    });
    (o.penanda || []).forEach(m => {
      const cx = sx(m.x), cy = sy(m.y);
      g += `<path d="M${cx},${cy - 7}L${cx + 7},${cy}L${cx},${cy + 7}L${cx - 7},${cy}Z" fill="var(--tinta)" stroke="var(--kartu)" stroke-width="2"/>`;
      g += `<text class="lbl-langsung" x="${cx + 11}" y="${cy + 4 + (m.geser || 0)}">${esc(m.label)}</text>`;
    });
    g += `<line class="silang" x1="0" x2="0" y1="${P.t}" y2="${Hh - P.b}" stroke="var(--tinta-3)" stroke-width="1" visibility="hidden"/>`;
    g += `<rect class="tangkap" x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${Hh - P.t - P.b}" fill="transparent"/>`;
    g += '</svg>';
    // hover: titik terdekat per seri
    setTimeout(() => {
      const svg = document.getElementById(id); if (!svg) return;
      const rect = svg.querySelector('.tangkap'), silang = svg.querySelector('.silang');
      const xs = [...new Set(semuaX)].sort((a, b) => a - b);
      rect.addEventListener('mousemove', e => {
        const b = svg.getBoundingClientRect(), vx = (e.clientX - b.left) / b.width * W;
        const xv = x0 + (vx - P.l) / (W - P.l - P.r) * (x1 - x0);
        const xn = xs.reduce((a, c) => Math.abs(c - xv) < Math.abs(a - xv) ? c : a, xs[0]);
        silang.setAttribute('x1', sx(xn)); silang.setAttribute('x2', sx(xn)); silang.setAttribute('visibility', 'visible');
        let h = `<b>${esc(o.fmtXPanjang ? o.fmtXPanjang(xn) : o.fmtX(xn))}</b>`;
        if (o.pita) { const p = o.pita.titik.find(t => t[0] === xn); if (p) h += `<div class="br"><span><i style="background:${o.pita.warna}"></i>${esc(o.pita.nama)}</span><span>${o.fmtTip(p[1])} – ${o.fmtTip(p[2])}</span></div>`; }
        (o.seri || []).forEach(s => { const p = s.titik.find(t => t[0] === xn); if (p) h += `<div class="br"><span><i style="background:${s.warna}"></i>${esc(s.nama)}</span><span>${o.fmtTip(p[1])}</span></div>`; });
        (o.penanda || []).forEach(m => { if (m.x === xn) h += `<div class="br"><span><i style="background:var(--tinta)"></i>${esc(m.namaTip || m.label)}</span><span>${o.fmtTip(m.y)}</span></div>`; });
        tampilTip(e, h);
      });
      rect.addEventListener('mouseleave', () => { silang.setAttribute('visibility', 'hidden'); sembunyiTip(); });
    });
    return g;
  }

  // ---------- jembatan (waterfall) horizontal ----------
  function jembatan(langkah) {
    const W = 760, baris = 34, P = { l: 290, r: 90, t: 6 }, Hh = P.t + langkah.length * baris + 22;
    let jalan = 0; const seg = langkah.map(s => {
      let a, b; if (s.jenis === 'total') { a = 0; b = s.nilai; jalan = s.nilai; } else { a = jalan; b = jalan + s.nilai; jalan = b; }
      return { ...s, a: Math.min(a, b), b: Math.max(a, b) };
    });
    const maks = Math.max(...seg.map(s => s.b)), min = Math.min(0, ...seg.map(s => s.a));
    const sx = v => P.l + (v - min) / (maks - min) * (W - P.l - P.r);
    let g = `<svg class="grafik" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Jembatan laba kas ke laba ekonomis">`;
    g += `<line class="dasar" x1="${sx(0)}" x2="${sx(0)}" y1="${P.t}" y2="${Hh - 18}"/>`;
    seg.forEach((s, i) => {
      const y = P.t + i * baris, warna = s.jenis === 'total' ? 'var(--navy)' : s.nilai < 0 ? 'var(--s2)' : 'var(--s3)';
      g += `<text x="${P.l - 10}" y="${y + 21}" text-anchor="end" ${s.jenis === 'total' ? 'class="lbl-langsung"' : ''}>${esc(s.label)}</text>`;
      g += `<rect x="${sx(s.a)}" y="${y + 8}" width="${Math.max(2, sx(s.b) - sx(s.a))}" height="18" rx="4" fill="${warna}" data-tip="<b>${esc(s.label)}</b>${esc(rp(s.nilai, { tanda: s.jenis !== 'total' }))} / bulan"/>`;
      g += `<text x="${sx(s.b) + 6}" y="${y + 21}" ${s.jenis === 'total' ? 'class="lbl-langsung"' : ''}>${esc(rp(s.nilai, { tanda: s.jenis !== 'total' }))}</text>`;
      if (i < seg.length - 1) { const xh = s.jenis === 'total' ? sx(s.nilai) : sx(s.nilai < 0 ? s.a : s.b); g += `<line x1="${xh}" x2="${xh}" y1="${y + 26}" y2="${y + baris + 8}" stroke="var(--sumbu)" stroke-dasharray="2 2"/>`; }
    });
    return g + '</svg>';
  }

  // ---------- komponen ----------
  const kpi = (lbl, nil, ket, kelas) => `<div class="kpi"><div class="lbl">${esc(lbl)}</div><div class="nil ${kelas || ''}">${nil}</div><div class="ket">${ket || ''}</div></div>`;
  function relPeluang(p) {
    return `<div class="rel" data-tip="<b>Peluang tercapai ${persen(p)}</b>Merah &lt;60% · kuning 60–75% · hijau zona aman 75–90%">
      <div class="z z1"></div><div class="z z2"></div><div class="z z3"></div><div class="z z4"></div>
      <div class="isi" style="width:${Math.max(1, p * 100)}%"></div></div>`;
  }
  const skalaPeluang = '<div class="skala"><span style="left:0;transform:none">0%</span><span style="left:60%">60</span><span style="left:75%">75</span><span style="left:90%">90</span></div>';
  function daftarHambatan(list, maks) {
    if (!list.length) return '<p class="kosong">Tidak ada hambatan besar saat ini.</p>';
    return '<div class="hambatan">' + list.slice(0, maks || 99).map(h => `<div class="hb ${h.status}"><div class="bar"></div><div>${status(h.status)}<strong style="margin-top:6px">${esc(h.judul)}</strong><span>${esc(h.isi)}</span></div><button class="tautan" data-ke="${h.halaman}">Lihat →</button></div>`).join('') + '</div>';
  }
  const judul = (H, t, sub) => `<div class="judul-hal"><div><h1>${esc(t)}</h1><p class="sub" style="margin:0">${sub || ''}</p></div><div class="meta">Profil risiko ${esc(H.k.profil.profil_risiko)}<br>Review berikut ${tglLabel(H.k.profil.review_berikut)}</div></div>`;
  function cincin(skor) {
    const r = 74, kel = 2 * Math.PI * r, isi = kel * Math.max(0.005, skor / 100);
    return `<div class="cincin"><svg viewBox="0 0 170 170" aria-hidden="true"><defs><linearGradient id="emasGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7d3a3"/><stop offset="1" stop-color="#b8975a"/></linearGradient></defs>
      <circle cx="85" cy="85" r="${r}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="7"/>
      <circle cx="85" cy="85" r="${r + 9}" fill="none" stroke="rgba(184,151,90,.25)" stroke-width=".7"/>
      <circle cx="85" cy="85" r="${r}" fill="none" stroke="url(#emasGrad)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${isi} ${kel}"/></svg>
      <div class="angka">${skor}<small>DARI 100</small></div></div>`;
  }
  const catatanAdmin = t => S.peran === 'admin' ? `<div class="admin-only">Admin: ${t}</div>` : '';

  // ---------- halaman: daftar klien (admin) ----------
  async function halKlien() {
    const hasil = await Promise.allSettled(S.daftar.map(muat));
    const semua = hasil.filter(x => x.status === 'fulfilled').map(x => x.value);
    const gagalMuat = S.daftar.filter((_, i) => hasil[i].status === 'rejected');
    if (hasil.some(x => x.status === 'rejected' && x.reason instanceof SesiHabis)) throw new SesiHabis('Sesi berakhir');
    if (!S.daftar.length) return `<div class="judul-hal"><div><h1>Daftar klien</h1></div></div><div class="kartu"><p>Belum ada data klien di repo. Unggah <code>klien/KL-001.json</code> (hasil konverter) ke repo data.</p></div>`;
    const baris = semua.map(H => {
      const terburuk = H.goals.filter(g => g.goal.prioritas !== 'Keinginan' && g.goal.jenis !== 'darurat').sort((a, b) => a.prob - b.prob)[0];
      const n = s => H.hambatan.filter(h => h.status === s).length;
      return `<tr><td><strong>${esc(H.k.kode)}</strong><br><small class="catatan">${esc(H.k.profil.panggilan)} · ${esc(H.k.profil.profil_risiko)}</small></td>
        <td class="n"><strong style="font-size:18px">${H.skor}</strong></td><td>${status(H.zonaSkor.status, H.zonaSkor.label, H.zonaSkor.ikon)}</td>
        <td>${esc(terburuk.goal.nama)}<br><small class="catatan">peluang ${persen(terburuk.prob)}</small></td>
        <td>${H.hambatan[0] ? esc(H.hambatan[0].judul) : '–'}<br><small class="catatan">${n('critical')} kritis · ${n('serious')} serius · ${n('warning')} perhatikan</small></td>
        <td class="n">${tglLabel(H.k.profil.review_berikut)}</td><td><button class="tautan" data-buka="${esc(H.k.kode)}">Buka →</button></td></tr>`;
    }).join('');
    return `<div class="judul-hal"><div><h1>Daftar klien</h1><p class="sub" style="margin:0">Hanya terlihat oleh admin. Urutkan perhatian dari skor terendah dan hambatan kritis.</p></div><div class="meta">${semua.length} klien aktif</div></div>
      <div class="kartu gulir"><table><thead><tr><th>Klien</th><th class="n">Skor</th><th>Status rencana</th><th>Goal paling berisiko</th><th>Hambatan teratas</th><th class="n">Review berikut</th><th></th></tr></thead><tbody>${baris}</tbody></table></div>
      ${gagalMuat.length ? `<div class="kartu"><p class="turun">Gagal memuat: ${gagalMuat.map(esc).join(', ')}. Periksa berkas JSON di repo data.</p></div>` : ''}
      <div class="kartu"><h2>Alur pembaruan berkala</h2><ul class="rapi">
        <li>Anda mengisi atau memperbarui data klien (template Excel → data portal).</li>
        <li>Harga portofolio diperbarui otomatis; skor goal dan hambatan dihitung ulang.</li>
        <li>Perubahan penting dicatat di "Catatan perkembangan" klien dan dirangkum untuk Anda.</li></ul></div>`;
  }

  // ---------- halaman: ringkasan ----------
  function halRingkasan(H) {
    const R = H.ak.rata, pf = H.pf;
    const tp = H.asr.filter(a => /Jiwa|Kesehatan|kritis|Cacat/i.test(a.jenis));
    const terpenuhi = PH.sum(tp.map(a => Math.min(a.punya, a.butuh))) / Math.max(1, PH.sum(tp.map(a => a.butuh)));
    const goals = H.goals.map(h => `<div class="peluang"><div class="nm"><strong>${esc(h.goal.nama)}</strong><small>${esc(h.goal.prioritas)} · ${blnLabel(h.goal.target_tanggal)}</small></div>
      <div>${relPeluang(h.prob)}</div><div class="pct">${persen(h.prob)}</div>${status(h.zona.status, h.zona.label, h.zona.ikon)}</div>`).join('');
    return judul(H, 'Ringkasan', 'Posisi rencana keuangan, hambatan terbesar, dan arah perbaikan.') +
      `<div class="kartu hero"><div class="skor"><div class="lbl">Skor rencana</div>${cincin(H.skor)}
        ${status(H.zonaSkor.status, H.zonaSkor.label, H.zonaSkor.ikon)}
        <div class="cara">Rata-rata peluang tercapai semua goal (Wajib ×3, Penting ×2, Keinginan ×1), dari ${(H.k.asumsi.simulasi || 1000).toLocaleString('id-ID')} skenario pasar.</div></div>
        <div><h2>Peluang tiap goal tercapai</h2><p class="sub">Zona aman 75–90%. Di atas 90% berarti dana mungkin berlebih dan bisa dialihkan ke goal lain.</p>${goals}<div class="peluang" style="border:0;padding-top:0"><div></div><div>${skalaPeluang}</div></div></div></div>
      <div class="grid g4">
        ${kpi('Kekayaan bersih', rp(H.nr.bersih), 'Aset ' + rp(H.nr.asetTotal) + ' − utang ' + rp(H.nr.liabTotal))}
        ${kpi('Arus kas riil rumah tangga', rp(R.rumahTanggaRiil, { tanda: true }) + '<small style="font-size:13px;font-weight:400">/bln</small>', H.k.profil.punya_usaha ? 'Setelah usaha dipisah & pemilik digaji wajar' : 'Penghasilan − pengeluaran − setoran', R.rumahTanggaRiil < 0 ? 'turun' : 'naik')}
        ${kpi('Portofolio', rp(pf.total), 'Imbal 12 bln <span class="' + (pf.imbal >= 0 ? 'naik' : 'turun') + '">' + persen(pf.imbal, 1) + '</span> · patokan ' + persen(pf.imbalPatokan, 1))}
        ${kpi('Perlindungan terpenuhi', persen(terpenuhi), 'Jiwa, kesehatan & penyakit kritis')}
      </div>
      <div class="kartu" style="margin-top:16px"><h2>Pengingat hambatan besar</h2><p class="sub">Diurutkan dari yang paling mengancam goal wajib.</p>${daftarHambatan(H.hambatan, 4)}
        ${H.hambatan.length > 4 ? `<details class="cara-baca"><summary>${H.hambatan.length - 4} hambatan lain</summary><div style="margin-top:10px">${daftarHambatan(H.hambatan.slice(4))}</div></details>` : ''}</div>`;
  }

  // ---------- halaman: goals & trajectory ----------
  function halGoals(H) {
    if (!S.goal || !H.goals.find(h => h.goal.id === S.goal)) S.goal = (H.goals.slice().sort((a, b) => a.prob - b.prob).find(h => h.goal.jenis !== 'darurat') || H.goals[0]).goal.id;
    const h = H.goals.find(x => x.goal.id === S.goal), g = h.goal;
    const chips = H.goals.map(x => `<button class="chip" data-goal="${x.goal.id}" aria-pressed="${x.goal.id === S.goal}"><span class="dot ${x.zona.status}"></span>${esc(x.goal.nama)} · ${persen(x.prob)}</button>`).join('');
    const mulai = PH.ym(H.k.profil.tanggal_data.slice(0, 7)), akhir = PH.ym(g.target_tanggal);
    const rw = (g.riwayat || []).map(([b, v]) => [PH.ym(b), v]);
    const xMin = rw.length ? rw[0][0] : mulai;
    const tahunTick = []; for (let y = Math.ceil(xMin / 12); y * 12 <= akhir; y += Math.max(1, Math.ceil((akhir - xMin) / 12 / 8))) tahunTick.push(y * 12);
    const kurang = h.target - h.median;
    const kalimat = h.prob >= 0.75
      ? `${g.nama} berada di ${h.zona.label.toLowerCase()}: peluang tercapai ${persen(h.prob)}.`
      : kurang > 0
        ? `${g.nama} berpeluang ${persen(h.prob)} tercapai; skenario tengah kurang ${rp(kurang)} dari target.`
        : `${g.nama} berpeluang ${persen(h.prob)} tercapai; skenario tengah pas di target, tetapi ${persen(1 - h.prob)} skenario masih kurang.`;
    const aksi = h.prob >= 0.8 ? 'Pertahankan setoran ' + rp(g.setoran_bulanan) + '/bulan.' : `Naikkan setoran dari ${rp(g.setoran_bulanan)} menjadi ${rp(h.setoranPerlu)}/bulan untuk peluang 80%${g.jenis === 'darurat' ? '' : ', atau mundurkan target / turunkan biaya'}.`;
    const grafik = grafikGaris({
      aria: 'Trajectory ' + g.nama, h: 320,
      pita: { nama: 'Rentang 80% skenario', warna: 'var(--s1-muda)', titik: h.jalur.map(j => [PH.ym(j.bulan), j.p10, j.p90]) },
      seri: [
        { nama: 'Skenario tengah', warna: 'var(--s1)', titik: h.jalur.map(j => [PH.ym(j.bulan), j.p50]), geserLabel: kurang > 0 ? 14 : -10 },
        ...(h.jalurPerbaikan ? [{ nama: 'Dengan setoran ' + rp(h.setoranPerlu), warna: 'var(--s3)', putus: true, titik: h.jalurPerbaikan.map(j => [PH.ym(j.bulan), j.p50]), labelLangsung: false }] : []),
        ...(rw.length ? [{ nama: 'Aktual', warna: 'var(--s2)', titik: rw, titikTampil: true, labelLangsung: false }] : [])
      ],
      penanda: [{ x: akhir, y: h.target, label: 'Target ' + rp(h.target), namaTip: 'Target', geser: kurang > 0 ? -10 : 14 }],
      vGaris: [{ x: mulai, label: 'Hari ini' }],
      xTick: tahunTick, fmtX: x => String(Math.floor(x / 12)), fmtXPanjang: x => blnLabel(PH.ymStr(x)),
      fmtY: v => v === 0 ? '0' : rp(v).replace('Rp ', ''), fmtTip: v => rp(v), pad: { r: 150 }
    });
    const asumsiTeks = g.jenis === 'pensiun'
      ? `Target = dana untuk ${g.lama_pensiun_tahun} tahun pengeluaran ${rp(g.pengeluaran_bulanan_kini)}/bulan (nilai hari ini), naik ${persen(H.k.asumsi.inflasi_umum)} per tahun; imbal masa pensiun ${persen(g.imbal_masa_pensiun)}.`
      : g.jenis === 'darurat' ? `Target = ${g.bulan_pengeluaran} × pengeluaran rumah tangga ${rp(H.ak.rata.pengeluaranPribadi)}/bulan, disimpan di instrumen likuid.`
      : `Biaya hari ini ${rp(g.biaya_kini)}, naik ${persen(H.k.asumsi[g.inflasi] ?? H.k.asumsi.inflasi_umum)} per tahun.`;
    const alok = Object.entries(g.alokasi).map(([k, v]) => H.k.asumsi.kelas_aset[k].label + ' ' + persen(v)).join(', ');
    const tabel = H.goals.map(x => `<tr><td>${esc(x.goal.nama)}<br><small class="catatan">${esc(x.goal.prioritas)}</small></td><td class="n">${blnLabel(x.goal.target_tanggal)}</td><td class="n">${rp(x.target)}</td><td class="n">${rp(x.goal.terkumpul)}</td><td class="n">${rp(x.goal.setoran_bulanan)}</td><td class="n">${rp(x.setoranPerlu)}</td><td class="n">${persen(x.capai)}</td><td>${status(x.zona.status, persen(x.prob), x.zona.ikon)}</td></tr>`).join('');
    return judul(H, 'Goals & trajectory', 'Jalur dana tiap goal dari 1.000 skenario pasar, dibandingkan dengan target.') +
      `<div class="chip-baris">${chips}</div>
      <div class="kartu"><p class="kesimpulan">${esc(kalimat)}</p><p class="sub">${esc(aksi)}</p>
        <div class="grid g4" style="margin-bottom:12px">
          ${kpi('Target (nilai saat dibutuhkan)', rp(h.target), blnLabel(g.target_tanggal) + ' · ' + esc(g.prioritas))}
          ${kpi('Proyeksi skenario tengah', rp(h.median), '10% skenario terburuk: ' + rp(h.p10))}
          ${kpi('Peluang tercapai', persen(h.prob), status(h.zona.status, h.zona.label, h.zona.ikon))}
          ${kpi('Rata-rata goal terpenuhi', persen(h.capai), 'Saat gagal pun, berapa persen biaya tertutup')}
        </div>
        <div class="legenda"><span><i class="kotak" style="background:var(--s1-muda)"></i>Rentang 80% skenario (P10–P90)</span><span><i style="background:var(--s1)"></i>Skenario tengah</span>${rw.length ? '<span><i class="titik" style="background:var(--s2)"></i>Saldo aktual</span>' : ''}${h.jalurPerbaikan ? `<span><i style="background:var(--s3)"></i>Skenario tengah bila setoran ${rp(h.setoranPerlu)}/bln</span>` : ''}<span><i class="titik" style="background:var(--tinta);border-radius:1px;transform:rotate(45deg)"></i>Target</span></div>
        ${grafik}
        <p class="catatan" style="margin-top:8px">${esc(asumsiTeks)} Terkumpul ${rp(g.terkumpul)}, setoran ${rp(g.setoran_bulanan)}/bulan naik ${persen(H.k.asumsi.kenaikan_setoran || 0)} per tahun. Alokasi: ${esc(alok)} (imbal harapan ${persen(h.mu, 1)}, volatilitas ${persen(h.sigma, 1)}).</p>
        <details class="cara-baca"><summary>Cara membaca</summary><p>Setiap skenario mensimulasikan imbal bulanan acak sesuai alokasi goal. Pita biru menunjukkan 80% skenario di tengah; bila target (belah ketupat) berada di atas pita, goal hanya tercapai di skenario sangat baik. "Rata-rata goal terpenuhi" melengkapi peluang: peluang 50% dengan rata-rata 90% berarti kekurangannya kecil.</p></details>
      </div>
      <div class="kartu gulir"><h2>Semua goal</h2><table><thead><tr><th>Goal</th><th class="n">Target</th><th class="n">Kebutuhan</th><th class="n">Terkumpul</th><th class="n">Setoran kini</th><th class="n">Setoran utk 80%</th><th class="n">Rata² terpenuhi</th><th>Peluang</th></tr></thead><tbody>${tabel}</tbody></table></div>` +
      catatanAdmin('ubah target, biaya, setoran, dan asumsi inflasi/imbal di data klien; skor dihitung ulang otomatis.');
  }

  // ---------- halaman: laba rugi & neraca ----------
  function halKeuangan(H) {
    const A = H.ak, R = A.rata, nr = H.nr, k = H.k;
    const bln = A.bulan;
    const kol = bln.map(o => `<th class="n">${blnLabel(o.bulan).replace(' 20', " '")}</th>`).join('') + '<th class="n">Rata²</th>';
    const brs = (nama, f, cls, fr) => `<tr class="${cls || ''}"><td>${nama}</td>${bln.map(o => `<td class="n">${rp(f(o))}</td>`).join('')}<td class="n"><strong>${rp(fr)}</strong></td></tr>`;
    let lr = brs('Penghasilan pribadi', o => o.p.masuk, '', R.pMasuk) + brs('Biaya hidup (termasuk bunga utang)', o => -o.p.biaya, '', -R.pBiaya) + brs('Cicilan pokok utang', o => -o.p.pembiayaan, '', -R.pPembiayaan) + brs('Setoran investasi', o => -o.p.investasi, '', -R.pInvestasi);
    if (k.profil.punya_usaha) lr += brs('Penjualan usaha<span class="lbl-objek usaha">usaha</span>', o => o.u.masuk, 'usaha', R.uMasuk) + brs('Biaya usaha<span class="lbl-objek usaha">usaha</span>', o => -o.u.biaya, 'usaha', -R.uBiaya) + brs('Cicilan pokok usaha<span class="lbl-objek usaha">usaha</span>', o => -o.u.pembiayaan, 'usaha', -R.uPembiayaan);
    lr += brs('Saldo rekening bertambah / berkurang', o => o.rekening, 'total', R.rekening);

    let bayangan = '';
    if (k.profil.punya_usaha) {
      const rinci = Object.entries(A.rincianU).sort((a, b) => b[1] - a[1]);
      const langkah = [{ label: 'Penjualan usaha', nilai: R.uMasuk, jenis: 'total' }]
        .concat(rinci.map(([nm, v]) => ({ label: nm, nilai: -v })))
        .concat([{ label: 'Laba kas usaha', nilai: R.labaKas, jenis: 'total' }])
        .concat(A.bayangan.map(b => ({ label: b.nama.replace(/\s*\(.*\)/, ''), nilai: -b.per_bulan })))
        .concat([{ label: 'Laba ekonomis usaha', nilai: R.labaEkonomis, jenis: 'total' }]);
      bayangan = `<div class="kartu"><h2>Shadow PnL: usaha dipisah dari rumah tangga</h2>
        <p class="kesimpulan">Usaha untung ${rp(R.labaKas)}/bulan secara kas, tetapi hanya ${rp(R.labaEkonomis)} setelah pemilik digaji wajar dan aset pribadi yang dipakai usaha dihitung.</p>
        <p class="sub">Rekening yang tercampur menyembunyikan dua hal: berapa sebenarnya laba usaha, dan apakah rumah tangga hidup sesuai penghasilannya. Rata-rata ${A.bulan.length} bulan terakhir.</p>
        <div class="banding" style="margin-bottom:16px">
          <div class="kotak"><small>Yang terlihat di rekening</small><div class="nil ${R.rekening < 0 ? 'turun' : ''}">${rp(R.rekening, { tanda: true })}/bln</div><small>Semua uang masuk dikurangi semua uang keluar.</small></div>
          <div class="kotak"><small>Rumah tangga bila usaha dipisah</small><div class="nil ${R.rumahTanggaRiil < 0 ? 'turun' : 'naik'}">${rp(R.rumahTanggaRiil, { tanda: true })}/bln</div><small>Gaji pribadi + gaji wajar pemilik ${rp(A.gajiWajar)} − pengeluaran, cicilan & setoran.</small></div>
        </div>
        <div class="legenda"><span><i class="kotak" style="background:var(--navy)"></i>Total</span><span><i class="kotak" style="background:var(--s2)"></i>Pengurang</span></div>
        ${jembatan(langkah)}
        <details class="cara-baca"><summary>Biaya bayangan yang dihitung</summary><table style="margin-top:8px"><thead><tr><th>Pos</th><th class="n">Per bulan</th><th>Dasar perhitungan</th></tr></thead><tbody>
          ${A.bayangan.map(b => `<tr><td>${esc(b.nama)}</td><td class="n">${rp(b.per_bulan)}</td><td>${esc(b.dasar)}</td></tr>`).join('')}
          <tr><td colspan="3" class="catatan">Belanja campur (${rp(R.campur)}/bln) dibagi ke usaha sesuai porsi yang disepakati: pasar & minimarket 35%, bensin dan pulsa 50%.</td></tr></tbody></table></details>
      </div>`;
    } else {
      bayangan = `<div class="kartu"><h2>Shadow PnL</h2><p class="kosong">Klien tidak memiliki usaha; keuangan tidak tercampur sehingga shadow PnL tidak diperlukan.</p></div>`;
    }

    const asetBaris = nr.aset.map(a => `<tr class="${a.objek === 'usaha' ? 'usaha' : ''}"><td>${esc(a.nama)}${a.objek === 'usaha' ? '<span class="lbl-objek usaha">usaha</span>' : ''}</td><td class="n">${rp(a.v)}</td></tr>`).join('');
    const liabBaris = nr.liab.map(l => `<tr class="${l.objek === 'usaha' ? 'usaha' : ''}"><td>${esc(l.nama)}${l.objek === 'usaha' ? '<span class="lbl-objek usaha">usaha</span>' : ''}</td><td class="n">${rp(l.v)}</td></tr>`).join('');
    const rasio = nr.rasio.map(r => `<div class="kpi"><div class="lbl">${esc(r.nama)}</div><div class="nil">${r.satuan === '%' ? persen(r.nilai) : r.nilai.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' bln'}</div><div class="ket">${status(r.status)} <span style="margin-left:4px">sasaran ${esc(r.sasaran)}</span></div><div class="ket" style="margin-top:4px">${esc(r.arti)}</div></div>`).join('');

    const pr = H.proy, rek = k.neraca.rekomendasi;
    const selisih = pr.rekomendasi[pr.rekomendasi.length - 1].nilai - pr.dasar[pr.dasar.length - 1].nilai;
    const grafik = grafikGaris({
      aria: 'Proyeksi kekayaan bersih', h: 280,
      seri: [
        { nama: 'Kondisi sekarang', warna: 'var(--s1)', titik: pr.dasar.map(p => [p.tahun, p.nilai]), geserLabel: 10 },
        { nama: 'Dengan rekomendasi', warna: 'var(--s2)', titik: pr.rekomendasi.map(p => [p.tahun, p.nilai]), geserLabel: -6 }
      ],
      xTick: pr.dasar.filter((p, i) => i % 2 === 0).map(p => p.tahun), fmtX: x => String(x), fmtY: v => rp(v).replace('Rp ', ''), fmtTip: v => rp(v), pad: { r: 140 }
    });
    return judul(H, 'Laba rugi & neraca', 'Arus kas enam bulan, pemisahan usaha, posisi aset-utang, dan proyeksi.') +
      bayangan +
      `<div class="kartu gulir"><h2>Laba rugi bulanan (arus kas)</h2><p class="sub">Bunga utang masuk biaya; pokok cicilan dan setoran investasi dipisah karena bukan biaya habis pakai.</p>
        <table><thead><tr><th>Pos</th>${kol}</tr></thead><tbody>${lr}</tbody></table></div>
      <div class="kartu"><h2>Neraca</h2><p class="sub">Kekayaan bersih ${rp(nr.bersih)}${k.profil.punya_usaha ? ` · pribadi ${rp(nr.bersihP)}, usaha ${rp(nr.bersihU)}` : ''}.</p>
          <table><thead><tr><th>Aset</th><th class="n">Nilai</th></tr></thead><tbody>${asetBaris}<tr class="total"><td>Total aset</td><td class="n">${rp(nr.asetTotal)}</td></tr></tbody></table>
          <table style="margin-top:12px"><thead><tr><th>Utang</th><th class="n">Sisa</th></tr></thead><tbody>${liabBaris}<tr class="total"><td>Total utang</td><td class="n">${rp(nr.liabTotal)}</td></tr><tr class="total"><td>Kekayaan bersih</td><td class="n">${rp(nr.bersih)}</td></tr></tbody></table></div>
      <div class="kartu"><h2>Proyeksi kekayaan bersih 10 tahun</h2><p class="kesimpulan" style="font-size:19px">${esc(rek.judul)}: ${rp(selisih, { tanda: true })} lebih besar pada ${pr.dasar[pr.dasar.length - 1].tahun}.</p>
          <p class="sub">${esc(rek.uraian)}</p>
          <div class="legenda"><span><i style="background:var(--s1)"></i>Kondisi sekarang</span><span><i style="background:var(--s2)"></i>Dengan rekomendasi</span></div>${grafik}
          <p class="catatan">Portofolio tumbuh ${persen(pr.mu, 1)}/tahun (alokasi target IPS), properti ${persen(k.neraca.pertumbuhan.properti)}/tahun, kendaraan ${persen(k.neraca.pertumbuhan.kendaraan)}/tahun; utang berkurang sesuai sisa tenor.</p></div>
      <div class="kartu"><h2>Rasio keuangan</h2><p class="sub">Penghasilan riil = gaji + laba kas usaha (${rp(R.penghasilanRiil)}/bulan).</p><div class="grid g3">${rasio}</div></div>` +
      catatanAdmin('perbarui arus kas bulanan, porsi belanja campur, dan biaya bayangan di data klien.');
  }

  // ---------- halaman: portofolio & IPS ----------
  function halPortofolio(H) {
    const pf = H.pf, k = H.k, ips = k.ips, rw = k.portofolio.riwayat;
    const kalimat = pf.perluRebalancing
      ? 'Portofolio perlu diseimbangkan: ' + pf.kelas.filter(c => c.status !== 'ok').map(c => c.label.toLowerCase() + ' ' + persen(c.bobot) + (c.status === 'bawah' ? ' di bawah' : ' di atas') + ' batas IPS').join(', ') + '.'
      : 'Semua kelas aset berada dalam batas IPS; tidak perlu rebalancing.';
    const grafik = grafikGaris({
      aria: 'Imbal portofolio vs patokan', h: 260,
      seri: [
        { nama: 'Portofolio', warna: 'var(--s1)', titik: rw.map(r => [PH.ym(r[0]), r[2]]), geserLabel: pf.imbal >= pf.imbalPatokan ? -6 : 10 },
        { nama: 'Patokan', warna: 'var(--s2)', titik: rw.map(r => [PH.ym(r[0]), r[3]]), geserLabel: pf.imbal >= pf.imbalPatokan ? 10 : -6 }
      ],
      yMin: 90, yTick: [90, 95, 100, 105, 110, 115], xTick: rw.filter((r, i) => i % 2 === 0).map(r => PH.ym(r[0])),
      fmtX: x => blnLabel(PH.ymStr(x)).replace(' 20', " '"), fmtXPanjang: x => blnLabel(PH.ymStr(x)), fmtY: v => v, fmtTip: v => v.toLocaleString('id-ID', { maximumFractionDigits: 1 })
    });
    const maksSkala = 0.7;
    const alok = pf.kelas.map(c => `<div class="peluru"><div><strong>${esc(c.label)}</strong><small>target ${persen(c.target)} · batas ${persen(c.min)}–${persen(c.maks)}</small></div>
      <div class="trek" data-tip="<b>${esc(c.label)}</b>Aktual ${persen(c.bobot, 1)} (${esc(rp(c.nilai))})<br>Batas IPS ${persen(c.min)}–${persen(c.maks)}">
        <div class="pita-ips" style="left:${c.min / maksSkala * 100}%;width:${(c.maks - c.min) / maksSkala * 100}%"></div>
        <div class="batang ${c.status !== 'ok' ? 'kurang' : ''}" style="width:${Math.min(1, c.bobot / maksSkala) * 100}%"></div>
        <div class="garis-t" style="left:${c.target / maksSkala * 100}%"></div></div>
      <div class="ang"><strong>${persen(c.bobot, 1)}</strong>${c.status === 'ok' ? '<small>dalam batas</small>' : status(c.status === 'bawah' ? 'warning' : 'warning', c.status === 'bawah' ? 'di bawah' : 'di atas')}</div></div>`).join('');
    const posisi = pf.posisi.slice().sort((a, b) => b.nilai - a.nilai).map(p => `<tr><td><strong>${esc(p.instrumen)}</strong><br><small class="catatan">${esc(k.asumsi.kelas_aset[p.kelas].label)}</small></td>
      <td class="n">${p.unit.toLocaleString('id-ID')} ${esc(p.satuan)}</td><td class="n">${rp(p.nilai)}</td><td class="n">${persen(p.bobot, 1)}</td>
      <td class="n ${p.untung > 0.05 ? 'naik' : p.untung < -0.05 ? 'turun' : ''}">${rp(p.untung, { tanda: true })}<br><small>${p.untungPct >= 0 ? '+' : ''}${persen(p.untungPct, 1)}</small></td></tr>`).join('');
    const catatan = k.portofolio.catatan_perkembangan.map(c => `<li><time>${tglLabel(c.tanggal)}</time><div><strong>${esc(c.judul)}</strong><span>${esc(c.isi)}</span></div></li>`).join('');
    const alokIps = ips.alokasi.map(a => `${esc(k.asumsi.kelas_aset[a.kelas].label)} ${persen(a.target)} (${persen(a.min)}–${persen(a.maks)})`).join(' · ');
    return judul(H, 'Portofolio & IPS', 'Posisi investasi, kepatuhan terhadap Investment Policy Statement, dan catatan perkembangan.') +
      `<div class="grid g4">
        ${kpi('Nilai portofolio', rp(pf.total), 'Harga per ' + tglLabel(k.portofolio.tanggal_harga))}
        ${kpi('Untung/rugi belum terealisasi', rp(pf.total - pf.modal, { tanda: true }), 'Modal ' + rp(pf.modal), pf.total >= pf.modal ? 'naik' : 'turun')}
        ${kpi('Imbal 12 bulan', persen(pf.imbal, 1), 'Patokan ' + persen(pf.imbalPatokan, 1) + ' · selisih ' + (pf.imbal - pf.imbalPatokan >= 0 ? '+' : '') + persen(pf.imbal - pf.imbalPatokan, 1), pf.imbal >= 0 ? 'naik' : 'turun')}
        ${kpi('Status IPS', pf.perluRebalancing ? 'Perlu rebalancing' : 'Sesuai', 'Disetujui klien ' + tglLabel(ips.disetujui_klien))}
      </div>
      <div class="kartu" style="margin-top:16px"><h2>Alokasi vs batas IPS</h2><p class="kesimpulan" style="font-size:19px">${esc(kalimat)}</p>
          <div class="legenda"><span><i class="kotak" style="background:var(--s1-muda)"></i>Rentang IPS</span><span><i style="background:var(--tinta);width:2px;height:12px"></i>Target</span><span><i style="background:var(--s1)"></i>Aktual</span></div>${alok}</div>
      <div class="kartu"><h2>Imbal portofolio vs patokan</h2><p class="sub">Indeks imbal (Des 2025 = 100), tidak terpengaruh setoran baru. ${esc(k.portofolio.label_patokan)}.</p>
          <div class="legenda"><span><i style="background:var(--s1)"></i>Portofolio</span><span><i style="background:var(--s2)"></i>Patokan</span></div>${grafik}</div>
      <div class="kartu"><h2>Catatan perkembangan</h2><p class="sub">Diperbarui setiap peninjauan bulanan; terbaru di atas.</p><ul class="linimasa">${catatan}</ul></div>
      <div class="kartu gulir"><h2>Posisi</h2><table><thead><tr><th>Instrumen</th><th class="n">Jumlah</th><th class="n">Nilai</th><th class="n">Bobot</th><th class="n">Untung/rugi</th></tr></thead><tbody>${posisi}</tbody></table></div>
      <div class="kartu ips"><h2>Investment Policy Statement</h2><p class="sub">Disetujui klien ${tglLabel(ips.disetujui_klien)}. Menjadi pegangan setiap keputusan investasi.</p>
        <dl><dt>Tujuan</dt><dd>${esc(ips.tujuan)}</dd><dt>Horizon</dt><dd>${esc(ips.horizon)}</dd><dt>Toleransi risiko</dt><dd>${esc(ips.toleransi_risiko)}</dd>
        <dt>Likuiditas</dt><dd>${esc(ips.likuiditas)}</dd><dt>Kendala</dt><dd>${esc(ips.kendala)}</dd><dt>Alokasi target</dt><dd>${alokIps}</dd>
        <dt>Rebalancing</dt><dd>${esc(ips.rebalancing)}</dd><dt>Patokan</dt><dd>${esc(ips.patokan)}</dd><dt>Peninjauan</dt><dd>${esc(ips.peninjauan)}</dd></dl></div>` +
      catatanAdmin('harga dan nilai posisi bisa diperbarui otomatis; catatan perkembangan ditulis saat peninjauan.');
  }

  // ---------- halaman: asuransi ----------
  function halAsuransi(H) {
    const a = H.asr, k = H.k;
    const maks = Math.max(...a.map(x => Math.max(x.butuh, x.punya)));
    const kurangTotal = PH.sum(a.map(x => x.kurang));
    const terbesar = a.slice().sort((x, y) => y.kurang - x.kurang)[0];
    const baris = a.map(x => {
      const st = x.kurang === 0 ? 'good' : x.punya === 0 || x.rasio < 0.5 ? 'serious' : 'warning';
      return `<div class="peluru"><div><strong>${esc(x.jenis)}</strong><small>butuh ${rp(x.butuh)}</small></div>
        <div class="trek" data-tip="<b>${esc(x.jenis)}</b>Kebutuhan ${esc(rp(x.butuh))}<br>Pertanggungan ${esc(rp(x.punya))}<br>Kurang ${esc(rp(x.kurang))}">
          <div class="pita-ips" style="left:0;width:${x.butuh / maks * 100}%"></div>
          <div class="batang ${x.kurang > 0 ? 'kurang' : ''}" style="width:${Math.max(0.5, x.punya / maks * 100)}%"></div>
          <div class="garis-t" style="left:${x.butuh / maks * 100}%"></div></div>
        <div class="ang"><strong>${rp(x.punya)}</strong>${x.kurang ? status(st, 'kurang ' + rp(x.kurang)) : status('good', 'cukup')}</div></div>`;
    }).join('');
    const rinci = a.map(x => `<tr><td><strong>${esc(x.jenis)}</strong>${x.catatan ? `<br><small class="catatan">${esc(x.catatan)}</small>` : ''}</td>
      <td>${x.kebutuhan_komponen.map(c => `${esc(c[0])}: ${rp(c[1])}`).join('<br>')}</td>
      <td>${x.pertanggungan.length ? x.pertanggungan.map(c => `${esc(c[0])}: ${rp(c[1])}`).join('<br>') : '<span class="turun">Belum ada</span>'}</td></tr>`).join('');
    const polis = k.asuransi.polis.map(p => `<tr><td><strong>${esc(p.polis)}</strong><br><small class="catatan">${esc(p.jenis)}</small></td><td class="n">${rp(p.premi_bulanan)}</td><td class="n">${p.pertanggungan ? rp(p.pertanggungan) : '–'}</td><td>${esc(p.temuan)}</td></tr>`).join('');
    const premi = PH.sum(k.asuransi.polis.map(p => p.premi_bulanan));
    return judul(H, 'Asuransi', 'Hasil review kebutuhan perlindungan dibanding polis yang dimiliki.') +
      `<div class="kartu"><p class="kesimpulan">${kurangTotal > 0 ? `Kekurangan perlindungan terbesar: ${esc(terbesar.jenis)} (${rp(terbesar.kurang)}).` : 'Semua kebutuhan perlindungan sudah tertutup.'}</p>
        <p class="sub">Review ${tglLabel(k.asuransi.tanggal_review)}. Total premi ${rp(premi)}/bulan = ${persen(premi / H.ak.rata.penghasilanRiil, 1)} penghasilan riil (wajar ≤ 10%).</p>
        <div class="legenda"><span><i class="kotak" style="background:var(--s1-muda)"></i>Kebutuhan</span><span><i style="background:var(--s1)"></i>Pertanggungan (cukup)</span><span><i style="background:var(--critical)"></i>Pertanggungan (kurang)</span></div>${baris}</div>
      <div class="kartu"><h2>Rekomendasi</h2><ul class="rapi">${k.asuransi.rekomendasi.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>
      <div class="kartu gulir"><h2>Rincian kebutuhan</h2><table><thead><tr><th>Jenis</th><th>Cara menghitung kebutuhan</th><th>Pertanggungan saat ini</th></tr></thead><tbody>${rinci}</tbody></table></div>
      <div class="kartu gulir"><h2>Polis yang dimiliki</h2><table><thead><tr><th>Polis</th><th class="n">Premi/bln</th><th class="n">Pertanggungan</th><th>Temuan review</th></tr></thead><tbody>${polis}</tbody></table></div>` +
      catatanAdmin('isi komponen kebutuhan dan daftar polis setelah review; rekomendasi tampil apa adanya ke klien.');
  }

  // ---------- kerangka ----------
  function aturPeran() {
    const lencana = `<span class="lencana ${S.peran === 'admin' ? 'admin' : ''}">${S.peran === 'admin' ? 'Admin' : 'Klien'}</span>`;
    const keluar = DEMO ? '' : `<span class="akun" title="${esc(S.email)}">${esc(S.email)}</span><button class="keluar" id="keluar">Keluar</button>`;
    // admin (dan demo) boleh "melihat sebagai" klien; klien hanya memilih di antara kodenya sendiri bila lebih dari satu
    let opsi = null;
    if (S.akunPeran === 'admin') opsi = [['admin', 'Admin (Anda)']].concat(S.daftar.map(kd => ['klien:' + kd, 'Klien ' + kd]));
    else if (S.daftar.length > 1) opsi = S.daftar.map(kd => ['klien:' + kd, 'Klien ' + kd]);
    const nilai = S.peran === 'admin' ? 'admin' : 'klien:' + S.kode;
    $('#peran').innerHTML = lencana + (opsi ? `<label>Lihat sebagai <select id="pilihPeran">${opsi.map(([v, l]) => `<option value="${v}" ${v === nilai ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : '') + keluar;
    if (opsi) $('#pilihPeran').onchange = e => {
      const v = e.target.value;
      if (v === 'admin') { S.peran = 'admin'; S.kode = null; S.tab = 'klien'; } else { S.peran = 'klien'; S.kode = v.split(':')[1]; S.tab = 'ringkasan'; }
      S.goal = null; render();
    };
    if (!DEMO) $('#keluar').onclick = keluarAkun;
  }
  function aturTab() {
    let t = [];
    if (S.peran === 'admin') t.push(['klien', 'Semua klien']);
    if (S.kode) t = t.concat(TAB_KLIEN);
    $('#tab').innerHTML = t.map(([id, l]) => `<button data-tab="${id}" ${S.tab === id ? 'aria-current="page"' : ''}>${l}${id !== 'klien' && S.peran === 'admin' && id === 'ringkasan' ? ' · ' + S.kode : ''}</button>`).join('');
  }
  function bacaHash() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (q.get('klien') && S.daftar.includes(q.get('klien'))) {
      S.kode = q.get('klien'); S.peran = q.get('peran') === 'admin' && S.akunPeran === 'admin' ? 'admin' : 'klien';
      S.tab = TAB_KLIEN.some(t => t[0] === q.get('tab')) ? q.get('tab') : 'ringkasan'; S.goal = q.get('goal');
    }
    if (S.akunPeran !== 'admin') { S.peran = 'klien'; if (!S.kode) { S.kode = S.daftar[0]; S.tab = 'ringkasan'; } }
  }
  function tulisHash() {
    const q = new URLSearchParams();
    if (S.kode) { q.set('klien', S.kode); q.set('peran', S.peran); q.set('tab', S.tab); if (S.tab === 'goals' && S.goal) q.set('goal', S.goal); }
    history.replaceState(null, '', q.toString() ? '#' + q : location.pathname + location.search);
  }
  // ornamen banner: roset guilloche (epitrokoid berlapis) — dibuat sekali
  function gambarHias() {
    const el = $('#hias'); if (!el || el.dataset.siap) return;
    const lapis = (R, r, d, putar, n) => {
      let d0 = '';
      const T = 2 * Math.PI * r / gcd(R, r), langkah = 2400;
      for (let i = 0; i <= langkah; i++) {
        const t = T * i / langkah, k = (R + r) / r;
        let x = (R + r) * Math.cos(t) - d * Math.cos(k * t), y = (R + r) * Math.sin(t) - d * Math.sin(k * t);
        const c = Math.cos(putar), s = Math.sin(putar); [x, y] = [x * c - y * s, x * s + y * c];
        d0 += (i ? 'L' : 'M') + (x * n).toFixed(1) + ',' + (y * n).toFixed(1);
      }
      return d0;
    };
    function gcd(a, b) { return b ? gcd(b, a % b) : a; }
    const jalur = [
      [lapis(60, 13, 30, 0, 1.75), .55, .8], [lapis(60, 13, 22, .05, 1.75), .35, .6],
      [lapis(48, 11, 26, 0, 1.25), .45, .6], [lapis(36, 7, 15, .2, 1.05), .4, .5]
    ];
    const gelombang = Array.from({ length: 9 }, (_, i) => { const y = 150 + i * 9; return `<path d="M-50 ${y} C 250 ${y - 70} 450 ${y + 70} 750 ${y} S 1250 ${y - 70} 1550 ${y}" opacity="${(0.10 + i * 0.025).toFixed(3)}"/>`; }).join('');
    el.innerHTML = `<svg class="gelombang" viewBox="0 0 1500 260" preserveAspectRatio="none"><defs><linearGradient id="gEmas" x1="0" x2="1"><stop offset="0" stop-color="#b8975a" stop-opacity="0"/><stop offset=".45" stop-color="#d9bf86"/><stop offset="1" stop-color="#b8975a" stop-opacity=".6"/></linearGradient></defs><g fill="none" stroke="url(#gEmas)" stroke-width=".8">${gelombang}</g></svg>
      <svg class="roset" viewBox="-200 -200 400 400"><defs><radialGradient id="rEmas"><stop offset="0" stop-color="#f1dfb2"/><stop offset="1" stop-color="#a8853f"/></radialGradient></defs>
      <g fill="none" stroke="url(#rEmas)">${jalur.map(([d, o, w]) => `<path d="${d}" stroke-opacity="${o}" stroke-width="${w}"/>`).join('')}</g>
      <circle r="186" fill="none" stroke="#b8975a" stroke-opacity=".35" stroke-width=".8"/><circle r="192" fill="none" stroke="#b8975a" stroke-opacity=".18" stroke-width=".6" stroke-dasharray="2 4"/></svg>`;
    el.dataset.siap = '1';
  }
  function aturSapa(H) {
    gambarHias();
    const pita = DEMO ? '<span class="pita">Demo · data fiktif · tanpa login</span>' : '';
    const kotak = (lbl, nil, ket) => `<div class="kaca"><span>${lbl}</span><strong>${nil}</strong><small>${ket}</small></div>`;
    if (!H) {
      const n = S.daftar.length;
      $('#sapa').innerHTML = `<div class="sapa-kiri"><div class="salam">Ruang kerja penasihat</div><h1>Selamat datang kembali</h1><div class="ket">Ringkasan seluruh klien dan hal yang perlu ditindaklanjuti.</div>${pita}</div>
        <div class="sapa-kanan">${kotak('Klien aktif', n, 'portofolio dikelola')}${kotak('Review terdekat', tglLabel(Object.values(S.cache).map(h => h.k.profil.review_berikut).sort()[0] || '2027-01-15').replace(/ 20\d\d$/, ''), 'jadwal pertemuan')}</div>`;
      return;
    }
    const p = H.k.profil;
    $('#sapa').innerHTML = `<div class="sapa-kiri"><div class="salam">${S.peran === 'admin' ? 'Laporan klien' : 'Selamat datang'}</div><h1>${esc(p.panggilan)}</h1>
      <div class="ket">${esc(H.k.kode)} · Laporan per ${tglLabel(p.tanggal_data)} · Review berikut ${tglLabel(p.review_berikut)}</div>${pita}</div>
      <div class="sapa-kanan">${kotak('Kekayaan bersih', rp(H.nr.bersih), 'aset − utang')}${kotak('Skor rencana', H.skor + '<em>/100</em>', esc(H.zonaSkor.label.replace(/ \(.*\)/, '')))}${kotak('Portofolio', rp(H.pf.total), 'imbal 12 bln ' + (H.pf.imbal >= 0 ? '+' : '') + persen(H.pf.imbal, 1))}</div>`;
  }
  async function render() {
    tulisHash(); aturPeran(); aturTab();
    const isi = $('#isi');
    try {
      if (S.tab === 'klien') { aturSapa(null); isi.innerHTML = await halKlien(); }
      else {
        const H = await muat(S.kode); aturSapa(H);
        isi.innerHTML = ({ ringkasan: halRingkasan, goals: halGoals, keuangan: halKeuangan, portofolio: halPortofolio, asuransi: halAsuransi })[S.tab](H);
      }
    } catch (e) {
      if (e instanceof SesiHabis) { layarMasuk('Sesi Anda berakhir. Silakan masuk lagi.'); return; }
      isi.innerHTML = `<div class="kartu"><p class="turun">Gagal memuat data: ${esc(e.message)}</p></div>`; console.error(e);
    }
  }

  // ---------- login (mode produksi) ----------
  function layarMasuk(pesan, jenis) {
    gambarHias();
    S.cache = {};
    $('#peran').innerHTML = '';
    $('#tab').innerHTML = '';
    $('#sapa').innerHTML = `<div class="sapa-kiri"><div class="salam">Portal klien privat</div></div>`;
    $('#isi').innerHTML = `<div class="masuk kartu">
        <div class="masuk-logo" aria-hidden="true">IH</div>
        <h1>Masuk ke portal</h1>
        <p class="sub">Gunakan akun Google yang Anda daftarkan kepada penasihat Anda.</p>
        ${pesan ? `<p class="masuk-pesan ${jenis || ''}">${esc(pesan)}</p>` : ''}
        <div id="tombolGoogle" class="masuk-tombol"><span class="catatan">Memuat tombol Google…</span></div>
        ${tautanDaftar()}
        <ul class="masuk-janji">
          <li>Data Anda hanya dapat dibuka oleh Anda dan penasihat Anda.</li>
          <li>Kami tidak menyimpan kata sandi Anda; login sepenuhnya melalui Google.</li>
          <li>Sesi berakhir otomatis setelah 8 jam atau saat jendela ditutup.</li>
        </ul>
      </div>`;
    history.replaceState(null, '', location.pathname + location.search);
    pasangGoogle();
  }
  // Tombol daftar → WhatsApp penasihat (nomor di config.js, format 628xxxx). Kosong = disembunyikan.
  function tautanDaftar() {
    const no = String(CFG.whatsapp || '').replace(/\D/g, '').replace(/^0/, '62');
    if (!no) return '';
    const teks = encodeURIComponent(CFG.whatsappPesan || 'Halo, saya ingin mendaftar Portal Klien IHSG hodler.');
    return `<div class="masuk-daftar"><span>Belum punya akses?</span>
      <a class="tombol-wa" href="https://wa.me/${no}?text=${teks}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.6-.3Z"/></svg>
        Daftar lewat WhatsApp</a></div>`;
  }
  let gisSiap = null;
  function muatGis() {
    if (!gisSiap) gisSiap = new Promise((ok, gagal) => {
      if (window.google?.accounts?.id) return ok();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => ok(); s.onerror = () => { gisSiap = null; gagal(new Error('Tidak bisa memuat layanan login Google. Periksa koneksi internet.')); };
      document.head.appendChild(s);
    });
    return gisSiap;
  }
  async function pasangGoogle() {
    const el = $('#tombolGoogle');
    if (!CFG.googleClientId) { el.innerHTML = '<p class="turun">googleClientId belum diisi di config.js.</p>'; return; }
    try {
      await muatGis();
      google.accounts.id.initialize({ client_id: CFG.googleClientId, callback: setelahGoogle, auto_select: true, cancel_on_tap_outside: true, context: 'signin', ux_mode: 'popup' });
      el.innerHTML = '';
      google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', logo_alignment: 'left', locale: 'id', width: 280 });
    } catch (e) { el.innerHTML = `<p class="turun">${esc(e.message)}</p>`; }
  }
  async function setelahGoogle(resp) {
    const el = $('#tombolGoogle');
    if (el) el.insertAdjacentHTML('beforeend', '<p class="catatan" id="memeriksa">Memeriksa akses…</p>');
    try {
      const j = await api('/masuk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: resp.credential }) });
      sessionStorage.setItem(KUNCI_SESI, JSON.stringify({ token: j.token, exp: j.exp }));
      mulaiSesi(j);
    } catch (e) {
      const pesan = e.status === 403 && e.data?.email ? `Akun ${e.data.email} belum terdaftar. Hubungi penasihat Anda, atau masuk dengan akun Google lain.` : e.message;
      layarMasuk(pesan, 'galat');
    }
  }
  function mulaiSesi(j) {
    S.email = j.email; S.akunPeran = j.peran; S.daftar = j.klien || [];
    S.peran = j.peran; S.kode = null; S.tab = j.peran === 'admin' ? 'klien' : 'ringkasan'; S.goal = null; S.cache = {};
    if (j.peran !== 'admin' && !S.daftar.length) { layarMasuk('Akun Anda belum terhubung ke data klien. Hubungi penasihat Anda.', 'galat'); return; }
    bacaHash(); render();
  }
  function keluarAkun() {
    sessionStorage.removeItem(KUNCI_SESI);
    try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* abaikan */ }
    S.daftar = []; S.email = '';
    layarMasuk('Anda sudah keluar.');
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tab]'); if (t) { S.tab = t.dataset.tab; render(); scrollTo(0, 0); return; }
    const b = e.target.closest('[data-buka]'); if (b) { S.kode = b.dataset.buka; S.tab = 'ringkasan'; S.goal = null; render(); scrollTo(0, 0); return; }
    const k = e.target.closest('[data-ke]'); if (k) { S.tab = k.dataset.ke; render(); scrollTo(0, 0); return; }
    const g = e.target.closest('[data-goal]'); if (g) { S.goal = g.dataset.goal; render(); }
  });

  if (DEMO) {
    // demo: daftar klien dari data/demo.json (data fiktif), "login" sebagai admin
    fetch('data/demo.json', { cache: 'no-store' }).then(r => r.json()).then(d => { S.akunPeran = 'admin'; S.daftar = d.klien; bacaHash(); render(); })
      .catch(e => { $('#isi').innerHTML = `<div class="kartu"><p class="turun">Gagal memuat data demo: ${esc(e.message)}</p></div>`; });
  } else if (sesi()?.exp > Date.now() / 1000) {
    api('/saya').then(mulaiSesi).catch(e => layarMasuk(e instanceof SesiHabis ? '' : e.message, e instanceof SesiHabis ? '' : 'galat'));
  } else {
    layarMasuk();
  }
})();
