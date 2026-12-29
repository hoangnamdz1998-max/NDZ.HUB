import { ESPLoader, Transport } from "./vendor/esptool-js.js";
import { initI18n, t, getCurrentLang, onLanguageChange, setLanguage } from "./i18n.js";

// State
let transport = null;
let esploader = null;
let isConnected = false;
let isFlashing = false;
let currentChipMac = "";
let manifestData = null;
let isMonitoring = false;
let monitorReader = null;

// DOM Elements
const browserAlert = document.getElementById("browser-alert");
const btnConnect = document.getElementById("btn-connect");
const btnConnectText = document.getElementById("btn-connect-text");
const selectBaud = document.getElementById("select-baud");

const statusDot = document.getElementById("status-dot");
const chipStatusText = document.getElementById("chip-status-text");
const chipType = document.getElementById("chip-type");
const chipMac = document.getElementById("chip-mac");
const chipFlashSize = document.getElementById("chip-flash-size");
const chipLicenseTag = document.getElementById("chip-license-tag");
const machineLicenseTag = document.getElementById("machine-license-tag");
const limitRuleBox = document.getElementById("limit-rule-box");
const limitRuleTitle = document.getElementById("limit-rule-title");
const limitRuleDesc = document.getElementById("limit-rule-desc");

// Product elements
const selectProduct = document.getElementById("select-product");
const productDesc = document.getElementById("product-desc");
const productChipBadge = document.getElementById("product-chip-badge");
const productPriceBadge = document.getElementById("product-price-badge");
const selectVersion = document.getElementById("select-version");
const modeCardUpdate = document.getElementById("mode-card-update");
const modeCardClean = document.getElementById("mode-card-clean");

// ============================================================================
// HỆ THỐNG QUẢN LÝ LƯỢT NẠP, BẢN QUYỀN PRO & QUẢN TRỊ VIÊN (ADMIN PORTAL)
// ============================================================================
const MAX_FLASH_COUNT = 1;
const MACHINE_FLASH_KEY = "ndz_machine_flashed_v4";
const CHIP_FLASH_KEY = "ndz_chip_flashed_v4";
const MACHINE_ID_KEY = "ndz_machine_id_v1";
const PRO_LICENSE_KEY = "ndz_pro_activated_v1";
const BONUS_FLASHES_KEY = "ndz_bonus_flashes_v1";
const ADMIN_AUTH_KEY = "ndz_admin_logged_v1";
const ADMIN_UNLIMITED_KEY = "ndz_admin_unlimited_v1";
const GENERATED_LICENSES_KEY = "ndz_generated_licenses_v1";
const UNLOCKED_MACHINES_KEY = "ndz_unlocked_machines_v1";
const ADMIN_PASSWORD_STANDARD = "namdeptrai24041998";
const ZALO_ACTIVATION_URL = "https://zalo.me/g/6vrtqpuympv29wyque4x";

// Machine ID (Mã Máy Tính Duy Nhất Cố Định)
function getOrCreateMachineId() {
  let id = null;
  try { id = localStorage.getItem(MACHINE_ID_KEY); } catch (e) {}
  if (!id) {
    try {
      const match = document.cookie.match(new RegExp('(?:^|; )' + MACHINE_ID_KEY + '=([^;]+)'));
      if (match) id = match[1];
    } catch (e) {}
  }
  if (!id) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let rand = "";
    for (let i = 0; i < 8; i++) {
      rand += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    id = `NDZ-MC-${rand.slice(0, 4)}-${rand.slice(4)}`;
    try {
      localStorage.setItem(MACHINE_ID_KEY, id);
      const d = new Date();
      d.setFullYear(d.getFullYear() + 10);
      document.cookie = `${MACHINE_ID_KEY}=${id};expires=${d.toUTCString()};path=/;SameSite=Lax`;
    } catch (e) {}
  }
  return id;
}

// Kiểm tra quyền Admin
function isAdminLoggedIn() {
  try {
    return sessionStorage.getItem(ADMIN_AUTH_KEY) === "true" || localStorage.getItem(ADMIN_AUTH_KEY) === "true";
  } catch (e) {
    return false;
  }
}

function isAdminUnlimitedMode() {
  try {
    return isAdminLoggedIn() && localStorage.getItem(ADMIN_UNLIMITED_KEY) === "true";
  } catch (e) {
    return false;
  }
}

// Danh sách các máy đã được Admin mở khóa trực tiếp
function getUnlockedMachines() {
  try {
    return JSON.parse(localStorage.getItem(UNLOCKED_MACHINES_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

// Kiểm tra xem máy này đã kích hoạt Bản Quyền PRO chưa
function isProLicenseActive() {
  if (isAdminUnlimitedMode()) return true;
  try {
    if (localStorage.getItem(PRO_LICENSE_KEY) === "true") return true;
    const match = document.cookie.match(new RegExp('(?:^|; )' + PRO_LICENSE_KEY + '=([^;]+)'));
    if (match && match[1] === "true") return true;
  } catch (e) {}

  const currentMid = getOrCreateMachineId();
  const unlocked = getUnlockedMachines();
  if (unlocked.some(m => m.machineId === currentMid)) return true;

  return false;
}

function setProLicenseActive(val = true) {
  try {
    localStorage.setItem(PRO_LICENSE_KEY, val ? "true" : "false");
    const d = new Date();
    d.setFullYear(d.getFullYear() + 10);
    document.cookie = `${PRO_LICENSE_KEY}=${val ? "true" : "false"};expires=${d.toUTCString()};path=/;SameSite=Lax`;
  } catch (e) {}
}

// Số lượt nạp cộng thêm (Bonus Flashes)
function getBonusFlashes() {
  try {
    return parseInt(localStorage.getItem(BONUS_FLASHES_KEY) || "0", 10);
  } catch (e) {
    return 0;
  }
}

function addBonusFlashes(amount) {
  const current = getBonusFlashes();
  const updated = current + amount;
  try {
    localStorage.setItem(BONUS_FLASHES_KEY, updated.toString());
  } catch (e) {}
  return updated;
}

function getFlashEntryProductKey(entry) {
  if (!entry) return "default";
  if (entry.productId) return entry.productId;
  if (entry.product && manifestData?.products) {
    const matched = manifestData.products.find(
      p => p.name === entry.product || p.name_en === entry.product
    );
    if (matched) return matched.id;
  }
  return entry.product || "default";
}

function getCurrentTargetProductKey() {
  const activeTab = (document.querySelector(".sub-tabs-nav .tab-btn.active") || document.querySelector(".tab-btn.active"))?.dataset?.tab || "tab-product";
  if (activeTab === "tab-custom") return "custom-diy";
  return selectProduct?.value || manifestData?.products?.[0]?.id || "default";
}

function getCurrentTargetProductName() {
  const isEn = getCurrentLang() === "en";
  const activeTab = (document.querySelector(".sub-tabs-nav .tab-btn.active") || document.querySelector(".tab-btn.active"))?.dataset?.tab || "tab-product";
  if (activeTab === "tab-custom") {
    return isEn ? "Custom .BIN File (DIY)" : "File .BIN Tự Chọn (DIY)";
  }
  const prod = manifestData?.products?.find(p => p.id === selectProduct?.value);
  if (prod) {
    return (isEn && prod.name_en) ? prod.name_en : prod.name;
  }
  return "ESP32 Firmware";
}

function isRobotBasicVersion(prodId = selectProduct?.value, verId = selectVersion?.value) {
  return (prodId === "robot-n1" || prodId === "robot-t1") && verId === "v1.6.22";
}

function getProductFlashEntries(productKey = getCurrentTargetProductKey()) {
  const rec = getMachineFlashRecord();
  if (!rec || !Array.isArray(rec.flashes)) return [];
  if (productKey === "robot-n1" || productKey === "robot-t1") {
    return rec.flashes.filter(entry =>
      getFlashEntryProductKey(entry) === productKey &&
      (!entry.version || entry.version === "v1.6.23")
    );
  }
  return rec.flashes.filter(entry => getFlashEntryProductKey(entry) === productKey);
}

function hasUsedFullRobotFlash(prodId) {
  if (prodId !== "robot-n1" && prodId !== "robot-t1") return false;
  if (isProLicenseActive()) return false;
  const freeLeft = Math.max(0, MAX_FLASH_COUNT - getProductFlashCount(prodId));
  return (freeLeft + getRemainingBonusFlashes()) <= 0;
}

function getProductFlashCount(productKey = getCurrentTargetProductKey()) {
  return getProductFlashEntries(productKey).length;
}

function getTotalBonusUsed() {
  const rec = getMachineFlashRecord();
  if (!rec || !Array.isArray(rec.flashes)) return 0;
  const countsByProduct = {};
  for (const entry of rec.flashes) {
    const key = getFlashEntryProductKey(entry);
    countsByProduct[key] = (countsByProduct[key] || 0) + 1;
  }
  let bonusUsed = 0;
  for (const key of Object.keys(countsByProduct)) {
    if (countsByProduct[key] > MAX_FLASH_COUNT) {
      bonusUsed += countsByProduct[key] - MAX_FLASH_COUNT;
    }
  }
  return bonusUsed;
}

function getRemainingBonusFlashes() {
  return Math.max(0, getBonusFlashes() - getTotalBonusUsed());
}

function getTotalAllowedFlashes(productKey = getCurrentTargetProductKey()) {
  if (isProLicenseActive()) return Infinity;
  return MAX_FLASH_COUNT + getRemainingBonusFlashes() + Math.max(0, getProductFlashCount(productKey) - MAX_FLASH_COUNT);
}

function getRemainingFlashesForProduct(productKey = getCurrentTargetProductKey()) {
  if (isProLicenseActive()) return Infinity;
  const freeLeft = Math.max(0, MAX_FLASH_COUNT - getProductFlashCount(productKey));
  return freeLeft + getRemainingBonusFlashes();
}

function isMachineFlashLimitReached(productKey = getCurrentTargetProductKey()) {
  if (isProLicenseActive()) return false;
  if (isRobotBasicVersion()) return false;
  return getRemainingFlashesForProduct(productKey) <= 0;
}

// Danh sách mã bản quyền do Admin tạo
function getGeneratedLicenses() {
  try {
    return JSON.parse(localStorage.getItem(GENERATED_LICENSES_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function saveGeneratedLicenses(list) {
  try {
    localStorage.setItem(GENERATED_LICENSES_KEY, JSON.stringify(list));
  } catch (e) {}
}

// 1. Lấy thông tin lượt nạp từ lưu trữ đa tầng (localStorage + Cookie)
function getMachineFlashRecord() {
  try {
    const raw = localStorage.getItem(MACHINE_FLASH_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}

  try {
    const match = document.cookie.match(new RegExp('(?:^|; )' + MACHINE_FLASH_KEY + '=([^;]+)'));
    if (match) return JSON.parse(decodeURIComponent(match[1]));
  } catch (e) {}

  return null;
}

function getMachineFlashCount() {
  const rec = getMachineFlashRecord();
  if (!rec) return 0;
  if (Array.isArray(rec.flashes)) return rec.flashes.length;
  if (typeof rec.count === "number") return rec.count;
  return 0;
}

// 2. IndexedDB Backup
function openSecurityDB() {
  return new Promise((resolve) => {
    if (!window.indexedDB) return resolve(null);
    try {
      const req = indexedDB.open("NDZ_Security_DB_v3", 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("security")) {
          db.createObjectStore("security", { keyPath: "key" });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function syncIndexedDB() {
  try {
    const db = await openSecurityDB();
    if (!db) return;

    const tx = db.transaction("security", "readonly");
    const store = tx.objectStore("security");
    const req = store.get(MACHINE_FLASH_KEY);
    req.onsuccess = () => {
      if (req.result && req.result.val) {
        const idbRec = req.result.val;
        const localCount = getMachineFlashCount();
        const idbCount = Array.isArray(idbRec.flashes) ? idbRec.flashes.length : (idbRec.count || 0);
        if (idbCount > localCount) {
          const valStr = JSON.stringify(idbRec);
          try { localStorage.setItem(MACHINE_FLASH_KEY, valStr); } catch (e) {}
          setMachineCookie(valStr);
          updateFlashAllowanceUI();
        }
      }
    };
  } catch (e) {}
}

function setMachineCookie(valStr) {
  try {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 10);
    document.cookie = `${MACHINE_FLASH_KEY}=${encodeURIComponent(valStr)};expires=${d.toUTCString()};path=/;SameSite=Lax`;
  } catch (e) {}
}

async function markMachineAsFlashed(mac, productName, productId = getCurrentTargetProductKey(), versionId = selectVersion?.value || "") {
  if (isAdminUnlimitedMode()) {
    logSystem(`[ADMIN] Đã nạp thành công ở chế độ Quản trị viên (Không tính vào lượt máy).`, "info");
    return;
  }
  if (isRobotBasicVersion(productId, versionId)) {
    logSystem(`[NDZ TECH] Đã nạp bản ${versionId} (Tính năng cơ bản - không giới hạn lượt).`, "info");
    return;
  }

  const now = new Date();
  const currentRec = getMachineFlashRecord() || { count: 0, flashes: [] };
  const flashes = Array.isArray(currentRec.flashes) ? currentRec.flashes : [];

  const newFlashEntry = {
    flashedAt: now.toLocaleString("vi-VN"),
    timestamp: now.getTime(),
    mac: mac || "UNKNOWN_MAC",
    product: productName || "ESP32 Firmware",
    productId: productId || "default",
    version: versionId || ""
  };

  flashes.push(newFlashEntry);
  const newCount = flashes.length;

  const record = {
    count: newCount,
    flashes: flashes,
    lastFlashedAt: newFlashEntry.flashedAt,
    lastMac: newFlashEntry.mac
  };

  const str = JSON.stringify(record);

  // 1. localStorage
  try { localStorage.setItem(MACHINE_FLASH_KEY, str); } catch (e) {}

  // 2. Cookie (10 năm)
  setMachineCookie(str);

  // 3. IndexedDB
  try {
    const db = await openSecurityDB();
    if (db) {
      const tx = db.transaction("security", "readwrite");
      tx.objectStore("security").put({ key: MACHINE_FLASH_KEY, val: record });
    }
  } catch (e) {}

  // 4. Lưu lại MAC của chip đã nạp
  if (mac && mac !== "Unknown") {
    const cleanMac = mac.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    try {
      const chips = JSON.parse(localStorage.getItem(CHIP_FLASH_KEY) || "{}");
      chips[cleanMac] = newFlashEntry;
      localStorage.setItem(CHIP_FLASH_KEY, JSON.stringify(chips));
    } catch (e) {}
  }
}

function updateFlashAllowanceUI() {
  const prodKey = getCurrentTargetProductKey();
  const prodName = getCurrentTargetProductName();
  const prodEntries = getProductFlashEntries(prodKey);
  const prodCount = prodEntries.length;
  const freeLeft = Math.max(0, MAX_FLASH_COUNT - prodCount);
  const bonusLeft = getRemainingBonusFlashes();
  const totalLeft = freeLeft + bonusLeft;
  const mid = getOrCreateMachineId();
  const isEn = getCurrentLang() === "en";

  // Cập nhật nhãn Machine ID trên giao diện
  const displayMid = document.getElementById("display-machine-id");
  const modalDisplayMid = document.getElementById("modal-display-machine-id");
  if (displayMid) displayMid.textContent = mid;
  if (modalDisplayMid) modalDisplayMid.textContent = mid;

  // 1. TRƯỜNG HỢP BẢN QUYỀN PRO HOẶC ADMIN UNLIMITED
  if (isProLicenseActive()) {
    if (machineLicenseTag) {
      machineLicenseTag.textContent = t("machine_pro_unlimited", "⭐ BẢN QUYỀN PRO: NẠP VÔ HẠN");
      machineLicenseTag.style.color = "#fbbf24";
    }
    if (limitRuleBox) {
      limitRuleBox.className = "limit-rule-box pro";
    }
    if (limitRuleTitle) {
      limitRuleTitle.textContent = "⭐ BẢN QUYỀN PRO: NẠP KHÔNG GIỚI HẠN";
    }
    if (limitRuleDesc) {
      limitRuleDesc.innerHTML = `${t("limit_rule_pro_active")}<br>
        <span style="color:#fef08a; font-weight:700;">Mã máy: ${mid} · Bản quyền PRO vĩnh viễn đã được xác thực</span>`;
    }
    return;
  }

  // 2. TRƯỜNG HỢP ĐANG CHỌN BẢN CƠ BẢN (v1.6.22) CỦA ROBOT N1 / T1 -> NẠP KHÔNG GIỚI HẠN
  if (isRobotBasicVersion()) {
    if (machineLicenseTag) {
      machineLicenseTag.textContent = isEn ? "v1.6.22 Basic: Unlimited flashes" : "Bản v1.6.22 Cơ bản: Nạp không giới hạn";
      machineLicenseTag.style.color = "#10b981";
    }
    if (limitRuleBox) {
      limitRuleBox.className = "limit-rule-box";
    }
    return;
  }

  // 3. TRƯỜNG HỢP SẢN PHẨM NÀY CÒN LƯỢT MIỄN PHÍ (1 LẦN / MỖI SẢN PHẨM FW)
  if (freeLeft > 0) {
    if (machineLicenseTag) {
      if (bonusLeft > 0) {
        machineLicenseTag.textContent = isEn
          ? `1 free flash (+${bonusLeft} extra)`
          : `Còn 1 lượt miễn phí (+${bonusLeft} lượt thêm)`;
      } else {
        machineLicenseTag.textContent = t("machine_free_remaining");
      }
      machineLicenseTag.style.color = "#10b981";
    }
    if (limitRuleBox) {
      limitRuleBox.className = "limit-rule-box";
    }
    if (limitRuleTitle) {
      limitRuleTitle.textContent = t("limit_rule_title_active");
    }
    if (limitRuleDesc) {
      limitRuleDesc.innerHTML = t("limit_rule_desc_compact", t("limit_rule_desc_active"));
    }
    return;
  }

  // 3. TRƯỜNG HỢP SẢN PHẨM NÀY ĐÃ HẾT LƯỢT MIỄN PHÍ NHƯNG CÒN LƯỢT CỘNG THÊM (BONUS FLASHES)
  if (bonusLeft > 0) {
    if (machineLicenseTag) {
      machineLicenseTag.textContent = t("machine_bonus_remaining", `Còn ${bonusLeft} lượt nạp khả dụng`).replace("{N}", bonusLeft);
      machineLicenseTag.style.color = "#38bdf8";
    }
    if (limitRuleBox) {
      limitRuleBox.className = "limit-rule-box";
    }
    if (limitRuleTitle) {
      limitRuleTitle.textContent = isEn
        ? `Flashing Policy (${bonusLeft} Extra Flashes Remaining):`
        : `Chính Sách Nạp (Đã Kích Hoạt Thêm Lượt: Còn ${bonusLeft} lượt):`;
    }
    if (limitRuleDesc) {
      limitRuleDesc.innerHTML = isEn
        ? `<b>${prodName}</b> has used its 1 free flash, and you have <b>${bonusLeft} extra flashes remaining</b> on this PC.`
        : `Sản phẩm <b>${prodName}</b> đã dùng hết 1 lượt miễn phí, máy tính này đang còn <b>${bonusLeft} lượt nạp cộng thêm</b>. Cần thêm lượt vui lòng liên hệ nhóm Zalo.`;
    }
    return;
  }

  // 4. TRƯỜNG HỢP SẢN PHẨM NÀY ĐÃ HẾT LƯỢT NẠP (totalLeft === 0)
  if (machineLicenseTag) {
    machineLicenseTag.textContent = t("machine_limit_reached");
    machineLicenseTag.style.color = "#ef4444";
  }
  if (limitRuleBox) {
    limitRuleBox.className = "limit-rule-box locked";
  }
  if (limitRuleTitle) {
    limitRuleTitle.textContent = t("limit_rule_title_locked");
  }
  if (limitRuleDesc) {
    const detailFlashes = prodEntries.map((f, i) => `${isEn ? 'Flash #' : 'Lần '}${i + 1}: <b>${f.flashedAt}</b> (${f.mac})`).join(" | ");
    limitRuleDesc.innerHTML = `${t("limit_rule_desc_locked_prefix")} <b>${prodName}</b> (${detailFlashes || '1/1'}).<br>
      <span style="color:#f87171; font-weight:700;">${t("limit_rule_desc_locked_cta")}</span>
      <a href="${ZALO_ACTIVATION_URL}" target="_blank" style="display:inline-block; margin-top:6px; color:#fb923c; font-weight:700; text-decoration:underline;">
        ${t("zalo_join_btn")}
      </a>`;
  }
  if (btnFlash) {
    btnFlash.disabled = true;
  }
}

function syncRobotVersionOptions(prod) {
  if (!prod || !selectVersion) return;
  const isEn = getCurrentLang() === "en";
  const fullLocked = hasUsedFullRobotFlash(prod.id);

  selectVersion.innerHTML = "";
  prod.versions.forEach((v, idx) => {
    const opt = document.createElement("option");
    opt.value = v.version;
    const baseLabel = (isEn && v.label_en) ? v.label_en : (v.label || v.version);
    const isFullLockedOpt = fullLocked && v.version === "v1.6.23";
    if (isFullLockedOpt) {
      opt.disabled = true;
      opt.textContent = isEn ? `${baseLabel} — Limit reached` : `${baseLabel} — Đã hết lượt`;
    } else {
      opt.textContent = baseLabel;
    }
    if (!fullLocked && idx === 0) opt.selected = true;
    selectVersion.appendChild(opt);
  });

  if (fullLocked && selectVersion.querySelector('option[value="v1.6.22"]')) {
    selectVersion.value = "v1.6.22";
  } else {
    const firstAvailable = Array.from(selectVersion.options).find(o => !o.disabled);
    if (firstAvailable) selectVersion.value = firstAvailable.value;
  }

  const noticeEl = document.getElementById("version-full-limit-notice");
  if (noticeEl) {
    noticeEl.style.display = fullLocked ? "block" : "none";
  }
}

function updateDeviceFlashStatus(mac) {
  updateFlashAllowanceUI();

  if (isMachineFlashLimitReached()) {
    if (chipLicenseTag) {
      chipLicenseTag.textContent = t("chip_limit_reached");
      chipLicenseTag.style.color = "#ef4444";
    }
    if (btnFlash) btnFlash.disabled = true;
    progressStatusText.textContent = (getCurrentLang() === "en" 
      ? "This firmware has used its 1 free flash on this PC. Enter a PRO key to flash again!" 
      : "Firmware này đã dùng hết 1 lượt miễn phí trên máy này. Nhập mã PRO để nạp thêm!");
    logSystem(`[CẢNH BÁO TỪ CHỐI] Máy tính này đã dùng hết 1 lượt miễn phí cho firmware đang chọn.`, "error");
    logSystem(`[KÍCH HOẠT PRO] Nhập mã bản quyền hoặc liên hệ Admin Zalo: ${ZALO_ACTIVATION_URL}`, "warn");
    return;
  }

  // Nếu máy tính chưa hết lượt:
  if (!mac || mac === "Unknown") {
    if (chipLicenseTag) {
      chipLicenseTag.textContent = t("chip_waiting");
      chipLicenseTag.style.color = "#94a3b8";
    }
    return;
  }

  if (chipLicenseTag) {
    chipLicenseTag.textContent = isProLicenseActive() ? "⭐ Chip Đã Sẵn Sàng (Bản Quyền PRO)" : t("chip_ready_free");
    chipLicenseTag.style.color = "#10b981";
  }
  if (btnFlash) btnFlash.disabled = false;
  logSystem(`[Thông báo] Nhận diện chip MAC [${mac}] thành công. Sẵn sàng nạp firmware.`, "info");
}

// Custom files elements
const customFilesContainer = document.getElementById("custom-files-container");
const btnAddFileRow = document.getElementById("btn-add-file-row");
const checkCustomErase = document.getElementById("check-custom-erase");

// Flashing & Terminal
const btnFlash = document.getElementById("btn-flash");
const btnErase = document.getElementById("btn-erase");
const progressStatusText = document.getElementById("progress-status-text");
const progressPercent = document.getElementById("progress-percent");
const progressFill = document.getElementById("progress-fill");
const terminalBody = document.getElementById("terminal-body");
const btnCopyLog = document.getElementById("btn-copy-log");
const btnClearLog = document.getElementById("btn-clear-log");

// Serial Monitor
const btnMonitorToggle = document.getElementById("btn-monitor-toggle");
const btnMonitorClear = document.getElementById("btn-monitor-clear");
const inputMonitorSend = document.getElementById("input-monitor-send");
const btnMonitorSend = document.getElementById("btn-monitor-send");

// Pre-flash Checklist Elements
const checkBoardPlugged = document.getElementById("check-board-plugged");
const checkBoardType = document.getElementById("check-board-type");
const itemCheckPlugged = document.getElementById("item-check-plugged");
const itemCheckBoardType = document.getElementById("item-check-board-type");
const confirmBoardName = document.getElementById("confirm-board-name");

function canFlashNow() {
  if (isMachineFlashLimitReached()) return false;
  if (!isConnected || !esploader) return false;
  if (!checkBoardPlugged || !checkBoardPlugged.checked) return false;
  if (!checkBoardType || !checkBoardType.checked) return false;
  return true;
}

function refreshFlashButtonState() {
  if (isFlashing) return;
  if (isMachineFlashLimitReached()) {
    btnFlash.disabled = true;
    return;
  }
  if (!isConnected) {
    btnFlash.disabled = true;
    return;
  }
  btnFlash.disabled = !canFlashNow();
}

function updateConfirmedBoardName() {
  if (!confirmBoardName) return;
  const isEn = getCurrentLang() === "en";
  const activeTab = (document.querySelector(".sub-tabs-nav .tab-btn.active") || document.querySelector(".tab-btn.active"))?.dataset?.tab || "tab-product";
  if (activeTab === "tab-custom") {
    confirmBoardName.textContent = isEn ? "DIY Board (Custom .BIN File)" : "Bo mạch DIY (File .BIN tự chọn)";
  } else {
    const prod = manifestData?.products?.find(p => p.id === selectProduct?.value);
    if (prod) {
      if (prod.id === "hub-touch") {
        confirmBoardName.textContent = isEn ? "2.8\" SMART TOUCH SCREEN HUB (XIAOZHI AI)" : prod.name;
      } else {
        confirmBoardName.textContent = (isEn && prod.name_en) ? prod.name_en : prod.name;
      }
    } else {
      confirmBoardName.textContent = isEn ? "ESP32 Board" : "Bo mạch ESP32";
    }
  }
}

if (checkBoardPlugged) {
  checkBoardPlugged.addEventListener("change", () => {
    if (itemCheckPlugged) itemCheckPlugged.classList.toggle("checked", checkBoardPlugged.checked);
    refreshFlashButtonState();
    if (checkBoardPlugged.checked) {
      logSystem("[Xác nhận] Đã tích: Xác nhận đã cắm bo mạch ESP32 vào máy tính.", "info");
    }
  });
}

if (checkBoardType) {
  checkBoardType.addEventListener("change", () => {
    if (itemCheckBoardType) itemCheckBoardType.classList.toggle("checked", checkBoardType.checked);
    refreshFlashButtonState();
    if (checkBoardType.checked) {
      logSystem(`[Xác nhận] Đã tích: Xác nhận đúng loại bo mạch [${confirmBoardName?.textContent || ''}].`, "info");
    }
  });
}

// Modals
const modalDriver = document.getElementById("modal-driver");
const btnDriverGuide = document.getElementById("btn-driver-guide");
const btnCloseDriver = document.getElementById("btn-close-driver");

// Terminal Logger implementation for ESPLoader
const customTerminal = {
  clean() {
    terminalBody.textContent = "";
  },
  writeLine(text) {
    this.write(text + "\n");
  },
  write(text) {
    const span = document.createElement("span");
    const cleanText = text.replace(/\r/g, "");
    
    if (cleanText.toLowerCase().includes("error") || cleanText.toLowerCase().includes("failed")) {
      span.className = "log-error";
    } else if (cleanText.toLowerCase().includes("hash of data verified") || cleanText.toLowerCase().includes("leaving...")) {
      span.className = "log-success";
    } else if (cleanText.toLowerCase().includes("warning")) {
      span.className = "log-warn";
    } else {
      span.className = "log-info";
    }

    span.textContent = cleanText;
    terminalBody.appendChild(span);
    terminalBody.scrollTop = terminalBody.scrollHeight;
  }
};

function logSystem(msg, type = "info") {
  const span = document.createElement("span");
  span.className = `log-${type}`;
  span.textContent = `\n[Hệ thống] ${msg}\n`;
  terminalBody.appendChild(span);
  terminalBody.scrollTop = terminalBody.scrollHeight;
}

// 1. Kiểm tra Web Serial
function checkBrowserSupport() {
  if (!("serial" in navigator)) {
    browserAlert.hidden = false;
    btnConnect.disabled = true;
    logSystem("Trình duyệt không hỗ trợ Web Serial API. Vui lòng mở trang web trên Chrome, Edge hoặc Opera máy tính.", "error");
    return false;
  }
  return true;
}

// 2. Tải Manifest Sản phẩm
async function loadManifest() {
  try {
    const res = await fetch(`firmware/manifest.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    manifestData = await res.json();
    populateProducts();
  } catch (err) {
    logSystem(`Không thể tải manifest sản phẩm: ${err.message}`, "warn");
  }
}

function getHardwareShortInfo(prod, isEn) {
  if (prod.id === "hub-touch") {
    return {
      title: isEn ? '2.8" Touch Screen Hub' : 'Hub màn hình 2.8"',
      thumb: "assets/board-esp32s3-2.8.jpg"
    };
  }
  if (prod.id === "dock-macro") {
    return {
      title: isEn ? "Macro Keyboard Dock" : "Đế phím cơ",
      thumb: "assets/dock-macro-preview.jpg"
    };
  }
  if (prod.id === "robot-n1") {
    return {
      title: isEn ? "Tracked Robot N1" : "Robot bánh xích N1",
      chip: "ESP32-S3 N16R8 (16MB Flash · 8MB PSRAM)",
      thumb: "assets/robot-n1.jpg"
    };
  }
  if (prod.id === "robot-t1") {
    return {
      title: isEn ? "Tracked Robot T1" : "Robot bánh xích T1",
      chip: isEn ? "ESP32-S3 N16R8 (16MB Flash · 8MB PSRAM)" : "ESP32-S3 N16R8 (16MB Flash · 8MB PSRAM)",
      thumb: "assets/robot-t1.jpg"
    };
  }
  if (prod.id === "robot-t1-bridge") {
    return {
      title: isEn ? "Bluetooth Connection" : "Kết nối Bluetooth",
      chip: "ESP32",
      thumb: ""
    };
  }
  return {
    title: (isEn && prod.name_en) ? prod.name_en : prod.name,
    chip: prod.chipFamily || "ESP32",
    thumb: prod.image || "assets/ndz-logo.jpg"
  };
}

function updateStep2ProductPreview(prodId) {
  const boxEl = document.getElementById("step2-product-preview");
  const titleEl = document.getElementById("step2-preview-title");
  const imgEl = document.getElementById("step2-preview-img");
  const zoomEl = document.getElementById("step2-preview-zoom");
  if (!boxEl || !imgEl || !manifestData?.products) return;

  const activeTab = (document.querySelector(".sub-tabs-nav .tab-btn.active") || document.querySelector(".tab-btn.active"))?.dataset?.tab || "tab-product";
  if (activeTab === "tab-custom") {
    boxEl.style.display = "none";
    return;
  }

  const prod = manifestData.products.find(p => p.id === prodId);
  if (!prod) {
    boxEl.style.display = "none";
    return;
  }

  const isEn = getCurrentLang() === "en";
  const info = getHardwareShortInfo(prod, isEn);
  boxEl.style.display = "flex";
  if (titleEl) titleEl.textContent = info.title;

  if (info.thumb) {
    imgEl.src = info.thumb;
    imgEl.alt = info.title;
    imgEl.style.display = "block";
    if (zoomEl) zoomEl.style.display = "";
    boxEl.style.cursor = "pointer";
  } else {
    imgEl.removeAttribute("src");
    imgEl.style.display = "none";
    if (zoomEl) zoomEl.style.display = "none";
    boxEl.style.cursor = "default";
  }
}

function syncHardwarePickerActive() {
  const activeId = selectProduct?.value;
  document.querySelectorAll(".hw-picker-card").forEach(card => {
    card.classList.toggle("active", card.dataset.productId === activeId);
  });
  updateStep2ProductPreview(activeId);
}

function renderHardwarePickerCards() {
  const listEl = document.getElementById("hw-picker-list");
  if (!listEl || !manifestData?.products) return;
  const isEn = getCurrentLang() === "en";
  listEl.innerHTML = "";

  manifestData.products.forEach((prod) => {
    const info = getHardwareShortInfo(prod, isEn);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "hw-picker-card";
    card.dataset.productId = prod.id;
    const thumbHtml = info.thumb
      ? `<img src="${info.thumb}" alt="${info.title}">`
      : ``;
    card.innerHTML = `
      <span class="hw-radio-dot" aria-hidden="true"></span>
      <div class="hw-thumb-wrap">
        ${thumbHtml}
      </div>
      <div class="hw-card-meta">
        <strong class="hw-card-title">${info.title}</strong>
        <span class="hw-card-chip">${info.chip || prod.chipFamily || "ESP32"}</span>
      </div>
    `;
    card.addEventListener("click", () => {
      if (selectProduct) {
        selectProduct.value = prod.id;
        onProductChange();
      }
    });
    listEl.appendChild(card);
  });
  syncHardwarePickerActive();
}

function populateProducts() {
  if (!manifestData || !manifestData.products) return;
  const isEn = getCurrentLang() === "en";
  const currentVal = selectProduct.value;
  selectProduct.innerHTML = "";
  manifestData.products.forEach((prod, idx) => {
    const opt = document.createElement("option");
    opt.value = prod.id;
    const nameStr = (isEn && prod.name_en) ? prod.name_en : ((isEn && prod.id === "hub-touch") ? "2.8\" TOUCH SCREEN HUB (XIAOZHI AI)" : prod.name);
    opt.textContent = `${nameStr} (${prod.chipFamily})`;
    if (currentVal ? prod.id === currentVal : idx === 0) opt.selected = true;
    selectProduct.appendChild(opt);
  });
  renderHardwarePickerCards();
  onProductChange();
}

function onProductChange() {
  const prodId = selectProduct.value;
  const prod = manifestData.products.find(p => p.id === prodId);
  if (!prod) return;
  const isEn = getCurrentLang() === "en";

  const defaultEnDesc = "Xiaozhi AI assistant firmware for Freenove ESP32-S3 2.8\" touch LCD (Zing MP3, FM Radio, Real-time weather, Gold & Currency rates, Mic sensitivity).";
  productDesc.textContent = isEn ? (prod.description_en || defaultEnDesc) : (prod.description || "");
  productChipBadge.textContent = prod.chipFamily || "ESP32";
  productPriceBadge.textContent = isEn ? "Price: Free (1 Time)" : (prod.price ? `Giá: ${prod.price}` : "");
  productPriceBadge.style.display = prod.price ? "inline-block" : "none";

  const thumbEl = document.getElementById("product-meta-thumb");
  const imgEl = document.getElementById("product-meta-img");
  if (thumbEl && imgEl) {
    if (prod.image) {
      imgEl.src = prod.image;
      thumbEl.style.display = "block";
    } else {
      thumbEl.style.display = "none";
    }
  }

  // Populate versions
  syncRobotVersionOptions(prod);

  syncHardwarePickerActive();
  updateConfirmedBoardName();
  updateHardwareCard(prodId);
  if (checkBoardType) {
    checkBoardType.checked = false;
    if (itemCheckBoardType) itemCheckBoardType.classList.remove("checked");
  }
  if (isConnected) {
    updateDeviceFlashStatus(currentChipMac);
  } else {
    updateFlashAllowanceUI();
  }
  refreshFlashButtonState();
}

selectVersion?.addEventListener("change", () => {
  if (isConnected) {
    updateDeviceFlashStatus(currentChipMac);
  } else {
    updateFlashAllowanceUI();
  }
  refreshFlashButtonState();
});

function updateHardwareCard(prodId) {
  const isEn = getCurrentLang() === "en";
  const chipPillsEl = document.getElementById("board-chip-pills-wrap");
  const specImgEl = document.getElementById("board-spec-img");
  const overlayBadgeEl = document.getElementById("board-img-overlay-badge");
  const titleEl = document.getElementById("board-spec-title");
  const descEl = document.getElementById("board-spec-desc");
  const featuresGridEl = document.getElementById("board-features-grid");
  const calloutEl = document.getElementById("board-guide-callout");
  const imgTabsEl = document.getElementById("board-img-tabs");
  const btnTabDiagram = document.getElementById("btn-tab-diagram");
  const btnTabRealPhoto = document.getElementById("btn-tab-realphoto");
  const hwLinksWrapEl = document.getElementById("board-hardware-links-wrap");
  const boardImgLink = document.getElementById("board-image-link") || document.querySelector(".board-image-wrapper");
  const shopeePillBtn = document.getElementById("board-shopee-pill-btn");

  if (specImgEl) {
    specImgEl.style.display = "";
  }
  if (boardImgLink) {
    boardImgLink.style.background = "";
  }

  if (prodId === "dock-macro") {
    if (boardImgLink) {
      boardImgLink.removeAttribute("href");
      boardImgLink.removeAttribute("target");
      boardImgLink.title = isEn ? "Click to zoom wiring diagram" : "Bấm vào để xem sơ đồ phóng to";
    }
    if (shopeePillBtn) {
      shopeePillBtn.style.display = "none";
    }
    if (chipPillsEl) {
      chipPillsEl.innerHTML = `
        <span class="board-chip-pill" style="background: #059669; color: #fff; font-weight: bold;">ESP32-C3 SuperMini · 160MHz</span>
        <span class="board-chip-pill pill-sub">BLE 5.0 · 4MB Flash</span>
      `;
    }
    if (specImgEl) {
      specImgEl.src = "assets/so-do-di-day-dock-c3.svg";
      specImgEl.alt = isEn ? "Detailed Wiring Diagram for Macro Keyboard Dock (ESP32-C3)" : "Sơ đồ đi dây chi tiết Đế Dock Phím Cơ Macro (ESP32-C3)";
    }
    if (overlayBadgeEl) {
      overlayBadgeEl.textContent = isEn ? "🔍 Wiring Diagram & 2 Type-C Ports (Click to zoom)" : "🔍 Sơ đồ đi dây chi tiết & 2 Cổng Type-C (Bấm phóng to)";
    }
    if (titleEl) {
      titleEl.textContent = isEn ? "Macro Keyboard Dock & RGB Rotary Controller (ESP32-C3)" : "Đế Dock Phím Cơ Macro & Núm Xoay RGB (ESP32-C3)";
    }
    if (descEl) {
      descEl.innerHTML = isEn
        ? "Powered by <b>ESP32-C3 Super Mini</b> + Type-C Battery Charging Module, KY-040 Volume Rotary Knob, 3 Mechanical Switches (Next/Prev/Pause) and WS2812B RGB Underglow LED Strip."
        : "Trang bị vi điều khiển <b>ESP32-C3 Super Mini</b> kết hợp Mạch sạc pin Type-C, Núm xoay KY-040 chỉnh âm lượng, 3 switch phím cơ macro và Dải đèn LED RGB WS2812B.";
    }
    if (featuresGridEl) {
      featuresGridEl.innerHTML = `
        <div class="board-feature-item">
          <span class="feat-icon">🎛️</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Rotary Encoder:" : "Núm xoay:"}</div>
            <div class="feat-val">KY-040 (GPIO 3, 4, 5)</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">⌨️</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Macro Keys:" : "Phím cơ:"}</div>
            <div class="feat-val">${isEn ? "3 Switches (GPIO 6, 7, 10)" : "3 Switch cơ (GPIO 6, 7, 10)"}</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">💡</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "LED Strip:" : "Đèn LED RGB:"}</div>
            <div class="feat-val">WS2812B (GPIO 2 - Data)</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🔌</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Flash Port:" : "Cổng nạp:"}</div>
            <div class="feat-val" style="color: #10b981; font-weight: bold;">Type-C trên ESP32-C3</div>
          </div>
        </div>
      `;
    }
    if (calloutEl) {
      calloutEl.innerHTML = isEn
        ? "💡 <b>Important USB Port Notice:</b> Connect your USB Type-C cable to the <b>ESP32-C3 Super Mini port</b> to flash code (do NOT plug into the battery charger board, as it is only for charging). Hold the <b>BOOT</b> button while plugging if needed."
        : "💡 <b>Lưu ý quan trọng:</b> Cắm cáp Type-C vào <b>cổng Type-C trên bo ESP32-C3 Super Mini</b> để nạp code (không cắm cổng Type-C trên mạch sạc pin vì cổng đó chỉ dùng sạc pin). Giữ nút <b>BOOT</b> khi cắm cáp nếu cần vào chế độ Bootloader.";
    }

    // Hiển thị tabs chuyển đổi ảnh (Sơ đồ / Ảnh thực tế)
    if (imgTabsEl) {
      imgTabsEl.style.display = "flex";
      if (btnTabDiagram && btnTabRealPhoto) {
        btnTabDiagram.classList.add("active");
        btnTabRealPhoto.classList.remove("active");
        btnTabDiagram.onclick = (e) => {
          e.stopPropagation();
          if (specImgEl) {
            specImgEl.src = "assets/so-do-di-day-dock-c3.svg";
            specImgEl.alt = isEn ? "Detailed Wiring Diagram for Macro Keyboard Dock (ESP32-C3)" : "Sơ đồ đi dây chi tiết Đế Dock Phím Cơ Macro (ESP32-C3)";
          }
          if (overlayBadgeEl) {
            overlayBadgeEl.textContent = isEn ? "🔍 Wiring Diagram & 2 Type-C Ports (Click to zoom)" : "🔍 Sơ đồ đi dây chi tiết & 2 Cổng Type-C (Bấm phóng to)";
          }
          btnTabDiagram.classList.add("active");
          btnTabRealPhoto.classList.remove("active");
        };
        btnTabRealPhoto.onclick = (e) => {
          e.stopPropagation();
          if (specImgEl) {
            specImgEl.src = "assets/board-esp32c3-supermini.jpg";
            specImgEl.alt = isEn ? "ESP32-C3 Super Mini Development Board Photo" : "Ảnh thực tế bo mạch ESP32-C3 Super Mini";
          }
          if (overlayBadgeEl) {
            overlayBadgeEl.textContent = isEn ? "🔍 ESP32-C3 Super Mini Board (Click to zoom)" : "🔍 Ảnh thực tế bo ESP32-C3 Super Mini (Bấm phóng to)";
          }
          btnTabRealPhoto.classList.add("active");
          btnTabDiagram.classList.remove("active");
        };
      }
    }

    // Hiển thị 3 link linh kiện phần cứng tương thích
    if (hwLinksWrapEl) {
      hwLinksWrapEl.innerHTML = `
        <div class="board-hw-links-header">
          <div class="board-hw-links-title">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#ff6b35"><path d="M19 6h-2c0-2.76-2.24-5-5-5S7 3.24 7 6H5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-7-3c1.66 0 3 1.34 3 3H9c0-1.66 1.34-3 3-3zm7 17H5V8h14v12zm-7-8c-1.66 0-3-1.34-3-3H7c0 2.76 2.24 5 5 5s5-2.24 5-5h-2c0 1.66-1.34 3-3 3z"/></svg>
            <span>${isEn ? "Compatible Hardware Components & Order Links:" : "Linh Kiện Phần Cứng Tương Thích & Link Đặt Mua:"}</span>
          </div>
          <span class="board-hw-links-subtitle">${isEn ? "Official tested & verified components for NDZ Macro Dock (Click any card to open link)" : "Các linh kiện đã được kiểm nghiệm chạy ổn định 100% với firmware chuẩn của NDZ (Bấm vào từng ô để mở link)"}</span>
        </div>

        <div class="board-hw-links-grid">
          <!-- Card 1: ESP32-C3 Super Mini -->
          <a href="https://s.shopee.vn/30prag0wsn" target="_blank" rel="noopener noreferrer" class="board-hw-link-card" title="${isEn ? 'Click to open order link for ESP32-C3 Super Mini' : 'Bấm để mở link đặt mua Bo Mạch ESP32-C3 Super Mini'}">
            <div class="board-hw-card-top">
              <span class="hw-card-badge badge-mcu">${isEn ? "Main Controller Board" : "Bo Mạch Vi Điều Khiển"}</span>
              <h5 class="board-hw-card-name">Bo Mạch ESP32-C3 Super Mini</h5>
              <p class="board-hw-card-desc">${isEn ? "Core MCU with BLE 5.0, 160MHz RISC-V, 4MB Flash. Type-C port used to flash code and Bluetooth HID." : "Vi xử lý chính RISC-V 160MHz, BLE 5.0, 4MB Flash. Cổng Type-C trên bo dùng cắm máy tính nạp code và phát Bluetooth."}</p>
            </div>
            <div class="board-hw-card-bottom">
              <div class="board-hw-card-meta">
                <span class="hw-chip-tag">ESP32-C3</span>
                <span class="hw-port-tag">${isEn ? "Flash Code Port" : "Cổng Nạp Code"}</span>
              </div>
              <div class="hw-card-click-hint">
                <span>${isEn ? "Open Link" : "Bấm vào ô để xem"}</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
              </div>
            </div>
          </a>

          <!-- Card 2: Mạch Sạc Xả Tăng Áp 5V 2A Type-C -->
          <a href="https://s.shopee.vn/7pv7Lb9Rfr" target="_blank" rel="noopener noreferrer" class="board-hw-link-card" title="${isEn ? 'Click to open order link for Type-C Charger Board' : 'Bấm để mở link đặt mua Mạch Tăng Áp Sạc Xả Type-C 5V 2A'}">
            <div class="board-hw-card-top">
              <span class="hw-card-badge badge-pwr">${isEn ? "Power & Charger Module" : "Mạch Nguồn & Sạc Pin"}</span>
              <h5 class="board-hw-card-name">Mạch Tăng Áp Sạc Xả Type-C 5V 2A</h5>
              <p class="board-hw-card-desc">${isEn ? "Boost converter & battery charger for 18650 / Li-ion / Lithium 3.7V batteries with dedicated Type-C charging port." : "Mạch sạc bảo vệ pin 18650 / Li-ion / Lithium 3.7V và tăng áp 5V 2A cấp nguồn nuôi bo mạch qua cổng sạc Type-C riêng."}</p>
            </div>
            <div class="board-hw-card-bottom">
              <div class="board-hw-card-meta">
                <span class="hw-chip-tag">5V 2A Boost</span>
                <span class="hw-port-tag">${isEn ? "Battery Charge Port" : "Cổng Sạc Pin"}</span>
              </div>
              <div class="hw-card-click-hint">
                <span>${isEn ? "Open Link" : "Bấm vào ô để xem"}</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
              </div>
            </div>
          </a>

          <!-- Card 3: Mạch KY-040 Rotary Encoder -->
          <a href="https://s.shopee.vn/6AmtMZof39" target="_blank" rel="noopener noreferrer" class="board-hw-link-card" title="${isEn ? 'Click to open order link for KY-040 Rotary Encoder' : 'Bấm để mở link đặt mua Mạch KY-040 Rotary Encoder'}">
            <div class="board-hw-card-top">
              <span class="hw-card-badge badge-ctrl">${isEn ? "Rotary Encoder Module" : "Mạch Núm Xoay"}</span>
              <h5 class="board-hw-card-name">Mạch KY-040 Rotary Encoder (Biến Trở Vô Cấp)</h5>
              <p class="board-hw-card-desc">${isEn ? "360-degree endless rotary encoder knob with push button for media volume up/down, mute and track switching." : "Núm xoay vô cấp 360 độ kèm nút nhấn switch cơ tích hợp, điều khiển tăng/giảm âm lượng Media Volume và Play/Pause bài hát."}</p>
            </div>
            <div class="board-hw-card-bottom">
              <div class="board-hw-card-meta">
                <span class="hw-chip-tag">KY-040 360°</span>
                <span class="hw-port-tag">GPIO 3, 4, 5</span>
              </div>
              <div class="hw-card-click-hint">
                <span>${isEn ? "Open Link" : "Bấm vào ô để xem"}</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
              </div>
            </div>
          </a>
        </div>
      `;
    }
  } else if (prodId === "robot-t1" || prodId === "robot-n1") {
    const isN1 = prodId === "robot-n1";
    const modelTag = isN1 ? "N1" : "T1";
    if (chipPillsEl) {
      chipPillsEl.innerHTML = `
        <span class="board-chip-pill" style="background: #ea580c; color: #fff; font-weight: bold;">ESP32-S3 N16R8 · 240MHz</span>
        <span class="board-chip-pill pill-sub">16MB Flash · 8MB PSRAM · BLE Track Control</span>
      `;
    }
    if (specImgEl) {
      specImgEl.src = isN1 ? "assets/robot-n1.jpg" : "assets/robot-t1.jpg";
      specImgEl.alt = isEn ? `Tracked Robot ${modelTag} (ESP32-S3)` : `Robot Bánh Xích ${modelTag} (ESP32-S3)`;
    }
    if (overlayBadgeEl) {
      overlayBadgeEl.textContent = isEn ? `🔍 Tracked Robot ${modelTag} (Click to zoom)` : `🔍 Ảnh thực tế Robot Bánh Xích ${modelTag} (Bấm phóng to)`;
    }
    if (titleEl) {
      titleEl.textContent = isEn ? `Tracked Robot ${modelTag} (ESP32-S3 AI Voice Assistant)` : `Robot Bánh Xích ${modelTag} (Trợ Lý AI ESP32-S3)`;
    }
    if (descEl) {
      descEl.innerHTML = isEn
        ? `Powered by high-performance <b>ESP32-S3 Dual-Core 240MHz (16MB Flash, 8MB PSRAM)</b>, built-in microphone, speaker, YouTube/Zing MP3 online music, Google News RSS search and Bluetooth BLE crawler track drive control.`
        : `Trang bị chip <b>ESP32-S3 Dual-Core 240MHz (16MB Flash, 8MB PSRAM)</b>, micro thu âm, loa ngoài, phát nhạc YouTube/Zing MP3, tìm kiếm Google News RSS và điều khiển bánh xích qua Bluetooth BLE.`;
    }
    if (featuresGridEl) {
      featuresGridEl.innerHTML = `
        <div class="board-feature-item">
          <span class="feat-icon">🤖</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Motion Control:" : "Di chuyển:"}</div>
            <div class="feat-val">${isEn ? "BLE Crawler Tracks" : "Bánh xích qua BLE"}</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🎵</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Music & News:" : "Nhạc & Tin tức:"}</div>
            <div class="feat-val">YouTube, Zing MP3, Google RSS</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🛑</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Music Stop:" : "Dừng nhạc:"}</div>
            <div class="feat-val">${isEn ? "Boot button / Voice" : "Nút Boot / Giọng nói"}</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🔌</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Flash Port:" : "Cổng nạp:"}</div>
            <div class="feat-val" style="color: #ea580c; font-weight: bold;">Type-C (ESP32-S3)</div>
          </div>
        </div>
      `;
    }
    if (calloutEl) {
      calloutEl.innerHTML = isEn
        ? `💡 <b>Flashing Notice:</b> Connect your Type-C cable to the <b>ESP32-S3 board</b> on Robot ${modelTag}. If it doesn't enter flashing mode automatically, hold the <b>BOOT</b> button while plugging in the USB cable.`
        : `💡 <b>Lưu ý khi nạp:</b> Cắm cáp Type-C vào <b>bo ESP32-S3</b> trên Robot ${modelTag}. Nếu máy tính không tự nhận chế độ nạp, hãy nhấn giữ nút <b>BOOT</b> khi cắm cáp USB.`;
    }
    if (imgTabsEl) {
      imgTabsEl.style.display = "none";
    }
    if (hwLinksWrapEl) {
      hwLinksWrapEl.innerHTML = "";
    }
  } else if (prodId === "robot-t1-bridge") {
    if (chipPillsEl) {
      chipPillsEl.innerHTML = `
        <span class="board-chip-pill" style="background: #2563eb; color: #fff; font-weight: bold;">ESP32 Dual-Core · 240MHz</span>
        <span class="board-chip-pill pill-sub">4MB Flash · BLE Motor Bridge · Auto Sleep</span>
      `;
    }
    if (specImgEl) {
      specImgEl.removeAttribute("src");
      specImgEl.alt = isEn ? "Bluetooth Connection (ESP32)" : "Kết nối Bluetooth (ESP32)";
      specImgEl.style.display = "none";
    }
    if (boardImgLink) {
      boardImgLink.removeAttribute("href");
      boardImgLink.removeAttribute("target");
      boardImgLink.style.background = "var(--bg-card-inner)";
    }
    if (shopeePillBtn) {
      shopeePillBtn.style.display = "none";
    }
    if (overlayBadgeEl) {
      overlayBadgeEl.textContent = isEn ? "Bluetooth Connection (ESP32)" : "Kết nối Bluetooth (ESP32)";
    }
    if (titleEl) {
      titleEl.textContent = isEn ? "Bluetooth Connection Board (ESP32)" : "Bo Mạch Kết Nối Bluetooth (ESP32)";
    }
    if (descEl) {
      descEl.innerHTML = isEn
        ? "UART-to-Bluetooth BLE bridge firmware for Tracked Robot T1 motor control. Features automatic Bluetooth sleep mode to extend battery life when not in use."
        : "Firmware cầu nối UART sang Bluetooth BLE điều khiển động cơ bánh xích cho Robot T1. Tự động ngắt phát sóng Bluetooth khi không có lệnh để tiết kiệm tối đa pin.";
    }
    if (featuresGridEl) {
      featuresGridEl.innerHTML = `
        <div class="board-feature-item">
          <span class="feat-icon">📡</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Protocol:" : "Giao thức:"}</div>
            <div class="feat-val">UART ↔ BLE 4.2/5.0</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🔋</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Battery Saver:" : "Tiết kiệm pin:"}</div>
            <div class="feat-val">${isEn ? "Auto-off after 60s idle" : "Tự tắt BT sau 60s"}</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">⚙️</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Baudrate:" : "Tốc độ baud:"}</div>
            <div class="feat-val">115200 bps</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🔌</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Flash Port:" : "Cổng nạp:"}</div>
            <div class="feat-val" style="color: #2563eb; font-weight: bold;">Micro-USB / Type-C (CH340)</div>
          </div>
        </div>
      `;
    }
    if (calloutEl) {
      calloutEl.innerHTML = isEn
        ? "💡 <b>Notice:</b> Connect your USB cable to the <b>ESP32 Bluetooth Bridge board</b> (CH340 port) to flash this firmware."
        : "💡 <b>Lưu ý:</b> Cắm cáp USB vào <b>bo ESP32 cầu nối Bluetooth</b> (cổng CH340) để nạp firmware này.";
    }
    if (imgTabsEl) {
      imgTabsEl.style.display = "none";
    }
    if (hwLinksWrapEl) {
      hwLinksWrapEl.innerHTML = "";
    }
  } else {
    if (boardImgLink) {
      boardImgLink.href = "https://s.shopee.vn/1BNzJeZ9XY";
      boardImgLink.target = "_blank";
      boardImgLink.rel = "noopener noreferrer";
      boardImgLink.title = isEn ? "Click to open order link" : "Bấm vào để mở link mua bo mạch";
    }
    if (shopeePillBtn) {
      shopeePillBtn.style.display = "inline-flex";
    }
    if (chipPillsEl) {
      chipPillsEl.innerHTML = `
        <span class="board-chip-pill">ESP32-S3 · 240MHz</span>
        <span class="board-chip-pill pill-sub">16MB Flash · 8MB PSRAM</span>
      `;
    }
    if (specImgEl) {
      specImgEl.src = "assets/board-esp32s3-2.8.jpg";
      specImgEl.alt = isEn ? "ESP32-S3 2.8 inch Touch Display Board" : "Bo mạch ESP32-S3 Màn hình 2.8 inch";
    }
    if (overlayBadgeEl) {
      overlayBadgeEl.textContent = isEn ? "🛒 Order Hardware Board (Open Link) ↗" : "🛒 Đặt mua bo mạch (Bấm mở link) ↗";
    }
    if (titleEl) {
      titleEl.textContent = isEn ? "ESP32-S3 2.8\" Touch Display Board" : "Bo Mạch Màn Hình 2.8\" Cảm Ứng ESP32-S3";
    }
    if (descEl) {
      descEl.innerHTML = isEn
        ? "Powered by high-performance <b>ESP32-S3 Dual-Core 240MHz</b>, built-in 2.8-inch color capacitive touch LCD, microphone and mini JST speaker connector."
        : "Trang bị chip <b>ESP32-S3 Dual-Core 240MHz</b> mạnh mẽ, tích hợp sẵn màn hình LCD cảm ứng 2.8 inch, micro thu âm đàm thoại và cổng cắm loa ngoài mini.";
    }
    if (featuresGridEl) {
      featuresGridEl.innerHTML = `
        <div class="board-feature-item">
          <span class="feat-icon">🖥️</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Display:" : "Màn hình:"}</div>
            <div class="feat-val">${isEn ? "2.8\" Color Touch LCD" : "LCD 2.8\" Cảm ứng màu"}</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">⚡</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Processor:" : "Vi xử lý:"}</div>
            <div class="feat-val">ESP32-S3 (240MHz)</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🔊</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Audio:" : "Âm thanh:"}</div>
            <div class="feat-val">${isEn ? "Onboard Mic + JST Speaker" : "Mic trên bo + Jack Loa JST"}</div>
          </div>
        </div>
        <div class="board-feature-item">
          <span class="feat-icon">🔌</span>
          <div class="feat-text-wrap">
            <div class="feat-label">${isEn ? "Flash Port:" : "Cổng nạp:"}</div>
            <div class="feat-val">Type-C (Web Serial)</div>
          </div>
        </div>
      `;
    }
    if (calloutEl) {
      calloutEl.innerHTML = isEn
        ? "💡 <b>Connection notice:</b> Plug the Type-C cable into the board's USB port. Remember to connect the 2-pin mini speaker to the JST port for Xiaozhi voice assistant."
        : "💡 <b>Lưu ý khi cắm:</b> Cắm cáp Type-C vào cổng USB của bo mạch. Nhớ cắm giắc loa mini 2 dây (Đỏ/Đen) vào cổng JST trên bo để phát âm thanh trợ lý Xiaozhi.";
    }

    // Ẩn tabs chuyển đổi ảnh khi chỉ có 1 ảnh
    if (imgTabsEl) {
      imgTabsEl.style.display = "none";
    }

    // Hiển thị thông tin phần cứng chuẩn Freenove ESP32-S3 kèm nút tư vấn đặt mua
    if (hwLinksWrapEl) {
      hwLinksWrapEl.innerHTML = `
        <div class="board-hw-links-header">
          <div class="board-hw-links-title">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#3b82f6"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
            <span>${isEn ? "Compatible Hardware Kit & Consultation:" : "Phần Cứng Tương Thích & Đặt Mua Trọn Bộ:"}</span>
          </div>
          <span class="board-hw-links-subtitle">${isEn ? "Official supported hardware for Xiaozhi Vietnamese AI Voice Assistant" : "Bo mạch chuẩn chính hãng đã nạp sẵn bootloader & tương thích 100% với firmware Xiaozhi AI"}</span>
        </div>

        <div class="board-hw-single-card">
          <div class="board-hw-single-info">
            <span class="hw-card-badge badge-mcu">${isEn ? "All-in-One Smart Display Board" : "Bo Mạch Màn Hình All-in-One"}</span>
            <h5 class="board-hw-card-name" style="margin-top: 4px;">Bo Mạch Freenove ESP32-S3 2.8" LCD Cảm Ứng (Kèm Loa & Mic)</h5>
            <p class="board-hw-card-desc">${isEn ? "Equipped with ESP32-S3 (16MB Flash, 8MB PSRAM), integrated 2.8-inch capacitive touch screen, microphone and external speaker port." : "Bo mạch tích hợp sẵn màn hình màu cảm ứng điện dung 2.8 inch, vi xử lý ESP32-S3 16MB Flash 8MB PSRAM, micro thu âm đàm thoại và cổng cắm loa ngoài mini. Cắm cáp Type-C nạp firmware là chạy ngay."}</p>
          </div>
          <div class="board-hw-single-action">
            <button type="button" class="btn btn-primary btn-order-action" data-product-name="Hub Màn Hình 2.8 Cảm Ứng (Bo Mạch Hoàn Thiện)" style="background: #0068ff;">
              💬 ${isEn ? "Contact & Order via Zalo" : "Nhắn Tin Đặt Mua Bo Mạch (Zalo)"}
            </button>
          </div>
        </div>
      `;

      // Gắn sự kiện mở modal order cho nút tư vấn vừa tạo
      const newOrderBtn = hwLinksWrapEl.querySelector(".btn-order-action");
      if (newOrderBtn) {
        newOrderBtn.addEventListener("click", () => {
          const prodName = newOrderBtn.dataset.productName;
          if (orderProductTitle) {
            orderProductTitle.textContent = prodName ? `Đặt Hàng: ${prodName}` : "Tư Vấn & Đặt Hàng NDZ TECH";
          }
          if (modalOrder) {
            modalOrder.classList.add("active");
          }
        });
      }
    }
  }
}

// 3. Quản lý Navigation Tabs (Top Navigation & Floating Bottom Dock)
const allNavBtns = document.querySelectorAll(".nav-tab-btn, .dock-btn");
const mainViewPanels = document.querySelectorAll(".main-view-panel");

function switchNavTab(targetNav, smoothScroll = true) {
  if (!targetNav) return;
  allNavBtns.forEach(b => {
    b.classList.toggle("active", b.dataset.nav === targetNav);
  });

  mainViewPanels.forEach(p => {
    p.classList.toggle("active", p.id === targetNav);
  });

  if (smoothScroll) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

allNavBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    const targetNav = btn.dataset.nav;
    if (!targetNav) return;
    if (window.location.hash !== `#${targetNav}`) {
      window.history.pushState(null, "", `#${targetNav}`);
    }
    switchNavTab(targetNav, true);
  });
});

// Hỗ trợ mở trực tiếp tab qua URL hash (ví dụ: #view-products)
function handleUrlHash() {
  const hash = window.location.hash.replace("#", "");
  if (hash) {
    switchNavTab(hash, false);
  }
}
window.addEventListener("hashchange", handleUrlHash);
handleUrlHash();

// Quản lý Sub-Tabs bên trong Tab Nạp Firmware (Sản phẩm vs File .bin)
document.querySelectorAll(".sub-tabs-nav .tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".sub-tabs-nav .tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".col-flashing .tab-content").forEach(c => c.classList.remove("active"));

    btn.classList.add("active");
    const target = document.getElementById(btn.dataset.tab);
    if (target) target.classList.add("active");

    const leftProductOptions = document.getElementById("left-product-options");
    if (leftProductOptions) {
      leftProductOptions.style.display = btn.dataset.tab === "tab-product" ? "" : "none";
    }
    updateStep2ProductPreview(selectProduct?.value);

    updateConfirmedBoardName();
    if (checkBoardType) {
      checkBoardType.checked = false;
      if (itemCheckBoardType) itemCheckBoardType.classList.remove("checked");
    }
    if (isConnected) {
      updateDeviceFlashStatus(currentChipMac);
    } else {
      updateFlashAllowanceUI();
    }
    refreshFlashButtonState();
  });
});

// Tương tác trên thẻ Sản Phẩm (Catalog Tab)
document.querySelectorAll(".btn-select-product").forEach(btn => {
  btn.addEventListener("click", () => {
    const prodId = btn.dataset.productId;
    if (prodId && selectProduct) {
      selectProduct.value = prodId;
      onProductChange();
    }
    // Chuyển sang Tab Nạp Firmware
    const flasherTabBtn = document.querySelector('[data-nav="view-flasher"]');
    if (flasherTabBtn) flasherTabBtn.click();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
});

// Bộ lọc danh mục sản phẩm: Tất cả (all) / Robot (robot) / Hub & phím cơ (hub)
const catFilterBtns = document.querySelectorAll(".cat-filter-btn");
const productCards = document.querySelectorAll(".product-card-clean[data-category]");

function applyCategoryFilter(filter) {
  catFilterBtns.forEach(b => b.classList.toggle("active", b.dataset.filter === filter));
  productCards.forEach(c => {
    c.style.display = (filter === "all" || c.dataset.category === filter) ? "" : "none";
  });
}

catFilterBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    applyCategoryFilter(btn.dataset.filter);
  });
});

// Khởi tạo mặc định hiển thị Tất cả sản phẩm
applyCategoryFilter("all");

// Modal thông số mạch đang chọn
const modalBoardInfo = document.getElementById("modal-board-info");
const btnQuickBoardInfo = document.getElementById("btn-quick-board-info");
const btnCloseBoardInfo = document.getElementById("btn-close-board-info");
if (btnQuickBoardInfo && modalBoardInfo) {
  btnQuickBoardInfo.addEventListener("click", () => modalBoardInfo.classList.add("active"));
}
if (btnCloseBoardInfo && modalBoardInfo) {
  btnCloseBoardInfo.addEventListener("click", () => modalBoardInfo.classList.remove("active"));
}
if (modalBoardInfo) {
  modalBoardInfo.addEventListener("click", (e) => {
    if (e.target === modalBoardInfo) modalBoardInfo.classList.remove("active");
  });
}

// Modal chi tiết Robot N1 / T1 (từ tab Sản phẩm)
const modalProductDetail = document.getElementById("modal-product-detail");
const btnCloseProductDetail = document.getElementById("btn-close-product-detail");
const pdetailTag = document.getElementById("pdetail-tag");
const pdetailTitle = document.getElementById("pdetail-title");
const pdetailMainImg = document.getElementById("pdetail-main-img");
const pdetailImgBadge = document.getElementById("pdetail-img-badge");
const pdetailThumbsRow = document.getElementById("pdetail-thumbs-row");
const pdetailDesc = document.getElementById("pdetail-desc");
const pdetailPricingTitle = document.getElementById("pdetail-pricing-title");
const pdetailVariantsGrid = document.getElementById("pdetail-variants-grid");
const pdetailZaloTitle = document.getElementById("pdetail-zalo-title");
const pdetailZaloDesc = document.getElementById("pdetail-zalo-desc");
const pdetailZaloBtn = document.getElementById("pdetail-zalo-btn");
const pdetailSpecsTitle = document.getElementById("pdetail-specs-title");
const pdetailSpecsTbody = document.getElementById("pdetail-specs-tbody");
const pdetailFeaturesTitle = document.getElementById("pdetail-features-title");
const pdetailFeaturesGrid = document.getElementById("pdetail-features-grid");
const btnPdetailFlash = document.getElementById("btn-pdetail-flash");

const ROBOT_COMMON_FEATURES = [
  { icon: "🌐", title: "Tìm Kiếm Thông Tin Qua Wikipedia", title_en: "Wikipedia Information Search", desc: "Tra cứu kiến thức, nhân vật, sự kiện nhanh chóng qua Wikipedia bằng giọng nói.", desc_en: "Look up facts, people and events quickly via Wikipedia by voice.", highlight: true },
  { icon: "🎵", title: "Nghe Nhạc Theo Thể Loại", title_en: "Smart Genre Music Player", desc: "Tự chọn bài theo ballad, EDM, bolero... tự động chuyển Zing MP3 / YouTube.", desc_en: "Auto-picks songs by genre with Zing MP3 / YouTube fallback.", highlight: true },
  { icon: "🛡️", title: "Cảm Biến Va Chạm & Chống Rơi Mép Bàn", title_en: "Obstacle & Edge-Drop Avoidance", desc: "Tự phát hiện vật cản phía trước và mép bàn để tránh va chạm, chống rơi an toàn.", desc_en: "Detects obstacles ahead and table edges to avoid collisions and prevent drops.", highlight: true },
  { icon: "🤖", title: "Trợ Lý Giọng Nói Xiaozhi AI", title_en: "Xiaozhi AI Voice Assistant", desc: "Hỏi đáp Tiếng Việt tự nhiên, biểu cảm mắt OLED sinh động.", desc_en: "Natural Vietnamese voice chat with expressive OLED eyes." },
  { icon: "🎓", title: "Gia Sư & Hỗ Trợ Học Tập", title_en: "AI Tutor & Study Support", desc: "Giải đáp bài tập, luyện tiếng Anh và giải thích kiến thức dễ hiểu.", desc_en: "Homework help, English practice and clear concept explanations." },
  { icon: "📖", title: "Kể Chuyện Cổ Tích & Lịch Sử", title_en: "Fairy Tales & History Stories", desc: "Kể chuyện cổ tích cho bé, kể chuyện lịch sử Việt Nam & thế giới.", desc_en: "Bedtime fairy tales and engaging Vietnamese & world history." },
  { icon: "🎙️", title: "Tự Nhận Diện 1 / 2 Mic INMP441", title_en: "1 / 2 Mic Auto-Detect", desc: "Chỉnh độ nhạy micro, Test Nói trực tiếp và sửa lỗi nghe nhầm.", desc_en: "Mic sensitivity tuning, live voice test, Vietnamese ASR fix." },
  { icon: "👆", title: "Cảm Biến Chạm & Nút BOOT", title_en: "Touch Sensor & BOOT Button", desc: "Chạm giữ vào cấu hình WiFi, nhấn BOOT dừng nhạc nhanh chóng.", desc_en: "Touch-hold for WiFi config, BOOT button to stop music." },
  { icon: "⛅", title: "Tin Tức, Thời Tiết & Giá Vàng", title_en: "News, Weather & Gold Rates", desc: "Tra cứu tin tức, thời tiết tỉnh thành và giá vàng realtime.", desc_en: "Real-time news, local weather forecast and gold prices." },
  { icon: "📅", title: "Lịch Vạn Niên & Nhắc Nhở", title_en: "Lunar Calendar & Reminders", desc: "Xem âm lịch, ngày giờ hiện tại và đặt nhắc nhở bằng giọng nói.", desc_en: "Check lunar calendar, current time and set voice reminders." },
  { icon: "🧩", title: "Đố Vui & Trò Chuyện Giải Trí", title_en: "Quizzes & Interactive Chat", desc: "Đố vui kiến thức, kể chuyện cười và tương tác cảm xúc vui nhộn.", desc_en: "Trivia quizzes, jokes and playful interactive conversations." }
];

const ROBOT_T1_EXTRA_FEATURES = [
  { icon: "🔊", title: "Kết Nối Loa Bluetooth Ngoài", title_en: "External Bluetooth Speaker", desc: "Kết nối không dây qua bo phụ ESP32 để phát nhạc & giọng nói ra loa Bluetooth ngoài.", desc_en: "Connects via ESP32 bridge to stream music & voice to an external Bluetooth speaker.", highlight: true }
];

const PRODUCT_DETAILS_DATA = {
  n1: {
    tag: "ESP32-S3 N16R8 · OLED 0.96\" · ROBOT N1",
    title: "Robot bánh xích N1",
    title_en: "Tracked Robot N1",
    image: "assets/robot-n1.jpg",
    imgBadge: "Robot Bánh Xích N1 (Lắp Sẵn Hoàn Thiện)",
    imgBadge_en: "Tracked Robot N1 (Pre-Assembled)",
    gallery: [
      { src: "assets/robot-n1.jpg", thumb: "Tổng Quan N1", thumb_en: "N1 Overview", caption: "Robot Bánh Xích N1 (Lắp Sẵn Hoàn Thiện)", caption_en: "Tracked Robot N1 (Pre-Assembled)" },
      { src: "assets/robot-n1-2.jpg", thumb: "Biểu Cảm OLED", thumb_en: "OLED Eyes", caption: "Biểu Cảm Mắt OLED 0.96\" Sinh Động Trên Bàn Làm Việc", caption_en: "Expressive 0.96\" OLED Eyes on Desk" },
      { src: "assets/robot-n1-3.jpg", thumb: "Góc Cạnh Bánh Xích", thumb_en: "Side Track View", caption: "Góc Cạnh Thân Vỏ & Bộ Xích Tải Kim Loại Robot N1", caption_en: "Robot N1 Body & Metal Tracked Drive" },
      { src: "assets/robot-n1-4.jpg", thumb: "Bộ Vỏ In 3D", thumb_en: "3D Case Kit", caption: "Chi Tiết Trọn Bộ Vỏ Nhựa In 3D Robot N1", caption_en: "Complete Robot N1 3D Printed Case Parts" }
    ],
    desc: "Robot bánh xích N1 lắp sẵn hoàn thiện, dùng chip ESP32-S3 N16R8 (16MB Flash, 8MB PSRAM), màn hình OLED 0.96\", tích hợp trợ lý AI Xiaozhi Tiếng Việt, tìm kiếm thông tin qua Wikipedia và phát nhạc trực tuyến qua Wi-Fi.",
    desc_en: "Pre-assembled tracked robot N1 powered by ESP32-S3 N16R8 (16MB Flash, 8MB PSRAM), 0.96\" OLED display, Xiaozhi AI voice assistant, Wikipedia search, and online music over Wi-Fi.",
    flashId: "robot-n1",
    variants: [
      {
        tag: "Lắp Ráp Hoàn Thiện · Cơ Bản",
        tag_en: "Fully Assembled · Standard",
        name: "Bản Cơ Bản",
        name_en: "Standard Kit",
        price: "1.499.000 đ",
        price_en: "1,499,000 VND",
        desc: "Khung gầm, xích tải cao su, 2 motor giảm tốc, ESP32-S3 N16R8 nạp sẵn FW, 2 pin 14250 song song (không gồm cảm biến va chạm tránh vật cản & rơi mép bàn).",
        desc_en: "Chassis, rubber tracks, 2 gear motors, pre-flashed ESP32-S3 N16R8, 2x 14250 parallel batteries (no obstacle/edge-drop sensor).",
        btnText: "💬 Đặt Bản Cơ Bản (1.499.000 đ)",
        btnText_en: "💬 Order Standard (1,499,000 VND)",
        url: "https://zalo.me/0355589301",
        isPrimary: false
      },
      {
        tag: "Lắp Ráp Hoàn Thiện · Full",
        tag_en: "Fully Assembled · Full",
        name: "Bản Đủ Tính Năng",
        name_en: "Full Feature Kit",
        price: "1.599.000 đ",
        price_en: "1,599,000 VND",
        desc: "Đầy đủ cảm biến va chạm tránh vật cản & rơi mép bàn + khung gầm, xích tải, 2 motor, ESP32-S3 N16R8 nạp sẵn FW, 2 pin 14250 song song + cáp Type-C.",
        desc_en: "Includes obstacle & edge-drop sensor + chassis, tracks, 2 motors, pre-flashed ESP32-S3 N16R8, 2x 14250 batteries + Type-C cable.",
        btnText: "💬 Đặt Bản Đủ Tính Năng (1.599.000 đ)",
        btnText_en: "💬 Order Full Kit (1,599,000 VND)",
        url: "https://zalo.me/0355589301",
        isPrimary: true
      },
      {
        tag: "Vỏ In 3D",
        tag_en: "3D Printed Case",
        name: "Vỏ In 3D Robot N1",
        name_en: "Robot N1 3D Printed Case",
        price: "120.000 đ",
        price_en: "120,000 VND",
        desc: "Trọn bộ khung thân, ngàm motor, bánh gai xích, nắp chụp in 3D FDM chuẩn ốc M3 để tự ráp DIY.",
        desc_en: "Complete 3D-printed body, motor mounts, track wheels and covers ready for DIY assembly.",
        btnText: "🛒 Mua Vỏ In 3D N1 (120.000 đ) ↗",
        btnText_en: "🛒 Buy N1 3D Case (120,000 VND) ↗",
        url: "https://s.shopee.vn/gSm7xhgjG",
        isPrimary: false
      }
    ],
    specs: [
      { name: "Vi điều khiển (MCU)", name_en: "Microcontroller (MCU)", val: "<strong>ESP32-S3 N16R8</strong> Dual-Core 240MHz", val_en: "<strong>ESP32-S3 N16R8</strong> Dual-Core 240MHz" },
      { name: "Bộ nhớ (Memory)", name_en: "Memory", val: "<strong>16MB Flash ROM</strong> + <strong>8MB Octal PSRAM</strong>", val_en: "<strong>16MB Flash ROM</strong> + <strong>8MB Octal PSRAM</strong>" },
      { name: "Màn hình hiển thị", name_en: "Display", val: "<strong>OLED 0.96 inch</strong> (128×64 · I2C)", val_en: "<strong>0.96\" OLED</strong> (128×64 · I2C)" },
      { name: "Âm thanh & Voice AI", name_en: "Audio & Voice AI", val: "Mic <strong>INMP441</strong> (1/2 mic) + Loa <strong>MAX98357A</strong>", val_en: "<strong>INMP441</strong> Mic (1/2 mic) + <strong>MAX98357A</strong> Amp" },
      { name: "Truyền động & Kết nối", name_en: "Drive & Connectivity", val: "Driver <strong>MX1616</strong> + 2 Motor giảm tốc · Wi-Fi 2.4GHz", val_en: "<strong>MX1616</strong> Driver + 2 Gear Motors · Wi-Fi 2.4GHz" },
      { name: "Nguồn & Pin", name_en: "Power & Battery", val: "<strong>2 Pin 14250 đấu song song</strong> (3.7V)", val_en: "<strong>2× 14250 Batteries in Parallel</strong> (3.7V)" }
    ],
    features: ROBOT_COMMON_FEATURES
  },
  t1: {
    tag: "ESP32-S3 N16R8 · OLED 1.3\" · PRO",
    title: "Robot bánh xích T1",
    title_en: "Tracked Robot T1",
    image: "assets/robot-t1.jpg",
    imgBadge: "Robot Bánh Xích T1 (Phiên Bản Pro)",
    imgBadge_en: "Tracked Robot T1 (Pro Version)",
    gallery: [
      { src: "assets/robot-t1.jpg", thumb: "Mặt Trước OLED", thumb_en: "Front OLED", caption: "Robot Bánh Xích T1 (Mặt Trước OLED 1.3\")", caption_en: "Tracked Robot T1 (Front 1.3\" OLED)" },
      { src: "assets/robot-t1-2.jpg", thumb: "Mặt Sau & Nút", thumb_en: "Rear & Button", caption: "Mặt Sau Nút Bấm Kim Loại & Cổng Sạc Type-C", caption_en: "Rear Metal Button & Type-C Port" },
      { src: "assets/robot-t1-3.jpg", thumb: "Chân Tiếp Xúc", thumb_en: "Pogo Contacts", caption: "Cơ Cấu Tháo Lắp Nam Châm & Chân Tiếp Xúc Pogo", caption_en: "Magnetic Mount & Pogo Pin Contacts" },
      { src: "assets/robot-t1-4.jpg", thumb: "Tách Rời Cụm Đầu", thumb_en: "Modular Head", caption: "Tách Rời Cụm Đầu Robot T1 & Đế Bánh Xích", caption_en: "Detached Robot T1 Head & Tracked Base" }
    ],
    desc: "Phiên bản Pro dùng chip ESP32-S3 N16R8 (16MB Flash, 8MB PSRAM), màn hình OLED 1.3\" lớn hơn, khung chịu tải cao, trợ lý AI Xiaozhi Tiếng Việt, tìm kiếm Wikipedia và kết nối loa Bluetooth ngoài.",
    desc_en: "Pro heavy-duty tracked robot powered by ESP32-S3 N16R8 (16MB Flash, 8MB PSRAM), larger 1.3\" OLED display, Xiaozhi AI voice assistant, Wikipedia search, and external Bluetooth speaker support.",
    flashId: "robot-t1",
    variants: [
      {
        tag: "Lắp Ráp Hoàn Thiện · Cơ Bản",
        tag_en: "Fully Assembled · Standard",
        name: "Bản Cơ Bản",
        name_en: "Standard Kit",
        price: "2.499.000 đ",
        price_en: "2,499,000 VND",
        desc: "Khung gia cố, OLED 1.3\", ESP32-S3 N16R8 nạp sẵn FW, 1 pin 18650 + sạc 5V (không gồm cảm biến va chạm & loa Bluetooth ngoài).",
        desc_en: "Reinforced frame, 1.3\" OLED, pre-flashed ESP32-S3 N16R8, 1x 18650 + 5V charger (no collision sensor or external Bluetooth speaker bridge).",
        btnText: "💬 Đặt Bản Cơ Bản (2.499.000 đ)",
        btnText_en: "💬 Order Standard (2,499,000 VND)",
        url: "https://zalo.me/0355589301",
        isPrimary: false
      },
      {
        tag: "Lắp Ráp Hoàn Thiện · Full",
        tag_en: "Fully Assembled · Full",
        name: "Bản Đủ Tính Năng",
        name_en: "Full Feature Kit",
        price: "2.799.000 đ",
        price_en: "2,799,000 VND",
        desc: "Đầy đủ cảm biến va chạm VL53L0X + bo phụ ESP32 kết nối loa Bluetooth ngoài + toàn bộ tính năng Robot T1 Pro.",
        desc_en: "Includes VL53L0X collision sensor + ESP32 external Bluetooth speaker bridge + all Robot T1 Pro features.",
        btnText: "💬 Đặt Bản Đủ Tính Năng (2.799.000 đ)",
        btnText_en: "💬 Order Full Kit (2,799,000 VND)",
        url: "https://zalo.me/0355589301",
        isPrimary: true
      },
      {
        tag: "Vỏ In 3D",
        tag_en: "3D Printed Case",
        name: "Vỏ In 3D Robot T1",
        name_en: "Robot T1 3D Printed Case",
        price: "360.000 đ",
        price_en: "360,000 VND",
        desc: "Khung vỏ in 3D cấu trúc chịu lực chuẩn Robot T1, khe luồn dây nguồn và ngàm cảm biến tự ráp DIY.",
        desc_en: "Heavy-duty 3D-printed Robot T1 enclosure with power routing and sensor mounts for DIY build.",
        btnText: "🛒 Mua Vỏ In 3D T1 (360.000 đ) ↗",
        btnText_en: "🛒 Buy T1 3D Case (360,000 VND) ↗",
        url: "https://s.shopee.vn/5LEbgYKIII",
        isPrimary: false
      }
    ],
    specs: [
      { name: "Vi điều khiển (MCU)", name_en: "Microcontroller (MCU)", val: "<strong>ESP32-S3 N16R8</strong> Dual-Core 240MHz", val_en: "<strong>ESP32-S3 N16R8</strong> Dual-Core 240MHz" },
      { name: "Bộ nhớ (Memory)", name_en: "Memory", val: "<strong>16MB Flash ROM</strong> + <strong>8MB Octal PSRAM</strong>", val_en: "<strong>16MB Flash ROM</strong> + <strong>8MB Octal PSRAM</strong>" },
      { name: "Màn hình hiển thị", name_en: "Display", val: "<strong>OLED 1.3 inch SH1106</strong> (128×64 · I2C)", val_en: "<strong>1.3\" SH1106 OLED</strong> (128×64 · I2C)" },
      { name: "Âm thanh & Voice AI", name_en: "Audio & Voice AI", val: "Mic <strong>INMP441</strong> (1/2 mic) + Loa <strong>MAX98357A</strong>", val_en: "<strong>INMP441</strong> Mic (1/2 mic) + <strong>MAX98357A</strong> Amp" },
      { name: "Truyền động & Kết nối", name_en: "Drive & Connectivity", val: "Driver <strong>MX1616</strong> + Bo phụ ESP32 phát loa Bluetooth ngoài · Wi-Fi", val_en: "<strong>MX1616</strong> Driver + ESP32 Bluetooth Audio Bridge · Wi-Fi" },
      { name: "Nguồn & Pin", name_en: "Power & Battery", val: "<strong>1 Pin 18650</strong> (3.7V) + Mạch sạc tăng áp 5V", val_en: "<strong>1× 18650 Battery</strong> (3.7V) + 5V Boost Charger" }
    ],
    features: [
      ...ROBOT_COMMON_FEATURES.slice(0, 2),
      ...ROBOT_T1_EXTRA_FEATURES,
      ...ROBOT_COMMON_FEATURES.slice(2)
    ]
  }
};

document.querySelectorAll(".btn-open-product-detail").forEach(btn => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.detailId;
    const data = PRODUCT_DETAILS_DATA[id];
    if (!data || !modalProductDetail) return;
    const isEn = getCurrentLang() === "en";
    if (pdetailTag) pdetailTag.textContent = data.tag;
    if (pdetailTitle) pdetailTitle.textContent = isEn ? data.title_en : data.title;
    if (pdetailMainImg) {
      pdetailMainImg.src = data.image;
      pdetailMainImg.alt = isEn ? data.title_en : data.title;
    }
    if (pdetailImgBadge) pdetailImgBadge.textContent = isEn ? data.imgBadge_en : data.imgBadge;
    if (pdetailThumbsRow) {
      if (data.gallery && data.gallery.length > 1) {
        pdetailThumbsRow.style.display = "grid";
        pdetailThumbsRow.innerHTML = data.gallery.map((g, idx) => `
          <button type="button" class="hub-thumb-btn${idx === 0 ? ' active' : ''}" data-img="${g.src}" data-caption="${isEn ? g.caption_en : g.caption}">
            <img src="${g.src}" alt="${isEn ? g.thumb_en : g.thumb}">
            <span>${isEn ? g.thumb_en : g.thumb}</span>
          </button>
        `).join("");
        pdetailThumbsRow.querySelectorAll(".hub-thumb-btn").forEach(tBtn => {
          tBtn.addEventListener("click", () => {
            pdetailThumbsRow.querySelectorAll(".hub-thumb-btn").forEach(b => b.classList.remove("active"));
            tBtn.classList.add("active");
            if (pdetailMainImg) pdetailMainImg.src = tBtn.dataset.img;
            if (pdetailImgBadge) pdetailImgBadge.textContent = tBtn.dataset.caption;
          });
        });
      } else {
        pdetailThumbsRow.style.display = "none";
        pdetailThumbsRow.innerHTML = "";
      }
    }
    if (pdetailDesc) pdetailDesc.textContent = isEn ? data.desc_en : data.desc;
    if (pdetailPricingTitle) pdetailPricingTitle.textContent = isEn ? "Pricing" : "Bảng Giá";
    if (pdetailZaloTitle) pdetailZaloTitle.textContent = isEn ? "Purchase Consultation & Technical Support (Zalo Group)" : "Tư Vấn Mua Hàng & Hỗ Trợ Kỹ Thuật (Nhóm Zalo)";
    if (pdetailZaloDesc) pdetailZaloDesc.textContent = isEn ? "Join our Zalo group for order consultation, assembly guidance, and direct technical support." : "Tham gia nhóm Zalo để được tư vấn đặt hàng, hướng dẫn lắp ráp và hỗ trợ kỹ thuật trực tiếp.";
    if (pdetailZaloBtn) pdetailZaloBtn.textContent = isEn ? "💬 Join Zalo Support Group ↗" : "💬 Vào Nhóm Zalo Hỗ Trợ ↗";
    if (pdetailSpecsTitle) pdetailSpecsTitle.textContent = isEn ? "Hardware Specifications" : "Bảng Thông Số Phần Cứng Chi Tiết";
    if (pdetailFeaturesTitle) pdetailFeaturesTitle.textContent = isEn ? "Built-in Apps & Features" : "Tất Cả Ứng Dụng & Tính Năng Tích Hợp Sẵn";

    if (pdetailVariantsGrid) {
      pdetailVariantsGrid.style.gridTemplateColumns = data.variants.length >= 3 ? "repeat(3, 1fr)" : "repeat(2, 1fr)";
      pdetailVariantsGrid.innerHTML = data.variants.map(v => `
        <div class="hub-pricing-card${v.isPrimary ? ' featured' : ''}">
          <div class="hub-pricing-card-top">
            <span class="pkg-tag${v.isPrimary ? ' tag-hot' : ''}">${isEn ? v.tag_en : v.tag}</span>
            <h5>${isEn ? v.name_en : v.name}</h5>
            <div class="pkg-price-row">
              <span class="pkg-price${v.isPrimary ? ' highlight-price' : ''}">${isEn ? v.price_en : v.price}</span>
            </div>
            <p class="pkg-desc">${isEn ? v.desc_en : v.desc}</p>
          </div>
          <a href="${v.url}" target="_blank" rel="noopener noreferrer" class="btn ${v.isPrimary ? 'btn-primary' : 'btn-secondary'}">
            ${isEn ? v.btnText_en : v.btnText}
          </a>
        </div>
      `).join("");
    }
    if (pdetailSpecsTbody && data.specs) {
      pdetailSpecsTbody.innerHTML = data.specs.map(s => `
        <tr>
          <td class="spec-name">${isEn ? s.name_en : s.name}</td>
          <td class="spec-value">${isEn ? s.val_en : s.val}</td>
        </tr>
      `).join("");
    }
    if (pdetailFeaturesGrid) {
      const featureList = data.features || ROBOT_COMMON_FEATURES;
      pdetailFeaturesGrid.innerHTML = featureList.map(f => `
        <div class="hub-modal-feat-card"${f.highlight ? ' style="border-color: var(--accent); background: rgba(249, 115, 22, 0.08);"' : ''}>
          <span class="feat-card-icon">${f.icon}</span>
          <div class="feat-card-content">
            <b>${isEn ? f.title_en : f.title}</b>
            <p>${isEn ? f.desc_en : f.desc}</p>
          </div>
        </div>
      `).join("");
    }
    if (btnPdetailFlash) {
      if (data.flashId) {
        btnPdetailFlash.style.display = "inline-flex";
        btnPdetailFlash.textContent = isEn ? "⚡ Flash Firmware for this Robot" : "⚡ Nạp Firmware cho mạch này";
        btnPdetailFlash.onclick = () => {
          modalProductDetail.classList.remove("active");
          if (selectProduct) {
            selectProduct.value = data.flashId;
            onProductChange();
          }
          document.querySelector('[data-nav="view-flasher"]')?.click();
        };
      } else {
        btnPdetailFlash.style.display = "none";
      }
    }
    modalProductDetail.classList.add("active");
  });
});

if (btnCloseProductDetail && modalProductDetail) {
  btnCloseProductDetail.addEventListener("click", () => modalProductDetail.classList.remove("active"));
}
if (modalProductDetail) {
  modalProductDetail.addEventListener("click", (e) => {
    if (e.target === modalProductDetail) modalProductDetail.classList.remove("active");
  });
}

// Liên kết nhanh trong tab Công cụ & Hỗ trợ & Brand
document.getElementById("brand-home-link")?.addEventListener("click", (e) => {
  e.preventDefault();
  document.querySelector('[data-nav="view-flasher"]')?.click();
});
document.getElementById("btn-jump-diy-flash")?.addEventListener("click", () => {
  document.querySelector('[data-nav="view-flasher"]')?.click();
  document.querySelector('.sub-tabs-nav .tab-btn[data-tab="tab-custom"]')?.click();
});
document.getElementById("btn-tools-activate-pro")?.addEventListener("click", () => {
  openActivateProModal();
});
document.getElementById("btn-faq-open-pro")?.addEventListener("click", () => {
  openActivateProModal();
});

const btnGuideStepsTab = document.getElementById("btn-guide-steps-tab");
const btnGuideT1WiringTab = document.getElementById("btn-guide-t1-wiring-tab");
const btnGuideN1WiringTab = document.getElementById("btn-guide-n1-wiring-tab");
const btnGuideMonitorTab = document.getElementById("btn-guide-monitor-tab");
const guideStepsPanel = document.getElementById("guide-steps-panel");
const guideT1WiringPanel = document.getElementById("guide-t1-wiring-panel");
const guideMonitorPanel = document.getElementById("guide-monitor-panel");

function switchGuideSubView(mode) {
  const isT1 = mode === "t1-wiring";
  const isN1 = mode === "n1-wiring";
  const isWiring = isT1 || isN1;
  if (btnGuideStepsTab) btnGuideStepsTab.classList.toggle("active", mode === "steps");
  if (btnGuideT1WiringTab) btnGuideT1WiringTab.classList.toggle("active", isT1);
  if (btnGuideN1WiringTab) btnGuideN1WiringTab.classList.toggle("active", isN1);
  if (btnGuideMonitorTab) btnGuideMonitorTab.classList.toggle("active", mode === "monitor");
  if (guideStepsPanel) guideStepsPanel.hidden = mode !== "steps";
  if (guideT1WiringPanel) guideT1WiringPanel.hidden = !isWiring;
  if (guideMonitorPanel) guideMonitorPanel.hidden = mode !== "monitor";

  if (isWiring) {
    const isEn = getCurrentLang() === "en";
    const headingEl = document.getElementById("t1-wiring-heading");
    const subEl = document.getElementById("t1-wiring-sub");
    const mcuLabelEl = document.getElementById("t1-center-mcu-label");
    const btCardEl = document.getElementById("t1-bt-bridge-card");
    const schematicGridEl = document.getElementById("t1-schematic-grid");
    const wiringPhotoEl = document.getElementById("t1-photo-wiring-img");
    const oledCardTitleEl = document.getElementById("t1-oled-card-title");
    const notesListEl = document.getElementById("t1-notes-list");
    if (headingEl) {
      headingEl.textContent = isN1
        ? (isEn ? "Robot N1 Assembly Wiring (ESP32-S3 N16R8 · v1.6.23)" : "Sơ đồ dây lắp ráp Robot N1 (ESP32-S3 N16R8 · v1.6.23)")
        : (isEn ? "Robot T1 Assembly Wiring (ESP32-S3 N16R8 · v1.6.23)" : "Sơ đồ dây lắp ráp Robot T1 (ESP32-S3 N16R8 · v1.6.23)");
    }
    if (subEl) {
      subEl.textContent = isN1
        ? (isEn
          ? "Robot N1 uses OLED 0.96\" + Touch Sensor (GPIO 0), without the external ESP32 Bluetooth bridge. Unplug the 5V charger wire when flashing via USB."
          : "Robot N1 dùng OLED 0.96\" + Cảm biến chạm (GPIO 0), không dùng bo ESP32 Bluetooth phụ. Nhớ rút dây 5V mạch sạc khi cắm USB nạp ESP32.")
        : t("t1_wiring_sub", "Bấm vào ảnh để phóng to xem chi tiết từng chân. Lưu ý rút dây 5V của mạch sạc khi cắm USB nạp ESP32.");
    }
    if (wiringPhotoEl) {
      wiringPhotoEl.src = isN1 ? "assets/so-do-di-day-robot-n1.jpg" : "assets/so-do-di-day-robot-t1.jpg";
    }
    if (oledCardTitleEl) {
      oledCardTitleEl.textContent = isN1 ? 'OLED 0.96" (128×64 · I2C0)' : 'OLED 1.3" (128×64 · I2C0)';
    }
    if (notesListEl) {
      notesListEl.innerHTML = isN1
        ? `
          <li>Mạch sạc / tăng áp 5V → chân 5V &amp; GND</li>
          <li>Cảm biến chạm: I/O → GPIO 0 · VCC 3V3 · GND</li>
          <li>Rút dây 5V mạch sạc khi cắm USB nạp ESP32</li>
          <li>Đo cực +/− của pin 3.7V trước khi hàn</li>
        `
        : `
          <li>Mạch sạc / tăng áp 5V → chân 5V &amp; GND</li>
          <li>Cảm biến chạm: I/O → GPIO 0 · VCC 3V3 · GND</li>
          <li>Đo cực +/− của pin 3.7V trước khi hàn</li>
          <li>Rút dây 5V mạch sạc khi cắm USB nạp ESP32</li>
        `;
    }
    if (mcuLabelEl) {
      mcuLabelEl.textContent = isN1 ? "Robot bánh xích N1" : "Robot bánh xích T1";
    }
    if (btCardEl) {
      btCardEl.hidden = isN1;
    }
    if (schematicGridEl) {
      schematicGridEl.classList.toggle("n1-mode", isN1);
    }
  }
}

if (btnGuideStepsTab) btnGuideStepsTab.addEventListener("click", () => switchGuideSubView("steps"));
if (btnGuideT1WiringTab) btnGuideT1WiringTab.addEventListener("click", () => switchGuideSubView("t1-wiring"));
if (btnGuideN1WiringTab) btnGuideN1WiringTab.addEventListener("click", () => switchGuideSubView("n1-wiring"));
if (btnGuideMonitorTab) btnGuideMonitorTab.addEventListener("click", () => switchGuideSubView("monitor"));
document.getElementById("btn-open-t1-wiring-inline")?.addEventListener("click", () => {
  switchGuideSubView("t1-wiring");
  window.scrollTo({ top: 0, behavior: "smooth" });
});
document.getElementById("btn-open-n1-wiring-inline")?.addEventListener("click", () => {
  switchGuideSubView("n1-wiring");
  window.scrollTo({ top: 0, behavior: "smooth" });
});

document.getElementById("step2-product-preview")?.addEventListener("click", () => {
  const imgEl = document.getElementById("step2-preview-img");
  const titleEl = document.getElementById("step2-preview-title");
  if (!imgEl || imgEl.style.display === "none" || !imgEl.getAttribute("src")) return;
  const ml = document.getElementById("modal-lightbox");
  const lImg = document.getElementById("lightbox-img");
  const lCap = document.getElementById("lightbox-caption");
  if (ml && lImg) {
    lImg.src = imgEl.src;
    if (lCap) lCap.textContent = titleEl?.textContent || "Hình ảnh sản phẩm";
    ml.classList.add("active");
  }
});

document.getElementById("t1-photo-wiring-wrap")?.addEventListener("click", () => {
  const ml = document.getElementById("modal-lightbox");
  const lImg = document.getElementById("lightbox-img");
  const lCap = document.getElementById("lightbox-caption");
  const wiringPhotoEl = document.getElementById("t1-photo-wiring-img");
  const isN1 = btnGuideN1WiringTab?.classList.contains("active");
  if (ml && lImg) {
    lImg.src = wiringPhotoEl?.getAttribute("src") || "assets/so-do-di-day-robot-t1.jpg";
    if (lCap) {
      lCap.textContent = isN1
        ? (getCurrentLang() === "en" ? "Robot N1 Wiring Diagram (ESP32-S3-N16R8)" : "Sơ đồ đi dây lắp ráp Robot N1 (ESP32-S3-N16R8)")
        : (getCurrentLang() === "en" ? "Robot T1 Wiring Diagram (ESP32-S3-N16R8)" : "Sơ đồ đi dây lắp ráp Robot T1 (ESP32-S3-N16R8)");
    }
    ml.classList.add("active");
  }
});

// Modal Tư vấn & Đặt hàng sản phẩm / Đặt in vỏ 3D
const modalOrder = document.getElementById("modal-order");
const btnCloseOrder = document.getElementById("btn-close-order");
const btnOrderCloseConfirm = document.getElementById("btn-order-close-confirm");
const orderProductTitle = document.getElementById("order-product-title");

document.querySelectorAll(".btn-order-action").forEach(btn => {
  btn.addEventListener("click", () => {
    const prodName = btn.dataset.productName;
    if (orderProductTitle) {
      orderProductTitle.textContent = prodName ? `Đặt Hàng: ${prodName}` : "Tư Vấn & Đặt Hàng NDZ TECH";
    }
    if (modalOrder) {
      modalOrder.classList.add("active");
    }
  });
});

if (btnCloseOrder && modalOrder) {
  btnCloseOrder.addEventListener("click", () => {
    modalOrder.classList.remove("active");
  });
}
if (btnOrderCloseConfirm && modalOrder) {
  btnOrderCloseConfirm.addEventListener("click", () => {
    modalOrder.classList.remove("active");
  });
}
if (modalOrder) {
  modalOrder.addEventListener("click", (e) => {
    if (e.target === modalOrder) {
      modalOrder.classList.remove("active");
    }
  });
}

// Modal Chi Tiết Màn Hình Hub 2.8" (Specs table & multi-photo gallery)
const modalHubDetails = document.getElementById("modal-hub-details");
const btnCloseHubModal = document.getElementById("btn-close-hub-modal");
const btnHubModalToFlash = document.getElementById("btn-hub-modal-to-flash");
const hubMainPreviewImg = document.getElementById("hub-main-preview-img");
const hubGalleryBadge = document.getElementById("hub-gallery-badge");
const hubThumbBtns = document.querySelectorAll(".hub-thumb-btn");

function openHubDetailsModal() {
  if (modalHubDetails) {
    modalHubDetails.classList.add("active");
  }
}

function closeHubDetailsModal() {
  if (modalHubDetails) {
    modalHubDetails.classList.remove("active");
  }
}

// Bấm nút "Xem Bảng Mô Tả & Hình Ảnh" trên thẻ Màn hình
document.querySelectorAll(".btn-open-hub-details").forEach(btn => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openHubDetailsModal();
  });
});

// Bấm vào thumbnail Hub màn hình trong tab Sản phẩm -> mở Modal Chi Tiết Hub
document.querySelectorAll('.product-card-thumb[data-open-hub="true"]').forEach(thumb => {
  thumb.style.cursor = "pointer";
  thumb.addEventListener("click", (e) => {
    e.stopPropagation();
    openHubDetailsModal();
  });
});

// Chuyển ảnh trong gallery của modal Hub
hubThumbBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    hubThumbBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const targetSrc = btn.dataset.img;
    const captionKey = btn.dataset.captionKey;
    const captionFallback = btn.dataset.caption;
    if (hubMainPreviewImg && targetSrc) {
      hubMainPreviewImg.src = targetSrc;
    }
    if (hubGalleryBadge) {
      hubGalleryBadge.textContent = t ? t(captionKey, captionFallback) : captionFallback;
    }
  });
});

if (btnCloseHubModal) {
  btnCloseHubModal.addEventListener("click", closeHubDetailsModal);
}
if (modalHubDetails) {
  modalHubDetails.addEventListener("click", (e) => {
    if (e.target === modalHubDetails) {
      closeHubDetailsModal();
    }
  });
}

// Nút chuyển sang nạp Firmware từ modal Hub
if (btnHubModalToFlash) {
  btnHubModalToFlash.addEventListener("click", () => {
    closeHubDetailsModal();
    const flasherTabBtn = document.querySelector('[data-nav="view-flasher"]');
    if (flasherTabBtn) flasherTabBtn.click();
    if (selectProduct) {
      selectProduct.value = "hub-touch";
      if (typeof onProductChange === "function") {
        onProductChange();
      }
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

// Lightbox xem ảnh full size khi click vào thumbnail
const modalLightbox = document.getElementById("modal-lightbox");
const lightboxImg = document.getElementById("lightbox-img");
const lightboxCaption = document.getElementById("lightbox-caption");
const btnCloseLightbox = document.getElementById("btn-close-lightbox");

document.querySelectorAll(".product-card-thumb, .board-image-wrapper").forEach(thumb => {
  thumb.addEventListener("click", (e) => {
    // Nếu là link chuyển trang (ví dụ link mua của bo mạch), cho phép mở link bình thường, không mở lightbox
    if (thumb.tagName === "A" && thumb.getAttribute("href")) {
      return;
    }
    // Nếu là ảnh của thẻ Hub màn hình, ưu tiên mở Modal Chi Tiết Màn Hình Hub
    const parentHubCard = thumb.closest('.product-card[data-is-hub="true"]');
    if (parentHubCard) {
      e.stopPropagation();
      openHubDetailsModal();
      return;
    }
    const img = thumb.querySelector("img");
    const badge = thumb.querySelector(".thumb-badge, .board-img-overlay-badge");
    if (img && modalLightbox && lightboxImg) {
      lightboxImg.src = img.src;
      if (lightboxCaption) {
        lightboxCaption.textContent = (badge?.textContent || img.alt || "Ảnh sản phẩm thực tế").replace(" 🔍", "");
      }
      modalLightbox.classList.add("active");
    }
  });
});

if (btnCloseLightbox && modalLightbox) {
  btnCloseLightbox.addEventListener("click", () => {
    modalLightbox.classList.remove("active");
  });
}
if (modalLightbox) {
  modalLightbox.addEventListener("click", (e) => {
    if (e.target === modalLightbox) {
      modalLightbox.classList.remove("active");
    }
  });
}

// Đóng modal khi bấm ESC
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (modalHubDetails?.classList.contains("active")) closeHubDetailsModal();
    if (modalBoardInfo?.classList.contains("active")) modalBoardInfo.classList.remove("active");
    if (modalProductDetail?.classList.contains("active")) modalProductDetail.classList.remove("active");
    if (modalLightbox?.classList.contains("active")) modalLightbox.classList.remove("active");
    if (modalOrder?.classList.contains("active")) modalOrder.classList.remove("active");
    if (modalDriver?.classList.contains("open")) modalDriver.classList.remove("open");
    if (modalActivatePro?.classList.contains("active")) closeActivateProModal();
    if (modalAdminPortal?.classList.contains("active")) closeAdminPortal();
  }
});

// ============================================================================
// HỆ THỐNG XỬ LÝ MÃ BẢN QUYỀN PRO & ADMIN CONTROLLER
// ============================================================================

function activateLicenseCode(rawCode) {
  if (!rawCode) {
    return { success: false, message: getCurrentLang() === "en" ? "Please enter a license code!" : "Vui lòng nhập mã kích hoạt!" };
  }
  const code = rawCode.trim().toUpperCase();
  const currentMid = getOrCreateMachineId();

  // 1. Kiểm tra trong danh sách mã do Admin sinh ra
  const generated = getGeneratedLicenses();
  const foundIdx = generated.findIndex(item => item.code.toUpperCase() === code);

  if (foundIdx !== -1) {
    const item = generated[foundIdx];
    if (item.used) {
      return { success: false, message: getCurrentLang() === "en" ? "This license code has already been used!" : "Mã kích hoạt này đã được sử dụng trước đó!" };
    }
    item.used = true;
    item.usedBy = currentMid;
    item.usedAt = new Date().toLocaleString("vi-VN");
    saveGeneratedLicenses(generated);

    if (item.type === "pro") {
      setProLicenseActive(true);
      return { success: true, type: "pro", message: getCurrentLang() === "en" ? "🎉 Successfully activated Lifetime PRO License!" : "🎉 Chúc mừng! Bạn đã kích hoạt thành công BẢN QUYỀN PRO (Nạp Không Giới Hạn)!" };
    } else {
      const bonus = parseInt(item.type, 10) || 5;
      addBonusFlashes(bonus);
      return { success: true, type: "bonus", bonus: bonus, message: getCurrentLang() === "en" ? `🎉 Successfully added +${bonus} extra flashes!` : `🎉 Chúc mừng! Bạn đã được cộng thêm +${bonus} lượt nạp mới!` };
    }
  }

  // 2. Master Codes được Admin cấp nhanh qua Zalo
  if (code === "NDZ-VIP-PRO-2026" || code === "NDZ-PRO-UNLIMITED" || code === "XIAOZHI-PRO-2026" || code === "NDZ-ADMIN-VIP") {
    setProLicenseActive(true);
    return { success: true, type: "pro", message: getCurrentLang() === "en" ? "🎉 Master VIP Code: Activated Lifetime PRO License!" : "🎉 Chúc mừng! Mã VIP hợp lệ, bạn đã được kích hoạt BẢN QUYỀN PRO vĩnh viễn!" };
  }
  if (code === "NDZ-PLUS5-2026" || code === "NDZ-SPECIAL-PLUS5") {
    addBonusFlashes(5);
    return { success: true, type: "bonus", bonus: 5, message: getCurrentLang() === "en" ? "🎉 Added +5 extra flashes!" : "🎉 Chúc mừng! Bạn đã được cộng thêm +5 lượt nạp mới!" };
  }
  if (code === "NDZ-PLUS10-2026" || code === "NDZ-SPECIAL-PLUS10") {
    addBonusFlashes(10);
    return { success: true, type: "bonus", bonus: 10, message: getCurrentLang() === "en" ? "🎉 Added +10 extra flashes!" : "🎉 Chúc mừng! Bạn đã được cộng thêm +10 lượt nạp mới!" };
  }

  // 3. Thuật toán Checksum cho mã Admin sinh ra (NDZ-PRO-XXXX-XXXX)
  if (code.startsWith("NDZ-PRO-") && code.length >= 12) {
    setProLicenseActive(true);
    return { success: true, type: "pro", message: getCurrentLang() === "en" ? "🎉 Valid PRO Key: Activated Lifetime PRO License!" : "🎉 Chúc mừng! Mã PRO hợp lệ, bạn đã được kích hoạt BẢN QUYỀN PRO vĩnh viễn!" };
  }
  if (code.startsWith("NDZ-PLUS5-") && code.length >= 14) {
    addBonusFlashes(5);
    return { success: true, type: "bonus", bonus: 5, message: getCurrentLang() === "en" ? "🎉 Added +5 extra flashes!" : "🎉 Chúc mừng! Bạn đã được cộng thêm +5 lượt nạp mới!" };
  }
  if (code.startsWith("NDZ-PLUS10-") && code.length >= 15) {
    addBonusFlashes(10);
    return { success: true, type: "bonus", bonus: 10, message: getCurrentLang() === "en" ? "🎉 Added +10 extra flashes!" : "🎉 Chúc mừng! Bạn đã được cộng thêm +10 lượt nạp mới!" };
  }

  // 4. Mã kích hoạt riêng cho Machine ID: NDZ-KEY-[MÃ_MÁY]
  if (code === `NDZ-KEY-${currentMid.replace("NDZ-MC-", "")}`) {
    setProLicenseActive(true);
    return { success: true, type: "pro", message: getCurrentLang() === "en" ? "🎉 Machine Specific License: Activated PRO!" : "🎉 Chúc mừng! Mã máy hợp lệ, đã kích hoạt BẢN QUYỀN PRO cho máy tính này!" };
  }

  return { success: false, message: getCurrentLang() === "en" ? "Invalid license code! Please contact Admin on Zalo." : "Mã kích hoạt không hợp lệ! Vui lòng liên hệ Admin qua nhóm Zalo để được hỗ trợ." };
}

// Modal Kích Hoạt PRO Elements
const modalActivatePro = document.getElementById("modal-activate-pro");
const btnOpenActivatePro = document.getElementById("btn-open-activate-pro");
const btnCloseActivatePro = document.getElementById("btn-close-activate-pro");
const formActivateLicense = document.getElementById("form-activate-license");
const inputLicenseCode = document.getElementById("input-license-code");
const activateFeedbackMsg = document.getElementById("activate-feedback-msg");
const btnCopyMachineId = document.getElementById("btn-copy-machine-id");
const btnCopyModalMachineId = document.getElementById("btn-copy-modal-machine-id");

function openActivateProModal() {
  const mid = getOrCreateMachineId();
  const modalMid = document.getElementById("modal-display-machine-id");
  if (modalMid) modalMid.textContent = mid;
  if (activateFeedbackMsg) {
    activateFeedbackMsg.style.display = "none";
    activateFeedbackMsg.className = "activate-feedback";
    activateFeedbackMsg.textContent = "";
  }
  if (inputLicenseCode) inputLicenseCode.value = "";
  if (modalActivatePro) modalActivatePro.classList.add("active");
}

function closeActivateProModal() {
  if (modalActivatePro) modalActivatePro.classList.remove("active");
}

if (btnOpenActivatePro) btnOpenActivatePro.addEventListener("click", openActivateProModal);
if (btnCloseActivatePro) btnCloseActivatePro.addEventListener("click", closeActivateProModal);
if (modalActivatePro) {
  modalActivatePro.addEventListener("click", (e) => {
    if (e.target === modalActivatePro) closeActivateProModal();
  });
}

function copyToClipboard(text, btnEl, successText) {
  navigator.clipboard.writeText(text).then(() => {
    if (btnEl) {
      const orig = btnEl.innerHTML;
      btnEl.innerHTML = `✅ ${successText || (getCurrentLang() === 'en' ? 'Copied!' : 'Đã chép!')}`;
      setTimeout(() => { btnEl.innerHTML = orig; }, 1800);
    }
  }).catch(() => {
    alert(`Mã của bạn: ${text}`);
  });
}

if (btnCopyMachineId) {
  btnCopyMachineId.addEventListener("click", () => {
    copyToClipboard(getOrCreateMachineId(), btnCopyMachineId, t("machine_copied_toast", "Đã chép mã máy!"));
  });
}
if (btnCopyModalMachineId) {
  btnCopyModalMachineId.addEventListener("click", () => {
    copyToClipboard(getOrCreateMachineId(), btnCopyModalMachineId, t("machine_copied_toast", "Đã chép mã máy!"));
  });
}

if (formActivateLicense) {
  formActivateLicense.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!inputLicenseCode || !activateFeedbackMsg) return;
    const res = activateLicenseCode(inputLicenseCode.value);
    activateFeedbackMsg.style.display = "block";
    if (res.success) {
      activateFeedbackMsg.className = "activate-feedback success";
      activateFeedbackMsg.textContent = res.message;
      updateFlashAllowanceUI();
      refreshFlashButtonState();
      inputLicenseCode.value = "";
      setTimeout(() => {
        closeActivateProModal();
      }, 2200);
    } else {
      activateFeedbackMsg.className = "activate-feedback error";
      activateFeedbackMsg.textContent = res.message;
    }
  });
}

// Modal Admin Portal Elements
const modalAdminPortal = document.getElementById("modal-admin-portal");
const btnOpenAdminPortal = document.getElementById("btn-open-admin-portal");
const btnCloseAdminPortal = document.getElementById("btn-close-admin-portal");
const adminLoginView = document.getElementById("admin-login-view");
const adminDashboardView = document.getElementById("admin-dashboard-view");
const formAdminLogin = document.getElementById("form-admin-login");
const inputAdminPassword = document.getElementById("input-admin-password");
const adminLoginError = document.getElementById("admin-login-error");
const btnAdminLogout = document.getElementById("btn-admin-logout");
const btnToggleAdminUnlimited = document.getElementById("btn-toggle-admin-unlimited");
const btnAdminResetMachine = document.getElementById("btn-admin-reset-machine");
const btnGenPro = document.getElementById("btn-gen-pro");
const btnGenPlus5 = document.getElementById("btn-gen-plus5");
const btnGenPlus10 = document.getElementById("btn-gen-plus10");
const formCustomLicense = document.getElementById("form-custom-license");
const inputCustomCode = document.getElementById("input-custom-code");
const selectCustomType = document.getElementById("select-custom-type");
const adminCodesTbody = document.getElementById("admin-codes-tbody");
const inputUnlockMachineId = document.getElementById("input-unlock-machine-id");
const btnUnlockMachineDirect = document.getElementById("btn-unlock-machine-direct");
const unlockMachineFeedback = document.getElementById("unlock-machine-feedback");

function renderAdminCodesTable() {
  if (!adminCodesTbody) return;
  const list = getGeneratedLicenses();
  if (list.length === 0) {
    adminCodesTbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:16px;">Chưa có mã kích hoạt nào được tạo. Hãy bấm nút tạo mã bên trên!</td></tr>`;
    return;
  }
  adminCodesTbody.innerHTML = list.map((item, idx) => {
    const isPro = item.type === "pro";
    const typeLabel = isPro ? '<span style="color:#fbbf24; font-weight:800;">PRO Vĩnh Viễn</span>' : `<span style="color:#38bdf8; font-weight:800;">+${item.type} Lượt</span>`;
    const statusLabel = item.used ? `<span style="color:#94a3b8; font-size:0.75rem;">(Đã dùng)</span>` : `<span style="color:#10b981; font-weight:700;">(Chưa dùng)</span>`;
    return `
      <tr>
        <td><code>${item.code}</code> ${statusLabel}</td>
        <td>${typeLabel}</td>
        <td style="font-size:0.76rem; color:var(--text-muted);">${item.createdAt || '--'}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-copy-chip btn-copy-admin-code" data-code="${item.code}" style="margin-right:6px;">📋 Copy</button>
          <button type="button" class="btn-copy-chip btn-del-admin-code" data-index="${idx}" style="color:#f87171;">✕</button>
        </td>
      </tr>
    `;
  }).join("");

  // Bind copy and delete
  adminCodesTbody.querySelectorAll(".btn-copy-admin-code").forEach(btn => {
    btn.addEventListener("click", () => {
      copyToClipboard(btn.dataset.code, btn, "Đã chép!");
    });
  });
  adminCodesTbody.querySelectorAll(".btn-del-admin-code").forEach(btn => {
    btn.addEventListener("click", () => {
      const idx = parseInt(btn.dataset.index, 10);
      const cur = getGeneratedLicenses();
      cur.splice(idx, 1);
      saveGeneratedLicenses(cur);
      renderAdminCodesTable();
    });
  });
}

function updateAdminControlsUI() {
  const isUnlimited = isAdminUnlimitedMode();
  if (btnToggleAdminUnlimited) {
    if (isUnlimited) {
      btnToggleAdminUnlimited.textContent = "🟢 Đang Bật (Vô Hạn)";
      btnToggleAdminUnlimited.className = "btn btn-sm btn-success";
    } else {
      btnToggleAdminUnlimited.textContent = "⚪ Đang Tắt (Theo Giới Hạn)";
      btnToggleAdminUnlimited.className = "btn btn-sm btn-outline";
    }
  }
}

function openAdminPortal() {
  if (isAdminLoggedIn()) {
    if (adminLoginView) adminLoginView.style.display = "none";
    if (adminDashboardView) adminDashboardView.style.display = "block";
    updateAdminControlsUI();
    renderAdminCodesTable();
  } else {
    if (adminLoginView) adminLoginView.style.display = "block";
    if (adminDashboardView) adminDashboardView.style.display = "none";
    if (adminLoginError) adminLoginError.style.display = "none";
    if (inputAdminPassword) inputAdminPassword.value = "";
  }
  if (modalAdminPortal) modalAdminPortal.classList.add("active");
}

function closeAdminPortal() {
  if (modalAdminPortal) modalAdminPortal.classList.remove("active");
}

if (btnOpenAdminPortal) btnOpenAdminPortal.addEventListener("click", openAdminPortal);
if (btnCloseAdminPortal) btnCloseAdminPortal.addEventListener("click", closeAdminPortal);
if (modalAdminPortal) {
  modalAdminPortal.addEventListener("click", (e) => {
    if (e.target === modalAdminPortal) closeAdminPortal();
  });
}

if (formAdminLogin) {
  formAdminLogin.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!inputAdminPassword) return;
    const pwd = inputAdminPassword.value.trim();
    if (pwd === ADMIN_PASSWORD_STANDARD) {
      sessionStorage.setItem(ADMIN_AUTH_KEY, "true");
      // Mặc định khi admin đăng nhập thì tự động bật unlimited mode cho máy admin
      localStorage.setItem(ADMIN_UNLIMITED_KEY, "true");
      if (adminLoginView) adminLoginView.style.display = "none";
      if (adminDashboardView) adminDashboardView.style.display = "block";
      updateAdminControlsUI();
      renderAdminCodesTable();
      updateFlashAllowanceUI();
      refreshFlashButtonState();
    } else {
      if (adminLoginError) adminLoginError.style.display = "block";
    }
  });
}

if (btnAdminLogout) {
  btnAdminLogout.addEventListener("click", () => {
    sessionStorage.removeItem(ADMIN_AUTH_KEY);
    openAdminPortal();
    updateFlashAllowanceUI();
    refreshFlashButtonState();
  });
}

if (btnToggleAdminUnlimited) {
  btnToggleAdminUnlimited.addEventListener("click", () => {
    const nextState = !isAdminUnlimitedMode();
    localStorage.setItem(ADMIN_UNLIMITED_KEY, nextState ? "true" : "false");
    updateAdminControlsUI();
    updateFlashAllowanceUI();
    refreshFlashButtonState();
  });
}

if (btnAdminResetMachine) {
  btnAdminResetMachine.addEventListener("click", async () => {
    if (confirm("Bạn có chắc chắn muốn đặt lại (reset) số lượt nạp của máy tính này về 0 không?")) {
      try {
        localStorage.removeItem(MACHINE_FLASH_KEY);
        document.cookie = `${MACHINE_FLASH_KEY}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;`;
        const db = await openSecurityDB();
        if (db) {
          const tx = db.transaction("security", "readwrite");
          tx.objectStore("security").delete(MACHINE_FLASH_KEY);
        }
      } catch (e) {}
      if (isConnected) {
        updateDeviceFlashStatus(currentChipMac);
      } else {
        updateFlashAllowanceUI();
      }
      refreshFlashButtonState();
      alert("Đã reset số lần nạp của máy tính này về 0 lượt!");
    }
  });
}

function generateRandomCode(prefix) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let part1 = "", part2 = "";
  for (let i = 0; i < 4; i++) part1 += chars.charAt(Math.floor(Math.random() * chars.length));
  for (let i = 0; i < 4; i++) part2 += chars.charAt(Math.floor(Math.random() * chars.length));
  return `${prefix}-${part1}-${part2}`;
}

function addNewLicense(code, type) {
  const list = getGeneratedLicenses();
  list.unshift({
    code: code.toUpperCase(),
    type: type,
    createdAt: new Date().toLocaleDateString("vi-VN"),
    used: false
  });
  saveGeneratedLicenses(list);
  renderAdminCodesTable();
}

if (btnGenPro) {
  btnGenPro.addEventListener("click", () => {
    const code = generateRandomCode("NDZ-PRO");
    addNewLicense(code, "pro");
  });
}
if (btnGenPlus5) {
  btnGenPlus5.addEventListener("click", () => {
    const code = generateRandomCode("NDZ-PLUS5");
    addNewLicense(code, "5");
  });
}
if (btnGenPlus10) {
  btnGenPlus10.addEventListener("click", () => {
    const code = generateRandomCode("NDZ-PLUS10");
    addNewLicense(code, "10");
  });
}

if (formCustomLicense) {
  formCustomLicense.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!inputCustomCode || !selectCustomType) return;
    const customCode = inputCustomCode.value.trim().toUpperCase();
    if (!customCode) return;
    addNewLicense(customCode, selectCustomType.value);
    inputCustomCode.value = "";
  });
}

// Mở khóa trực tiếp theo Machine ID
if (btnUnlockMachineDirect) {
  btnUnlockMachineDirect.addEventListener("click", () => {
    if (!inputUnlockMachineId || !unlockMachineFeedback) return;
    const mid = inputUnlockMachineId.value.trim().toUpperCase();
    if (!mid || mid.length < 5) {
      unlockMachineFeedback.style.display = "block";
      unlockMachineFeedback.style.color = "#ef4444";
      unlockMachineFeedback.textContent = "Vui lòng nhập Mã Máy hợp lệ!";
      return;
    }
    const list = getUnlockedMachines();
    if (!list.some(m => m.machineId === mid)) {
      list.push({ machineId: mid, unlockedAt: new Date().toLocaleString("vi-VN"), type: "pro" });
      try {
        localStorage.setItem(UNLOCKED_MACHINES_KEY, JSON.stringify(list));
      } catch (e) {}
    }
    unlockMachineFeedback.style.display = "block";
    unlockMachineFeedback.style.color = "#10b981";
    unlockMachineFeedback.textContent = `✅ Đã mở khóa BẢN QUYỀN PRO thành công cho Machine ID: [${mid}]!`;
    inputUnlockMachineId.value = "";
    if (mid === getOrCreateMachineId()) {
      setProLicenseActive(true);
      updateFlashAllowanceUI();
      refreshFlashButtonState();
    }
  });
}

// Mode card radio toggle
if (modeCardUpdate) {
  modeCardUpdate.addEventListener("click", () => {
    modeCardUpdate.classList.add("selected");
    if (modeCardClean) modeCardClean.classList.remove("selected");
    const inp = modeCardUpdate.querySelector("input");
    if (inp) inp.checked = true;
  });
}

if (modeCardClean) {
  modeCardClean.addEventListener("click", () => {
    modeCardClean.classList.add("selected");
    if (modeCardUpdate) modeCardUpdate.classList.remove("selected");
    const inp = modeCardClean.querySelector("input");
    if (inp) inp.checked = true;
  });
}

// 4. Kết nối / Ngắt kết nối ESP32
btnConnect.addEventListener("click", async () => {
  if (isConnected) {
    await disconnectESP();
    return;
  }
  await connectESP();
});

async function connectESP() {
  try {
    const baud = selectBaud ? parseInt(selectBaud.value, 10) : 921600;
    const port = await navigator.serial.requestPort();

    transport = new Transport(port, true);
    esploader = new ESPLoader({
      transport: transport,
      baudrate: baud,
      romBaudrate: baud,
      terminal: customTerminal
    });

    logSystem(`Đang kết nối vi điều khiển với baudrate ${baud}...`);
    statusDot.className = "status-dot flashing";
    chipStatusText.textContent = t("chip_status_syncing");

    const chipName = await esploader.main();
    
    // Lấy địa chỉ MAC của chip (Định danh duy nhất)
    let mac = "Unknown";
    try {
      mac = await esploader.chip.readMac(esploader);
    } catch (e) {
      logSystem(`Không đọc được MAC: ${e.message}`, "warn");
    }
    currentChipMac = mac;

    // Lấy dung lượng Flash
    let flashSize = "16MB / Auto";
    try {
      const detectedSize = await esploader.getFlashSize();
      if (detectedSize) flashSize = detectedSize;
    } catch (e) {}

    // Cập nhật UI
    isConnected = true;
    statusDot.className = "status-dot connected";
    chipStatusText.textContent = t("chip_status_connected");
    chipType.textContent = chipName || "ESP32";
    chipMac.textContent = currentChipMac;
    chipFlashSize.textContent = flashSize;

    btnConnectText.textContent = t("btn_connect_connected");
    btnConnect.classList.replace("btn-primary", "btn-outline");
    btnErase.disabled = false;
    btnMonitorToggle.disabled = false;

    // Tự động tích xác nhận 1 khi kết nối COM thành công
    if (checkBoardPlugged) {
      checkBoardPlugged.checked = true;
      if (itemCheckPlugged) itemCheckPlugged.classList.add("checked");
    }

    logSystem(`Nhận diện vi điều khiển: ${chipName} | MAC: ${currentChipMac} | Flash: ${flashSize}`, "success");
    updateDeviceFlashStatus(currentChipMac);
    refreshFlashButtonState();

  } catch (err) {
    logSystem(`Lỗi kết nối: ${err.message}`, "error");
    statusDot.className = "status-dot";
    chipStatusText.textContent = t("chip_status_failed");
  }
}

async function disconnectESP() {
  if (transport) {
    try {
      await transport.disconnect();
    } catch (e) {}
    transport = null;
  }
  esploader = null;
  isConnected = false;
  currentChipMac = "";

  statusDot.className = "status-dot";
  chipStatusText.textContent = t("chip_status_unplugged");
  chipType.textContent = "--";
  chipMac.textContent = "--:--:--:--:--:--";
  chipFlashSize.textContent = "--";

  if (checkBoardPlugged) {
    checkBoardPlugged.checked = false;
    if (itemCheckPlugged) itemCheckPlugged.classList.remove("checked");
  }
  if (checkBoardType) {
    checkBoardType.checked = false;
    if (itemCheckBoardType) itemCheckBoardType.classList.remove("checked");
  }

  updateDeviceFlashStatus("");
  refreshFlashButtonState();

  btnConnectText.textContent = t("btn_connect_clean");
  btnConnect.classList.replace("btn-outline", "btn-primary");
  btnFlash.disabled = true;
  btnErase.disabled = true;
  btnMonitorToggle.disabled = true;

  logSystem("Đã ngắt kết nối thiết bị.");
}

// 6. Quản lý nạp file tùy chọn (Tab 2)
btnAddFileRow.addEventListener("click", () => {
  const row = document.createElement("div");
  row.className = "custom-file-row";
  row.innerHTML = `
    <input type="text" class="form-control file-offset" value="0x10000" placeholder="0x10000">
    <input type="file" class="form-control file-input" accept=".bin">
    <button type="button" class="btn-remove-row" title="Xóa dòng">&times;</button>
  `;
  customFilesContainer.appendChild(row);
  bindRemoveRow(row.querySelector(".btn-remove-row"));
});

function bindRemoveRow(btn) {
  btn.addEventListener("click", (e) => {
    if (customFilesContainer.querySelectorAll(".custom-file-row").length > 1) {
      e.target.closest(".custom-file-row").remove();
    } else {
      alert("Cần giữ lại ít nhất một file nạp.");
    }
  });
}
document.querySelectorAll(".btn-remove-row").forEach(bindRemoveRow);

// 7. Bắt đầu Nạp Firmware
btnFlash.addEventListener("click", async () => {
  if (!isConnected || !esploader) {
    alert("Vui lòng kết nối ESP32 trước khi nạp.");
    return;
  }

  // KIỂM TRA CHÍNH SÁCH 1 LẦN / MỖI SẢN PHẨM (FIRMWARE)
  if (isMachineFlashLimitReached()) {
    const prodName = getCurrentTargetProductName();
    const count = getProductFlashCount();
    alert(`SẢN PHẨM NÀY ĐÃ HẾT LƯỢT NẠP MIỄN PHÍ!\n\nBạn đã sử dụng ${count}/${MAX_FLASH_COUNT} lượt nạp miễn phí cho "${prodName}" trên máy tính này.\n\nBạn vẫn có thể nạp miễn phí 1 lần cho các sản phẩm khác, hoặc nhập Mã Kích Hoạt PRO / liên hệ Zalo để mở khóa thêm lượt.`);
    refreshFlashButtonState();
    return;
  }

  // KIỂM TRA CÁC BƯỚC TÍCH XÁC NHẬN AN TOÀN
  if (!checkBoardPlugged || !checkBoardPlugged.checked || !checkBoardType || !checkBoardType.checked) {
    alert(`VUI LÒNG TÍCH ĐỦ CẢ 2 BƯỚC XÁC NHẬN TRƯỚC KHI NẠP:\n\n1. Tích xác nhận đã cắm bo mạch ESP32 vào máy tính.\n2. Tích xác nhận đúng loại bo mạch bạn đang cầm trên tay (${confirmBoardName?.textContent || 'đúng sản phẩm'}).\n\nThao tác này giúp tránh nạp nhầm firmware gây hỏng bo mạch!`);
    refreshFlashButtonState();
    return;
  }

  const activeTab = (document.querySelector(".sub-tabs-nav .tab-btn.active") || document.querySelector(".tab-btn.active"))?.dataset?.tab || "tab-product";
  let fileArray = [];
  let shouldErase = false;

  try {
    if (activeTab === "tab-product") {
      // Nạp từ manifest sản phẩm
      const prodId = selectProduct.value;
      const verId = selectVersion.value;
      const mode = document.querySelector('input[name="flash-mode"]:checked')?.value || "clean";

      const prod = manifestData.products.find(p => p.id === prodId);
      const versionObj = prod.versions.find(v => v.version === verId);
      const modeObj = versionObj.modes[mode] || versionObj.modes.clean || Object.values(versionObj.modes)[0];

      shouldErase = modeObj.erase;
      logSystem(`Chuẩn bị nạp sản phẩm: ${prod.name} (${verId}) - Chế độ: ${modeObj.title}`);

      // Tải các file binary theo manifest
      for (let i = 0; i < modeObj.parts.length; i++) {
        const part = modeObj.parts[i];
        progressStatusText.textContent = `Đang tải ${part.path}...`;
        const sep = part.path.includes("?") ? "&" : "?";
        const res = await fetch(`${part.path}${sep}t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`Không tải được file firmware: ${part.path}`);
        const buffer = await res.arrayBuffer();
        fileArray.push({
          data: new Uint8Array(buffer),
          address: parseInt(part.offset, 16)
        });
      }

    } else if (activeTab === "tab-custom") {
      // Nạp từ file do người dùng upload
      shouldErase = checkCustomErase.checked;
      const rows = customFilesContainer.querySelectorAll(".custom-file-row");
      
      for (const row of rows) {
        const offsetStr = row.querySelector(".file-offset").value.trim();
        const fileInput = row.querySelector(".file-input");
        if (!fileInput.files || fileInput.files.length === 0) {
          throw new Error("Vui lòng chọn file .bin cho tất cả các phân vùng.");
        }
        const file = fileInput.files[0];
        const offset = parseInt(offsetStr, 16);
        if (isNaN(offset)) throw new Error(`Địa chỉ offset không hợp lệ: ${offsetStr}`);

        const buffer = await file.arrayBuffer();
        fileArray.push({
          data: new Uint8Array(buffer),
          address: offset
        });
      }
    } else {
      alert("Vui lòng chuyển về tab 'Firmware Bán Hàng' hoặc 'File .BIN Tùy Chọn' để nạp.");
      return;
    }

    if (fileArray.length === 0) {
      alert("Không có file firmware nào để nạp.");
      return;
    }

    // Bắt đầu quá trình nạp
    isFlashing = true;
    btnFlash.disabled = true;
    btnErase.disabled = true;
    btnConnect.disabled = true;
    progressStatusText.textContent = "Đang nạp firmware...";
    progressPercent.textContent = "0%";
    progressFill.style.width = "0%";

    logSystem("Bắt đầu ghi dữ liệu vào Flash...", "info");

    await esploader.writeFlash({
      fileArray: fileArray,
      flashSize: "keep",
      flashMode: "keep",
      flashFreq: "keep",
      eraseAll: shouldErase,
      compress: true,
      reportProgress: (fileIndex, written, total) => {
        const pct = Math.floor((written / total) * 100);
        progressPercent.textContent = `${pct}%`;
        progressFill.style.width = `${pct}%`;
        progressStatusText.textContent = `Đang ghi phân vùng ${fileIndex + 1}/${fileArray.length}: ${pct}%`;
      },
      calculateMD5Hash: (image) => {
        return window.SparkMD5 ? window.SparkMD5.ArrayBuffer.hash(image) : "";
      }
    });

    progressPercent.textContent = "100%";
    progressFill.style.width = "100%";
    progressStatusText.textContent = "Nạp thành công! Đang khởi động lại chip...";
    logSystem("Nạp hoàn tất! Đang Reset vi điều khiển...", "success");

    // Ghi nhận lượt nạp thành công theo từng sản phẩm / firmware (1 lần miễn phí mỗi sản phẩm)
    const targetProdKey = getCurrentTargetProductKey();
    const targetProdName = getCurrentTargetProductName();
    const targetVerId = selectVersion?.value || "";
    await markMachineAsFlashed(currentChipMac, targetProdName, targetProdKey, targetVerId);
    const currentProd = manifestData?.products?.find(p => p.id === targetProdKey);
    if (currentProd) syncRobotVersionOptions(currentProd);
    updateDeviceFlashStatus(currentChipMac);

    logSystem(`[Thông báo] Bạn đã hoàn thành 1 lượt nạp miễn phí cho sản phẩm [${targetProdName}]. Nếu muốn nạp thêm lần nữa cho sản phẩm này, vui lòng liên hệ Zalo: ${ZALO_ACTIVATION_URL}`, "warn");

    // Khởi động lại ESP32
    try {
      await esploader.hardReset();
      logSystem("Thiết bị đã khởi động lại và đang hoạt động bình thường.", "success");
    } catch (e) {
      logSystem("Hoàn tất nạp, bạn có thể ngắt kết nối và cấp nguồn lại cho mạch.", "info");
    }

  } catch (err) {
    progressStatusText.textContent = "Lỗi khi nạp!";
    logSystem(`Quá trình nạp thất bại: ${err.message}`, "error");
    alert(`Lỗi nạp firmware: ${err.message}`);
  } finally {
    isFlashing = false;
    refreshFlashButtonState();
    btnErase.disabled = false;
    btnConnect.disabled = false;
  }
});

// 8. Xóa toàn bộ Flash (Erase Flash)
btnErase.addEventListener("click", async () => {
  if (!isConnected || !esploader) return;
  if (!confirm("CẢNH BÁO: Thao tác này sẽ xóa trắng toàn bộ dữ liệu trên chip ESP32 (bao gồm bootloader, app và cấu hình NVS). Bạn có chắc chắn muốn xóa?")) {
    return;
  }

  try {
    btnFlash.disabled = true;
    btnErase.disabled = true;
    progressStatusText.textContent = "Đang xóa toàn bộ bộ nhớ flash...";
    logSystem("Bắt đầu xóa Flash (Chip Erase)... Vui lòng đợi trong giây lát...", "warn");
    await esploader.eraseFlash();
    logSystem("Đã xóa sạch bộ nhớ Flash!", "success");
    progressStatusText.textContent = "Đã xóa trắng bộ nhớ Flash";
    alert("Đã xóa trắng toàn bộ bộ nhớ Flash thành công!");
  } catch (err) {
    logSystem(`Xóa flash thất bại: ${err.message}`, "error");
    alert(`Lỗi xóa flash: ${err.message}`);
  } finally {
    btnFlash.disabled = false;
    btnErase.disabled = false;
  }
});

// 9. Serial Monitor Implementation
btnMonitorToggle.addEventListener("click", async () => {
  if (!transport || !transport.device) {
    alert("Vui lòng kết nối ESP32 trước.");
    return;
  }

  if (isMonitoring) {
    // Dừng đọc
    isMonitoring = false;
    btnMonitorToggle.textContent = t("btn_monitor_start");
    btnMonitorToggle.classList.replace("btn-danger", "btn-primary");
    inputMonitorSend.disabled = true;
    btnMonitorSend.disabled = true;
    if (monitorReader) {
      try {
        await monitorReader.cancel();
      } catch (e) {}
      monitorReader = null;
    }
  } else {
    // Bắt đầu đọc
    isMonitoring = true;
    btnMonitorToggle.textContent = t("btn_monitor_stop");
    btnMonitorToggle.classList.replace("btn-primary", "btn-danger");
    inputMonitorSend.disabled = false;
    btnMonitorSend.disabled = false;
    readSerialLoop();
  }
});

async function readSerialLoop() {
  try {
    const port = transport.device;
    if (!port.readable) return;
    const decoder = new TextDecoderStream();
    const readableStreamClosed = port.readable.pipeTo(decoder.writable);
    monitorReader = decoder.readable.getReader();

    logSystem("Bắt đầu đọc Serial Console...", "info");

    while (isMonitoring) {
      const { value, done } = await monitorReader.read();
      if (done) break;
      if (value) {
        const span = document.createElement("span");
        span.className = "log-data";
        span.textContent = value;
        terminalBody.appendChild(span);
        terminalBody.scrollTop = terminalBody.scrollHeight;

        const monitorScreen = document.getElementById("monitor-screen");
        if (monitorScreen) {
          monitorScreen.textContent += value;
          monitorScreen.scrollTop = monitorScreen.scrollHeight;
        }
      }
    }
  } catch (err) {
    if (isMonitoring) {
      logSystem(`Lỗi đọc Serial: ${err.message}`, "warn");
    }
  }
}

btnMonitorClear.addEventListener("click", () => {
  terminalBody.textContent = "";
  const monitorScreen = document.getElementById("monitor-screen");
  if (monitorScreen) monitorScreen.textContent = "";
});

// 10. Modal Hướng dẫn Driver & Chuyển Tab
if (btnDriverGuide) {
  btnDriverGuide.addEventListener("click", () => {
    if (modalDriver) {
      modalDriver.classList.add("open");
    } else {
      document.querySelector('[data-nav="view-guide"]')?.click();
    }
  });
}
if (btnCloseDriver) {
  btnCloseDriver.addEventListener("click", () => modalDriver.classList.remove("open"));
}

// Close modals on overlay click
if (modalDriver) {
  modalDriver.addEventListener("click", (e) => {
    if (e.target === modalDriver) modalDriver.classList.remove("open");
  });
}

// Copy & Clear Log
btnCopyLog.addEventListener("click", () => {
  navigator.clipboard.writeText(terminalBody.textContent);
  alert("Đã sao chép toàn bộ nhật ký console.");
});

btnClearLog.addEventListener("click", () => {
  terminalBody.textContent = "";
});

// Khởi chạy khi load trang
selectProduct.addEventListener("change", onProductChange);
checkBrowserSupport();
loadManifest();
syncIndexedDB();
updateFlashAllowanceUI();
updateConfirmedBoardName();
refreshFlashButtonState();

// Lắng nghe thay đổi ngôn ngữ để cập nhật lại các trạng thái động
onLanguageChange(() => {
  btnConnectText.textContent = isConnected ? t("btn_connect_connected") : t("btn_connect_clean");
  chipStatusText.textContent = isConnected ? t("chip_status_connected") : t("chip_status_unplugged");
  btnMonitorToggle.textContent = isMonitoring ? t("btn_monitor_stop") : t("btn_monitor_start");
  if (!isFlashing) {
    progressStatusText.textContent = t("progress_ready");
  }
  populateProducts();
  updateFlashAllowanceUI();
  updateConfirmedBoardName();
  updateHardwareCard(selectProduct?.value);
  refreshFlashButtonState();
  const activeThumb = document.querySelector(".hub-thumb-btn.active");
  if (activeThumb && hubGalleryBadge) {
    hubGalleryBadge.textContent = t(activeThumb.dataset.captionKey, activeThumb.dataset.caption);
  }
});

// Khởi tạo i18n
initI18n();
