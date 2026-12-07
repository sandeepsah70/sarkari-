(function () {
  "use strict";

  var DATA_KEY = "jobalert_site_data_v1";
  var AUTH_KEY = "jobalert_admin_creds_v1";
  var SESSION_KEY = "jobalert_admin_logged_in";
  var SUBSCRIBERS_KEY = "jobalert_email_subscribers_v1";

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
    try {
      var raw = localStorage.getItem(DATA_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.categories) {
          migrateDataUrls(parsed);
          saveData(parsed);
          return parsed;
        }
      }
    } catch (e) {}
    var def = cloneDefaultData();
    saveData(def);
    return def;
  }

  function saveData(data) {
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

    var creds = await getCreds();
    var currHash = await hashText(currentPass);
    if (currHash !== creds.passwordHash) {
      passMsg.textContent = "Current password galat hai.";
      passMsg.className = "alert alert-error";
      passMsg.classList.remove("hidden");
      return;
    }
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
      rmBtn.addEventListener("click", function () {
        if (!confirm('Remove "' + sub.email + '"?')) return;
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
      arr.splice(idx, 1);
      saveData(siteData);
      if (editIdInput.value === id) resetPostForm();
      renderDashboard();
      showFormAlert("Post removed successfully!", "success");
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
  if (refreshSubsBtn) refreshSubsBtn.addEventListener("click", renderDashboard);
  if (clearSubsBtn) {
    clearSubsBtn.addEventListener("click", function () {
      if (!confirm("Kya aap saare Gmail subscribers ko clear karna chahte hain?")) return;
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
      } catch (err) {
        showFormAlert("Invalid backup JSON file.", "error");
      }
      importFileInput.value = "";
    };
    reader.readAsText(file);
  });

  resetBtn.addEventListener("click", function () {
    if (!confirm("Kya aap saare custom edits hata kar default Job Alert data restore karna chahte hain?")) return;
    siteData = cloneDefaultData();
    saveData(siteData);
    resetPostForm();
    renderDashboard();
    showFormAlert("Default data restored.", "success");
  });

  // Boot
  setLoggedInUI(sessionStorage.getItem(SESSION_KEY) === "1");
})();
