(function () {
  "use strict";

  var STORAGE_KEY = "jobalert_site_data_v1";

  function getStoredData() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.categories) return parsed;
    } catch (e) {
      return null;
    }
    return null;
  }

  function pickNewestData(remoteData) {
    var localData = getStoredData();
    var fallback = remoteData || window.JOBALERT_DEFAULT_DATA || null;
    if (!localData) return fallback;
    if (!fallback) return localData;

    var localTs = Number(localData.updatedAt || 0);
    var remoteTs = Number(fallback.updatedAt || 0);
    if (remoteTs > localTs) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback));
      } catch (e) {}
      return fallback;
    }
    return localData;
  }

  function slugifyTitle(text) {
    return String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "post";
  }

  function makeCleanPostUrl(slug) {
    var cleanSlug = encodeURIComponent(slug || "post");
    if (window.location.protocol.indexOf("http") === 0) {
      return "https://www.job-alert.info/post/" + cleanSlug;
    }
    return "post.html?job=" + cleanSlug;
  }

  function normalizeHref(href) {
    if (!href) return "";
    var clean = String(href).trim();
    var m = clean.match(/^\/?posts\/([^/?#]+)\.html$/i);
    if (m) {
      return window.location.protocol.indexOf("http") === 0
        ? ("https://www.job-alert.info/post/" + m[1])
        : ("post.html?job=" + m[1]);
    }
    if (window.location.protocol.indexOf("http") === 0) {
      if (/^https:\/\/job-alert\.info\//i.test(clean)) {
        return clean.replace(/^https:\/\/job-alert\.info\//i, "https://www.job-alert.info/");
      }
      if (/^\//.test(clean)) {
        return "https://www.job-alert.info" + clean;
      }
      if (!/^[a-z]+:/i.test(clean) && clean.charAt(0) !== "#") {
        return "https://www.job-alert.info/" + clean;
      }
    }
    return clean;
  }

  function buildItemHref(catKey, item) {
    if (item.isCustom || item.isEdited || item.customHtml || item.customCss) {
      var slug = item.slug || slugifyTitle(item.title || item.id);
      return makeCleanPostUrl(slug);
    }
    return normalizeHref(item.href) || makeCleanPostUrl(item.slug || slugifyTitle(item.title || item.id));
  }

  function renderCategoryList(ulElement, catKey, items) {
    if (!ulElement || !Array.isArray(items)) return;
    ulElement.innerHTML = "";
    items.forEach(function (item) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = buildItemHref(catKey, item);
      a.textContent = item.title || "Untitled Post";
      li.appendChild(a);
      ulElement.appendChild(li);
    });
  }

  function syncHomePage(data) {
    var jobGrid = document.querySelector(".job-grid");
    if (jobGrid && Array.isArray(data.trending)) {
      jobGrid.innerHTML = "";
      data.trending.forEach(function (box) {
        var wrap = document.createElement("div");
        wrap.className = "job-box";
        var a = document.createElement("a");
        a.className = box.colorClass || "bg-royal";
        a.href = (box.isCustom || box.isEdited || box.customHtml || box.customCss)
          ? makeCleanPostUrl(box.slug || slugifyTitle(box.title || box.id))
          : (normalizeHref(box.href) || "https://www.job-alert.info/latestjob.html");
        a.textContent = box.title || "";
        wrap.appendChild(a);
        jobGrid.appendChild(wrap);
      });
    }

    var marqueeTracks = document.querySelectorAll(".marquee-section .marquee-track");
    if (marqueeTracks.length > 0 && Array.isArray(data.marquee)) {
      marqueeTracks.forEach(function (track, idx) {
        var rowNum = idx + 1;
        var rowItems = data.marquee.filter(function (m) {
          return Number(m.row) === rowNum;
        });
        track.innerHTML = "";
        if (rowItems.length === 0) return;
        rowItems.forEach(function (item, itemIdx) {
          if (itemIdx > 0) {
            track.appendChild(document.createTextNode(" || "));
          }
          var a = document.createElement("a");
          a.href = (item.isCustom || item.isEdited || item.customHtml || item.customCss)
            ? makeCleanPostUrl(item.slug || slugifyTitle(item.title || item.id))
            : (normalizeHref(item.href) || "https://www.job-alert.info/latestjob.html");
          a.textContent = item.title || "";
          track.appendChild(a);
        });
      });
    }

    var cards = document.querySelectorAll(".category-card");
    cards.forEach(function (card) {
      var headerLink = card.querySelector(".category-card-header a");
      var ul = card.querySelector("ul.sarkari-quick-list");
      if (!headerLink || !ul) return;
      var hrefAttr = headerLink.getAttribute("href") || "";
      var catKey = hrefAttr.split("/").pop().replace(/\.html$/i, "");
      if (data.categories[catKey] && Array.isArray(data.categories[catKey].items)) {
        renderCategoryList(ul, catKey, data.categories[catKey].items);
      }
    });
  }

  function syncCategoryPage(data, pageName) {
    var catKey = pageName.replace(/\.html$/i, "");
    var listUl = document.querySelector(".full-list-box ul.sarkari-quick-list");
    if (listUl && data.categories[catKey] && Array.isArray(data.categories[catKey].items)) {
      renderCategoryList(listUl, catKey, data.categories[catKey].items);
    }
  }

  function applyData(data) {
    if (!data) return;
    var path = window.location.pathname || "";
    var fileName = path.split("/").pop() || "index.html";
    if (fileName === "" || fileName === "index.html") {
      syncHomePage(data);
    } else {
      syncCategoryPage(data, fileName);
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (window.location.protocol.indexOf("http") === 0 && window.location.pathname === "/index.html") {
      try {
        window.history.replaceState(null, "", "/" + window.location.search + window.location.hash);
      } catch (e) {}
    }

    var current = pickNewestData(null);
    if (current) applyData(current);

    // Fetch fresh live data from Hostinger PHP API (or site-data.json) so PC & Phone always match
    if (window.location.protocol.indexOf("http") === 0 && window.fetch) {
      fetch("/api.php?action=data&t=" + Date.now(), { cache: "no-store" })
        .then(function (res) {
          if (!res.ok) return null;
          return res.json();
        })
        .then(function (payload) {
          if (payload && payload.ok && payload.data && payload.data.categories) {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(payload.data));
            } catch (e) {}
            applyData(payload.data);
            return true;
          }
          return false;
        })
        .catch(function () { return false; })
        .then(function (handledByPhp) {
          if (handledByPhp) return;
          fetch("/site-data.json?t=" + Date.now(), { cache: "no-store" })
            .then(function (res) { return res.ok ? res.json() : null; })
            .then(function (remoteData) {
              if (!remoteData || !remoteData.categories) return;
              var winner = pickNewestData(remoteData);
              if (winner) applyData(winner);
            })
            .catch(function () {});
        });
    }
  });
})();
