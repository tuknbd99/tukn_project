(function () {
  var deferredPrompt = null;
  var installButton = null;

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true;
  }

  function showAppSplash() {
    var splash = document.getElementById("tuknbdAppSplash");
    if (!splash || !isStandalone()) {
      if (splash) splash.remove();
      return;
    }

    // Wait until both the logo and Bengali font are ready, then reveal the
    // complete splash in one paint so the logo never appears by itself.
    var logo = splash.querySelector(".splash-logo");
    var logoReady = logo && typeof logo.decode === "function"
      ? logo.decode().catch(function () {})
      : Promise.resolve();
    var fontReady = document.fonts && document.fonts.ready
      ? document.fonts.ready.catch(function () {})
      : Promise.resolve();

    Promise.all([logoReady, fontReady]).then(function () {
      splash.hidden = false;
      requestAnimationFrame(function () {
        splash.classList.add("is-visible");
      });
      window.setTimeout(function () {
        splash.classList.add("is-hidden");
        window.setTimeout(function () { splash.remove(); }, 500);
      }, 1900);
    });
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(function (error) {
        console.warn("TUKNBD app setup:", error);
      });
    });
  }

  function makeInstallButton() {
    if (installButton || isStandalone() || !document.body) return;
    installButton = document.createElement("button");
    installButton.type = "button";
    installButton.textContent = "⬇ অ্যাপ ইনস্টল";
    installButton.setAttribute("aria-label", "TUKNBD অ্যাপ মোবাইলে ইনস্টল করুন");
    installButton.style.cssText = "position:fixed;right:14px;bottom:18px;z-index:99999;border:0;border-radius:28px;padding:11px 17px;background:#059669;color:#fff;font:700 14px 'Noto Sans Bengali',sans-serif;box-shadow:0 4px 16px #0003;display:block;cursor:pointer";
    installButton.addEventListener("click", async function () {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try { await deferredPrompt.userChoice; } catch (error) { console.warn("Install choice:", error); }
        deferredPrompt = null;
        if (installButton) installButton.remove();
        installButton = null;
      } else {
        var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
        alert(isIOS
          ? "Safari-এর Share বাটনে চাপ দিয়ে 'Add to Home Screen' নির্বাচন করুন।"
          : "Chrome-এর উপরের ⋮ মেনু খুলে 'অ্যাপ ইনস্টল করুন' অথবা 'হোম স্ক্রিনে যোগ করুন' নির্বাচন করুন।");
      }
    });
    document.body.appendChild(installButton);
  }

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    makeInstallButton();
  });
  window.addEventListener("appinstalled", function () {
    if (installButton) installButton.remove();
    installButton = null;
    deferredPrompt = null;
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      showAppSplash();
      makeInstallButton();
    }, { once: true });
  } else {
    showAppSplash();
    makeInstallButton();
  }
})();