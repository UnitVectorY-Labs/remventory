(function initPWA() {
  const DISMISS_KEY = "remventory-install-dismissed";

  function isStandalone(win) {
    try {
      if (win.navigator && win.navigator.standalone === true) return true;
      if (typeof win.matchMedia === "function") {
        if (win.matchMedia("(display-mode: standalone)").matches) return true;
        if (win.matchMedia("(display-mode: fullscreen)").matches) return true;
      }
    } catch (_) {}
    return false;
  }

  function detectIOSMode(nav) {
    if (!nav) return null;
    const ua = nav.userAgent || "";
    const platform = nav.platform || "";
    const touchPoints = Number(nav.maxTouchPoints || 0);
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (platform === "MacIntel" && touchPoints > 1);
    if (!isIOS) return null;
    const isNonSafari = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
    return isNonSafari ? "ios-other" : "ios-safari";
  }

  function isMobileOrTablet(win) {
    const nav = win.navigator || {};
    const ua = nav.userAgent || "";
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
    if (nav.platform === "MacIntel" && Number(nav.maxTouchPoints || 0) > 1) return true;
    try {
      if (typeof win.matchMedia === "function" && win.matchMedia("(pointer: coarse)").matches) return true;
    } catch (_) {}
    return false;
  }

  function readDismissed(storage) {
    try {
      return Boolean(storage && storage.getItem(DISMISS_KEY) === "1");
    } catch (_) {
      return false;
    }
  }

  function writeDismissed(storage) {
    try {
      if (storage) storage.setItem(DISMISS_KEY, "1");
    } catch (_) {}
  }

  function iosStepsFor(mode) {
    if (mode === "ios-other") {
      return [
        "Tap the Share button in your browser\u2019s address bar or menu.",
        "Choose \u201cAdd to Home Screen\u201d (or open this page in Safari if the option is not shown).",
        "Tap \u201cAdd\u201d to place Remventory on your home screen."
      ];
    }
    return [
      "Tap the Share button in Safari\u2019s toolbar.",
      "Scroll down and tap \u201cAdd to Home Screen\u201d.",
      "Tap \u201cAdd\u201d in the top-right corner."
    ];
  }

  const banner = document.querySelector("#install-banner");
  const bannerText = document.querySelector("#install-banner-text");
  const bannerAction = document.querySelector("#install-banner-action");
  const bannerDismiss = document.querySelector("#install-banner-dismiss");
  const navTrigger = document.querySelector("#install-app-trigger");
  const guideModal = document.querySelector("#install-guide-modal");
  const guideSteps = document.querySelector("#install-guide-steps");
  const closeGuide = document.querySelector("#close-install-guide");
  const doneGuide = document.querySelector("#install-guide-done");

  let deferredPrompt = null;
  const iosMode = detectIOSMode(window.navigator);
  let installed = isStandalone(window);

  if ("serviceWorker" in navigator && navigator.serviceWorker && typeof navigator.serviceWorker.register === "function") {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }

  function hideAll() {
    if (banner) banner.hidden = true;
    if (navTrigger) navTrigger.hidden = true;
    if (guideModal && guideModal.open && typeof guideModal.close === "function") {
      guideModal.close();
    }
  }

  function dismissBanner() {
    writeDismissed(window.localStorage);
    if (banner) banner.hidden = true;
  }

  function renderGuideSteps(mode) {
    if (!guideSteps) return;
    guideSteps.replaceChildren();
    for (const text of iosStepsFor(mode)) {
      const li = document.createElement("li");
      li.textContent = text;
      guideSteps.appendChild(li);
    }
  }

  function openIOSGuide() {
    if (!guideModal) return;
    renderGuideSteps(iosMode);
    if (typeof guideModal.showModal === "function") {
      guideModal.showModal();
    } else {
      guideModal.setAttribute("open", "");
    }
  }

  function updateUI() {
    if (installed) {
      hideAll();
      return;
    }

    const canNativeInstall = Boolean(deferredPrompt);
    const canIOSInstall = Boolean(iosMode);
    const available = canNativeInstall || canIOSInstall;

    if (navTrigger) {
      navTrigger.hidden = !available;
    }

    if (!banner) return;
    if (!available || readDismissed(window.localStorage)) {
      banner.hidden = true;
      return;
    }

    // Keep the inline hint gentle: only show the dismissible banner on
    // mobile/tablet devices (desktop users still get the quiet sidebar option).
    if (!canIOSInstall && !isMobileOrTablet(window)) {
      banner.hidden = true;
      return;
    }

    if (canNativeInstall) {
      if (bannerText) bannerText.textContent = "Add Remventory to your home screen for quick, app-like access.";
      if (bannerAction) bannerAction.textContent = "Install";
    } else {
      if (bannerText) bannerText.textContent = "Add Remventory to your Home Screen for quick, app-like access.";
      if (bannerAction) bannerAction.textContent = "How to add";
    }
    banner.hidden = false;
  }

  async function triggerInstall() {
    if (installed) return;
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      if (banner) banner.hidden = true;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === "accepted") {
          installed = true;
          hideAll();
        } else {
          writeDismissed(window.localStorage);
          updateUI();
        }
      } catch (_) {
        updateUI();
      }
      return;
    }
    if (iosMode) {
      openIOSGuide();
    }
  }

  if (bannerAction) {
    bannerAction.addEventListener("click", () => { triggerInstall(); });
  }
  if (navTrigger) {
    navTrigger.addEventListener("click", () => { triggerInstall(); });
  }
  if (bannerDismiss) {
    bannerDismiss.addEventListener("click", () => { dismissBanner(); });
  }
  if (closeGuide) {
    closeGuide.addEventListener("click", () => {
      dismissBanner();
      if (guideModal && typeof guideModal.close === "function") guideModal.close();
    });
  }
  if (doneGuide) {
    doneGuide.addEventListener("click", () => {
      dismissBanner();
      if (guideModal && typeof guideModal.close === "function") guideModal.close();
    });
  }
  if (guideModal) {
    guideModal.addEventListener("click", (event) => {
      if (event.target === guideModal && typeof guideModal.close === "function") {
        dismissBanner();
        guideModal.close();
      }
    });
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    if (installed) return;
    event.preventDefault();
    deferredPrompt = event;
    updateUI();
  });

  window.addEventListener("popstate", () => {
    if (guideModal && guideModal.open && typeof guideModal.close === "function") {
      guideModal.close();
    }
  });

  window.addEventListener("appinstalled", () => {
    installed = true;
    deferredPrompt = null;
    hideAll();
  });

  if (typeof window.matchMedia === "function") {
    try {
      const standaloneQuery = window.matchMedia("(display-mode: standalone)");
      if (standaloneQuery && typeof standaloneQuery.addEventListener === "function") {
        standaloneQuery.addEventListener("change", (event) => {
          if (event.matches) {
            installed = true;
            hideAll();
          }
        });
      }
    } catch (_) {}
  }

  updateUI();

  window.__remventoryPWA = {
    DISMISS_KEY,
    isStandalone,
    detectIOSMode,
    isMobileOrTablet,
    iosStepsFor,
    updateUI,
  };
})();
