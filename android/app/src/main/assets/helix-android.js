(function () {
  if (window.__helixAndroidInjected) return;
  window.__helixAndroidInjected = true;

  var bridge = window.HelixAndroid;

  function parseRgb(color) {
    if (!color) return null;
    var match = String(color).match(
      /^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i,
    );
    if (!match) return null;
    return [
      Math.round(Number(match[1])),
      Math.round(Number(match[2])),
      Math.round(Number(match[3])),
    ];
  }

  function notifyTheme() {
    if (!bridge || typeof bridge.setTheme !== "function") return;
    try {
      var root = document.documentElement;
      var body = document.body;
      var dark = root.classList.contains("dark");
      var meta = document.querySelector('meta[name="theme-color"]');
      var hex = meta ? String(meta.getAttribute("content") || "") : "";
      if (/^#[0-9a-f]{6}$/i.test(hex)) {
        bridge.setTheme(dark, hex);
        return;
      }
      var color =
        parseRgb(body ? window.getComputedStyle(body).backgroundColor : "") ||
        parseRgb(root ? window.getComputedStyle(root).backgroundColor : "");
      if (color) {
        bridge.setTheme(
          dark,
          "rgb(" + color[0] + ", " + color[1] + ", " + color[2] + ")",
        );
      }
    } catch (_) {
      /* ignore theme sync failures */
    }
  }

  var themeTimer = null;
  function scheduleTheme() {
    if (themeTimer) return;
    themeTimer = window.setTimeout(function () {
      themeTimer = null;
      notifyTheme();
    }, 50);
  }

  try {
    var observer = new MutationObserver(scheduleTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-glass"],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["class", "style"],
      });
    }
    document.addEventListener("DOMContentLoaded", notifyTheme);
    window.addEventListener("load", notifyTheme);
    notifyTheme();
  } catch (_) {
    /* MutationObserver unavailable */
  }

  // WebView cannot download blob: or data: links itself, so route them to the native MediaStore saver.
  document.addEventListener(
    "click",
    function (event) {
      if (!bridge || typeof bridge.saveDataUrlFile !== "function") return;
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      var anchor =
        event.target && event.target.closest
          ? event.target.closest("a[download]")
          : null;
      if (!anchor) return;
      var href = anchor.href || anchor.getAttribute("href") || "";
      var name = anchor.getAttribute("download") || "download";
      if (href.indexOf("data:") === 0) {
        event.preventDefault();
        try {
          bridge.saveDataUrlFile(name, href);
        } catch (_) {
          /* native bridge reports failures through a toast */
        }
      } else if (href.indexOf("blob:") === 0) {
        event.preventDefault();
        fetch(href)
          .then(function (response) {
            return response.blob();
          })
          .then(function (blob) {
            return new Promise(function (resolve, reject) {
              var reader = new FileReader();
              reader.onload = function () {
                resolve(String(reader.result || ""));
              };
              reader.onerror = function () {
                reject(reader.error || new Error("Failed to read download"));
              };
              reader.readAsDataURL(blob);
            });
          })
          .then(function (dataUrl) {
            try {
              bridge.saveDataUrlFile(name, dataUrl);
            } catch (_) {
              /* ignore */
            }
          })
          .catch(function () {
            /* ignore */
          });
      }
    },
    true,
  );

  function isVisible(el) {
    if (!el) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    var style = window.getComputedStyle(el);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0"
    );
  }

  function clickFirstVisible(selector) {
    var nodes = Array.prototype.slice
      .call(document.querySelectorAll(selector))
      .filter(isVisible);
    if (nodes.length === 0) return false;
    nodes[0].click();
    return true;
  }

  // Called from MainActivity's back handler. Returns true when the web UI consumed back.
  window.__helixHandleBack = function () {
    try {
      var dialogs = Array.prototype.slice
        .call(document.querySelectorAll('[role="dialog"], [aria-modal="true"]'))
        .filter(isVisible);
      if (dialogs.length > 0) {
        var topDialog = dialogs[dialogs.length - 1];
        var closeButton = Array.prototype.slice
          .call(
            topDialog.querySelectorAll(
              'button[aria-label^="Close "], button[aria-label="Cancel"], button[aria-label="Done"]',
            ),
          )
          .filter(isVisible)[0];
        if (closeButton) {
          closeButton.click();
          return true;
        }
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        return true;
      }

      var backdrop = document.querySelector(
        '[aria-label="Close sidebar backdrop"]',
      );
      if (isVisible(backdrop)) {
        backdrop.click();
        return true;
      }

      if (
        clickFirstVisible(
          'button[aria-label="Back to chat"], button[aria-label="Back to files"]',
        )
      ) {
        return true;
      }
    } catch (_) {
      /* fall through */
    }
    return false;
  };
})();
