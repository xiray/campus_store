'use strict';
/* 校区集合的公共操作：默认校区、ID 分配、学生与校区的关联。 */
const store = require('./store');

const db = () => store.db;
const list = () => (Array.isArray(db().campuses) ? db().campuses : []);

/** 管理后台「校区核验」里编辑的那个校区，找不到时退回第一个校区。 */
function legacyCampus() {
  const all = list();
  return all.find((c) => c && c.legacy) || all[0] || null;
}

/** 生成不重复的校区 id（c1、c2…）。 */
function newCampusId() {
  let id;
  do {
    id = 'c' + store.next('campus');
  } while (list().some((c) => c.id === id));
  return id;
}

/** 把默认校区的 code/password 同步回 settings，兼容旧管理后台的读取。 */
function syncLegacyPair(campus) {
  if (!campus || !campus.legacy) return;
  db().settings.campusCode = campus.code;
  db().settings.campusPassword = campus.password;
}

/** 指定一个校区为默认校区（旧的默认标记会被清掉）。 */
function setLegacyCampus(campus) {
  if (!campus) return;
  list().forEach((c) => {
    if (c && c !== campus) delete c.legacy;
  });
  campus.legacy = true;
  syncLegacyPair(campus);
}

/** 学生所属校区：优先按 campusId，其次按注册时记录的 campusCode。 */
function campusOfUser(user) {
  if (!user) return null;
  const all = list();
  if (user.campusId) {
    const byId = all.find((c) => c.id === user.campusId);
    if (byId) return byId;
  }
  if (user.campusCode) {
    const byCode = all.find((c) => String(c.code) === String(user.campusCode));
    if (byCode) return byCode;
  }
  return null;
}

module.exports = {
  list,
  legacyCampus,
  newCampusId,
  syncLegacyPair,
  setLegacyCampus,
  campusOfUser,
};
