/* ============================================================
   数据层：Node.js API / SQLite 持久化
   ============================================================ */
const STORAGE_KEY_PETS = 'nuangzhao_pets_v2'; // 更换key以加载新种子数据
const STORAGE_KEY_ARTICLES = 'nuangzhao_articles_v3';
const STORAGE_KEY_RECORDS = 'nuangzhao_records';
const STORAGE_KEY_NOTICES_GLOBAL = 'nz_notices_global';

function loadPets() { return JSON.parse(projectStorage.getItem(STORAGE_KEY_PETS)); }

function savePets(pets) { projectStorage.setItem(STORAGE_KEY_PETS, JSON.stringify(pets)); }

function loadArticles() { return JSON.parse(projectStorage.getItem(STORAGE_KEY_ARTICLES)); }

function saveArticles(articles) { projectStorage.setItem(STORAGE_KEY_ARTICLES, JSON.stringify(articles)); }



function loadRecords() {
  const raw = projectStorage.getItem(STORAGE_KEY_RECORDS);
  if (raw) return JSON.parse(raw);
  return [];
}

function saveRecords(records) {
  projectStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(records));
}

function _currentOwnerKey() {
  const cu = getCurrentUser();
  if (cu && cu.role !== 'admin') return String(cu.username || cu.email || '').toLowerCase();
  return '';
}
function addRecord(type, name, details, phone) {
  const records = loadRecords();
  const newRecord = {
    id: Date.now(),
    type: type,
    name: name,
    details: details,
    phone: phone,
    owner: _currentOwnerKey(),
    status: '待审核',
    date: new Date().toLocaleString()
  };
  records.push(newRecord);
  saveRecords(records);
}

/* ========== 消息通知 ========== */
function getGlobalNotices() {
  return JSON.parse(projectStorage.getItem(STORAGE_KEY_NOTICES_GLOBAL) || '[]');
}
function saveGlobalNotices(arr) {
  projectStorage.setItem(STORAGE_KEY_NOTICES_GLOBAL, JSON.stringify(arr));
}
function _noticeTimeVal(n) {
  const t = String((n && n.time) || '').replace(/\//g, '-');
  const v = Date.parse(t);
  return isNaN(v) ? 0 : v;
}
function maskName(name) {
  if (!name) return '爱心人士';
  const s = String(name).trim();
  if (/^1\d{10}$/.test(s)) return '爱心人士';
  if (s.length <= 1) return s;
  return s[0] + '*'.repeat(s.length - 1);
}
function maskPhone(phone) {
  const p = String(phone || '').replace(/\s/g, '');
  if (/^1\d{10}$/.test(p)) return p.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
  return p;
}
/* 本人审核结果通知标题：填写的姓名 +（电话号码中间四位用*表示） */
function ownerAuditHead(name, phone) {
  const nm = String(name || '').trim() || '爱心人士';
  const p = maskPhone(phone);
  return nm + (p ? '（' + p + '）' : '');
}
/* 展示层兜底：正文中若残留完整手机号，一律把中间四位替换为 * */
function maskPhoneInText(text) {
  return String(text || '').replace(/(1[3-9]\d)(\d{4})(\d{4})/g, '$1****$3');
}
function pushApproveNotice(record) {
  const key = record.phone || record.name;
  if (!key) return;
  const plain = ownerAuditHead(record.name, record.phone) + '恭喜您，提交的申报信息审核通过，工作人员将会尽快与你取得联系！';
  const masked = '恭喜 ' + maskName(record.name) + ' 通过审核，感谢您为救助出的一份力量！';
  const globalList = getGlobalNotices();
  globalList.unshift({
    id: 'n_' + Date.now(),
    type: record.type,
    sourceId: record.id,
    owner: record.owner || '',
    result: 'pass',
    content: plain,
    plainContent: plain,
    maskedContent: masked,
    time: new Date().toLocaleString('zh-CN'),
    read: false
  });
  saveGlobalNotices(globalList);
  renderMsgBadge();
}
function pushRejectNotice(record) {
  const plain = ownerAuditHead(record.name, record.phone) + '很遗憾，您提交的申报信息未通过审核，如有疑问可联系工作人员进一步了解。';
  const masked = '很遗憾，' + maskName(record.name) + ' 提交的申报未通过审核。';
  const globalList = getGlobalNotices();
  globalList.unshift({
    id: 'n_' + Date.now(),
    type: record.type,
    sourceId: record.id,
    owner: record.owner || '',
    result: 'reject',
    content: plain,
    plainContent: plain,
    maskedContent: masked,
    time: new Date().toLocaleString('zh-CN'),
    read: false
  });
  saveGlobalNotices(globalList);
  renderMsgBadge();
}


function renderMsgBadge() {
  const list = getGlobalNotices();
  const unread = list.filter(n => !n.read).length;
  const badge = document.getElementById('msg-badge');
  if (badge) { badge.textContent = unread > 99 ? '99+' : unread; badge.style.display = unread > 0 ? 'block' : 'none'; }
}
function toggleMsgPanel(e) {
  e.stopPropagation();
  const panel = document.getElementById('msg-panel');
  const open = panel.style.display !== 'block';
  closeDonatePanel();
  panel.style.display = open ? 'block' : 'none';
  if (open) { renderMsgList(); markAllRead(); }
}
function closeMsgPanel() {
  const panel = document.getElementById('msg-panel');
  if (panel) panel.style.display = 'none';
}
function markAllRead() {
  if (!getCurrentUser()) return;
  const list = getGlobalNotices();
  list.forEach(n => n.read = true);
  saveGlobalNotices(list);
  renderMsgBadge();
}
let msgTab = 'system'; // system=系统通知(平台通知) / audit=审核结果通知
function switchMsgTab(tab, btn) {
  msgTab = tab;
  document.querySelectorAll('.msg-tab').forEach(t => t.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderMsgList();
}
function renderMsgList(listOverride) {
  // 删除/新增后立即用内存中已更新的列表渲染，避免 storage 异步写回尚未完成时
  // getGlobalNotices() 仍读到旧数据，导致「已弹出删除提示但通知还留在栏目中」
  const all = Array.isArray(listOverride) ? listOverride : getGlobalNotices();
  const box = document.getElementById('msg-list');
  const cu = getCurrentUser();
  const myKey = (cu && cu.role !== 'admin') ? String(cu.username || cu.email || '').toLowerCase() : '';
  box.classList.remove('audit-mode');
  if (msgTab === 'audit') {
    /* 审核结果通知：只保留用户本人可见的审核通知，不再向其他用户展示脱敏通知 */
    box.classList.add('audit-mode');
    if (!myKey) {
      box.innerHTML = '<div class="msg-empty">暂无审核结果通知。<br>登录后可在此查看审核结果。</div>';
      return;
    }
    const mine = all.filter(function (n) {
      return (n.type || '平台通知') !== '平台通知'
        && (n.result === 'pass' || n.result === 'reject')
        && n.owner && n.owner === myKey;
    });
    if (!mine.length) {
      box.innerHTML = '<div class="msg-empty">暂无可查看的审核结果通知。</div>';
      return;
    }
    mine.sort(function (a, b) { return _noticeTimeVal(b) - _noticeTimeVal(a); });
    const card = function (n) {
      const isPass = n.result !== 'reject';
      const icon = isPass
        ? '<i class="fas fa-circle-check" style="color:#C4623F;margin-right:6px;"></i>'
        : '<i class="fas fa-circle-xmark" style="color:#B8873F;margin-right:6px;"></i>';
      const text = maskPhoneInText(n.plainContent || n.content);
      const rejectTip = isPass ? '' :
        '<div style="color:#B8873F;font-size:.78rem;margin-top:6px;font-weight:600;"><i class="fas fa-triangle-exclamation" style="margin-right:4px;"></i>' + '审核不通过的申报信息已自动删除，如有疑问可联系工作人员；本条通知可自行删除！' + '</div>';
      return '<div class="audit-card">' +
        '<button type="button" class="audit-card-close" title="已删除这条通知信息" onclick="deleteAuditNotice(\'' + n.id + '\', event)">×</button>' +
        '<div class="audit-card-tag">' + (n.type || '救助申报') + '</div>' +
        '<div class="audit-card-text">' + icon + text + '</div>' +
        rejectTip +
      '</div>';
    };
    box.innerHTML = '<div class="audit-list">' + mine.map(card).join('') + '</div>';
    return;
  }
  /* 平台通知对所有用户可见：按类型或 visibleTo=all 命中即可，不做归属人过滤 */
  const list = all.filter(n => (n.type || '平台通知') === '平台通知' || n.visibleTo === 'all');
  if (!list.length) {
    box.innerHTML = '<div class="msg-empty">暂无系统通知。</div>';
    return;
  }
  box.innerHTML = list.map(n => {
    const text = n.plainContent || n.content;
    return '<div class="msg-item">' +
      '<div class="msg-item-tag">' + (n.type || '平台通知') + '</div>' +
      '<div class="msg-item-text">' + text + '</div>' +
      (n.result === 'reject' ? '<div style="color:#B8873F;font-size:.78rem;margin-top:6px;font-weight:600;"><i class="fas fa-triangle-exclamation" style="margin-right:4px;"></i>' + '审核不通过的申报信息已自动删除，如有疑问可联系工作人员；本条通知可自行删除！' + '</div>' : '') +
      '<div class="msg-time">' + n.time + '</div>' +
    '</div>';
  }).join('');
}
/* 用户自行删除本人的审核结果通知（管理员无需再在系统公告中手动删除） */
function deleteAuditNotice(id, e) {
  if (e && e.stopPropagation) e.stopPropagation();
  const cu = getCurrentUser();
  const myKey = (cu && cu.role !== 'admin') ? String(cu.username || cu.email || '').toLowerCase() : '';
  if (!myKey) return;
  const list = getGlobalNotices();
  const next = list.filter(function (n) { return !(String(n.id) === String(id) && (n.owner || '') === myKey); });
  if (next.length === list.length) return;
  api('/api/notices/delete', { id: String(id) });
  // 关键：用删除后的内存列表 next 直接重绘前台消息栏目，不再回读 getGlobalNotices()，
  // 保证删除提示与列表变化一致；平台通知（type=平台通知）对所有用户可见的逻辑保持不变
  renderMsgList(next);
  renderMsgBadge();
  // 同步刷新后台「系统公告」栏目，使同一条通知在管理端列表一并消失
  if (typeof renderAdminNotices === 'function') { try { renderAdminNotices(); } catch (err) {} }
  showSuccessToast('已删除该条审核结果通知！', 2000);
}
document.addEventListener('click', function (e) {
  const wrap = document.getElementById('msg-wrap');
  if (wrap && !wrap.contains(e.target)) closeMsgPanel();
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMsgPanel(); });

/* ============================================================
   页面路由
   ============================================================ */
function toggleMobileNav(event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById('primary-nav-links');
  const button = document.querySelector('.nav-toggle');
  if (!menu || !button) return;
  const opened = menu.classList.toggle('open');
  button.setAttribute('aria-expanded', String(opened));
  button.setAttribute('aria-label', opened ? '关闭导航菜单' : '打开导航菜单');
  const icon = button.querySelector('i');
  if (icon) icon.className = opened ? 'fas fa-times' : 'fas fa-bars';
}

function closeMobileNav() {
  const menu = document.getElementById('primary-nav-links');
  const button = document.querySelector('.nav-toggle');
  if (!menu || !button) return;
  menu.classList.remove('open');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', '打开导航菜单');
  const icon = button.querySelector('i');
  if (icon) icon.className = 'fas fa-bars';
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMobileNav();
});

function goPage(name) {
  closeMobileNav();
  // 离开救助互动页面时重置所有表单已填写的信息
  var _activePage = document.querySelector('.page.active');
  if (_activePage && _activePage.id === 'page-rescue' && name !== 'rescue') {
    resetRescueForms();
  }
  // 离开捐赠界面时重置已填写的信息
  if (_activePage && _activePage.id === 'page-donate' && name !== 'donate') {
    resetDonateForm();
  }

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const el = document.getElementById('page-' + name);
  if (el) el.classList.add('active');
  // 记录当前所在页面：刷新页面后仍停留在原页面（仅退出登录会重置回首页）
  try { projectStorage.setItem(WARMPAW_PAGE_KEY, name); } catch (e) {}
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (name === 'admin') {
    document.body.classList.add('admin-mode');
    document.getElementById('global-footer').style.display = 'none';
    renderAdmin();
    renderAdminRecords();
  } else {
    document.body.classList.remove('admin-mode');
    document.getElementById('global-footer').style.display = 'block';
  }

  if (name === 'pets') { petsPageState.currentPage = 1; renderPetsPage(); }
  if (name === 'articles') { articlesPageState.currentPage = 1; renderArticlesPage(); }
  if (name === 'home') renderHome();
  if (name === 'rescue') fillAdoptSelect();
  if (name === 'myRecords') renderMyRecords();

  setTimeout(updateBackToTop, 100);
}

/* ============================================================
   首页渲染（每模块固定4个）
   ============================================================ */
function getStatsFromRecords() { return api('/api/stats'); }

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function renderHome() {
  const adoptPets = shuffleArray(loadPets().filter(p => p.status === '待领养')).slice(0, 4);
  const adoptGrid = document.getElementById('home-pet-grid');
  if (adoptPets.length === 0) {
    adoptGrid.innerHTML = '<div class="empty" style="grid-column:1/-1;">暂无待领养宠物</div>';
  } else {
    adoptGrid.innerHTML = adoptPets.map(p => petCardHTML(p)).join('');
  }

  const rescuePets = shuffleArray(loadPets().filter(p => p.status === '待救助')).slice(0, 4);
  const rescueGrid = document.getElementById('home-rescue-grid');
  if (rescuePets.length === 0) {
    rescueGrid.innerHTML = '<div class="empty" style="grid-column:1/-1;">暂无待救助宠物，感谢关注</div>';
  } else {
    rescueGrid.innerHTML = rescuePets.map(p => petCardHTML(p)).join('');
  }

  const allArticles = loadArticles().sort((a, b) => new Date(b.date) - new Date(a.date));

  const welfareArticles = allArticles.filter(a => a.cat === '公益活动');
  const randomWelfare = shuffleArray(welfareArticles).slice(0, 4);
  const annContainer = document.getElementById('home-announcement-grid');
  if (randomWelfare.length === 0) {
    annContainer.innerHTML = '<div class="empty" style="grid-column:1/-1;">暂无公益活动公告</div>';
  } else {
    annContainer.innerHTML = randomWelfare.map(item => `
      <div class="announcement-card" onclick="viewArticle(${item.id})">
        <span class="announcement-badge">${item.cat}</span>
        <h3>${item.title}</h3>
        <p>${item.content}</p>
        <div class="announcement-footer">
          <span class="date"><i class="fas fa-calendar-alt" style="margin-right: 6px;"></i> ${item.date}</span>
          <span class="arrow"><i class="fas fa-arrow-right"></i></span>
        </div>
      </div>
    `).join('');
  }

  const allowedCats = ['救助知识', '成功案例'];
  const rescueArticles = allArticles.filter(a => allowedCats.includes(a.cat));
  const randomRescue = shuffleArray(rescueArticles).slice(0, 4);

  const list = document.getElementById('home-article-list');
  if (randomRescue.length === 0) {
    list.innerHTML = '<div class="empty">暂无相关动态</div>';
  } else {
    list.innerHTML = randomRescue.map(a => articleItemHTML(a, true)).join('');
  }

  const stats = getStatsFromRecords();
  document.getElementById('stat-adopted').textContent = stats.adopted;
  document.getElementById('stat-rescued').textContent = stats.rescued;
  document.getElementById('stat-volunteer').textContent = stats.volunteer;
}

function petCardHTML(p) {
  const badgeClass = p.status === '待领养' ? 'badge-adopt' : 'badge-rescue';
  return `
    <div class="pet-card" onclick="openPetDetail(${p.id})">
      <div class="pet-card-img">
        <img src="${p.img}" alt="${p.name}" loading="lazy" onerror="this.onerror=null;this.src='/image/32cd79329bbc2fba81cae4c6162d67521212d61891a8d2b649646f6f3754ba33.svg'">
      </div>
      <div class="pet-card-body">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span class="pet-card-name">${p.name}</span>
          <span class="badge ${badgeClass}">${p.status}</span>
        </div>
        <div class="pet-card-meta">
          <span><i class="fas fa-paw" style="margin-right: 4px; opacity: 0.7;"></i>${p.species} · ${p.breed}</span>
          <span><i class="fas fa-calendar" style="margin-right: 4px; opacity: 0.7;"></i>${p.age}</span>
        </div>
        <div style="font-size:0.78rem;color:var(--ink-soft);margin-top:8px; font-weight: 500;"><i class="fas fa-notes-medical" style="margin-right: 4px;"></i>${p.health}</div>
      </div>
    </div>
  `;
}

/* ============================================================
   宠物详情弹窗
   ============================================================ */
function openPetDetail(id) {
  const pets = loadPets();
  const p = pets.find(x => x.id === id);
  if (!p) return;

  const badgeClass = p.status === '待领养' ? 'badge-adopt' : 'badge-rescue';
  const isRescue = p.status === '待救助';

  showModal(`
    <div class="pet-detail-modal">
      <button class="modal-close" onclick="closeModal()">×</button>
      <div class="pet-detail-header">
        <div class="pet-detail-img">
          <img src="${p.img}" alt="${p.name}" onerror="this.onerror=null;this.src='/image/80f4fb3a45cf14876d5e466b77d63436a1d256856e5683c4436446c21ae9692f.svg'">
        </div>
        <div class="pet-detail-info">
          <div class="pet-detail-name">
            ${p.name}
            <span class="badge ${badgeClass}" style="font-size:0.75rem;">${p.status}</span>
          </div>
          <div class="pet-detail-meta">
            <span><i class="fas fa-paw" style="margin-right: 6px; opacity: 0.7;"></i>${p.species} · ${p.breed}</span>
            <span><i class="fas fa-calendar" style="margin-right: 6px; opacity: 0.7;"></i>${p.age}（约 ${p.ageNum} 岁）</span>
          </div>
          <div class="pet-detail-health">
            <i class="fas fa-heartbeat" style="margin-right: 8px; color: var(--accent);"></i><strong>健康状况：</strong>${p.health || '待检查'}
          </div>
        </div>
      </div>
      <div class="pet-detail-desc">
        <strong style="color:var(--ink);">情况描述：</strong><br>
        ${p.desc || '暂无详细描述。'}
      </div>
      <div class="pet-detail-actions">
        <button class="btn btn-outline" onclick="closeModal()">关闭</button>
        ${isRescue
          ? `<button class="btn btn-primary" onclick="closeModal();goPage('rescue');"><i class="fas fa-hands-helping"></i> 我要救助</button>`
          : `<button class="btn btn-primary" onclick="closeModal();goPage('rescue');switchRescueForm('adopt', document.querySelector('[data-form=adopt]'));"><i class="fas fa-home"></i> 申请领养</button>`
        }
      </div>
    </div>
  `);
}

/* ============================================================
   宠物页（分页：每页20个）
   ============================================================ */
const PET_PAGE_SIZE = 20;
const petsPageState = { currentPage: 1 };

function renderPetsPage() {
  const status = document.getElementById('filter-status').value;
  const species = document.getElementById('filter-species').value;
  const age = document.getElementById('filter-age').value;
  const search = document.getElementById('filter-search').value.trim().toLowerCase();

  let pets = loadPets();
  if (status !== 'all') pets = pets.filter(p => p.status === status);
  if (species !== 'all') pets = pets.filter(p => p.species === species);
  if (age !== 'all') pets = pets.filter(p => p.age === age);
  if (search) pets = pets.filter(p => p.name.toLowerCase().includes(search));

  const total = pets.length;
  const totalPages = Math.ceil(total / PET_PAGE_SIZE);
  if (petsPageState.currentPage < 1) petsPageState.currentPage = 1;
  if (petsPageState.currentPage > totalPages && totalPages > 0) petsPageState.currentPage = totalPages;

  const start = (petsPageState.currentPage - 1) * PET_PAGE_SIZE;
  const pageItems = pets.slice(start, start + PET_PAGE_SIZE);

  const grid = document.getElementById('pets-page-grid');
  if (pageItems.length === 0) {
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1;">没有符合条件的宠物，换个筛选条件试试</div>';
  } else {
    grid.innerHTML = pageItems.map(p => petCardHTML(p)).join('');
  }

  renderPetPager(total, totalPages, petsPageState.currentPage);
}

function renderPetPager(total, totalPages, page) {
  const el = document.getElementById('front-pet-pager');
  if (total <= PET_PAGE_SIZE) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }
  el.style.display = 'flex';

  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 4) pages.push('...');
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 3) pages.push('...');
    pages.push(totalPages);
  }

  const nums = pages.map(p => p === '...'
    ? '<span class="pager-ellipsis">…</span>'
    : '<button class="pager-num' + (p === page ? ' active' : '') + '" onclick="goPetPage(' + p + ')">' + p + '</button>'
  ).join('');

  el.innerHTML =
    '<div class="pager-info">共 ' + total + ' 条数据 · 第 ' + page + ' / ' + totalPages + ' 页</div>' +
    '<div class="pager-btns">' +
      '<button class="pager-btn" onclick="goPetPage(1)"' + (page <= 1 ? ' disabled' : '') + '>首页</button>' +
      '<button class="pager-btn" onclick="goPetPage(' + (page - 1) + ')"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      nums +
      '<button class="pager-btn" onclick="goPetPage(' + (page + 1) + ')"' + (page >= totalPages ? ' disabled' : '') + '>下一页</button>' +
      '<button class="pager-btn" onclick="goPetPage(' + totalPages + ')"' + (page >= totalPages ? ' disabled' : '') + '>尾页</button>' +
    '</div>';
}

function goPetPage(page) {
  petsPageState.currentPage = page;
  renderPetsPage();
}

/* ============================================================
   资讯页（分页：每页20条）
   ============================================================ */
const ARTICLE_PAGE_SIZE = 20;
const articlesPageState = { currentPage: 1 };

function renderArticlesPage() {
  const articles = loadArticles();
  const sortedArticles = [...articles].sort((a, b) => new Date(b.date) - new Date(a.date));

  const total = sortedArticles.length;
  const totalPages = Math.ceil(total / ARTICLE_PAGE_SIZE);

  if (articlesPageState.currentPage < 1) articlesPageState.currentPage = 1;
  if (articlesPageState.currentPage > totalPages && totalPages > 0) articlesPageState.currentPage = totalPages;

  const start = (articlesPageState.currentPage - 1) * ARTICLE_PAGE_SIZE;
  const pageItems = sortedArticles.slice(start, start + ARTICLE_PAGE_SIZE);

  document.getElementById('articles-page-list').innerHTML = pageItems.map(a => articleItemHTML(a, false)).join('');

  renderFrontPager(total, totalPages, articlesPageState.currentPage);
}

function renderFrontPager(total, totalPages, page) {
  const el = document.getElementById('front-article-pager');

  if (total <= ARTICLE_PAGE_SIZE) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }

  el.style.display = 'flex';

  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 4) pages.push('...');
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 3) pages.push('...');
    pages.push(totalPages);
  }

  const nums = pages.map(p => p === '...'
    ? '<span class="pager-ellipsis">…</span>'
    : '<button class="pager-num' + (p === page ? ' active' : '') + '" onclick="goFrontArticlePage(' + p + ')">' + p + '</button>'
  ).join('');

  el.innerHTML =
    '<div class="pager-info">共 ' + total + ' 条数据 · 第 ' + page + ' / ' + totalPages + ' 页</div>' +
    '<div class="pager-btns">' +
      '<button class="pager-btn" onclick="goFrontArticlePage(1)"' + (page <= 1 ? ' disabled' : '') + '>首页</button>' +
      '<button class="pager-btn" onclick="goFrontArticlePage(' + (page - 1) + ')"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      nums +
      '<button class="pager-btn" onclick="goFrontArticlePage(' + (page + 1) + ')"' + (page >= totalPages ? ' disabled' : '') + '>下一页</button>' +
      '<button class="pager-btn" onclick="goFrontArticlePage(' + totalPages + ')"' + (page >= totalPages ? ' disabled' : '') + '>尾页</button>' +
    '</div>';
}

function goFrontArticlePage(page) {
  articlesPageState.currentPage = page;
  renderArticlesPage();
}

function articleItemHTML(a, compact) {
  let iconClass = 'fas fa-book-open';
  let iconBoxClass = 'knowledge';
  let tagClass = 'tag-knowledge';

  if (a.cat === '成功案例') {
    iconClass = 'fas fa-trophy';
    iconBoxClass = 'case';
    tagClass = 'tag-case';
  } else if (a.cat === '公益活动') {
    iconClass = 'fas fa-bullhorn';
    iconBoxClass = 'case';
    tagClass = 'tag-case';
  }

  if (compact) {
    return `
      <div class="article-item" onclick="viewArticle(${a.id})">
        <div class="article-icon-box ${iconBoxClass}">
          <i class="${iconClass}"></i>
        </div>
        <div class="article-content">
          <h3>${a.title}</h3>
          <div class="meta">${a.date}</div>
        </div>
        <span class="article-tag ${tagClass}">${a.cat}</span>
      </div>`;
  }
  return `
    <div class="article-item" onclick="viewArticle(${a.id})">
      <div class="article-icon-box ${iconBoxClass}">
        <i class="${iconClass}"></i>
      </div>
      <div class="article-content">
        <h3>${a.title}</h3>
        <div class="meta">${a.date} · ${a.cat}</div>
      </div>
      <span style="color:var(--ink-soft);font-size:1.2rem;"><i class="fas fa-chevron-right"></i></span>
    </div>`;
}

function viewArticle(id) {
  const a = loadArticles().find(x => x.id === id);
  if (!a) return;
  showModal(`
    <button class="modal-close" onclick="closeModal()">×</button>
    <div style="margin-bottom:8px;"><span class="article-tag tag-case">${a.cat}</span></div>
    <h3 style="margin-bottom:8px; text-align:left;">${a.title}</h3>
    <div style="font-size:0.85rem;color:var(--ink-soft);margin-bottom:24px;">${a.date}</div>
    <div style="font-size:0.98rem;color:var(--ink-soft);line-height:1.9;">${a.content}</div>
  `);
}

/* ============================================================
   表单提交验证逻辑
   ============================================================ */
function switchRescueForm(type, btn) {
  // 离开当前填写的表单时重置已填写的信息
  resetRescueForms();

  document.querySelectorAll('#page-rescue .admin-tab').forEach(t => {
    t.classList.remove('active');
    t.style.background = 'var(--surface)';
    t.style.color = 'var(--ink-soft)';
  });
  if (btn) {
    btn.classList.add('active');
    btn.style.background = 'var(--accent)';
    btn.style.color = 'var(--accent-text)';
    btn.style.borderColor = 'var(--accent)';
  }

  ['stray', 'adopt', 'volunteer'].forEach(t => {
    document.getElementById('form-' + t).style.display = t === type ? 'block' : 'none';
  });
  if (type === 'adopt') fillAdoptSelect();
}

function fillAdoptSelect() {
  const pets = loadPets().filter(p => p.status === '待领养');
  const sel = document.getElementById('adopt-pet-select');
  sel.innerHTML = '<option value="">请选择待领养宠物</option>' +
    pets.map(p => `<option value="${p.name}">${p.name}（${p.species}·${p.breed}）</option>`).join('');
}

function showFormMsg(id, type, text) {
  const el = document.getElementById(id);
  el.className = 'form-msg ' + type;
  el.textContent = text;
  if (type === 'success') {
    setTimeout(() => { el.className = 'form-msg'; }, 10000);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#page-rescue input, #page-rescue select, #page-rescue textarea').forEach(input => {
    const tooltip = input.nextElementSibling;
    if (tooltip && tooltip.classList.contains('tooltip')) {
      input.addEventListener('focus', () => {
        if (input.dataset.rule) {
          tooltip.textContent = '• ' + input.dataset.rule;
          if (!input.classList.contains('error')) {
            tooltip.classList.add('show');
          }
        }
      });
      input.addEventListener('blur', () => {
        tooltip.classList.remove('show');
      });
    }
  });
});

function validateForm(f) {
  f.querySelectorAll('.error').forEach(el => el.classList.remove('error'));
  f.querySelectorAll('.error-msg').forEach(el => {
    el.classList.remove('show');
    el.textContent = '';
  });

  const inputs = f.querySelectorAll('input, select, textarea');
  let hasError = false;

  inputs.forEach(input => {
    if (input.required && (!input.value.trim() || input.value.trim() === '')) {
      input.classList.add('error');
      const msg = input.parentElement.querySelector('.error-msg');
      if (msg) {
        msg.textContent = input.dataset.error || '此项为必填项';
        msg.classList.add('show');
      }
      hasError = true;
    } else if (input.pattern && input.value.trim() && !new RegExp('^' + input.pattern + '$').test(input.value.trim())) {
      input.classList.add('error');
      const msg = input.parentElement.querySelector('.error-msg');
      if (msg) {
        msg.textContent = input.dataset.error || '格式不正确';
        msg.classList.add('show');
      }
      hasError = true;
    } else if (input.minLength > 0 && input.value.trim().length > 0 && input.value.trim().length < input.minLength) {
      input.classList.add('error');
      const msg = input.parentElement.querySelector('.error-msg');
      if (msg) {
        msg.textContent = input.dataset.error || '长度不足';
        msg.classList.add('show');
      }
      hasError = true;
    }
  });

  return !hasError;
}

/* 清除表单校验错误状态 */
function clearFormErrors(f) {
  if (!f) return;
  f.querySelectorAll('.error').forEach(el => el.classList.remove('error'));
  f.querySelectorAll('.error-msg').forEach(el => {
    el.classList.remove('show');
    el.textContent = '';
  });
  f.querySelectorAll('.form-msg').forEach(el => {
    el.className = 'form-msg';
    el.textContent = '';
  });
}

/* 重置救助互动所有表单（清空输入 + 清除错误提示 + 清除成功消息） */
function resetRescueForms() {
  ['stray', 'adopt', 'volunteer'].forEach(t => {
    var wrapper = document.getElementById('form-' + t);
    if (wrapper) {
      var f = wrapper.querySelector('form');
      if (f) { f.reset(); clearFormErrors(f); }
    }
  });
}

function handleStraySubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;

  // 未登录拦截：需注册登录后才能使用（提交后无论取消还是去登录都重置表单）
  if (!getCurrentUser()) { form.reset(); clearFormErrors(form); requireLoginModal(); return; }

  const location = form.querySelector('[name="location"]').value.trim();
  const species = form.querySelector('[name="species"]').value;
  const desc = form.querySelector('[name="desc"]').value.trim();
  const name = form.querySelector('[name="name"]').value.trim();
  const phone = form.querySelector('[name="phone"]').value.trim();

  addRecord('发现流浪宠物', name, `地点：${location} | 类型：${species} | 状况：${desc}`, phone);
  showFormMsg('msg-stray', 'success', '提交成功！我们会尽快核实，请保持电话畅通。');
  form.reset();
  renderHome();
}

function handleAdoptSubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;

  // 未登录拦截：需注册登录后才能使用（提交后无论取消还是去登录都重置表单）
  if (!getCurrentUser()) { form.reset(); clearFormErrors(form); requireLoginModal(); return; }

  const name = form.querySelector('[name="name"]').value.trim();
  const phone = form.querySelector('[name="phone"]').value.trim();
  const pet = form.querySelector('[name="pet"]').value;
  const exp = form.querySelector('[name="exp"]').value;
  const note = form.querySelector('[name="note"]').value.trim();

  addRecord('领养申请', name, `意向宠物：${pet} | 经验：${exp} | 条件说明：${note}`, phone);
  showFormMsg('msg-adopt', 'success', '领养申请已提交，我们会尽快与您联系。');
  form.reset();
  renderHome();
}

function handleVolunteerSubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;

  // 未登录拦截：需注册登录后才能使用（提交后无论取消还是去登录都重置表单）
  if (!getCurrentUser()) { form.reset(); clearFormErrors(form); requireLoginModal(); return; }

  const name = form.querySelector('[name="name"]').value.trim();
  const phone = form.querySelector('[name="phone"]').value.trim();
  const role = form.querySelector('[name="role"]').value;
  const time = form.querySelector('[name="time"]').value.trim();

  addRecord('志愿者报名', name, `参与方向：${role} | 服务时间：${time}`, phone);
  showFormMsg('msg-volunteer', 'success', '报名成功！感谢您的加入，我们会尽快联系您。');
  form.reset();
  renderHome();
}

/* ============================================================
   通用模态框
   ============================================================ */
function showModal(html) {
  const mask = document.getElementById('modal-mask');
  const content = document.getElementById('modal-content');
  content.innerHTML = html;
  mask.classList.add('open');
}
function closeModal() {
  document.getElementById('modal-mask').classList.remove('open');
}
document.getElementById('modal-mask').addEventListener('click', function(e) {
  if (e.target === this) closeModal();
});

/* ============================================================
   删除确认
   ============================================================ */
function openConfirm(text, cb) {
  const mask = document.createElement('div');
  mask.className = 'confirm-mask open';
  mask.innerHTML = `
    <div class="confirm-box">
      <div class="confirm-icon">!</div>
      <div class="confirm-title">确认删除</div>
      <div class="confirm-text">${text}</div>
      <div class="confirm-actions">
        <button class="confirm-btn cancel">取消</button>
        <button class="confirm-btn ok">删除</button>
      </div>
    </div>
  `;
  document.body.appendChild(mask);

  mask.querySelector('.cancel').onclick = () => mask.remove();
  mask.querySelector('.ok').onclick = () => { mask.remove(); cb(); };
  mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
}

/* ============================================================
   前台用户：登录 / 注册 / 找回密码 / 登录拦截
   ============================================================ */
const USER_CURRENT_KEY = 'warmpaw_current_user';
const WARMPAW_PAGE_KEY = 'warmpaw_current_page'; // 记住刷新前所在页面，刷新后回到原页面



function getCurrentUser() {
  try { return JSON.parse(projectStorage.getItem(USER_CURRENT_KEY)); }
  catch (e) { return null; }
}

function restoreSession() {
  // 刷新后恢复登录态与所在页面：已登录则回到刷新前的页面，未登录停留在首页
  const cu = getCurrentUser();
  if (!cu) return;
  let saved = '';
  try { saved = projectStorage.getItem(WARMPAW_PAGE_KEY) || ''; } catch (e) {}
  if (!saved || saved === 'home') return; // 首页已是默认视图，无需切换
  if (saved === 'admin' && cu.role !== 'admin') return; // 非管理员不得进入后台
  const pages = ['home', 'pets', 'rescue', 'articles', 'about', 'donate', 'admin', 'myRecords'];
  if (pages.indexOf(saved) === -1) return;
  goPage(saved);
}
function updateAuthNav() {
  const btn = document.getElementById('user-auth-btn');
  if (!btn) return;
  const cur = getCurrentUser();
  if (cur) {
    btn.classList.add('logged-in');
    if (cur.role === 'admin') {
      btn.innerHTML = '<i class="fas fa-user-shield" style="margin-right:6px;"></i> 您好，管理员';
    } else {
      btn.innerHTML = '<i class="fas fa-user-check" style="margin-right:6px;"></i> 您好，' + (cur.username || cur.email);
    }
  } else {
    btn.classList.remove('logged-in');
    btn.innerHTML = '<i class="fas fa-user" style="margin-right:6px;"></i> 登录 / 注册';
    closeUserMenu();
  }
  const adminItem = document.getElementById('user-menu-admin');
  if (adminItem) adminItem.style.display = (cur && cur.role === 'admin') ? 'flex' : 'none';
  const recItem = document.getElementById('user-menu-records');
  if (recItem) recItem.style.display = (cur && cur.role !== 'admin') ? 'flex' : 'none';
  const deItem = document.getElementById('user-menu-deactivate');
  if (deItem) deItem.style.display = (cur && cur.role !== 'admin') ? 'flex' : 'none';
}
function onUserAuthBtnClick(e) {
  const cur = getCurrentUser();
  if (!cur) { openUserAuth('login'); return; }
  if (e) e.stopPropagation();
  const panel = document.getElementById('user-menu-panel');
  if (panel) panel.style.display = (panel.style.display === 'block') ? 'none' : 'block';
}
function closeUserMenu() {
  const panel = document.getElementById('user-menu-panel');
  if (panel) panel.style.display = 'none';
}
function enterAdminFromMenu() { closeUserMenu(); goPage('admin'); }





function askLogout() {
  closeUserMenu();
  const mask = document.createElement('div');
  mask.className = 'confirm-mask open';
  mask.innerHTML = `
    <div class="confirm-box">
      <div class="confirm-icon">!</div>
      <div class="confirm-title">提示</div>
      <div class="confirm-text">是否确认退出登录？</div>
      <div class="confirm-actions">
        <button class="confirm-btn cancel">取消</button>
        <button class="confirm-btn ok">确认退出</button>
      </div>
    </div>
  `;
  document.body.appendChild(mask);
  mask.querySelector('.cancel').onclick = () => mask.remove();
  mask.querySelector('.ok').onclick = () => {
    mask.remove();
    api('/api/logout', {});                 // 只调接口，不 reload
    showSuccessToast('退出成功！期待您的下次归来', 2000); };  // 先弹提示
    setTimeout(() => { location.reload(); }, 2000);       // 3 秒后再刷新
}
function doDeactivate() { api('/api/deactivate',{}); localStorage.clear(); sessionStorage.clear(); if ('caches' in window) caches.keys().then(keys=>Promise.all(keys.map(k=>caches.delete(k)))); location.replace('/'); }

function askDeactivate() {
  closeUserMenu();
  const mask = document.createElement('div');
  mask.className = 'confirm-mask open';
  mask.innerHTML = `
    <div class="confirm-box">
      <div class="confirm-icon">!</div>
      <div class="confirm-title">警告</div>
      <div class="confirm-text">注销本账号会将所有数据进行清除，无法恢复!(请谨慎选择)</div>
      <div class="confirm-actions">
        <button class="confirm-btn cancel">取消</button>
        <button class="confirm-btn ok" disabled>确认注销 (<span class="deact-cd">30</span>)</button>
      </div>
    </div>
  `;
  document.body.appendChild(mask);
  const okBtn = mask.querySelector('.ok');
  const cdEl = mask.querySelector('.deact-cd');
  okBtn.style.opacity = '.55';
  okBtn.style.cursor = 'not-allowed';
  let left = 30;
  const timer = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(timer);
      okBtn.innerHTML = '确认注销';   // 倒计时归零后，去掉括号和数字
      okBtn.disabled = false;
      okBtn.style.opacity = '1';
      okBtn.style.cursor = 'pointer';
    } else {
      cdEl.textContent = String(left);
    }
  }, 1000);
  mask.querySelector('.cancel').onclick = () => { clearInterval(timer); mask.remove(); };
  okBtn.onclick = () => {
    if (okBtn.disabled) return;
    clearInterval(timer);
    okBtn.disabled = true;            // 确认后锁定按钮，避免重复触发
    mask.remove();
    /* 倒计时走完后点击「确认注销」：先弹出「注销成功！」弹窗，停留 2.5 秒后自动消失，
       再清除本地数据并跳回首页（原先先跳转导致提示来不及显示） */
    showSuccessToast('注销成功！', 2000);
    setTimeout(doDeactivate, 2000);
  };
  // 弹窗外的遮罩区域点击不再关闭弹窗，只能通过 取消 / 确认注销 二选一操作
}
document.addEventListener('click', function (e) {
  const wrap = document.getElementById('user-menu');
  if (wrap && !wrap.contains(e.target)) closeUserMenu();
});
function openUserAuth(view) {
  // 登录/注册改为本页全屏视图，不再跳转独立页面
  var mask = document.getElementById('user-auth-mask');
  if (!mask) return;
  mask.classList.add('open');
  switchAuthView(view === 'register' ? 'register' : 'login');
}

function closeUserAuth() {
  if (_resetBusy) return;
  resetPasswordFlow();
  document.getElementById('user-auth-mask').classList.remove('open');
  ['login','register','reset'].forEach(v => {
    const el = document.getElementById('auth-error-' + v);
    if (el) { el.classList.remove('show'); el.textContent = ''; }
  });
}
function switchAuthView(view) {
  if (_resetBusy) return;
  resetPasswordFlow();
  ['login','register','reset'].forEach(v => {
    const el = document.getElementById('auth-view-' + v);
    if (el) el.style.display = (v === view) ? '' : 'none';
    const er = document.getElementById('auth-error-' + v);
    if (er) { er.classList.remove('show'); er.textContent = ''; }
  });
  const sl = document.getElementById('seg-login');
  const sr = document.getElementById('seg-register');
  if (sl) sl.classList.toggle('on', view === 'login');
  if (sr) sr.classList.toggle('on', view === 'register');
}

function _showAuthError(view, msg) {
  const e = document.getElementById('auth-error-' + view);
  if (e) { e.textContent = msg; e.classList.add('show'); }
}
function _showToast(msg) {
  const toast = document.getElementById('login-success-toast');
  const label = toast.querySelector('span:last-child');
  if (label) label.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

/* 通用居中成功提示：复用登录成功弹窗（图1模版）样式，可自定义显示时长 */
function showSuccessToast(msg, duration) {
  const toast = document.getElementById('login-success-toast');
  if (!toast) return;
  const label = toast.querySelector('span:last-child');
  if (label) label.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), duration);
}


async function handleUserLogin(e) {
  e.preventDefault();

  const account = document.getElementById('login-user').value.trim();
  const pass = document.getElementById('login-pass').value.trim();
  if (!account || !pass) { _showAuthError('login', '请填写用户名和密码'); return; }

  // 防止 3 秒等待期内重复点击提交
  const submitBtn = e.target.querySelector('.af-submit');
  if (submitBtn && submitBtn.disabled) return;

  try {
    // 调用现有登录接口（写法不变）
    const res = await api('/api/login', { account, password: pass });

    e.target.reset();
    _lockAuthSubmit(submitBtn, '登录成功，即将跳转…');

    // 管理员与普通用户提示区分（res.role 取决于接口返回结构）
    const isAdmin = res && (res.role === 'admin' || account.toLowerCase() === 'admin');
    _showToast(isAdmin ? '管理员登录成功！' : '登录成功！');

    // 2秒后再关闭登录视图并跳转首页
    setTimeout(() => {
      closeUserAuth();
      updateAuthNav();
      goPage('home');           // 管理员如需进后台，改成 goPage('admin')
      _unlockAuthSubmit(submitBtn, '登 录');
    }, 2000);
  } catch (err) {
    _showAuthError('login', err && err.message ? err.message : '登录失败，请重试');
  }
}

/* 辅助：锁定/解锁登录按钮，避免等待期内重复提交 */




function _lockAuthSubmit(btn, text) {
  if (!btn) return;
  btn.disabled = true;
  btn.dataset.originText = btn.textContent;
  btn.textContent = text;
}
function _unlockAuthSubmit(btn, text) {
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = text || btn.dataset.originText || '登 录';
}
function handleUserRegister(e) {
 e.preventDefault(); try { api('/api/register',{username:document.getElementById('reg-user').value.trim(),email:document.getElementById('reg-email').value.trim(),password:document.getElementById('reg-pass').value}); e.target.reset(); switchAuthView('login'); _showToast('注册成功，请登录！'); } catch(err) { _showAuthError('register',err.message); }
}

let _resetBusy = false;
let _resetCredentials = null;
function resetPasswordFlow() {
  const form = document.getElementById('reset-form');
  if (!form) return;
  form.reset();
  _resetCredentials = null;
  document.getElementById('reset-user').closest('.af-item').hidden = false;
  document.getElementById('reset-old-item').hidden = false;
  document.getElementById('reset-new-item').hidden = true;
  form.querySelectorAll('input').forEach(input => { input.disabled = input.id === 'reset-pass'; });
  _unlockAuthSubmit(form.querySelector('.af-submit'), '确认');
}
async function handleUserReset(e) {
  e.preventDefault();
  if (_resetBusy) return;
  const form = e.target, button = form.querySelector('.af-submit');
  const changing = !!_resetCredentials;
  const account = document.getElementById('reset-user').value.trim();
  const oldPassword = document.getElementById('reset-old-pass').value;
  const password = document.getElementById('reset-pass').value;
  const error = document.getElementById('auth-error-reset');
  error.textContent = ''; error.classList.remove('show');
  if (!changing && (!account || !oldPassword || oldPassword.length > 12)) {
    _showAuthError('reset', '请填写注册的用户名或邮箱和原密码'); return;
  }
  if (changing && (password.length < 6 || password.length > 12)) {
    _showAuthError('reset', '新密码长度须为6—12位'); return;
  }
  _resetBusy = true;
  _lockAuthSubmit(button, changing ? '更新中…' : '验证中…');
  form.querySelectorAll('input').forEach(input => { input.disabled = true; });
  try {
    const response = await fetch(changing ? '/api/password/change' : '/api/password/verify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changing ? { ..._resetCredentials, password } : { account, oldPassword })
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || '操作失败，请重试');
    showSuccessToast(changing ? '修改密码成功' : '验证成功', changing ? 2000 : 1500);
    await new Promise(resolve => setTimeout(resolve, changing ? 2000 : 1500));
    if (changing) {
      _resetBusy = false;
      switchAuthView('login');
      document.getElementById('login-pass').value = '';
      updateAuthNav();
      _showAuthError('login', '密码已修改，请使用新密码重新登录');
      document.getElementById('login-user').focus();
    } else {
      _resetCredentials = { account, oldPassword };
      document.getElementById('reset-old-pass').value = '';
      document.getElementById('reset-user').closest('.af-item').hidden = true;
      document.getElementById('reset-old-item').hidden = true;
      document.getElementById('reset-new-item').hidden = false;
      document.getElementById('reset-pass').disabled = false;
      document.getElementById('reset-pass').focus();
    }
  } catch (err) {
    _showAuthError('reset', err.message || '操作失败，请稍后重试');
  } finally {
    _resetBusy = false;
    if (_resetCredentials) {
      document.getElementById('reset-pass').disabled = false;
      _unlockAuthSubmit(button, '更新密码');
    } else {
      document.getElementById('reset-user').disabled = false;
      document.getElementById('reset-old-pass').disabled = false;
      _unlockAuthSubmit(button, '确认');
    }
  }
}

function requireLoginModal() {
  const mask = document.createElement('div');
  mask.className = 'confirm-mask open';
  mask.innerHTML = `
    <div class="confirm-box">
      <div class="confirm-icon">!</div>
      <div class="confirm-title">请先登录</div>
      <div class="confirm-text">该功能需要注册并登录后才能使用，是否前往登录？</div>
      <div class="confirm-actions">
        <button class="confirm-btn cancel">取消</button>
        <button class="confirm-btn ok" style="background:var(--accent);color:#FFFFFF;">去登录</button>
      </div>
    </div>
  `;
  document.body.appendChild(mask);
  mask.querySelector('.cancel').onclick = () => mask.remove();
  mask.querySelector('.ok').onclick = () => { mask.remove(); openUserAuth('login'); };
  mask.addEventListener('click', (ev) => { if (ev.target === mask) mask.remove(); });
}
// 登录视图已取消“点击遮罩空白关闭”，只能通过“← 返回首页”退出
updateAuthNav();


/* ============================================================
   后台管理：宠物
   ============================================================ */
const ADMIN_PAGE_SIZE = 10;
const adminState = {
  users: { page: 1 },
  pets: { page: 1 },
  articles: { page: 1 },
  records: { page: 1 },
  donations: { page: 1 },
  notices: { page: 1 }
};

/* ============================================================
   后台管理：全选 / 逐条勾选 / 取消 / 批量删除
   ============================================================ */
var SEL_STATE = {
  pets:      { mode: false, ids: [], pageIds: [] },
  articles:  { mode: false, ids: [], pageIds: [] },
  records:   { mode: false, ids: [], pageIds: [] },
  donations: { mode: false, ids: [], pageIds: [] },
  notices:   { mode: false, ids: [], pageIds: [] }
};

function _selHas(mod, sid) { return SEL_STATE[mod].ids.indexOf(String(sid)) !== -1; }

/* 每行左侧的选项框：始终渲染，可单独勾选 */
function selCellHtml(mod, id) {
  if (!SEL_STATE[mod].mode) return '';
  var sid = String(id);
  return '<td class="sel-td"><input type="checkbox" class="row-check"' +
    (_selHas(mod, sid) ? ' checked' : '') +
    ' onchange="onRowSelChange(\'' + mod + '\',\'' + sid + '\',this.checked)"></td>';
}

function applySelHead(mod) {
  var th = document.getElementById('th-sel-' + mod);
  var has = (SEL_STATE[mod].pageIds || []).length > 0;
  if (th) th.style.display = (has && SEL_STATE[mod].mode) ? '' : 'none';
}

function refreshSelBar(mod) {
  var st = SEL_STATE[mod];
  var pageIds = st.pageIds || [];
  var hasData = pageIds.length > 0;
  if (!hasData) st.mode = false;
  var anyOn = hasData && st.ids.length > 0;
  var allOn = hasData && pageIds.every(function (id) { return st.ids.indexOf(id) !== -1; });
  var countEl = document.getElementById('sel-count-' + mod);
  if (countEl) countEl.innerHTML = anyOn ? ('已勾选 <b>' + st.ids.length + '</b> 条') : '';
  var allEl = document.getElementById('sel-all-' + mod);
  if (allEl) allEl.checked = allOn;
  var lbl = document.getElementById('sel-all-lbl-' + mod);
  if (lbl) lbl.style.display = hasData ? '' : 'none';
  var cc = document.getElementById('btn-cancel-' + mod);
  /* 取消按钮：通过全选点亮后常驻，只有点它自己才消失 */
  if (cc) cc.style.display = (st.mode && hasData) ? '' : 'none';
  var dd = document.getElementById('btn-del-' + mod);
  if (dd) dd.style.display = anyOn ? '' : 'none';
}

function onToggleSelAll(mod, checked) {
  var st = SEL_STATE[mod];
  if (checked) {
    st.mode = true;
    (st.pageIds || []).forEach(function (id) { if (st.ids.indexOf(id) === -1) st.ids.push(id); });
  } else {
    st.ids = [];
  }
  renderAdminModule(mod);
}

/* 只有点击全选框右边的“取消”按钮，才会让所有行的选项框整体消失 */
function onCancelSel(mod) {
  var st = SEL_STATE[mod];
  st.mode = false;
  st.ids = [];
  renderAdminModule(mod);
}

function onRowSelChange(mod, id, checked) {
  var st = SEL_STATE[mod];
  var sid = String(id);
  if (checked) { if (st.ids.indexOf(sid) === -1) st.ids.push(sid); }
  else { st.ids = st.ids.filter(function (x) { return x !== sid; }); }
  refreshSelBar(mod);
}

function renderAdminModule(mod) {
  if (mod === 'pets') renderAdminPets();
  else if (mod === 'articles') renderAdminArticles();
  else if (mod === 'records') renderAdminRecords();
  else if (mod === 'donations') renderAdminDonations();
  else if (mod === 'notices') renderAdminNotices();
}

/* 批量删除：居中弹窗询问是否删除选中的 N 条记录信息 */
function batchDeleteSel(mod) {
  var st = SEL_STATE[mod];
  if (!st.ids.length) { alert('请先勾选需要删除的记录'); return; }
  var n = st.ids.length;
  openConfirm('是否删除选中的 ' + n + ' 条记录信息？', function () {
    var ids = st.ids.slice();
    var keep = function (x) { return ids.indexOf(String(x.id)) === -1; };
    if (mod === 'pets') savePets(loadPets().filter(keep));
    else if (mod === 'articles') saveArticles(loadArticles().filter(keep));
    else if (mod === 'records') {
      saveRecords(loadRecords().filter(keep));
      saveGlobalNotices(getGlobalNotices().filter(function (nn) { return ids.indexOf(String(nn.sourceId)) === -1; }));
    }
    else if (mod === 'donations') {
      saveDonationsList(loadDonations().filter(keep));
      saveGlobalNotices(getGlobalNotices().filter(function (nn) { return ids.indexOf(String(nn.sourceId)) === -1; }));
    }
    else if (mod === 'notices') saveGlobalNotices(getGlobalNotices().filter(keep));
    st.ids = [];
    renderAdmin();
    renderHome();
    renderMsgBadge();
    if (typeof renderArticlesPage === 'function') { try { renderArticlesPage(); } catch (e) {} }
    if (typeof renderDonation === 'function') { try { renderDonation(); } catch (e) {} }
    showSuccessToast('删除成功，共删除 ' + n + ' 条！', 2500);
  });
}

function renderAdmin() {
  renderAdminUsers();
  renderAdminPets();
  renderAdminArticles();
  renderAdminRecords();
  renderAdminDonations();
  renderAdminNotices();
}

function switchAdminTab(tab, btn) {
  /* 只重置顶级标签高亮，「救助申报管理」内的子标签（含并入的捐赠管理）由 renderRecordPanelView 维护 */
  document.querySelectorAll('.admin-tab[data-admin]').forEach(t => t.classList.remove('active'));
  if (btn) btn.classList.add('active');

  ['pets', 'articles', 'records', 'notices', 'users'].forEach(t => {
    const el = document.getElementById('admin-' + t + '-panel');
    if (el) el.style.display = t === tab ? 'block' : 'none';
  });

  if (tab === 'users') renderAdminUsers();
  if (tab === 'pets') renderAdminPets();
  if (tab === 'articles') renderAdminArticles();
  if (tab === 'records') renderRecordPanelView();
  if (tab === 'notices') renderAdminNotices();
}

function renderAdminPets() {
  const search = (document.getElementById('search-pets').value || '').trim().toLowerCase();
  let pets = loadPets();
  if (search) {
    pets = pets.filter(p => p.name.toLowerCase().includes(search) || p.breed.toLowerCase().includes(search));
  }

  const total = pets.length;
  const totalPages = Math.ceil(total / ADMIN_PAGE_SIZE);
  if (adminState.pets.page < 1) adminState.pets.page = 1;
  if (adminState.pets.page > totalPages && totalPages > 0) adminState.pets.page = totalPages;

  const start = (adminState.pets.page - 1) * ADMIN_PAGE_SIZE;
  const pageItems = pets.slice(start, start + ADMIN_PAGE_SIZE);

  const tbody = document.getElementById('admin-pet-tbody');
  if (pageItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="' + (7 + (SEL_STATE.pets.mode ? 1 : 0)) + '" style="text-align:center;padding:40px;color:var(--ink-soft);">暂无宠物数据</td></tr>';
  } else {
    tbody.innerHTML = pageItems.map(p => `
      <tr>
        ${selCellHtml('pets', p.id)}<td>${p.name}</td>
        <td>${p.species || '—'}</td>
        <td>${p.breed}</td>
        <td>${p.age}</td>
        <td><span class="badge ${p.status === '待领养' ? 'badge-adopt' : 'badge-rescue'}">${p.status}</span></td>
        <td>${p.health}</td>
        <td class="actions">
          <button class="btn-sm-edit" onclick="openPetModal(${p.id})">编辑</button>
          <button class="btn-sm-del" onclick="deletePet(${p.id})">删除</button>
        </td>
      </tr>
    `).join('');
  }

  SEL_STATE.pets.pageIds = pageItems.map(function (x) { return String(x.id); });
  applySelHead('pets');
  refreshSelBar('pets');
  renderAdminPager('admin-pet-pager', total, totalPages, adminState.pets.page, 'goAdminPetPage');
}

function goAdminPetPage(page) {
  adminState.pets.page = page;
  renderAdminPets();
}

function renderAdminPager(elId, total, totalPages, page, fn) {
  const el = document.getElementById(elId);
  if (total <= ADMIN_PAGE_SIZE) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }
  el.style.display = 'flex';

  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 4) pages.push('...');
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 3) pages.push('...');
    pages.push(totalPages);
  }

  const nums = pages.map(p => p === '...'
    ? '<span class="pager-ellipsis">…</span>'
    : '<button class="pager-num' + (p === page ? ' active' : '') + '" onclick="' + fn + '(' + p + ')">' + p + '</button>'
  ).join('');

  el.innerHTML =
    '<div class="pager-info">共 ' + total + ' 条 · 第 ' + page + ' / ' + totalPages + ' 页</div>' +
    '<div class="pager-btns">' +
      '<button class="pager-btn" onclick="' + fn + '(1)"' + (page <= 1 ? ' disabled' : '') + '>首页</button>' +
      '<button class="pager-btn" onclick="' + fn + '(' + (page - 1) + ')"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      nums +
      '<button class="pager-btn" onclick="' + fn + '(' + (page + 1) + ')"' + (page >= totalPages ? ' disabled' : '') + '>下一页</button>' +
      '<button class="pager-btn" onclick="' + fn + '(' + totalPages + ')"' + (page >= totalPages ? ' disabled' : '') + '>尾页</button>' +
    '</div>';
}

/* 宠物图片：链接输入预览 + 本地上传转 base64 */
function updatePetImagePreview(url) {
  const box = document.getElementById('pet-image-preview');
  const img = document.getElementById('pet-image-preview-img');
  if (!box || !img) return;
  if (url) {
    img.src = url;
    box.style.display = '';
  } else {
    img.src = '';
    box.style.display = 'none';
  }
}

function handlePetImageUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    alert('请选择图片文件');
    input.value = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    alert('图片请控制在 2MB 以内');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = function (e) {
    const dataUrl = e.target.result;
    const field = document.getElementById('pet-image');
    if (field) {
      field.value = dataUrl;
      updatePetImagePreview(dataUrl);
    }
  };
  reader.readAsDataURL(file);
  input.value = '';
}

/* 新增/编辑宠物模态框 */
function openPetModal(id) {
  const isEdit = !!id;
  const pet = isEdit ? loadPets().find(p => p.id === id) : null;
  showModal(`
    <button class="modal-close" onclick="closeModal()">×</button>
    <h3>${isEdit ? '编辑宠物' : '新增宠物'}</h3>
    <div class="form-group">
      <label>名称 <span class="req">*</span></label>
      <input type="text" id="pet-name" value="${pet ? pet.name : ''}" placeholder="宠物名称">
    </div>
    <div class="form-group">
      <label>种类 <span class="req">*</span></label>
      <input type="text" id="pet-species" value="${pet ? (pet.species || '') : ''}" placeholder="如：猫、狗、兔">
    </div>
    <div class="form-group">
      <label>品种 <span class="req">*</span></label>
      <input type="text" id="pet-breed" value="${pet ? pet.breed : ''}" placeholder="品种">
    </div>
    <div class="form-group">
      <label>年龄 <span class="req">*</span></label>
      <select id="pet-age">
        <option value="幼年" ${pet && pet.age === '幼年' ? 'selected' : ''}>幼年</option>
        <option value="成年" ${pet && pet.age === '成年' ? 'selected' : ''}>成年</option>
        <option value="老年" ${pet && pet.age === '老年' ? 'selected' : ''}>老年</option>
      </select>
    </div>
    <div class="form-group">
      <label>状态 <span class="req">*</span></label>
      <select id="pet-status">
        <option value="待领养" ${pet && pet.status === '待领养' ? 'selected' : ''}>待领养</option>
        <option value="待救助" ${pet && pet.status === '待救助' ? 'selected' : ''}>待救助</option>
      </select>
    </div>
    <div class="form-group">
      <label>健康状况</label>
      <input type="text" id="pet-health" value="${pet ? pet.health : ''}" placeholder="如：已绝育 / 已免疫">
    </div>
    <div class="form-group">
      <label>宠物图片</label>
      <div style="display:flex; gap:8px; align-items:stretch;">
        <input type="text" id="pet-image" value="${pet ? (pet.img || '') : ''}" placeholder="请输入图片链接" style="flex:1;" oninput="updatePetImagePreview(this.value)">
        <button type="button" class="btn btn-outline" style="white-space:nowrap;" onclick="document.getElementById('pet-image-file').click()"><i class="fas fa-upload" style="margin-right:6px;"></i>本地上传</button>
        <input type="file" id="pet-image-file" accept="image/*" style="display:none;" onchange="handlePetImageUpload(this)">
      </div>
      <div id="pet-image-preview" style="margin-top:8px;${pet && pet.img ? '' : 'display:none;'}">
        <img id="pet-image-preview-img" src="${pet ? (pet.img || '') : ''}" alt="预览" style="max-width:160px; max-height:120px; border-radius:8px; border:1px solid var(--border); object-fit:cover;">
      </div>
    </div>
    <div class="form-group">
      <label>描述</label>
      <textarea id="pet-desc" rows="3">${pet ? pet.desc : ''}</textarea>
    </div>
    <div style="display:flex; gap:12px; justify-content:flex-end; margin-top:24px;">
      <button class="btn btn-outline" onclick="closeModal()">取消</button>
      <button class="btn btn-primary" onclick="savePet(${isEdit ? id : 'null'})">保存</button>
    </div>
  `);
}

function savePet(id) {
  const name = document.getElementById('pet-name').value.trim();
  const species = document.getElementById('pet-species').value.trim();
  const breed = document.getElementById('pet-breed').value.trim();
  const age = document.getElementById('pet-age').value;
  const status = document.getElementById('pet-status').value;
  const health = document.getElementById('pet-health').value.trim();
  const image = document.getElementById('pet-image').value.trim();
  const desc = document.getElementById('pet-desc').value.trim();

  if (!name || !species || !breed) {
    alert('请填写名称、种类和品种');
    return;
  }

  let pets = loadPets();
  if (id) {
    const idx = pets.findIndex(p => p.id === id);
    if (idx !== -1) {
      pets[idx] = { ...pets[idx], name, species, breed, age, status, health, desc, img: image || pets[idx].img };
    }
  } else {
    pets.push({
      id: Date.now(),
      name, breed, age,
      ageNum: age === '幼年' ? 0.5 : (age === '成年' ? 3 : 8),
      status, health, desc,
      img: image || "/image/dfd93dd5e027356a7d2d197f30051ddda8e374c8f30bc48cc4c273fa734b3ab6.jpg",
      species
    });
  }
  savePets(pets);
  closeModal();
  renderAdminPets();
  renderHome();
  showSuccessToast(id ? '更新成功！' : '新增成功！', 2500);
}

function deletePet(id) {
  const p = loadPets().find(x => x.id === id);
  openConfirm('宠物「' + (p ? p.name : id) + '」', function() {
    savePets(loadPets().filter(x => x.id !== id));
    renderAdminPets();
    renderHome();
    showSuccessToast('删除成功！', 2500);
  });
}

/* ============================================================
   后台管理：资讯
   ============================================================ */
function renderAdminArticles() {
  const search = (document.getElementById('search-articles').value || '').trim().toLowerCase();
  let articles = loadArticles();
  if (search) {
    articles = articles.filter(a => a.title.toLowerCase().includes(search) || a.cat.toLowerCase().includes(search));
  }

  const total = articles.length;
  const totalPages = Math.ceil(total / ADMIN_PAGE_SIZE);
  if (adminState.articles.page < 1) adminState.articles.page = 1;
  if (adminState.articles.page > totalPages && totalPages > 0) adminState.articles.page = totalPages;

  const start = (adminState.articles.page - 1) * ADMIN_PAGE_SIZE;
  const pageItems = articles.slice(start, start + ADMIN_PAGE_SIZE);

  const tbody = document.getElementById('admin-article-tbody');
  if (pageItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="' + (4 + (SEL_STATE.articles.mode ? 1 : 0)) + '" style="text-align:center;padding:40px;color:var(--ink-soft);">暂无资讯数据</td></tr>';
  } else {
    tbody.innerHTML = pageItems.map(a => `
      <tr>
        ${selCellHtml('articles', a.id)}<td>${a.title}</td>
        <td><span class="article-tag tag-case" style="font-size:0.7rem;">${a.cat}</span></td>
        <td>${a.date}</td>
        <td class="actions">
          <button class="btn-sm-edit" onclick="openArticleModal(${a.id})">编辑</button>
          <button class="btn-sm-del" onclick="deleteArticle(${a.id})">删除</button>
        </td>
      </tr>
    `).join('');
  }

  SEL_STATE.articles.pageIds = pageItems.map(function (x) { return String(x.id); });
  applySelHead('articles');
  refreshSelBar('articles');
  renderAdminPager('admin-article-pager', total, totalPages, adminState.articles.page, 'goAdminArticlePage');
}

function goAdminArticlePage(page) {
  adminState.articles.page = page;
  renderAdminArticles();
}

function openArticleModal(id) {
  const isEdit = !!id;
  const article = isEdit ? loadArticles().find(a => a.id === id) : null;
  showModal(`
    <button class="modal-close" onclick="closeModal()">×</button>
    <h3>${isEdit ? '编辑资讯' : '新增资讯'}</h3>
    <div class="form-group">
      <label>标题 <span class="req">*</span></label>
      <input type="text" id="article-title" value="${article ? article.title : ''}">
    </div>
    <div class="form-group">
      <label>分类</label>
      <select id="article-cat">
        <option value="救助知识" ${article && article.cat === '救助知识' ? 'selected' : ''}>救助知识</option>
        <option value="成功案例" ${article && article.cat === '成功案例' ? 'selected' : ''}>成功案例</option>
        <option value="公益活动" ${article && article.cat === '公益活动' ? 'selected' : ''}>公益活动</option>
      </select>
    </div>
    <div class="form-group">
      <label>日期</label>
      <input type="date" id="article-date" value="${article ? article.date : new Date().toISOString().slice(0,10)}">
    </div>
    <div class="form-group">
      <label>内容</label>
      <textarea id="article-content" rows="5">${article ? article.content : ''}</textarea>
    </div>
    <div style="display:flex; gap:12px; justify-content:flex-end; margin-top:24px;">
      <button class="btn btn-outline" onclick="closeModal()">取消</button>
      <button class="btn btn-primary" onclick="saveArticle(${isEdit ? id : 'null'})">保存</button>
    </div>
  `);
}

function saveArticle(id) {
  const title = document.getElementById('article-title').value.trim();
  const cat = document.getElementById('article-cat').value;
  const date = document.getElementById('article-date').value;
  const content = document.getElementById('article-content').value.trim();

  if (!title) { alert('请填写标题'); return; }

  let articles = loadArticles();
  if (id) {
    const idx = articles.findIndex(a => a.id === id);
    if (idx !== -1) articles[idx] = { ...articles[idx], title, cat, date, content };
  } else {
    articles.push({ id: Date.now(), title, cat, date, content });
  }
  saveArticles(articles);
  closeModal();
  renderAdminArticles();
  renderHome();
  renderArticlesPage();
  showSuccessToast(id ? '更新成功！' : '新增成功！', 2500);
}

function deleteArticle(id) {
  const a = loadArticles().find(x => x.id === id);
  openConfirm('资讯「' + (a ? a.title : id) + '」', function() {
    saveArticles(loadArticles().filter(x => x.id !== id));
    renderAdminArticles();
    renderHome();
    renderArticlesPage();
    showSuccessToast('删除成功！', 2500);
  });
}

/* ============================================================
   后台管理：救助申请
   ============================================================ */
/* ============================================================
   救助申请管理：按表单类型（发现流浪宠物 / 领养申请 / 志愿者报名）分类显示
   表头标签与行内容均按对应表单的填写字段渲染，其余模块不受影响
   ============================================================ */
var activeRecordForm = 'adopt';
var RECORD_FORM_TYPE = { stray: '发现流浪宠物', adopt: '领养申请', volunteer: '志愿者报名' };

/* 把 details 字符串（用 " | " 拼接，可能带「字段名：」前缀）拆回字段值 */
function _recPart(r, i) {
  var parts = (r.details || '').split('|').map(function (s) { return s.trim(); });
  var v = parts[i];
  if (v == null || v === '') return '-';
  var cleaned = v.replace(/^[^：:]{1,10}[：:]\s*/, '').trim();
  return cleaned || '-';
}

/* 每种表单对应的列定义（标签 = 该表单实际填写字段） */
var RECORD_COLS = {
  stray: [
    { label: '姓名',     fn: function (r) { return r.name || '-'; } },
    { label: '发现地点', fn: function (r) { return _recPart(r, 0); } },
    { label: '宠物类型', fn: function (r) { return _recPart(r, 1); } },
    { label: '状况描述', fn: function (r) { return _recPart(r, 2); }, cls: 'record-details' },
    { label: '联系方式', fn: function (r) { return r.phone || '-'; } }
  ],
  adopt: [
    { label: '姓名',     fn: function (r) { return r.name || '-'; } },
    { label: '意向宠物', fn: function (r) { return _recPart(r, 0); } },
    { label: '养宠经验', fn: function (r) { return _recPart(r, 1); } },
    { label: '补充说明', fn: function (r) { return _recPart(r, 2); }, cls: 'record-details' },
    { label: '联系方式', fn: function (r) { return r.phone || '-'; } }
  ],
  volunteer: [
    { label: '姓名',       fn: function (r) { return r.name || '-'; } },
    { label: '可参与方向', fn: function (r) { return _recPart(r, 0); } },
    { label: '可服务时间', fn: function (r) { return _recPart(r, 1); } },
    { label: '联系方式',   fn: function (r) { return r.phone || '-'; } }
  ]
};

function switchAdminRecordForm(type, btn) {
  activeRecordForm = type;
  document.querySelectorAll('#admin-records-panel .admin-tab').forEach(function (t) {
    t.classList.toggle('active', t.getAttribute('data-rform') === type);
  });
  if (type === 'donations') adminState.donations.page = 1;
  else adminState.records.page = 1;
  renderRecordPanelView();
}

/* 「救助申报管理」面板内的子视图切换：
   发现流浪宠物 / 领养申请 / 志愿者报名 三类申报表单，以及由顶级标签并入、
   位于志愿者报名右侧的「捐赠管理」。两套工具条与表格互斥显示。 */
function renderRecordPanelView() {
  var isDonate = activeRecordForm === 'donations';
  var selBar = document.getElementById('sel-bar-records');
  var formView = document.getElementById('records-form-view');
  var donateView = document.getElementById('admin-donations-panel');
  if (selBar) selBar.style.display = isDonate ? 'none' : 'flex';
  if (formView) formView.style.display = isDonate ? 'none' : 'block';
  if (donateView) donateView.style.display = isDonate ? 'block' : 'none';
  if (isDonate) renderAdminDonations();
  else renderAdminRecords();
}

function renderAdminRecords() {
  document.querySelectorAll('#admin-records-panel .admin-tab').forEach(function (t) {
    t.classList.toggle('active', t.getAttribute('data-rform') === activeRecordForm);
  });
  /* 当前子视图是「捐赠管理」时，表格由 renderAdminDonations 渲染，此处不再覆盖申报表头 */
  if (activeRecordForm === 'donations') return;

  var typeName = RECORD_FORM_TYPE[activeRecordForm] || '领养申请';
  var searchEl = document.getElementById('search-records');
  var search = ((searchEl && searchEl.value) || '').trim().toLowerCase();
  var records = loadRecords().filter(function (r) { return r.type === typeName; });
  if (search) {
    records = records.filter(function (r) {
      return (r.name || '').toLowerCase().includes(search) || (r.phone || '').includes(search);
    });
  }
  records.sort(function (a, b) {
    return Number(b.status === '待审核') - Number(a.status === '待审核') || b.id - a.id;
  });

  var total = records.length;
  var totalPages = Math.ceil(total / ADMIN_PAGE_SIZE);
  if (adminState.records.page < 1) adminState.records.page = 1;
  if (adminState.records.page > totalPages && totalPages > 0) adminState.records.page = totalPages;

  var start = (adminState.records.page - 1) * ADMIN_PAGE_SIZE;
  var pageItems = records.slice(start, start + ADMIN_PAGE_SIZE);

  var cols = RECORD_COLS[activeRecordForm] || RECORD_COLS.adopt;
  var colspan = cols.length + 2 + (SEL_STATE.records.mode ? 1 : 0);

  var thead = document.getElementById('admin-record-thead');
  if (thead) {
    thead.innerHTML = '<tr>' + (SEL_STATE.records.mode ? '<th class="sel-th">选择</th>' : '') +
      cols.map(function (c) { return '<th>' + c.label + '</th>'; }).join('') +
      '<th>审核状态</th><th>操作</th></tr>';
  }

  var tbody = document.getElementById('admin-record-tbody');
  if (pageItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="' + colspan + '" style="text-align:center;padding:40px;color:var(--ink-soft);">暂无' + typeName + '</td></tr>';
  } else {
    tbody.innerHTML = pageItems.map(function (r) {
      var statusBadge = '';
      if (r.status === '待审核') statusBadge = '<span class="badge badge-pending">待审核</span>';
      else if (r.status === '已通过') statusBadge = '<span class="badge badge-approved">已通过</span>';
      else if (r.status === '已驳回') statusBadge = '<span class="badge badge-rejected">已驳回</span>';

      var cells = cols.map(function (c) {
        var cls = c.cls ? ' class="' + c.cls + '"' : '';
        return '<td' + cls + '>' + c.fn(r) + '</td>';
      }).join('');

      var ops = '';
      if (r.status === '待审核') {
        ops += '<button class="btn-sm-pass" onclick="auditRecord(' + r.id + ', \'pass\')">通过</button>';
        ops += '<button class="btn-sm-reject" onclick="auditRecord(' + r.id + ', \'reject\')">驳回</button>';
      }
      ops += '<button class="btn-sm-del" onclick="deleteRecord(' + r.id + ')">删除</button>';

      return '<tr>' + selCellHtml('records', r.id) + cells + '<td>' + statusBadge + '</td><td class="actions">' + ops + '</td></tr>';
    }).join('');
  }

  SEL_STATE.records.pageIds = pageItems.map(function (x) { return String(x.id); });
  applySelHead('records');
  refreshSelBar('records');
  renderAdminPager('admin-record-pager', total, totalPages, adminState.records.page, 'goAdminRecordPage');
}

function goAdminRecordPage(page) {
  adminState.records.page = page;
  renderAdminRecords();
}

function auditRecord(id, action) {
  const records = loadRecords();
  const idx = records.findIndex(r => r.id === id);
  if (idx === -1) return;

  const record = records[idx];
  if (record.status !== '待审核') {
    alert('该记录已经审核过了！');
    return;
  }

  if (action === 'pass') {
    record.status = '已通过';
    pushApproveNotice(record);
    saveRecords(records);
    showSuccessToast('更新成功！', 2500);
  } else {
    /* 驳回：先向申报人推送审核结果通知，再自动删除该条申报记录本体——
       用户「我的救助记录」与后台「救助管理」均不再保留已驳回条目，管理员无需手动删除；
       驳回通知继续保留在消息中心，用户可自行删除该通知 */
    pushRejectNotice(record);
    saveRecords(records.filter(r => r.id !== id));
    showSuccessToast('已驳回，自动删除成功，审核结果已通知用户！', 2500);
  }

  renderAdminRecords();
  renderHome();
  if (typeof renderMyRecords === 'function') { try { renderMyRecords(); } catch (e) {} }
  if (typeof renderMsgList === 'function') { try { renderMsgList(); } catch (e) {} }
}

function deleteRecord(id) {
  const r = loadRecords().find(x => x.id === id);
  openConfirm('申请记录（提交人：' + (r ? r.name : id) + '），相关审核结果通知将一并删除', function () {
    // 删除申请记录
    saveRecords(loadRecords().filter(r => r.id !== id));
    // 级联删除：系统公告中关联该申请的审核通知（通过/驳回均一并删除）
    const notices = getGlobalNotices().filter(n => n.sourceId !== id);
    saveGlobalNotices(notices);
    renderAdminRecords();
    renderAdminNotices();
    renderMsgBadge();
    renderHome();
    showSuccessToast('删除成功！', 2500);
  });
}

/* ============================================================
   后台管理：系统公告
   ============================================================ */
function renderAdminNotices() {
  const search = (document.getElementById('search-notices').value || '').trim().toLowerCase();
  let notices = getGlobalNotices().filter(n => !['pass', 'reject'].includes(n.result) && ((n.type || '平台通知') === '平台通知' || n.visibleTo === 'all'));
  if (search) {
    notices = notices.filter(n => (n.type || '').toLowerCase().includes(search) || (n.content || '').toLowerCase().includes(search));
  }
  notices.sort((a, b) => _noticeTimeVal(b) - _noticeTimeVal(a));

  const total = notices.length;
  const totalPages = Math.ceil(total / ADMIN_PAGE_SIZE);
  if (adminState.notices.page < 1) adminState.notices.page = 1;
  if (adminState.notices.page > totalPages && totalPages > 0) adminState.notices.page = totalPages;

  const start = (adminState.notices.page - 1) * ADMIN_PAGE_SIZE;
  const pageItems = notices.slice(start, start + ADMIN_PAGE_SIZE);

  const tbody = document.getElementById('admin-notice-tbody');
  if (pageItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="' + (4 + (SEL_STATE.notices.mode ? 1 : 0)) + '" style="text-align:center;padding:40px;color:var(--ink-soft);">暂无系统公告</td></tr>';
  } else {
    tbody.innerHTML = pageItems.map(n => `
      <tr>
        ${selCellHtml('notices', n.id)}<td>${n.type || '平台通知'}</td>
        <td class="record-details">${n.content}</td>
        <td>${n.time}</td>
        <td class="actions">
          <button class="btn-sm-del" onclick="deleteNotice('${n.id}')">删除</button>
        </td>
      </tr>
    `).join('');
  }

  SEL_STATE.notices.pageIds = pageItems.map(function (x) { return String(x.id); });
  applySelHead('notices');
  refreshSelBar('notices');
  renderAdminPager('admin-notice-pager', total, totalPages, adminState.notices.page, 'goAdminNoticePage');
}

function goAdminNoticePage(page) {
  adminState.notices.page = page;
  renderAdminNotices();
}

function openNoticeModal() {
  showModal(`
    <button class="modal-close" onclick="closeModal()">×</button>
    <h3>新增系统公告</h3>
    <div class="form-group">
      <label>通知类型</label>
      <select id="notice-type">
        <option value="平台通知">平台通知</option>
      </select>
    </div>
    <div class="form-group">
      <label>通知内容</label>
      <textarea id="notice-content" rows="4" placeholder="请输入公告内容"></textarea>
    </div>
    <div style="display:flex; gap:12px; justify-content:flex-end; margin-top:24px;">
      <button class="btn btn-outline" onclick="closeModal()">取消</button>
      <button class="btn btn-primary" onclick="saveNotice()">发布</button>
    </div>
  `);
}

function saveNotice() {
  const type = document.getElementById('notice-type').value;
  const content = document.getElementById('notice-content').value.trim();
  if (!content) { alert('请填写通知内容'); return; }

  const list = getGlobalNotices();
  list.unshift({
    id: 'n_' + Date.now(),
    type,
    content,
    /* 平台通知属于公开信息：发布后对所有用户可见（含未登录访客），不绑定归属人 */
    visibleTo: 'all',
    owner: '',
    time: new Date().toLocaleString('zh-CN'),
    read: false
  });
  saveGlobalNotices(list);
  closeModal();
  renderAdminNotices();
  renderMsgBadge();
  showSuccessToast('新增成功！', 2500);
}

function deleteNotice(id) {
  openConfirm('这条系统公告', function() {
    const list = getGlobalNotices().filter(n => n.id !== id);
    saveGlobalNotices(list);
    renderAdminNotices();
    renderMsgBadge();
    showSuccessToast('删除成功！', 2500);
  });
}

/* ============================================================
   回到顶部按钮逻辑
   ============================================================ */
const backToTopBtn = document.getElementById('backToTopBtn');

function updateBackToTop() {
  const scrollTop = window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  if (docHeight > 0 && scrollTop > docHeight / 2) {
    backToTopBtn.classList.add('show');
  } else {
    backToTopBtn.classList.remove('show');
  }
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.addEventListener('scroll', updateBackToTop, { passive: true });
window.addEventListener('resize', updateBackToTop);
document.addEventListener('DOMContentLoaded', updateBackToTop);

const ro = new ResizeObserver(() => updateBackToTop());
ro.observe(document.body);

/* ============================================================
   初始化
   ============================================================ */
/* ============================================================
   首页 Hero 轮播：从宠物信息随机取 5 张，每次打开网页随机更新
   ============================================================ */
let heroSlideTimer = null;
window._heroCur = 0;
function initHeroCarousel() {
  const pets = loadPets().filter(p => p && p.img);
  const picks = shuffleArray(pets).slice(0, 5);
  const slidesBox = document.getElementById('hero-slides');
  const dotsBox = document.getElementById('hero-dots');
  if (!slidesBox || !picks.length) return;
  slidesBox.innerHTML = picks.map((p, i) =>
    '<div class="hero-slide ' + (i === 0 ? 'active' : '') + '">' +
      '<img src="' + p.img + '" alt="' + p.name + '" onerror="this.style.display=\'none\'">' +
      '<div class="hero-cap">' + p.name + ' · ' + p.species + ' · ' + p.status + '</div>' +
    '</div>').join('');
  dotsBox.innerHTML = picks.map((p, i) =>
    '<span class="' + (i === 0 ? 'active' : '') + '" onclick="setHeroSlide(' + i + ')"></span>').join('');
  window._heroCur = 0;
  if (heroSlideTimer) clearInterval(heroSlideTimer);
  if (picks.length > 1) heroSlideTimer = setInterval(() => setHeroSlide(window._heroCur + 1), 4000);
}
function setHeroSlide(idx) {
  const slides = document.querySelectorAll('#hero-slides .hero-slide');
  const dots = document.querySelectorAll('#hero-dots span');
  if (!slides.length) return;
  const n = slides.length;
  const cur = ((idx % n) + n) % n;
  window._heroCur = cur;
  slides.forEach((s, i) => s.classList.toggle('active', i === cur));
  dots.forEach((d, i) => d.classList.toggle('active', i === cur));
}

/* ============================================================
   捐赠公示：每月捐赠，姓名/电话脱敏，从下往上滚动，悬停暂停
   ============================================================ */
const STORAGE_KEY_DONATIONS = 'nz_donations_v2';

/* 取一条捐赠记录所属的公示年月份：优先 month 字段，缺失时从 date 推导（统一为 YYYY-MM） */
function donationMonthOf(d) {
  if (!d) return '';
  const mo = String(d.month || '').trim();
  if (/^\d{4}-\d{1,2}$/.test(mo)) {
    const pp = mo.split('-');
    return pp[0] + '-' + String(parseInt(pp[1], 10)).padStart(2, '0');
  }
  const dm = String(d.date || '').trim().match(/^(\d{4})[\/-](\d{1,2})/);
  if (dm) return dm[1] + '-' + String(parseInt(dm[2], 10)).padStart(2, '0');
  return '';
}
/* 统计后台「捐赠管理」中各年月份的「已通过」笔数：{ '2026-11': 10, ... } */
function donationMonthCounts() {
  const counts = {};
  loadDonations().forEach(function (d) {
    if (d.status !== '已通过') return;
    const mo = donationMonthOf(d);
    if (!mo) return;
    counts[mo] = (counts[mo] || 0) + 1;
  });
  return counts;
}
/* 捐赠公示可选月份：与后台「捐赠管理」实时联动——
   仅列出仍有「已通过」捐赠记录的年月份；某年月份的信息被全部删除后（如 2026-11），
   公示月份栏目中的该年月份随之自动消失。 */
function donationMonthList() {
  const counts = donationMonthCounts();
  return Object.keys(counts).filter(function (mo) { return counts[mo] > 0; }).sort();
}

function loadDonations() {
  return _normalizeDonations(JSON.parse(projectStorage.getItem(STORAGE_KEY_DONATIONS) || '[]'));
}
function _normalizeDonations(arr) {
  return (arr || []).map((d, i) => ({
    ...d, id: (d.id != null ? d.id : ('d_seed_' + i)),
    status: (d.status || '已通过')
  }));
}
function maskDonateName(name) {
  if (!name) return '爱心人士';
  const s = String(name).trim();
  if (/^1\d{10}$/.test(s)) return '爱心人士';
  if (s.length <= 1) return s + '*';
  if (s.length === 2) return s[0] + '*';
  return s[0] + '*'.repeat(s.length - 1);
}
let donateSelectedMonth = null;
/* 公示月份下拉项：只列有公示数据的年月份，并显示该月可公示笔数 */
function _donateMonthOptionsHtml(months) {
  if (!months.length) return '<div class="donate-month-empty">捐赠管理中暂无可公示的月份</div>';
  const counts = donationMonthCounts();
  return months.slice().reverse().map(function (mm) {
    return '<div class="donate-month-opt' + (mm === donateSelectedMonth ? ' active' : '') + '" onclick="selectDonateMonth(\'' + mm + '\')">' +
      '<span class="donate-month-opt-name">' + mm + '</span>' +
      '<span class="donate-month-opt-cnt">' + counts[mm] + ' 笔</span></div>';
  }).join('');
}
/* 下拉处于展开状态时同步刷新选项：删除记录后即时反映月份消失 */
function _syncDonateMonthDropdown(months) {
  const dd = document.getElementById('donate-month-dropdown');
  if (dd && dd.style.display === 'block') dd.innerHTML = _donateMonthOptionsHtml(months);
}
function renderDonation() {
  const months = donationMonthList();
  const monthEl = document.getElementById('donate-month');
  const trackEl = document.getElementById('donate-track');
  /* 后台已无任何可公示记录：公示月份栏目同步清空 */
  if (!months.length) {
    donateSelectedMonth = null;
    if (monthEl) monthEl.innerHTML = '<i class="fas fa-calendar-alt" style="margin-right:6px;"></i>暂无公示捐赠 <i class="fas fa-chevron-down" style="margin-left:6px;font-size:.8em;"></i>';
    if (trackEl) trackEl.innerHTML = '<div class="empty" style="padding:30px 0;font-size:.85rem;">后台捐赠管理中暂无已通过的捐赠记录</div>';
    _syncDonateMonthDropdown(months);
    return;
  }
  /* 选中的年月份已被删除：自动回落到最新的可公示年月份 */
  if (!donateSelectedMonth || months.indexOf(donateSelectedMonth) === -1) {
    donateSelectedMonth = months[months.length - 1];
  }
  const list = loadDonations().filter(function (d) { return d.status === '已通过' && donationMonthOf(d) === donateSelectedMonth; });
  if (monthEl) monthEl.innerHTML = '<i class="fas fa-calendar-alt" style="margin-right:6px;"></i>公示月份：' + donateSelectedMonth + ' · 本月共 ' + list.length + ' 笔捐赠 <i class="fas fa-chevron-down" style="margin-left:6px;font-size:.8em;"></i>';
  const cardHTML = d =>
    '<div class="donate-card">' +
      '<div class="d-icon ' + (d.kind === '款项' ? 'money' : 'goods') + '"><i class="fas ' + (d.kind === '款项' ? 'fa-coins' : 'fa-box-open') + '"></i></div>' +
      '<div class="d-main">' +
        '<div class="d-item">' + d.item + '（' + d.kind + '）</div>' +
        '<div class="d-meta">捐赠人：' + maskDonateName(d.name) + ' ｜ 电话：' + maskPhone(d.phone) + ' ｜ ' + d.month + '</div>' +
      '</div>' +
      '<div class="d-amt">' + (d.kind === '款项' ? '¥' + d.amount : d.amount + ' 件') + '</div>' +
    '</div>';
  const html = list.map(cardHTML).join('');
  const track = trackEl;
  if (track) track.innerHTML = list.length ? html : '<div class="empty" style="padding:30px 0;font-size:.85rem;">该月份暂无公示捐赠</div>';
  updateDonationScroll();
  _syncDonateMonthDropdown(months);
}
function updateDonationScroll() {
  const track = document.getElementById('donate-track');
  if (!track) return;
  track.classList.remove('auto-scroll');
  requestAnimationFrame(() => {
    const view = track.parentElement;
    const style = getComputedStyle(view);
    const available = view.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const distance = available + track.scrollHeight;
    track.style.setProperty('--donate-start', available + 'px');
    track.style.setProperty('--donate-distance', '-' + track.scrollHeight + 'px');
    track.style.setProperty('--donate-duration', Math.max(10, distance /50) + 's');
    if (view.clientHeight > 0 && track.querySelector('.donate-card')) track.classList.add('auto-scroll');
  });
}
window.addEventListener('resize', updateDonationScroll);
function toggleDonateMonthDropdown(e) {
  e.stopPropagation();
  const dd = document.getElementById('donate-month-dropdown');
  if (!dd) return;
  if (dd.style.display === 'block') { dd.style.display = 'none'; return; }
  dd.innerHTML = _donateMonthOptionsHtml(donationMonthList());
  dd.style.display = 'block';
}
function selectDonateMonth(m) {
  /* 该年月份已无公示数据时不再接受选中，按剩余月份重绘 */
  if (donationMonthList().indexOf(m) === -1) { renderDonation(); return; }
  donateSelectedMonth = m;
  const dd = document.getElementById('donate-month-dropdown');
  if (dd) dd.style.display = 'none';
  renderDonation();
}
function toggleDonatePanel(e) {
  e.stopPropagation();
  const panel = document.getElementById('donate-panel');
  const open = panel.style.display !== 'block';
  closeMsgPanel();
  panel.style.display = open ? 'block' : 'none';
  if (open) renderDonation();
}
function closeDonatePanel() {
  const panel = document.getElementById('donate-panel');
  if (panel) panel.style.display = 'none';
  const dd = document.getElementById('donate-month-dropdown');
  if (dd) dd.style.display = 'none';
}
document.addEventListener('click', function (e) {
  const wrap = document.getElementById('donate-wrap');
  if (wrap && !wrap.contains(e.target)) closeDonatePanel();
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDonatePanel(); });

/* ============================
   捐赠：提交表单 / 后台审核 / 级联删除
   ============================ */
function currentMonthStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function _donationErr(id, msg) {
  const input = document.getElementById(id);
  const box = input && input.parentElement.querySelector('.error-msg');
  if (input) input.classList.toggle('error', !!msg);
  if (box) { box.classList.remove('tip'); box.textContent = msg || ''; box.classList.toggle('show', !!msg); }
  return !msg;
}
/* 清除捐赠表单校验错误状态 */
function clearDonateErrors() {
  const f = document.getElementById('donate-form');
  if (!f) return;
  f.querySelectorAll('.error').forEach(el => el.classList.remove('error'));
  f.querySelectorAll('.error-msg').forEach(el => { el.classList.remove('show'); el.classList.remove('tip'); el.textContent = ''; });
}
/* 重置捐赠表单（清空输入 + 清除错误提示 + 复位金额标签） */
function resetDonateForm() {
  const f = document.getElementById('donate-form');
  if (!f) return;
  f.reset();
  clearDonateErrors();
  updateDonateAmtLabel();
}
function updateDonateAmtLabel() {
  const kind = document.getElementById('d-kind').value;
  const isMoney = kind === '款项';
  const lb = document.getElementById('d-amt-label');
  if (lb) lb.innerHTML = (isMoney ? '金额（元）' : '数量（件）') + ' <span class="req">*</span>';
  const inp = document.getElementById('d-amount');
  if (inp) inp.placeholder = isMoney ? '请输入款项金额' : '请输入物资数量';
}
function validateDonateField(id){
  var el=document.getElementById(id); if(!el) return '';
  var kindEl=document.getElementById('d-kind');
  var isMoney=!kindEl||kindEl.value==='款项';
  var v=(el.value||'').trim();
  switch(id){
    case 'd-name':
      if(!v) return '请填写捐赠人姓名';
      return /^[\u4e00-\u9fa5a-zA-Z\u00b7\s]{2,10}$/.test(v) ? '' : '请输入 2–10 位中文或英文姓名';
    case 'd-phone':
      if(!v) return '请填写正确的联系电话';
      return /^1\d{10}$/.test(v.replace(/\s/g,'')) ? '' : '请填写正确的11位大陆手机号';
    case 'd-item':
      if(!v) return '请填写捐赠项目';
      return /^[\u4e00-\u9fa5a-zA-Z0-9]{4,50}$/.test(v) ? '' : '请填写四个字符及以上的具体捐赠项目描述';
    case 'd-amount':
      if(v==='') return isMoney ? '请输入有效的金额（元）' : '请输入有效的物资数量（件）';



      if (!/^(\d+(\.\d+)?|\.\d+)$/.test(v)) return '请输入有效的数字';



       // 去掉整数部分前导零，但保留单个 0
      v = v.replace(/^0+(?=\d)/, '');
      // 如果以小数点开头，补 0
      if (v.startsWith('.')) v = '0' + v;
      // 如果整串变成空（比如输入 "0" 的极端情况不会），兜底
      if (v === '') v = '0';
      if (v !== el.value.trim()) el.value = v;
      if(parseFloat(v)<=0) return '请输入大于 0 的'+(isMoney?'金额':'物资数量');




      if(isMoney){
        // 先自动截断为两位小数，再回写到输入框
        var fixed = truncateMoney(v, 2);
        if(fixed !== v){
          el.value = fixed;
          v = fixed;
        }
        return /^\d+(\.\d{1,2})?$/.test(v) ? '' : '金额最多保留两位小数';
      }

      // 物资数量：小数 → 向下取整为整数并回写
      if(/^\d+\.\d+$/.test(v)){
        var intV = String(Math.floor(parseFloat(v)));   // 3.9 -> "3"
        el.value = intV;
        v = intV;
      }

      return /^\d+$/.test(v) ? '' : '物资数量需为整数';
  }
  return '';




   // 截断（非四舍五入）到指定小数位；如需四舍五入改用 toFixed
  function truncateMoney(val, digits){
    var s = String(val);
    var dot = s.indexOf('.');
    if(dot === -1) return s;                 // 没小数，原样返回
    var intPart = s.slice(0, dot);
    var decPart = s.slice(dot + 1).slice(0, digits); // 截断
    // 去掉末尾的 0？若想保留 "12.50" 就注释掉下一行
    // decPart = decPart.replace(/0+$/, '');
    return decPart ? intPart + '.' + decPart : intPart;
  }
}




function donateHintText(id){
  var kindEl=document.getElementById('d-kind');
  var isMoney=!kindEl||kindEl.value==='款项';
  switch(id){
    case 'd-item': return '例如：医疗基金 / 猫粮10kg / 月度支持/(也可参考捐赠公示栏)';
    case 'd-amount': return isMoney ? '输入的金额最多保留两位小数' : '物资数量需为整数';
  }
  return '';
}



function setDonateTip(id, msg, type){
  var el=document.getElementById(id); if(!el) return;
  var box=el.parentElement && el.parentElement.querySelector('.error-msg'); if(!box) return;
  box.classList.remove('tip'); box.classList.remove('show'); box.textContent='';
  if(msg){
    box.textContent=msg;
    if(type==='err'){ box.classList.add('show'); el.classList.add('error'); }
    else { box.classList.add('tip'); }
  } else {
    el.classList.remove('error');
  }
}




function bindDonateFieldTips(){
  ['d-name','d-phone','d-kind','d-item','d-amount'].forEach(function(id){
    var el=document.getElementById(id); if(!el) return;
    el.addEventListener('focus', function(){
      var box=el.parentElement && el.parentElement.querySelector('.error-msg');
      if(box && box.classList.contains('show')) return;
      setDonateTip(id, donateHintText(id), 'tip');
    });
    el.addEventListener('blur', function(){
      if(id==='d-kind'){ setDonateTip(id,'',''); return; }
      var msg=validateDonateField(id);
      setDonateTip(id, msg, msg?'err':'');
    });
    el.addEventListener('input', function(){
      var box=el.parentElement && el.parentElement.querySelector('.error-msg');
      if(box && box.classList.contains('show')){
        if(!validateDonateField(id)) setDonateTip(id,'','');
      }
    });
  });
}



function handleDonateSubmit(e) {
  e.preventDefault();
  const name = (document.getElementById('d-name').value || '').trim();
  const phone = (document.getElementById('d-phone').value || '').trim().replace(/\s/g, '');
  const kind = document.getElementById('d-kind').value;
  const item = (document.getElementById('d-item').value || '').trim();
  const amountStr = document.getElementById('d-amount').value;
  const amount = Number(amountStr);
  let ok = true; let firstBad = null;
  ['d-name','d-phone','d-item','d-amount'].forEach(function(id){
    const m = validateDonateField(id);
    if (!_donationErr(id, m)) { ok = false; if (!firstBad) firstBad = id; }
  });
  if (!ok) { if (firstBad) document.getElementById(firstBad).focus(); return; }
  // 未登录拦截：校验通过后需登录才能提交；无论选择取消还是去登录都重置捐赠表单
  if (!getCurrentUser()) { resetDonateForm(); requireLoginModal(); return; }
  const list = loadDonations();
  list.unshift({
    id: 'd_' + Date.now(),
    name: name, phone: phone, kind: kind, item: item,
    owner: _currentOwnerKey(),
    amount: amount, month: currentMonthStr(),
    date: new Date().toLocaleString('zh-CN'),
    status: '待审核'
  });
  saveDonationsList(list);
  resetDonateForm();
  renderAdminDonations();
  document.getElementById('donate-success-mask').classList.add('open');
}
function pushDonationApprove(d) {
  const plain = ownerAuditHead(d.name, d.phone) + '您的捐赠「' + d.item + '」已审核通过，感谢您的爱心，将展示于捐赠公示！';
  const masked = '恭喜 ' + maskDonateName(d.name) + ' 通过审核，感谢您为救助出的一份力量！';
  const list = getGlobalNotices();
  list.unshift({ id: 'n_' + Date.now(), type: '捐赠审核', result: 'pass', sourceId: d.id, owner: d.owner || '',
    content: plain, plainContent: plain, maskedContent: masked,
    time: new Date().toLocaleString('zh-CN'), read: false });
  saveGlobalNotices(list); renderMsgBadge();
}
function pushDonationReject(d) {
  const plain = ownerAuditHead(d.name, d.phone) + '很遗憾，您提交的捐赠「' + d.item + '」未通过审核，如有疑问可联系工作人员。';
  const masked = '很遗憾，' + maskDonateName(d.name) + ' 提交的捐赠未通过审核。';
  const list = getGlobalNotices();
  list.unshift({ id: 'n_' + Date.now(), type: '捐赠审核', result: 'reject', sourceId: d.id, owner: d.owner || '',
    content: plain, plainContent: plain, maskedContent: masked,
    time: new Date().toLocaleString('zh-CN'), read: false });
  saveGlobalNotices(list); renderMsgBadge();
}
function renderAdminDonations() {
  const searchEl = document.getElementById('search-donations');
  const search = ((searchEl && searchEl.value) || '').trim().toLowerCase();
  let list = loadDonations();
  if (search) list = list.filter(d => (d.item || '').toLowerCase().includes(search) || (d.name || '').toLowerCase().includes(search));
  // 只调整显示顺序，审核后自然回到原始列表位置。
  list = list.slice().sort((a, b) => Number(b.status === '待审核') - Number(a.status === '待审核'));
  const ADMIN_PAGE_SIZE = 10;
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  if (adminState.donations.page < 1) adminState.donations.page = 1;
  if (adminState.donations.page > totalPages) adminState.donations.page = totalPages;
  const start = (adminState.donations.page - 1) * ADMIN_PAGE_SIZE;
  const items = list.slice(start, start + ADMIN_PAGE_SIZE);
  const tbody = document.getElementById('admin-donation-tbody');
  if (!tbody) return;
  if (items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="' + (8 + (SEL_STATE.donations.mode ? 1 : 0)) + '" style="text-align:center;padding:40px;color:var(--ink-soft);">暂无捐赠记录</td></tr>';
  } else {
    tbody.innerHTML = items.map(d => {
      const st = d.status === '已通过' ? '<span style="color:#C4623F;font-weight:600;">已通过</span>'
        : (d.status === '已驳回' ? '<span style="color:#B8873F;font-weight:600;">已驳回</span>'
        : '<span style="color:#D9A441;font-weight:600;">待审核</span>');
      const amt = d.kind === '款项' ? ('¥' + d.amount) : (d.amount + ' 件');
      const audit = d.status === '待审核'
        ? ('<button class="btn-sm-pass" onclick="auditDonation(\'' + d.id + '\',\'pass\')">通过</button>'
           + '<button class="btn-sm-reject" onclick="auditDonation(\'' + d.id + '\',\'reject\')">驳回</button>')
        : '';
      return '<tr>' + selCellHtml('donations', d.id) + '<td>' + d.item + '</td><td>' + d.kind + '</td><td>' + d.name + '</td><td>' + d.phone + '</td><td>' + amt + '</td><td>' + (d.date||d.month) + '</td><td>' + st + '</td><td class="actions">' + audit + '<button class="btn-sm-del" onclick="deleteDonation(\'' + d.id + '\')">删除</button></td></tr>';
    }).join('');
  }
  SEL_STATE.donations.pageIds = items.map(function (x) { return String(x.id); });
  applySelHead('donations');
  refreshSelBar('donations');
  renderAdminPager('admin-donation-pager', total, totalPages, adminState.donations.page, 'goAdminDonationPage');
}
function goAdminDonationPage(page) { adminState.donations.page = page; renderAdminDonations(); }
function auditDonation(id, action) {
  const list = loadDonations();
  const idx = list.findIndex(d => String(d.id) === String(id));
  if (idx === -1) return;
  const d = list[idx];
  if (d.status !== '待审核') { alert('该捐赠已经审核过了！'); return; }
  if (action === 'pass') {
    d.status = '已通过';
    pushDonationApprove(d);
    saveDonationsList(list);
    showSuccessToast('更新成功！', 2500);
  } else {
    /* 驳回：先推送审核结果通知，再自动删除该条捐赠记录本体——
       用户「我的救助与捐赠记录」与后台「捐赠管理」均不再保留已驳回条目，管理员无需手动删除；
       驳回通知继续保留在消息中心，用户可自行删除该通知 */
    pushDonationReject(d);
    saveDonationsList(list.filter(x => String(x.id) !== String(d.id)));
    showSuccessToast('已驳回，该捐赠记录已自动删除，审核结果已通知用户！', 2500);
  }
  renderAdminDonations();
  renderDonation();
  if (typeof renderMyRecords === 'function') { try { renderMyRecords(); } catch (e) {} }
  if (typeof renderMsgList === 'function') { try { renderMsgList(); } catch (e) {} }
}
function deleteDonation(id) {
  const d = loadDonations().find(x => String(x.id) === String(id));
  openConfirm('捐赠记录（' + (d ? d.item : id) + '），关联的审核通知与公示展示将一并删除', function () {
    saveDonationsList(loadDonations().filter(x => String(x.id) !== String(id)));
    const notices = getGlobalNotices().filter(n => String(n.sourceId) !== String(id));
    saveGlobalNotices(notices);
    renderAdminDonations();
    renderAdminNotices();
    renderMsgBadge();
    renderDonation();
    showSuccessToast('删除成功！', 2500);
  });
}
function saveDonationsList(arr) {
  projectStorage.setItem(STORAGE_KEY_DONATIONS, JSON.stringify(arr));
  /* 捐赠管理数据一变（单条删除 / 批量删除 / 驳回删除 / 审核通过）→ 前台公示月份栏目实时联动刷新 */
  if (typeof renderDonation === 'function') { try { renderDonation(); } catch (e) {} }
}

/* ========== 我的救助与捐赠记录页 ========== */
var recordType = 'all';
function _recEscape(x){ return String(x==null?'':x).replace(/[&<>"]/g, function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
function _recStatusColor(st){
  if (st === '已通过') return '#C4623F';
  if (st === '已驳回') return '#B8873F';
  return '#D9A441';
}
function goMyRecords(){
  closeUserMenu();
  const cu = getCurrentUser();
  if (!cu) { requireLoginModal(); return; }
  goPage('myRecords');
}
function switchRecordTab(btn){
  document.querySelectorAll('#rec-tabs .admin-tab').forEach(function(b){ b.classList.remove('active'); });
  btn.classList.add('active');
  recordType = btn.getAttribute('data-rt');
  renderMyRecords();
}
function renderMyRecords(){
  const me = _currentOwnerKey();
  const rescue = loadRecords().filter(function(r){ return (r.owner||'') === me; });
  const donate = loadDonations().filter(function(d){ return (d.owner||'') === me; });

  const amountSum = donate.reduce(function(s,d){ return s + (d.kind === '款项' ? (Number(d.amount)||0) : 0); }, 0);
  const goodsSum = donate.reduce(function(s,d){ return s + (d.kind === '物资' ? (Number(d.amount)||0) : 0); }, 0);
  const elR = document.getElementById('rec-stat-rescue');
  const elD = document.getElementById('rec-stat-donate');
  const elA = document.getElementById('rec-stat-amount');
  const elG = document.getElementById('rec-stat-goods');
  if (elR) elR.textContent = rescue.length;
  if (elD) elD.textContent = donate.length;
  if (elA) elA.textContent = '\u00a5' + amountSum;
  if (elG) elG.innerHTML = goodsSum + '<span class="rec-stat-unit">件</span>';

  const rows = [];
  if (recordType !== 'donate'){
    rescue.forEach(function(r){
      const detail = _recEscape(r.details || '-').replace(/\s*\|\s*/g, ' / ');
      rows.push('<tr><td><span style="color:#C4623F;font-weight:600;">救助</span></td>'
        + '<td>' + _recEscape(r.type||'救助申请') + '</td>'
        + '<td>' + detail + '</td>'
        + '<td>-</td>'
        + '<td>' + _recEscape(r.date||'-') + '</td>'
        + '<td><span style="font-weight:600;color:' + _recStatusColor(r.status) + ';">' + _recEscape(r.status||'待审核') + '</span></td></tr>');
    });
  }
  if (recordType !== 'rescue'){
    donate.forEach(function(d){
      const amt = (d.kind === '款项') ? ('\u00a5' + (d.amount||0)) : ((d.amount||0) + ' 件 ' + _recEscape(d.kind||''));
      rows.push('<tr><td><span style="color:#B8873F;font-weight:600;">捐赠</span></td>'
        + '<td>' + _recEscape(d.item||'爱心捐赠') + '</td>'
        + '<td>捐赠方式：' + _recEscape(d.kind||'-') + '/捐赠项目：'+ _recEscape(d.item||'-')+'</td>'
        + '<td>' + amt + '</td>'
        + '<td>' + _recEscape(d.date||d.month||'-') + '</td>'
        + '<td><span style="font-weight:600;color:' + _recStatusColor(d.status) + ';">' + _recEscape(d.status||'待审核') + '</span></td></tr>');
    });
  }
  const body = document.getElementById('rec-body');
  if (body){
    body.innerHTML = rows.length ? rows.join('')
      : '<tr><td colspan="6" style="text-align:center;color:var(--ink-soft);padding:40px;">暂无记录</td></tr>';
  }
}


window.addEventListener('DOMContentLoaded', () => {
  renderHome();
  renderMsgBadge();
  updateBackToTop();
  initHeroCarousel();
  restoreSession();                                  // 刷新后恢复登录用户所在页面（已登录则不重置）
  try { renderDonation(); } catch (e) {}        // 打开页面即按捐赠管理数据渲染公示月份
  bindDonateFieldTips();                       // 绑定捐赠表单：聚焦显示输入格式提示
});
/* 后台用户管理：仅通过管理员接口读取和修改，不向页面返回密码。 */
let adminUserRows = [];
let adminUserSaving = false;
function adminUsersError(message) {
  const el = document.getElementById('admin-users-error');
  el.textContent = message || '';
  el.classList.toggle('show', !!message);
}
function renderAdminUsers() {
  const tbody = document.getElementById('admin-user-tbody');
  try {
    adminUserRows = api('/api/admin/users/list', {});
    adminUsersError('');
    const query = document.getElementById('search-users').value.trim().toLowerCase();
    const status = document.getElementById('filter-users-status').value;
    const rows = adminUserRows.filter(u => (!query || u.username.toLowerCase().includes(query) || u.email.toLowerCase().includes(query)) &&
      (status === 'all' || (status === 'disabled' ? u.disabled : !u.disabled)));
    const pages = Math.max(1, Math.ceil(rows.length / ADMIN_PAGE_SIZE));
    adminState.users.page = Math.max(1, Math.min(adminState.users.page, pages));
    const start = (adminState.users.page - 1) * ADMIN_PAGE_SIZE;
    tbody.innerHTML = rows.slice(start, start + ADMIN_PAGE_SIZE).map((u, index) => `<tr>
      <td>${start + index + 1}</td><td>${_recEscape(u.username)}</td><td>${_recEscape(u.email)}</td>
      <td>${u.role === 'admin' ? '管理员' : '普通用户'}</td><td>${u.disabled ? '已停用' : '正常'}</td>
      <td class="actions">${u.role === 'admin' ? '<span>受保护</span>' : `
        <button class="btn-sm-edit" onclick="openAdminUserModal(${u.id})">编辑</button>
        <button class="btn-sm-edit" onclick="changeAdminUserStatus(${u.id},${!u.disabled})">${u.disabled ? '恢复启用' : '停用'}</button>
        <button class="btn-sm-del" onclick="deleteAdminUser(${u.id})">删除</button>`}</td></tr>`).join('') ||
      '<tr><td colspan="6" style="text-align:center;">暂无符合条件的用户</td></tr>';
    renderAdminPager('admin-user-pager', rows.length, pages, adminState.users.page, 'goAdminUserPage');
  } catch (err) {
    adminUserRows = [];
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;">用户列表加载失败</td></tr>';
    document.getElementById('admin-user-pager').innerHTML = '';
    adminUsersError(err.message);
  }
}
function goAdminUserPage(page) { adminState.users.page = page; renderAdminUsers(); }
function openAdminUserModal(id) {
  const user = adminUserRows.find(u => u.id === id);
  if (!user || user.role === 'admin') return;
  showModal(`<button class="modal-close" onclick="closeModal()">×</button>
    <h3>编辑用户</h3>
    <form onsubmit="saveAdminUser(event,${id || 'null'})" novalidate>
      <div class="form-group"><label for="admin-user-name">用户名 *</label><input id="admin-user-name" maxlength="30" value="${_recEscape(user?.username || '')}" required></div>
      <div class="form-group"><label for="admin-user-email">邮箱 *</label><input type="email" id="admin-user-email" value="${_recEscape(user?.email || '')}" required></div>
      <div class="form-group"><label for="admin-user-password">新密码（留空则不修改）</label><input type="password" id="admin-user-password" autocomplete="new-password" minlength="6" maxlength="12" placeholder="6—12位密码"></div>
      ${user ? '<p class="section-sub">保存修改后，该用户需重新登录。</p>' : ''}
      <div id="admin-user-form-error" class="login-error" role="alert"></div>
      <div style="display:flex;gap:12px;justify-content:flex-end;margin-top:24px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">取消</button>
        <button type="submit" class="btn btn-primary">保存</button>
      </div>
    </form>`);
}
function saveAdminUser(event, id) {
  event.preventDefault();
  if (adminUserSaving || !Number.isSafeInteger(id)) return;
  const button = event.target.querySelector('[type="submit"]');
  const error = document.getElementById('admin-user-form-error');
  adminUserSaving = true; button.disabled = true;
  try {
    api('/api/admin/users/update', {
      id, username: document.getElementById('admin-user-name').value.trim(),
      email: document.getElementById('admin-user-email').value.trim(),
      password: document.getElementById('admin-user-password').value
    });
    closeModal(); renderAdminUsers(); showSuccessToast('用户修改成功', 2000);
  } catch (err) { error.textContent = err.message; error.classList.add('show'); }
  finally { adminUserSaving = false; button.disabled = false; }
}
function changeAdminUserStatus(id, disabled) {
  const user = adminUserRows.find(u => u.id === id);
  if (!user || user.role === 'admin') return;
  const perform = () => {
    try {
      api('/api/admin/users/status', { id, disabled }); renderAdminUsers();
      showSuccessToast(disabled ? '用户已停用' : '用户已恢复启用', 2000);
    } catch (err) { adminUsersError(err.message); }
  };
  if (!disabled) { perform(); return; }
  openConfirm('停用用户「' + _recEscape(user.username) + '」后，该用户将立即退出且无法登录，是否继续？', perform);
  const mask = document.querySelector('.confirm-mask:last-child');
  if (mask) { mask.querySelector('.confirm-title').textContent = '确认停用'; mask.querySelector('.ok').textContent = '停用'; }
}
function deleteAdminUser(id) {
  const user = adminUserRows.find(u => u.id === id);
  if (!user || user.role === 'admin') return;
  openConfirm('永久删除用户「' + _recEscape(user.username) + '」及其救助、捐赠记录和关联通知？此操作无法撤销。', () => {
    try {
      api('/api/admin/users/delete', { id }); renderAdminUsers();
      renderAdminRecords(); renderAdminDonations(); renderAdminNotices(); renderHome(); renderMsgBadge();
      showSuccessToast('删除用户成功', 2000);
    } catch (err) { adminUsersError(err.message); }
  });
}
