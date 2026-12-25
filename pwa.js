(function () {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/service-worker.js").catch(function (error) {
        console.warn("TUKNBD app setup:", error);
      });
    });
  }

  var deferredPrompt = null;
  var installButton = null;
  function makeInstallButton() {
    if (installButton || window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone) return;
    installButton = document.createElement("button");
    installButton.type = "button";
    installButton.textContent = "⬇ অ্যাপ ইনস্টল";
    installButton.setAttribute("aria-label", "TUKNBD অ্যাপ মোবাইলে ইনস্টল করুন");
    installButton.style.cssText = "position:fixed;right:14px;bottom:18px;z-index:99999;border:0;border-radius:28px;padding:11px 17px;background:#059669;color:#fff;font:700 14px 'Noto Sans Bengali',sans-serif;box-shadow:0 4px 16px #0003;display:none";
    installButton.addEventListener("click", async function () {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        installButton.remove();
        installButton = null;
      } else {
        alert("Chrome ব্রাউজারের ⋮ মেনু খুলে 'অ্যাপ ইনস্টল করুন' অথবা 'হোম স্ক্রিনে যোগ করুন' নির্বাচন করুন।");
      }
    });
    document.body.appendChild(installButton);
  }
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    makeInstallButton();
    if (installButton) installButton.style.display = "block";
  });
  window.addEventListener("appinstalled", function () {
    if (installButton) installButton.remove();
    installButton = null;
    deferredPrompt = null;
  });
  window.addEventListener("load", makeInstallButton);
})();