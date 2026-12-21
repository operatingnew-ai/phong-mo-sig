/** GOOGLE APPS SCRIPT – LƯU DỮ LIỆU WEB THEO DÕI VẬN HÀNH PHÒNG MỔ VÀO GOOGLE SHEETS (phiên bản 4.7 – đi cùng web v29)
 *  - Tab "Data": kho dữ liệu kỹ thuật (web đọc/ghi), mỗi dòng là một bản ghi dạng JSON.
 *  - Các tab "Lịch mổ", "Nhiệt độ - Độ ẩm", "Bảng kiểm", "Thành viên", "Báo cáo đã lưu": bảng dễ đọc, tự cập nhật.
 *    Khi đổi cột (VD thêm BS phụ 1, BS phụ 2, Ghi chú), tab tương ứng TỰ DỰNG LẠI ở lần lưu kế tiếp.
 *    Muốn dựng lại ngay tất cả: chọn hàm rebuildViews > Chạy.
 *  - Nhắc nhở qua email (tùy chọn): điền REMIND_EMAILS bên dưới, chọn hàm setupReminders > Chạy 1 lần (cấp quyền khi được hỏi).
 *  4.1: thêm đường gửi dự phòng (JSONP) cho mạng bệnh viện chặn kiểu gửi thường; trả giờ máy chủ để sửa lệch đồng hồ; nhiệt độ – độ ẩm tách ca sáng / ca chiều.
 *  4.2: thêm thông báo điện thoại qua app ntfy (NTFY_TOPIC) lúc 08:00 và 16:00.
 *  4.3: sửa ngày bị Sheets đổi thành "Wed Dec 09 2026…" (ca mổ không hiện trên web). Sau khi triển khai, chạy hàm rebuildViews 1 lần.
 *  4.4: tab Lịch mổ thêm Bắt đầu PT (rạch da), Kết thúc PT và thời gian từng giai đoạn.
 *  4.5: thêm tab "Bảng kiểm dụng cụ" (PM1, PM2) + nhắc việc bảng kiểm dụng cụ từ DC_FROM.
 *  4.6: tab Bảng kiểm dụng cụ ghi ✔ = Đạt, ✘ = Không đạt (trước là X / F).
 *  4.7: tab Lịch mổ thêm cột KTV hồi tỉnh; các tab bảng kiểm / nhiệt độ thêm cột Người sửa (mỗi ca chỉ 1 lượt, chỉ được sửa / bổ sung).
 *  Dán toàn bộ file vào Apps Script > Lưu > Triển khai > Quản lý các bản triển khai > bút chì > Phiên bản mới > Triển khai.
 */
const SHEET = 'Data';
const KEY = 'sig2026';   // mã bảo mật – phải giống mã trong web. Để '' nếu không dùng.
const REMIND_EMAILS = '';  // email nhận nhắc việc, nhiều email cách nhau dấu phẩy. Để '' = gửi cho tài khoản sở hữu script.
const WEB_URL = 'https://checklistphongmosig.netlify.app/';   // link web chèn vào email / thông báo nhắc
const NTFY_TOPIC = 'sig-pm-hj79wuvgj0j3';   // kênh thông báo điện thoại (app ntfy) – phải giống CONFIG.NTFY_TOPIC trong web. Để '' nếu không dùng.
const TZ = 'Asia/Ho_Chi_Minh';
const CABS = {tienme: 'Tủ thuốc phòng tiền mê', hoitinh: 'Tủ thuốc phòng hồi tỉnh', tulanh: 'Tủ lạnh đựng thuốc'};
const LOCS = {pm1: 'PHÒNG MỔ 01', pm2: 'PHÒNG MỔ 02', tm: 'PHÒNG TIỀN MÊ', ht: 'PHÒNG HỒI TỈNH'};
const SHIFTS = {t1: 'Ca sáng', t2: 'Ca chiều'};
const ENV_2SHIFT_FROM = '2026-12-08';
// Bảng kiểm dụng cụ (web v22): thiết bị từng phòng – giữ giống CONFIG.DC_ROOMS trong web
const DC_DEVS = {pm1: ['Máy đốt Covidien','Hệ thống hút','Đèn mổ','Máy khoan Medtronic','Kính hiển vi'], pm2: ['Máy đốt Emed 1','Máy đốt Emed 2','Máy nội soi','Hệ thống máy hút','Đèn mổ']};
const DC_FROM = '2026-12-09';   // từ ngày này nhắc bảng kiểm dụng cụ
function DC_DEVS_HEAD_() { const h = []; for (let i = 1; i <= 5; i++) h.push('Thiết bị ' + i, 'TB' + i + ' hoạt động', 'TB' + i + ' vệ sinh'); return h; }   // từ ngày này nhiệt độ – độ ẩm đo 2 ca/ngày
// Ca của 1 lần đo nhiệt độ – độ ẩm: theo lựa chọn trên web (bản cũ chưa có thì suy theo giờ đo: trước 12:00 = ca sáng)
const envShift_ = r => { const d = r.data || {}; return d.shift === 'chieu' ? 't2' : d.shift === 'sang' ? 't1' : (String(d.time || '') < '12:00' ? 't1' : 't2'); };
const fmtVN_ = s => s ? String(s).split('-').reverse().join('/') : '';
// Dấu * = làm bổ sung: ngày ghi thực tế (entD) sau ngày thực hiện
const late_ = r => { const d = r.data || {}; return d.entD && d.entD > r.date ? '* ghi ngày ' + fmtVN_(d.entD) : ''; };
const rolesTxt_ = d => Array.isArray(d.roles) && d.roles.length ? d.roles.join(', ') : (d.role || '');
// số phút giữa 2 mốc giờ HH:mm (qua nửa đêm vẫn đúng)
const mins_ = (a, b) => { const p = s => /^\d{1,2}:\d{2}/.test(String(s || '')) ? +String(s).split(':')[0] * 60 + +String(s).split(':')[1] : null, x = p(a), y = p(b); if (x === null || y === null) return ''; let m = y - x; if (m < 0) m += 1440; return m; };
const VIEWS = {
  surg: {name: 'Lịch mổ', head: ['Ngày','Giờ vào PM','Bắt đầu PT (rạch da)','Kết thúc PT','Giờ ra PM','Chờ rạch da (phút)','Thời gian PT (phút)','Thoát mê → ra PM (phút)','Phòng mổ','PID','Tên PP phẫu thuật','Chuyên khoa','PP vô cảm','BS PT','BS phụ 1','BS phụ 2','BS GM','KTV GM','ĐD dụng cụ 1','ĐD dụng cụ 2','KTV hồi tỉnh','Ghi chú'],
    row: r => { const d = r.data || {}; return [r.date, d.tin, d.tcut, d.tend, d.tout, mins_(d.tin, d.tcut), mins_(d.tcut, d.tend), mins_(d.tend, d.tout), d.room, d.pid, d.proc, d.spec, d.anes, d.surgeon, d.as1, d.as2, d.ad, d.at, d.dc1 || d.tools || '', d.dc2, d.hs || '', d.note]; }},
  env: {name: 'Nhiệt độ - Độ ẩm', head: ['Ngày','Ca','Giờ','Tủ','Nhiệt độ (°C)','Độ ẩm (%)','Người ghi','Đã xử trí','Cách xử trí','Làm bổ sung','Người sửa'],
    row: r => { const d = r.data || {}; return [r.date, SHIFTS[envShift_(r)], d.time, CABS[d.cab] || d.cab, d.temp, d.hum, d.staff, d.handled ? 'Đã xử trí' : '', d.hn, late_(r), ed_(d.eb, d.ebt)]; }},
  check: {name: 'Bảng kiểm', head: ['Ngày','Vị trí','Giờ ca sáng','Giờ ca chiều','NV đầu ngày','NV cuối ngày','Người kiểm tra','Số ô Đạt','Số ô Không đạt','Ghi nhận bất thường','Tình trạng xử trí','Làm bổ sung','Người sửa ca sáng','Người sửa ca chiều'],
    row: r => { const d = r.data || {}; let ok = 0, ng = 0; Object.keys(d.items || {}).forEach(k => ((d.items[k] || {}).c || []).forEach(v => { if (v === 'ok') ok++; else if (v === 'ng') ng++; })); const a = d.abn || {};
      return [r.date, LOCS[d.loc] || d.loc, d.t1, d.t2, d.nv1, d.nv2, d.kt, ok, ng, a.text || '', a.text ? (a.h ? 'Đã xử trí' : 'Chưa xử trí') : '', late_(r), ed_(d.eb1, d.ebt1), ed_(d.eb2, d.ebt2)]; }},
  dc: {name: 'Bảng kiểm dụng cụ', head: ['Ngày','Phòng','Ca','Giờ','Nhiệt độ (°C)','Độ ẩm (%)','Áp lực (Pa)','Bề mặt sàn'].concat(DC_DEVS_HEAD_()).concat(['Người thực hiện','Ghi chú','Bất thường đã xử trí','Cách xử trí','Làm bổ sung','Người sửa']),
    row: r => { const d = r.data || {}, xf = v => v === 'ok' ? '✔' : v === 'ng' ? '✘' : '', dv = d.dev || {}, out = [];
      for (let i = 0; i < 5; i++) { const y = dv[i] || {}; out.push(((DC_DEVS[d.room] || [])[i] || ''), xf(y.a), xf(y.v)); }
      return [r.date, LOCS[d.room] || d.room, d.shift === 'chieu' ? 'Ca chiều' : 'Ca sáng', d.time, d.temp, d.hum, d.pa, xf(d.floor)].concat(out).concat([d.staff || '', d.note || '', d.h ? 'Đã xử trí' : '', d.hn || '', late_(r), ed_(d.eb, d.ebt)]); }},
  member: {name: 'Thành viên', head: ['Họ và tên','Chức vụ'], row: r => [(r.data || {}).name, rolesTxt_(r.data || {})]},
  report: {name: 'Báo cáo đã lưu', head: ['Từ ngày','Đến ngày','Tiêu đề','Người lập','Lưu lúc'],
    row: r => { const d = r.data || {}; return [d.from, d.to, d.title, d.by, d.created ? Utilities.formatDate(new Date(d.created), TZ, 'dd/MM/yyyy HH:mm') : '']; }}
};

function sh_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.appendRow(['id','type','date','updated','deleted','json']);
    s.setFrozenRows(1);
    s.getRange('A:A').setNumberFormat('@');
    s.getRange('C:C').setNumberFormat('@');
  } else if (s.getLastRow() === 0) {          // tab Data tồn tại nhưng bị xóa trắng: dựng lại dòng tiêu đề
    s.appendRow(['id','type','date','updated','deleted','json']);
    s.setFrozenRows(1);
  }
  return s;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ok_(k) { return !KEY || k === KEY; }
// Ngày luôn ở dạng yyyy-MM-dd (giờ VN). Sửa cả dữ liệu cũ bị Sheets đổi thành "Wed Dec 09 2026 00:00:00 GMT+0700…"
function ed_(by, at) { return by ? by + (at ? ' (' + Utilities.formatDate(new Date(+at), TZ, 'dd/MM HH:mm') + ')' : '') : ''; }
function fmtDate_(d) {
  if (d instanceof Date) return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  const s = String(d == null ? '' : d).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const x = new Date(s);
  return isNaN(x) ? s : Utilities.formatDate(x, TZ, 'yyyy-MM-dd');
}
function toRec_(r) {
  const o = JSON.parse(r[5] || '{}');
  if (o && o.id && o.type && o.data !== undefined) { o.date = fmtDate_(o.date); return o; }
  return {id: String(r[0]), type: r[1], date: fmtDate_(r[2]), updated: Number(r[3]), deleted: r[4] === true || r[4] === 'TRUE', data: o};
}
function allRecs_() {
  const out = [];
  sh_().getDataRange().getValues().slice(1).forEach(r => { if (!r[0]) return; try { out.push(toRec_(r)); } catch (e) {} });
  return out;
}
const viewRow_ = (v, rec) => [String(rec.id)].concat(v.row(rec).map(x => x == null ? '' : String(x)));

// Dựng lại toàn bộ 1 tab dễ đọc từ tab Data (ghi 1 lần, nhanh)
function rebuildView_(type, recs) {
  const v = VIEWS[type]; if (!v) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet(), hd = ['id'].concat(v.head);
  let s = ss.getSheetByName(v.name);
  if (s) s.clear(); else s = ss.insertSheet(v.name);
  const rows = [hd];
  (recs || allRecs_()).forEach(rec => { try { if (rec.type === type && !rec.deleted) rows.push(viewRow_(v, rec)); } catch (e) {} });
  const rg = s.getRange(1, 1, rows.length, hd.length);
  rg.setNumberFormat('@'); rg.setValues(rows);
  s.setFrozenRows(1); s.hideColumns(1);
}
// Ghi 1 dòng dễ đọc vào tab tương ứng (lỗi ở đây không ảnh hưởng việc lưu dữ liệu chính)
function mirror_(rec) {
  try {
    const v = VIEWS[rec.type]; if (!v) return;
    const ss = SpreadsheetApp.getActiveSpreadsheet(), hd = ['id'].concat(v.head);
    const s = ss.getSheetByName(v.name);
    // Chưa có tab, hoặc cột đã thay đổi so với phiên bản trước -> dựng lại cả tab cho thẳng cột
    if (!s || s.getLastRow() === 0 ||
        s.getRange(1, 1, 1, hd.length).getValues()[0].map(String).join('|') !== hd.join('|')) { rebuildView_(rec.type); return; }
    const n = s.getLastRow(), ids = s.getRange(1, 1, n, 1).getValues().map(r => String(r[0])), i = ids.indexOf(String(rec.id));
    if (rec.deleted) { if (i > 0) s.deleteRow(i + 1); return; }
    const row = viewRow_(v, rec);
    if (i > 0) s.getRange(i + 1, 1, 1, row.length).setValues([row]); else s.appendRow(row);
  } catch (err) { console.log('mirror error: ' + err); }
}
// Chạy thủ công (chọn hàm rebuildViews > Chạy) để dựng lại tất cả các tab dễ đọc từ dữ liệu trong tab Data
function rebuildViews() {
  const recs = allRecs_();
  Object.keys(VIEWS).forEach(k => rebuildView_(k, recs));
}

// Trả JSON, hoặc JSONP (khi web gửi ?callback=...) – đường dự phòng cho mạng/proxy bệnh viện chặn kiểu gửi thông thường
function out_(o, cb) {
  if (cb && /^[A-Za-z_$][\w$]{0,60}$/.test(cb))
    return ContentService.createTextOutput(cb + '(' + JSON.stringify(o) + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return json_(o);
}
function doGet(e) {
  const p = (e && e.parameter) || {}, cb = p.callback;
  if (!ok_(p.key)) return out_({error: 'unauthorized'}, cb);
  if (p.action === 'upsert' && p.rec) {
    let rec; try { rec = JSON.parse(p.rec); } catch (err) { return out_({error: 'bad rec'}, cb); }
    const r = upsert_(rec);
    return out_(r === 'ok' ? {ok: true, now: Date.now()} : {error: r}, cb);
  }
  return out_({records: allRecs_(), now: Date.now()}, cb);
}

function upsert_(rec) {
  if (!rec || !rec.id || !rec.type) return 'error: bản ghi không hợp lệ';
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(20000); locked = true;
    const s = sh_();
    const n = s.getLastRow();
    const ids = n > 0 ? s.getRange(1, 1, n, 1).getValues().map(r => String(r[0])) : [];
    rec.date = fmtDate_(rec.date);
    const row = [rec.id, rec.type, rec.date, rec.updated, !!rec.deleted, JSON.stringify(rec)];
    s.getRange('A:C').setNumberFormat('@');   // giữ id & ngày dạng chữ, không để Sheets tự đổi thành ngày tháng
    const i = ids.indexOf(String(rec.id));
    if (i > 0) s.getRange(i + 1, 1, 1, 6).setValues([row]); else s.appendRow(row);
    mirror_(rec);
    return 'ok';
  } catch (err) {
    return 'error: ' + err.message;
  } finally { if (locked) lock.releaseLock(); }
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return ContentService.createTextOutput('error: yêu cầu không hợp lệ'); }
  if (!ok_(body.key)) return ContentService.createTextOutput('unauthorized');
  return ContentService.createTextOutput(upsert_(body.rec));
}

/* ================= NHẮC VIỆC QUA EMAIL (tùy chọn) =================
 * Cài: chọn hàm setupReminders > Chạy (1 lần) > cấp quyền. Email tự gửi khoảng 08:00 và 16:00 hằng ngày (giờ VN):
 *   08:00 – việc hôm qua còn thiếu (cần làm bổ sung) + danh sách việc cần làm hôm nay;
 *   16:00 – việc hôm nay vẫn chưa làm. Ngừng: chạy hàm stopReminders. Thử ngay: chạy hàm dailyReminder.
 */
function vnDate_(offsetDays) { return Utilities.formatDate(new Date(Date.now() + (offsetDays || 0) * 864e5), TZ, 'yyyy-MM-dd'); }
function missing_(recs, date) {
  const m = [], live = recs.filter(x => !x.deleted && x.date === date);
  Object.keys(LOCS).forEach(l => {
    const r = live.find(x => x.type === 'check' && (x.data || {}).loc === l);
    Object.keys(SHIFTS).forEach(f => { if (!r || !(r.data || {})[f]) m.push('Bảng kiểm ' + LOCS[l] + ' – ' + SHIFTS[f]); });
  });
  if (date >= DC_FROM) Object.keys(DC_DEVS).forEach(rm => Object.keys(SHIFTS).forEach(f => { if (!live.some(x => x.type === 'dc' && (x.data || {}).room === rm && ((x.data || {}).shift === 'chieu' ? 't2' : 't1') === f)) m.push('Bảng kiểm dụng cụ ' + LOCS[rm] + ' – ' + SHIFTS[f]); }));
  Object.keys(CABS).forEach(c => Object.keys(SHIFTS).forEach(f => { if (f === 't2' && date < ENV_2SHIFT_FROM) return; if (!live.some(x => x.type === 'env' && (x.data || {}).cab === c && (envShift_(x) === f || date < ENV_2SHIFT_FROM))) m.push('Nhiệt độ – độ ẩm ' + CABS[c] + ' – ' + SHIFTS[f]); }));
  return m;
}
function dailyReminder() {
  const recs = allRecs_(), t = vnDate_(0), y = vnDate_(-1);
  const used = recs.some(r => !r.deleted && (r.type === 'check' || r.type === 'env' || r.type === 'dc') && r.date <= y);   // hệ thống đã dùng từ hôm qua trở về trước
  const morning = Number(Utilities.formatDate(new Date(), TZ, 'H')) < 12;   // lượt 08:00
  const mt = missing_(recs, t), my = used && morning ? missing_(recs, y) : [];
  if (!mt.length && !my.length) return;
  let body = 'NHẮC VIỆC – THEO DÕI VẬN HÀNH PHÒNG MỔ SIG\n\n';
  if (my.length) body += 'HÔM QUA (' + fmtVN_(y) + ') CÒN THIẾU – cần làm bổ sung (sẽ được đánh dấu *):\n- ' + my.join('\n- ') + '\n\n';
  if (mt.length) body += (morning ? 'VIỆC CẦN LÀM HÔM NAY (' : 'HÔM NAY (') + fmtVN_(t) + (morning ? '):\n- ' : ') CHƯA THỰC HIỆN:\n- ') + mt.join('\n- ') + '\n\n';
  body += 'Vui lòng mở web theo dõi để cập nhật.' + (WEB_URL ? '\n' + WEB_URL : '');
  const subj = morning ? (my.length ? 'hôm qua còn thiếu ' + my.length + ' mục · ' : '') + 'việc hôm nay: ' + mt.length + ' mục'
                       : 'hôm nay còn ' + mt.length + ' mục chưa làm';
  if (NTFY_TOPIC) {   // thông báo điện thoại (app ntfy): chỉ gồm việc chưa làm, không có thông tin bệnh nhân
    try {
      const lines = (my.length ? ['Hôm qua còn thiếu ' + my.length + ' mục'] : []).concat(mt.slice(0, 12)).concat(mt.length > 12 ? ['+' + (mt.length - 12) + ' mục khác'] : []);
      UrlFetchApp.fetch('https://ntfy.sh/', {method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({topic: NTFY_TOPIC, title: 'Phòng mổ SIG – ' + subj, message: lines.join('\n'), tags: ['bell'], priority: morning ? 3 : 4, click: WEB_URL || undefined})});
    } catch (e) { console.log('ntfy error: ' + e); }
  }
  const to = REMIND_EMAILS || Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(to, '[Phòng mổ SIG] Nhắc việc ' + fmtVN_(t) + ': ' + subj, body);
}
function setupReminders() {
  stopReminders();   // xóa trigger cũ (VD 16:30, 20:00) trước khi tạo mới
  [[8, 0], [16, 0]].forEach(([h, m]) => ScriptApp.newTrigger('dailyReminder').timeBased().everyDays(1).atHour(h).nearMinute(m).inTimezone(TZ).create());
}
function stopReminders() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'dailyReminder') ScriptApp.deleteTrigger(t); });
}
