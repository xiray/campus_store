'use strict';
/**
 * /user 学生 / 校区批量管理服务（挂在 /api/user/ 下，全部需要管理员会话）。
 * 批量接口逐行处理并返回成功 / 失败明细：合法行直接入库，不合法的行只跳过，不会整批失败。
 */
const crypto = require('crypto');
const store = require('./store');
const { HttpError, json, readJSON, str } = require('./http');
const { hashPassword, requireMonitor } = require('./auth');
const { pushLog } = require('./views');
const campuses = require('./campuses');
const xlsx = require('./xlsx');

const db = () => store.db;
const MAX_BATCH = 500;
const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{3,16}$/;
const COLORS = ['#188a5a', '#c9734b', '#3f6fa8', '#8a6bb5', '#b08b2e', '#4c8b7d'];

/* ---------------------------------------------------------------- 校区 */

function campusView(c, counts) {
  return {
    id: c.id,
    name: c.name,
    code: String(c.code),
    password: String(c.password),
    legacy: !!c.legacy,
    createdAt: c.createdAt || 0,
    students: counts ? counts.get(c.id) || 0 : 0,
  };
}

function studentCounts() {
  const counts = new Map();
  db().users.forEach((u) => {
    const c = campuses.campusOfUser(u);
    if (c) counts.set(c.id, (counts.get(c.id) || 0) + 1);
  });
  return counts;
}

/** 解析并校验一个校区。name 留空时按校区码生成「校区1234」。 */
function campusFields(body) {
  const code = String((body && body.code) == null ? '' : body.code).trim();
  const password = String((body && body.password) == null ? '' : body.password).trim();
  let name = str(body && body.name, 20);
  if (!/^\d{4}$/.test(code)) throw new HttpError(400, '校区码需要是 4 位数字');
  if (!/^\d{4}$/.test(password)) throw new HttpError(400, '校区密码需要是 4 位数字');
  if (!name) name = '校区' + code;
  return { name, code, password };
}

function findCampusById(id) {
  return campuses.list().find((c) => c.id === id) || null;
}

/** 按校区码 / id / 名称找校区。 */
function findCampusRef(ref) {
  const s = String(ref == null ? '' : ref).trim();
  if (!s) return null;
  const all = campuses.list();
  return all.find((c) => c.id === s) || all.find((c) => String(c.code) === s) || all.find((c) => c.name === s) || null;
}

function createCampus(fields) {
  const campus = {
    id: campuses.newCampusId(),
    name: fields.name,
    code: fields.code,
    password: fields.password,
    createdAt: Date.now(),
  };
  db().campuses.push(campus);
  return campus;
}

/** 新建校区；校区码必须是全局唯一的。 */
function addCampus(body) {
  const fields = campusFields(body);
  if (campuses.list().some((c) => String(c.code) === fields.code)) {
    throw new HttpError(409, '校区码 ' + fields.code + ' 已经被其他校区使用了');
  }
  return createCampus(fields);
}

function batchCampuses(rows) {
  if (!Array.isArray(rows)) throw new HttpError(400, 'rows 需要是数组');
  if (!rows.length) throw new HttpError(400, '没有要添加的校区');
  if (rows.length > MAX_BATCH) throw new HttpError(400, '一次最多添加 ' + MAX_BATCH + ' 个校区，请分批导入');
  const created = [];
  const failed = [];
  rows.forEach((row, index) => {
    try {
      const campus = addCampus(row || {});
      created.push(campusView(campus));
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      failed.push({
        index: index + 1,
        name: str(row && row.name, 20),
        code: String((row && row.code) == null ? '' : row.code).trim(),
        password: String((row && row.password) == null ? '' : row.password).trim(),
        error: e.message,
      });
    }
  });
  if (created.length) {
    store.save();
    const names = created.slice(0, 5).map((c) => c.name + '(' + c.code + ')').join('、');
    pushLog('settings', 'monitor', `批量添加了 ${created.length} 个校区：${names}${created.length > 5 ? ' 等' : ''}`);
  }
  const counts = studentCounts();
  return {
    ok: true,
    created: created.map((c) => campusView(findCampusById(c.id), counts)),
    failed,
    total: rows.length,
  };
}

/* ---------------------------------------------------------------- 学生 */

function studentView(u, lastLogin) {
  const campus = campuses.campusOfUser(u);
  return {
    id: u.id,
    username: u.username,
    realName: u.realName,
    className: u.className,
    campusId: campus ? campus.id : u.campusId || '',
    campusName: campus ? campus.name : u.campusName || '',
    campusCode: campus ? String(campus.code) : u.campusCode ? String(u.campusCode) : '',
    password: u.passwordPlain || '',
    hasPassword: !!u.passwordPlain,
    createdAt: u.createdAt || 0,
    lastLogin: (lastLogin && lastLogin.get(u.username)) || null,
  };
}

function listStudents(q) {
  const keyword = String(q || '').trim().toLowerCase();
  const lastLogin = new Map();
  db().logs.forEach((l) => {
    if (l.type === 'login' && l.actor) lastLogin.set(l.actor, l.at);
  });
  const all = db().users.map((u) => studentView(u, lastLogin));
  const students = keyword
    ? all.filter((u) =>
        [u.username, u.realName, u.className, u.campusName, u.campusCode, u.id].some((v) =>
          String(v || '').toLowerCase().includes(keyword)
        )
      )
    : all;
  students.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || String(b.id).localeCompare(String(a.id)));
  return { students, total: all.length, matched: students.length };
}

/** 生成自动用户名：stu0001、stu0002… 并避开已占用的名字。 */
function nextAutoUsername(taken) {
  let n = 0;
  taken.forEach((name) => {
    const m = /^stu(\d+)$/.exec(name);
    if (m) n = Math.max(n, Number(m[1]));
  });
  let username;
  do {
    n += 1;
    username = 'stu' + String(n).padStart(4, '0');
  } while (taken.has(username.toLowerCase()));
  return username;
}

function batchStudents(body) {
  const rows = body && body.rows;
  if (!Array.isArray(rows)) throw new HttpError(400, 'rows 需要是数组');
  if (!rows.length) throw new HttpError(400, '没有要添加的学生');
  if (rows.length > MAX_BATCH) throw new HttpError(400, '一次最多添加 ' + MAX_BATCH + ' 名学生，请分批导入');
  const defaultPassword = String(body.defaultPassword == null ? '' : body.defaultPassword).trim() || '123456';
  if (defaultPassword.length < 6) throw new HttpError(400, '默认密码至少 6 位');
  if (defaultPassword.length > 64) throw new HttpError(400, '默认密码太长');
  const defaultCampus = findCampusRef(body.defaultCampusCode || body.defaultCampus || '');
  if ((body.defaultCampusCode || body.defaultCampus) && !defaultCampus) throw new HttpError(400, '默认校区不存在');

  const taken = new Set(db().users.map((u) => String(u.username || '').toLowerCase()));
  const created = [];
  const failed = [];
  const now = Date.now();

  rows.forEach((input, index) => {
    const row = input || {};
    const rowNo = index + 1;
    const realName = str(row.realName != null ? row.realName : row.name, 20);
    const className = str(row.className != null ? row.className : row.class, 24);
    const wantUsername = str(row.username, 20);
    const rawPassword = String(row.password == null ? '' : row.password).trim();
    const campusRef = row.campus != null ? row.campus : row.campusCode != null ? row.campusCode : row.campusId != null ? row.campusId : row.campusName;
    try {
      if (realName.length < 2) throw new Error('姓名至少 2 个字');
      if (!className) throw new Error('缺少班级');
      let username;
      if (wantUsername) {
        if (!USERNAME_RE.test(wantUsername)) throw new Error('用户名需 3~16 位，可用中英文、数字、下划线');
        if (taken.has(wantUsername.toLowerCase())) throw new Error('用户名 ' + wantUsername + ' 已存在');
        username = wantUsername;
      } else {
        username = nextAutoUsername(taken);
      }
      const password = rawPassword || defaultPassword;
      if (password.length < 6) throw new Error('密码至少 6 位');
      if (password.length > 64) throw new Error('密码不能超过 64 位');
      let campus = null;
      if (campusRef != null && String(campusRef).trim()) {
        campus = findCampusRef(campusRef);
        if (!campus) throw new Error('校区不存在：' + String(campusRef).trim());
      } else {
        campus = defaultCampus;
        if (!campus) throw new Error('缺少校区码');
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const user = {
        id: 'u' + store.next('user'),
        username,
        realName,
        className,
        campusId: campus.id,
        campusCode: String(campus.code),
        campusName: campus.name,
        salt,
        passwordHash: hashPassword(password, salt),
        // 与注册一致：仅用于校园演示/找回密码，管理后台展示
        passwordPlain: password,
        color: COLORS[db().users.length % COLORS.length],
        createdAt: now,
        repSum: 0,
        repCount: 0,
      };
      db().users.push(user);
      taken.add(username.toLowerCase());
      created.push({
        row: rowNo,
        id: user.id,
        username,
        realName,
        className,
        password,
        campusId: campus.id,
        campusName: campus.name,
        campusCode: String(campus.code),
      });
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      failed.push({
        row: rowNo,
        realName,
        className,
        username: wantUsername,
        campus: campusRef == null ? '' : String(campusRef),
        error: e.message,
      });
    }
  });

  if (created.length) {
    store.save();
    pushLog('register', 'monitor', `批量添加了 ${created.length} 名学生${failed.length ? '，跳过 ' + failed.length + ' 行' : ''}`);
  }
  return { ok: true, created, failed, total: rows.length };
}

/* ---------------------------------------------------------------- 路由 */

async function handle(req, res, url, p) {
  requireMonitor(req);
  const method = req.method;

  if (p === '/api/user/campuses' && method === 'GET') {
    const counts = studentCounts();
    return json(res, 200, { campuses: campuses.list().map((c) => campusView(c, counts)) });
  }

  if (p === '/api/user/campuses' && method === 'POST') {
    const body = await readJSON(req);
    const campus = addCampus(body);
    store.save();
    pushLog('settings', 'monitor', `新增校区 ${campus.name}（${campus.code}）`);
    return json(res, 201, { ok: true, campus: campusView(campus, studentCounts()) });
  }

  if (p === '/api/user/campuses/batch' && method === 'POST') {
    const body = await readJSON(req);
    return json(res, 200, batchCampuses(body.rows));
  }

  let m = /^\/api\/user\/campuses\/([A-Za-z0-9]+)$/.exec(p);
  if (m && method === 'PATCH') {
    const campus = findCampusById(m[1]);
    if (!campus) throw new HttpError(404, '校区不存在');
    const body = await readJSON(req);
    const next = campusFields({
      name: body.name !== undefined ? body.name : campus.name,
      code: body.code !== undefined ? body.code : campus.code,
      password: body.password !== undefined ? body.password : campus.password,
    });
    if (campuses.list().some((c) => c.id !== campus.id && String(c.code) === next.code)) {
      throw new HttpError(409, '校区码 ' + next.code + ' 已经被其他校区使用了');
    }
    const oldCode = String(campus.code);
    campus.name = next.name;
    campus.code = next.code;
    campus.password = next.password;
    // 同步学生身上的校区快照（按 campusId 或老的 campusCode 关联）
    let updatedStudents = 0;
    db().users.forEach((u) => {
      if (u.campusId === campus.id || (!u.campusId && String(u.campusCode || '') === oldCode)) {
        u.campusId = campus.id;
        u.campusCode = String(campus.code);
        u.campusName = campus.name;
        updatedStudents += 1;
      }
    });
    if (campus.legacy) campuses.syncLegacyPair(campus);
    store.save();
    pushLog('settings', 'monitor', `修改校区 ${campus.name}（${campus.code}），关联学生 ${updatedStudents} 人`);
    return json(res, 200, { ok: true, campus: campusView(campus, studentCounts()), updatedStudents });
  }

  if (m && method === 'DELETE') {
    const campus = findCampusById(m[1]);
    if (!campus) throw new HttpError(404, '校区不存在');
    const body = await readJSON(req);
    const counts = studentCounts();
    const count = counts.get(campus.id) || 0;
    const others = campuses.list().filter((c) => c.id !== campus.id);
    if (!others.length) throw new HttpError(409, '至少保留一个校区');
    let target = null;
    if (count > 0) {
      target = findCampusById(str(body.moveTo, 40));
      if (!target || target.id === campus.id) {
        throw new HttpError(409, `该校区下还有 ${count} 名学生，请先选择要转移到的校区`);
      }
      db().users.forEach((u) => {
        const c = campuses.campusOfUser(u);
        if (c && c.id === campus.id) {
          u.campusId = target.id;
          u.campusCode = String(target.code);
          u.campusName = target.name;
        }
      });
    }
    db().campuses = campuses.list().filter((c) => c.id !== campus.id);
    if (campus.legacy) campuses.setLegacyCampus(target || db().campuses[0]);
    store.save();
    pushLog(
      'settings',
      'monitor',
      `删除校区 ${campus.name}（${campus.code}）${count ? `，${count} 名学生转移到 ${target.name}` : ''}`
    );
    return json(res, 200, { ok: true, moved: count, movedTo: target ? target.name : '', campuses: campuses.list().map((c) => campusView(c, studentCounts())) });
  }

  if (p === '/api/user/students' && method === 'GET') {
    return json(res, 200, listStudents(url.searchParams.get('q')));
  }

  if (p === '/api/user/students/batch' && method === 'POST') {
    const body = await readJSON(req);
    return json(res, 200, batchStudents(body));
  }

  // 导入文件解析：.xlsx 在服务端解出二维表并转成 TSV，前端复用粘贴文本的表头映射与校验
  if (p === '/api/user/parse-file' && method === 'POST') {
    const body = await readJSON(req);
    const filename = str(body.filename, 160);
    const lower = filename.toLowerCase();
    const b64 = String(body.base64 || '').replace(/^data:[^,]*,/, '');
    if (!b64) throw new HttpError(400, '没有收到文件内容');
    let buf;
    try {
      buf = Buffer.from(b64, 'base64');
    } catch (e) {
      throw new HttpError(400, '文件内容无法解码');
    }
    if (!buf.length) throw new HttpError(400, '文件是空的');
    if (buf.length > 8 * 1024 * 1024) throw new HttpError(413, '文件太大了（最大 8MB）');
    if (lower.endsWith('.xlsx')) {
      const rows = xlsx.readWorkbook(buf);
      if (!rows.length) throw new HttpError(400, 'Excel 里没有读到内容');
      return json(res, 200, { ok: true, text: xlsx.toTsv(rows), rows: rows.length });
    }
    if (lower.endsWith('.xls')) {
      throw new HttpError(400, '暂不支持旧版 .xls，请在 Excel 里另存为 .xlsx 或 .csv 后再导入');
    }
    if (/\.(csv|tsv|txt)$/.test(lower)) {
      let text = buf.toString('utf8').replace(/^\ufeff/, '');
      // 非 UTF-8 的 CSV 常见于 Windows 下导出的 GBK：交给浏览器用 TextDecoder('gbk') 处理
      if (text.indexOf('\ufffd') >= 0) return json(res, 200, { ok: true, encoding: 'binary', text: '' });
      return json(res, 200, { ok: true, text });
    }
    throw new HttpError(400, '只支持 .xlsx / .csv / .tsv / .txt 文件');
  }

  throw new HttpError(404, '接口不存在');
}

module.exports = { handle, batchStudents, batchCampuses };
