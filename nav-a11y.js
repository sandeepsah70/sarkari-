(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", function () {
    var nav = document.getElementById("site-navigation");
    if (!nav) return;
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
  });
})();
