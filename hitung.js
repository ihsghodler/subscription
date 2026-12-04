/* Mesin hitung portal klien — semua angka dalam juta rupiah.
   Metode skor goal: simulasi Monte Carlo (default 1.000 skenario), peluang goal tercapai
   + rata-rata persentase goal terpenuhi (agar besar kekurangan ikut terlihat). */
(function (root) {
  'use strict';

  // ---------- utilitas ----------
  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normal(r) { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function ym(s) { const [y, m] = s.split('-').map(Number); return y * 12 + (m - 1); }
  function ymStr(n) { const y = Math.floor(n / 12), m = n % 12 + 1; return y + '-' + String(m).padStart(2, '0'); }
  function sum(a) { return a.reduce((x, y) => x + y, 0); }
  function avg(a) { return a.length ? sum(a) / a.length : 0; }
  function pct(sorted, p) { const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }
  function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  const BOBOT_PRIORITAS = { Wajib: 3, Penting: 2, Keinginan: 1 };

  // ---------- statistik portofolio ----------
  function statAlokasi(alokasi, asumsi) {
    const kelas = Object.keys(alokasi).filter(k => alokasi[k] > 0);
    let mu = 0, varp = 0;
    for (const i of kelas) mu += alokasi[i] * asumsi.kelas_aset[i].r;
    for (const i of kelas) for (const j of kelas) {
      const rho = i === j ? 1 : (asumsi.korelasi[i + '-' + j] ?? asumsi.korelasi[j + '-' + i] ?? 0);
      varp += alokasi[i] * alokasi[j] * asumsi.kelas_aset[i].v * asumsi.kelas_aset[j].v * rho;
    }
    return { mu, sigma: Math.sqrt(varp) };
  }

  // ---------- arus kas & shadow PnL ----------
  function arusKas(k) {
    const ak = k.arus_kas, n = ak.bulan.length;
    const bulan = ak.bulan.map((b, i) => {
      const peng = ak.pengali_penjualan ? ak.pengali_penjualan[i] : 1;
      const o = { bulan: b, p: { masuk: 0, biaya: 0, pembiayaan: 0, investasi: 0 }, u: { masuk: 0, biaya: 0, pembiayaan: 0, rincian: {} }, campur: 0 };
      for (const pos of ak.pos) {
        const j = pos.jumlah * (pos.ikut_penjualan ? peng : 1);
        if (pos.objek === 'campur') {
          const ju = j * pos.porsi_usaha; o.u.biaya += ju; o.p.biaya += j - ju; o.campur += j;
          o.u.rincian['Belanja campur (porsi usaha)'] = (o.u.rincian['Belanja campur (porsi usaha)'] || 0) + ju;
          continue;
        }
        const t = pos.objek === 'usaha' ? o.u : o.p;
        if (pos.tipe === 'pendapatan') t.masuk += j; else t[pos.tipe] += j;
        if (pos.objek === 'usaha' && pos.tipe === 'biaya') t.rincian[pos.nama] = j;
      }
      o.u.labaKas = o.u.masuk - o.u.biaya;
      o.rekening = o.p.masuk + o.u.masuk - (o.p.biaya + o.p.pembiayaan + o.p.investasi + o.u.biaya + o.u.pembiayaan);
      return o;
    });
    const bayangan = ak.biaya_bayangan || [];
    const totalBayangan = sum(bayangan.map(b => b.per_bulan));
    const gajiWajar = (bayangan.find(b => /gaji/i.test(b.nama)) || { per_bulan: 0 }).per_bulan;
    bulan.forEach(o => {
      o.u.labaEkonomis = o.u.labaKas - totalBayangan;
      o.rumahTanggaRiil = o.p.masuk + (k.profil.punya_usaha ? gajiWajar : 0) - o.p.biaya - o.p.pembiayaan - o.p.investasi;
    });
    const r = f => avg(bulan.map(f));
    const rata = {
      pMasuk: r(o => o.p.masuk), pBiaya: r(o => o.p.biaya), pPembiayaan: r(o => o.p.pembiayaan), pInvestasi: r(o => o.p.investasi),
      uMasuk: r(o => o.u.masuk), uBiaya: r(o => o.u.biaya), uPembiayaan: r(o => o.u.pembiayaan),
      labaKas: r(o => o.u.labaKas), labaEkonomis: r(o => o.u.labaEkonomis), rekening: r(o => o.rekening),
      rumahTanggaRiil: r(o => o.rumahTanggaRiil), campur: r(o => o.campur)
    };
    rata.pengeluaranPribadi = rata.pBiaya + rata.pPembiayaan;          // dasar dana darurat
    rata.penghasilanRiil = rata.pMasuk + (k.profil.punya_usaha ? rata.labaKas : 0);
    // jembatan laba kas -> laba ekonomis (rata-rata bulanan)
    const rincianU = {};
    bulan.forEach(o => { for (const [nm, v] of Object.entries(o.u.rincian)) rincianU[nm] = (rincianU[nm] || 0) + v / n; });
    return { bulan, rata, bayangan, totalBayangan, gajiWajar, rincianU };
  }

  // ---------- target goal ----------
  function targetGoal(g, k, bulanKe, ak) {
    const th = bulanKe / 12, a = k.asumsi;
    if (g.jenis === 'darurat') return g.bulan_pengeluaran * ak.rata.pengeluaranPribadi * Math.pow(1 + a.inflasi_umum, th);
    if (g.jenis === 'pensiun') {
      const tahunan = g.pengeluaran_bulanan_kini * 12 * Math.pow(1 + a.inflasi_umum, th);
      const rr = (1 + g.imbal_masa_pensiun) / (1 + a.inflasi_umum) - 1, n = g.lama_pensiun_tahun;
      return tahunan * (1 - Math.pow(1 + rr, -n)) / rr * (1 + rr);
    }
    return g.biaya_kini * Math.pow(1 + (a[g.inflasi] ?? a.inflasi_umum), th);
  }

  // ---------- simulasi satu goal ----------
  function simulasi(g, k, ak, opt) {
    opt = opt || {};
    const n = opt.n || k.asumsi.simulasi || 1000;
    const mulai = ym(k.profil.tanggal_data.slice(0, 7));
    const M = Math.max(1, ym(g.target_tanggal) - mulai);
    const target = targetGoal(g, k, M, ak);
    const setoran = opt.setoran ?? g.setoran_bulanan;
    const naik = k.asumsi.kenaikan_setoran || 0;
    const { mu, sigma } = statAlokasi(g.alokasi, k.asumsi);
    const drift = Math.log(1 + mu) / 12 - sigma * sigma / 24, sd = sigma / Math.sqrt(12);
    const r = rng(hashStr(k.kode + g.id));
    const titik = []; for (let m = 12; m < M; m += 12) titik.push(m); titik.push(M);
    const simpan = opt.ringan ? null : titik.map(() => new Float64Array(n));
    let sukses = 0, capai = 0; const akhir = new Float64Array(n);
    for (let s = 0; s < n; s++) {
      let bal = g.terkumpul, ti = 0;
      for (let m = 1; m <= M; m++) {
        bal += setoran * Math.pow(1 + naik, Math.floor((m - 1) / 12));
        bal *= Math.exp(drift + sd * normal(r));
        if (simpan && m === titik[ti]) { simpan[ti][s] = bal; ti++; }
      }
      akhir[s] = bal;
      if (bal >= target) sukses++;
      capai += Math.min(bal / target, 1);
    }
    const hasil = { goal: g, target, M, setoran, prob: sukses / n, capai: capai / n, mu, sigma };
    if (simpan) {
      hasil.jalur = [{ bulan: ymStr(mulai), p10: g.terkumpul, p50: g.terkumpul, p90: g.terkumpul }]
        .concat(titik.map((m, i) => { const a = Array.from(simpan[i]).sort((x, y) => x - y); return { bulan: ymStr(mulai + m), p10: pct(a, 0.1), p50: pct(a, 0.5), p90: pct(a, 0.9) }; }));
      const srt = Array.from(akhir).sort((x, y) => x - y); hasil.median = pct(srt, 0.5); hasil.p10 = pct(srt, 0.1);
    }
    return hasil;
  }

  // setoran bulanan yang dibutuhkan agar peluang >= sasaran (bisection, angka acak sama)
  function setoranDibutuhkan(g, k, ak, sasaran) {
    sasaran = sasaran || 0.8;
    const f = s => simulasi(g, k, ak, { n: 300, setoran: s, ringan: true }).prob;
    if (f(g.setoran_bulanan) >= sasaran) return g.setoran_bulanan;
    let lo = g.setoran_bulanan, hi = Math.max(1, g.setoran_bulanan * 2);
    while (f(hi) < sasaran && hi < 1e4) hi *= 2;
    for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (f(mid) >= sasaran) hi = mid; else lo = mid; }
    return hi;
  }

  function zona(p) {
    if (p >= 0.9) return { kode: 'lebih', label: 'Di atas zona aman', status: 'good', ikon: '▲' };
    if (p >= 0.75) return { kode: 'aman', label: 'Zona aman', status: 'good', ikon: '✓' };
    if (p >= 0.6) return { kode: 'perhatian', label: 'Perlu perhatian', status: 'warning', ikon: '!' };
    return { kode: 'risiko', label: 'Berisiko', status: 'critical', ikon: '✕' };
  }

  // ---------- neraca & rasio ----------
  function portofolio(k) {
    const pf = k.portofolio, ips = k.ips;
    const posisi = pf.posisi.map(p => ({ ...p, nilai: p.unit * p.harga_kini, modal: p.unit * p.harga_beli }));
    const total = sum(posisi.map(p => p.nilai));
    posisi.forEach(p => { p.bobot = p.nilai / total; p.untung = p.nilai - p.modal; p.untungPct = p.modal ? p.untung / p.modal : 0; });
    const kelas = ips.alokasi.map(a => {
      const nilai = sum(posisi.filter(p => p.kelas === a.kelas).map(p => p.nilai));
      const bobot = nilai / total;
      return { ...a, label: k.asumsi.kelas_aset[a.kelas].label, nilai, bobot, status: bobot < a.min ? 'bawah' : bobot > a.maks ? 'atas' : 'ok' };
    });
    const emiten = posisi.filter(p => p.satuan === 'lembar');
    const konsentrasi = emiten.filter(p => p.bobot > (ips.maks_per_emiten || 1));
    const rw = pf.riwayat, awal = rw[0], akhir = rw[rw.length - 1];
    return {
      posisi, total, kelas, konsentrasi,
      modal: sum(posisi.map(p => p.modal)),
      imbal: akhir[2] / awal[2] - 1, imbalPatokan: akhir[3] / awal[3] - 1,
      perluRebalancing: kelas.some(c => c.status !== 'ok'),
      statIps: statAlokasi(Object.fromEntries(ips.alokasi.map(a => [a.kelas, a.target])), k.asumsi)
    };
  }

  function neraca(k, ak, pf) {
    const val = a => a.nilai === 'portofolio' ? pf.total : a.nilai;
    const aset = k.neraca.aset.map(a => ({ ...a, v: val(a) })), liab = k.neraca.liabilitas.map(l => ({ ...l, v: l.nilai }));
    const t = (arr, obj) => sum(arr.filter(x => !obj || x.objek === obj).map(x => x.v));
    const o = {
      aset, liab,
      asetP: t(aset, 'pribadi'), asetU: t(aset, 'usaha'), liabP: t(liab, 'pribadi'), liabU: t(liab, 'usaha'),
      likuidP: sum(aset.filter(a => a.likuid && a.objek === 'pribadi').map(a => a.v)),
      investasi: sum(aset.filter(a => a.investasi).map(a => a.v)),
      cicilan: sum(liab.map(l => l.cicilan_bulanan || 0))
    };
    o.asetTotal = o.asetP + o.asetU; o.liabTotal = o.liabP + o.liabU;
    o.bersihP = o.asetP - o.liabP; o.bersihU = o.asetU - o.liabU; o.bersih = o.asetTotal - o.liabTotal;
    const R = ak.rata;
    o.rasio = [
      { nama: 'Dana darurat', nilai: o.likuidP / R.pengeluaranPribadi, satuan: 'bulan', sasaran: '≥ 6 bulan', status: o.likuidP / R.pengeluaranPribadi >= 6 ? 'good' : o.likuidP / R.pengeluaranPribadi >= 3 ? 'warning' : 'critical', arti: 'Berapa bulan pengeluaran rumah tangga bisa ditutup aset likuid.' },
      { nama: 'Cicilan terhadap penghasilan', nilai: o.cicilan / R.penghasilanRiil, satuan: '%', sasaran: '≤ 35%', status: o.cicilan / R.penghasilanRiil <= 0.30 ? 'good' : o.cicilan / R.penghasilanRiil <= 0.35 ? 'warning' : 'serious', arti: 'Porsi penghasilan riil (gaji + laba kas usaha) untuk cicilan.' },
      { nama: 'Rasio menabung & investasi', nilai: R.pInvestasi / R.penghasilanRiil, satuan: '%', sasaran: '≥ 10%', status: R.pInvestasi / R.penghasilanRiil >= 0.15 ? 'good' : R.pInvestasi / R.penghasilanRiil >= 0.10 ? 'warning' : 'serious', arti: 'Setoran investasi rutin dibanding penghasilan riil.' },
      { nama: 'Utang terhadap aset', nilai: o.liabTotal / o.asetTotal, satuan: '%', sasaran: '≤ 50%', status: o.liabTotal / o.asetTotal <= 0.5 ? 'good' : 'serious', arti: 'Seberapa besar aset dibiayai utang.' },
      { nama: 'Aset investasi terhadap kekayaan bersih', nilai: (o.investasi + o.likuidP) / o.bersih, satuan: '%', sasaran: '≥ 25%, naik seiring usia', status: (o.investasi + o.likuidP) / o.bersih >= 0.25 ? 'good' : 'warning', arti: 'Bagian kekayaan yang bisa tumbuh dan dicairkan untuk goal.' }
    ];
    return o;
  }

  // proyeksi kekayaan bersih 10 tahun: dasar vs rekomendasi
  function proyeksi(k, ak, pf, nr, tahun) {
    tahun = tahun || 10;
    const mu = pf.statIps.mu, g = k.neraca.pertumbuhan, rek = k.neraca.rekomendasi;
    const tahunAwal = Number(k.profil.tanggal_data.slice(0, 4));
    function jalan(tambahan) {
      let inv = pf.total + nr.likuidP;
      let prop = sum(nr.aset.filter(a => a.properti).map(a => a.v));
      let kend = sum(nr.aset.filter(a => a.kendaraan).map(a => a.v));
      const lain = sum(nr.aset.filter(a => !a.properti && !a.kendaraan && !a.likuid && !a.investasi).map(a => a.v)) + sum(nr.aset.filter(a => a.likuid && a.objek === 'usaha').map(a => a.v));
      const tabungan = (ak.rata.pInvestasi + Math.min(ak.rata.rekening, 0) + tambahan) * 12;
      const out = [];
      for (let t = 0; t <= tahun; t++) {
        const utang = sum(nr.liab.map(l => l.sisa_bulan ? Math.max(0, l.v * (1 - (t * 12) / l.sisa_bulan)) : (t === 0 ? l.v : 0)));
        out.push({ tahun: tahunAwal + t, nilai: inv + prop + kend + lain - utang });
        inv = inv * (1 + mu) + tabungan; prop *= 1 + g.properti; kend *= 1 + g.kendaraan;
      }
      return out;
    }
    return { dasar: jalan(0), rekomendasi: jalan(rek ? rek.tambahan_tabungan_bulanan : 0), mu };
  }

  // ---------- asuransi ----------
  function asuransi(k) {
    return k.asuransi.kebutuhan.map(x => {
      const butuh = Math.max(0, sum(x.kebutuhan_komponen.map(c => c[1])));
      const punya = sum(x.pertanggungan.map(c => c[1]));
      return { ...x, butuh, punya, kurang: Math.max(0, butuh - punya), rasio: butuh ? Math.min(punya / butuh, 1.5) : 1 };
    });
  }

  // ---------- hambatan besar ----------
  const URUT = { critical: 0, serious: 1, warning: 2 };
  function hambatan(k, H) {
    const out = [], R = H.ak.rata;
    H.goals.forEach(h => {
      const g = h.goal;
      if (h.prob < 0.6 && g.prioritas !== 'Keinginan' && g.jenis !== 'darurat') {
        out.push({ status: g.prioritas === 'Wajib' ? 'critical' : 'serious', judul: g.nama + ': peluang tercapai ' + Math.round(h.prob * 100) + '%',
          isi: 'Butuh setoran ' + rp(h.setoranPerlu) + '/bulan (kini ' + rp(g.setoran_bulanan) + ') agar masuk zona aman 80%.', halaman: 'goals', dampak: h.target - (h.median ?? 0) });
      }
    });
    const dd = H.nr.rasio[0];
    if (dd.status !== 'good') out.push({ status: dd.status, judul: 'Dana darurat hanya ' + dd.nilai.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' bulan', isi: 'Sasaran 6 bulan pengeluaran (' + rp(6 * R.pengeluaranPribadi) + '). Bila penghasilan berhenti, portofolio goal ikut terpakai.', halaman: 'keuangan' });
    const dsr = H.nr.rasio[1];
    if (dsr.status !== 'good') {
      const lunas = H.nr.liab.filter(l => l.cicilan_bulanan && l.sisa_bulan).sort((a, b) => a.sisa_bulan - b.sisa_bulan)[0];
      const mulai = ym(k.profil.tanggal_data.slice(0, 7));
      out.push({ status: dsr.status, judul: 'Cicilan ' + Math.round(dsr.nilai * 100) + '% dari penghasilan riil', isi: 'Batas sehat 35%. Hindari utang baru' + (lunas ? '; ' + lunas.nama.replace(/\s*\(.*\)/, '').toLowerCase() + ' lunas ' + ymStr(mulai + lunas.sisa_bulan) + ' dan memberi ruang ' + rp(lunas.cicilan_bulanan) + '/bulan.' : '.'), halaman: 'keuangan' });
    }
    if (k.profil.punya_usaha) {
      if (R.rumahTanggaRiil < 0) out.push({ status: 'serious', judul: 'Rumah tangga defisit ' + rp(-R.rumahTanggaRiil) + '/bulan bila usaha dipisah', isi: 'Pengeluaran keluarga ditutup laba kafe yang seharusnya jadi gaji pemilik dan modal usaha.', halaman: 'keuangan' });
      if (R.campur > 0) out.push({ status: 'warning', judul: 'Keuangan usaha dan rumah tangga tercampur', isi: rp(R.campur) + '/bulan belanja campur. Pisahkan rekening usaha dan tetapkan gaji pemilik.', halaman: 'keuangan' });
    }
    H.asr.filter(a => a.kurang > 0 && /Jiwa|Kesehatan|kritis|Cacat/i.test(a.jenis)).sort((a, b) => b.kurang - a.kurang).slice(0, 2).forEach(a =>
      out.push({ status: a.punya === 0 || a.rasio < 0.5 ? 'serious' : 'warning', judul: 'Kekurangan perlindungan ' + a.jenis, isi: 'Butuh ' + rp(a.butuh) + ', tersedia ' + rp(a.punya) + '. Kurang ' + rp(a.kurang) + '.', halaman: 'asuransi' }));
    H.pf.kelas.filter(c => c.status !== 'ok').forEach(c => out.push({ status: 'warning', judul: c.label + ' ' + Math.round(c.bobot * 100) + '%, di luar batas IPS', isi: 'Batas ' + Math.round(c.min * 100) + '–' + Math.round(c.maks * 100) + '%. Arahkan setoran baru untuk menyeimbangkan.', halaman: 'portofolio' }));
    H.pf.konsentrasi.forEach(p => out.push({ status: 'warning', judul: p.instrumen + ' ' + Math.round(p.bobot * 100) + '% portofolio', isi: 'Melebihi batas per emiten di IPS.', halaman: 'portofolio' }));
    return out.sort((a, b) => URUT[a.status] - URUT[b.status]);
  }

  // ---------- hitung semua untuk satu klien ----------
  function hitungKlien(k) {
    const ak = arusKas(k), pf = portofolio(k), nr = neraca(k, ak, pf);
    const goals = k.goals.map(g => {
      const h = simulasi(g, k, ak);
      h.zona = zona(h.prob);
      h.setoranPerlu = h.prob >= 0.8 ? g.setoran_bulanan : setoranDibutuhkan(g, k, ak, 0.8);
      if (h.prob < 0.8) h.jalurPerbaikan = simulasi(g, k, ak, { n: 400, setoran: h.setoranPerlu }).jalur;
      return h;
    });
    const bobot = sum(goals.map(h => BOBOT_PRIORITAS[h.goal.prioritas]));
    const skor = Math.round(100 * sum(goals.map(h => h.prob * BOBOT_PRIORITAS[h.goal.prioritas])) / bobot);
    const H = { k, ak, pf, nr, goals, skor, asr: asuransi(k) };
    H.proy = proyeksi(k, ak, pf, nr);
    H.hambatan = hambatan(k, H);
    H.zonaSkor = zona(skor / 100);
    // skor rata-rata tidak boleh menutupi goal wajib yang berisiko
    if (goals.some(h => h.goal.prioritas === 'Wajib' && h.zona.kode === 'risiko') && skor >= 60)
      H.zonaSkor = { ...zona(0.6), label: 'Perlu perhatian (ada goal wajib berisiko)' };
    return H;
  }

  // ---------- format ----------
  function rp(jt, opt) {
    if (jt == null || isNaN(jt)) return '–';
    if (jt === 0) return 'Rp 0';
    const neg = jt < 0, a = Math.abs(jt); let s;
    if (a >= 1000) s = (a / 1000).toLocaleString('id-ID', { maximumFractionDigits: a >= 10000 ? 1 : 2 }) + ' M';
    else if (a >= 1) s = a.toLocaleString('id-ID', { maximumFractionDigits: a >= 100 ? 0 : 1 }) + ' jt';
    else s = Math.round(a * 1000).toLocaleString('id-ID') + ' rb';
    return (neg ? '−' : (opt && opt.tanda ? '+' : '')) + 'Rp ' + s;
  }

  root.PH = { hitungKlien, simulasi, statAlokasi, zona, rp, ym, ymStr, sum, avg };
})(typeof window !== 'undefined' ? window : globalThis);
