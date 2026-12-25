(function () {
  "use strict";

  var DATA_KEY = "jobalert_site_data_v1";
  var AUTH_KEY = "jobalert_admin_creds_v1";
  var SESSION_KEY = "jobalert_admin_logged_in";
  var SUBSCRIBERS_KEY = "jobalert_email_subscribers_v1";
  var GH_KEY = "jobalert_gh_config_v1";

  var hostingerMode = false;
  var backendCheckPromise = null;

  async function apiRequest(action, method, body) {
    var opts = {
      method: method || "GET",
      cache: "no-store",
      credentials: "same-origin"
    };
    if (body !== undefined) {
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    var res = await fetch("/api.php?action=" + encodeURIComponent(action) + "&t=" + Date.now(), opts);
    var json = null;
    try {
      json = await res.json();
    } catch (e) {}
    if (!res.ok || !json || json.ok === false) {
      var msg = (json && json.error) ? json.error : ("Server error (HTTP " + res.status + ")");
      var err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  async function detectBackend() {
    if (window.location.protocol.indexOf("http") !== 0 || !window.fetch) {
      hostingerMode = false;
      return { hostinger: false, loggedIn: false };
    }
    try {
      var ping = await apiRequest("ping", "GET");
      if (ping && ping.backend === "hostinger-php") {
        hostingerMode = true;
        return { hostinger: true, loggedIn: Boolean(ping.loggedIn) };
      }
    } catch (e) {}
    hostingerMode = false;
    return { hostinger: false, loggedIn: false };
  }

  async function syncCatalogFromServer() {
    try {
      var res = await apiRequest("data", "GET");
      var remoteData = res && res.data;
      if (!remoteData || !remoteData.categories) return;
      if (Number(remoteData.updatedAt || 0) >= Number(siteData.updatedAt || 0)) {
        migrateDataUrls(remoteData);
        siteData = remoteData;
        localStorage.setItem(DATA_KEY, JSON.stringify(siteData));
        renderDashboard();
      } else {
        setGhStatus("<strong>Local Draft Pending:</strong> Is browser me kuch naye posts hain jo abhi Hostinger server par sync nahi hue. Upar <strong>Sync All Posts to Hostinger Live</strong> button dabakar unhe live karein.", "error");
      }
    } catch (e) {}
  }

  async function syncSubscribersFromServer() {
    try {
      var res = await apiRequest("subscribers", "GET");
      if (res && Array.isArray(res.subscribers)) {
        saveSubscribers(res.subscribers);
        renderDashboard();
      }
    } catch (e) {}
  }

  var DEFAULT_CREDS = {
    username: "admin",
    passwordHash: ""
  };

  // Fallback hash/sync compare using subtle crypto when available, or deterministic fallback
  async function hashText(text) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      var enc = new TextEncoder().encode(text);
      var buf = await window.crypto.subtle.digest("SHA-256", enc);
      return Array.from(new Uint8Array(buf))
        .map(function (b) { return b.toString(16).padStart(2, "0"); })
        .join("");
    }
    var h = 0;
    for (var i = 0; i < text.length; i++) {
      h = ((h << 5) - h) + text.charCodeAt(i);
      h |= 0;
    }
    return "fb_" + h;
  }

  async function getCreds() {
    var saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
    } catch (e) {}
    if (saved && saved.username && saved.passwordHash) {
      return saved;
    }
    var defaultHash = await hashText("JobAlert@2026");
    return { username: DEFAULT_CREDS.username, passwordHash: defaultHash };
  }

  function cloneDefaultData() {
    var base = window.JOBALERT_DEFAULT_DATA || { trending: [], marquee: [], categories: {} };
    return JSON.parse(JSON.stringify(base));
  }

  function migrateDataUrls(data) {
    if (!data) return data;
    var fixList = function (arr) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function (x) {
        if (!x || !x.href) return;
        if (/^\/?posts\/[^/]+\.html$/i.test(x.href)) {
          x.href = x.href.replace(/^\/?posts\/([^/]+)\.html$/i, "/post/$1");
        } else if (/^post\.html\?job=/i.test(x.href)) {
          x.href = "/post/" + x.href.replace(/^post\.html\?job=/i, "");
        }
      });
    };
    fixList(data.trending);
    fixList(data.marquee);
    Object.keys(data.categories || {}).forEach(function (k) {
      fixList(data.categories[k].items);
    });
    return data;
  }

  function loadData() {
    var localParsed = null;
    try {
      var raw = localStorage.getItem(DATA_KEY);
      if (raw) {
        localParsed = JSON.parse(raw);
      }
    } catch (e) {}

    var def = cloneDefaultData();
    if (localParsed && localParsed.categories) {
      var localTs = Number(localParsed.updatedAt || 0);
      var defTs = Number(def.updatedAt || 0);
      if (defTs > localTs) {
        migrateDataUrls(def);
        localStorage.setItem(DATA_KEY, JSON.stringify(def));
        return def;
      }
      migrateDataUrls(localParsed);
      localStorage.setItem(DATA_KEY, JSON.stringify(localParsed));
      return localParsed;
    }
    localStorage.setItem(DATA_KEY, JSON.stringify(def));
    return def;
  }

  function saveData(data) {
    var prev = Number(data.updatedAt || 0);
    data.updatedAt = Math.max(Date.now(), prev + 1);
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
  }

  // DOM refs
  var loginSection = document.getElementById("login-section");
  var dashboardSection = document.getElementById("dashboard-section");
  var topActions = document.getElementById("top-actions");

  var loginForm = document.getElementById("login-form");
  var loginError = document.getElementById("login-error");
  var loginUser = document.getElementById("login-username");
  var loginPass = document.getElementById("login-password");
  var toggleLoginPass = document.getElementById("toggle-login-pass");

  var logoutBtn = document.getElementById("logout-btn");
  var togglePassPanelBtn = document.getElementById("toggle-pass-panel-btn");
  var passwordPanel = document.getElementById("password-panel");
  var changePassForm = document.getElementById("change-pass-form");
  var passMsg = document.getElementById("pass-msg");

  var postForm = document.getElementById("post-form");
  var formTitleHeader = document.getElementById("form-title-header");
  var postCatSelect = document.getElementById("post-category");
  var postTitleInput = document.getElementById("post-title");
  var postUrlPreview = document.getElementById("post-url-preview");
  var postShortInput = document.getElementById("post-short");
  var postDatesInput = document.getElementById("post-dates");
  var postFeeInput = document.getElementById("post-fee");
  var postVacanciesInput = document.getElementById("post-vacancies");
  var postAgeInput = document.getElementById("post-age");
  var postEligInput = document.getElementById("post-eligibility");
  var postCustomHtmlInput = document.getElementById("post-custom-html");
  var postCustomCssInput = document.getElementById("post-custom-css");
  var previewCodeBtn = document.getElementById("preview-code-btn");
  var closePreviewBtn = document.getElementById("close-preview-btn");
  var codePreviewBox = document.getElementById("code-preview-box");
  var codePreviewFrame = document.getElementById("code-preview-frame");
  var trendingColorGroup = document.getElementById("trending-color-group");
  var trendingColorSelect = document.getElementById("trending-color");
  var marqueeRowGroup = document.getElementById("marquee-row-group");
  var marqueeRowSelect = document.getElementById("marquee-row");
  var editIdInput = document.getElementById("edit-id");
  var editOriginalCatInput = document.getElementById("edit-original-cat");
  var savePostBtn = document.getElementById("save-post-btn");
  var cancelEditBtn = document.getElementById("cancel-edit-btn");
  var formAlert = document.getElementById("form-alert");

  var filterCategory = document.getElementById("filter-category");
  var searchInput = document.getElementById("search-input");
  var postsTbody = document.getElementById("posts-tbody");

  var exportBtn = document.getElementById("export-json-btn");
  var importFileInput = document.getElementById("import-json-input");
  var resetBtn = document.getElementById("reset-default-btn");

  var siteData = loadData();

  function showFormAlert(msg, type) {
    formAlert.textContent = msg;
    formAlert.className = "alert " + (type === "error" ? "alert-error" : "alert-success");
    formAlert.classList.remove("hidden");
    setTimeout(function () {
      formAlert.classList.add("hidden");
    }, 3500);
  }

  function updateCategoryFieldVisibility() {
    var val = postCatSelect.value;
    trendingColorGroup.classList.toggle("hidden", val !== "trending");
    marqueeRowGroup.classList.toggle("hidden", val !== "marquee");
  }

  postCatSelect.addEventListener("change", updateCategoryFieldVisibility);

  toggleLoginPass.addEventListener("click", function () {
    if (loginPass.type === "password") {
      loginPass.type = "text";
      toggleLoginPass.textContent = "Hide";
    } else {
      loginPass.type = "password";
      toggleLoginPass.textContent = "Show";
    }
  });

  function setLoggedInUI(loggedIn) {
    if (loggedIn) {
      loginSection.classList.add("hidden");
      dashboardSection.classList.remove("hidden");
      topActions.classList.remove("hidden");
      renderDashboard();
      if (hostingerMode) {
        syncCatalogFromServer();
        syncSubscribersFromServer();
      } else if (window.location.protocol.indexOf("http") === 0 && window.fetch) {
        fetch("/site-data.json?t=" + Date.now(), { cache: "no-store" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (remoteData) {
            if (!remoteData || !remoteData.categories) return;
            if (Number(remoteData.updatedAt || 0) > Number(siteData.updatedAt || 0)) {
              migrateDataUrls(remoteData);
              siteData = remoteData;
              localStorage.setItem(DATA_KEY, JSON.stringify(siteData));
              renderDashboard();
            }
          })
          .catch(function () {});
      }
    } else {
      loginSection.classList.remove("hidden");
      dashboardSection.classList.add("hidden");
      topActions.classList.add("hidden");
    }
  }

  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    loginError.classList.add("hidden");
    var user = (loginUser.value || "").trim();
    var pass = loginPass.value || "";

    if (backendCheckPromise) {
      try { await backendCheckPromise; } catch (ignore) {}
    }

    if (hostingerMode) {
      try {
        await apiRequest("login", "POST", { username: user, password: pass });
        sessionStorage.setItem(SESSION_KEY, "1");
        loginForm.reset();
        updatePublishPanelUI();
        setLoggedInUI(true);
      } catch (err) {
        loginError.textContent = (err && err.message) ? err.message : "Invalid Username or Password. Please try again.";
        loginError.classList.remove("hidden");
      }
      return;
    }

    var creds = await getCreds();
    var enteredHash = await hashText(pass);

    if (user === creds.username && enteredHash === creds.passwordHash) {
      sessionStorage.setItem(SESSION_KEY, "1");
      loginForm.reset();
      setLoggedInUI(true);
    } else {
      loginError.textContent = "Invalid Username or Password. Please try again.";
      loginError.classList.remove("hidden");
    }
  });

  logoutBtn.addEventListener("click", function () {
    sessionStorage.removeItem(SESSION_KEY);
    if (hostingerMode) {
      apiRequest("logout", "POST", {}).catch(function () {});
    }
    setLoggedInUI(false);
  });

  togglePassPanelBtn.addEventListener("click", function () {
    passwordPanel.classList.toggle("hidden");
  });

  changePassForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    var currentPass = document.getElementById("current-pass").value || "";
    var newUser = (document.getElementById("new-username").value || "").trim();
    var newPass = document.getElementById("new-pass").value || "";
    var confirmPass = document.getElementById("confirm-pass").value || "";

    if (!newUser || newPass.length < 5) {
      passMsg.textContent = "Username required hai aur new password kam se kam 5 characters ka hona chahiye.";
      passMsg.className = "alert alert-error";
      passMsg.classList.remove("hidden");
      return;
    }
    if (newPass !== confirmPass) {
      passMsg.textContent = "New password aur Confirm password match nahi kar rahe.";
      passMsg.className = "alert alert-error";
      passMsg.classList.remove("hidden");
      return;
    }

    if (hostingerMode) {
      try {
        await apiRequest("change_password", "POST", {
          currentPassword: currentPass,
          newUsername: newUser,
          newPassword: newPass
        });
        var newHashServer = await hashText(newPass);
        localStorage.setItem(AUTH_KEY, JSON.stringify({ username: newUser, passwordHash: newHashServer }));
        changePassForm.reset();
        passMsg.textContent = "Server par Admin username & password successfully update ho gaya!";
        passMsg.className = "alert alert-success";
        passMsg.classList.remove("hidden");
      } catch (err) {
        passMsg.textContent = (err && err.message) ? err.message : "Password update failed.";
        passMsg.className = "alert alert-error";
        passMsg.classList.remove("hidden");
      }
      return;
    }

    var creds = await getCreds();
    var currHash = await hashText(currentPass);
    if (currHash !== creds.passwordHash) {
      passMsg.textContent = "Current password galat hai.";
      passMsg.className = "alert alert-error";
      passMsg.classList.remove("hidden");
      return;
    }

    var newHash = await hashText(newPass);
    localStorage.setItem(AUTH_KEY, JSON.stringify({ username: newUser, passwordHash: newHash }));
    changePassForm.reset();
    passMsg.textContent = "Login username & password successfully update ho gaya!";
    passMsg.className = "alert alert-success";
    passMsg.classList.remove("hidden");
  });

  function extractHtmlAndCss(rawHtml, rawCss) {
    var htmlStr = (rawHtml || "").replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "");
    var cssStr = (rawCss || "").replace(/<\/?style[^>]*>/gi, "").trim();

    var inlineStyles = [];
    htmlStr = htmlStr.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, function (_m, inner) {
      if (inner && inner.trim()) inlineStyles.push(inner.trim());
      return "";
    });

    var bodyMatch = htmlStr.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) {
      htmlStr = bodyMatch[1];
    }

    var combinedCss = inlineStyles.concat(cssStr ? [cssStr] : []).join("\n");
    return { html: htmlStr.trim(), css: combinedCss.trim() };
  }

  function renderCodePreview() {
    var parsed = extractHtmlAndCss(postCustomHtmlInput.value, postCustomCssInput.value);
    if (!parsed.html && !parsed.css) {
      showFormAlert("Preview dekhne ke liye pehle Custom HTML ya CSS code paste karein.", "error");
      return;
    }
    var titleText = (postTitleInput.value || "Job Preview").replace(/</g, "&lt;");
    var doc = "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><style>" +
      "body{font-family:Arial,Helvetica,sans-serif;margin:14px;color:#212121;line-height:1.45;}" +
      "table{max-width:100%;border-collapse:collapse;}" +
      "</style><style>" + parsed.css + "</style></head><body>" +
      (parsed.html || ("<h3>" + titleText + "</h3><p>CSS applied successfully.</p>")) +
      "</body></html>";
    codePreviewFrame.srcdoc = doc;
    codePreviewBox.classList.remove("hidden");
  }

  previewCodeBtn.addEventListener("click", renderCodePreview);
  closePreviewBtn.addEventListener("click", function () {
    codePreviewBox.classList.add("hidden");
  });

  function slugifyTitle(text) {
    return String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "post";
  }

  function makeUniqueSlug(title, excludeId) {
    var base = slugifyTitle(title);
    var used = new Set();
    getFlatItems().forEach(function (entry) {
      if (excludeId && entry.item.id === excludeId) return;
      var s = entry.item.slug || slugifyTitle(entry.item.title || entry.item.id);
      used.add(s);
    });
    var candidate = base;
    var counter = 2;
    while (used.has(candidate)) {
      candidate = base + "-" + counter;
      counter++;
    }
    return candidate;
  }

  function makeCleanPostHref(slug) {
    var s = encodeURIComponent(slug || "post");
    if (window.location.protocol.indexOf("http") === 0) {
      return "/post/" + s;
    }
    return "post.html?job=" + s;
  }

  function updateUrlPreview() {
    if (!postUrlPreview) return;
    var val = (postTitleInput.value || "").trim();
    var slug = val ? makeUniqueSlug(val, editIdInput.value || "") : "your-job-title";
    postUrlPreview.innerHTML = "Post URL: <code>/post/" + slug + "</code>";
  }

  postTitleInput.addEventListener("input", updateUrlPreview);

  function resetPostForm() {
    postForm.reset();
    editIdInput.value = "";
    editOriginalCatInput.value = "";
    formTitleHeader.textContent = "Add New Job / Notification";
    savePostBtn.textContent = "Add Post to Website";
    cancelEditBtn.classList.add("hidden");
    codePreviewBox.classList.add("hidden");
    updateCategoryFieldVisibility();
    updateUrlPreview();
  }

  cancelEditBtn.addEventListener("click", resetPostForm);

  function getFlatItems() {
    var list = [];
    if (Array.isArray(siteData.trending)) {
      siteData.trending.forEach(function (item, idx) {
        list.push({ catKey: "trending", catLabel: "Trending 8-Box", index: idx, item: item });
      });
    }
    if (Array.isArray(siteData.marquee)) {
      siteData.marquee.forEach(function (item, idx) {
        list.push({ catKey: "marquee", catLabel: "Marquee Row " + (item.row || 1), index: idx, item: item });
      });
    }
    Object.keys(siteData.categories || {}).forEach(function (catKey) {
      var catObj = siteData.categories[catKey];
      (catObj.items || []).forEach(function (item, idx) {
        list.push({ catKey: catKey, catLabel: catObj.label || catKey, index: idx, item: item });
      });
    });
    return list;
  }

  function updateStats() {
    var catTotal = 0;
    Object.keys(siteData.categories || {}).forEach(function (k) {
      catTotal += (siteData.categories[k].items || []).length;
    });
    document.getElementById("stat-total-posts").textContent = catTotal;
    document.getElementById("stat-latest-jobs").textContent = ((siteData.categories.latestjob || {}).items || []).length;
    document.getElementById("stat-results").textContent = ((siteData.categories.result || {}).items || []).length;
    document.getElementById("stat-admitcards").textContent = ((siteData.categories.admitcard || {}).items || []).length;
    document.getElementById("stat-subscribers").textContent = loadSubscribers().length;
  }

  function loadSubscribers() {
    try {
      var raw = localStorage.getItem(SUBSCRIBERS_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveSubscribers(list) {
    localStorage.setItem(SUBSCRIBERS_KEY, JSON.stringify(list));
  }

  function renderSubscribers() {
    var tbody = document.getElementById("subs-tbody");
    var subSearch = document.getElementById("sub-search-input");
    if (!tbody) return;
    var q = ((subSearch && subSearch.value) || "").trim().toLowerCase();
    var list = loadSubscribers().filter(function (s) {
      if (!q) return true;
      return (s.email || "").toLowerCase().includes(q) || (s.page || "").toLowerCase().includes(q);
    });

    tbody.innerHTML = "";
    if (list.length === 0) {
      var trE = document.createElement("tr");
      var tdE = document.createElement("td");
      tdE.colSpan = 5;
      tdE.style.textAlign = "center";
      tdE.textContent = "Abhi koi Gmail ID subscribe nahi hua hai.";
      trE.appendChild(tdE);
      tbody.appendChild(trE);
      return;
    }

    list.forEach(function (sub, idx) {
      var tr = document.createElement("tr");

      var tdNum = document.createElement("td");
      tdNum.textContent = String(idx + 1);
      tr.appendChild(tdNum);

      var tdEmail = document.createElement("td");
      tdEmail.style.fontWeight = "600";
      tdEmail.textContent = sub.email || "";
      tr.appendChild(tdEmail);

      var tdPage = document.createElement("td");
      tdPage.textContent = sub.page || "/";
      tr.appendChild(tdPage);

      var tdDate = document.createElement("td");
      tdDate.textContent = sub.date || "";
      tr.appendChild(tdDate);

      var tdAct = document.createElement("td");
      var rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "btn btn-danger btn-sm";
      rmBtn.textContent = "Remove";
      rmBtn.addEventListener("click", async function () {
        if (!confirm('Remove "' + sub.email + '"?')) return;
        if (hostingerMode) {
          try {
            var res = await apiRequest("delete_subscriber", "POST", { id: sub.id });
            saveSubscribers(Array.isArray(res.subscribers) ? res.subscribers : loadSubscribers().filter(function (x) { return x.id !== sub.id; }));
            renderDashboard();
          } catch (err) {
            alert("Subscriber delete failed: " + (err && err.message ? err.message : err));
          }
          return;
        }
        var all = loadSubscribers().filter(function (x) { return x.id !== sub.id; });
        saveSubscribers(all);
        renderDashboard();
      });
      tdAct.appendChild(rmBtn);
      tr.appendChild(tdAct);

      tbody.appendChild(tr);
    });
  }

  function getTargetArray(catKey) {
    if (catKey === "trending") return siteData.trending;
    if (catKey === "marquee") return siteData.marquee;
    if (siteData.categories[catKey]) return siteData.categories[catKey].items;
    return null;
  }

  function renderTable() {
    var filterCat = filterCategory.value;
    var q = (searchInput.value || "").trim().toLowerCase();
    var all = getFlatItems().filter(function (entry) {
      if (filterCat !== "all" && entry.catKey !== filterCat) return false;
      if (q && !(entry.item.title || "").toLowerCase().includes(q)) return false;
      return true;
    });

    postsTbody.innerHTML = "";
    if (all.length === 0) {
      var trEmpty = document.createElement("tr");
      var tdEmpty = document.createElement("td");
      tdEmpty.colSpan = 3;
      tdEmpty.textContent = "Koi post nahi mila.";
      tdEmpty.style.textAlign = "center";
      postsTbody.appendChild(trEmpty).appendChild(tdEmpty);
      return;
    }

    all.forEach(function (entry) {
      var tr = document.createElement("tr");

      // Title cell
      var tdTitle = document.createElement("td");
      tdTitle.textContent = entry.item.title || "";
      if (entry.item.isCustom) {
        var bCustom = document.createElement("span");
        bCustom.className = "badge badge-custom";
        bCustom.textContent = "New";
        tdTitle.appendChild(bCustom);
      } else if (entry.item.isEdited) {
        var bEdit = document.createElement("span");
        bEdit.className = "badge badge-custom";
        bEdit.textContent = "Updated";
        tdTitle.appendChild(bEdit);
      }
      if (entry.item.customHtml || entry.item.customCss) {
        var bCode = document.createElement("span");
        bCode.className = "badge badge-code";
        bCode.textContent = "HTML+CSS";
        tdTitle.appendChild(bCode);
      }
      tr.appendChild(tdTitle);

      // Category cell
      var tdCat = document.createElement("td");
      var badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = entry.catLabel;
      tdCat.appendChild(badge);
      tr.appendChild(tdCat);

      // Actions cell
      var tdAct = document.createElement("td");
      var wrap = document.createElement("div");
      wrap.className = "row-actions";

      var upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn btn-outline btn-sm";
      upBtn.textContent = "\u2191";
      upBtn.title = "Move Up";
      upBtn.addEventListener("click", function () {
        moveItem(entry.catKey, entry.index, -1);
      });

      var downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "btn btn-outline btn-sm";
      downBtn.textContent = "\u2193";
      downBtn.title = "Move Down";
      downBtn.addEventListener("click", function () {
        moveItem(entry.catKey, entry.index, 1);
      });

      var editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-gold btn-sm";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", function () {
        startEdit(entry.catKey, entry.item);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", function () {
        removeItem(entry.catKey, entry.item.id, entry.item.title);
      });

      var openBtn = document.createElement("a");
      openBtn.className = "btn btn-outline btn-sm";
      openBtn.textContent = "View";
      var itemSlug = entry.item.slug || slugifyTitle(entry.item.title || entry.item.id);
      openBtn.href = (entry.item.isCustom || entry.item.isEdited || entry.item.customHtml || entry.item.customCss)
        ? makeCleanPostHref(itemSlug)
        : (entry.item.href || makeCleanPostHref(itemSlug));

      wrap.appendChild(upBtn);
      wrap.appendChild(downBtn);
      wrap.appendChild(openBtn);
      wrap.appendChild(editBtn);
      wrap.appendChild(delBtn);
      tdAct.appendChild(wrap);
      tr.appendChild(tdAct);

      postsTbody.appendChild(tr);
    });
  }

  function renderDashboard() {
    updateStats();
    renderTable();
    renderSubscribers();
  }

  function moveItem(catKey, index, dir) {
    var arr = getTargetArray(catKey);
    if (!arr) return;
    var next = index + dir;
    if (next < 0 || next >= arr.length) return;
    var tmp = arr[index];
    arr[index] = arr[next];
    arr[next] = tmp;
    saveData(siteData);
    renderDashboard();
    autoPublishIfEnabled("Reorder " + catKey);
  }

  function startEdit(catKey, item) {
    editIdInput.value = item.id;
    editOriginalCatInput.value = catKey;
    postCatSelect.value = catKey;
    updateCategoryFieldVisibility();

    postTitleInput.value = item.title || "";
    postShortInput.value = item.shortInfo || "";
    postDatesInput.value = item.importantDates || "";
    postFeeInput.value = item.applicationFee || "";
    postVacanciesInput.value = item.vacancies || "";
    postAgeInput.value = item.ageLimit || "";
    postEligInput.value = item.eligibility || "";
    postCustomHtmlInput.value = item.customHtml || "";
    postCustomCssInput.value = item.customCss || "";

    if (catKey === "trending") {
      trendingColorSelect.value = item.colorClass || "bg-royal";
    }
    if (catKey === "marquee") {
      marqueeRowSelect.value = String(item.row || 1);
    }

    formTitleHeader.textContent = "Update / Edit Post";
    savePostBtn.textContent = "Save Changes";
    cancelEditBtn.classList.remove("hidden");
    updateUrlPreview();
    postTitleInput.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function removeItem(catKey, id, title) {
    if (!confirm('Kya aap "' + title + '" ko remove karna chahte hain?')) return;
    var arr = getTargetArray(catKey);
    if (!arr) return;
    var idx = arr.findIndex(function (x) { return x.id === id; });
    if (idx !== -1) {
      var removedItem = arr[idx];
      arr.splice(idx, 1);
      saveData(siteData);
      if (editIdInput.value === id) resetPostForm();
      renderDashboard();
      showFormAlert("Post removed successfully!", "success");
      autoPublishIfEnabled("Remove " + (removedItem.slug || id), null, removedItem && removedItem.isCustom ? removedItem.slug : null);
    }
  }

  postForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var targetCat = postCatSelect.value;
    var title = (postTitleInput.value || "").trim();
    if (!title) {
      showFormAlert("Please enter Post Title.", "error");
      return;
    }

    var editingId = editIdInput.value;
    var origCat = editOriginalCatInput.value;
    var postSlug = makeUniqueSlug(title, editingId || "");

    var payload = {
      id: editingId || ("custom-" + Date.now()),
      slug: postSlug,
      title: title,
      shortInfo: (postShortInput.value || "").trim(),
      importantDates: (postDatesInput.value || "").trim(),
      applicationFee: (postFeeInput.value || "").trim(),
      vacancies: (postVacanciesInput.value || "").trim(),
      ageLimit: (postAgeInput.value || "").trim(),
      eligibility: (postEligInput.value || "").trim(),
      customHtml: postCustomHtmlInput.value || "",
      customCss: postCustomCssInput.value || ""
    };

    if (targetCat === "trending") {
      payload.colorClass = trendingColorSelect.value;
    } else if (targetCat === "marquee") {
      payload.row = Number(marqueeRowSelect.value) || 1;
    }

    if (editingId && origCat) {
      var origArr = getTargetArray(origCat);
      var existingIdx = origArr ? origArr.findIndex(function (x) { return x.id === editingId; }) : -1;
      var existingObj = existingIdx !== -1 ? origArr[existingIdx] : null;
      payload.href = makeCleanPostHref(postSlug);
      payload.isCustom = existingObj ? Boolean(existingObj.isCustom) : false;
      payload.isEdited = true;

      if (origCat === targetCat && existingIdx !== -1) {
        origArr[existingIdx] = payload;
      } else {
        if (existingIdx !== -1) origArr.splice(existingIdx, 1);
        var newArr = getTargetArray(targetCat);
        if (newArr) newArr.unshift(payload);
      }
      saveData(siteData);
      resetPostForm();
      renderDashboard();
      showFormAlert("Post updated! URL: /post/" + postSlug, "success");
      autoPublishIfEnabled("Update " + postSlug, { catKey: targetCat, item: payload });
    } else {
      payload.isCustom = true;
      payload.href = makeCleanPostHref(postSlug);
      var destArr = getTargetArray(targetCat);
      if (destArr) {
        destArr.unshift(payload);
        saveData(siteData);
        resetPostForm();
        renderDashboard();
        showFormAlert("New post added! URL: /post/" + postSlug, "success");
        autoPublishIfEnabled("Add " + postSlug, { catKey: targetCat, item: payload });
      }
    }
  });

  filterCategory.addEventListener("change", renderTable);
  searchInput.addEventListener("input", renderTable);

  var subSearchInput = document.getElementById("sub-search-input");
  var refreshSubsBtn = document.getElementById("refresh-subs-btn");
  var exportSubsCsvBtn = document.getElementById("export-subs-csv-btn");
  var clearSubsBtn = document.getElementById("clear-subs-btn");

  if (subSearchInput) subSearchInput.addEventListener("input", renderSubscribers);
  if (refreshSubsBtn) {
    refreshSubsBtn.addEventListener("click", function () {
      if (hostingerMode) {
        syncSubscribersFromServer();
      } else {
        renderDashboard();
      }
    });
  }
  if (clearSubsBtn) {
    clearSubsBtn.addEventListener("click", async function () {
      if (!confirm("Kya aap saare Gmail subscribers ko clear karna chahte hain?")) return;
      if (hostingerMode) {
        try {
          await apiRequest("clear_subscribers", "POST", {});
        } catch (err) {
          alert("Clear subscribers failed: " + (err && err.message ? err.message : err));
          return;
        }
      }
      saveSubscribers([]);
      renderDashboard();
    });
  }
  if (exportSubsCsvBtn) {
    exportSubsCsvBtn.addEventListener("click", function () {
      var list = loadSubscribers();
      var rows = [["Gmail ID", "Page", "Date & Time"]].concat(list.map(function (s) {
        return [s.email || "", s.page || "", s.date || ""];
      }));
      var csv = rows.map(function (r) {
        return r.map(function (cell) {
          return '"' + String(cell).replace(/"/g, '""') + '"';
        }).join(",");
      }).join("\r\n");
      var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "jobalert-gmail-subscribers.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }

  exportBtn.addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(siteData, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "jobalert-backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  importFileInput.addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(reader.result);
        if (!parsed || !parsed.categories) throw new Error("Invalid format");
        siteData = parsed;
        saveData(siteData);
        renderDashboard();
        showFormAlert("Backup JSON successfully imported!", "success");
        if (hostingerMode) {
          publishAllToHostinger();
        }
      } catch (err) {
        showFormAlert("Invalid backup JSON file.", "error");
      }
      importFileInput.value = "";
    };
    reader.readAsText(file);
  });

  resetBtn.addEventListener("click", async function () {
    if (!confirm("Kya aap saare custom edits hata kar default Job Alert data restore karna chahte hain?")) return;
    siteData = cloneDefaultData();
    saveData(siteData);
    resetPostForm();
    renderDashboard();
    if (hostingerMode) {
      try {
        await apiRequest("save_catalog", "POST", { siteData: siteData });
        showFormAlert("Default data restored & synced to Hostinger!", "success");
        setGhStatus("<strong>Synced Live to Hostinger!</strong> Default data restore ho chuka hai.", "success");
      } catch (err) {
        showFormAlert("Default restored locally, Hostinger sync failed: " + (err && err.message ? err.message : err), "error");
      }
      return;
    }
    showFormAlert("Default data restored.", "success");
  });

  // =========================================================
  // GITHUB LIVE PUBLISH & QUICK TOP-BOX / MARQUEE CONTROLS
  // =========================================================
  var ghForm = document.getElementById("gh-config-form");
  var ghRepoInput = document.getElementById("gh-repo");
  var ghBranchInput = document.getElementById("gh-branch");
  var ghTokenInput = document.getElementById("gh-token");
  var ghAutoCheck = document.getElementById("gh-auto-publish");
  var ghClearTokenBtn = document.getElementById("gh-clear-token-btn");
  var publishNowBtn = document.getElementById("publish-now-btn");
  var ghStatusBox = document.getElementById("gh-status");

  function getGhConfig() {
    try {
      var cfg = JSON.parse(localStorage.getItem(GH_KEY) || "null");
      if (cfg && cfg.repo) return cfg;
    } catch (e) {}
    return { repo: "sandeepsah70/sarkari-", branch: "main", token: "", autoPublish: true };
  }

  function saveGhConfig(cfg) {
    localStorage.setItem(GH_KEY, JSON.stringify(cfg));
  }

  function setGhStatus(htmlMsg, kind) {
    if (!ghStatusBox) return;
    ghStatusBox.innerHTML = htmlMsg;
    ghStatusBox.className = "alert " + (kind === "error" ? "alert-error" : kind === "success" ? "alert-success" : "alert-info");
  }

  function initGhControls() {
    var cfg = getGhConfig();
    if (ghRepoInput) ghRepoInput.value = cfg.repo || "sandeepsah70/sarkari-";
    if (ghBranchInput) ghBranchInput.value = cfg.branch || "main";
    if (ghTokenInput) ghTokenInput.value = cfg.token || "";
    if (ghAutoCheck) ghAutoCheck.checked = cfg.autoPublish !== false;
    if (cfg.token) {
      setGhStatus("<strong>GitHub Connected:</strong> Auto-Publish ON hai. Jo bhi post aap add/edit/remove karenge woh Phone aur sabhi devices par ~30–60 sec me live ho jayega!", "success");
    } else {
      setGhStatus("<strong>PHONE SYNC OFF (Token Missing):</strong> Abhi naye posts sirf isi PC me save ho rahe hain, Phone par nahi dikhenge! Phone par live dikhane ke liye neeche <strong>GitHub Personal Access Token</strong> paste karke <strong>Save GitHub Settings</strong> par click karein.", "error");
    }
  }

  function toBase64Utf8(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = "";
    for (var i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function escapeHtmlText(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildStaticPostHtml(catKey, item) {
    var catLabel = (siteData.categories[catKey] && siteData.categories[catKey].label) ||
      (catKey === "trending" ? "Trending Job" : catKey === "marquee" ? "Announcement" : "Latest Job");
    var catPage = (siteData.categories[catKey] && "https://www.job-alert.info/" + (siteData.categories[catKey].page || (catKey + ".html")).replace(/^\//, "")) || "https://www.job-alert.info/";
    var postSlugVal = item.slug || slugifyTitle(item.title || item.id || "post");
    var postFullUrl = "https://www.job-alert.info/post/" + postSlugVal;
    var titleEsc = escapeHtmlText(item.title || "Job Post");
    var catEsc = escapeHtmlText(catLabel);

    var parsed = extractHtmlAndCss(item.customHtml || "", item.customCss || "");
    var customStyleTag = parsed.css ? ("\n  <style>\n" + parsed.css + "\n  </style>") : "";

    var bodyInner = "";
    if (parsed.html) {
      bodyInner = (item.shortInfo && item.shortInfo.trim()
        ? "<p><strong>Short Information :</strong> " + escapeHtmlText(item.shortInfo) + "</p>\n"
        : "") +
        '<div class="custom-html-render">\n' + parsed.html + "\n</div>";
    } else {
      var datesLis = (item.importantDates || "Notification Released: 2026\nApplication Status: Active")
        .split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean)
        .map(function (s) { return "<li>" + escapeHtmlText(s) + "</li>"; }).join("");
      var feeLis = (item.applicationFee || "General / OBC / EWS: As per Official Notice\nSC / ST / Female: As per Govt. Rules")
        .split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean)
        .map(function (s) { return "<li>" + escapeHtmlText(s) + "</li>"; }).join("");
      var shortDesc = item.shortInfo && item.shortInfo.trim()
        ? escapeHtmlText(item.shortInfo)
        : ("Candidates looking for " + titleEsc + " can check the complete summary below on job-alert.info.");

      bodyInner =
        '<p><strong>Short Information :</strong> ' + shortDesc + '</p>' +
        '<table class="post-summary-table"><thead><tr><th colspan="2">Job Alert &ndash; One-Page Summary</th></tr></thead><tbody>' +
        '<tr><td style="width:50%;"><span class="subhead-green">Important Dates</span><ul>' + datesLis + '</ul></td>' +
        '<td style="width:50%;"><span class="subhead-pink">Application Fee</span><ul>' + feeLis + '</ul></td></tr>' +
        '<tr><td colspan="2"><span class="subhead-green">Vacancy, Age Limit &amp; Eligibility Details</span><ul>' +
        '<li><strong>Total Vacancies:</strong> ' + escapeHtmlText(item.vacancies || "Various Posts") + '</li>' +
        '<li><strong>Age Limit:</strong> ' + escapeHtmlText(item.ageLimit || "As per Official Notification") + '</li>' +
        '<li><strong>Eligibility:</strong> ' + escapeHtmlText(item.eligibility || "As per Official Notification") + '</li>' +
        '</ul></td></tr></tbody></table>';
    }

    var rawTitle = String(item.title || "Job Post").trim();
    var cleanTitle = rawTitle.length <= 58 ? rawTitle : (rawTitle.slice(0, 55).trim() + "...");
    var metaDescText = (item.shortInfo && item.shortInfo.trim())
      ? item.shortInfo.trim().slice(0, 158)
      : ("Check " + rawTitle + " dates, application fee, age limit, eligibility, and official portal details.");
    var metaDescEsc = escapeHtmlText(metaDescText);
    var nowIso = new Date().toISOString();
    var schemaDesc = metaDescText;
    var breadcrumbItems = [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://www.job-alert.info/" }
    ];
    if (catPage !== "https://www.job-alert.info/") {
      breadcrumbItems.push({ "@type": "ListItem", "position": 2, "name": catLabel, "item": catPage });
      breadcrumbItems.push({ "@type": "ListItem", "position": 3, "name": rawTitle, "item": postFullUrl });
    } else {
      breadcrumbItems.push({ "@type": "ListItem", "position": 2, "name": rawTitle, "item": postFullUrl });
    }
    var schemaObj = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Article",
          "@id": postFullUrl + "#article",
          "headline": rawTitle,
          "description": schemaDesc,
          "url": postFullUrl,
          "image": "https://www.job-alert.info/assets/og-default.png",
          "datePublished": item.datePublished || nowIso,
          "dateModified": item.dateModified || nowIso,
          "mainEntityOfPage": { "@type": "WebPage", "@id": postFullUrl },
          "articleSection": catLabel,
          "inLanguage": "en-US",
          "author": { "@id": "https://www.job-alert.info/#organization" },
          "publisher": {
            "@type": "Organization",
            "@id": "https://www.job-alert.info/#organization",
            "name": "JOB ALERT",
            "url": "https://www.job-alert.info/",
            "logo": { "@type": "ImageObject", "url": "https://www.job-alert.info/assets/logo-512.png" }
          }
        },
        {
          "@type": "BreadcrumbList",
          "@id": postFullUrl + "#breadcrumb",
          "itemListElement": breadcrumbItems
        }
      ]
    };
    var schemaScriptTag = '  <script type="application/ld+json">\n  ' + JSON.stringify(schemaObj).replace(/<\//g, '<\\/') + '\n  </script>\n';

    return '<!DOCTYPE html>\n<html lang="en-US">\n<head>\n' +
      '  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
      '  <title>' + escapeHtmlText(cleanTitle) + '</title>\n' +
      '  <meta name="description" content="' + metaDescEsc + '">\n' +
      '  <link rel="canonical" href="' + escapeHtmlText(postFullUrl) + '">\n' +
      '  <meta property="og:type" content="article">\n' +
      '  <meta property="og:site_name" content="Job Alert">\n' +
      '  <meta property="og:title" content="' + titleEsc + '">\n' +
      '  <meta property="og:description" content="' + metaDescEsc + '">\n' +
      '  <meta property="og:url" content="' + escapeHtmlText(postFullUrl) + '">\n' +
      '  <meta property="og:image" content="https://www.job-alert.info/assets/og-default.png">\n' +
      '  <meta name="twitter:card" content="summary_large_image">\n' +
      '  <meta name="twitter:title" content="' + titleEsc + '">\n' +
      '  <meta name="twitter:description" content="' + metaDescEsc + '">\n' +
      '  <meta name="twitter:image" content="https://www.job-alert.info/assets/og-default.png">\n' +
      schemaScriptTag +
      '  <link rel="icon" type="image/png" href="/assets/logo-512.png">\n' +
      '  <link rel="icon" type="image/svg+xml" href="/favicon.svg">\n' +
      '  <link rel="stylesheet" href="/style.css?v=11">' + customStyleTag + '\n' +
      '  <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-TKJ8ZKQ4"></script>\n' +
      '  <script>\n' +
      '    window.dataLayer = window.dataLayer || [];\n' +
      '    function gtag(){dataLayer.push(arguments);}\n' +
      '    gtag(\'js\', new Date());\n' +
      '  </script>\n</head>\n<body>\n' +
      '  <a class="skip-link" href="#content">Skip to content</a>\n' +
      '  <header class="site-header" id="masthead"><div class="inside-header"><div class="site-branding">' +
      '<p class="main-title"><a href="https://www.job-alert.info/" rel="home">JOB ALERT</a></p><p class="site-description">job-alert.info</p>' +
      '</div></div></header>\n' +
      '  <nav class="main-navigation" id="site-navigation" aria-label="Primary Navigation"><button type="button" class="menu-toggle-label menu-toggle-btn" aria-expanded="false" aria-controls="main-nav-list">Menu</button><div class="inside-navigation"><div class="main-nav"><ul id="main-nav-list">' +
      '<li><a href="https://www.job-alert.info/">Home</a></li><li><a href="https://www.job-alert.info/latestjob.html">Latest job</a></li><li><a href="https://www.job-alert.info/admitcard.html">Admit Card</a></li>' +
      '<li><a href="https://www.job-alert.info/result.html">Results</a></li><li><a href="https://www.job-alert.info/admission.html">Admission</a></li><li><a href="https://www.job-alert.info/up-scholarship.html">UP Scholarship</a></li>' +
      '<li><a href="https://www.job-alert.info/syllabus.html">Syllabus</a></li><li class="has-children"><a href="#more" aria-expanded="false">More <span class="dropdown-arrow" aria-hidden="true">&#9660;</span></a>' +
      '<ul class="sub-menu"><li><a href="https://www.job-alert.info/about.html">About Us</a></li><li><a href="https://www.job-alert.info/terms.html">Terms And Conditions</a></li>' +
      '<li><a href="https://www.job-alert.info/contact.html">Contact Us</a></li></ul></li></ul></div></div></nav>\n' +
      '  <main class="site-content" id="content">\n' +
      '    <div class="breadcrumb"><a href="https://www.job-alert.info/">Home</a> &raquo; <a href="' + catPage + '">' + catEsc + '</a> &raquo; ' + titleEsc + '</div>\n' +
      '    <article class="post-detail-box">\n' +
      '      <h1 class="post-detail-title">' + titleEsc + '</h1>\n' +
      '      <p class="post-meta-row">Post Category: ' + catEsc + ' | Source Portal: job-alert.info</p>\n' +
      '      ' + bodyInner + '\n' +
      '      <div class="card-footer-btn"><a class="view-more-btn" href="' + catPage + '">&larr; Back to ' + catEsc + '</a><a class="view-more-btn" href="https://www.job-alert.info/">Home</a></div>\n' +
      '    </article>\n  </main>\n' +
      '  <footer class="site-footer-dark"><div class="footer-bottom">&copy; 2027 <a href="https://www.job-alert.info/">job-alert.info</a> | Independent Job &amp; Exam Updates Portal.</div></footer>\n' +
      '  <script src="/nav-a11y.js?v=10" defer></script>\n</body>\n</html>\n';
  }

  async function ghGetSha(repo, branch, filePath, token) {
    var url = "https://api.github.com/repos/" + repo + "/contents/" + filePath + "?ref=" + encodeURIComponent(branch);
    var res = await fetch(url, {
      headers: { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json" }
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("GitHub read failed (" + res.status + ") for " + filePath);
    var json = await res.json();
    return json.sha || null;
  }

  async function ghPutFile(repo, branch, filePath, contentStr, message, token) {
    var sha = await ghGetSha(repo, branch, filePath, token);
    var url = "https://api.github.com/repos/" + repo + "/contents/" + filePath;
    var body = {
      message: message,
      content: toBase64Utf8(contentStr),
      branch: branch
    };
    if (sha) body.sha = sha;
    var res = await fetch(url, {
      method: "PUT",
      headers: {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      var errTxt = await res.text();
      throw new Error("GitHub publish failed (" + res.status + "): " + errTxt);
    }
  }

  async function ghDeleteFile(repo, branch, filePath, message, token) {
    var sha = await ghGetSha(repo, branch, filePath, token);
    if (!sha) return;
    var url = "https://api.github.com/repos/" + repo + "/contents/" + filePath;
    await fetch(url, {
      method: "DELETE",
      headers: {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ message: message, sha: sha, branch: branch })
    });
  }

  async function publishToGitHub(commitMsg, postPayload, slugToDelete) {
    var cfg = getGhConfig();
    if (!cfg.token) {
      setGhStatus("<strong>Saved Locally Only:</strong> Phone par live dikhane ke liye upar apna GitHub Token daal kar Save karein.", "error");
      return;
    }
    setGhStatus("Publishing to GitHub... Please wait 2–4 seconds.", "info");
    try {
      if (postPayload && postPayload.item) {
        var slug = postPayload.item.slug || slugifyTitle(postPayload.item.title || postPayload.item.id);
        var htmlDoc = buildStaticPostHtml(postPayload.catKey, postPayload.item);
        await ghPutFile(cfg.repo, cfg.branch, "post/" + slug + ".html", htmlDoc, commitMsg, cfg.token);
      } else if (slugToDelete) {
        await ghDeleteFile(cfg.repo, cfg.branch, "post/" + slugToDelete + ".html", commitMsg, cfg.token);
      }

      var jsonStr = JSON.stringify(siteData, null, 2);
      var jsStr = "// Auto-generated catalog for Job Alert (job-alert.info)\nwindow.JOBALERT_DEFAULT_DATA = " + jsonStr + ";\n";
      await ghPutFile(cfg.repo, cfg.branch, "site-data.json", jsonStr, commitMsg, cfg.token);
      await ghPutFile(cfg.repo, cfg.branch, "site-data.js", jsStr, commitMsg, cfg.token);

      setGhStatus("<strong>Published Live to GitHub!</strong> ~30–60 sec me Phone aur sabhi devices par <code>job-alert.info</code> par update dikhne lagega.", "success");
    } catch (err) {
      setGhStatus("<strong>GitHub Publish Error:</strong> " + escapeHtmlText(err.message || err), "error");
    }
  }

  var publishPanelTitle = document.getElementById("publish-panel-title");

  function updatePublishPanelUI() {
    if (hostingerMode) {
      if (publishPanelTitle) publishPanelTitle.textContent = "Hostinger Live Sync (PC & Mobile Auto-Update)";
      if (ghForm) ghForm.classList.add("hidden");
      if (publishNowBtn) publishNowBtn.textContent = "Sync All Posts to Hostinger Live";
      setGhStatus("<strong>Hostinger Live Server Connected:</strong> Bina kisi GitHub Token ke har Add / Edit / Remove post turant PC, Phone aur sabhi visitors ko <code>job-alert.info</code> par dikhega!", "success");
      return;
    }
    if (publishPanelTitle) publishPanelTitle.textContent = "GitHub Live Publish (PC & Mobile Auto-Sync)";
    if (ghForm) ghForm.classList.remove("hidden");
    initGhControls();
  }

  async function publishToHostinger(postPayload, slugToDelete) {
    setGhStatus("Saving to Hostinger live server... Please wait.", "info");
    try {
      var res;
      if (postPayload && postPayload.item) {
        var slug = postPayload.item.slug || slugifyTitle(postPayload.item.title || postPayload.item.id);
        var htmlDoc = buildStaticPostHtml(postPayload.catKey, postPayload.item);
        res = await apiRequest("save_post", "POST", {
          siteData: siteData,
          slug: slug,
          postHtml: htmlDoc
        });
      } else if (slugToDelete) {
        res = await apiRequest("delete_post", "POST", {
          siteData: siteData,
          slug: slugToDelete,
          deleteFile: true
        });
      } else {
        res = await apiRequest("save_catalog", "POST", {
          siteData: siteData
        });
      }
      if (res && res.updatedAt) {
        siteData.updatedAt = Number(res.updatedAt);
        localStorage.setItem(DATA_KEY, JSON.stringify(siteData));
      }
      setGhStatus("<strong>Live on PC &amp; Mobile!</strong> Post successfully Hostinger server par save ho gaya — ab Phone par page refresh karte hi turant dikhega!", "success");
    } catch (err) {
      if (err && err.status === 401) {
        sessionStorage.removeItem(SESSION_KEY);
        setLoggedInUI(false);
        loginError.textContent = "Session expire ho gaya. Kripya dubara login karein.";
        loginError.classList.remove("hidden");
        return;
      }
      var errMsg = (err && err.message) ? err.message : String(err);
      showFormAlert("Hostinger Sync Failed: " + errMsg, "error");
      setGhStatus("<strong>Hostinger Sync Error:</strong> " + escapeHtmlText(errMsg), "error");
    }
  }

  async function publishAllToHostinger() {
    setGhStatus("Syncing all posts & live catalog to Hostinger server...", "info");
    try {
      var flat = getFlatItems().filter(function (e) {
        return e.item.isCustom || e.item.isEdited;
      });
      for (var i = 0; i < flat.length; i++) {
        var slug = flat[i].item.slug || slugifyTitle(flat[i].item.title || flat[i].item.id);
        var htmlDoc = buildStaticPostHtml(flat[i].catKey, flat[i].item);
        await apiRequest("save_post", "POST", {
          siteData: siteData,
          slug: slug,
          postHtml: htmlDoc
        });
      }
      var res = await apiRequest("save_catalog", "POST", { siteData: siteData });
      if (res && res.updatedAt) {
        siteData.updatedAt = Number(res.updatedAt);
        localStorage.setItem(DATA_KEY, JSON.stringify(siteData));
      }
      setGhStatus("<strong>All Posts Synced Live on Hostinger!</strong> PC aur Mobile dono par <code>job-alert.info</code> update ho chuka hai.", "success");
      showFormAlert("All posts synced to Hostinger live server!", "success");
    } catch (err) {
      if (err && err.status === 401) {
        sessionStorage.removeItem(SESSION_KEY);
        setLoggedInUI(false);
        loginError.textContent = "Session expire ho gaya. Kripya dubara login karein.";
        loginError.classList.remove("hidden");
        return;
      }
      setGhStatus("<strong>Hostinger Sync Error:</strong> " + escapeHtmlText(err.message || err), "error");
    }
  }

  function autoPublishIfEnabled(commitMsg, postPayload, slugToDelete) {
    if (hostingerMode) {
      publishToHostinger(postPayload, slugToDelete);
      return;
    }
    var cfg = getGhConfig();
    if (!cfg.token) {
      showFormAlert("Saved in THIS browser ONLY! Phone par show karne ke liye upar 'GitHub Live Publish' box me apna GitHub Token daal kar Save karein.", "error");
      setGhStatus("<strong>Action Required:</strong> Yeh post abhi sirf isi Laptop me save hua hai. Phone aur sabhi visitors ko dikhane ke liye yahan apna GitHub Token daal kar <strong>Save GitHub Settings</strong> aur <strong>Publish All to Live Site Now</strong> par click karein.", "error");
      return;
    }
    if (cfg.autoPublish !== false) {
      publishToGitHub(commitMsg, postPayload, slugToDelete);
    }
  }

  async function publishAllCustomAndCatalog() {
    if (hostingerMode) {
      return publishAllToHostinger();
    }
    var cfg = getGhConfig();
    if (!cfg.token) {
      setGhStatus("<strong>Pehle GitHub Token enter karke Save karein!</strong>", "error");
      if (ghTokenInput) ghTokenInput.focus();
      return;
    }
    setGhStatus("Publishing all custom posts & live catalog to GitHub...", "info");
    try {
      var flat = getFlatItems().filter(function (e) {
        return e.item.isCustom || e.item.isEdited;
      });
      for (var i = 0; i < flat.length; i++) {
        var slug = flat[i].item.slug || slugifyTitle(flat[i].item.title || flat[i].item.id);
        var htmlDoc = buildStaticPostHtml(flat[i].catKey, flat[i].item);
        await ghPutFile(cfg.repo, cfg.branch, "post/" + slug + ".html", htmlDoc, "Publish " + slug, cfg.token);
      }
      await publishToGitHub("Sync live site catalog from Admin Panel", null, null);
    } catch (err) {
      setGhStatus("<strong>Publish Error:</strong> " + escapeHtmlText(err.message || err), "error");
    }
  }

  if (ghForm) {
    ghForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      var cfg = {
        repo: (ghRepoInput.value || "sandeepsah70/sarkari-").trim(),
        branch: (ghBranchInput.value || "main").trim(),
        token: (ghTokenInput.value || "").trim(),
        autoPublish: ghAutoCheck ? ghAutoCheck.checked : true
      };
      saveGhConfig(cfg);
      if (!cfg.token) {
        setGhStatus("<strong>Token Empty:</strong> Live publish karne ke liye GitHub Token enter karein.", "error");
        return;
      }
      setGhStatus("Verifying GitHub Token with " + escapeHtmlText(cfg.repo) + "...", "info");
      try {
        var res = await fetch("https://api.github.com/repos/" + cfg.repo, {
          headers: { "Authorization": "Bearer " + cfg.token, "Accept": "application/vnd.github+json" }
        });
        if (!res.ok) {
          throw new Error("Token invalid ya repo access nahi hai (HTTP " + res.status + ")");
        }
        var repoJson = await res.json();
        if (repoJson.permissions && repoJson.permissions.push === false) {
          throw new Error("Is token ke paas 'repo' write/push permission nahi hai.");
        }
        setGhStatus("<strong>GitHub Verified &amp; Connected!</strong> Ab aapke Laptop wale posts ko live GitHub par publish kiya ja raha hai...", "success");
        await publishAllCustomAndCatalog();
      } catch (err) {
        setGhStatus("<strong>GitHub Token Error:</strong> " + escapeHtmlText(err.message || err), "error");
      }
    });
  }

  if (ghClearTokenBtn) {
    ghClearTokenBtn.addEventListener("click", function () {
      var cfg = getGhConfig();
      cfg.token = "";
      saveGhConfig(cfg);
      if (ghTokenInput) ghTokenInput.value = "";
      setGhStatus("GitHub Token browser se clear kar diya gaya.", "info");
    });
  }

  if (publishNowBtn) {
    publishNowBtn.addEventListener("click", publishAllCustomAndCatalog);
  }

  // Quick-Add buttons (+ Add Top Box, + Add Marquee, + Add Latest Job)
  document.querySelectorAll(".quick-add-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var cat = btn.getAttribute("data-cat") || "latestjob";
      resetPostForm();
      postCatSelect.value = cat;
      updateCategoryFieldVisibility();
      filterCategory.value = cat;
      renderTable();
      postTitleInput.focus();
      postForm.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  // Quick-Filter pills (All, Top 8 Boxes, Marquee Ticker, etc.)
  document.querySelectorAll(".filter-pill").forEach(function (pill) {
    pill.addEventListener("click", function () {
      var f = pill.getAttribute("data-filter") || "all";
      filterCategory.value = f;
      document.querySelectorAll(".filter-pill").forEach(function (p) {
        p.className = (p === pill) ? "btn btn-primary btn-sm filter-pill" : "btn btn-outline btn-sm filter-pill";
      });
      renderTable();
    });
  });

  updatePublishPanelUI();

  // Boot: detect Hostinger PHP backend first, then sync auth UI state
  backendCheckPromise = detectBackend().then(function (info) {
    updatePublishPanelUI();
    if (info.hostinger) {
      if (info.loggedIn) {
        sessionStorage.setItem(SESSION_KEY, "1");
        setLoggedInUI(true);
      } else {
        sessionStorage.removeItem(SESSION_KEY);
        setLoggedInUI(false);
      }
    } else {
      setLoggedInUI(sessionStorage.getItem(SESSION_KEY) === "1");
    }
    return info;
  });
})();
