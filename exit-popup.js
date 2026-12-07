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

  function canAutoShow() {
    if (localStorage.getItem(SUBSCRIBED_FLAG) === "1") return false;
    if (sessionStorage.getItem(DISMISSED_KEY) === "1") return false;
    return true;
  }

  function injectFallbackStyles() {
    if (document.getElementById("exit-popup-inline-style")) return;
    var style = document.createElement("style");
    style.id = "exit-popup-inline-style";
    style.textContent =
      ".exit-popup-overlay{display:none;position:fixed;inset:0;background:rgba(11,15,25,0.75);z-index:99999;align-items:center;justify-content:center;padding:16px;}" +
      ".exit-popup-overlay.open{display:flex;}" +
      ".exit-popup-modal{width:100%;max-width:460px;background:#fff;border:3px solid #d97706;border-radius:8px;box-shadow:0 20px 50px rgba(0,0,0,0.45);overflow:hidden;font-family:Arial,Helvetica,sans-serif;position:relative;}" +
      ".exit-popup-header{background:#7a001e;color:#fff;padding:16px 40px 14px 18px;border-bottom:3px solid #d97706;position:relative;}" +
      ".exit-popup-header h3{margin:0;font-size:19px;font-weight:800;line-height:1.3;color:#fff;}" +
      ".exit-popup-close{position:absolute;top:10px;right:12px;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,255,255,0.45);width:30px;height:30px;border-radius:50%;font-size:18px;line-height:1;cursor:pointer;}" +
      ".exit-popup-body{padding:18px 20px 20px;color:#18181b;}" +
      ".exit-popup-highlight{background:#fff8eb;border-left:4px solid #7a001e;padding:10px 12px;margin:0 0 14px;font-size:14.5px;font-weight:700;color:#7a001e;line-height:1.4;}" +
      ".exit-popup-sub{margin:0 0 14px;font-size:13.5px;color:#3f3f46;}" +
      ".exit-popup-input{width:100%;padding:11px 12px;font-size:15px;border:1.5px solid #94a3b8;border-radius:5px;margin-bottom:12px;box-sizing:border-box;}" +
      ".exit-popup-submit{width:100%;background:#7a001e;color:#fff;border:none;padding:11px 16px;font-size:15.5px;font-weight:700;border-radius:5px;cursor:pointer;}" +
      ".exit-popup-msg{margin-top:12px;padding:10px 12px;border-radius:5px;font-size:13.5px;font-weight:600;display:none;}" +
      ".exit-popup-msg.error{display:block;background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;}" +
      ".exit-popup-msg.success{display:block;background:#dcfce7;color:#166534;border:1px solid #86efac;}" +
      ".exit-bell-btn{position:fixed;right:16px;bottom:16px;z-index:9998;background:#7a001e;color:#fff;border:2px solid #d97706;border-radius:999px;padding:10px 16px;font-family:Arial,Helvetica,sans-serif;font-size:13.5px;font-weight:700;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,0.3);}" +
      ".exit-bell-btn:hover{background:#520014;}";
    document.head.appendChild(style);
  }

  function buildPopup() {
    injectFallbackStyles();

    if (!document.getElementById("exit-bell-btn")) {
      var bell = document.createElement("button");
      bell.type = "button";
      bell.id = "exit-bell-btn";
      bell.className = "exit-bell-btn";
      bell.textContent = "\uD83D\uDD14 Job Alerts (Gmail)";
      bell.addEventListener("click", function () {
        openPopup(true);
      });
      document.body.appendChild(bell);
    }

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

  function openPopup(force) {
    if (!force && !canAutoShow()) return false;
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
    if (!canAutoShow()) return;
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

  function initExitPopup() {
    var path = window.location.pathname || "";
    if (path.indexOf("admin.html") !== -1) return;

    buildPopup();

    // 1. Arm Back-Button guard initially AND after user interaction (Phone Chrome/Safari & PC)
    armBackButtonGuard();
    ["pointerdown", "touchstart", "touchend", "click", "keydown", "scroll", "mousemove"].forEach(function (evt) {
      window.addEventListener(evt, function () {
        armBackButtonGuard();
      }, { once: true, passive: true });
    });

    window.addEventListener("pageshow", function () {
      armBackButtonGuard();
    });

    // 2. Phone & PC Browser Back Button / Swipe Back detection
    window.addEventListener("popstate", function () {
      if (canAutoShow()) {
        openPopup(false);
      }
    });

    // 3. PC Desktop Exit Intent: mouse leaves top/viewport
    document.documentElement.addEventListener("mouseleave", function (e) {
      if (!e || e.clientY <= 35) {
        openPopup(false);
      }
    });

    document.addEventListener("mouseout", function (e) {
      if (!e) return;
      var from = e.relatedTarget || e.toElement;
      if (!from && e.clientY <= 35) {
        openPopup(false);
      }
    });

    // 4. Mobile quick scroll-up exit gesture
    var maxScroll = 0;
    var lastScrollY = 0;
    window.addEventListener("scroll", function () {
      var y = window.scrollY || window.pageYOffset || 0;
      if (y > maxScroll) maxScroll = y;
      if (maxScroll > 220 && y < 60 && lastScrollY - y > 35) {
        openPopup(false);
      }
      lastScrollY = y;
    }, { passive: true });

    // 5. Gentle 8-second fallback if visitor didn't trigger mouseleave/back yet
    setTimeout(function () {
      if (canAutoShow()) {
        openPopup(false);
      }
    }, 8000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initExitPopup);
  } else {
    initExitPopup();
  }
})();
