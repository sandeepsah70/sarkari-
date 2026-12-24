(function () {
  "use strict";

  function filterPortalItems(queryText) {
    var q = String(queryText || "").trim().toLowerCase();
    var lists = document.querySelectorAll(".category-card ul.sarkari-quick-list li, .full-list-box ul.sarkari-quick-list li, .job-grid .job-box");
    var shown = 0;
    var total = lists.length;
    lists.forEach(function (el) {
      var txt = (el.textContent || "").toLowerCase();
      var match = !q || txt.indexOf(q) !== -1;
      el.style.display = match ? "" : "none";
      if (match) shown += 1;
    });
    var status = document.getElementById("portal-search-status");
    if (status) {
      if (!q) {
        status.textContent = "Showing all " + total + " updates on this page.";
      } else {
        status.textContent = "Filtered: " + shown + " matching updates for '" + queryText + "'.";
      }
    }
    return { query: queryText, matches: shown, total: total };
  }

  document.addEventListener("DOMContentLoaded", function () {
    var nav = document.getElementById("site-navigation");
    if (nav) {
      var btn = nav.querySelector(".menu-toggle-btn");
      if (btn) {
        btn.addEventListener("click", function () {
          var open = nav.classList.toggle("nav-open");
          btn.setAttribute("aria-expanded", open ? "true" : "false");
        });
      }
      var parents = nav.querySelectorAll("li.has-children > a");
      parents.forEach(function (link) {
        link.addEventListener("click", function (e) {
          if (window.innerWidth <= 768 && link.getAttribute("href") === "#more") {
            e.preventDefault();
            var li = link.parentElement;
            if (li) {
              var expanded = li.classList.toggle("submenu-open");
              link.setAttribute("aria-expanded", expanded ? "true" : "false");
            }
          }
        });
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && nav.classList.contains("nav-open")) {
          nav.classList.remove("nav-open");
          if (btn) {
            btn.setAttribute("aria-expanded", "false");
            btn.focus();
          }
        }
      });
    }

    var searchInput = document.getElementById("portal-search");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        filterPortalItems(searchInput.value);
      });
      var params = new URLSearchParams(window.location.search || "");
      var initialQ = params.get("q");
      if (initialQ) {
        searchInput.value = initialQ;
        filterPortalItems(initialQ);
      }
    }

    // Progressive WebMCP registration when supported by browser agents
    var mc = (typeof document !== "undefined" && document.modelContext)
      ? document.modelContext
      : (typeof navigator !== "undefined" ? navigator.modelContext : null);
    if (mc && typeof mc.registerTool === "function") {
      try {
        mc.registerTool({
          name: "search_job_alerts",
          description: "Filter government job notifications, admit cards, and exam results listed on the current job-alert.info page.",
          inputSchema: {
            type: "object",
            properties: {
              query: { type: "string", description: "Exam or department keyword such as UPSC, SSC, UPPSC, UPSSSC, BPSC, Railway, or Admit Card." }
            },
            required: ["query"]
          },
          execute: function (args) {
            var q = (args && args.query) ? String(args.query) : "";
            if (searchInput) searchInput.value = q;
            return filterPortalItems(q);
          }
        });
      } catch (e) {}
    }
  });
})();
