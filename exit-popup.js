(function () {
  "use strict";

  var SUBSCRIBERS_KEY = "jobalert_email_subscribers_v1";
  var SUBSCRIBED_FLAG = "jobalert_exit_subscribed";
  var DISMISSED_KEY = "jobalert_exit_dismissed";
  var guardPushed = false;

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

  function formatNow() {
    try {
      return new Date().toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return new Date().toISOString();
    }
  }

  function canShowPopup() {
    if (localStorage.getItem(SUBSCRIBED_FLAG) === "1") return false;
    if (sessionStorage.getItem(DISMISSED_KEY) === "1") return false;
    return true;
  }

  function buildPopup() {
    if (document.getElementById("exit-intent-overlay")) return;

    var overlay = document.createElement("div");
    overlay.id = "exit-intent-overlay";
    overlay.className = "exit-popup-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "exit-popup-title");

    overlay.innerHTML =
      '<div class="exit-popup-modal">' +
        '<div class="exit-popup-header">' +
          '<h3 id="exit-popup-title">JOB ALERT &ndash; Free Job Notifications</h3>' +
          '<button type="button" class="exit-popup-close" id="exit-popup-close" aria-label="Close">&times;</button>' +
        '</div>' +
        '<div class="exit-popup-body">' +
          '<p class="exit-popup-highlight">Apko aapke Gmail ID par All Jobs, Results &amp; Admit Cards ki notification milti rahegi!</p>' +
          '<p class="exit-popup-sub">Website se jaane se pehle apna Gmail ID enter karein taaki koi bhi Sarkari Naukri ya Exam alert miss na ho:</p>' +
          '<form id="exit-popup-form">' +
            '<input type="email" id="exit-popup-email" class="exit-popup-input" placeholder="Apna Gmail ID daalein (e.g. name@gmail.com)" required>' +
            '<button type="submit" class="exit-popup-submit">Subscribe Free Job Alerts</button>' +
          '</form>' +
          '<div id="exit-popup-msg" class="exit-popup-msg"></div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    var closeBtn = document.getElementById("exit-popup-close");
    var form = document.getElementById("exit-popup-form");
    var emailInput = document.getElementById("exit-popup-email");
    var msgBox = document.getElementById("exit-popup-msg");

    function closeModal() {
      overlay.classList.remove("open");
      sessionStorage.setItem(DISMISSED_KEY, "1");
    }

    closeBtn.addEventListener("click", closeModal);
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && overlay.classList.contains("open")) closeModal();
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = (emailInput.value || "").trim().toLowerCase();
      var valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (!valid) {
        msgBox.textContent = "Please enter a valid Gmail ID (e.g. yourname@gmail.com).";
        msgBox.className = "exit-popup-msg error";
        return;
      }

      var list = loadSubscribers();
      var existingIdx = list.findIndex(function (s) {
        return (s.email || "").toLowerCase() === email;
      });
      var entry = {
        id: existingIdx !== -1 ? list[existingIdx].id : ("sub-" + Date.now()),
        email: email,
        page: window.location.pathname || "/",
        date: formatNow()
      };
      if (existingIdx !== -1) {
        list[existingIdx] = entry;
      } else {
        list.unshift(entry);
      }
      saveSubscribers(list);
      localStorage.setItem(SUBSCRIBED_FLAG, "1");

      msgBox.textContent = "Shukriya! Aapka Gmail ID save ho gaya hai. Ab aapko all jobs ki notification milti rahegi.";
      msgBox.className = "exit-popup-msg success";
      form.reset();

      setTimeout(function () {
        overlay.classList.remove("open");
      }, 2000);
    });
  }

  function showPopupOnce() {
    if (!canShowPopup()) return false;
    var overlay = document.getElementById("exit-intent-overlay");
    if (!overlay) {
      buildPopup();
      overlay = document.getElementById("exit-intent-overlay");
    }
    if (overlay && !overlay.classList.contains("open")) {
      overlay.classList.add("open");
      var inp = document.getElementById("exit-popup-email");
      if (inp) {
        setTimeout(function () { inp.focus(); }, 60);
      }
      return true;
    }
    return false;
  }

  function armBackButtonGuard() {
    if (!canShowPopup()) return;
    if (guardPushed && window.history.state && window.history.state.jobalertExitGuard) return;
    try {
      if (!window.history.state || !window.history.state.jobalertBase) {
        window.history.replaceState({ jobalertBase: true }, "", window.location.href);
      }
      if (!window.history.state || !window.history.state.jobalertExitGuard) {
        window.history.pushState({ jobalertExitGuard: true }, "", window.location.href);
        guardPushed = true;
      }
    } catch (e) {}
  }

  document.addEventListener("DOMContentLoaded", function () {
    var path = window.location.pathname || "";
    if (path.indexOf("admin.html") !== -1) return;

    buildPopup();

    // 1. Arm Back-Button guard initially AND after first user gesture (required by mobile Chrome/Safari)
    armBackButtonGuard();
    ["pointerdown", "touchstart", "keydown", "scroll"].forEach(function (evt) {
      window.addEventListener(evt, function () {
        armBackButtonGuard();
      }, { once: true, passive: true });
    });

    // 2. Phone & PC Browser Back Button / Swipe Back detection
    window.addEventListener("popstate", function () {
      if (canShowPopup()) {
        showPopupOnce();
      }
    });

    // 3. PC Desktop Exit Intent: mouse moves toward top edge (close tab / back / address bar)
    document.addEventListener("mouseout", function (e) {
      if (!e) return;
      var from = e.relatedTarget || e.toElement;
      if (!from && e.clientY <= 12) {
        showPopupOnce();
      }
    });

    // 4. Mobile quick scroll-to-top exit gesture fallback
    var maxScroll = 0;
    var lastScrollY = 0;
    window.addEventListener("scroll", function () {
      var y = window.scrollY || window.pageYOffset || 0;
      if (y > maxScroll) maxScroll = y;
      if (maxScroll > 260 && y < 40 && lastScrollY - y > 45) {
        showPopupOnce();
      }
      lastScrollY = y;
    }, { passive: true });
  });
})();
